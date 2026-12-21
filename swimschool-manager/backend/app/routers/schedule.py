from datetime import datetime, timedelta
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import ForeignKeyViolation, InvalidTextRepresentation
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Schedule & Groups"])


class SessionCreate(BaseModel):
    instructor_id: str
    facility_id: str
    swim_group_id: Optional[str] = None
    client_id: Optional[str] = None
    pass_id: Optional[str] = None
    start_time: datetime
    duration_minutes: int = 45
    type: str  # INDIVIDUAL, SEMI_INDIVIDUAL, GROUP, AQUAAEROBICS, SPECIAL_EVENT
    repeat_count: int = 1
    repeat_interval_days: int = 7
    auto_enroll_group_members: bool = True


class SessionCancelPayload(BaseModel):
    is_cancelled: bool = True


class SessionReschedulePayload(BaseModel):
    start_time: datetime
    duration_minutes: Optional[int] = None
    facility_id: Optional[str] = None
    instructor_id: Optional[str] = None


def _fetch_enriched_sessions(cur, session_id: Optional[str] = None) -> list[dict[str, Any]]:
    base_sql = """
        SELECT
            ls.id,
            ls.instructor_id,
            ls.facility_id,
            ls.swim_group_id,
            ls.start_time,
            ls.duration_minutes,
            ls.type,
            ls.is_cancelled,
            f.name AS facility_name,
            f.address AS facility_address,
            f.city AS facility_city,
            u.first_name || ' ' || u.last_name AS instructor_name,
            sg.name AS group_name,
            (
                SELECT COUNT(*)::int
                FROM bookings b
                WHERE b.lesson_session_id = ls.id
                  AND b.status IN ('BOOKED', 'RESCHEDULED', 'ATTENDED')
            ) AS booked_count
        FROM lesson_sessions ls
        JOIN facilities f ON f.id = ls.facility_id
        JOIN users u ON u.id = ls.instructor_id
        LEFT JOIN swim_groups sg ON sg.id = ls.swim_group_id
    """
    if session_id:
        cur.execute(base_sql + " WHERE ls.id = %s;", (session_id,))
    else:
        cur.execute(base_sql + " ORDER BY ls.start_time;")

    sessions = cur.fetchall()
    if not sessions:
        return []

    session_ids = [s["id"] for s in sessions]
    cur.execute(
        """
        SELECT
            b.id,
            b.lesson_session_id,
            b.client_id,
            c.first_name || ' ' || c.last_name AS client_name,
            c.phone AS client_phone,
            b.status,
            b.pass_id,
            p.used_lessons AS pass_used_lessons,
            p.total_lessons AS pass_total_lessons,
            COALESCE(p.used_lessons || '/' || p.total_lessons, 'brak') AS pass_counter,
            p.status AS pass_status,
            p.valid_until AS pass_valid_until
        FROM bookings b
        JOIN clients c ON c.id = b.client_id
        LEFT JOIN passes p ON p.id = b.pass_id
        WHERE b.lesson_session_id = ANY(%s)
        ORDER BY c.last_name, c.first_name;
        """,
        (session_ids,),
    )

    bookings_rows = cur.fetchall()
    pass_ids = list({row["pass_id"] for row in bookings_rows if row["pass_id"] is not None})

    lesson_number_by_booking: dict[Any, int] = {}
    if pass_ids:
        cur.execute(
            """
            SELECT
                b.id AS booking_id,
                b.pass_id,
                ls.start_time
            FROM bookings b
            JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
            WHERE b.pass_id = ANY(%s)
              AND ls.type = 'INDIVIDUAL'
              AND ls.is_cancelled = FALSE
              AND b.status <> 'CANCELLED_ON_TIME'
            ORDER BY ls.start_time ASC, b.id ASC;
            """,
            (pass_ids,),
        )
        rows_by_pass: dict[Any, list[dict[str, Any]]] = {}
        for prow in cur.fetchall():
            rows_by_pass.setdefault(prow["pass_id"], []).append(prow)

        for pass_rows in rows_by_pass.values():
            for idx, r in enumerate(pass_rows, start=1):
                lesson_number_by_booking[r["booking_id"]] = idx

    bookings_by_session: dict[Any, list[dict[str, Any]]] = {sid: [] for sid in session_ids}
    for row in bookings_rows:
        bookings_by_session[row["lesson_session_id"]].append(
            {
                "id": str(row["id"]),
                "client_id": str(row["client_id"]),
                "client_name": row["client_name"],
                "client_phone": row["client_phone"],
                "status": row["status"],
                "pass_id": str(row["pass_id"]) if row["pass_id"] else None,
                "pass_used_lessons": row["pass_used_lessons"],
                "pass_total_lessons": row["pass_total_lessons"],
                "pass_counter": row["pass_counter"],
                "pass_status": row["pass_status"],
                "pass_valid_until": row["pass_valid_until"],
                "lesson_number": lesson_number_by_booking.get(row["id"]),
            }
        )

    result: list[dict[str, Any]] = []
    for s in sessions:
        sid = s["id"]
        result.append(
            {
                **s,
                "id": str(sid),
                "instructor_id": str(s["instructor_id"]),
                "facility_id": str(s["facility_id"]),
                "swim_group_id": str(s["swim_group_id"]) if s["swim_group_id"] else None,
                "bookings": bookings_by_session[sid],
            }
        )
    return result


