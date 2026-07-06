"""Tests for core/secret_store.py"""

import pytest
from superagent.core import secret_store as ss


def test_roundtrip():
    plain = "my_secret_password_123"
    encrypted = ss.encrypt(plain)
    assert encrypted != plain
    assert encrypted.startswith("enc:")
    decrypted = ss.decrypt(encrypted)
    assert decrypted == plain


def test_empty_string():
    assert ss.encrypt("") == ""
    assert ss.decrypt("") == ""


def test_plaintext_passthrough():
    val = ss.decrypt("not_encrypted")
    assert val == "not_encrypted"


def test_double_encrypt_noop():
    plain = "hello"
    once = ss.encrypt(plain)
    twice = ss.encrypt(once)
    assert once == twice


def test_is_encrypted():
    plain = "test"
    encrypted = ss.encrypt(plain)
    assert ss.is_encrypted(encrypted)
    assert not ss.is_encrypted(plain)
    assert not ss.is_encrypted("")


def test_wrong_key_returns_empty(tmp_path):
    import os
    original_path = ss._get_key_path()
    try:
        key_dir = tmp_path / "keys"
        key_dir.mkdir()
        key_path = key_dir / "key1.key"
        ss.set_key_path(key_path)
        plain = "secret"
        encrypted = ss.encrypt(plain)
        assert ss.decrypt(encrypted) == plain
        key_path2 = key_dir / "key2.key"
        ss.set_key_path(key_path2)
        encrypted2 = ss.encrypt(plain)
        result = ss.decrypt(encrypted)
        assert result == ""
    finally:
        ss.set_key_path(original_path)


def test_new_key_generated(tmp_path):
    import os
    original_path = ss._get_key_path()
    try:
        key_path = tmp_path / ".app_key"
        ss.set_key_path(key_path)
        plain = "test_value"
        encrypted = ss.encrypt(plain)
        assert key_path.exists()
        key_bytes = key_path.read_bytes()
        assert len(key_bytes) > 0
        result = ss.decrypt(encrypted)
        assert result == plain
    finally:
        ss.set_key_path(original_path)
