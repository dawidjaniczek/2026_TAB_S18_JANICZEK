"""
Automatyczne testy funkcjonalne dla SwimSchool Manager:
1. Numer telefonu klienta przy karnetach, rezerwacjach i zajęciach.
2. Kontrola wpłat za karnety (tworzenie, dopłaty, statusy, filtrowanie).
3. Blokada instruktora — może dodawać/odwoływać/przenosić wyłącznie własne zajęcia (403 dla cudzych).
4. Raporty obecności, raporty wpłat oraz generowanie PDF z wykresami (ReportLab + Matplotlib).

Uruchomienie z katalogu backend/:
    python tests/test_functionality.py
"""

from __future__ import annotations

import sys
from datetime import date, datetime, timedelta
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import HTTPException

from app.db import get_connection
from app.migrations import ensure_schema_and_seed
from app.routers.bookings import list_bookings
from app.routers.contracts import (
    ContractCreate,
    ContractUpdate,
    create_contract,
    delete_contract,
    list_contracts,
    update_contract,
)
from app.routers.groups import router as groups_router
from app.routers.passes import (
    PassCreate,
    PassPaymentRequest,
    create_pass,
    delete_pass,
    get_client_passes,
    list_passes,
    update_pass_payment,
)
from app.routers.reports import (
    export_report_pdf,
    get_attendance_report,
    get_payments_report,
)
from app.routers.schedule import (
    SessionCancelPayload,
    SessionCreate,
    SessionReschedulePayload,
    cancel_session,
    create_session,
    list_sessions,
    reschedule_session,
)

ADMIN_USER = {"id": "00000000-0000-0000-0000-000000000001", "role": "ADMIN", "client_id": None}


