from typing import Any, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from psycopg.errors import CheckViolation, ForeignKeyViolation, InvalidTextRepresentation
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api/groups", tags=["Groups"])

GroupLessonType = Literal["GROUP", "INDIVIDUAL"]
SkillLevel = Literal["BEGINNER", "INTERMEDIATE", "ADVANCED"]

_schema_ready = False


class GroupCreate(BaseModel):
    lesson_type: GroupLessonType = "GROUP"
    name: Optional[str] = None
    target_skill_level: Optional[SkillLevel] = None
    min_age: Optional[int] = None
    max_age: Optional[int] = None
    max_participants: Optional[int] = None
    instructor_id: Optional[str] = None
    client_id: Optional[str] = None


class GroupUpdate(BaseModel):
    lesson_type: Optional[GroupLessonType] = None
    name: Optional[str] = None
    target_skill_level: Optional[SkillLevel] = None
    min_age: Optional[int] = None
    max_age: Optional[int] = None
    max_participants: Optional[int] = None


class AssignInstructorPayload(BaseModel):
    instructor_id: str


class AssignMemberPayload(BaseModel):
    client_id: str


def _ensure_groups_schema(conn) -> None:
    global _schema_ready
    if _schema_ready:
        return
    with conn.cursor() as cur:
        cur.execute(
            """
            ALTER TABLE swim_groups
            ADD COLUMN IF NOT EXISTS lesson_type lesson_type NOT NULL DEFAULT 'GROUP';
            """
        )
    conn.commit()
    _schema_ready = True


def _fetch_enriched_groups(cur, group_id: Optional[str] = None) -> list[dict[str, Any]]:
    if group_id:
        cur.execute(
            """
            SELECT id, name, lesson_type, target_skill_level, min_age, max_age, max_participants
            FROM swim_groups
            WHERE id = %s;
            """,
            (group_id,),
        )
    else:
        cur.execute(
            """
            SELECT id, name, lesson_type, target_skill_level, min_age, max_age, max_participants
            FROM swim_groups
            ORDER BY name;
            """
        )
    groups = cur.fetchall()
    if not groups:
        return []

    group_ids = [g["id"] for g in groups]

    cur.execute(
        """
        SELECT
            isg.swim_group_id,
            u.id,
            u.first_name,
            u.last_name,
            u.email
        FROM instructor_swim_groups isg
        JOIN users u ON u.id = isg.instructor_id
        WHERE isg.swim_group_id = ANY(%s)
        ORDER BY u.last_name, u.first_name;
        """,
        (group_ids,),
    )
    instructors_by_group: dict[Any, list[dict[str, Any]]] = {gid: [] for gid in group_ids}
    for row in cur.fetchall():
        instructors_by_group[row["swim_group_id"]].append(
            {
                "id": row["id"],
                "first_name": row["first_name"],
                "last_name": row["last_name"],
                "email": row["email"],
            }
        )

    cur.execute(
        """
        SELECT
            gm.swim_group_id,
            gm.id AS membership_id,
            c.id AS client_id,
            c.first_name,
            c.last_name,
            c.phone,
            c.skill_level,
            gm.joined_at,
            gm.status
        FROM group_memberships gm
        JOIN clients c ON c.id = gm.client_id
        WHERE gm.swim_group_id = ANY(%s)
          AND gm.status = 'ACTIVE'
        ORDER BY c.last_name, c.first_name;
        """,
        (group_ids,),
    )
    members_by_group: dict[Any, list[dict[str, Any]]] = {gid: [] for gid in group_ids}
    for row in cur.fetchall():
        members_by_group[row["swim_group_id"]].append(
            {
                "membership_id": row["membership_id"],
                "client_id": row["client_id"],
                "first_name": row["first_name"],
                "last_name": row["last_name"],
                "phone": row["phone"],
                "skill_level": row["skill_level"],
                "joined_at": row["joined_at"],
                "status": row["status"],
            }
        )

    result: list[dict[str, Any]] = []
    for g in groups:
        members = members_by_group[g["id"]]
        display_name = g["name"]
        if g["lesson_type"] == "INDIVIDUAL" and members:
            display_name = f"{members[0]['first_name']} {members[0]['last_name']}"
        result.append(
            {
                **g,
                "id": str(g["id"]),
                "name": display_name,
                "instructors": [
                    {**inst, "id": str(inst["id"])}
                    for inst in instructors_by_group[g["id"]]
                ],
                "members": [
                    {
                        **mem,
                        "membership_id": str(mem["membership_id"]),
                        "client_id": str(mem["client_id"]),
                    }
                    for mem in members
                ],
                "active_members_count": len(members),
            }
        )
    return result


