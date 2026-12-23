"""Password hashing shared by local account login and offline recovery."""
from hashlib import scrypt
from hmac import compare_digest
import secrets


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${digest.hex()}"


def valid_password(password: str, stored: str) -> bool:
    try:
        _, salt, _ = stored.split("$")
        return compare_digest(hash_password(password, bytes.fromhex(salt)), stored)
    except (ValueError, TypeError):
        return False
