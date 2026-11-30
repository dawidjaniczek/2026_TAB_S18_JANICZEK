import re
from pathlib import Path
from typing import Any, Optional
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from psycopg.errors import ForeignKeyViolation, InvalidTextRepresentation
from app.db import get_connection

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
    title: str
    template_url: Optional[str] = None
    signed_file_url: Optional[str] = None
    is_signed: bool = False


class ContractUpdate(BaseModel):
    title: Optional[str] = None
    template_url: Optional[str] = None
    signed_file_url: Optional[str] = None
    is_signed: Optional[bool] = None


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
        LEFT JOIN guardians g ON g.id = cd.guardian_id
        WHERE cd.id = %s;
        """,
        (contract_id,),
    )
    row = cur.fetchone()
    return _enrich_contract(row) if row else None


@router.get("/clients/{client_id}/contracts")
def get_client_contracts(client_id: str):
    sql = """
        SELECT
            cd.id,
            cd.client_id,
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


@router.post("/clients/{client_id}/contracts", status_code=201)
def create_client_contract(client_id: str, data: ContractCreate):
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Tytuł umowy jest wymagany.")

    sql = """
        INSERT INTO contract_documents (client_id, title, template_url, signed_file_url, is_signed)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING id, client_id, guardian_id, NULL::text AS guardian_name,
                  title, template_url, signed_file_url, is_signed, generated_at;
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    sql,
                    (
                        client_id,
                        title,
                        data.template_url.strip() if data.template_url else None,
                        data.signed_file_url.strip() if data.signed_file_url else None,
                        data.is_signed,
                    ),
                )
                row = cur.fetchone()
                conn.commit()
                return _enrich_contract(row)
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono klienta.")
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator klienta.")


@router.patch("/contracts/{contract_id}")
def update_contract(contract_id: str, data: ContractUpdate):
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
def download_contract_file(contract_id: str):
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
def delete_contract(contract_id: str):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM contract_documents WHERE id = %s RETURNING id, signed_file_url;",
                    (contract_id,),
                )
                deleted = cur.fetchone()
                if not deleted:
                    raise HTTPException(status_code=404, detail="Nie znaleziono umowy.")

                old_file = _resolve_uploaded_file(deleted["signed_file_url"])
                if old_file and old_file.exists():
                    old_file.unlink(missing_ok=True)

                conn.commit()
                return {"deleted": True, "id": str(deleted["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator umowy.")
