from datetime import date, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Passes"])


class PassCreate(BaseModel):
    client_id: str
    total_lessons: int
    valid_from: date
    valid_until: date


class PassFreezeRequest(BaseModel):
    freeze: bool = True
    extend_days: int = 0


class PassExtendRequest(BaseModel):
    new_valid_until: date


@router.get("/passes")
def list_passes(
    client_id: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    conditions = []
    params: list = []
    if client_id:
        conditions.append("p.client_id = %s")
        params.append(client_id)
    if status:
        conditions.append("p.status = %s::pass_status")
        params.append(status)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT
            p.id,
            p.client_id,
            c.first_name || ' ' || c.last_name AS client_name,
            p.total_lessons,
            p.used_lessons,
            (p.total_lessons - p.used_lessons) AS remaining_lessons,
            p.used_lessons || '/' || p.total_lessons AS counter,
            p.valid_from,
            p.valid_until,
            p.status
        FROM passes p
        JOIN clients c ON c.id = p.client_id
        {where_clause}
        ORDER BY p.valid_until DESC, c.last_name;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
            return rows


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
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (client_id,))
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
            return rows


@router.post("/passes", status_code=201)
def create_pass(
    data: PassCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if data.total_lessons <= 0:
        raise HTTPException(status_code=400, detail="Liczba lekcji w karnecie musi być większa od 0")
    if data.valid_until < data.valid_from:
        raise HTTPException(status_code=400, detail="Data końcowa ważności nie może być wcześniejsza niż początkowa")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM clients WHERE id = %s;", (data.client_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")

            cur.execute(
                """
                INSERT INTO passes (client_id, total_lessons, used_lessons, valid_from, valid_until, status)
                VALUES (%s, %s, 0, %s, %s, 'ACTIVE')
                RETURNING id, client_id, total_lessons, used_lessons,
                          (total_lessons - used_lessons) AS remaining_lessons,
                          used_lessons || '/' || total_lessons AS counter,
                          valid_from, valid_until, status;
                """,
                (data.client_id, data.total_lessons, data.valid_from, data.valid_until),
            )
            row = cur.fetchone()
            conn.commit()
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            return row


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
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            return row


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
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            return row
