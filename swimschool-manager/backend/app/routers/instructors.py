import re
from datetime import date
from pathlib import Path
from typing import Any, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from psycopg.errors import (
    CheckViolation,
    ForeignKeyViolation,
    InvalidTextRepresentation,
    UniqueViolation,
)
from app.core.security import hash_password
from app.db import get_connection
from app.dependencies import get_current_user, require_roles

router = APIRouter(prefix="/api/instructors", tags=["Instructors"])

LessonType = Literal[
    "INDIVIDUAL", "SEMI_INDIVIDUAL", "GROUP", "AQUAAEROBICS", "SPECIAL_EVENT"
]
SkillLevel = Literal["BEGINNER", "INTERMEDIATE", "ADVANCED"]

QUAL_UPLOADS_DIR = Path(__file__).resolve().parents[2] / "uploads" / "qualifications"
QUAL_URL_PREFIX = "/uploads/qualifications/"
MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB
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

_qual_schema_ready = False


class InstructorCreate(BaseModel):
    first_name: str
    last_name: str
    email: str
    phone: str
    password: str = "demo_hash_inst"


class InstructorUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = None


class QualificationCreate(BaseModel):
    instructor_skill_id: str
    lesson_type: LessonType = "GROUP"
    skill_level: SkillLevel = "BEGINNER"
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    document_file_url: Optional[str] = None


class QualificationUpdate(BaseModel):
    instructor_skill_id: Optional[str] = None
    lesson_type: Optional[LessonType] = None
    skill_level: Optional[SkillLevel] = None
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    document_file_url: Optional[str] = None


def _ensure_qualifications_schema(conn) -> None:
    global _qual_schema_ready
    if _qual_schema_ready:
        return
    with conn.cursor() as cur:
        cur.execute(
            """
            ALTER TABLE instructor_qualifications
            ADD COLUMN IF NOT EXISTS document_file_url varchar;
            """
        )
    conn.commit()
    _qual_schema_ready = True


def _sanitize_filename(filename: str) -> str:
    base = Path(filename or "").name.strip()
    cleaned = re.sub(r"[^\w.\-ąćęłńóśźżĄĆĘŁŃÓŚŹŻ ]+", "_", base).strip(" .")
    return cleaned or "kwalifikacja.pdf"


def _validate_allowed_extension(filename: str) -> None:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Niedozwolony format pliku. Dozwolone formaty to: zdjęcie (JPG, PNG, WEBP, GIF, BMP), PDF oraz DOC/DOCX.",
        )


def _resolve_qual_file(document_file_url: Optional[str]) -> Optional[Path]:
    if not document_file_url or not document_file_url.startswith(QUAL_URL_PREFIX):
        return None
    rel_name = document_file_url[len(QUAL_URL_PREFIX):]
    if not rel_name or "/" in rel_name or "\\" in rel_name or ".." in rel_name:
        return None
    QUAL_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    candidate = (QUAL_UPLOADS_DIR / rel_name).resolve()
    if candidate.parent != QUAL_UPLOADS_DIR.resolve():
        return None
    return candidate if candidate.is_file() else None


def _extract_display_filename(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    base = Path(url).name
    if "__" in base:
        return base.split("__", 1)[1]
    return base


def _enrich_qualification(row: dict[str, Any]) -> dict[str, Any]:
    resolved = _resolve_qual_file(row.get("document_file_url"))
    return {
        **row,
        "has_file": resolved is not None,
        "file_name": _extract_display_filename(row.get("document_file_url")),
    }


def _fetch_qualification_by_id(cur, qual_id: str) -> Optional[dict[str, Any]]:
    cur.execute(
        """
        SELECT
            iq.id,
            iq.instructor_id,
            iq.instructor_skill_id,
            s.code AS skill_code,
            s.name AS skill_name,
            s.category AS skill_category,
            iq.lesson_type,
            iq.skill_level,
            iq.valid_from,
            iq.valid_until,
            iq.document_file_url
        FROM instructor_qualifications iq
        JOIN instructor_skills s ON s.id = iq.instructor_skill_id
        WHERE iq.id = %s;
        """,
        (qual_id,),
    )
    row = cur.fetchone()
    return _enrich_qualification(row) if row else None


@router.get("/skills")
def list_instructor_skills(_user: dict = Depends(require_roles("ADMIN", "RECEPTION", "INSTRUCTOR"))):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, code, name, category, description
                FROM instructor_skills
                ORDER BY name;
                """
            )
            return cur.fetchall()


@router.get("")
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
            return cur.fetchall()


@router.post("", status_code=201)
def create_instructor(
    data: InstructorCreate,
    _user: dict = Depends(require_roles("ADMIN")),
):
    password = hash_password(data.password.strip() or "demo_hash_inst")
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (email, password_hash, first_name, last_name, phone)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id, first_name, last_name, email, phone;
                    """,
                    (
                        data.email.strip(),
                        password,
                        data.first_name.strip(),
                        data.last_name.strip(),
                        data.phone.strip(),
                    ),
                )
                user_row = cur.fetchone()
                cur.execute(
                    "INSERT INTO instructors (id) VALUES (%s);",
                    (user_row["id"],),
                )
                conn.commit()
                return user_row
    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="Użytkownik z tym adresem e-mail już istnieje.",
        )