def _has_instructor_conflict(
    cur,
    instructor_id: str,
    start_time: datetime,
    duration_minutes: int,
    exclude_session_id: Optional[str] = None,
) -> bool:
    if exclude_session_id:
        sql = """
            SELECT 1
            FROM lesson_sessions
            WHERE instructor_id = %s
              AND id <> %s
              AND is_cancelled = FALSE
              AND start_time < (%s + (%s * INTERVAL '1 minute'))
              AND (start_time + (duration_minutes * INTERVAL '1 minute')) > %s
            LIMIT 1;
        """
        cur.execute(sql, (instructor_id, exclude_session_id, start_time, duration_minutes, start_time))
    else:
        sql = """
            SELECT 1
            FROM lesson_sessions
            WHERE instructor_id = %s
              AND is_cancelled = FALSE
              AND start_time < (%s + (%s * INTERVAL '1 minute'))
              AND (start_time + (duration_minutes * INTERVAL '1 minute')) > %s
            LIMIT 1;
        """
        cur.execute(sql, (instructor_id, start_time, duration_minutes, start_time))
    return cur.fetchone() is not None


def _find_active_pass_id(cur, client_id: str) -> Optional[str]:
    cur.execute(
        """
        SELECT id
        FROM passes
        WHERE client_id = %s
          AND status = 'ACTIVE'
          AND used_lessons < total_lessons
        ORDER BY valid_until ASC
        LIMIT 1;
        """,
        (client_id,),
    )
    active_pass = cur.fetchone()
    return str(active_pass["id"]) if active_pass else None


@router.get("/facilities")
def list_facilities(_user: dict = Depends(get_current_user)):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, name, address, city FROM facilities ORDER BY name;")
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
            return rows


@router.get("/sessions")
def list_sessions(_user: dict = Depends(get_current_user)):
    with get_connection() as conn:
        with conn.cursor() as cur:
            return _fetch_enriched_sessions(cur)


