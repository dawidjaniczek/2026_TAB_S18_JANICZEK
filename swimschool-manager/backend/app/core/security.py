import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any, Optional

JWT_SECRET = os.getenv("JWT_SECRET", "aqua-manager-local-dev-secret-change-me")
JWT_TTL_SECONDS = int(os.getenv("JWT_TTL_SECONDS", "43200"))  # 12h


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def hash_password(password: str) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with a random 16-byte salt."""
    salt = secrets.token_hex(16)
    iterations = 120_000
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("ascii"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${_b64url_encode(digest)}"


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify password against PBKDF2 hash or legacy seed demo_hash_* strings."""
    if stored_hash.startswith("pbkdf2_sha256$"):
        try:
            _, iter_str, salt, expected_b64 = stored_hash.split("$", 3)
            digest = hashlib.pbkdf2_hmac(
                "sha256",
                plain_password.encode("utf-8"),
                salt.encode("ascii"),
                int(iter_str),
            )
            return hmac.compare_digest(_b64url_encode(digest), expected_b64)
        except Exception:
            return False
    return hmac.compare_digest(plain_password, stored_hash)


def create_access_token(payload: dict[str, Any], ttl_seconds: Optional[int] = None) -> str:
    """Create a signed HS256 JWT token."""
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    body = {
        **payload,
        "iat": now,
        "exp": now + (ttl_seconds if ttl_seconds is not None else JWT_TTL_SECONDS),
    }
    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    body_b64 = _b64url_encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{body_b64}".encode("ascii")
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header_b64}.{body_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Optional[dict[str, Any]]:
    """Decode and validate HS256 JWT signature and expiration."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, body_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{body_b64}".encode("ascii")
        expected_sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(body_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None