@router.patch("/{instructor_id}")
def update_instructor(
    instructor_id: str,
    data: InstructorUpdate,
    _user: dict = Depends(require_roles("ADMIN")),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.password_hash
                    FROM instructors i
                    JOIN users u ON u.id = i.id
                    WHERE i.id = %s;
                    """,
                    (instructor_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono instruktora.")

                payload = data.model_dump(exclude_unset=True)
                first_name = (
                    payload["first_name"].strip()
                    if "first_name" in payload and payload["first_name"] is not None
                    else existing["first_name"]
                )
                last_name = (
                    payload["last_name"].strip()
                    if "last_name" in payload and payload["last_name"] is not None
                    else existing["last_name"]
                )
                email = (
                    payload["email"].strip()
                    if "email" in payload and payload["email"] is not None
                    else existing["email"]
                )
                phone = (
                    payload["phone"].strip()
                    if "phone" in payload and payload["phone"] is not None
                    else existing["phone"]
                )
                new_password = payload.get("password")
                password_hash = (
                    hash_password(new_password.strip())
                    if new_password and new_password.strip()
                    else existing["password_hash"]
                )

                cur.execute(
                    """
                    UPDATE users
                    SET first_name = %s,
                        last_name = %s,
                        email = %s,
                        phone = %s,
                        password_hash = %s
                    WHERE id = %s
                    RETURNING id, first_name, last_name, email, phone;
                    """,
                    (first_name, last_name, email, phone, password_hash, instructor_id),
                )
                row = cur.fetchone()
                conn.commit()
                return row
    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="Użytkownik z tym adresem e-mail już istnieje.",
        )
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator instruktora.")


@router.delete("/{instructor_id}")
def delete_instructor(
    instructor_id: str,
    _user: dict = Depends(require_roles("ADMIN")),
):
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id FROM instructors WHERE id = %s;",
                    (instructor_id,),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Nie znaleziono instruktora.")

                cur.execute(
                    "SELECT document_file_url FROM instructor_qualifications WHERE instructor_id = %s;",
                    (instructor_id,),
                )
                file_urls = [r["document_file_url"] for r in cur.fetchall()]

                cur.execute(
                    "DELETE FROM users WHERE id = %s RETURNING id;",
                    (instructor_id,),
                )
                deleted = cur.fetchone()
                conn.commit()

                for url in file_urls:
                    fp = _resolve_qual_file(url)
                    if fp and fp.exists():
                        fp.unlink(missing_ok=True)

                return {"deleted": True, "id": str(deleted["id"])}
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=409,
            detail="Nie można usunąć instruktora, ponieważ ma przypisane zajęcia w harmonogramie.",
        )
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator instruktora.")


# --- KWALIFIKACJE INSTRUKTORÓW ---


@router.get("/{instructor_id}/qualifications")
def get_instructor_qualifications(
    instructor_id: str,
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION", "INSTRUCTOR")),
):
    sql = """
        SELECT
            iq.id,
            iq.instructor_id,
            iq.instructor_skill_id,
            s.code AS skill_code,
            s.name AS skill_name,
            s.category AS skill_category,
            iq.lesson_type,
            iq.skill_level,
            iq.valid_from,
            iq.valid_until,
            iq.document_file_url
        FROM instructor_qualifications iq
        JOIN instructor_skills s ON s.id = iq.instructor_skill_id
        WHERE iq.instructor_id = %s
        ORDER BY iq.valid_until DESC NULLS LAST, s.name;
    """
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(sql, (instructor_id,))
                return [_enrich_qualification(r) for r in cur.fetchall()]
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator instruktora.")


@router.post("/{instructor_id}/qualifications", status_code=201)
def create_instructor_qualification(
    instructor_id: str,
    data: QualificationCreate,
    _user: dict = Depends(require_roles("ADMIN")),
):
    if data.valid_from and data.valid_until and data.valid_until < data.valid_from:
        raise HTTPException(
            status_code=400,
            detail="Data końcowa ważności kwalifikacji nie może być wcześniejsza niż początkowa.",
        )
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO instructor_qualifications
                        (instructor_id, instructor_skill_id, lesson_type, skill_level, valid_from, valid_until, document_file_url)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        instructor_id,
                        data.instructor_skill_id,
                        data.lesson_type,
                        data.skill_level,
                        data.valid_from,
                        data.valid_until,
                        data.document_file_url.strip() if data.document_file_url else None,
                    ),
                )
                qual_id = str(cur.fetchone()["id"])
                result = _fetch_qualification_by_id(cur, qual_id)
                conn.commit()
                return result
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono instruktora lub uprawnienia.")
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane kwalifikacji.")


@router.patch("/qualifications/{qual_id}")
def update_instructor_qualification(
    qual_id: str,
    data: QualificationUpdate,
    _user: dict = Depends(require_roles("ADMIN")),
):
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, instructor_skill_id, lesson_type, skill_level, valid_from, valid_until, document_file_url
                    FROM instructor_qualifications
                    WHERE id = %s;
                    """,
                    (qual_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kwalifikacji.")

                payload = data.model_dump(exclude_unset=True)
                skill_id = payload.get("instructor_skill_id") or str(existing["instructor_skill_id"])
                lesson_type = payload.get("lesson_type") or existing["lesson_type"]
                skill_level = payload.get("skill_level") or existing["skill_level"]
                valid_from = payload["valid_from"] if "valid_from" in payload else existing["valid_from"]
                valid_until = payload["valid_until"] if "valid_until" in payload else existing["valid_until"]
                document_file_url = (
                    (payload["document_file_url"].strip() or None)
                    if "document_file_url" in payload and payload["document_file_url"] is not None
                    else (None if "document_file_url" in payload else existing["document_file_url"])
                )

                if valid_from and valid_until and valid_until < valid_from:
                    raise HTTPException(
                        status_code=400,
                        detail="Data końcowa ważności nie może być wcześniejsza niż początkowa.",
                    )

                cur.execute(
                    """
                    UPDATE instructor_qualifications
                    SET instructor_skill_id = %s,
                        lesson_type = %s,
                        skill_level = %s,
                        valid_from = %s,
                        valid_until = %s,
                        document_file_url = %s
                    WHERE id = %s;
                    """,
                    (skill_id, lesson_type, skill_level, valid_from, valid_until, document_file_url, qual_id),
                )
                updated = _fetch_qualification_by_id(cur, qual_id)
                conn.commit()
                return updated
    except ForeignKeyViolation:
        raise HTTPException(status_code=404, detail="Nie znaleziono wybranego uprawnienia.")
    except (CheckViolation, InvalidTextRepresentation):
        raise HTTPException(status_code=400, detail="Nieprawidłowe dane kwalifikacji.")


@router.post("/qualifications/{qual_id}/file")
async def upload_qualification_file(
    qual_id: str,
    request: Request,
    filename: str = Query(default="kwalifikacja.pdf"),
    _user: dict = Depends(require_roles("ADMIN")),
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
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, document_file_url FROM instructor_qualifications WHERE id = %s;",
                    (qual_id,),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kwalifikacji.")

                old_file = _resolve_qual_file(existing["document_file_url"])
                if old_file and old_file.exists():
                    old_file.unlink(missing_ok=True)

                QUAL_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
                stored_name = f"{qual_id}__{safe_name}"
                (QUAL_UPLOADS_DIR / stored_name).write_bytes(content)

                stored_url = f"{QUAL_URL_PREFIX}{stored_name}"
                cur.execute(
                    "UPDATE instructor_qualifications SET document_file_url = %s WHERE id = %s;",
                    (stored_url, qual_id),
                )
                updated = _fetch_qualification_by_id(cur, qual_id)
                conn.commit()
                return updated
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator kwalifikacji.")


@router.get("/qualifications/{qual_id}/file")
def download_qualification_file(
    qual_id: str,
    _user: dict = Depends(require_roles("ADMIN", "RECEPTION", "INSTRUCTOR")),
):
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT document_file_url FROM instructor_qualifications WHERE id = %s;",
                    (qual_id,),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kwalifikacji.")

                file_path = _resolve_qual_file(row["document_file_url"])
                if not file_path:
                    raise HTTPException(
                        status_code=404,
                        detail="Plik kwalifikacji nie został jeszcze wgrany na serwer.",
                    )

                download_name = _extract_display_filename(row["document_file_url"]) or file_path.name
                return FileResponse(
                    path=file_path,
                    filename=download_name,
                    media_type="application/octet-stream",
                )
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator kwalifikacji.")


@router.delete("/qualifications/{qual_id}")
def delete_instructor_qualification(
    qual_id: str,
    _user: dict = Depends(require_roles("ADMIN")),
):
    try:
        with get_connection() as conn:
            _ensure_qualifications_schema(conn)
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM instructor_qualifications WHERE id = %s RETURNING id, document_file_url;",
                    (qual_id,),
                )
                deleted = cur.fetchone()
                if not deleted:
                    raise HTTPException(status_code=404, detail="Nie znaleziono kwalifikacji.")

                old_file = _resolve_qual_file(deleted["document_file_url"])
                if old_file and old_file.exists():
                    old_file.unlink(missing_ok=True)

                conn.commit()
                return {"deleted": True, "id": str(deleted["id"])}
    except InvalidTextRepresentation:
        raise HTTPException(status_code=400, detail="Nieprawidłowy identyfikator kwalifikacji.")
