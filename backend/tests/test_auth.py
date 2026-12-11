"""Integration tests for passwordless TOTP authentication, rate limiting, and anti-replay."""

from collections.abc import Iterator

import psycopg
import pyotp
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.auth import hash_token, normalize_backup_code
from app.core.config import Settings, get_settings
from app.main import create_app


@pytest.fixture()
def auth_client() -> Iterator[tuple[TestClient, str, str]]:
    """Provide a TestClient with TOTP enabled and clean auth_state/auth_sessions lifecycle."""
    base_settings = get_settings()
    if not base_settings.is_database_configured or not base_settings.database_url:
        pytest.skip("DATABASE_URL não configurada para testes de integração.")

    test_secret = pyotp.random_base32()
    test_backup_code = "AB12-CD34"
    test_settings = Settings(
        app_name=base_settings.app_name,
        app_env="development",
        app_version=base_settings.app_version,
        database_url=base_settings.database_url,
        default_timezone=base_settings.default_timezone,
        totp_secret=test_secret,
        auth_max_failed_attempts=3,
        auth_lockout_minutes=15,
    )

    with psycopg.connect(base_settings.database_url, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute("INSERT INTO public.auth_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING")
            cur.execute(
                "SELECT last_used_totp_step, failed_attempts, locked_until, backup_code_hashes FROM public.auth_state WHERE id = 1"
            )
            original_state = cur.fetchone()
            cur.execute(
                """
                UPDATE public.auth_state
                SET last_used_totp_step = NULL,
                    failed_attempts = 0,
                    locked_until = NULL,
                    backup_code_hashes = %(hashes)s
                WHERE id = 1
                """,
                {"hashes": [hash_token(normalize_backup_code(test_backup_code))]},
            )
        conn.commit()

    app = create_app()
    app.dependency_overrides[get_settings] = lambda: test_settings

    try:
        with TestClient(app) as client:
            yield client, test_secret, test_backup_code
    finally:
        with psycopg.connect(base_settings.database_url, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.auth_sessions WHERE user_agent = 'testclient'")
                if original_state is not None:
                    cur.execute(
                        """
                        UPDATE public.auth_state
                        SET last_used_totp_step = %(step)s,
                            failed_attempts = %(attempts)s,
                            locked_until = %(locked)s,
                            backup_code_hashes = %(hashes)s
                        WHERE id = 1
                        """,
                        {
                            "step": original_state["last_used_totp_step"],
                            "attempts": original_state["failed_attempts"],
                            "locked": original_state["locked_until"],
                            "hashes": original_state["backup_code_hashes"],
                        },
                    )
            conn.commit()


def test_totp_login_anti_replay_backup_code_and_lockout(
    auth_client: tuple[TestClient, str, str],
) -> None:
    """Verify protected routes, TOTP login, anti-replay, backup code consumption, logout, and lockout."""
    client, secret, backup_code = auth_client

    # 1. Protected endpoints reject unauthenticated requests
    assert client.get("/agenda/events").status_code == 401
    assert client.get("/dashboard/overview").status_code == 401
    status_before = client.get("/auth/status")
    assert status_before.status_code == 200
    assert status_before.json() == {
        "auth_enabled": True,
        "authenticated": False,
        "backup_codes_remaining": 0,
        "passkeys_count": 0,
    }
    assert client.get("/auth/passkeys").status_code == 401
    assert client.post("/auth/passkeys/register/options").status_code == 401

    # 2. Valid 6-digit TOTP logs in and sets HttpOnly cookie
    code = pyotp.TOTP(secret).now()
    login_resp = client.post("/auth/login", json={"code": code})
    assert login_resp.status_code == 200
    assert login_resp.json()["authenticated"] is True
    assert login_resp.json()["method"] == "totp"
    assert login_resp.json()["backup_codes_remaining"] == 1
    assert "corvo_session=" in login_resp.headers.get("set-cookie", "")

    # 3. Protected endpoints now succeed (including passkey registration options)
    assert client.get("/agenda/events").status_code == 200
    assert client.get("/auth/status").json()["authenticated"] is True
    assert client.get("/auth/passkeys").status_code == 200
    reg_opts = client.post(
        "/auth/passkeys/register/options",
        headers={"Origin": "https://corvo-delta.vercel.app"},
    )
    assert reg_opts.status_code == 200
    assert "challenge" in reg_opts.json()
    assert reg_opts.json()["rp"]["id"] == "corvo-delta.vercel.app"

    # 4. Logout revokes session
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/agenda/events").status_code == 401

    # 5. Anti-replay: reusing the exact same TOTP code must fail
    replay_resp = client.post("/auth/login", json={"code": code})
    assert replay_resp.status_code == 401

    # 6. Single-use backup code works once, then fails on reuse
    backup_login = client.post("/auth/login", json={"code": backup_code})
    assert backup_login.status_code == 200
    assert backup_login.json()["method"] == "backup_code"
    assert backup_login.json()["backup_codes_remaining"] == 0
    assert client.post("/auth/logout").status_code == 204

    # 7. Rate limit: 3 consecutive invalid attempts trigger 429 lockout
    assert client.post("/auth/login", json={"code": backup_code}).status_code == 401
    assert client.post("/auth/login", json={"code": "000000"}).status_code == 401
    locked = client.post("/auth/login", json={"code": "111111"})
    assert locked.status_code == 429
