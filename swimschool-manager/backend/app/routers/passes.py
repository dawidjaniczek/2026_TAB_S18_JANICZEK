from datetime import date, timedelta
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg.errors import CheckViolation, ForeignKeyViolation, InvalidTextRepresentation
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Passes"])

PassStatus = Literal["ACTIVE", "FROZEN", "EXPIRED", "FINISHED"]
VALID_PASS_STATUSES = {"ACTIVE", "FROZEN", "EXPIRED", "FINISHED"}


class PassCreate(BaseModel):
    client_id: str
    total_lessons: int
    used_lessons: int = 0
    valid_from: date
    valid_until: date
    status: PassStatus = "ACTIVE"


class ClientPassCreate(BaseModel):
    total_lessons: int
    used_lessons: int = 0
    valid_from: date
    valid_until: date
    status: PassStatus = "ACTIVE"


class PassUpdate(BaseModel):
    total_lessons: Optional[int] = None
    used_lessons: Optional[int] = None
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    status: Optional[PassStatus] = None


class PassFreezeRequest(BaseModel):
    freeze: bool = True
    extend_days: int = 0


class PassExtendRequest(BaseModel):
    new_valid_until: date


def _serialize_pass(row: dict) -> dict:
    row["id"] = str(row["id"])
    row["client_id"] = str(row["client_id"])
    return row


@router.get("/passes")
def list_passes(
    client_id: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    lesson_category: Optional[str] = Query(default=None),
    low_lessons: bool = Query(default=False),
    expiring_soon: bool = Query(default=False),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if status and status not in VALID_PASS_STATUSES:
        raise HTTPException(status_code=400, detail="Nieprawidłowy status karnetu")
    if lesson_category and lesson_category not in {"INDIVIDUAL", "GROUP", "UNSPECIFIED"}:
        raise HTTPException(status_code=400, detail="Nieprawidłowy typ karnetu")

    conditions = []
    params: list = []
    if client_id:
        conditions.append("client_id = %s")
        params.append(client_id)
    if status:
        conditions.append("status = %s::pass_status")
        params.append(status)
    if search and search.strip():
        conditions.append("client_name ILIKE %s")
        params.append(f"%{search.strip()}%")
    if lesson_category:
        conditions.append("lesson_category = %s")
        params.append(lesson_category)

    if low_lessons and expiring_soon:
        conditions.append(
            "(remaining_lessons <= 2 OR (valid_until >= CURRENT_DATE AND valid_until <= CURRENT_DATE + 7))"
        )
    elif low_lessons:
        conditions.append("remaining_lessons <= 2")
    elif expiring_soon:
        conditions.append("(valid_until >= CURRENT_DATE AND valid_until <= CURRENT_DATE + 7)")

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        WITH enriched_passes AS (
            SELECT
                p.id,
                p.client_id,
                c.first_name || ' ' || c.last_name AS client_name,
                c.last_name AS client_last_name,
                p.total_lessons,
                p.used_lessons,
                (p.total_lessons - p.used_lessons) AS remaining_lessons,
                p.used_lessons || '/' || p.total_lessons AS counter,
                p.valid_from,
                p.valid_until,
                p.status,
                CASE
                    WHEN EXISTS (
                        SELECT 1 FROM bookings b
                        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                        WHERE b.pass_id = p.id AND ls.type = 'INDIVIDUAL'
                    ) THEN 'INDIVIDUAL'
                    WHEN EXISTS (
                        SELECT 1 FROM bookings b
                        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                        WHERE b.pass_id = p.id AND ls.type <> 'INDIVIDUAL'
                    ) THEN 'GROUP'
                    WHEN EXISTS (
                        SELECT 1 FROM group_memberships gm
                        JOIN swim_groups sg ON sg.id = gm.swim_group_id
                        WHERE gm.client_id = p.client_id AND gm.status = 'ACTIVE' AND sg.lesson_type = 'INDIVIDUAL'
                    ) AND NOT EXISTS (
                        SELECT 1 FROM group_memberships gm
                        JOIN swim_groups sg ON sg.id = gm.swim_group_id
                        WHERE gm.client_id = p.client_id AND gm.status = 'ACTIVE' AND sg.lesson_type <> 'INDIVIDUAL'
                    ) THEN 'INDIVIDUAL'
                    WHEN EXISTS (
                        SELECT 1 FROM group_memberships gm
                        JOIN swim_groups sg ON sg.id = gm.swim_group_id
                        WHERE gm.client_id = p.client_id AND gm.status = 'ACTIVE' AND sg.lesson_type <> 'INDIVIDUAL'
                    ) THEN 'GROUP'
                    ELSE 'UNSPECIFIED'
                END AS lesson_category
            FROM passes p
            JOIN clients c ON c.id = p.client_id
        )
        SELECT
            id,
            client_id,
            client_name,
            total_lessons,
            used_lessons,
            remaining_lessons,
            counter,
            valid_from,
            valid_until,
            status,
            lesson_category
        FROM enriched_passes
        {where_clause}
        ORDER BY valid_until DESC, client_last_name;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return [_serialize_pass(r) for r in cur.fetchall()]


@router.get("/clients/{client_id}/passes")
def get_client_passes(
    client_id: str,
    current_user: dict = Depends(get_current_user),
):
    if current_user["role"] == "USER" and current_user["client_id"] != client_id:
        raise HTTPException(status_code=403, detail="Brak uprawnień do karnetów innego kursanta")

    sql = """
        SELECT
            id,
            client_id,
            total_lessons,
            used_lessons,
            (total_lessons - used_lessons) AS remaining_lessons,
            used_lessons || '/' || total_lessons AS counter,
            valid_from,
            valid_until,
            status
        FROM passes
        WHERE client_id = %s
        ORDER BY valid_until DESC;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (client_id,))
                return [_serialize_pass(r) for r in cur.fetchall()]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


def _insert_pass_for_client(
    client_id: str,
    total_lessons: int,
    used_lessons: int,
    valid_from: date,
    valid_until: date,
    status: PassStatus,
) -> dict:
    if total_lessons <= 0:
        raise HTTPException(status_code=400, detail="Liczba lekcji w karnecie musi być większa od 0")
    if used_lessons < 0 or used_lessons > total_lessons:
        raise HTTPException(
            status_code=400,
            detail="Liczba wykorzystanych lekcji musi mieścić się między 0 a łączną liczbą lekcji.",
        )
    if valid_until < valid_from:
        raise HTTPException(
            status_code=400,
            detail="Data końcowa ważności nie może być wcześniejsza niż początkowa",
        )

    sql = """
        INSERT INTO passes (client_id, total_lessons, used_lessons, valid_from, valid_until, status)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING
            id,
            client_id,
            total_lessons,
            used_lessons,
            (total_lessons - used_lessons) AS remaining_lessons,
            used_lessons || '/' || total_lessons AS counter,
            valid_from,
            valid_until,
            status;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    sql,
                    (client_id, total_lessons, used_lessons, valid_from, valid_until, status),
                )
                row = cur.fetchone()
                conn.commit()
                return _serialize_pass(row)
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane karnetu.")


