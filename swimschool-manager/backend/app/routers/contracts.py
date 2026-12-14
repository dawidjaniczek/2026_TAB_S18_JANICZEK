import re
from pathlib import Path
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from psycopg.errors import ForeignKeyViolation, InvalidTextRepresentation
from pydantic import BaseModel
from app.db import get_connection
from app.dependencies import require_roles

router = APIRouter(prefix="/api", tags=["Contracts"])

UPLOADS_DIR = Path(__file__).resolve().parents[2] / "uploads" / "contracts"
MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB
UPLOAD_URL_PREFIX = "/uploads/contracts/"
ALLOWED_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".gif",
    ".bmp",
}


def _validate_allowed_extension(filename: str) -> None:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Niedozwolony format pliku. Dozwolone formaty to: zdjęcie (JPG, PNG, WEBP, GIF, BMP), PDF oraz DOC/DOCX.",
        )


class ContractCreate(BaseModel):
    client_id: Optional[str] = None
    guardian_id: Optional[str] = None
    title: str
    template_url: Optional[str] = None
    signed_file_url: Optional[str] = None
    is_signed: bool = False


class ContractUpdate(BaseModel):
    title: Optional[str] = None
    template_url: Optional[str] = None
    signed_file_url: Optional[str] = None
    is_signed: Optional[bool] = None


class ContractSignRequest(BaseModel):
    signed_file_url: str


def _sanitize_filename(filename: str) -> str:
    base = Path(filename or "").name.strip()
    cleaned = re.sub(r"[^\w.\-ąćęłńóśźżĄĆĘŁŃÓŚŹŻ ]+", "_", base).strip(" .")
    return cleaned or "umowa.pdf"


def _resolve_uploaded_file(signed_file_url: Optional[str]) -> Optional[Path]:
    if not signed_file_url or not signed_file_url.startswith(UPLOAD_URL_PREFIX):
        return None
    rel_name = signed_file_url[len(UPLOAD_URL_PREFIX):]
    if not rel_name or "/" in rel_name or "\\" in rel_name or ".." in rel_name:
        return None
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    candidate = (UPLOADS_DIR / rel_name).resolve()
    if candidate.parent != UPLOADS_DIR.resolve():
        return None
    return candidate if candidate.is_file() else None


def _extract_display_filename(signed_file_url: Optional[str]) -> Optional[str]:
    if not signed_file_url:
        return None
    base = Path(signed_file_url).name
    if "__" in base:
        return base.split("__", 1)[1]
    return base


def _enrich_contract(row: dict[str, Any]) -> dict[str, Any]:
    resolved = _resolve_uploaded_file(row.get("signed_file_url"))
    row["id"] = str(row["id"])
    row["client_id"] = str(row["client_id"])
    row["guardian_id"] = str(row["guardian_id"]) if row.get("guardian_id") else None
    return {
        **row,
        "has_file": resolved is not None,
        "file_name": _extract_display_filename(row.get("signed_file_url")),
    }


def _fetch_contract_by_id(cur, contract_id: str) -> Optional[dict[str, Any]]:
    cur.execute(
        """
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
        WHERE cd.id = %s;
        """,
        (contract_id,),
    )
    row = cur.fetchone()
    return _enrich_contract(row) if row else None


@router.get("/contracts")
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
            return [_enrich_contract(r) for r in cur.fetchall()]


