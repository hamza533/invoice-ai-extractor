"""`make seed`: load the files in sample_data/ as pre-loaded demo documents.

In demo mode it also creates the public demo reviewer account shown on the login page.
Re-running it is safe: sample files already loaded are skipped.
"""

import hashlib
from pathlib import Path

from sqlalchemy import select

from app.api.auth import DEMO_EMAIL, DEMO_PASSWORD
from app.api.documents import SAMPLE_DIR, create_document
from app.auth import create_user
from app.config import get_settings
from app.db import session_scope
from app.models import Document, User


def main() -> None:
    settings = get_settings()
    with session_scope() as session:
        if settings.demo_mode and not session.scalar(select(User).where(User.email == DEMO_EMAIL)):
            create_user(session, DEMO_EMAIL, DEMO_PASSWORD, "reviewer")
            print(f"Created demo reviewer {DEMO_EMAIL}")
        loaded = set(session.scalars(select(Document.sha256).where(Document.is_sample.is_(True))))
        added = 0
        for path in sorted(Path(SAMPLE_DIR).iterdir()):
            if path.suffix.lower() not in {".pdf", ".png", ".jpg"}:
                continue
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() in loaded:
                continue
            create_document(session, data, path.name, None, None, is_sample=True)
            added += 1
        print(f"Queued {added} sample document(s) for extraction.")


if __name__ == "__main__":
    main()