@router.post("/passes", status_code=201)
def create_pass(
    data: PassCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    return _insert_pass_for_client(
        data.client_id,
        data.total_lessons,
        data.used_lessons,
        data.valid_from,
        data.valid_until,
        data.status,
    )


@router.post("/clients/{client_id}/passes", status_code=201)
def create_client_pass(
    client_id: str,
    data: ClientPassCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    return _insert_pass_for_client(
        client_id,
        data.total_lessons,
        data.used_lessons,
        data.valid_from,
        data.valid_until,
        data.status,
    )


@router.patch("/passes/{pass_id}")
def update_pass(
    pass_id: str,
    data: PassUpdate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, client_id, total_lessons, used_lessons, valid_from, valid_until, status
                    FROM passes
                    WHERE id = %s;
                    """,
                    (pass_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono karnetu.")

                payload = data.model_dump(exclude_unset=True)
                total_lessons = (
                    payload["total_lessons"]
                    if "total_lessons" in payload and payload["total_lessons"] is not None
                    else existing["total_lessons"]
                )
                used_lessons = (
                    payload["used_lessons"]
                    if "used_lessons" in payload and payload["used_lessons"] is not None
                    else existing["used_lessons"]
                )
                valid_from = (
                    payload["valid_from"]
                    if "valid_from" in payload and payload["valid_from"] is not None
                    else existing["valid_from"]
                )
                valid_until = (
                    payload["valid_until"]
                    if "valid_until" in payload and payload["valid_until"] is not None
                    else existing["valid_until"]
                )
                status = payload.get("status") or existing["status"]

                if total_lessons <= 0:
                    raise HTTPException(status_code=400, detail="Liczba lekcji musi być większa od 0.")
                if used_lessons < 0 or used_lessons > total_lessons:
                    raise HTTPException(
                        status_code=400,
                        detail="Wykorzystane lekcje muszą mieścić się między 0 a łączną liczbą lekcji.",
                    )
                if valid_until < valid_from:
                    raise HTTPException(
                        status_code=400,
                        detail="Data końcowa ważności nie może być wcześniejsza niż początkowa.",
                    )

                cur.execute(
                    """
                    UPDATE passes
                    SET total_lessons = %s,
                        used_lessons = %s,
                        valid_from = %s,
                        valid_until = %s,
                        status = %s
                    WHERE id = %s
                    RETURNING
                        id,
                        client_id,
                        total_lessons,
                        used_lessons,
                        (total_lessons - used_lessons) AS remaining_lessons,
                        used_lessons || '/' || total_lessons AS counter,
                        valid_from,
                        valid_until,
                        status;
                    """,
                    (total_lessons, used_lessons, valid_from, valid_until, status, pass_id),
                )
                row = cur.fetchone()
                conn.commit()
                return _serialize_pass(row)
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane karnetu.")


@router.patch("/passes/{pass_id}/freeze")
def freeze_or_unfreeze_pass(
    pass_id: str,
    data: PassFreezeRequest,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if data.extend_days < 0:
        raise HTTPException(status_code=400, detail="Liczba dni przedłużenia nie może być ujemna")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM passes WHERE id = %s FOR UPDATE;", (pass_id,))
            p = cur.fetchone()
            if not p:
                raise HTTPException(status_code=404, detail="Nie znaleziono karnetu")

            if data.freeze:
                if p["status"] != "ACTIVE":
                    raise HTTPException(status_code=400, detail="Zamrozić można tylko aktywny karnet")
                new_until = p["valid_until"] + timedelta(days=data.extend_days)
                new_status = "FROZEN"
            else:
                if p["status"] != "FROZEN":
                    raise HTTPException(status_code=400, detail="Odmrozić można tylko zamrożony karnet")
                new_until = p["valid_until"]
                if p["used_lessons"] >= p["total_lessons"]:
                    new_status = "FINISHED"
                elif new_until < date.today():
                    new_status = "EXPIRED"
                else:
                    new_status = "ACTIVE"

            cur.execute(
                """
                UPDATE passes
                SET status = %s::pass_status,
                    valid_until = %s
                WHERE id = %s
                RETURNING id, client_id, total_lessons, used_lessons,
                          (total_lessons - used_lessons) AS remaining_lessons,
                          used_lessons || '/' || total_lessons AS counter,
                          valid_from, valid_until, status;
                """,
                (new_status, new_until, pass_id),
            )
            row = cur.fetchone()
            conn.commit()
            return _serialize_pass(row)


@router.patch("/passes/{pass_id}/extend")
def extend_pass(
    pass_id: str,
    data: PassExtendRequest,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM passes WHERE id = %s FOR UPDATE;", (pass_id,))
            p = cur.fetchone()
            if not p:
                raise HTTPException(status_code=404, detail="Nie znaleziono karnetu")
            if data.new_valid_until < p["valid_from"]:
                raise HTTPException(status_code=400, detail="Nowa data ważności nie może być wcześniejsza niż valid_from")

            new_status = p["status"]
            if p["status"] == "EXPIRED" and data.new_valid_until >= date.today() and p["used_lessons"] < p["total_lessons"]:
                new_status = "ACTIVE"

            cur.execute(
                """
                UPDATE passes
                SET valid_until = %s,
                    status = %s::pass_status
                WHERE id = %s
                RETURNING id, client_id, total_lessons, used_lessons,
                          (total_lessons - used_lessons) AS remaining_lessons,
                          used_lessons || '/' || total_lessons AS counter,
                          valid_from, valid_until, status;
                """,
                (data.new_valid_until, new_status, pass_id),
            )
            row = cur.fetchone()
            conn.commit()
            return _serialize_pass(row)


@router.get("/passes/{pass_id}/lessons")
def get_pass_attended_lessons(
    pass_id: str,
    current_user: dict = Depends(get_current_user),
):
    sql = """
        SELECT
            b.id AS booking_id,
            b.status,
            ls.id AS session_id,
            ls.start_time,
            ls.duration_minutes,
            ls.type AS lesson_type,
            u.first_name || ' ' || u.last_name AS instructor_name,
            f.name AS facility_name,
            sg.name AS group_name
        FROM bookings b
        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
        JOIN users u ON u.id = ls.instructor_id
        JOIN facilities f ON f.id = ls.facility_id
        LEFT JOIN swim_groups sg ON sg.id = ls.swim_group_id
        WHERE b.pass_id = %s
          AND ls.type = 'INDIVIDUAL'
          AND b.status IN ('ATTENDED', 'NO_SHOW')
        ORDER BY ls.start_time ASC;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id, client_id FROM passes WHERE id = %s;", (pass_id,))
                pass_row = cur.fetchone()
                if not pass_row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono karnetu.")
                if current_user["role"] == "USER" and current_user["client_id"] != str(pass_row["client_id"]):
                    raise HTTPException(status_code=403, detail="Brak uprawnień do historii karnetu")
                cur.execute(sql, (pass_id,))
                rows = cur.fetchall()
                for r in rows:
                    r["booking_id"] = str(r["booking_id"])
                    r["session_id"] = str(r["session_id"])
                return rows
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator karnetu.")


@router.delete("/passes/{pass_id}")
def delete_pass(
    pass_id: str,
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM passes WHERE id = %s RETURNING id;", (pass_id,))
                deleted = cur.fetchone()
                if not deleted:
                    raise HTTPException(status_code=404, detail="Nie znaleziono karnetu.")
                conn.commit()
                return {"deleted": True, "id": str(deleted["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator karnetu.")
