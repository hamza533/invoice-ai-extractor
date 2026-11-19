"""`python -m app.cli create-admin --email you@example.com` (prompts for the password).

Used by `make create-admin`. Credentials never live in .env (CONVENTIONS section 10).
"""

import argparse
import getpass
import os
import sys

from sqlalchemy import select

from app.auth import create_user
from app.db import session_scope
from app.models import User


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create-admin", help="create an admin user")
    create.add_argument("--email", default=os.environ.get("ADMIN_EMAIL"))
    create.add_argument("--password", help="omit to be prompted (recommended)")
    create.add_argument("--role", default="admin", choices=["admin", "reviewer"])
    args = parser.parse_args(argv)

    email = args.email or input("Email: ").strip()
    password = args.password or getpass.getpass("Password (min 12 characters): ")
    with session_scope() as session:
        if session.scalar(select(User).where(User.email == email.lower())):
            print(f"User {email} already exists.")
            return 0
        try:
            create_user(session, email, password, args.role)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
    print(f"Created {args.role} {email}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
