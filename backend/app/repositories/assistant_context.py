"""PostgreSQL repository for the Corvo AI personal Markdown context vault."""

from __future__ import annotations

import psycopg

from app.core.errors import BusinessRuleError, NotFoundError
from app.schemas.assistant import (
    AssistantContextDocRead,
    AssistantContextDocUpsert,
    normalize_doc_slug,
)

_DOC_COLUMNS = """
    id,
    slug,
    title,
    content,
    is_active,
    sort_order,
    created_at,
    updated_at
"""

DEFAULT_CONTEXT_DOCS: tuple[dict[str, object], ...] = (
    {
        "slug": "05-estado-atual.md",
        "title": "Estado Atual (Físico & Emocional)",
        "sort_order": 1,
        "content": (
            "# Estado Atual (Check-in Vivo)\n"
            "- **Energia física hoje (1 a 10):** \n"
            "- **Sono e recuperação muscular/física:** \n"
            "- **Estado emocional / mental:** \n"
            "- **Foco / limite para os próximos dias:** \n"
        ),
    },
    {
        "slug": "01-quem-sou-e-ritmo.md",
        "title": "Quem Sou & Ritmo Biológico",
        "sort_order": 2,
        "content": (
            "# Quem Sou & Ritmo do Dia\n"
            "- **Perfil resumido:** \n"
            "- **Horários de pico de foco profundo:** \n"
            "- **Horários de menor energia (melhor para tarefas leves/admin):** \n"
            "- **Horário ideal de sono (dormir / acordar):** \n"
            "- **Treinos (prescritos pelo meu treinador):** melhores janelas para encaixá-los sem conflitar com o trabalho:\n"
            "- **Tom que prefiro do Corvo:** Direto, pragmático, honesto e sem clichês motivacionais.\n"
        ),
    },
    {
        "slug": "02-funciona-vs-armadilhas.md",
        "title": "O que Funciona & Armadilhas",
        "sort_order": 3,
        "content": (
            "# O que FUNCIONA para mim\n"
            "- Blocos objetivos com poucas prioridades claras no dia (máx. 3 entregas críticas).\n"
            "- Proteger o horário do treino passado pelo treinador para manter energia e foco.\n\n"
            "# O que NÃO funciona (evitar ao montar meu dia!)\n"
            "- Empilhar muitas tarefas pesadas no mesmo dia (gera sobrecarga/paralisia).\n"
            "- Agendar atividades cognitivas densas muito tarde da noite.\n"
        ),
    },
    {
        "slug": "03-trabalho-e-financas.md",
        "title": "Posição Atual: Trabalho & Finanças",
        "sort_order": 4,
        "content": (
            "# Momento Profissional & Carreira\n"
            "- **Situação atual no trabalho:** \n"
            "- **Estratégia para processos seletivos / estudos:** \n\n"
            "# Posição & Diretrizes Financeiras\n"
            "- **Prioridades financeiras atuais:** \n"
            "- **Regras pessoais de gasto / reserva / aportes:** \n"
        ),
    },
    {
        "slug": "04-objetivos-e-planos.md",
        "title": "Objetivos & Norte da Fase",
        "sort_order": 5,
        "content": (
            "# Objetivos Prioritários (Curto e Médio Prazo)\n"
            "1. \n"
            "2. \n"
            "3. \n\n"
            "# O que é secundário / dizer NÃO agora\n"
            "- \n"
        ),
    },
)


def ensure_default_context_docs(conn: psycopg.Connection) -> None:
    """Seed the 5 guided Markdown templates once when the vault is completely empty."""
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*)::int AS cnt FROM public.assistant_context_docs")
        row = cur.fetchone()
        count = int(row["cnt"]) if row else 0
        if count > 0:
            return

        for doc in DEFAULT_CONTEXT_DOCS:
            cur.execute(
                """
                INSERT INTO public.assistant_context_docs (
                    slug, title, content, is_active, sort_order
                )
                VALUES (%(slug)s, %(title)s, %(content)s, TRUE, %(sort_order)s)
                ON CONFLICT (slug) DO NOTHING
                """,
                doc,
            )


