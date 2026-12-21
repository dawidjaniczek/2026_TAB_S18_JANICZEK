from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import UniqueViolation
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import require_roles
from app.routers.bookings import _validate_booking_inputs

router = APIRouter(prefix="/api/client", tags=["Client Portal"])


class ClientBookingCreate(BaseModel):
    lesson_session_id: str
    pass_id: Optional[str] = None


class ClientBookingReschedule(BaseModel):
    new_lesson_session_id: str


class ClientContactUpdate(BaseModel):
    email: str
    phone: str


def _get_client_id(current_user: dict) -> str:
    client_id = current_user.get("client_id")
    if not client_id:
        raise HTTPException(
            status_code=404,
            detail="Konto użytkownika nie jest powiązane z kartoteką kursanta. Skontaktuj się z recepcją.",
        )
    return client_id


def _is_minor(birth_date: Optional[date]) -> bool:
    if not birth_date:
        return False
    today = date.today()
    age = today.year - birth_date.year - ((today.month, today.day) < (birth_date.month, birth_date.day))
    return age < 18


@router.get("/me")
def get_my_profile(current_user: dict = Depends(require_roles("USER"))):
    client_id = _get_client_id(current_user)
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
                raise HTTPException(status_code=404, detail="Nie znaleziono kartoteki kursanta")
            client["id"] = str(client["id"])
            client["user_id"] = str(client["user_id"]) if client["user_id"] else None
            client["is_minor"] = _is_minor(client["birth_date"])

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
                    gm.status,
                    COALESCE(
                        (
                            SELECT STRING_AGG(u.first_name || ' ' || u.last_name, ', ' ORDER BY u.last_name)
                            FROM instructor_swim_groups isg
                            JOIN users u ON u.id = isg.instructor_id
                            WHERE isg.swim_group_id = sg.id
                        ),
                        'Brak przypisanego instruktora'
                    ) AS instructors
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
                SELECT id, total_lessons, used_lessons,
                       (total_lessons - used_lessons) AS remaining_lessons,
                       used_lessons || '/' || total_lessons AS counter,
                       valid_from, valid_until, status,
                       price_amount, paid_amount, payment_method, paid_at, payment_notes
                FROM passes
                WHERE client_id = %s AND status = 'ACTIVE'
                ORDER BY valid_until ASC
                LIMIT 1;
                """,
                (client_id,),
            )
            active_pass = cur.fetchone()
            if active_pass:
                active_pass["id"] = str(active_pass["id"])
                price = float(active_pass.get("price_amount") or 0)
                paid = float(active_pass.get("paid_amount") or 0)
                active_pass["price_amount"] = round(price, 2)
                active_pass["paid_amount"] = round(paid, 2)
                active_pass["balance_due"] = round(max(0.0, price - paid), 2)
                active_pass["payment_status"] = (
                    "NOT_SET"
                    if price <= 0 and paid <= 0
                    else "PAID"
                    if paid >= price and paid > 0
                    else "PARTIAL"
                    if paid > 0
                    else "UNPAID"
                )

            cur.execute(
                """
                SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE is_signed = TRUE)::int AS signed,
                    COUNT(*) FILTER (WHERE is_signed = FALSE)::int AS unsigned
                FROM contract_documents
                WHERE client_id = %s;
                """,
                (client_id,),
            )
            contracts_summary = cur.fetchone()

    return {
        **client,
        "account_email": current_user["email"],
        "guardians": guardians,
        "memberships": memberships,
        "active_pass": active_pass,
        "contracts_summary": contracts_summary,
    }


@router.patch("/me")
def update_my_profile_contact(
    data: ClientContactUpdate,
    current_user: dict = Depends(require_roles("USER")),
):
    client_id = _get_client_id(current_user)
    email = data.email.strip()
    phone = data.phone.strip()
    if not email or not phone:
        raise HTTPException(status_code=400, detail="Adres e-mail i numer telefonu są wymagane")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE users SET email = %s, phone = %s WHERE id = %s;",
                    (email, phone, current_user["id"]),
                )
                cur.execute(
                    """
                    UPDATE clients
                    SET email = %s, phone = %s
                    WHERE id = %s
                    RETURNING id, email, phone;
                    """,
                    (email, phone, client_id),
                )
                updated = cur.fetchone()
                conn.commit()
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Podany adres e-mail jest już używany")

    return {"id": str(updated["id"]), "email": updated["email"], "phone": updated["phone"]}


@router.get("/bookings")
def get_my_bookings(current_user: dict = Depends(require_roles("USER"))):
    client_id = _get_client_id(current_user)
    sql = """
        SELECT
            b.id,
            b.lesson_session_id,
            b.pass_id,
            b.status,
            b.booked_at,
            ls.start_time,
            ls.duration_minutes,
            ls.type AS lesson_type,
            ls.is_cancelled,
            f.name AS facility_name,
            f.address AS facility_address,
            f.city AS facility_city,
            u.first_name || ' ' || u.last_name AS instructor_name,
            sg.name AS group_name,
            COALESCE(p.used_lessons || '/' || p.total_lessons, 'brak') AS pass_counter
        FROM bookings b
        JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
        JOIN facilities f ON f.id = ls.facility_id
        JOIN users u ON u.id = ls.instructor_id
        LEFT JOIN swim_groups sg ON sg.id = ls.swim_group_id
        LEFT JOIN passes p ON p.id = b.pass_id
        WHERE b.client_id = %s
        ORDER BY ls.start_time DESC;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (client_id,))
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["lesson_session_id"] = str(r["lesson_session_id"])
                r["pass_id"] = str(r["pass_id"]) if r["pass_id"] else None
            return rows


