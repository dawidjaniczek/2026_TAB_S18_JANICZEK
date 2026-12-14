from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg.errors import InvalidTextRepresentation, UniqueViolation
from pydantic import BaseModel
from app.core.security import hash_password
from app.db import get_connection
from app.dependencies import require_roles

router = APIRouter(prefix="/api", tags=["Clients & Guardians"])

SkillLevel = Literal["BEGINNER", "INTERMEDIATE", "ADVANCED"]
ClientStatus = Literal["ACTIVE", "INACTIVE", "SUSPENDED"]
VALID_SKILL_LEVELS = {"BEGINNER", "INTERMEDIATE", "ADVANCED"}
VALID_CLIENT_STATUSES = {"ACTIVE", "INACTIVE", "SUSPENDED"}
VALID_MEMBERSHIP_STATUSES = {"WAITLISTED", "ACTIVE", "RESIGNED", "COMPLETED"}
MIN_BIRTH_DATE = date(1900, 1, 1)


def validate_birth_date(birth_date: Optional[date]) -> None:
    if birth_date is None:
        return
    if birth_date < MIN_BIRTH_DATE or birth_date > date.today():
        raise HTTPException(
            status_code=400,
            detail="Nieprawidłowa data urodzenia. Podaj prawidłową datę (od 1900-01-01 do dzisiaj).",
        )


class ClientCreate(BaseModel):
    first_name: str
    last_name: str
    phone: str
    email: Optional[str] = None
    birth_date: Optional[date] = None
    skill_level: SkillLevel = "BEGINNER"
    status: ClientStatus = "ACTIVE"
    notes: Optional[str] = None
    create_portal_account: bool = False
    portal_password: Optional[str] = None


class ClientUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    birth_date: Optional[date] = None
    skill_level: Optional[SkillLevel] = None
    status: Optional[ClientStatus] = None
    notes: Optional[str] = None


class ClientNotesUpdate(BaseModel):
    notes: Optional[str] = None


class GuardianCreateOrAttach(BaseModel):
    guardian_id: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None


class MembershipCreate(BaseModel):
    swim_group_id: str
    status: str = "ACTIVE"


class MembershipUpdate(BaseModel):
    status: str


class PortalAccountCreate(BaseModel):
    email: str
    password: str


@router.get("/clients")
def list_clients(
    search: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN", "INSTRUCTOR")),
):
    if status and status not in VALID_CLIENT_STATUSES:
        raise HTTPException(status_code=400, detail="Nieprawidłowy status kursanta")

    conditions = []
    params: list = []
    if status:
        conditions.append("c.status = %s::client_status")
        params.append(status)
    if search and search.strip():
        like = f"%{search.strip()}%"
        conditions.append(
            "(c.first_name ILIKE %s OR c.last_name ILIKE %s OR COALESCE(c.email, '') ILIKE %s OR c.phone ILIKE %s)"
        )
        params.extend([like, like, like, like])

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT
            c.id,
            c.user_id,
            c.first_name,
            c.last_name,
            c.email,
            c.phone,
            c.birth_date,
            c.skill_level,
            c.status,
            c.notes,
            (c.user_id IS NOT NULL) AS has_portal_account,
            (
                SELECT COUNT(*)::int
                FROM client_guardians cg
                WHERE cg.client_id = c.id
            ) AS guardians_count,
            (
                SELECT COUNT(*)::int
                FROM passes p
                WHERE p.client_id = c.id AND p.status = 'ACTIVE'
            ) AS active_passes_count,
            (
                SELECT MAX(p.valid_until)
                FROM passes p
                WHERE p.client_id = c.id AND p.status = 'ACTIVE'
            ) AS active_pass_valid_until,
            (
                SELECT MAX(p.valid_until)
                FROM passes p
                WHERE p.client_id = c.id
            ) AS latest_pass_valid_until,
            (
                EXISTS (
                    SELECT 1 FROM group_memberships gm
                    JOIN swim_groups sg ON sg.id = gm.swim_group_id
                    WHERE gm.client_id = c.id AND gm.status = 'ACTIVE' AND sg.lesson_type = 'INDIVIDUAL'
                )
                OR EXISTS (
                    SELECT 1 FROM bookings b
                    JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                    WHERE b.client_id = c.id AND ls.type = 'INDIVIDUAL' AND b.status <> 'CANCELLED_ON_TIME'
                )
            ) AS has_individual_classes,
            (
                EXISTS (
                    SELECT 1 FROM group_memberships gm
                    JOIN swim_groups sg ON sg.id = gm.swim_group_id
                    WHERE gm.client_id = c.id AND gm.status = 'ACTIVE' AND sg.lesson_type <> 'INDIVIDUAL'
                )
                OR EXISTS (
                    SELECT 1 FROM bookings b
                    JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                    WHERE b.client_id = c.id AND ls.type <> 'INDIVIDUAL' AND b.status <> 'CANCELLED_ON_TIME'
                )
            ) AS has_group_classes
        FROM clients c
        {where_clause}
        ORDER BY c.last_name, c.first_name;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["user_id"] = str(r["user_id"]) if r["user_id"] else None
            return rows


