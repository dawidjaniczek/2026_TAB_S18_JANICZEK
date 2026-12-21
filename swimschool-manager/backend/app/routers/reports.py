from calendar import monthrange
from datetime import date, datetime
from io import BytesIO
from typing import Any, Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from app.db import get_connection
from app.dependencies import require_roles

router = APIRouter(prefix="/api/reports", tags=["Reports"])

MonthPeriod = Literal["full", "first_half", "second_half"]

INDIVIDUAL_RATE = 50.0
PAYMENT_METHOD_LABELS = {
    "CASH": "Gotówka",
    "CARD": "Karta",
    "TRANSFER": "Przelew",
    "BLIK": "BLIK",
}


def _period_bounds(year: int, month: int, period: MonthPeriod) -> tuple[date, date, str]:
    if month < 1 or month > 12:
        raise HTTPException(status_code=400, detail="Miesiąc musi być w zakresie 1–12.")
    last_day = monthrange(year, month)[1]
    if period == "first_half":
        start_d, end_d = date(year, month, 1), date(year, month, 15)
    elif period == "second_half":
        start_d, end_d = date(year, month, 16), date(year, month, last_day)
    else:
        start_d, end_d = date(year, month, 1), date(year, month, last_day)
    label = f"{start_d.strftime('%d.%m.%Y')} – {end_d.strftime('%d.%m.%Y')}"
    return start_d, end_d, label


def _facility_tier(facility_name: str, facility_index: int) -> str:
    lower = (facility_name or "").lower()
    if "obiekt b" in lower or "północ" in lower:
        return "B"
    if "obiekt a" in lower or "central" in lower:
        return "A"
    return "B" if facility_index % 2 == 1 else "A"


def _group_rate(attendees: int, tier: str) -> float:
    if attendees <= 0:
        return 0.0
    if attendees == 1:
        return 50.0
    if attendees == 2:
        return 55.0
    if attendees == 3:
        return 60.0
    if attendees == 4:
        return 70.0 if tier == "A" else 65.0
    if attendees == 5:
        return 75.0 if tier == "A" else 70.0
    if attendees in (6, 7):
        return 80.0 if tier == "A" else 75.0
    return 85.0 if tier == "A" else 80.0