@router.get("/clients/{client_id}/contracts")
def get_client_contracts(
    client_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    sql = """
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
        WHERE cd.client_id = %s
        ORDER BY cd.generated_at DESC;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (client_id,))
                return [_enrich_contract(row) for row in cur.fetchall()]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


def _create_contract_record(client_id: str, data: ContractCreate) -> dict[str, Any]:
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Tytuł umowy jest wymagany.")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM clients WHERE id = %s;", (client_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono kursanta")

                if data.guardian_id:
                    cur.execute(
                        "SELECT 1 FROM client_guardians WHERE client_id = %s AND guardians_id = %s;",
                        (client_id, data.guardian_id),
                    )
                    if not cur.fetchone():
                        raise HTTPException(
                            status_code=400,
                            detail="Wybrany opiekun nie jest przypisany do tego kursanta",
                        )

                cur.execute(
                    """
                    INSERT INTO contract_documents (client_id, guardian_id, title, template_url, signed_file_url, is_signed)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        client_id,
                        data.guardian_id,
                        title,
                        data.template_url.strip() if data.template_url else None,
                        data.signed_file_url.strip() if data.signed_file_url else None,
                        data.is_signed,
                    ),
                )
                contract_id = str(cur.fetchone()["id"])
                created = _fetch_contract_by_id(cur, contract_id)
                conn.commit()
                return created
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono klienta.")
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.post("/contracts", status_code=201)
def create_contract(
    data: ContractCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    if not data.client_id:
        raise HTTPException(status_code=400, detail="Identyfikator kursanta jest wymagany")
    return _create_contract_record(data.client_id, data)


@router.post("/clients/{client_id}/contracts", status_code=201)
def create_client_contract(
    client_id: str,
    data: ContractCreate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    return _create_contract_record(client_id, data)


@router.patch("/contracts/{contract_id}/sign")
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
                RETURNING id;
                """,
                (signed_url, contract_id),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Nie znaleziono umowy")
            updated = _fetch_contract_by_id(cur, contract_id)
            conn.commit()
            return updated


@router.patch("/contracts/{contract_id}")
def update_contract(
    contract_id: str,
    data: ContractUpdate,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, client_id, guardian_id, title, template_url, signed_file_url, is_signed
                    FROM contract_documents
                    WHERE id = %s;
                    """,
                    (contract_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono umowy.")

                payload = data.model_dump(exclude_unset=True)
                title = (
                    payload["title"].strip()
                    if "title" in payload and payload["title"] is not None
                    else existing["title"]
                )
                if not title:
                    raise HTTPException(status_code=400, detail="Tytuł umowy nie może być pusty.")

                template_url = (
                    (payload["template_url"].strip() or None)
                    if "template_url" in payload and payload["template_url"] is not None
                    else (None if "template_url" in payload else existing["template_url"])
                )
                signed_file_url = (
                    (payload["signed_file_url"].strip() or None)
                    if "signed_file_url" in payload and payload["signed_file_url"] is not None
                    else (None if "signed_file_url" in payload else existing["signed_file_url"])
                )
                is_signed = (
                    payload["is_signed"]
                    if "is_signed" in payload and payload["is_signed"] is not None
                    else existing["is_signed"]
                )

                cur.execute(
                    """
                    UPDATE contract_documents
                    SET title = %s,
                        template_url = %s,
                        signed_file_url = %s,
                        is_signed = %s
                    WHERE id = %s;
                    """,
                    (title, template_url, signed_file_url, is_signed, contract_id),
                )
                updated = _fetch_contract_by_id(cur, contract_id)
                conn.commit()
                return updated
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator umowy.")


@router.post("/contracts/{contract_id}/file")
async def upload_contract_file(
    contract_id: str,
    request: Request,
    filename: str = Query(default="umowa.pdf"),
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    content = await request.body()
    if not content:
        raise HTTPException(status_code=400, detail="Wybrany plik jest pusty.")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Plik jest za duży (maksymalnie 20 MB).")

    safe_name = _sanitize_filename(filename)
    _validate_allowed_extension(safe_name)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, signed_file_url FROM contract_documents WHERE id = %s;",
                    (contract_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono umowy.")

                old_file = _resolve_uploaded_file(existing["signed_file_url"])
                if old_file and old_file.exists():
                    old_file.unlink(missing_ok=True)

                UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
                stored_name = f"{contract_id}__{safe_name}"
                dest_path = UPLOADS_DIR / stored_name
                dest_path.write_bytes(content)

                stored_url = f"{UPLOAD_URL_PREFIX}{stored_name}"
                cur.execute(
                    "UPDATE contract_documents SET signed_file_url = %s WHERE id = %s;",
                    (stored_url, contract_id),
                )
                updated = _fetch_contract_by_id(cur, contract_id)
                conn.commit()
                return updated
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator umowy.")


@router.get("/contracts/{contract_id}/file")
def download_contract_file(
    contract_id: str,
    _user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT signed_file_url FROM contract_documents WHERE id = %s;",
                    (contract_id,),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono umowy.")

                file_path = _resolve_uploaded_file(row["signed_file_url"])
                if not file_path:
                    raise HTTPException(
                        status_code=404,
                        detail="Plik umowy nie został jeszcze wgrany na serwer. Użyj opcji dodania pliku.",
                    )

                download_name = _extract_display_filename(row["signed_file_url"]) or file_path.name
                return FileResponse(
                    path=file_path,
                    filename=download_name,
                    media_type="application/octet-stream",
                )
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator umowy.")


@router.delete("/contracts/{contract_id}")
def delete_contract(
    contract_id: str,
    current_user: dict = Depends(require_roles("RECEPTION", "ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, is_signed, signed_file_url FROM contract_documents WHERE id = %s;",
                    (contract_id,),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono umowy.")
                if row["is_signed"] and current_user["role"] != "ADMIN":
                    raise HTTPException(status_code=400, detail="Nie można usunąć podpisanej umowy")

                cur.execute("DELETE FROM contract_documents WHERE id = %s;", (contract_id,))

                old_file = _resolve_uploaded_file(row["signed_file_url"])
                if old_file and old_file.exists():
                    old_file.unlink(missing_ok=True)

                conn.commit()
                return {"deleted": True, "status": "deleted", "id": str(row["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator umowy.")