@router.get("/clients/{client_id}")
def get_client_details(
    client_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN", "INSTRUCTOR")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, user_id, first_name, last_name, email, phone, birth_date, skill_level, status, notes
                    FROM clients
                    WHERE id = %s;
                    """,
                    (client_id,),
                )
                client = cur.fetchone()
                if not client:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
                client["id"] = str(client["id"])
                client["user_id"] = str(client["user_id"]) if client["user_id"] else None

                cur.execute(
                    """
                    SELECT g.id, g.first_name, g.last_name, g.phone, g.email
                    FROM guardians g
                    JOIN client_guardians cg ON cg.guardians_id = g.id
                    WHERE cg.client_id = %s
                    ORDER BY g.last_name, g.first_name;
                    """,
                    (client_id,),
                )
                guardians = cur.fetchall()
                for g in guardians:
                    g["id"] = str(g["id"])

                cur.execute(
                    """
                    SELECT
                        gm.id,
                        gm.swim_group_id,
                        sg.name AS group_name,
                        sg.target_skill_level,
                        gm.joined_at,
                        gm.left_at,
                        gm.status
                    FROM group_memberships gm
                    JOIN swim_groups sg ON sg.id = gm.swim_group_id
                    WHERE gm.client_id = %s
                    ORDER BY gm.joined_at DESC;
                    """,
                    (client_id,),
                )
                memberships = cur.fetchall()
                for m in memberships:
                    m["id"] = str(m["id"])
                    m["swim_group_id"] = str(m["swim_group_id"])

                cur.execute(
                    """
                    SELECT id, client_id, total_lessons, used_lessons,
                           (total_lessons - used_lessons) AS remaining_lessons,
                           used_lessons || '/' || total_lessons AS counter,
                           valid_from, valid_until, status
                    FROM passes
                    WHERE client_id = %s
                    ORDER BY valid_until DESC;
                    """,
                    (client_id,),
                )
                passes = cur.fetchall()
                for p in passes:
                    p["id"] = str(p["id"])
                    p["client_id"] = str(p["client_id"])

                cur.execute(
                    """
                    SELECT
                        cd.id,
                        cd.client_id,
                        cd.title,
                        cd.template_url,
                        cd.signed_file_url,
                        cd.is_signed,
                        cd.generated_at,
                        cd.guardian_id,
                        g.first_name || ' ' || g.last_name AS guardian_name
                    FROM contract_documents cd
                    LEFT JOIN guardians g ON g.id = cd.guardian_id
                    WHERE cd.client_id = %s
                    ORDER BY cd.generated_at DESC;
                    """,
                    (client_id,),
                )
                contracts = cur.fetchall()
                for ct in contracts:
                    ct["id"] = str(ct["id"])
                    ct["client_id"] = str(ct["client_id"])
                    ct["guardian_id"] = str(ct["guardian_id"]) if ct["guardian_id"] else None

        return {
            **client,
            "guardians": guardians,
            "memberships": memberships,
            "passes": passes,
            "contracts": contracts,
        }
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.post("/clients", status_code=201)
def create_client(
    client: ClientCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if client.skill_level not in VALID_SKILL_LEVELS:
        raise HTTPException(status_code=400, detail="Nieprawidłowy poziom zaawansowania")
    if client.status not in VALID_CLIENT_STATUSES:
        raise HTTPException(status_code=400, detail="Nieprawidłowy status kursanta")
    validate_birth_date(client.birth_date)

    if client.create_portal_account:
        if not client.email or not client.email.strip():
            raise HTTPException(
                status_code=400,
                detail="Adres e-mail jest wymagany do utworzenia konta portalu",
            )
        if not client.portal_password or len(client.portal_password) < 6:
            raise HTTPException(
                status_code=400,
                detail="Hasło do portalu musi mieć co najmniej 6 znaków",
            )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                user_id = None
                if client.create_portal_account:
                    cur.execute(
                        """
                        INSERT INTO users (email, password_hash, first_name, last_name, phone)
                        VALUES (%s, %s, %s, %s, %s)
                        RETURNING id;
                        """,
                        (
                            client.email.strip(),
                            hash_password(client.portal_password or ""),
                            client.first_name.strip(),
                            client.last_name.strip(),
                            client.phone.strip(),
                        ),
                    )
                    user_id = cur.fetchone()["id"]

                cur.execute(
                    """
                    INSERT INTO clients (user_id, first_name, last_name, email, phone, birth_date, skill_level, status, notes)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id, user_id, first_name, last_name, email, phone, birth_date, skill_level, status, notes;
                    """,
                    (
                        user_id,
                        client.first_name.strip(),
                        client.last_name.strip(),
                        client.email.strip() if client.email else None,
                        client.phone.strip(),
                        client.birth_date,
                        client.skill_level,
                        client.status,
                        client.notes.strip() if client.notes else None,
                    ),
                )
                row = cur.fetchone()
                conn.commit()
                row["id"] = str(row["id"])
                row["user_id"] = str(row["user_id"]) if row["user_id"] else None
                return row
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Użytkownik z tym adresem e-mail już istnieje")


@router.patch("/clients/{client_id}")
def update_client(
    client_id: str,
    data: ClientUpdate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if data.skill_level is not None and data.skill_level not in VALID_SKILL_LEVELS:
        raise HTTPException(status_code=400, detail="Nieprawidłowy poziom zaawansowania")
    if data.status is not None and data.status not in VALID_CLIENT_STATUSES:
        raise HTTPException(status_code=400, detail="Nieprawidłowy status kursanta")
    validate_birth_date(data.birth_date)

    updates = []
    params: list = []
    payload = data.model_dump(exclude_unset=True)
    for col in (
        "first_name",
        "last_name",
        "phone",
        "email",
        "birth_date",
        "skill_level",
        "status",
        "notes",
    ):
        if col in payload:
            val = payload[col]
            if isinstance(val, str):
                val = val.strip()
                if col in ("email", "notes") and val == "":
                    val = None
            updates.append(f"{col} = %s")
            params.append(val)

    if not updates:
        raise HTTPException(status_code=400, detail="Brak pól do aktualizacji")

    params.append(client_id)
    sql = f"""
        UPDATE clients
        SET {', '.join(updates)}
        WHERE id = %s
        RETURNING id, user_id, first_name, last_name, email, phone, birth_date, skill_level, status, notes;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
                conn.commit()
                row["id"] = str(row["id"])
                row["user_id"] = str(row["user_id"]) if row["user_id"] else None
                return row
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.patch("/clients/{client_id}/notes")
def update_client_notes(
    client_id: str,
    data: ClientNotesUpdate,
    _user: dict = Depends(require_roles("INSTRUCTOR", "RECEPTION", "ADMIN")),
):
    cleaned = data.notes.strip() if data.notes else None
    if cleaned == "":
        cleaned = None
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE clients
                    SET notes = %s
                    WHERE id = %s
                    RETURNING id, user_id, first_name, last_name, email, phone, birth_date, skill_level, status, notes;
                    """,
                    (cleaned, client_id),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
                conn.commit()
                row["id"] = str(row["id"])
                row["user_id"] = str(row["user_id"]) if row["user_id"] else None
                return row
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.delete("/clients/{client_id}")
def delete_client(
    client_id: str,
    _user: dict = Depends(require_roles("ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM clients WHERE id = %s RETURNING id;",
                    (client_id,),
                )
                deleted = cur.fetchone()
                if not deleted:
                    raise HTTPException(status_code=404, detail="Nie znaleziono klienta.")
                conn.commit()
                return {"deleted": True, "id": str(deleted["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.post("/clients/{client_id}/portal-account", status_code=201)
def create_client_portal_account(
    client_id: str,
    data: PortalAccountCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    email = data.email.strip()
    if not email or len(data.password) < 6:
        raise HTTPException(status_code=400, detail="Podaj poprawny e-mail i hasło (min. 6 znaków)")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, user_id, first_name, last_name, phone FROM clients WHERE id = %s FOR UPDATE;",
                    (client_id,),
                )
                client = cur.fetchone()
                if not client:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
                if client["user_id"]:
                    raise HTTPException(status_code=409, detail="Kursant posiada już konto portalu")

                cur.execute(
                    """
                    INSERT INTO users (email, password_hash, first_name, last_name, phone)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        email,
                        hash_password(data.password),
                        client["first_name"],
                        client["last_name"],
                        client["phone"],
                    ),
                )
                user_id = cur.fetchone()["id"]
                cur.execute(
                    "UPDATE clients SET user_id = %s, email = COALESCE(email, %s) WHERE id = %s;",
                    (user_id, email, client_id),
                )
                conn.commit()
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Adres e-mail jest już zajęty przez inne konto")

    return {"client_id": client_id, "user_id": str(user_id), "email": email}


