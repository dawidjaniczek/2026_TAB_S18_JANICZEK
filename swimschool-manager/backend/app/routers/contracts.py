from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import require_roles

router = APIRouter(prefix="/api/contracts", tags=["Contracts"])


class ContractCreate(BaseModel):
    client_id: str
    guardian_id: Optional[str] = None
    title: str
    template_url: Optional[str] = None


class ContractSignRequest(BaseModel):
    signed_file_url: str


@router.get("")
def list_contracts(
    client_id: Optional[str] = Query(default=None),
    is_signed: Optional[bool] = Query(default=None),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    conditions = []
    params: list = []
    if client_id:
        conditions.append("cd.client_id = %s")
        params.append(client_id)
    if is_signed is not None:
        conditions.append("cd.is_signed = %s")
        params.append(is_signed)

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT
            cd.id,
            cd.client_id,
            c.first_name || ' ' || c.last_name AS client_name,
            cd.guardian_id,
            CASE
                WHEN g.id IS NOT NULL THEN g.first_name || ' ' || g.last_name
                ELSE NULL
            END AS guardian_name,
            cd.title,
            cd.template_url,
            cd.signed_file_url,
            cd.is_signed,
            cd.generated_at
        FROM contract_documents cd
        JOIN clients c ON c.id = cd.client_id
        LEFT JOIN guardians g ON g.id = cd.guardian_id
        {where_clause}
        ORDER BY cd.generated_at DESC;
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for r in rows:
                r["id"] = str(r["id"])
                r["client_id"] = str(r["client_id"])
                r["guardian_id"] = str(r["guardian_id"]) if r["guardian_id"] else None
            return rows


@router.post("", status_code=201)
def create_contract(
    data: ContractCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Tytuł umowy jest wymagany")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM clients WHERE id = %s;", (data.client_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")

            if data.guardian_id:
                cur.execute(
                    "SELECT 1 FROM client_guardians WHERE client_id = %s AND guardians_id = %s;",
                    (data.client_id, data.guardian_id),
                )
                if not cur.fetchone():
                    raise HTTPException(
                        status_code=400,
                        detail="Wybrany opiekun nie jest przypisany do tego kursanta",
                    )

            cur.execute(
                """
                INSERT INTO contract_documents (client_id, guardian_id, title, template_url)
                VALUES (%s, %s, %s, %s)
                RETURNING id, client_id, guardian_id, title, template_url, signed_file_url, is_signed, generated_at;
                """,
                (
                    data.client_id,
                    data.guardian_id,
                    title,
                    data.template_url.strip() if data.template_url else None,
                ),
            )
            row = cur.fetchone()
            conn.commit()
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            row["guardian_id"] = str(row["guardian_id"]) if row["guardian_id"] else None
            return row


@router.patch("/{contract_id}/sign")
def sign_contract(
    contract_id: str,
    data: ContractSignRequest,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    signed_url = data.signed_file_url.strip()
    if not signed_url:
        raise HTTPException(status_code=400, detail="Ścieżka do podpisanego dokumentu jest wymagana")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE contract_documents
                SET is_signed = TRUE,
                    signed_file_url = %s
                WHERE id = %s
                RETURNING id, client_id, guardian_id, title, template_url, signed_file_url, is_signed, generated_at;
                """,
                (signed_url, contract_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Nie znaleziono umowy")
            conn.commit()
            row["id"] = str(row["id"])
            row["client_id"] = str(row["client_id"])
            row["guardian_id"] = str(row["guardian_id"]) if row["guardian_id"] else None
            return row


@router.delete("/{contract_id}")
def delete_contract(
    contract_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, is_signed FROM contract_documents WHERE id = %s;",
                (contract_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Nie znaleziono umowy")
            if row["is_signed"]:
                raise HTTPException(status_code=400, detail="Nie można usunąć podpisanej umowy")
            cur.execute("DELETE FROM contract_documents WHERE id = %s;", (contract_id,))
            conn.commit()
    return {"status": "deleted"}