@router.post("/sessions", status_code=201)
def create_session(
    session: SessionCreate,
    current_user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    if current_user["role"] == "INSTRUCTOR" and session.instructor_id != current_user["id"]:
        raise HTTPException(
            status_code=403,
            detail="Instruktor może dodawać wyłącznie własne zajęcia.",
        )
    if session.duration_minutes <= 0:
        raise HTTPException(status_code=400, detail="Czas trwania zajęć musi być większy od 0.")
    if session.repeat_count < 1 or session.repeat_count > 52:
        raise HTTPException(
            status_code=400,
            detail="Liczba powtórzeń musi mieścić się w przedziale od 1 do 52.",
        )
    if session.repeat_interval_days < 1 or session.repeat_interval_days > 365:
        raise HTTPException(
            status_code=400,
            detail="Odstęp cykliczności musi mieścić się między 1 a 365 dni.",
        )

    occurrences = [
        session.start_time + timedelta(days=i * session.repeat_interval_days)
        for i in range(session.repeat_count)
    ]

    insert_sql = """
        INSERT INTO lesson_sessions (instructor_id, facility_id, swim_group_id, start_time, duration_minutes, type)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Verify no conflict for any occurrence before inserting
                for occ_start in occurrences:
                    if _has_instructor_conflict(
                        cur,
                        session.instructor_id,
                        occ_start,
                        session.duration_minutes,
                    ):
                        formatted = occ_start.strftime("%d.%m.%Y %H:%M")
                        raise HTTPException(
                            status_code=409,
                            detail=f"Konflikt grafiku w terminie {formatted}: instruktor ma już zaplanowane zajęcia.",
                        )

                # Karnety dotyczą wyłącznie zajęć indywidualnych; zajęcia grupowe są rozliczane oddzielnie.
                clients_to_enroll: list[tuple[str, Optional[str]]] = []
                if session.client_id:
                    chosen_pass = (
                        (session.pass_id or _find_active_pass_id(cur, session.client_id))
                        if session.type == "INDIVIDUAL"
                        else None
                    )
                    clients_to_enroll.append((session.client_id, chosen_pass))
                elif session.swim_group_id and session.auto_enroll_group_members:
                    cur.execute(
                        """
                        SELECT client_id
                        FROM group_memberships
                        WHERE swim_group_id = %s AND status = 'ACTIVE';
                        """,
                        (session.swim_group_id,),
                    )
                    for row in cur.fetchall():
                        cid = str(row["client_id"])
                        clients_to_enroll.append((cid, None))

                created_ids: list[str] = []
                for occ_start in occurrences:
                    cur.execute(
                        insert_sql,
                        (
                            session.instructor_id,
                            session.facility_id,
                            session.swim_group_id,
                            occ_start,
                            session.duration_minutes,
                            session.type,
                        ),
                    )
                    new_session_id = str(cur.fetchone()["id"])
                    created_ids.append(new_session_id)

                    for cid, pid in clients_to_enroll:
                        cur.execute(
                            """
                            INSERT INTO bookings (client_id, lesson_session_id, pass_id, status)
                            VALUES (%s, %s, %s, 'BOOKED')
                            ON CONFLICT (client_id, lesson_session_id) DO NOTHING;
                            """,
                            (cid, new_session_id, pid),
                        )

                conn.commit()
                first_enriched = _fetch_enriched_sessions(cur, created_ids[0])[0]
                return {
                    **first_enriched,
                    "created_count": len(created_ids),
                    "created_ids": created_ids,
                }
    except (ForeignKeyViolation, InvalidTextRepresentation):
        raise HTTPException(
            status_code=400,
            detail="Nieprawidłowy identyfikator instruktora, obiektu, grupy lub kursanta.",
        )


@router.patch("/sessions/{session_id}/cancel")
def cancel_session(
    session_id: str,
    payload: Optional[SessionCancelPayload] = None,
    current_user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    target_cancelled = payload.is_cancelled if payload is not None else True
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, instructor_id, start_time, duration_minutes, is_cancelled
                    FROM lesson_sessions
                    WHERE id = %s;
                    """,
                    (session_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono zajęć.")

                if (
                    current_user["role"] == "INSTRUCTOR"
                    and str(existing["instructor_id"]) != current_user["id"]
                ):
                    raise HTTPException(
                        status_code=403,
                        detail="Instruktor może odwoływać i przywracać wyłącznie własne zajęcia.",
                    )

                if not target_cancelled and existing["is_cancelled"]:
                    if _has_instructor_conflict(
                        cur,
                        str(existing["instructor_id"]),
                        existing["start_time"],
                        existing["duration_minutes"],
                        exclude_session_id=session_id,
                    ):
                        raise HTTPException(
                            status_code=409,
                            detail="Nie można przywrócić zajęć: instruktor ma już inne zajęcia w tym terminie.",
                        )

                cur.execute(
                    "UPDATE lesson_sessions SET is_cancelled = %s WHERE id = %s;",
                    (target_cancelled, session_id),
                )

                if target_cancelled:
                    cur.execute(
                        """
                        UPDATE bookings
                        SET status = 'CANCELLED_ON_TIME'
                        WHERE lesson_session_id = %s AND status = 'BOOKED';
                        """,
                        (session_id,),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE bookings
                        SET status = 'BOOKED'
                        WHERE lesson_session_id = %s AND status = 'CANCELLED_ON_TIME';
                        """,
                        (session_id,),
                    )

                conn.commit()
                return _fetch_enriched_sessions(cur, session_id)[0]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator zajęć.")


@router.patch("/sessions/{session_id}/reschedule")
def reschedule_session(
    session_id: str,
    payload: SessionReschedulePayload,
    current_user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, instructor_id, facility_id, duration_minutes
                    FROM lesson_sessions
                    WHERE id = %s;
                    """,
                    (session_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono zajęć.")

                target_instructor = payload.instructor_id or str(existing["instructor_id"])
                if current_user["role"] == "INSTRUCTOR":
                    if str(existing["instructor_id"]) != current_user["id"]:
                        raise HTTPException(
                            status_code=403,
                            detail="Instruktor może przenosić wyłącznie własne zajęcia.",
                        )
                    if target_instructor != current_user["id"]:
                        raise HTTPException(
                            status_code=403,
                            detail="Instruktor nie może przepisywać zajęć na innego instruktora.",
                        )
                target_facility = payload.facility_id or str(existing["facility_id"])
                target_duration = (
                    payload.duration_minutes
                    if payload.duration_minutes is not None
                    else existing["duration_minutes"]
                )
                if target_duration <= 0:
                    raise HTTPException(status_code=400, detail="Czas trwania zajęć musi być większy od 0.")

                if _has_instructor_conflict(
                    cur,
                    target_instructor,
                    payload.start_time,
                    target_duration,
                    exclude_session_id=session_id,
                ):
                    raise HTTPException(
                        status_code=409,
                        detail="Konflikt grafiku: wybrany termin dla instruktora jest już zajęty.",
                    )

                cur.execute(
                    """
                    UPDATE lesson_sessions
                    SET instructor_id = %s,
                        facility_id = %s,
                        start_time = %s,
                        duration_minutes = %s,
                        is_cancelled = FALSE
                    WHERE id = %s;
                    """,
                    (
                        target_instructor,
                        target_facility,
                        payload.start_time,
                        target_duration,
                        session_id,
                    ),
                )

                cur.execute(
                    """
                    UPDATE bookings
                    SET status = 'BOOKED'
                    WHERE lesson_session_id = %s AND status = 'CANCELLED_ON_TIME';
                    """,
                    (session_id,),
                )

                conn.commit()
                return _fetch_enriched_sessions(cur, session_id)[0]
    except (ForeignKeyViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane przeniesienia zajęć.")