@router.get("/guardians")
def list_guardians(_user: dict = Depends(require_roles("RECEPTION", "ADMIN"))):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, first_name, last_name, phone, email
                FROM guardians
                ORDER BY last_name, first_name;
                """
            )
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
            return rows


@router.post("/clients/{client_id}/guardians", status_code=201)
def add_guardian_to_client(
    client_id: str,
    data: GuardianCreateOrAttach,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM clients WHERE id = %s;", (client_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")

            if data.guardian_id:
                cur.execute(
                    "SELECT id, first_name, last_name, phone, email FROM guardians WHERE id = %s;",
                    (data.guardian_id,),
                )
                guardian = cur.fetchone()
                if not guardian:
                    raise HTTPException(status_code=404, detail="Nie znaleziono opiekuna")
            else:
                if not data.first_name or not data.last_name:
                    raise HTTPException(status_code=400, detail="Imię i nazwisko opiekuna są wymagane")
                cur.execute(
                    """
                    INSERT INTO guardians (first_name, last_name, phone, email)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id, first_name, last_name, phone, email;
                    """,
                    (
                        data.first_name.strip(),
                        data.last_name.strip(),
                        data.phone.strip() if data.phone else None,
                        data.email.strip() if data.email else None,
                    ),
                )
                guardian = cur.fetchone()

            cur.execute(
                """
                INSERT INTO client_guardians (client_id, guardians_id)
                VALUES (%s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (client_id, guardian["id"]),
            )
            conn.commit()
            guardian["id"] = str(guardian["id"])
            return guardian


