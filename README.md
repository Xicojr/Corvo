# Assistente Pessoal — Controle Financeiro, Tarefas/Rotinas e Compromissos

Aplicação pessoal desenvolvida de forma incremental (em fatias pequenas e testáveis), com backend em **Python + FastAPI**, banco **PostgreSQL (Supabase)** e front-end multiplataforma em **Flutter (Riverpod + Dio)**.

## Estrutura do Repositório

- `backend/` — API REST em Python (FastAPI + Pydantic) e testes automatizados.
- `supabase/migrations/` — Migrations SQL incrementais para o PostgreSQL/Supabase.
- `docs/` — Documentação de arquitetura e decisões técnicas.
- `app/` — *(próxima fatia)* Aplicação Flutter Web/Mobile.

## Stack Definida

- **Back-end:** Python 3.12+, FastAPI, Pydantic, pytest
- **Banco de Dados:** Supabase (PostgreSQL) via migrations SQL
- **Front-end:** Flutter + Riverpod + Dio + `intl` (PT-BR / `R$`)
- **Integrações futuras:** Camada LLM/AGY (`draft` com confirmação) e Google Calendar API (bidirecional e exclusiva para compromissos e rotinas)

## Executando Localmente com Docker (PostgreSQL)

Subir o banco PostgreSQL local (as migrations em `supabase/migrations/` são executadas automaticamente na inicialização do volume):

```bash
docker compose up -d
```

Verificar status e tabelas criadas:

```bash
docker compose ps
docker compose exec -T db psql -U postgres -d personal_assistant -c '\dt'
```

Aplicar uma nova migration em um banco já existente:

```bash
docker compose exec -T db psql -U postgres -d personal_assistant < supabase/migrations/NOME_DA_MIGRATION.sql
```

## Executando o Backend (Fatia 1)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
uvicorn app.main:app --reload
```

Teste de saúde:

```bash
curl http://127.0.0.1:8000/health
```

Rodar testes:

```bash
cd backend
pytest
```
