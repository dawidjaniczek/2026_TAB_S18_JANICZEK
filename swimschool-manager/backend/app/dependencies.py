from typing import Any, Callable
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.security import decode_access_token
from app.db import get_connection

bearer_scheme = HTTPBearer(auto_error=False)

USER_WITH_ROLE_SQL = """
    SELECT
        u.id,
        u.email,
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
    WHERE u.id = %s;
"""


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    """Resolve authenticated user and role from Bearer JWT token."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Wymagane uwierzytelnienie",
        )
    payload = decode_access_token(credentials.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Nieprawidłowy lub wygasły token",
        )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(USER_WITH_ROLE_SQL, (payload["sub"],))
            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Konto użytkownika nie istnieje",
        )

    return {
        "id": str(user["id"]),
        "email": user["email"],
        "first_name": user["first_name"],
        "last_name": user["last_name"],
        "phone": user["phone"],
        "role": user["role"],
        "client_id": str(user["client_id"]) if user["client_id"] else None,
    }


def require_roles(*allowed_roles: str) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """Create a FastAPI dependency requiring one of the specified roles."""
    def _checker(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if current_user["role"] not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Brak uprawnień do wykonania tej operacji",
            )
        return current_user

    return _checker