@router.delete("/clients/{client_id}/guardians/{guardian_id}")
def detach_guardian(
    client_id: str,
    guardian_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM client_guardians WHERE client_id = %s AND guardians_id = %s RETURNING client_id;",
                (client_id, guardian_id),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Powiązanie opiekuna nie istnieje")
            conn.commit()
    return {"status": "detached"}


@router.post("/clients/{client_id}/memberships", status_code=201)
def enroll_client_in_group(
    client_id: str,
    data: MembershipCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if data.status not in {"ACTIVE", "WAITLISTED"}:
        raise HTTPException(status_code=400, detail="Nowy zapis może mieć status ACTIVE lub WAITLISTED")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, status FROM clients WHERE id = %s;", (client_id,))
            client = cur.fetchone()
            if not client:
                raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
            if client["status"] != "ACTIVE":
                raise HTTPException(status_code=400, detail="Tylko aktywny kursant może zostać zapisany do grupy")

            cur.execute("SELECT id, max_participants FROM swim_groups WHERE id = %s;", (data.swim_group_id,))
            group = cur.fetchone()
            if not group:
                raise HTTPException(status_code=404, detail="Nie znaleziono grupy")

            cur.execute(
                """
                SELECT 1 FROM group_memberships
                WHERE client_id = %s AND swim_group_id = %s AND status IN ('ACTIVE', 'WAITLISTED')
                LIMIT 1;
                """,
                (client_id, data.swim_group_id),
            )
            if cur.fetchone():
                raise HTTPException(
                    status_code=409,
                    detail="Kursant jest już zapisany lub na liście rezerwowej tej grupy",
                )

            if data.status == "ACTIVE" and group["max_participants"] is not None:
                cur.execute(
                    """
                    SELECT COUNT(*)::int AS cnt
                    FROM group_memberships
                    WHERE swim_group_id = %s AND status = 'ACTIVE';
                    """,
                    (data.swim_group_id,),
                )
                active_cnt = cur.fetchone()["cnt"]
                if active_cnt >= group["max_participants"]:
                    raise HTTPException(
                        status_code=409,
                        detail="Brak wolnych miejsc w grupie (możesz zapisać na listę WAITLISTED)",
                    )

            cur.execute(
                """
                INSERT INTO group_memberships (client_id, swim_group_id, status)
                VALUES (%s, %s, %s::membership_status)
                RETURNING id, client_id, swim_group_id, joined_at, left_at, status;
                """,
                (client_id, data.swim_group_id, data.status),
            )
            row = cur.fetchone()
            conn.commit()
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            row["swim_group_id"] = str(row["swim_group_id"])
            return row


@router.patch("/clients/{client_id}/memberships/{membership_id}")
def update_membership_status(
    client_id: str,
    membership_id: str,
    data: MembershipUpdate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if data.status not in VALID_MEMBERSHIP_STATUSES:
        raise HTTPException(status_code=400, detail="Nieprawidłowy status członkostwa")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE group_memberships
                SET status = %s::membership_status,
                    left_at = CASE
                        WHEN %s IN ('RESIGNED', 'COMPLETED') THEN CURRENT_DATE
                        ELSE NULL
                    END
                WHERE id = %s AND client_id = %s
                RETURNING id, client_id, swim_group_id, joined_at, left_at, status;
                """,
                (data.status, data.status, membership_id, client_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Nie znaleziono zapisu do grupy")
            conn.commit()
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            row["swim_group_id"] = str(row["swim_group_id"])
            return row
