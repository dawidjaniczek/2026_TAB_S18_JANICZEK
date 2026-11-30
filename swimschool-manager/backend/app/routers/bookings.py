from datetime import date
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from psycopg.errors import (
    CheckViolation,
    ForeignKeyViolation,
    InvalidTextRepresentation,
    UniqueViolation,
)
from app.db import get_connection

router = APIRouter(prefix="/api", tags=["Passes & Bookings"])

PassStatus = Literal["ACTIVE", "FROZEN", "EXPIRED", "FINISHED"]
BookingStatus = Literal["BOOKED", "ATTENDED", "CANCELLED_ON_TIME", "NO_SHOW", "RESCHEDULED"]


class BookingStatusUpdate(BaseModel):
    status: BookingStatus


class BookingCreate(BaseModel):
    client_id: str
    lesson_session_id: str
    pass_id: Optional[str] = None


class PassCreate(BaseModel):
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


@router.get("/clients/{client_id}/passes")
def get_client_passes(client_id: str):
    sql = """
        SELECT
            id,
            client_id,
            total_lessons,
            used_lessons,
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
                return cur.fetchall()
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.post("/clients/{client_id}/passes", status_code=201)
def create_client_pass(client_id: str, data: PassCreate):
    if data.total_lessons <= 0:
        raise HTTPException(status_code=400, detail="Liczba lekcji musi być większa od 0.")
    if data.used_lessons < 0 or data.used_lessons > data.total_lessons:
        raise HTTPException(
            status_code=400,
            detail="Liczba wykorzystanych lekcji musi mieścić się między 0 a łączną liczbą lekcji.",
        )
    if data.valid_until < data.valid_from:
        raise HTTPException(
            status_code=400,
            detail="Data końcowa ważności karnetu nie może być wcześniejsza niż początkowa.",
        )

    sql = """
        INSERT INTO passes (client_id, total_lessons, used_lessons, valid_from, valid_until, status)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING
            id,
            client_id,
            total_lessons,
            used_lessons,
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
                    (
                        client_id,
                        data.total_lessons,
                        data.used_lessons,
                        data.valid_from,
                        data.valid_until,
                        data.status,
                    ),
                )
                row = cur.fetchone()
                conn.commit()
                return row
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono klienta.")
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane karnetu.")


@router.patch("/passes/{pass_id}")
def update_pass(pass_id: str, data: PassUpdate):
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
                        used_lessons || '/' || total_lessons AS counter,
                        valid_from,
                        valid_until,
                        status;
                    """,
                    (total_lessons, used_lessons, valid_from, valid_until, status, pass_id),
                )
                row = cur.fetchone()
                conn.commit()
                return row
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane karnetu.")


@router.get("/passes/{pass_id}/lessons")
def get_pass_attended_lessons(pass_id: str):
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
                cur.execute("SELECT id FROM passes WHERE id = %s;", (pass_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono karnetu.")
                cur.execute(sql, (pass_id,))
                return cur.fetchall()
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator karnetu.")


@router.delete("/passes/{pass_id}")
def delete_pass(pass_id: str):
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


@router.get("/bookings")
def list_bookings():
    sql = """
        SELECT
            b.id,
            b.status,
            b.booked_at,
            c.first_name || ' ' || c.last_name AS client_name,
            ls.start_time,
            ls.type AS lesson_type,
            CASE
                WHEN ls.type <> 'INDIVIDUAL' THEN 'grupowe (osobno)'
                ELSE COALESCE(p.used_lessons || '/' || p.total_lessons, 'brak')
            END AS pass_counter
        FROM bookings b
        JOIN clients c ON c.id = b.client_id
        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
        LEFT JOIN passes p ON p.id = b.pass_id
        ORDER BY ls.start_time;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            return cur.fetchall()


