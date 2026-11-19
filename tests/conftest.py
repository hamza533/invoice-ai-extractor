"""Test setup: a real Postgres (TEST_DATABASE_URL), migrated with Alembic, emptied before each test.

Extraction runs in mock mode (bundled sample files only), so no Azure or Gemini key is needed.
"""

import os
import tempfile
from collections.abc import Callable, Iterator
from pathlib import Path

TEST_DB = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://invoice:invoice@localhost:55432/invoice_test"
)
os.environ.update(
    {
        "DATABASE_URL": TEST_DB,
        "EXTRACTION_MODE": "mock",
        "STORAGE_BACKEND": "local",
        "LOCAL_STORAGE_DIR": tempfile.mkdtemp(prefix="invoice-test-"),
        "WORKER_MODE": "separate",
        "COOKIE_SECURE": "false",
        "SESSION_SECRET": "test-secret",
        "DEMO_MODE": "false",
        "GEMINI_API_KEY": "",
        "AZURE_DI_KEY": "",
        "WEBHOOK_URL": "",
        "GOOGLE_SHEET_ID": "",
        "GOOGLE_SERVICE_ACCOUNT_JSON": "",
        "JOB_POLL_SECONDS": "0.05",
    }
)

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import Base, get_sessionmaker  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "sample_data"


def _ensure_database() -> None:
    url = make_url(TEST_DB)
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        exists = connection.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": url.database}
        )
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{url.database}"'))
    admin.dispose()


@pytest.fixture(scope="session", autouse=True)
def _migrated() -> None:
    _ensure_database()
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    config.attributes["database_url"] = TEST_DB
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
def _clean_db(_migrated: None) -> Iterator[None]:
    get_settings.cache_clear()
    with get_sessionmaker()() as session:
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
        session.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        session.commit()
    yield
    get_settings.cache_clear()


@pytest.fixture
def db() -> Iterator[Session]:
    with get_sessionmaker()() as session:
        yield session


@pytest.fixture
def set_env(monkeypatch: pytest.MonkeyPatch) -> Callable[[str, str], None]:
    """Change a setting for one test: set_env("DEMO_MODE", "true")."""

    def _set(key: str, value: str) -> None:
        monkeypatch.setenv(key, value)
        get_settings.cache_clear()

    return _set


@pytest.fixture
def client() -> Iterator[TestClient]:
    from app.main import app

    with TestClient(app) as test_client:
        yield test_client


def make_user(db: Session, email: str, role: str, password: str = "correct-horse-battery") -> None:
    from app.auth import create_user

    create_user(db, email, password, role)


def login(client: TestClient, db: Session, role: str = "reviewer") -> dict[str, str]:
    email = f"{role}@example.com"
    make_user(db, email, role)
    response = client.post(
        "/auth/login", json={"email": email, "password": "correct-horse-battery"}
    )
    assert response.status_code == 200, response.text
    return {"X-CSRF-Token": response.json()["csrf_token"]}


@pytest.fixture
def reviewer(client: TestClient, db: Session) -> dict[str, str]:
    return login(client, db, "reviewer")


@pytest.fixture
def admin(client: TestClient, db: Session) -> dict[str, str]:
    return login(client, db, "admin")


def run_jobs(limit: int = 50) -> int:
    from app.worker import Worker

    worker = Worker("test-worker")
    done = 0
    while done < limit and worker.run_once():
        done += 1
    return done


def upload(client: TestClient, headers: dict[str, str], *names: str) -> list[dict[str, object]]:
    files = [("files", (n, (SAMPLES / n).read_bytes(), "application/octet-stream")) for n in names]
    response = client.post("/documents", files=files, headers=headers)
    assert response.status_code == 201, response.text
    documents: list[dict[str, object]] = response.json()["documents"]
    return documents