@router.get("/sessions")
def get_available_sessions(current_user: dict = Depends(require_roles("USER"))):
    client_id = _get_client_id(current_user)
    sql = """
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
            EXISTS(
                SELECT 1
                FROM bookings b
                WHERE b.lesson_session_id = ls.id
                  AND b.client_id = %s
            ) AS already_booked,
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
        WHERE ls.is_cancelled = FALSE
        ORDER BY ls.start_time ASC;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (client_id,))
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["instructor_id"] = str(r["instructor_id"])
                r["facility_id"] = str(r["facility_id"])
                r["swim_group_id"] = str(r["swim_group_id"]) if r["swim_group_id"] else None
                r["bookings"] = []
            return rows


@router.post("/bookings", status_code=201)
def create_my_booking(
    data: ClientBookingCreate,
    current_user: dict = Depends(require_roles("USER")),
):
    client_id = _get_client_id(current_user)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                effective_pass_id = _validate_booking_inputs(
                    cur, client_id, data.lesson_session_id, data.pass_id
                )
                cur.execute(
                    """
                    INSERT INTO bookings (client_id, lesson_session_id, pass_id)
                    VALUES (%s, %s, %s)
                    RETURNING id, client_id, lesson_session_id, pass_id, booked_at, status;
                    """,
                    (client_id, data.lesson_session_id, effective_pass_id),
                )
                row = cur.fetchone()
                conn.commit()
                row["id"] = str(row["id"])
                row["client_id"] = str(row["client_id"])
                row["lesson_session_id"] = str(row["lesson_session_id"])
                row["pass_id"] = str(row["pass_id"]) if row["pass_id"] else None
                return row
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Jesteś już zapisany na te zajęcia")


@router.patch("/bookings/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: str,
    current_user: dict = Depends(require_roles("USER")),
):
    client_id = _get_client_id(current_user)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, status FROM bookings WHERE id = %s AND client_id = %s FOR UPDATE;",
                (booking_id, client_id),
            )
            booking = cur.fetchone()
            if not booking:
                raise HTTPException(status_code=404, detail="Nie znaleziono rezerwacji")
            if booking["status"] not in ("BOOKED", "RESCHEDULED"):
                raise HTTPException(status_code=400, detail="Można odwołać tylko nadchodzącą rezerwację")
            cur.execute(
                "UPDATE bookings SET status = 'CANCELLED_ON_TIME' WHERE id = %s;",
                (booking_id,),
            )
            conn.commit()
    return {"booking_id": booking_id, "status": "CANCELLED_ON_TIME"}


@router.patch("/bookings/{booking_id}/reschedule")
def reschedule_my_booking(
    booking_id: str,
    data: ClientBookingReschedule,
    current_user: dict = Depends(require_roles("USER")),
):
    client_id = _get_client_id(current_user)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, lesson_session_id, pass_id, status
                    FROM bookings
                    WHERE id = %s AND client_id = %s
                    FOR UPDATE;
                    """,
                    (booking_id, client_id),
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
                    client_id,
                    data.new_lesson_session_id,
                    str(booking["pass_id"]) if booking["pass_id"] else None,
                )

                cur.execute(
                    """
                    UPDATE bookings
                    SET lesson_session_id = %s, status = 'RESCHEDULED'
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
        raise HTTPException(status_code=409, detail="Masz już rezerwację na wybrane zajęcia")


@router.get("/passes")
def get_my_passes(current_user: dict = Depends(require_roles("USER"))):
    client_id = _get_client_id(current_user)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id,
                    client_id,
                    total_lessons,
                    used_lessons,
                    (total_lessons - used_lessons) AS remaining_lessons,
                    used_lessons || '/' || total_lessons AS counter,
                    valid_from,
                    valid_until,
                    status,
                    price_amount,
                    paid_amount,
                    payment_method,
                    paid_at,
                    payment_notes
                FROM passes
                WHERE client_id = %s
                ORDER BY valid_until DESC;
                """,
                (client_id,),
            )
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
                price = float(r.get("price_amount") or 0)
                paid = float(r.get("paid_amount") or 0)
                r["price_amount"] = round(price, 2)
                r["paid_amount"] = round(paid, 2)
                r["balance_due"] = round(max(0.0, price - paid), 2)
                r["payment_status"] = (
                    "NOT_SET"
                    if price <= 0 and paid <= 0
                    else "PAID"
                    if paid >= price and paid > 0
                    else "PARTIAL"
                    if paid > 0
                    else "UNPAID"
                )
            return rows