@router.post("/bookings", status_code=201)
def create_booking(booking: BookingCreate):
    sql = """
        INSERT INTO bookings (client_id, lesson_session_id, pass_id)
        VALUES (%s, %s, %s)
        RETURNING id, client_id, lesson_session_id, pass_id, booked_at, status;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT type FROM lesson_sessions WHERE id = %s;",
                    (booking.lesson_session_id,),
                )
                session_row = cur.fetchone()
                if not session_row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono zajęć.")

                # Karnet obowiązuje tylko na zajęcia indywidualne
                effective_pass_id = (
                    booking.pass_id if session_row["type"] == "INDIVIDUAL" else None
                )
                cur.execute(sql, (booking.client_id, booking.lesson_session_id, effective_pass_id))
                row = cur.fetchone()
                conn.commit()
                return row
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Klient jest już zapisany na te zajęcia")


@router.patch("/bookings/{booking_id}/attend")
def mark_attended(booking_id: str):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT b.id, b.status, b.pass_id, ls.type AS lesson_type
                FROM bookings b
                JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                WHERE b.id = %s
                FOR UPDATE OF b;
                """,
                (booking_id,),
            )
            booking = cur.fetchone()
            if not booking:
                raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
            if booking["status"] == "ATTENDED":
                raise HTTPException(status_code=400, detail="Obecność została już odnotowana")

            cur.execute(
                "UPDATE bookings SET status = 'ATTENDED' WHERE id = %s;",
                (booking_id,),
            )

            if booking["pass_id"] and booking["lesson_type"] == "INDIVIDUAL":
                cur.execute(
                    """
                    UPDATE passes
                    SET used_lessons = used_lessons + 1,
                        status = CASE
                            WHEN used_lessons + 1 >= total_lessons THEN 'FINISHED'::pass_status
                            ELSE status
                        END
                    WHERE id = %s AND used_lessons < total_lessons;
                    """,
                    (booking["pass_id"],),
                )
            conn.commit()
    return {"booking_id": booking_id, "status": "ATTENDED"}


@router.patch("/bookings/{booking_id}/status")
def update_booking_status(booking_id: str, payload: BookingStatusUpdate):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT b.id, b.status, b.pass_id, ls.type AS lesson_type
                    FROM bookings b
                    JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                    WHERE b.id = %s
                    FOR UPDATE OF b;
                    """,
                    (booking_id,),
                )
                booking = cur.fetchone()
                if not booking:
                    raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji.")

                old_status = booking["status"]
                new_status = payload.status
                if old_status == new_status:
                    return {"booking_id": booking_id, "status": new_status}

                cur.execute(
                    "UPDATE bookings SET status = %s WHERE id = %s;",
                    (new_status, booking_id),
                )

                charged_statuses = {"ATTENDED", "NO_SHOW"}
                was_charged = old_status in charged_statuses
                now_charged = new_status in charged_statuses

                if booking["pass_id"] and booking["lesson_type"] == "INDIVIDUAL":
                    if not was_charged and now_charged:
                        cur.execute(
                            """
                            UPDATE passes
                            SET used_lessons = used_lessons + 1,
                                status = CASE
                                    WHEN used_lessons + 1 >= total_lessons THEN 'FINISHED'::pass_status
                                    ELSE status
                                END
                            WHERE id = %s AND used_lessons < total_lessons;
                            """,
                            (booking["pass_id"],),
                        )
                    elif was_charged and not now_charged:
                        cur.execute(
                            """
                            UPDATE passes
                            SET used_lessons = GREATEST(used_lessons - 1, 0),
                                status = CASE
                                    WHEN status = 'FINISHED' AND GREATEST(used_lessons - 1, 0) < total_lessons
                                        THEN 'ACTIVE'::pass_status
                                    ELSE status
                                END
                            WHERE id = %s;
                            """,
                            (booking["pass_id"],),
                        )

                conn.commit()
        return {"booking_id": booking_id, "status": new_status}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator rezerwacji.")


@router.delete("/bookings/{booking_id}")
def delete_booking(booking_id: str):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT b.id, b.status, b.pass_id, ls.type AS lesson_type
                    FROM bookings b
                    JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                    WHERE b.id = %s
                    FOR UPDATE OF b;
                    """,
                    (booking_id,),
                )
                booking = cur.fetchone()
                if not booking:
                    raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji.")

                if (
                    booking["status"] in ("ATTENDED", "NO_SHOW")
                    and booking["pass_id"]
                    and booking["lesson_type"] == "INDIVIDUAL"
                ):
                    cur.execute(
                        """
                        UPDATE passes
                        SET used_lessons = GREATEST(used_lessons - 1, 0),
                            status = CASE
                                WHEN status = 'FINISHED' AND GREATEST(used_lessons - 1, 0) < total_lessons
                                    THEN 'ACTIVE'::pass_status
                                ELSE status
                            END
                        WHERE id = %s;
                        """,
                        (booking["pass_id"],),
                    )

                cur.execute("DELETE FROM bookings WHERE id = %s;", (booking_id,))
                conn.commit()
                return {"deleted": True, "id": booking_id}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator rezerwacji.")