def _validate_group_bounds(
    min_age: Optional[int],
    max_age: Optional[int],
    max_participants: Optional[int],
) -> None:
    if min_age is not None and min_age <= 0:
        raise HTTPException(status_code=400, detail="Minimalny wiek musi być większy od 0.")
    if max_age is not None and max_age <= 0:
        raise HTTPException(status_code=400, detail="Maksymalny wiek musi być większy od 0.")
    if min_age is not None and max_age is not None and max_age < min_age:
        raise HTTPException(
            status_code=400,
            detail="Maksymalny wiek nie może być mniejszy od minimalnego.",
        )
    if max_participants is not None and max_participants <= 0:
        raise HTTPException(status_code=400, detail="Limit uczestników musi być większy od 0.")


@router.get("")
def list_groups(_user: dict = Depends(get_current_user)):
    with get_connection() as conn:
        _ensure_groups_schema(conn)
        with conn.cursor() as cur:
            return _fetch_enriched_groups(cur)


@router.post("", status_code=201)
def create_group(
    data: GroupCreate,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                lesson_type = data.lesson_type
                target_skill = data.target_skill_level
                min_age = data.min_age
                max_age = data.max_age
                max_participants = data.max_participants

                if lesson_type == "INDIVIDUAL":
                    if not data.client_id:
                        raise HTTPException(
                            status_code=400,
                            detail="Dla zajęć indywidualnych wybierz kursanta (jego imię i nazwisko będzie nazwą grupy).",
                        )
                    cur.execute(
                        "SELECT id, first_name, last_name, skill_level FROM clients WHERE id = %s;",
                        (data.client_id,),
                    )
                    client = cur.fetchone()
                    if not client:
                        raise HTTPException(status_code=404, detail="Nie znaleziono wybranego kursanta.")

                    group_name = f"{client['first_name']} {client['last_name']}"
                    max_participants = 1
                    if not target_skill:
                        target_skill = client["skill_level"]
                    min_age = None
                    max_age = None
                else:
                    group_name = (data.name or "").strip()
                    if not group_name:
                        raise HTTPException(status_code=400, detail="Nazwa grupy jest wymagana.")
                    _validate_group_bounds(min_age, max_age, max_participants)

                cur.execute(
                    """
                    INSERT INTO swim_groups (name, lesson_type, target_skill_level, min_age, max_age, max_participants)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        group_name,
                        lesson_type,
                        target_skill,
                        min_age,
                        max_age,
                        max_participants,
                    ),
                )
                group_id = cur.fetchone()["id"]

                if data.instructor_id:
                    cur.execute(
                        "SELECT id FROM instructors WHERE id = %s;",
                        (data.instructor_id,),
                    )
                    if not cur.fetchone():
                        raise HTTPException(status_code=404, detail="Nie znaleziono wybranego instruktora.")
                    cur.execute(
                        """
                        INSERT INTO instructor_swim_groups (instructor_id, swim_group_id)
                        VALUES (%s, %s)
                        ON CONFLICT DO NOTHING;
                        """,
                        (data.instructor_id, group_id),
                    )

                if data.client_id:
                    cur.execute(
                        "SELECT id FROM clients WHERE id = %s;",
                        (data.client_id,),
                    )
                    if not cur.fetchone():
                        raise HTTPException(status_code=404, detail="Nie znaleziono wybranego kursanta.")
                    cur.execute(
                        """
                        INSERT INTO group_memberships (client_id, swim_group_id, status)
                        VALUES (%s, %s, 'ACTIVE');
                        """,
                        (data.client_id, group_id),
                    )

                conn.commit()
                return _fetch_enriched_groups(cur, str(group_id))[0]
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane grupy.")


@router.patch("/{group_id}")
def update_group(
    group_id: str,
    data: GroupUpdate,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, name, lesson_type, target_skill_level, min_age, max_age, max_participants
                    FROM swim_groups
                    WHERE id = %s;
                    """,
                    (group_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")

                payload = data.model_dump(exclude_unset=True)
                lesson_type = payload.get("lesson_type") or existing["lesson_type"]
                target_skill = (
                    payload["target_skill_level"]
                    if "target_skill_level" in payload
                    else existing["target_skill_level"]
                )
                min_age = payload["min_age"] if "min_age" in payload else existing["min_age"]
                max_age = payload["max_age"] if "max_age" in payload else existing["max_age"]
                max_participants = (
                    payload["max_participants"]
                    if "max_participants" in payload
                    else existing["max_participants"]
                )
                name = (
                    payload["name"].strip()
                    if "name" in payload and payload["name"] is not None
                    else existing["name"]
                )

                cur.execute(
                    """
                    SELECT c.first_name, c.last_name
                    FROM group_memberships gm
                    JOIN clients c ON c.id = gm.client_id
                    WHERE gm.swim_group_id = %s AND gm.status = 'ACTIVE'
                    ORDER BY c.last_name, c.first_name;
                    """,
                    (group_id,),
                )
                active_members = cur.fetchall()

                if lesson_type == "INDIVIDUAL":
                    if len(active_members) > 1:
                        raise HTTPException(
                            status_code=400,
                            detail="Grupa ma więcej niż 1 kursanta — usuń pozostałych przed zmianą na zajęcia indywidualne.",
                        )
                    max_participants = 1
                    min_age = None
                    max_age = None
                    if len(active_members) == 1:
                        name = f"{active_members[0]['first_name']} {active_members[0]['last_name']}"
                else:
                    if not name:
                        raise HTTPException(status_code=400, detail="Nazwa grupy nie może być pusta.")
                    _validate_group_bounds(min_age, max_age, max_participants)
                    if max_participants is not None and len(active_members) > max_participants:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Limit miejsc ({max_participants}) nie może być mniejszy niż obecna liczba kursantów ({len(active_members)}).",
                        )

                cur.execute(
                    """
                    UPDATE swim_groups
                    SET name = %s,
                        lesson_type = %s,
                        target_skill_level = %s,
                        min_age = %s,
                        max_age = %s,
                        max_participants = %s
                    WHERE id = %s;
                    """,
                    (
                        name,
                        lesson_type,
                        target_skill,
                        min_age,
                        max_age,
                        max_participants,
                        group_id,
                    ),
                )
                conn.commit()
                return _fetch_enriched_groups(cur, group_id)[0]
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane grupy.")


@router.delete("/{group_id}")
def delete_group(
    group_id: str,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute("DELETE FROM swim_groups WHERE id = %s RETURNING id;", (group_id,))
                deleted = cur.fetchone()
                if not deleted:
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")
                conn.commit()
                return {"deleted": True, "id": str(deleted["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator grupy.")


@router.post("/{group_id}/instructors")
def assign_instructor(
    group_id: str,
    data: AssignInstructorPayload,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM swim_groups WHERE id = %s;", (group_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")

                cur.execute("SELECT id FROM instructors WHERE id = %s;", (data.instructor_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono instruktora.")

                cur.execute(
                    """
                    SELECT 1 FROM instructor_swim_groups
                    WHERE instructor_id = %s AND swim_group_id = %s;
                    """,
                    (data.instructor_id, group_id),
                )
                if cur.fetchone():
                    raise HTTPException(
                        status_code=409,
                        detail="Ten instruktor jest już przypisany do tej grupy.",
                    )

                cur.execute(
                    """
                    INSERT INTO instructor_swim_groups (instructor_id, swim_group_id)
                    VALUES (%s, %s);
                    """,
                    (data.instructor_id, group_id),
                )
                conn.commit()
                return _fetch_enriched_groups(cur, group_id)[0]
    except (ForeignKeyViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator grupy lub instruktora.")


@router.delete("/{group_id}/instructors/{instructor_id}")
def remove_instructor(
    group_id: str,
    instructor_id: str,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM swim_groups WHERE id = %s;", (group_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")

                cur.execute(
                    """
                    DELETE FROM instructor_swim_groups
                    WHERE swim_group_id = %s AND instructor_id = %s;
                    """,
                    (group_id, instructor_id),
                )
                conn.commit()
                return _fetch_enriched_groups(cur, group_id)[0]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator.")


@router.post("/{group_id}/members")
def add_member(
    group_id: str,
    data: AssignMemberPayload,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, lesson_type, max_participants FROM swim_groups WHERE id = %s;",
                    (group_id,),
                )
                group = cur.fetchone()
                if not group:
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")

                cur.execute(
                    "SELECT id, first_name, last_name FROM clients WHERE id = %s;",
                    (data.client_id,),
                )
                client = cur.fetchone()
                if not client:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta.")

                cur.execute(
                    """
                    SELECT 1 FROM group_memberships
                    WHERE swim_group_id = %s AND client_id = %s AND status = 'ACTIVE';
                    """,
                    (group_id, data.client_id),
                )
                if cur.fetchone():
                    raise HTTPException(
                        status_code=409,
                        detail="Ten kursant jest już zapisany do tej grupy.",
                    )

                cur.execute(
                    """
                    SELECT COUNT(*) AS cnt FROM group_memberships
                    WHERE swim_group_id = %s AND status = 'ACTIVE';
                    """,
                    (group_id,),
                )
                active_count = cur.fetchone()["cnt"]

                if group["lesson_type"] == "INDIVIDUAL" and active_count >= 1:
                    raise HTTPException(
                        status_code=409,
                        detail="Zajęcia indywidualne mogą mieć tylko 1 kursanta. Najpierw usuń obecnego kursanta.",
                    )

                if (
                    group["max_participants"] is not None
                    and active_count >= group["max_participants"]
                ):
                    raise HTTPException(
                        status_code=409,
                        detail="Osiągnięto maksymalny limit miejsc w tej grupie.",
                    )

                cur.execute(
                    """
                    INSERT INTO group_memberships (client_id, swim_group_id, status)
                    VALUES (%s, %s, 'ACTIVE');
                    """,
                    (data.client_id, group_id),
                )

                cur.execute(
                    """
                    INSERT INTO bookings (client_id, lesson_session_id, pass_id, status)
                    SELECT %s, ls.id, NULL, 'BOOKED'
                    FROM lesson_sessions ls
                    WHERE ls.swim_group_id = %s
                      AND ls.is_cancelled = FALSE
                      AND ls.start_time >= CURRENT_TIMESTAMP
                    ON CONFLICT (client_id, lesson_session_id) DO NOTHING;
                    """,
                    (data.client_id, group_id),
                )

                if group["lesson_type"] == "INDIVIDUAL":
                    new_name = f"{client['first_name']} {client['last_name']}"
                    cur.execute(
                        "UPDATE swim_groups SET name = %s WHERE id = %s;",
                        (new_name, group_id),
                    )

                conn.commit()
                return _fetch_enriched_groups(cur, group_id)[0]
    except (ForeignKeyViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator grupy lub kursanta.")


@router.delete("/{group_id}/members/{client_id}")
def remove_member(
    group_id: str,
    client_id: str,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            _ensure_groups_schema(conn)
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM swim_groups WHERE id = %s;", (group_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono grupy.")

                cur.execute(
                    """
                    DELETE FROM group_memberships
                    WHERE swim_group_id = %s AND client_id = %s AND status = 'ACTIVE';
                    """,
                    (group_id, client_id),
                )
                conn.commit()
                return _fetch_enriched_groups(cur, group_id)[0]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator.")
