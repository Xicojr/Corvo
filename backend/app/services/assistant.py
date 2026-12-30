"""Personal AI assistant powered by Google Gemini API with Corvo tool-calling."""

from __future__ import annotations

import calendar
import json
import logging
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from datetime import time as dt_time
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg

from app.core.config import Settings
from app.core.errors import BusinessRuleError, DomainError
from app.repositories import agenda as agenda_repo
from app.repositories import assistant_context as context_repo
from app.repositories import finance as finance_repo
from app.repositories import investments as investments_repo
from app.repositories import jobs as jobs_repo
from app.schemas.agenda import (
    AgendaEventCreate,
    AgendaEventUpdate,
    EventOccurrenceUpsert,
    MilestoneCreate,
    MilestoneDistributeTopicsRequest,
    TaskCreate,
    TaskUpdate,
    WeekdayKey,
)
from app.schemas.assistant import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantContextDocRead,
    AssistantToolExecution,
    MutatedModule,
)
from app.schemas.finance import PaymentMethod, TransactionCreate
from app.services.activity_log import record_external_api_call

logger = logging.getLogger(__name__)

_GEMINI_TIMEOUT_SECONDS = 25.0
_MAX_TOOL_ROUNDS = 8
_RETRYABLE_HTTP_CODES = frozenset({429, 500, 502, 503, 504})
_FALLBACK_GEMINI_MODELS: tuple[str, ...] = (
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
)
_RETRY_BACKOFF_SECONDS = 0.6
_WEEKDAY_NAMES_PT = (
    "Segunda-feira",
    "Terça-feira",
    "Quarta-feira",
    "Quinta-feira",
    "Sexta-feira",
    "Sábado",
    "Domingo",
)

_VALID_PAYMENT_METHODS: set[str] = {
    "pix",
    "credit_card",
    "debit",
    "cash",
    "boleto",
    "transfer",
}
_VALID_PRIORITIES: set[str] = {"low", "medium", "high", "urgent"}


def _month_bounds(target_date: date) -> tuple[date, date]:
    last_day = calendar.monthrange(target_date.year, target_date.month)[1]
    return target_date.replace(day=1), target_date.replace(day=last_day)


def _build_system_instruction(
    now_local: datetime,
    context_docs: list[AssistantContextDocRead] | None = None,
) -> str:
    weekday_pt = _WEEKDAY_NAMES_PT[now_local.weekday()]
    base = (
        "Você é o **Corvo**, estrategista pessoal de rotina, organização e execução diária do usuário.\n"
        f"Data e hora local atual (America/Sao_Paulo): {now_local.strftime('%Y-%m-%d %H:%M')} ({weekday_pt}).\n\n"
        "Diretrizes obrigatórias:\n"
        "1. Responda sempre em português do Brasil (pt-BR), de forma direta, pragmática, empática e sem clichês motivacionais.\n"
        "2. Você NÃO é apenas um cadastrador de dados: atue como um **planejador estratégico**. "
        "Sempre cruze os arquivos do `<personal_context_files>` (ritmo biológico, estado físico/emocional atual, "
        "o que funciona vs. o que trava o usuário, trabalho/finanças e objetivos) com a carga real da agenda (`analyze_week_load` / `get_day_overview`) "
        "antes de propor ou reorganizar o dia ou a semana.\n"
        "3. **REGRA ESTRITA SOBRE TREINOS FÍSICOS:** Os treinos do usuário JÁ são prescritos pelo treinador dele. "
        "NUNCA invente planilhas de treino nem altere o conteúdo técnico prescrito pelo treinador. "
        "Seu papel é ajudar a **organizar, encaixar nos melhores horários, proteger a janela do treino e equilibrar a carga cognitiva/descanso do dia ao redor dos treinos** "
        "(ex.: mover tarefas pesadas ou ajustar horários quando o usuário estiver cansado ou com agenda apertada).\n"
        "4. Se o usuário relatar como está se sentindo hoje (sono, energia, dores, ansiedade, foco) ou pedir um check-in, "
        "use `update_personal_context_doc` em `05-estado-atual.md` para manter a memória viva atualizada e adapte o plano do dia à energia real dele.\n"
        "5. Distinção conceitual na Agenda do Corvo:\n"
        "   - **Compromisso** (`create_agenda_event` / `reschedule_agenda_event`): tem horário marcado de início e fim e bloqueia a grade (ideal para encaixar janelas de treino, reuniões, blocos fixos).\n"
        "   - **Tarefa** (`create_task` / `update_or_reschedule_task`): entregável/ação pontual com prioridade (`low`, `medium`, `high`, `urgent`) e prazo opcional.\n"
        "   - **Data-Chave / Marco** (`list_milestones`, `create_milestone`, `distribute_milestone_topics`): metas com contador regressivo (`D-X`).\n"
        "6. Em Finanças: valores em R$ (ex.: R$ 1.250,00); lançamentos futuros fora do crédito entram como `scheduled`; aportes/caixinhas/CDI/Poupança ficam em Investimentos.\n"
        "7. Nunca exclua dados destrutivamente sem confirmação explícita."
    )

    active_docs = [d for d in (context_docs or []) if d.is_active and d.content.strip()]
    if not active_docs:
        return base

    docs_blocks = "\n\n".join(
        f'### Arquivo: `{d.slug}` — {d.title}\n{d.content.strip()}'
        for d in active_docs
    )
    return (
        f"{base}\n\n"
        "<personal_context_files>\n"
        "Abaixo estão os arquivos pessoais fixos e de estado atual do usuário. Use-os ativamente como base para todo conselho e planejamento:\n\n"
        f"{docs_blocks}\n"
        "</personal_context_files>"
    )


