from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Schedule & Groups"])


class SessionCreate(BaseModel):
    instructor_id: str
    facility_id: str
    swim_group_id: Optional[str] = None
    start_time: datetime
    duration_minutes: int = 45
    type: str


@router.get("/facilities")
def list_facilities(_user: dict = Depends(get_current_user)):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, name, address, city FROM facilities ORDER BY name;")
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
            return rows


@router.get("/instructors")
def list_instructors(_user: dict = Depends(get_current_user)):
    sql = """
        SELECT u.id, u.first_name, u.last_name, u.email, u.phone
        FROM instructors i
        JOIN users u ON u.id = i.id
        ORDER BY u.last_name, u.first_name;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
            return rows


@router.get("/groups")
def list_groups(_user: dict = Depends(get_current_user)):
    sql = """
        SELECT
            sg.id,
            sg.name,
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
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
            return rows


@router.get("/sessions")
def list_sessions(_user: dict = Depends(get_current_user)):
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
        ORDER BY ls.start_time;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["instructor_id"] = str(r["instructor_id"])
                r["facility_id"] = str(r["facility_id"])
                r["swim_group_id"] = str(r["swim_group_id"]) if r["swim_group_id"] else None
            return rows


@router.post("/sessions", status_code=201)
def create_session(
    session: SessionCreate,
    _user: dict = Depends(require_roles("ADMIN", "INSTRUCTOR", "RECEPTION")),
):
    conflict_sql = """
        SELECT 1
        FROM lesson_sessions
        WHERE instructor_id = %s
          AND is_cancelled = FALSE
          AND start_time < (%s + (%s * INTERVAL '1 minute'))
          AND (start_time + (duration_minutes * INTERVAL '1 minute')) > %s
        LIMIT 1;
    """
    insert_sql = """
        INSERT INTO lesson_sessions (instructor_id, facility_id, swim_group_id, start_time, duration_minutes, type)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id, instructor_id, facility_id, swim_group_id, start_time, duration_minutes, type, is_cancelled;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                conflict_sql,
                (session.instructor_id, session.start_time, session.duration_minutes, session.start_time),
            )
            if cur.fetchone():
                raise HTTPException(
                    status_code=409,
                    detail="Konflikt grafiku: instruktor ma już zaplanowane zajęcia w tym terminie",
                )
            cur.execute(
                insert_sql,
                (
                    session.instructor_id,
                    session.facility_id,
                    session.swim_group_id,
                    session.start_time,
                    session.duration_minutes,
                    session.type,
                ),
            )
            row = cur.fetchone()
            conn.commit()
            row["id"] = str(row["id"])
            row["instructor_id"] = str(row["instructor_id"])
            row["facility_id"] = str(row["facility_id"])
            row["swim_group_id"] = str(row["swim_group_id"]) if row["swim_group_id"] else None
            return row
