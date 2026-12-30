#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@localhost:5439/corvo_test}"
export DATABASE_URL="$TEST_DATABASE_URL"

echo "1/3 Subindo PostgreSQL de teste isolado (Docker porta 5439)..."
docker compose -f "$ROOT_DIR/docker-compose.test.yml" up -d --wait

echo "2/3 Aplicando migrations pendentes em corvo_test..."
"$ROOT_DIR/backend/.venv/bin/python" - <<'PY'
import os
from pathlib import Path
import psycopg

root = Path(os.environ.get("ROOT_DIR", "."))
migrations = sorted((root / "supabase" / "migrations").glob("*.sql"))
with psycopg.connect(os.environ["TEST_DATABASE_URL"], autocommit=True) as conn:
    with conn.cursor() as cur:
        cur.execute(
            "create table if not exists public._corvo_test_migrations ("
            "filename text primary key, applied_at timestamptz not null default now())"
        )
        cur.execute("select filename from public._corvo_test_migrations")
        already_applied = {row[0] for row in cur.fetchall()}

        # If schema was already initialized before tracking table existed, reset cleanly once
        if not already_applied:
            cur.execute("select to_regclass('public.financial_categories')")
            if cur.fetchone()[0] is not None:
                cur.execute("drop schema public cascade; create schema public;")
                cur.execute(
                    "create table public._corvo_test_migrations ("
                    "filename text primary key, applied_at timestamptz not null default now())"
                )

        applied_now = 0
        for migration in migrations:
            if migration.name in already_applied:
                continue
            cur.execute(migration.read_text(encoding="utf-8"))
            cur.execute(
                "insert into public._corvo_test_migrations (filename) values (%s)",
                (migration.name,),
            )
            applied_now += 1
print(f"   OK: {applied_now} nova(s) migration(s) aplicada(s) ({len(migrations)} no total).")
PY

echo "3/3 Rodando ruff + pytest contra banco isolado (ZERO impacto em produção)..."
cd "$ROOT_DIR/backend"
.venv/bin/ruff check app tests
.venv/bin/python -m pytest "$@"