def _tool_declarations() -> list[dict[str, Any]]:
    return [
        {
            "name": "get_day_overview",
            "description": (
                "Retorna o panorama completo do dia (ou de uma data específica): compromissos, "
                "rotinas, tarefas pendentes/atrasadas, resumo financeiro do mês e follow-ups de vagas."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "target_date": {
                        "type": "STRING",
                        "description": "Data opcional no formato YYYY-MM-DD (padrão: hoje).",
                    },
                },
            },
        },
        {
            "name": "get_financial_overview",
            "description": (
                "Consulta o panorama financeiro completo: saldo realizado, receitas e despesas do período, "
                "valores previstos futuros (a receber/a pagar), resumo de faturas de cartões de crédito e "
                "patrimônio total em investimentos/caixinhas/poupança."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "start_date": {
                        "type": "STRING",
                        "description": "Data inicial YYYY-MM-DD (padrão: 1º dia do mês atual).",
                    },
                    "end_date": {
                        "type": "STRING",
                        "description": "Data final YYYY-MM-DD (padrão: último dia do mês atual).",
                    },
                },
            },
        },
        {
            "name": "list_recent_transactions",
            "description": (
                "Lista lançamentos financeiros recentes (com filtro opcional por tipo ou busca textual), "
                "além das categorias e cartões cadastrados no Corvo."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "kind": {
                        "type": "STRING",
                        "description": "Filtro opcional: 'expense' ou 'income'.",
                    },
                    "search": {
                        "type": "STRING",
                        "description": "Termo opcional para filtrar pela descrição ou categoria.",
                    },
                    "limit": {
                        "type": "INTEGER",
                        "description": "Quantidade máxima de itens (1 a 30, padrão 12).",
                    },
                },
            },
        },
        {
            "name": "create_financial_transaction",
            "description": (
                "Registra uma nova despesa ou receita financeira no Corvo (à vista, cartão de crédito, "
                "parcelada ou futura)."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "kind": {
                        "type": "STRING",
                        "description": "'expense' para despesa/gasto ou 'income' para receita/entrada.",
                    },
                    "amount": {
                        "type": "NUMBER",
                        "description": "Valor positivo em reais (ex.: 45.90). Em compras parceladas, informe o valor TOTAL.",
                    },
                    "description": {
                        "type": "STRING",
                        "description": "Descrição clara do lançamento (ex.: 'Almoço', 'Uber', 'Venda equipamento').",
                    },
                    "occurred_on": {
                        "type": "STRING",
                        "description": "Data YYYY-MM-DD (padrão: hoje). Datas futuras não-crédito entram como previstas.",
                    },
                    "payment_method": {
                        "type": "STRING",
                        "description": "Meio: 'pix' (padrão), 'credit_card', 'debit', 'cash', 'boleto' ou 'transfer'.",
                    },
                    "card_name": {
                        "type": "STRING",
                        "description": "Nome do cartão/banco caso payment_method seja 'credit_card' ou 'debit' (ex.: 'Nubank', 'Inter').",
                    },
                    "category_name": {
                        "type": "STRING",
                        "description": "Nome opcional da categoria (ex.: 'Alimentação', 'Transporte').",
                    },
                    "installments": {
                        "type": "INTEGER",
                        "description": "Número de parcelas (1 a 36, padrão 1).",
                    },
                },
                "required": ["kind", "amount", "description"],
            },
        },
        {
            "name": "list_agenda_items",
            "description": "Lista compromissos (incluindo rotinas projetadas) e tarefas em um intervalo de datas.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "start_date": {
                        "type": "STRING",
                        "description": "Data inicial YYYY-MM-DD.",
                    },
                    "end_date": {
                        "type": "STRING",
                        "description": "Data final YYYY-MM-DD.",
                    },
                },
                "required": ["start_date", "end_date"],
            },
        },
        {
            "name": "create_agenda_event",
            "description": "Cria um novo Compromisso com horário marcado (início e fim) bloqueando a grade da agenda.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING", "description": "Título do compromisso."},
                    "date": {"type": "STRING", "description": "Data no formato YYYY-MM-DD."},
                    "start_time": {"type": "STRING", "description": "Horário inicial HH:MM (24h)."},
                    "end_time": {"type": "STRING", "description": "Horário final HH:MM (24h)."},
                    "location": {"type": "STRING", "description": "Local ou link opcional."},
                    "description": {"type": "STRING", "description": "Observações opcionais."},
                },
                "required": ["title", "date", "start_time", "end_time"],
            },
        },
        {
            "name": "create_task",
            "description": (
                "Cria uma nova Tarefa (entregável/lista com prioridade e prazo opcional, ou Sem Data "
                "quando due_on não é informado)."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING", "description": "Título da tarefa."},
                    "due_on": {
                        "type": "STRING",
                        "description": "Data opcional de entrega YYYY-MM-DD (omita para deixar na fila Sem Data).",
                    },
                    "due_time": {
                        "type": "STRING",
                        "description": "Horário-limite opcional HH:MM.",
                    },
                    "priority": {
                        "type": "STRING",
                        "description": "Prioridade: 'low', 'medium' (padrão), 'high' ou 'urgent'.",
                    },
                    "notes": {"type": "STRING", "description": "Notas opcionais."},
                },
                "required": ["title"],
            },
        },
        {
            "name": "get_jobs_overview",
            "description": "Retorna o resumo do funil do Tracker de Vagas de trabalho e próximos follow-ups/entrevistas.",
            "parameters": {
                "type": "OBJECT",
                "properties": {},
            },
        },
        {
            "name": "list_milestones",
            "description": "Lista as Datas-Chave (Marcos) ativas do usuário com contador regressivo (D-X) e progresso do plano.",
            "parameters": {
                "type": "OBJECT",
                "properties": {},
            },
        },
        {
            "name": "create_milestone",
            "description": "Cria uma nova Data-Chave (Marco) na Agenda (ex.: corrida, concurso público, casamento).",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING", "description": "Nome da data-chave (ex.: 'Meia Maratona 21k')."},
                    "target_date": {"type": "STRING", "description": "Data-alvo YYYY-MM-DD."},
                    "kind": {"type": "STRING", "description": "'training' (corrida/treino), 'study' (concurso/estudo) ou 'project' (casamento/evento)."},
                    "notes": {"type": "STRING", "description": "Observações ou objetivo opcional."},
                },
                "required": ["title", "target_date"],
            },
        },
        {
            "name": "distribute_milestone_topics",
            "description": (
                "Distribui uma lista ordenada de tópicos de estudo, treinos ou etapas pelos dias da semana "
                "escolhidos até a data-alvo de uma Data-Chave (Marco)."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "milestone_id": {"type": "STRING", "description": "UUID da data-chave (obtenha via list_milestones ou create_milestone)."},
                    "titles": {
                        "type": "ARRAY",
                        "items": {"type": "STRING"},
                        "description": "Lista ordenada de tópicos/treinos/etapas para agendar.",
                    },
                    "weekdays": {
                        "type": "ARRAY",
                        "items": {"type": "STRING"},
                        "description": "Dias da semana ('mon','tue','wed','thu','fri','sat','sun'). Padrão: seg a sex.",
                    },
                    "start_date": {"type": "STRING", "description": "Data inicial YYYY-MM-DD (padrão: hoje)."},
                },
                "required": ["milestone_id", "titles"],
            },
        },
        {
            "name": "analyze_week_load",
            "description": (
                "Diagnostica a carga detalhada dos próximos dias (compromissos, horas ocupadas por dia, "
                "tarefas agendadas com IDs, tarefas atrasadas, fila sem data e datas-chave) para planejar, "
                "equilibrar a semana e encontrar as melhores janelas para encaixar treinos e blocos de foco."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "start_date": {
                        "type": "STRING",
                        "description": "Data inicial YYYY-MM-DD (padrão: hoje).",
                    },
                    "days": {
                        "type": "INTEGER",
                        "description": "Quantidade de dias para analisar (1 a 14, padrão 7).",
                    },
                },
            },
        },
        {
            "name": "update_or_reschedule_task",
            "description": (
                "Reagenda (muda due_on/due_time), altera prioridade, renomeia ou conclui uma Tarefa existente "
                "para equilibrar o dia ou a semana do usuário."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "task_id": {"type": "STRING", "description": "UUID da tarefa (obtido em analyze_week_load, get_day_overview ou list_agenda_items)."},
                    "due_on": {"type": "STRING", "description": "Nova data YYYY-MM-DD (ou 'none' para remover data)."},
                    "due_time": {"type": "STRING", "description": "Novo horário HH:MM opcional."},
                    "priority": {"type": "STRING", "description": "'low', 'medium', 'high' ou 'urgent'."},
                    "status": {"type": "STRING", "description": "'pending', 'done' ou 'not_done'."},
                    "title": {"type": "STRING", "description": "Novo título opcional."},
                    "notes": {"type": "STRING", "description": "Novas notas opcionais."},
                },
                "required": ["task_id"],
            },
        },
        {
            "name": "reschedule_agenda_event",
            "description": (
                "Move um Compromisso ou bloco de treino existente para nova data e/ou horário (início e fim). "
                "Para rotinas recorrentes, informe occurrence_date para ajustar apenas aquele dia específico."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "event_id": {"type": "STRING", "description": "UUID do compromisso."},
                    "date": {"type": "STRING", "description": "Nova data YYYY-MM-DD."},
                    "start_time": {"type": "STRING", "description": "Novo horário inicial HH:MM."},
                    "end_time": {"type": "STRING", "description": "Novo horário final HH:MM."},
                    "occurrence_date": {
                        "type": "STRING",
                        "description": "Se o compromisso for uma rotina recorrente, data YYYY-MM-DD da ocorrência sendo ajustada.",
                    },
                    "title": {"type": "STRING", "description": "Novo título opcional."},
                },
                "required": ["event_id", "date", "start_time", "end_time"],
            },
        },
        {
            "name": "update_personal_context_doc",
            "description": (
                "Atualiza ou acrescenta informações em um arquivo pessoal (.md) do Cofre de Contexto do usuário "
                "(ex.: registrar como o usuário está física/emocionalmente hoje em '05-estado-atual.md' ou "
                "salvar um novo aprendizado em '02-funciona-vs-armadilhas.md')."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "slug": {
                        "type": "STRING",
                        "description": (
                            "Arquivo alvo: '05-estado-atual.md', '01-quem-sou-e-ritmo.md', "
                            "'02-funciona-vs-armadilhas.md', '03-trabalho-e-financas.md', "
                            "'04-objetivos-e-planos.md' ou outro slug .md."
                        ),
                    },
                    "content": {
                        "type": "STRING",
                        "description": "Conteúdo em Markdown claro e conciso.",
                    },
                    "mode": {
                        "type": "STRING",
                        "description": "'replace' (substitui o documento — ideal p/ 05-estado-atual.md) ou 'append' (acrescenta ao final).",
                    },
                },
                "required": ["slug", "content"],
            },
        },
    ]


