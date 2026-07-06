"""Secret store — Fernet-based symmetric encryption for stored secrets (odysseus).

Encrypted values carry an `enc:` prefix so migration is idempotent: passing an
already-encrypted value to `encrypt()` is a no-op; passing a plaintext value to
`decrypt()` returns it unchanged.

Threat model: protects against SQLite-file exfiltration. Does NOT protect against
process compromise.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

logger = logging.getLogger(__name__)

_PREFIX = "enc:"
_fernet: Fernet | None = None
_KEY_PATH: Path | None = None


def _get_key_path() -> Path:
    global _KEY_PATH
    if _KEY_PATH is None:
        home = Path(os.environ.get("SUPERAGENT_HOME", Path.home() / ".superagent"))
        _KEY_PATH = home / ".app_key"
    return _KEY_PATH


def _load_or_create_key() -> bytes:
    key_path = _get_key_path()
    if key_path.exists():
        return key_path.read_bytes()
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key = Fernet.generate_key()
    key_path.write_bytes(key)
    logger.info(f"Generated new app key at {key_path}")
    return key


def _get_fernet() -> Fernet:
    global _fernet
    if _fernet is None:
        _fernet = Fernet(_load_or_create_key())
    return _fernet


def encrypt(plaintext: str) -> str:
    if not plaintext:
        return plaintext or ""
    if plaintext.startswith(_PREFIX):
        return plaintext
    token = _get_fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")
    return _PREFIX + token


def decrypt(value: str) -> str:
    if not value:
        return value or ""
    if not value.startswith(_PREFIX):
        return value
    try:
        return _get_fernet().decrypt(value[len(_PREFIX):].encode("ascii")).decode("utf-8")
    except InvalidToken:
        logger.error("Failed to decrypt stored secret — wrong key or corrupt token")
        return ""
    except Exception as e:
        logger.error(f"Decrypt failure: {e}")
        return ""


def is_encrypted(value: str) -> bool:
    return bool(value) and value.startswith(_PREFIX)


def set_key_path(path: str | Path):
    global _KEY_PATH, _fernet
    _KEY_PATH = Path(path)
    _fernet = None
