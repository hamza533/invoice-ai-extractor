"""Sessions, CSRF, login rate limiting and roles."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.conftest import login, make_user


def test_login_me_logout(client: TestClient, db: Session) -> None:
    headers = login(client, db, "reviewer")
    me = client.get("/auth/me").json()
    assert me["user"]["role"] == "reviewer"
    assert client.cookies.get("session") and client.cookies.get("csrf_token")
    assert client.post("/auth/logout", headers=headers).status_code == 204
    assert client.get("/auth/me").status_code == 401


def test_everything_requires_a_session(client: TestClient) -> None:
    assert client.get("/documents").status_code == 401
    assert client.get("/settings").status_code == 401
    assert client.get("/health").status_code == 200


def test_state_changes_need_csrf_header(client: TestClient, db: Session) -> None:
    login(client, db, "reviewer")
    assert client.post("/documents/bulk-approve", json={"ids": []}).status_code == 403
    assert (
        client.post(
            "/documents/bulk-approve", json={"ids": []}, headers={"X-CSRF-Token": "wrong"}
        ).status_code
        == 403
    )


def test_failed_logins_are_rate_limited(client: TestClient, db: Session) -> None:
    make_user(db, "a@example.com", "reviewer")
    for _ in range(5):
        bad = client.post("/auth/login", json={"email": "a@example.com", "password": "nope"})
        assert bad.status_code == 401
    good = client.post(
        "/auth/login", json={"email": "a@example.com", "password": "correct-horse-battery"}
    )
    assert good.status_code == 429


def test_reviewer_cannot_change_settings_or_users(
    client: TestClient, reviewer: dict[str, str]
) -> None:
    assert client.get("/settings").status_code == 200
    assert client.put("/settings", json={"auto_approve": True}, headers=reviewer).status_code == 403
    assert client.get("/users").status_code == 403
    assert client.post("/exports/test-webhook", headers=reviewer).status_code == 403


def test_admin_changes_settings_and_creates_users(
    client: TestClient, admin: dict[str, str]
) -> None:
    response = client.put(
        "/settings",
        json={"confidence_threshold": 0.9, "rules": {"duplicate": False}},
        headers=admin,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["confidence_threshold"] == 0.9 and body["rules"]["duplicate"] is False
    created = client.post(
        "/users",
        json={"email": "new@example.com", "password": "long-enough-pass", "role": "reviewer"},
        headers=admin,
    )
    assert created.status_code == 201
    assert {u["email"] for u in client.get("/users").json()} == {
        "admin@example.com",
        "new@example.com",
    }
    assert (
        client.put("/settings", json={"confidence_threshold": 2}, headers=admin).status_code == 422
    )


def test_passwords_are_argon2_hashed(db: Session) -> None:
    from app.models import User

    make_user(db, "h@example.com", "admin")
    stored = db.query(User).one().password_hash
    assert stored.startswith("$argon2") and "correct-horse" not in stored