def _assert(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def _fetch_test_fixtures() -> dict[str, str]:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, phone FROM clients ORDER BY last_name LIMIT 1;")
            client = cur.fetchone()
            _assert(client is not None, "Brak klienta w bazie do testów.")

            cur.execute("SELECT id FROM facilities ORDER BY name LIMIT 1;")
            fac = cur.fetchone()
            _assert(fac is not None, "Brak obiektu basenowego w bazie do testów.")

            cur.execute(
                """
                SELECT u.id
                FROM instructors i
                JOIN users u ON u.id = i.id
                ORDER BY u.last_name
                LIMIT 2;
                """
            )
            instructors = cur.fetchall()
            _assert(len(instructors) >= 1, "Brak instruktora w bazie do testów.")

            return {
                "client_id": str(client["id"]),
                "client_phone": client["phone"] or "",
                "facility_id": str(fac["id"]),
                "inst_a_id": str(instructors[0]["id"]),
                "inst_b_id": str(instructors[1]["id"])
                if len(instructors) >= 2
                else "00000000-0000-0000-0000-000000000999",
            }


def test_phone_and_pass_payments(fx: dict[str, str]) -> None:
    print("[1/6] Test: telefon klienta przy karnetach oraz kontrola wpłat...")
    today = date.today()
    created_pass_id: str | None = None
    try:
        created = create_pass(
            PassCreate(
                client_id=fx["client_id"],
                total_lessons=10,
                valid_from=today,
                valid_until=today + timedelta(days=30),
                price_amount=400.0,
                paid_amount=150.0,
                payment_method="CASH",
                payment_notes="Test zaliczka",
            ),
            _user=ADMIN_USER,
        )
        created_pass_id = str(created["id"])
        _assert(
            created["payment_status"] == "PARTIAL",
            f"Oczekiwano PARTIAL, jest {created['payment_status']}",
        )
        _assert(
            created["balance_due"] == 250.0,
            f"Oczekiwano balance_due=250, jest {created['balance_due']}",
        )

        all_passes = list_passes(
            client_id=None,
            status=None,
            search=None,
            lesson_category=None,
            payment_status="UNPAID_OR_PARTIAL",
            low_lessons=False,
            expiring_soon=False,
            _user=ADMIN_USER,
        )
        matched = [p for p in all_passes if str(p["id"]) == created_pass_id]
        _assert(
            len(matched) == 1,
            "Nie znaleziono testowego karnetu w filtrze UNPAID_OR_PARTIAL.",
        )
        _assert(
            matched[0].get("client_phone") == fx["client_phone"],
            "Brak lub błędny client_phone w GET /api/passes.",
        )

        if fx["client_phone"]:
            by_phone = list_passes(
                client_id=None,
                status=None,
                search=fx["client_phone"],
                lesson_category=None,
                payment_status=None,
                low_lessons=False,
                expiring_soon=False,
                _user=ADMIN_USER,
            )
            _assert(
                any(str(p["id"]) == created_pass_id for p in by_phone),
                "Wyszukiwanie karnetów po numerze telefonu nie zwróciło wyniku.",
            )

        client_passes = get_client_passes(fx["client_id"], current_user=ADMIN_USER)
        cp_match = [p for p in client_passes if str(p["id"]) == created_pass_id]
        _assert(
            len(cp_match) == 1 and cp_match[0].get("client_phone") == fx["client_phone"],
            "Brak client_phone w GET /api/clients/{id}/passes.",
        )

        updated = update_pass_payment(
            created_pass_id,
            PassPaymentRequest(
                add_payment=250.0,
                payment_method="BLIK",
                payment_notes="Dopłata testowa",
            ),
            _user=ADMIN_USER,
        )
        _assert(
            updated["paid_amount"] == 400.0,
            f"Oczekiwano paid_amount=400, jest {updated['paid_amount']}",
        )
        _assert(
            updated["balance_due"] == 0.0,
            f"Oczekiwano balance_due=0, jest {updated['balance_due']}",
        )
        _assert(
            updated["payment_status"] == "PAID",
            f"Oczekiwano PAID, jest {updated['payment_status']}",
        )
        _assert(
            updated["payment_method"] == "BLIK",
            "Metoda płatności nie została zaktualizowana.",
        )
        _assert(updated["paid_at"] is not None, "Brak znacznika czasu paid_at.")

        bookings = list_bookings(
            status=None, client_id=None, session_id=None, _user=ADMIN_USER
        )
        if bookings:
            _assert("client_phone" in bookings[0], "Brak client_phone w GET /api/bookings.")

        sessions = list_sessions(_user=ADMIN_USER)
        sessions_with_bookings = [s for s in sessions if s.get("bookings")]
        if sessions_with_bookings:
            _assert(
                "client_phone" in sessions_with_bookings[0]["bookings"][0],
                "Brak client_phone w rezerwacjach GET /api/sessions.",
            )
    finally:
        if created_pass_id:
            delete_pass(created_pass_id, _user=ADMIN_USER)
    print("      OK")


def test_instructor_self_only_schedule(fx: dict[str, str]) -> None:
    print("[2/6] Test: ograniczenie instruktora wyłącznie do własnych zajęć...")
    inst_a_user = {"id": fx["inst_a_id"], "role": "INSTRUCTOR", "client_id": None}
    inst_b_user = {"id": fx["inst_b_id"], "role": "INSTRUCTOR", "client_id": None}

    # 1. Próba dodania zajęć innemu instruktorowi -> musi rzucić 403
    blocked_create = False
    try:
        create_session(
            SessionCreate(
                instructor_id=fx["inst_b_id"],
                facility_id=fx["facility_id"],
                start_time=datetime(2099, 5, 15, 17, 0),
                duration_minutes=45,
                type="INDIVIDUAL",
            ),
            current_user=inst_a_user,
        )
    except HTTPException as exc:
        blocked_create = exc.status_code == 403
    _assert(
        blocked_create,
        "Instruktor NIE został zablokowany (403) przy dodawaniu cudzych zajęć!",
    )

    # 2. Dodanie własnych zajęć -> musi się powieść
    created_session_id: str | None = None
    try:
        created = create_session(
            SessionCreate(
                instructor_id=fx["inst_a_id"],
                facility_id=fx["facility_id"],
                start_time=datetime(2099, 5, 15, 17, 0),
                duration_minutes=45,
                type="INDIVIDUAL",
            ),
            current_user=inst_a_user,
        )
        created_session_id = str(created["id"])
        _assert(
            created["instructor_id"] == fx["inst_a_id"],
            "Błędny instructor_id utworzonych zajęć.",
        )

        # 3. Próba odwołania zajęć przez innego instruktora -> 403
        blocked_cancel = False
        try:
            cancel_session(
                created_session_id,
                SessionCancelPayload(is_cancelled=True),
                current_user=inst_b_user,
            )
        except HTTPException as exc:
            blocked_cancel = exc.status_code == 403
        _assert(
            blocked_cancel,
            "Inny instruktor NIE został zablokowany (403) przy odwoływaniu zajęć!",
        )

        # 4. Próba przepisania własnych zajęć na innego instruktora -> 403
        blocked_reassign = False
        try:
            reschedule_session(
                created_session_id,
                SessionReschedulePayload(
                    start_time=datetime(2099, 5, 16, 17, 0),
                    instructor_id=fx["inst_b_id"],
                ),
                current_user=inst_a_user,
            )
        except HTTPException as exc:
            blocked_reassign = exc.status_code == 403
        _assert(
            blocked_reassign,
            "Instruktor NIE został zablokowany (403) przy przepisywaniu zajęć na innego instruktora!",
        )

        # 5. Przeniesienie i odwołanie własnych zajęć -> OK
        rescheduled = reschedule_session(
            created_session_id,
            SessionReschedulePayload(start_time=datetime(2099, 5, 16, 18, 0)),
            current_user=inst_a_user,
        )
        _assert(
            rescheduled["instructor_id"] == fx["inst_a_id"],
            "Nie udało się przenieść własnych zajęć.",
        )

        cancelled = cancel_session(
            created_session_id,
            SessionCancelPayload(is_cancelled=True),
            current_user=inst_a_user,
        )
        _assert(cancelled["is_cancelled"] is True, "Nie udało się odwołać własnych zajęć.")
    finally:
        if created_session_id:
            with get_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM lesson_sessions WHERE id = %s;",
                        (created_session_id,),
                    )
                    conn.commit()
    print("      OK")