@router.get("/contracts")
def get_my_contracts(current_user: dict = Depends(require_roles("USER"))):
    client_id = _get_client_id(current_user)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    cd.id,
                    cd.client_id,
                    cd.guardian_id,
                    cd.title,
                    cd.template_url,
                    cd.signed_file_url,
                    cd.is_signed,
                    cd.generated_at,
                    CASE
                        WHEN g.id IS NOT NULL THEN g.first_name || ' ' || g.last_name
                        ELSE NULL
                    END AS guardian_name
                FROM contract_documents cd
                LEFT JOIN guardians g ON g.id = cd.guardian_id
                WHERE cd.client_id = %s
                ORDER BY cd.generated_at DESC;
                """,
                (client_id,),
            )
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
                r["guardian_id"] = str(r["guardian_id"]) if r["guardian_id"] else None
            return rows


@router.get("/info")
def get_school_info(_current_user: dict = Depends(require_roles("USER"))):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, name, address, city FROM facilities ORDER BY name;")
            facilities = cur.fetchall()
            for f in facilities:
                f["id"] = str(f["id"])

            cur.execute(
                """
                SELECT
                    sg.id,
                    sg.name,
                    sg.lesson_type,
                    sg.target_skill_level,
                    sg.min_age,
                    sg.max_age,
                    sg.max_participants,
                    (
                        SELECT COUNT(*)::int
                        FROM group_memberships gm
                        WHERE gm.swim_group_id = sg.id AND gm.status = 'ACTIVE'
                    ) AS active_members_count
                FROM swim_groups sg
                ORDER BY sg.name;
                """
            )
            groups = cur.fetchall()
            for g in groups:
                g["id"] = str(g["id"])
                g["instructors"] = []
                g["members"] = []

    announcements = [
        {
            "id": "ann-1",
            "title": "Zasady odwoływania i przekładania zajęć",
            "body": "Rezerwację można odwołać lub przełożyć przed rozpoczęciem zajęć w zakładce „Moje zajęcia”. Odwołanie na czas nie powoduje utraty wejścia z karnetu.",
            "category": "Regulamin",
        },
        {
            "id": "ann-2",
            "title": "Karnety i zamrożenia",
            "body": "Stan wykorzystanych wejść oraz datę ważności sprawdzisz w zakładce „Karnety i umowy”. W celu zamrożenia lub przedłużenia karnetu skontaktuj się z recepcją.",
            "category": "Karnety",
        },
        {
            "id": "ann-3",
            "title": "Umowy dla osób niepełnoletnich",
            "body": "Dla kursantów poniżej 18. roku życia umowy podpisywane są przez przypisanego opiekuna prawnego.",
            "category": "Formalności",
        },
    ]

    return {
        "facilities": facilities,
        "groups": groups,
        "announcements": announcements,
    }