def _compute_attendance_data(year: int, month: int, period: MonthPeriod) -> dict[str, Any]:
    start_d, end_d, period_label = _period_bounds(year, month, period)
    start_ts = datetime(start_d.year, start_d.month, start_d.day, 0, 0, 0)
    end_ts = datetime(end_d.year, end_d.month, end_d.day, 23, 59, 59)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    b.id AS booking_id,
                    b.status,
                    ls.id AS session_id,
                    ls.start_time,
                    ls.type AS lesson_type,
                    ls.is_cancelled,
                    c.id AS client_id,
                    c.first_name || ' ' || c.last_name AS client_name,
                    c.phone AS client_phone,
                    u.id AS instructor_id,
                    u.first_name || ' ' || u.last_name AS instructor_name,
                    COALESCE(sg.name, CASE WHEN ls.type = 'INDIVIDUAL' THEN 'Zajęcia indywidualne' ELSE 'Bez grupy' END) AS group_name
                FROM bookings b
                JOIN lesson_sessions ls ON ls.id = b.lesson_session_id
                JOIN clients c ON c.id = b.client_id
                JOIN users u ON u.id = ls.instructor_id
                LEFT JOIN swim_groups sg ON sg.id = ls.swim_group_id
                WHERE ls.start_time >= %s AND ls.start_time <= %s
                ORDER BY ls.start_time ASC;
                """,
                (start_ts, end_ts),
            )
            rows = cur.fetchall()

    summary = {
        "total_bookings": len(rows),
        "attended": 0,
        "no_show": 0,
        "cancelled_on_time": 0,
        "booked": 0,
        "rescheduled": 0,
        "attendance_rate_pct": 0.0,
    }

    by_group_map: dict[str, dict[str, Any]] = {}
    by_inst_map: dict[str, dict[str, Any]] = {}
    by_client_map: dict[str, dict[str, Any]] = {}
    daily_map: dict[str, dict[str, Any]] = {}

    for r in rows:
        st = r["status"]
        if st == "ATTENDED":
            summary["attended"] += 1
        elif st == "NO_SHOW":
            summary["no_show"] += 1
        elif st == "CANCELLED_ON_TIME":
            summary["cancelled_on_time"] += 1
        elif st == "BOOKED":
            summary["booked"] += 1
        elif st == "RESCHEDULED":
            summary["rescheduled"] += 1

        # Group bucket
        g_key = r["group_name"]
        g_entry = by_group_map.setdefault(
            g_key,
            {
                "group_name": g_key,
                "lesson_type": r["lesson_type"],
                "session_ids": set(),
                "total_bookings": 0,
                "attended": 0,
                "no_show": 0,
                "cancelled": 0,
            },
        )
        g_entry["session_ids"].add(str(r["session_id"]))
        g_entry["total_bookings"] += 1
        if st == "ATTENDED":
            g_entry["attended"] += 1
        elif st == "NO_SHOW":
            g_entry["no_show"] += 1
        elif st == "CANCELLED_ON_TIME":
            g_entry["cancelled"] += 1

        # Instructor bucket
        iid = str(r["instructor_id"])
        i_entry = by_inst_map.setdefault(
            iid,
            {
                "instructor_id": iid,
                "instructor_name": r["instructor_name"],
                "session_ids": set(),
                "total_bookings": 0,
                "attended": 0,
                "no_show": 0,
                "booked": 0,
            },
        )
        i_entry["session_ids"].add(str(r["session_id"]))
        i_entry["total_bookings"] += 1
        if st == "ATTENDED":
            i_entry["attended"] += 1
        elif st == "NO_SHOW":
            i_entry["no_show"] += 1
        elif st in ("BOOKED", "RESCHEDULED"):
            i_entry["booked"] += 1

        # Client bucket
        cid = str(r["client_id"])
        c_entry = by_client_map.setdefault(
            cid,
            {
                "client_id": cid,
                "client_name": r["client_name"],
                "client_phone": r["client_phone"],
                "total_bookings": 0,
                "attended": 0,
                "no_show": 0,
                "cancelled": 0,
            },
        )
        c_entry["total_bookings"] += 1
        if st == "ATTENDED":
            c_entry["attended"] += 1
        elif st == "NO_SHOW":
            c_entry["no_show"] += 1
        elif st == "CANCELLED_ON_TIME":
            c_entry["cancelled"] += 1

        # Daily trend
        day_str = r["start_time"].strftime("%Y-%m-%d")
        d_entry = daily_map.setdefault(
            day_str,
            {"date": day_str, "attended": 0, "no_show": 0, "booked": 0},
        )
        if st == "ATTENDED":
            d_entry["attended"] += 1
        elif st == "NO_SHOW":
            d_entry["no_show"] += 1
        elif st in ("BOOKED", "RESCHEDULED"):
            d_entry["booked"] += 1

    resolved_total = summary["attended"] + summary["no_show"]
    summary["attendance_rate_pct"] = (
        round((summary["attended"] / resolved_total) * 100.0, 1)
        if resolved_total > 0
        else 0.0
    )

    by_group = []
    for entry in sorted(by_group_map.values(), key=lambda x: x["group_name"].lower()):
        res = entry["attended"] + entry["no_show"]
        by_group.append(
            {
                "group_name": entry["group_name"],
                "lesson_type": entry["lesson_type"],
                "sessions_count": len(entry["session_ids"]),
                "total_bookings": entry["total_bookings"],
                "attended": entry["attended"],
                "no_show": entry["no_show"],
                "cancelled": entry["cancelled"],
                "attendance_rate_pct": round((entry["attended"] / res) * 100.0, 1)
                if res > 0
                else 0.0,
            }
        )

    by_instructor = []
    for entry in sorted(by_inst_map.values(), key=lambda x: x["instructor_name"].lower()):
        res = entry["attended"] + entry["no_show"]
        by_instructor.append(
            {
                "instructor_id": entry["instructor_id"],
                "instructor_name": entry["instructor_name"],
                "sessions_count": len(entry["session_ids"]),
                "total_bookings": entry["total_bookings"],
                "attended": entry["attended"],
                "no_show": entry["no_show"],
                "booked": entry["booked"],
                "attendance_rate_pct": round((entry["attended"] / res) * 100.0, 1)
                if res > 0
                else 0.0,
            }
        )

    by_client = []
    for entry in sorted(by_client_map.values(), key=lambda x: x["client_name"].lower()):
        res = entry["attended"] + entry["no_show"]
        by_client.append(
            {
                "client_id": entry["client_id"],
                "client_name": entry["client_name"],
                "client_phone": entry["client_phone"],
                "total_bookings": entry["total_bookings"],
                "attended": entry["attended"],
                "no_show": entry["no_show"],
                "cancelled": entry["cancelled"],
                "attendance_rate_pct": round((entry["attended"] / res) * 100.0, 1)
                if res > 0
                else 0.0,
            }
        )

    daily_trend = [daily_map[k] for k in sorted(daily_map.keys())]

    return {
        "period_label": period_label,
        "summary": summary,
        "by_group": by_group,
        "by_instructor": by_instructor,
        "by_client": by_client,
        "daily_trend": daily_trend,
    }


def _compute_payments_data(
    year: int,
    month: int,
    period: MonthPeriod,
    scope: Literal["period", "all"] = "all",
) -> dict[str, Any]:
    start_d, end_d, period_label = _period_bounds(year, month, period)

    with get_connection() as conn:
        with conn.cursor() as cur:
            if scope == "period":
                cur.execute(
                    """
                    SELECT
                        p.id AS pass_id,
                        p.client_id,
                        c.first_name || ' ' || c.last_name AS client_name,
                        c.phone AS client_phone,
                        p.used_lessons || '/' || p.total_lessons AS counter,
                        p.valid_from,
                        p.valid_until,
                        p.status,
                        p.price_amount,
                        p.paid_amount,
                        p.payment_method,
                        p.paid_at,
                        p.payment_notes
                    FROM passes p
                    JOIN clients c ON c.id = p.client_id
                    WHERE (p.paid_at IS NOT NULL AND p.paid_at::date BETWEEN %s AND %s)
                       OR (p.valid_from BETWEEN %s AND %s)
                    ORDER BY p.paid_at DESC NULLS LAST, p.valid_from DESC, c.last_name;
                    """,
                    (start_d, end_d, start_d, end_d),
                )
            else:
                cur.execute(
                    """
                    SELECT
                        p.id AS pass_id,
                        p.client_id,
                        c.first_name || ' ' || c.last_name AS client_name,
                        c.phone AS client_phone,
                        p.used_lessons || '/' || p.total_lessons AS counter,
                        p.valid_from,
                        p.valid_until,
                        p.status,
                        p.price_amount,
                        p.paid_amount,
                        p.payment_method,
                        p.paid_at,
                        p.payment_notes
                    FROM passes p
                    JOIN clients c ON c.id = p.client_id
                    ORDER BY p.paid_at DESC NULLS LAST, p.valid_from DESC, c.last_name;
                    """
                )
            rows = cur.fetchall()

    summary = {
        "passes_count": len(rows),
        "total_price": 0.0,
        "total_paid": 0.0,
        "total_due": 0.0,
        "paid_count": 0,
        "partial_count": 0,
        "unpaid_count": 0,
        "not_set_count": 0,
    }
    by_method_map: dict[str, dict[str, Any]] = {}
    by_client_map: dict[str, dict[str, Any]] = {}
    passes_list: list[dict[str, Any]] = []

    for r in rows:
        price = round(float(r["price_amount"] or 0), 2)
        paid = round(float(r["paid_amount"] or 0), 2)
        due = round(max(0.0, price - paid), 2)

        if price <= 0 and paid <= 0:
            pstatus = "NOT_SET"
            summary["not_set_count"] += 1
        elif paid >= price and paid > 0:
            pstatus = "PAID"
            summary["paid_count"] += 1
        elif paid > 0:
            pstatus = "PARTIAL"
            summary["partial_count"] += 1
        else:
            pstatus = "UNPAID"
            summary["unpaid_count"] += 1

        summary["total_price"] = round(summary["total_price"] + price, 2)
        summary["total_paid"] = round(summary["total_paid"] + paid, 2)
        summary["total_due"] = round(summary["total_due"] + due, 2)

        if paid > 0:
            m_key = r["payment_method"] or "INNA"
            m_label = PAYMENT_METHOD_LABELS.get(m_key, m_key)
            m_entry = by_method_map.setdefault(
                m_key, {"method": m_label, "count": 0, "total_paid": 0.0}
            )
            m_entry["count"] += 1
            m_entry["total_paid"] = round(m_entry["total_paid"] + paid, 2)

        cid = str(r["client_id"])
        c_entry = by_client_map.setdefault(
            cid,
            {
                "client_id": cid,
                "client_name": r["client_name"],
                "client_phone": r["client_phone"],
                "passes_count": 0,
                "total_price": 0.0,
                "total_paid": 0.0,
                "balance_due": 0.0,
            },
        )
        c_entry["passes_count"] += 1
        c_entry["total_price"] = round(c_entry["total_price"] + price, 2)
        c_entry["total_paid"] = round(c_entry["total_paid"] + paid, 2)
        c_entry["balance_due"] = round(c_entry["balance_due"] + due, 2)

        passes_list.append(
            {
                "pass_id": str(r["pass_id"]),
                "client_id": cid,
                "client_name": r["client_name"],
                "client_phone": r["client_phone"],
                "counter": r["counter"],
                "valid_from": r["valid_from"],
                "valid_until": r["valid_until"],
                "status": r["status"],
                "price_amount": price,
                "paid_amount": paid,
                "balance_due": due,
                "payment_status": pstatus,
                "payment_method": r["payment_method"],
                "paid_at": r["paid_at"],
                "payment_notes": r["payment_notes"],
            }
        )

    by_client = sorted(
        by_client_map.values(),
        key=lambda x: (-x["balance_due"], x["client_name"].lower()),
    )
    by_method = sorted(by_method_map.values(), key=lambda x: -x["total_paid"])

    return {
        "period_label": period_label if scope == "period" else "Wszystkie karnety",
        "scope": scope,
        "summary": summary,
        "by_method": by_method,
        "by_client": by_client,
        "passes": passes_list,
    }


def _compute_instructors_earnings_data(
    year: int, month: int, period: MonthPeriod
) -> list[dict[str, Any]]:
    start_d, end_d, _ = _period_bounds(year, month, period)
    start_ts = datetime(start_d.year, start_d.month, start_d.day, 0, 0, 0)
    end_ts = datetime(end_d.year, end_d.month, end_d.day, 23, 59, 59)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, name FROM facilities ORDER BY name;")
            facilities = cur.fetchall()
            tier_by_fac = {
                str(f["id"]): _facility_tier(f["name"], idx)
                for idx, f in enumerate(facilities)
            }

            cur.execute(
                """
                SELECT u.id, u.first_name || ' ' || u.last_name AS full_name
                FROM instructors i
                JOIN users u ON u.id = i.id
                ORDER BY u.last_name, u.first_name;
                """
            )
            instructors = cur.fetchall()

            cur.execute(
                """
                SELECT
                    ls.id,
                    ls.instructor_id,
                    ls.facility_id,
                    ls.type,
                    COUNT(b.id) FILTER (WHERE b.status = 'ATTENDED')::int AS attended_cnt,
                    COUNT(b.id) FILTER (WHERE b.status = 'NO_SHOW')::int AS noshow_cnt,
                    COUNT(b.id) FILTER (WHERE b.status = 'BOOKED')::int AS booked_cnt,
                    COUNT(b.id)::int AS total_b
                FROM lesson_sessions ls
                LEFT JOIN bookings b ON b.lesson_session_id = ls.id
                WHERE ls.is_cancelled = FALSE
                  AND ls.start_time >= %s AND ls.start_time <= %s
                GROUP BY ls.id, ls.instructor_id, ls.facility_id, ls.type;
                """,
                (start_ts, end_ts),
            )
            sessions = cur.fetchall()

    sessions_by_inst: dict[str, list[dict[str, Any]]] = {}
    for s in sessions:
        sessions_by_inst.setdefault(str(s["instructor_id"]), []).append(s)

    result: list[dict[str, Any]] = []
    for inst in instructors:
        iid = str(inst["id"])
        inst_sessions = sessions_by_inst.get(iid, [])
        ind_count = 0
        grp_modules = 0
        grp_earnings = 0.0
        attended_total = 0
        noshow_total = 0

        for s in inst_sessions:
            attended_total += s["attended_cnt"]
            noshow_total += s["noshow_cnt"]
            if s["type"] == "INDIVIDUAL":
                has_cancelled_only = (
                    s["total_b"] > 0 and s["attended_cnt"] == 0 and s["booked_cnt"] == 0
                )
                if not has_cancelled_only:
                    ind_count += 1
            else:
                has_att = s["attended_cnt"] > 0 or s["noshow_cnt"] > 0
                eff = s["attended_cnt"] if has_att else s["booked_cnt"]
                if eff > 0:
                    tier = tier_by_fac.get(str(s["facility_id"]), "A")
                    grp_modules += 1
                    grp_earnings += _group_rate(eff, tier)

        ind_earnings = round(ind_count * INDIVIDUAL_RATE, 2)
        grp_earnings = round(grp_earnings, 2)
        result.append(
            {
                "instructor_id": iid,
                "instructor_name": inst["full_name"],
                "attended_total": attended_total,
                "noshow_total": noshow_total,
                "individual_count": ind_count,
                "individual_earnings": ind_earnings,
                "group_modules": grp_modules,
                "group_earnings": grp_earnings,
                "total_earnings": round(ind_earnings + grp_earnings, 2),
            }
        )
    return result


def _fmt_pln(val: float) -> str:
    return f"{val:,.2f} zł".replace(",", " ").replace(".", ",")


@router.get("/attendance")
def get_attendance_report(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    period: MonthPeriod = Query(default="full"),
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION", "INSTRUCTOR")),
):
    return _compute_attendance_data(year, month, period)


@router.get("/payments")
def get_payments_report(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    period: MonthPeriod = Query(default="full"),
    scope: Literal["period", "all"] = Query(default="all"),
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION")),
):
    return _compute_payments_data(year, month, period, scope)


def _resolve_utf8_fonts() -> tuple[str, str]:
    """Znajduje czcionkę TrueType obsługującą polskie znaki (DejaVu Sans lub systemowy Arial)."""
    from pathlib import Path

    try:
        from matplotlib import font_manager

        return (
            font_manager.findfont("DejaVu Sans"),
            font_manager.findfont("DejaVu Sans:weight=bold"),
        )
    except Exception:
        pass

    candidates = [
        (Path("C:/Windows/Fonts/arial.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")),
        (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")),
    ]
    for reg, bold in candidates:
        if reg.is_file() and bold.is_file():
            return str(reg), str(bold)
    raise HTTPException(
        status_code=503,
        detail="Nie znaleziono czcionki obsługującej polskie znaki (DejaVu Sans / Arial).",
    )


@router.get("/export/pdf")
def export_report_pdf(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    period: MonthPeriod = Query(default="full"),
    payments_scope: Literal["period", "all"] = Query(default="all"),
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION")),
):
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
        from reportlab.platypus import (
            HRFlowable,
            Paragraph,
            SimpleDocTemplate,
            Spacer,
            Table,
            TableStyle,
        )
    except ImportError:
        raise HTTPException(
            status_code=503,
            detail="Brak biblioteki raportowej (reportlab). Zainstaluj: pip install -r requirements.txt",
        )

    # Rejestracja czcionki UTF-8 (polskie znaki)
    font_regular, font_bold = _resolve_utf8_fonts()
    if "AquaSans" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("AquaSans", font_regular))
    if "AquaSans-Bold" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("AquaSans-Bold", font_bold))

    _, _, period_label = _period_bounds(year, month, period)
    attendance = _compute_attendance_data(year, month, period)
    payments = _compute_payments_data(year, month, period, payments_scope)
    instructors_data = _compute_instructors_earnings_data(year, month, period)

    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"AQUA MANAGER - Raport {period_label}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "PlainTitle",
        parent=styles["Title"],
        fontName="AquaSans-Bold",
        fontSize=14,
        textColor=colors.black,
        alignment=0,
        spaceAfter=2,
    )
    subtitle_style = ParagraphStyle(
        "PlainSubtitle",
        parent=styles["Normal"],
        fontName="AquaSans",
        fontSize=9,
        textColor=colors.black,
        spaceAfter=8,
    )
    h2_style = ParagraphStyle(
        "PlainH2",
        parent=styles["Heading2"],
        fontName="AquaSans-Bold",
        fontSize=11,
        textColor=colors.black,
        spaceBefore=10,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "PlainBody",
        parent=styles["Normal"],
        fontName="AquaSans",
        fontSize=8.5,
        leading=12,
        textColor=colors.black,
        spaceAfter=5,
    )

    def _plain_table(rows_data: list[list[str]], col_widths: list[float]) -> Table:
        tbl = Table(rows_data, colWidths=col_widths, repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, 0), "AquaSans-Bold"),
                    ("FONTNAME", (0, 1), (-1, -1), "AquaSans"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("TEXTCOLOR", (0, 0), (-1, -1), colors.black),
                    ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                    ("LINEABOVE", (0, 0), (-1, 0), 0.8, colors.black),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.8, colors.black),
                    ("LINEBELOW", (0, 1), (-1, -2), 0.25, colors.grey),
                    ("LINEBELOW", (0, -1), (-1, -1), 0.6, colors.black),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ]
            )
        )
        return tbl

    story: list[Any] = [
        Paragraph("AQUA MANAGER — Raport główny", title_style),
        Paragraph(
            f"Okres: {period_label} | Wygenerowano: {datetime.now().strftime('%d.%m.%Y %H:%M')}",
            subtitle_style,
        ),
        HRFlowable(width="100%", thickness=0.8, color=colors.black, spaceAfter=6),
    ]

    # --- SEKCJA 1: OBECNOŚCI ---
    s = attendance["summary"]
    story.append(Paragraph("1. Obecności", h2_style))
    story.append(
        Paragraph(
            f"Rezerwacje: {s['total_bookings']} | "
            f"Obecni: {s['attended']} | "
            f"Nieobecni: {s['no_show']} | "
            f"Odwołane na czas: {s['cancelled_on_time']} | "
            f"Oczekujące: {s['booked']} | "
            f"Frekwencja: {s['attendance_rate_pct']}%",
            body_style,
        )
    )
    if attendance["by_group"]:
        g_rows = [["Grupa / Typ", "Zajęcia", "Obecni", "Nieob.", "Odwołane", "Frekwencja"]]
        for g in attendance["by_group"]:
            g_rows.append(
                [
                    g["group_name"],
                    str(g["sessions_count"]),
                    str(g["attended"]),
                    str(g["no_show"]),
                    str(g["cancelled"]),
                    f"{g['attendance_rate_pct']}%",
                ]
            )
        story.append(_plain_table(g_rows, [64 * mm, 20 * mm, 22 * mm, 20 * mm, 24 * mm, 28 * mm]))
        story.append(Spacer(1, 4 * mm))

    if attendance["by_client"]:
        c_rows = [["Kursant", "Telefon", "Łącznie", "Obecni", "Nieob.", "Frekwencja"]]
        for c in attendance["by_client"][:40]:
            c_rows.append(
                [
                    c["client_name"],
                    c["client_phone"] or "-",
                    str(c["total_bookings"]),
                    str(c["attended"]),
                    str(c["no_show"]),
                    f"{c['attendance_rate_pct']}%",
                ]
            )
        story.append(_plain_table(c_rows, [56 * mm, 32 * mm, 22 * mm, 22 * mm, 20 * mm, 26 * mm]))
        story.append(Spacer(1, 5 * mm))

    # --- SEKCJA 2: WPŁATY ZA KARNETY ---
    ps = payments["summary"]
    story.append(Paragraph("2. Wpłaty za karnety", h2_style))
    methods_summary = (
        " | ".join(f"{m['method']}: {_fmt_pln(m['total_paid'])} ({m['count']})" for m in payments["by_method"])
        if payments["by_method"]
        else "brak wpłat"
    )
    story.append(
        Paragraph(
            f"Zakres: {payments['period_label']} | Karnety: {ps['passes_count']} | "
            f"Wartość: {_fmt_pln(ps['total_price'])} | "
            f"Wpłacono: {_fmt_pln(ps['total_paid'])} | "
            f"Do zapłaty: {_fmt_pln(ps['total_due'])}<br/>"
            f"Metody płatności: {methods_summary}",
            body_style,
        )
    )
    if payments["passes"]:
        p_rows = [["Kursant", "Telefon", "Wejścia", "Cena", "Wpłacono", "Do zapłaty"]]
        for item in payments["passes"][:50]:
            p_rows.append(
                [
                    item["client_name"],
                    item["client_phone"] or "-",
                    item["counter"],
                    _fmt_pln(item["price_amount"]),
                    _fmt_pln(item["paid_amount"]),
                    _fmt_pln(item["balance_due"]),
                ]
            )
        story.append(_plain_table(p_rows, [46 * mm, 28 * mm, 20 * mm, 28 * mm, 28 * mm, 28 * mm]))
        story.append(Spacer(1, 5 * mm))

    # --- SEKCJA 3: INSTRUKTORZY I ZAROBKI ---
    story.append(Paragraph("3. Instruktorzy — odbyte zajęcia i przewidywany zarobek", h2_style))
    grand_total = sum(r["total_earnings"] for r in instructors_data)
    story.append(
        Paragraph(
            f"Łączny przewidywany zarobek instruktorów w okresie: {_fmt_pln(grand_total)}",
            body_style,
        )
    )
    if instructors_data:
        i_rows = [["Instruktor", "Obecni", "Nieob.", "Indyw.", "Grupowe", "Razem"]]
        for r in instructors_data:
            i_rows.append(
                [
                    r["instructor_name"],
                    str(r["attended_total"]),
                    str(r["noshow_total"]),
                    _fmt_pln(r["individual_earnings"]),
                    _fmt_pln(r["group_earnings"]),
                    _fmt_pln(r["total_earnings"]),
                ]
            )
        story.append(_plain_table(i_rows, [52 * mm, 20 * mm, 20 * mm, 28 * mm, 28 * mm, 30 * mm]))

    doc.build(story)
    pdf_bytes = buf.getvalue()
    filename = f"raport_glowny_{year}_{month:02d}_{period}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