def test_attendance_and_payments_reports() -> None:
    print("[3/6] Test: raporty JSON (obecności i wpłaty)...")
    today = date.today()
    att = get_attendance_report(
        year=today.year, month=today.month, period="full", _user=ADMIN_USER
    )
    for key in ("period_label", "summary", "by_group", "by_instructor", "by_client", "daily_trend"):
        _assert(key in att, f"Brak klucza '{key}' w raporcie obecności.")
    _assert("attendance_rate_pct" in att["summary"], "Brak attendance_rate_pct w summary.")

    pay = get_payments_report(
        year=today.year,
        month=today.month,
        period="full",
        scope="all",
        _user=ADMIN_USER,
    )
    for key in ("period_label", "scope", "summary", "by_method", "by_client", "passes"):
        _assert(key in pay, f"Brak klucza '{key}' w raporcie wpłat.")
    for key in ("total_price", "total_paid", "total_due", "passes_count"):
        _assert(key in pay["summary"], f"Brak klucza '{key}' w podsumowaniu wpłat.")
    print("      OK")


def test_pdf_export_with_charts() -> None:
    print("[4/6] Test: generowanie głównego czarno-białego raportu PDF (ReportLab)...")
    today = date.today()
    resp = export_report_pdf(
        year=today.year,
        month=today.month,
        period="full",
        payments_scope="all",
        _user=ADMIN_USER,
    )
    _assert(
        resp.media_type == "application/pdf",
        f"Błędny media_type dla PDF: {resp.media_type}",
    )
    _assert(
        resp.body.startswith(b"%PDF-"),
        "Wygenerowana treść nie jest poprawnym plikiem PDF.",
    )
    _assert(
        len(resp.body) > 1000,
        f"Plik PDF jest podejrzanie mały: {len(resp.body)} B.",
    )
    print(f"      - raport główny PDF (czarno-biały): OK ({len(resp.body)} bajtów)")


def test_instructor_cannot_create_groups() -> None:
    print("[5/6] Test: brak uprawnień instruktora do tworzenia grup (POST /api/groups)...")
    post_group_route = next(
        r for r in groups_router.routes if getattr(r, "path", "") == "/api/groups" and "POST" in getattr(r, "methods", set())
    )
    dep = post_group_route.dependant.dependencies[0].call
    blocked = False
    try:
        dep(current_user={"id": "00000000-0000-0000-0000-000000000002", "role": "INSTRUCTOR"})
    except HTTPException as exc:
        blocked = exc.status_code == 403
    _assert(blocked, "Rola INSTRUCTOR nadal ma uprawnienie do POST /api/groups!")
    print("      OK")


def test_reception_admin_shared_contracts(fx: dict[str, str]) -> None:
    print("[6/6] Test: wspólna baza umów i identyczne uprawnienia Recepcja + Admin...")
    reception_user = {"id": "00000000-0000-0000-0000-000000000003", "role": "RECEPTION", "client_id": None}
    created_id: str | None = None
    try:
        created = create_contract(
            ContractCreate(
                client_id=fx["client_id"],
                title="Umowa_Test_Wspolna.pdf",
                is_signed=True,
            ),
            _user=reception_user,
        )
        created_id = created["id"]

        admin_view = list_contracts(client_id=fx["client_id"], is_signed=None, _user=ADMIN_USER)
        _assert(
            any(c["id"] == created_id for c in admin_view),
            "Umowa dodana przez Recepcję nie jest widoczna dla Admina!",
        )

        updated = update_contract(
            created_id,
            ContractUpdate(title="Umowa_Test_Edytowana.pdf", is_signed=True),
            _user=reception_user,
        )
        _assert(updated["title"] == "Umowa_Test_Edytowana.pdf", "Recepcja nie mogła edytować umowy.")

        deleted = delete_contract(created_id, _user=reception_user)
        _assert(deleted.get("deleted") is True, "Recepcja nie mogła usunąć podpisanej umowy (brak zgodności z Adminem).")
        created_id = None
    finally:
        if created_id:
            delete_contract(created_id, _user=ADMIN_USER)
    print("      OK")


def main() -> None:
    ensure_schema_and_seed()
    fx = _fetch_test_fixtures()
    test_phone_and_pass_payments(fx)
    test_instructor_self_only_schedule(fx)
    test_attendance_and_payments_reports()
    test_pdf_export_with_charts()
    test_instructor_cannot_create_groups()
    test_reception_admin_shared_contracts(fx)
    print("\nWSZYSTKIE TESTY FUNKCJONALNE ZAKOŃCZONE SUKCESEM!")


if __name__ == "__main__":
    main()