def list_context_docs(
    conn: psycopg.Connection,
    *,
    active_only: bool = False,
) -> list[AssistantContextDocRead]:
    """List personal Markdown context documents, seeding templates on first use."""
    ensure_default_context_docs(conn)
    where_sql = "WHERE is_active = TRUE" if active_only else ""
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_DOC_COLUMNS}
            FROM public.assistant_context_docs
            {where_sql}
            ORDER BY sort_order ASC, slug ASC
            """
        )
        rows = cur.fetchall()
    return [AssistantContextDocRead.model_validate(r) for r in rows]


def count_active_context_docs(conn: psycopg.Connection) -> int:
    """Return count of active context docs (seeding defaults if empty)."""
    ensure_default_context_docs(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT COUNT(*)::int AS cnt FROM public.assistant_context_docs WHERE is_active = TRUE"
        )
        row = cur.fetchone()
    return int(row["cnt"]) if row else 0


def upsert_context_doc(
    conn: psycopg.Connection,
    raw_slug: str,
    payload: AssistantContextDocUpsert,
) -> AssistantContextDocRead:
    """Create or update a personal Markdown context file by slug."""
    try:
        slug = normalize_doc_slug(raw_slug)
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc

    with conn.cursor() as cur:
        cur.execute(
            f"""
            INSERT INTO public.assistant_context_docs (
                slug, title, content, is_active, sort_order
            )
            VALUES (%(slug)s, %(title)s, %(content)s, %(is_active)s, %(sort_order)s)
            ON CONFLICT (slug) DO UPDATE SET
                title = EXCLUDED.title,
                content = EXCLUDED.content,
                is_active = EXCLUDED.is_active,
                sort_order = EXCLUDED.sort_order
            RETURNING {_DOC_COLUMNS}
            """,
            {
                "slug": slug,
                "title": payload.title,
                "content": payload.content,
                "is_active": payload.is_active,
                "sort_order": payload.sort_order,
            },
        )
        row = cur.fetchone()
    assert row is not None
    return AssistantContextDocRead.model_validate(row)


def update_context_doc_from_agent(
    conn: psycopg.Connection,
    *,
    raw_slug: str,
    content: str,
    mode: str = "replace",
    title: str | None = None,
) -> AssistantContextDocRead:
    """Allow the AI strategist to update or append to a personal context doc during chat."""
    ensure_default_context_docs(conn)
    try:
        slug = normalize_doc_slug(raw_slug)
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc

    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {_DOC_COLUMNS} FROM public.assistant_context_docs WHERE slug = %s",
            (slug,),
        )
        existing = cur.fetchone()

    if existing is None:
        inferred_title = (title or slug.removesuffix(".md").replace("-", " ").title())[:140]
        return upsert_context_doc(
            conn,
            slug,
            AssistantContextDocUpsert(
                title=inferred_title,
                content=content.strip()[:16000],
                is_active=True,
                sort_order=20,
            ),
        )

    next_content = (
        f"{existing['content'].rstrip()}\n\n{content.strip()}"
        if mode == "append" and existing["content"].strip()
        else content.strip()
    )[:16000]

    return upsert_context_doc(
        conn,
        slug,
        AssistantContextDocUpsert(
            title=(title or existing["title"])[:140],
            content=next_content,
            is_active=bool(existing["is_active"]),
            sort_order=int(existing["sort_order"]),
        ),
    )


def delete_context_doc(conn: psycopg.Connection, raw_slug: str) -> None:
    """Delete a personal Markdown context file by slug."""
    try:
        slug = normalize_doc_slug(raw_slug)
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc

    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.assistant_context_docs WHERE slug = %s RETURNING id",
            (slug,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        raise NotFoundError("Documento de contexto não encontrado.")
