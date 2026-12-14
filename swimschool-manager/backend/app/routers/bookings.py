from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from psycopg.errors import UniqueViolation
from app.db import get_connection
from app.dependencies import require_roles

router = APIRouter(prefix="/api", tags=["Bookings"])


class BookingCreate(BaseModel):
    client_id: str
    lesson_session_id: str
    pass_id: Optional[str] = None


class BookingRescheduleRequest(BaseModel):
    new_lesson_session_id: str


def _validate_booking_inputs(cur, client_id: str, lesson_session_id: str, pass_id: Optional[str]):
    cur.execute("SELECT id, status FROM clients WHERE id = %s;", (client_id,))
    client = cur.fetchone()
    if not client:
        raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")
    if client["status"] != "ACTIVE":
        raise HTTPException(status_code=400, detail="Kursant nie ma aktywnego statusu")

    cur.execute(
        "SELECT id, start_time, is_cancelled FROM lesson_sessions WHERE id = %s;",
        (lesson_session_id,),
    )
    session = cur.fetchone()
    if not session:
        raise HTTPException(status_code=404, detail="Nie znaleziono wybranych zajęć")
    if session["is_cancelled"]:
        raise HTTPException(status_code=400, detail="Wybrane zajęcia są odwołane")

    if pass_id:
        cur.execute(
            """
            SELECT id, client_id, total_lessons, used_lessons, valid_from, valid_until, status
            FROM passes
            WHERE id = %s;
            """,
            (pass_id,),
        )
        p = cur.fetchone()
        if not p or str(p["client_id"]) != client_id:
            raise HTTPException(status_code=400, detail="Wybrany karnet nie należy do kursanta")
        if p["status"] != "ACTIVE":
            raise HTTPException(status_code=400, detail="Wybrany karnet nie jest aktywny")
        if p["used_lessons"] >= p["total_lessons"]:
            raise HTTPException(status_code=400, detail="Karnet nie ma już wolnych wejść")
        session_date = session["start_time"].date()
        if not (p["valid_from"] <= session_date <= p["valid_until"]):
            raise HTTPException(
                status_code=400,
                detail="Termin zajęć wykracza poza okres ważności karnetu",
            )


@router.get("/bookings")
def list_bookings(
    status: Optional[str] = Query(default=None),
    client_id: Optional[str] = Query(default=None),
    session_id: Optional[str] = Query(default=None),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN", "INSTRUCTOR")),
):
    conditions = []
    params: list = []
    if status:
        conditions.append("b.status = %s::booking_status")
        params.append(status)
    if client_id:
        conditions.append("b.client_id = %s")
        params.append(client_id)
    if session_id:
        conditions.append("b.lesson_session_id = %s")
        params.append(session_id)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT
            b.id,
            b.client_id,
            b.lesson_session_id,
            b.pass_id,
            b.status,
            b.booked_at,
            c.first_name || ' ' || c.last_name AS client_name,
            ls.start_time,
            ls.duration_minutes,
            ls.type AS lesson_type,
            ls.is_cancelled,
            f.name AS facility_name,
            u.first_name || ' ' || u.last_name AS instructor_name,
            sg.name AS group_name,
            COALESCE(p.used_lessons || '/' || p.total_lessons, 'brak') AS pass_counter
        FROM bookings b
        JOIN clients c ON c.id = b.client_id
        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
        JOIN facilities f ON f.id = ls.facility_id
        JOIN users u ON u.id = ls.instructor_id
        LEFT JOIN swim_groups sg ON sg.id = ls.swim_group_id
        LEFT JOIN passes p ON p.id = b.pass_id
        {where_clause}
        ORDER BY ls.start_time DESC, c.last_name;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
                r["lesson_session_id"] = str(r["lesson_session_id"])
                r["pass_id"] = str(r["pass_id"]) if r["pass_id"] else None
            return rows


