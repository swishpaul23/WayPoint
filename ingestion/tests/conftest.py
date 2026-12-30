"""An empty catalog for tests that need a real database."""
import os
from pathlib import Path

import psycopg
import pytest

ADMIN = os.environ.get("TEST_DATABASE_URL")
MIGRATIONS = Path(__file__).parents[2] / "db" / "migrations"


@pytest.fixture(scope="session")
def database():
    if not ADMIN:
        pytest.skip("TEST_DATABASE_URL isn't set")
    with psycopg.connect(ADMIN, autocommit=True) as db:
        db.execute("""CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
            CREATE TABLE auth.identities (user_id uuid, provider text, identity_data jsonb)""")
        for file in sorted(MIGRATIONS.glob("*.sql")):
            db.execute(file.read_text())
        db.execute("CREATE ROLE course_loader LOGIN PASSWORD 'test' IN ROLE ingest_rw")
        yield db


@pytest.fixture
def catalog(database):
    database.execute("TRUNCATE catalog.course CASCADE")
    return database