def _parse_iso_date(raw: Any, fallback: date) -> date:
    if not raw or not isinstance(raw, str):
        return fallback
    try:
        return date.fromisoformat(raw.strip()[:10])
    except ValueError:
        return fallback


def _parse_hhmm(raw: str) -> dt_time:
    parts = raw.strip().split(":")
    return dt_time(int(parts[0]), int(parts[1]))


def _execute_tool(
    conn: psycopg.Connection,
    settings: Settings,
    today: date,
    tool_name: str,
    args: dict[str, Any],
    mutated_modules: set[MutatedModule],
) -> tuple[dict[str, Any], str]:
    """Execute one domain tool inside the request DB transaction and return (result_dict, ui_summary)."""
    tz_name = settings.default_timezone
    tz = ZoneInfo(tz_name)

    if tool_name == "get_day_overview":
        target = _parse_iso_date(args.get("target_date"), today)
        month_start, month_end = _month_bounds(target)
        fin = finance_repo.get_financial_summary(
            conn, start_date=month_start, end_date=month_end, reference_date=target
        )
        agenda_sec = agenda_repo.get_agenda_dashboard_section(
            conn,
            reference_date=target,
            timezone_name=tz_name,
            google_calendar_enabled=settings.google_calendar_enabled,
        )
        job_sum = jobs_repo.get_job_summary(conn, reference_date=target)
        return (
            {
                "reference_date": target.isoformat(),
                "today_events": [
                    {
                        "id": str(e.id),
                        "title": e.title,
                        "starts_at": e.starts_at.astimezone(tz).strftime("%H:%M"),
                        "ends_at": e.ends_at.astimezone(tz).strftime("%H:%M"),
                        "status": e.status,
                        "is_routine": e.is_routine,
                    }
                    for e in agenda_sec.today_events
                ],
                "pending_tasks": [
                    {
                        "id": str(t.id),
                        "title": t.title,
                        "due_on": t.due_on.isoformat() if t.due_on else None,
                        "priority": t.priority,
                        "status": t.status,
                    }
                    for t in agenda_sec.pending_tasks[:15]
                ],
                "overdue_tasks_count": agenda_sec.overdue_tasks_count,
                "month_finance": {
                    "total_income": str(fin.total_income),
                    "total_expense": str(fin.total_expense),
                    "balance": str(fin.balance),
                    "scheduled_income": str(fin.scheduled_income),
                    "scheduled_expense": str(fin.scheduled_expense),
                },
                "jobs_funnel": job_sum.model_dump(),
            },
            f"Panorama de {target.strftime('%d/%m/%Y')} consultado",
        )

    if tool_name == "get_financial_overview":
        default_start, default_end = _month_bounds(today)
        start_d = _parse_iso_date(args.get("start_date"), default_start)
        end_d = _parse_iso_date(args.get("end_date"), default_end)
        fin = finance_repo.get_financial_summary(
            conn, start_date=start_d, end_date=end_d, reference_date=today
        )
        invoices = finance_repo.get_card_invoices_overview(conn, reference_date=today)
        inv_overview = investments_repo.get_investments_overview(
            conn, months=3, reference_date=today, sync_remote=False
        )
        return (
            {
                "period": f"{start_d.isoformat()} a {end_d.isoformat()}",
                "realized_income": str(fin.total_income),
                "realized_expense": str(fin.total_expense),
                "realized_balance": str(fin.balance),
                "scheduled_future_income": str(fin.scheduled_income),
                "scheduled_future_expense": str(fin.scheduled_expense),
                "card_invoices_month": invoices.reference_month,
                "card_invoices_total_open": str(invoices.total_open_invoices),
                "cards": [
                    {
                        "card": item.card.name,
                        "invoice_month": item.invoice_month,
                        "status": item.status,
                        "total_amount": str(item.total_amount),
                        "due_date": item.due_date.isoformat(),
                    }
                    for item in invoices.invoices
                ],
                "investments": {
                    "total_invested": str(inv_overview.summary.total_principal),
                    "gross_balance": str(inv_overview.summary.total_gross_balance),
                    "net_balance": str(inv_overview.summary.total_net_balance),
                    "active_assets_count": inv_overview.summary.active_assets_count,
                    "assets": [
                        {
                            "name": a.name,
                            "institution": a.institution,
                            "indexer": a.indexer,
                            "net_balance": str(a.net_balance),
                        }
                        for a in inv_overview.assets[:10]
                    ],
                },
            },
            "Resumo financeiro, faturas e investimentos consultados",
        )

    if tool_name == "list_recent_transactions":
        raw_kind = args.get("kind")
        kind = raw_kind if raw_kind in {"income", "expense"} else None
        limit = max(1, min(int(args.get("limit") or 12), 30))
        search_term = str(args.get("search") or "").strip().lower()
        txs = finance_repo.list_transactions(
            conn, kind=kind, reference_date=today, limit=50 if search_term else limit
        )
        if search_term:
            txs = [
                t
                for t in txs
                if search_term in t.description.lower()
                or (t.category_name and search_term in t.category_name.lower())
            ][:limit]
        cats = finance_repo.list_categories(conn)
        cards = finance_repo.list_cards(conn, active_only=True)
        return (
            {
                "transactions": [
                    {
                        "date": t.occurred_on.isoformat(),
                        "kind": t.kind,
                        "description": t.description,
                        "amount": str(t.amount),
                        "payment_method": t.payment_method,
                        "card": t.card_name,
                        "category": t.category_name,
                        "status": t.status,
                    }
                    for t in txs
                ],
                "available_categories": [{"name": c.name, "kind": c.kind} for c in cats],
                "available_cards": [c.name for c in cards],
            },
            f"{len(txs)} lançamentos consultados",
        )

    if tool_name == "create_financial_transaction":
        kind_val = str(args.get("kind") or "expense").strip().lower()
        if kind_val not in {"income", "expense"}:
            raise BusinessRuleError("Tipo inválido: use 'expense' ou 'income'.")
        try:
            amount_dec = Decimal(str(args.get("amount"))).quantize(Decimal("0.01"))
        except (InvalidOperation, TypeError) as exc:
            raise BusinessRuleError("Valor numérico inválido para o lançamento.") from exc

        desc = str(args.get("description") or "").strip()
        occ_date = _parse_iso_date(args.get("occurred_on"), today)
        pm_raw = str(args.get("payment_method") or "pix").strip().lower()
        pm: PaymentMethod = pm_raw if pm_raw in _VALID_PAYMENT_METHODS else "pix"  # type: ignore[assignment]
        installments = max(1, min(int(args.get("installments") or 1), 36))

        # Match optional category by name (compatible with kind)
        cat_id = None
        cat_name_arg = str(args.get("category_name") or "").strip().lower()
        if cat_name_arg:
            for cat in finance_repo.list_categories(conn, kind=kind_val):  # type: ignore[arg-type]
                if cat.name.lower() == cat_name_arg or cat_name_arg in cat.name.lower():
                    cat_id = cat.id
                    break

        # Match optional card by name when payment_method is credit_card / debit
        card_id = None
        card_name_arg = str(args.get("card_name") or "").strip().lower()
        active_cards = finance_repo.list_cards(conn, active_only=True)
        if card_name_arg:
            for card in active_cards:
                if card.name.lower() == card_name_arg or card_name_arg in card.name.lower():
                    card_id = card.id
                    break
        if pm == "credit_card" and card_id is None and len(active_cards) == 1:
            card_id = active_cards[0].id
        elif pm == "credit_card" and card_id is None:
            raise BusinessRuleError(
                "Informe qual cartão usar ("
                + (", ".join(c.name for c in active_cards) or "nenhum cartão cadastrado")
                + ")."
            )

        created = finance_repo.create_transaction(
            conn,
            TransactionCreate(
                category_id=cat_id,
                card_id=card_id,
                payment_method=pm,
                kind=kind_val,  # type: ignore[arg-type]
                amount=amount_dec,
                description=desc,
                occurred_on=occ_date,
                source="natural_language",
                installments=installments,
            ),
            reference_date=today,
        )
        mutated_modules.add("finance")
        label_kind = "Receita" if kind_val == "income" else "Despesa"
        return (
            {
                "id": str(created.id),
                "description": created.description,
                "amount": str(created.amount),
                "occurred_on": created.occurred_on.isoformat(),
                "status": created.status,
                "payment_method": created.payment_method,
                "installments": installments,
            },
            f"{label_kind} registrada: {desc} (R$ {amount_dec})",
        )

    if tool_name == "list_agenda_items":
        start_d = _parse_iso_date(args.get("start_date"), today)
        end_d = _parse_iso_date(args.get("end_date"), start_d)
        events = agenda_repo.list_events(
            conn, start_date=start_d, end_date=end_d, timezone_name=tz_name, limit=60
        )
        tasks = agenda_repo.list_tasks(conn, due_before=end_d, limit=60)
        filtered_tasks = [
            t
            for t in tasks
            if (t.due_on is None and t.status == "pending")
            or (t.due_on is not None and start_d <= t.due_on <= end_d)
        ]
        return (
            {
                "events": [
                    {
                        "id": str(e.id),
                        "title": e.title,
                        "date": e.starts_at.astimezone(tz).strftime("%Y-%m-%d"),
                        "starts_at": e.starts_at.astimezone(tz).strftime("%H:%M"),
                        "ends_at": e.ends_at.astimezone(tz).strftime("%H:%M"),
                        "status": e.status,
                        "is_routine": e.is_routine,
                    }
                    for e in events
                ],
                "tasks": [
                    {
                        "id": str(t.id),
                        "title": t.title,
                        "due_on": t.due_on.isoformat() if t.due_on else None,
                        "priority": t.priority,
                        "status": t.status,
                    }
                    for t in filtered_tasks
                ],
            },
            f"Agenda consultada ({start_d.strftime('%d/%m')} a {end_d.strftime('%d/%m')})",
        )

    if tool_name == "create_agenda_event":
        title = str(args.get("title") or "").strip()
        target_d = _parse_iso_date(args.get("date"), today)
        st = _parse_hhmm(str(args.get("start_time") or "09:00"))
        et = _parse_hhmm(str(args.get("end_time") or "10:00"))
        starts_dt = datetime.combine(target_d, st, tzinfo=tz)
        ends_dt = datetime.combine(target_d, et, tzinfo=tz)
        created_evt = agenda_repo.create_event(
            conn,
            AgendaEventCreate(
                title=title,
                description=str(args.get("description")).strip()
                if args.get("description")
                else None,
                location=str(args.get("location")).strip() if args.get("location") else None,
                starts_at=starts_dt,
                ends_at=ends_dt,
                source="natural_language",
            ),
        )
        mutated_modules.add("agenda")
        return (
            {
                "id": str(created_evt.id),
                "title": created_evt.title,
                "date": target_d.isoformat(),
                "start_time": st.strftime("%H:%M"),
                "end_time": et.strftime("%H:%M"),
            },
            f"Compromisso agendado: {title} ({target_d.strftime('%d/%m')} {st.strftime('%H:%M')})",
        )

    if tool_name == "create_task":
        title = str(args.get("title") or "").strip()
        raw_due = args.get("due_on")
        due_d = _parse_iso_date(raw_due, today) if raw_due else None
        raw_time = str(args.get("due_time") or "").strip()
        due_t = _parse_hhmm(raw_time) if raw_time else None
        prio_raw = str(args.get("priority") or "medium").strip().lower()
        prio = prio_raw if prio_raw in _VALID_PRIORITIES else "medium"
        created_tsk = agenda_repo.create_task(
            conn,
            TaskCreate(
                title=title,
                due_on=due_d,
                due_time=due_t,
                priority=prio,  # type: ignore[arg-type]
                notes=str(args.get("notes")).strip() if args.get("notes") else None,
                source="natural_language",
            ),
        )
        mutated_modules.add("agenda")
        return (
            {
                "id": str(created_tsk.id),
                "title": created_tsk.title,
                "due_on": created_tsk.due_on.isoformat() if created_tsk.due_on else None,
                "priority": created_tsk.priority,
            },
            f"Tarefa criada: {title}",
        )

    if tool_name == "get_jobs_overview":
        summary = jobs_repo.get_job_summary(conn, reference_date=today)
        followups, active = jobs_repo.get_jobs_dashboard_lists(conn, reference_date=today)
        return (
            {
                "funnel": summary.model_dump(),
                "upcoming_followups": [
                    {
                        "company": j.company,
                        "role": j.role_title,
                        "status": j.status,
                        "next_step_on": j.next_step_on.isoformat() if j.next_step_on else None,
                    }
                    for j in followups
                ],
                "recent_active": [
                    {"company": j.company, "role": j.role_title, "status": j.status}
                    for j in active
                ],
            },
            "Tracker de vagas consultado",
        )

    if tool_name == "list_milestones":
        milestones = agenda_repo.list_milestones(
            conn, status="active", reference_date=today
        )
        return (
            {
                "milestones": [
                    {
                        "id": str(m.id),
                        "title": m.title,
                        "target_date": m.target_date.isoformat(),
                        "kind": m.kind,
                        "days_remaining": m.days_remaining,
                        "progress_percent": m.progress_percent,
                        "total_items": m.total_items,
                        "completed_items": m.completed_items,
                        "next_item_title": m.next_item_title,
                    }
                    for m in milestones
                ]
            },
            f"{len(milestones)} data(s)-chave consultada(s)",
        )

    if tool_name == "create_milestone":
        title = str(args.get("title") or "").strip()
        target_d = _parse_iso_date(args.get("target_date"), today)
        kind_raw = str(args.get("kind") or "project").strip().lower()
        kind_val = kind_raw if kind_raw in {"training", "study", "project"} else "project"
        created_ms = agenda_repo.create_milestone(
            conn,
            MilestoneCreate(
                title=title,
                target_date=target_d,
                kind=kind_val,  # type: ignore[arg-type]
                pinned_on_today=True,
                notes=str(args.get("notes")).strip() if args.get("notes") else None,
            ),
            reference_date=today,
        )
        mutated_modules.add("agenda")
        return (
            {
                "id": str(created_ms.id),
                "title": created_ms.title,
                "target_date": created_ms.target_date.isoformat(),
                "days_remaining": created_ms.days_remaining,
                "kind": created_ms.kind,
            },
            f"Data-chave criada: {created_ms.title} ({created_ms.target_date.strftime('%d/%m/%Y')})",
        )

    if tool_name == "distribute_milestone_topics":
        raw_id = str(args.get("milestone_id") or "").strip()
        try:
            ms_uuid = UUID(raw_id)
        except ValueError as exc:
            raise BusinessRuleError("Informe um milestone_id (UUID) válido.") from exc
        raw_titles = args.get("titles") or []
        titles = [str(t).strip() for t in raw_titles if str(t).strip()]
        valid_days = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
        raw_days = args.get("weekdays") or ["mon", "tue", "wed", "thu", "fri"]
        weekdays: list[WeekdayKey] = [
            d for d in raw_days if isinstance(d, str) and d in valid_days
        ] or ["mon", "tue", "wed", "thu", "fri"]  # type: ignore[assignment]
        start_d = _parse_iso_date(args.get("start_date"), today)
        created_tasks = agenda_repo.distribute_milestone_topics(
            conn,
            ms_uuid,
            MilestoneDistributeTopicsRequest(
                titles=titles,
                start_date=start_d,
                weekdays=weekdays,
            ),
            reference_date=today,
        )
        mutated_modules.add("agenda")
        return (
            {
                "created_count": len(created_tasks),
                "first_date": created_tasks[0].due_on.isoformat()
                if created_tasks and created_tasks[0].due_on
                else None,
                "last_date": created_tasks[-1].due_on.isoformat()
                if created_tasks and created_tasks[-1].due_on
                else None,
            },
            f"{len(created_tasks)} tópico(s) distribuído(s) no plano da data-chave",
        )

    if tool_name == "analyze_week_load":
        start_d = _parse_iso_date(args.get("start_date"), today)
        span = max(1, min(int(args.get("days") or 7), 14))
        end_d = start_d + timedelta(days=span - 1)
        all_tasks = agenda_repo.list_tasks(conn, status="pending", limit=150)
        milestones = agenda_repo.list_milestones(conn, status="active", reference_date=today)

        days_breakdown: list[dict[str, Any]] = []
        for offset in range(span):
            day_d = start_d + timedelta(days=offset)
            day_sec = agenda_repo.get_agenda_dashboard_section(
                conn,
                reference_date=day_d,
                timezone_name=tz_name,
                google_calendar_enabled=settings.google_calendar_enabled,
            )
            scheduled_evts = [
                e for e in day_sec.today_events if e.status not in ("cancelled", "not_done")
            ]
            total_minutes = 0
            evts_out: list[dict[str, Any]] = []
            for e in scheduled_evts:
                st_local = e.starts_at.astimezone(tz)
                et_local = e.ends_at.astimezone(tz)
                if not e.all_day:
                    total_minutes += max(0, int((et_local - st_local).total_seconds() // 60))
                evts_out.append(
                    {
                        "id": str(e.id),
                        "title": e.title,
                        "starts_at": st_local.strftime("%H:%M"),
                        "ends_at": et_local.strftime("%H:%M"),
                        "is_routine": e.is_routine,
                    }
                )
            day_tasks = [
                {
                    "id": str(t.id),
                    "title": t.title,
                    "priority": t.priority,
                    "is_routine": t.is_routine,
                }
                for t in day_sec.pending_tasks
                if t.due_on == day_d
            ]
            days_breakdown.append(
                {
                    "date": day_d.isoformat(),
                    "weekday": _WEEKDAY_NAMES_PT[day_d.weekday()],
                    "committed_hours": round(total_minutes / 60.0, 1),
                    "events_count": len(evts_out),
                    "tasks_count": len(day_tasks),
                    "events": evts_out,
                    "tasks": day_tasks,
                }
            )

        overdue = [
            {
                "id": str(t.id),
                "title": t.title,
                "due_on": t.due_on.isoformat(),
                "priority": t.priority,
            }
            for t in all_tasks
            if not t.is_routine and t.due_on is not None and t.due_on < today
        ][:20]
        unscheduled = [
            {"id": str(t.id), "title": t.title, "priority": t.priority}
            for t in all_tasks
            if not t.is_routine and t.due_on is None
        ][:15]

        return (
            {
                "range": f"{start_d.isoformat()} a {end_d.isoformat()}",
                "days": days_breakdown,
                "overdue_tasks": overdue,
                "unscheduled_tasks": unscheduled,
                "active_milestones": [
                    {
                        "id": str(m.id),
                        "title": m.title,
                        "target_date": m.target_date.isoformat(),
                        "days_remaining": m.days_remaining,
                        "progress_percent": m.progress_percent,
                    }
                    for m in milestones
                ],
            },
            f"Carga de {span} dia(s) analisada ({start_d.strftime('%d/%m')} a {end_d.strftime('%d/%m')})",
        )

    if tool_name == "update_or_reschedule_task":
        try:
            task_uuid = UUID(str(args.get("task_id") or "").strip())
        except ValueError as exc:
            raise BusinessRuleError("Informe um task_id (UUID) válido.") from exc

        update_kwargs: dict[str, Any] = {}
        if "due_on" in args and args["due_on"] is not None:
            raw_due = str(args["due_on"]).strip().lower()
            update_kwargs["due_on"] = None if raw_due in ("none", "null", "") else _parse_iso_date(raw_due, today)
        if args.get("due_time"):
            update_kwargs["due_time"] = _parse_hhmm(str(args["due_time"]))
        if "priority" in args and str(args["priority"]).strip().lower() in _VALID_PRIORITIES:
            update_kwargs["priority"] = str(args["priority"]).strip().lower()
        if "status" in args and str(args["status"]).strip().lower() in {"pending", "done", "not_done"}:
            update_kwargs["status"] = str(args["status"]).strip().lower()
        if args.get("title"):
            update_kwargs["title"] = str(args["title"]).strip()
        if "notes" in args and args["notes"] is not None:
            update_kwargs["notes"] = str(args["notes"]).strip() or None

        updated_t = agenda_repo.update_task(conn, task_uuid, TaskUpdate(**update_kwargs))
        mutated_modules.add("agenda")
        due_str = updated_t.due_on.strftime("%d/%m") if updated_t.due_on else "Sem data"
        return (
            {
                "id": str(updated_t.id),
                "title": updated_t.title,
                "due_on": updated_t.due_on.isoformat() if updated_t.due_on else None,
                "priority": updated_t.priority,
                "status": updated_t.status,
            },
            f"Tarefa reorganizada: {updated_t.title} → {due_str}",
        )

    if tool_name == "reschedule_agenda_event":
        try:
            evt_uuid = UUID(str(args.get("event_id") or "").strip())
        except ValueError as exc:
            raise BusinessRuleError("Informe um event_id (UUID) válido.") from exc

        target_d = _parse_iso_date(args.get("date"), today)
        st = _parse_hhmm(str(args.get("start_time") or "09:00"))
        et = _parse_hhmm(str(args.get("end_time") or "10:00"))
        starts_dt = datetime.combine(target_d, st, tzinfo=tz)
        ends_dt = datetime.combine(target_d, et, tzinfo=tz)
        existing_evt = agenda_repo.get_event(conn, evt_uuid)

        if existing_evt.recurrence_pattern != "none":
            occ_d = _parse_iso_date(args.get("occurrence_date"), target_d)
            updated_e = agenda_repo.upsert_event_occurrence(
                conn,
                parent_event_id=evt_uuid,
                occurrence_date=occ_d,
                payload=EventOccurrenceUpsert(
                    title=str(args["title"]).strip() if args.get("title") else None,
                    starts_at=starts_dt,
                    ends_at=ends_dt,
                ),
                timezone_name=tz_name,
            )
        else:
            evt_kwargs: dict[str, Any] = {
                "starts_at": starts_dt,
                "ends_at": ends_dt,
            }
            if args.get("title"):
                evt_kwargs["title"] = str(args["title"]).strip()
            updated_e = agenda_repo.update_event(
                conn, evt_uuid, AgendaEventUpdate(**evt_kwargs)
            )
        mutated_modules.add("agenda")
        return (
            {
                "id": str(updated_e.id),
                "title": updated_e.title,
                "date": target_d.isoformat(),
                "start_time": st.strftime("%H:%M"),
                "end_time": et.strftime("%H:%M"),
            },
            f"Horário ajustado: {updated_e.title} ({target_d.strftime('%d/%m')} {st.strftime('%H:%M')})",
        )

    if tool_name == "update_personal_context_doc":
        raw_slug = str(args.get("slug") or "05-estado-atual.md").strip()
        content = str(args.get("content") or "").strip()
        mode_val = "append" if str(args.get("mode") or "").lower() == "append" else "replace"
        saved_doc = context_repo.update_context_doc_from_agent(
            conn,
            raw_slug=raw_slug,
            content=content,
            mode=mode_val,
        )
        mutated_modules.add("context")
        return (
            {
                "slug": saved_doc.slug,
                "title": saved_doc.title,
                "updated_at": saved_doc.updated_at.isoformat(),
            },
            f"Contexto atualizado: {saved_doc.slug}",
        )

    return ({"error": f"Ferramenta desconhecida: {tool_name}"}, f"Ferramenta {tool_name} ignorada")


def _candidate_models(primary_model: str) -> list[str]:
    """Build ordered, deduplicated list of Gemini models (primary + stable GA fallbacks)."""
    models: list[str] = []
    for candidate in (primary_model.strip(), *_FALLBACK_GEMINI_MODELS):
        if candidate and candidate not in models:
            models.append(candidate)
    return models


def call_gemini_generate_content(
    *,
    api_key: str,
    model: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Invoke Google Gemini REST API with automatic retry and stable model fallback."""
    body_bytes = json.dumps(payload).encode("utf-8")
    last_error: BusinessRuleError | None = None

    for candidate_model in _candidate_models(model):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"

        for attempt in range(2):
            req = urllib.request.Request(
                url,
                data=body_bytes,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "x-goog-api-key": api_key,
                    "User-Agent": "CorvoAssistant/1.0",
                },
            )
            started = time.perf_counter()
            try:
                with urllib.request.urlopen(req, timeout=_GEMINI_TIMEOUT_SECONDS) as resp:
                    status_code = getattr(resp, "status", 200)
                    response_data: dict[str, Any] = json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                duration_ms = int((time.perf_counter() - started) * 1000)
                record_external_api_call(
                    provider="gemini_api",
                    module="assistant",
                    action=f"gemini.{candidate_model}.generateContent",
                    method="POST",
                    path=f"generativelanguage.googleapis.com/models/{candidate_model}",
                    status="error",
                    status_code=exc.code,
                    duration_ms=duration_ms,
                    summary=f"Erro Gemini API ({candidate_model}) · HTTP {exc.code}",
                    metadata={
                        "model": candidate_model,
                        "http_code": exc.code,
                        "attempt": attempt + 1,
                    },
                )
                if exc.code in {400, 401, 403}:
                    raise BusinessRuleError(
                        "Falha de autenticação ou configuração na Gemini API. Verifique GEMINI_API_KEY."
                    ) from exc
                if exc.code == 404:
                    last_error = BusinessRuleError(
                        f"Modelo Gemini ({candidate_model}) indisponível."
                    )
                    break  # Skip directly to next fallback model
                if exc.code in _RETRYABLE_HTTP_CODES:
                    last_error = BusinessRuleError(
                        "Limite temporário de requisições da Gemini API atingido. Tente novamente em instantes."
                        if exc.code == 429
                        else "Serviço da Gemini API temporariamente sobrecarregado. Tente novamente em instantes."
                    )
                    if attempt == 0:
                        time.sleep(_RETRY_BACKOFF_SECONDS)
                        continue
                    break  # Move to next fallback model
                raise BusinessRuleError(
                    "Serviço da Gemini API indisponível no momento."
                ) from exc
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
                duration_ms = int((time.perf_counter() - started) * 1000)
                record_external_api_call(
                    provider="gemini_api",
                    module="assistant",
                    action=f"gemini.{candidate_model}.generateContent",
                    method="POST",
                    path=f"generativelanguage.googleapis.com/models/{candidate_model}",
                    status="error",
                    duration_ms=duration_ms,
                    summary=f"Falha de rede na Gemini API ({candidate_model})",
                    metadata={
                        "model": candidate_model,
                        "error_type": type(exc).__name__,
                        "attempt": attempt + 1,
                    },
                )
                last_error = BusinessRuleError("Não foi possível conectar à Gemini API.")
                if attempt == 0:
                    time.sleep(_RETRY_BACKOFF_SECONDS)
                    continue
                break

            duration_ms = int((time.perf_counter() - started) * 1000)
            usage = response_data.get("usageMetadata") or {}
            total_tokens = usage.get("totalTokenCount")
            record_external_api_call(
                provider="gemini_api",
                module="assistant",
                action=f"gemini.{candidate_model}.generateContent",
                method="POST",
                path=f"generativelanguage.googleapis.com/models/{candidate_model}",
                status="success",
                status_code=status_code,
                duration_ms=duration_ms,
                summary=f"Gemini ({candidate_model}) · {total_tokens or 0} tokens em {duration_ms}ms",
                metadata={"model": candidate_model, "total_tokens": total_tokens},
            )
            return response_data

    raise last_error or BusinessRuleError(
        "Serviço da Gemini API indisponível no momento."
    )


def run_assistant_chat(
    conn: psycopg.Connection,
    settings: Settings,
    request_payload: AssistantChatRequest,
) -> AssistantChatResponse:
    """Process a user prompt through Gemini with iterative Corvo tool-calling."""
    if not settings.is_assistant_configured or not settings.gemini_api_key:
        raise BusinessRuleError(
            "O Assistente Corvo ainda não está ativo: configure a variável GEMINI_API_KEY "
            "(gratuita no Google AI Studio) no servidor."
        )

    now_local = datetime.now(ZoneInfo(settings.default_timezone))
    today = now_local.date()

    contents: list[dict[str, Any]] = []
    for msg in request_payload.history:
        gemini_role = "model" if msg.role == "assistant" else "user"
        contents.append({"role": gemini_role, "parts": [{"text": msg.content}]})
    contents.append({"role": "user", "parts": [{"text": request_payload.message}]})

    actions_executed: list[AssistantToolExecution] = []
    mutated_modules: set[MutatedModule] = set()
    context_docs = context_repo.list_context_docs(conn, active_only=True)
    system_instruction = _build_system_instruction(now_local, context_docs)
    tools_spec = [{"functionDeclarations": _tool_declarations()}]

    for _round in range(_MAX_TOOL_ROUNDS):
        gemini_payload: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": contents,
            "tools": tools_spec,
            "generationConfig": {
                "temperature": 0.3,
                "maxOutputTokens": 1800,
            },
        }
        try:
            raw_resp = call_gemini_generate_content(
                api_key=settings.gemini_api_key.strip(),
                model=settings.gemini_model.strip(),
                payload=gemini_payload,
            )
        except BusinessRuleError:
            if actions_executed:
                done_lines = "\n".join(f"- {act.summary}" for act in actions_executed)
                return AssistantChatResponse(
                    reply=f"Concluí as ações solicitadas (a API de texto oscilou na resposta final):\n{done_lines}",
                    actions_executed=actions_executed,
                    mutated_modules=sorted(mutated_modules),
                )
            raise

        candidates = raw_resp.get("candidates") or []
        if not candidates:
            raise BusinessRuleError("A Gemini API não retornou resposta para esta solicitação.")

        model_content = candidates[0].get("content") or {}
        parts: list[dict[str, Any]] = model_content.get("parts") or []
        function_calls = [p["functionCall"] for p in parts if "functionCall" in p]

        if not function_calls:
            text_chunks = [
                str(p.get("text") or "")
                for p in parts
                if "text" in p and not p.get("thought", False)
            ]
            reply_text = "".join(text_chunks).strip()
            if not reply_text:
                reply_text = "Pronto! Ação concluída."
            return AssistantChatResponse(
                reply=reply_text,
                actions_executed=actions_executed,
                mutated_modules=sorted(mutated_modules),
            )

        # Preserve model turn verbatim (including thoughtSignature in Gemini 2.5+)
        contents.append({"role": "model", "parts": parts})

        response_parts: list[dict[str, Any]] = []
        for fc in function_calls:
            fn_name = str(fc.get("name") or "")
            fn_args = fc.get("args") if isinstance(fc.get("args"), dict) else {}
            try:
                with conn.transaction():
                    tool_result, ui_summary = _execute_tool(
                        conn,
                        settings,
                        today,
                        fn_name,
                        fn_args,
                        mutated_modules,
                    )
                actions_executed.append(
                    AssistantToolExecution(tool=fn_name, summary=ui_summary)
                )
            except DomainError as exc:
                tool_result = {"error": str(exc)}
            except ValueError as exc:
                tool_result = {"error": str(exc)}

            response_parts.append(
                {
                    "functionResponse": {
                        "name": fn_name,
                        "response": {"result": tool_result},
                    }
                }
            )

        contents.append({"role": "user", "parts": response_parts})

    return AssistantChatResponse(
        reply="Concluí as operações solicitadas.",
        actions_executed=actions_executed,
        mutated_modules=sorted(mutated_modules),
    )
