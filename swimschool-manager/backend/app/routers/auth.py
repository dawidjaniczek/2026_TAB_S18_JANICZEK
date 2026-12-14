from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import UniqueViolation
from pydantic import BaseModel
from app.core.security import create_access_token, hash_password, verify_password
from app.db import get_connection
from app.dependencies import get_current_user

router = APIRouter(prefix="/api/auth", tags=["Auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


class UpdateContactRequest(BaseModel):
    email: str
    phone: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


@router.post("/login")
def login(data: LoginRequest):
    sql = """
        SELECT
            u.id,
            u.email,
            u.password_hash,
            u.first_name,
            u.last_name,
            u.phone,
            CASE
                WHEN sm.staff_role IS NOT NULL THEN sm.staff_role::text
                WHEN i.id IS NOT NULL THEN 'INSTRUCTOR'
                ELSE 'USER'
            END AS role,
            c.id AS client_id
        FROM users u
        LEFT JOIN staff_members sm ON sm.id = u.id
        LEFT JOIN instructors i ON i.id = u.id
        LEFT JOIN clients c ON c.user_id = u.id
        WHERE LOWER(u.email) = LOWER(%s);
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (data.email.strip(),))
            user = cur.fetchone()

    if not user or not verify_password(data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Nieprawidłowy email lub hasło")

    user_id = str(user["id"])
    token = create_access_token({"sub": user_id, "role": user["role"]})

    return {
        "id": user_id,
        "email": user["email"],
        "first_name": user["first_name"],
        "last_name": user["last_name"],
        "phone": user["phone"],
        "role": user["role"],
        "client_id": str(user["client_id"]) if user["client_id"] else None,
        "access_token": token,
        "token_type": "bearer",
    }


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    return current_user


@router.patch("/me")
def update_my_contact(data: UpdateContactRequest, current_user: dict = Depends(get_current_user)):
    email = data.email.strip()
    phone = data.phone.strip()
    if not email or not phone:
        raise HTTPException(status_code=400, detail="Adres e-mail i telefon są wymagane")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE users
                    SET email = %s, phone = %s
                    WHERE id = %s
                    RETURNING id, email, first_name, last_name, phone;
                    """,
                    (email, phone, current_user["id"]),
                )
                updated = cur.fetchone()
                if current_user["client_id"]:
                    cur.execute(
                        "UPDATE clients SET email = %s, phone = %s WHERE id = %s;",
                        (email, phone, current_user["client_id"]),
                    )
                conn.commit()
    except UniqueViolation:
        raise HTTPException(status_code=409, detail="Podany adres e-mail jest już zajęty")

    return {
        **current_user,
        "email": updated["email"],
        "phone": updated["phone"],
    }


@router.post("/change-password")
def change_password(data: ChangePasswordRequest, current_user: dict = Depends(get_current_user)):
    if len(data.new_password) < 6:
        raise HTTPException(status_code=400, detail="Nowe hasło musi mieć co najmniej 6 znaków")

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM users WHERE id = %s;", (current_user["id"],))
            row = cur.fetchone()
            if not row or not verify_password(data.current_password, row["password_hash"]):
                raise HTTPException(status_code=400, detail="Aktualne hasło jest nieprawidłowe")
            cur.execute(
                "UPDATE users SET password_hash = %s WHERE id = %s;",
                (hash_password(data.new_password), current_user["id"]),
            )
            conn.commit()
    return {"status": "ok"}