@router.post("/bookings", status_code=201)
def create_booking(
    booking: BookingCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    sql = """
        INSERT INTO bookings (client_id, lesson_session_id, pass_id)
        VALUES (%s, %s, %s)
        RETURNING id, client_id, lesson_session_id, pass_id, booked_at, status;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                _validate_booking_inputs(cur, booking.client_id, booking.lesson_session_id, booking.pass_id)
                cur.execute(sql, (booking.client_id, booking.lesson_session_id, booking.pass_id))
                row = cur.fetchone()
                conn.commit()
                row["id"] = str(row["id"])
                row["client_id"] = str(row["client_id"])
                row["lesson_session_id"] = str(row["lesson_session_id"])
                row["pass_id"] = str(row["pass_id"]) if row["pass_id"] else None
                return row
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Klient jest już zapisany na te zajęcia")


@router.patch("/bookings/{booking_id}/attend")
def mark_attended(
    booking_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN", "INSTRUCTOR")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, status, pass_id FROM bookings WHERE id = %s FOR UPDATE;",
                (booking_id,),
            )
            booking = cur.fetchone()
            if not booking:
                raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
            if booking["status"] == "ATTENDED":
                raise HTTPException(status_code=400, detail="Obecność została już odnotowana")
            if booking["status"] not in ("BOOKED", "RESCHEDULED"):
                raise HTTPException(status_code=400, detail="Nie można potwierdzić obecności dla anulowanej rezerwacji")

            if booking["pass_id"]:
                cur.execute(
                    """
                    UPDATE passes
                    SET used_lessons = used_lessons + 1,
                        status = CASE
                            WHEN used_lessons + 1 >= total_lessons THEN 'FINISHED'::pass_status
                            ELSE status
                        END
                    WHERE id = %s AND status = 'ACTIVE' AND used_lessons < total_lessons
                    RETURNING id;
                    """,
                    (booking["pass_id"],),
                )
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=400,
                        detail="Nie można rozliczyć wejścia: karnet jest nieaktywny lub wyczerpany",
                    )

            cur.execute(
                "UPDATE bookings SET status = 'ATTENDED' WHERE id = %s;",
                (booking_id,),
            )
            conn.commit()
    return {"booking_id": booking_id, "status": "ATTENDED"}


@router.patch("/bookings/{booking_id}/no-show")
def mark_no_show(
    booking_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN", "INSTRUCTOR")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, status FROM bookings WHERE id = %s FOR UPDATE;", (booking_id,))
            booking = cur.fetchone()
            if not booking:
                raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
            if booking["status"] not in ("BOOKED", "RESCHEDULED"):
                raise HTTPException(status_code=400, detail="Można oznaczyć nieobecność tylko dla aktywnej rezerwacji")
            cur.execute("UPDATE bookings SET status = 'NO_SHOW' WHERE id = %s;", (booking_id,))
            conn.commit()
    return {"booking_id": booking_id, "status": "NO_SHOW"}


@router.patch("/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, status FROM bookings WHERE id = %s FOR UPDATE;", (booking_id,))
            booking = cur.fetchone()
            if not booking:
                raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
            if booking["status"] not in ("BOOKED", "RESCHEDULED"):
                raise HTTPException(status_code=400, detail="Można odwołać tylko aktywną rezerwację")
            cur.execute("UPDATE bookings SET status = 'CANCELLED_ON_TIME' WHERE id = %s;", (booking_id,))
            conn.commit()
    return {"booking_id": booking_id, "status": "CANCELLED_ON_TIME"}


@router.patch("/bookings/{booking_id}/reschedule")
def reschedule_booking(
    booking_id: str,
    data: BookingRescheduleRequest,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, client_id, lesson_session_id, pass_id, status FROM bookings WHERE id = %s FOR UPDATE;",
                    (booking_id,),
                )
                booking = cur.fetchone()
                if not booking:
                    raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
                if booking["status"] not in ("BOOKED", "RESCHEDULED"):
                    raise HTTPException(status_code=400, detail="Można przełożyć tylko aktywną rezerwację")
                if str(booking["lesson_session_id"]) == data.new_lesson_session_id:
                    raise HTTPException(status_code=400, detail="Wybrano ten sam termin zajęć")

                _validate_booking_inputs(
                    cur,
                    str(booking["client_id"]),
                    data.new_lesson_session_id,
                    str(booking["pass_id"]) if booking["pass_id"] else None,
                )

                cur.execute(
                    """
                    UPDATE bookings
                    SET lesson_session_id = %s,
                        status = 'RESCHEDULED'
                    WHERE id = %s
                    RETURNING id, client_id, lesson_session_id, pass_id, booked_at, status;
                    """,
                    (data.new_lesson_session_id, booking_id),
                )
                row = cur.fetchone()
                conn.commit()
                row["id"] = str(row["id"])
                row["client_id"] = str(row["client_id"])
                row["lesson_session_id"] = str(row["lesson_session_id"])
                row["pass_id"] = str(row["pass_id"]) if row["pass_id"] else None
                return row
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Kursant ma już rezerwację na docelowe zajęcia")
