# Arquitetura & Documentação de Software — Corvo

Documento técnico de arquitetura, modelagem de domínio (ER/UML), casos de uso e fluxos de execução do **Corvo** — sistema operacional pessoal unificado para **Finanças & Patrimônio**, **Agenda & Rotinas**, **Pipeline de Carreira (Vagas)**, **Assistente de IA com Tool Calling** e **Agente Proativo Web Push**.

---

## 1. Visão Geral da Arquitetura em Camadas

![Arquitetura do Sistema Corvo](./images/corvo-architecture.png)

O Corvo foi projetado sobre quatro pilares de engenharia:

1. **Client Tier (`app/` — React 19 + TypeScript + Tailwind CSS v4 + Vite PWA):**
   - SPA instalável (*Progressive Web App*) com *Service Worker* customizado (`push-sw.js`) para cache offline e recepção de **Web Push (VAPID)**.
   - Design System proprietário **`4C · Petróleo & Papel`** ([DESIGN.md](../DESIGN.md)) com suporte nativo a Tema Escuro, Tema Claro e Sistema sem FOUC, contraste AAA e tipografia numérica tabular (`JetBrains Mono`).
   - Operação orientada a teclado: **Command Palette (`Ctrl+K`)**, **Assistente de IA (`Ctrl+J`)**, navegação rápida (`1`–`4`) e troca instantânea de tema (`T`).
2. **Application & API Tier (`backend/` — Python 3.12 + FastAPI + Pydantic v2 + Psycopg 3):**
   - Arquitetura limpa separada em `api/` (rotas REST e dependências HTTP), `schemas/` (contratos estritos com `extra="forbid"`), `repositories/` (queries SQL parametrizadas com `psycopg` sem ORM mágico) e `services/` (IA Gemini, Web Push, BCB SGS, Scraper de Vagas e Auditoria).
   - Deploy unificado via **Vercel Multi-Service** (`vercel.json`): `/` serve o bundle estático no Edge e `/api/*` roteia para funções Python serverless.
3. **Data & Security Tier (`supabase/migrations/` — PostgreSQL 16 / Supabase):**
   - **21 migrations SQL incrementais** testadas automaticamente em PostgreSQL 16 puro no GitHub Actions CI.
   - **Row-Level Security (RLS)** habilitado em todas as tabelas de domínio, bloqueando acesso direto via PostgREST (`anon`/`authenticated`) e isolando a escrita no backend autenticado.
   - Autenticação **100% passwordless** combinando **TOTP (RFC 6238)**, **Passkeys / WebAuthn (FIDO2 biometria)**, sessões `HttpOnly` assinadas e rate-limit/lockout contra força bruta.
4. **External Integrations & Observability Tier:**
   - **Google Gemini API:** assistente conversacional com *tool calling* real sobre os repositórios do Corvo.
   - **Banco Central do Brasil (API SGS):** sincronização automática de indicadores econômicos (**CDI, Selic, IPCA e TR**) para cálculo diário de rentabilidade da carteira e da Poupança.
   - **OpenTelemetry (OTLP HTTP):** instrumentação vendor-neutral de rotas FastAPI, queries `psycopg` e chamadas `urllib`, exportando traces para **Datadog** ou **Grafana Cloud** com correlação automática (`trace_id`/`span_id`) na tabela `app_activity_logs`.

---

## 2. Diagrama de Casos de Uso (Módulos & Atores)

```mermaid
flowchart LR
    User(["👤 Usuário Autenticado<br/>(Web / Mobile PWA)"])
    Cron(["⏰ Scheduler / Cron<br/>(Agente Proativo)"])
    BCB(["🏦 Banco Central<br/>(API SGS)"])
    Gemini(["✨ Google Gemini<br/>(Function Calling)"])
    OTel(["📊 Datadog / Grafana<br/>(OpenTelemetry OTLP)"])

    subgraph Corvo["Corvo — Personal Command OS"]
        UC_Auth["Autenticação Passwordless<br/>(Passkeys FIDO2 + TOTP)"]
        UC_Dash["Briefing Executivo 'Hoje'<br/>(Agenda + Saldo + Follow-ups)"]
        UC_Agenda["Gestão de Agenda, Tarefas<br/>& Rotinas Recorrentes"]
        UC_Ledger["Extrato, Lançamentos Futuros,<br/>Contas Bancárias & Terceiros"]
        UC_Cards["Cartões de Crédito, Faturas<br/>Mensais & Parcelamentos"]
        UC_Rec["Contas Recorrentes, Débito Automático<br/>& Aba de Notificações"]
        UC_Inv["Carteira de Investimentos & Caixinhas<br/>(CDI, Selic, IPCA, Poupança)"]
        UC_Wish["Wishlist Financeira &<br/>Histórico de Preços"]
        UC_Jobs["Kanban de Vagas &<br/>Importação Automática por URL"]
        UC_AI["Assistente Pessoal IA (Ctrl+J)<br/>Consulta & Criação via Tools"]
        UC_Push["Motor Proativo de Alertas<br/>Web Push (VAPID)"]
        UC_Audit["Auditoria Headless &<br/>Tracing Distribuído"]
    end

    User --> UC_Auth
    User --> UC_Dash
    User --> UC_Agenda
    User --> UC_Ledger
    User --> UC_Cards
    User --> UC_Rec
    User --> UC_Inv
    User --> UC_Wish
    User --> UC_Jobs
    User --> UC_AI

    Cron --> UC_Push
    UC_Inv <--> BCB
    UC_AI <--> Gemini
    UC_Push --> User
    UC_Audit --> OTel
```

---

## 3. Modelagem de Dados (Diagrama Entidade-Relacionamento)

```mermaid
erDiagram
    FINANCIAL_CATEGORIES ||--o{ FINANCIAL_TRANSACTIONS : classifica
    FINANCIAL_CARDS ||--o{ FINANCIAL_TRANSACTIONS : movimenta_saldo_ou_fatura
    FINANCIAL_CARDS ||--o{ FINANCIAL_CARD_INVOICE_PAYMENTS : quita_fatura
    FINANCIAL_CARDS ||--o{ FINANCIAL_INVESTMENTS : custodiado_em
    FINANCIAL_RECURRING_ENTRIES ||--o{ FINANCIAL_TRANSACTIONS : gera_competencia
    FINANCIAL_RECURRING_ENTRIES ||--o{ FINANCIAL_RECURRING_SKIPS : dispensa_mes
    FINANCIAL_INVESTMENTS ||--o{ FINANCIAL_INVESTMENT_MOVEMENTS : registra_aportes_resgates
    FINANCIAL_INVESTMENT_MOVEMENTS ||--o| FINANCIAL_TRANSACTIONS : sincroniza_extrato_1_para_1
    FINANCIAL_WISHLIST_ITEMS ||--o{ FINANCIAL_WISHLIST_PRICE_SNAPSHOTS : monitora_preco
    AGENDA_ROUTINES ||--o{ AGENDA_ROUTINE_EXCEPTIONS : excecoes_data
    AGENDA_ROUTINES ||--o{ AGENDA_ROUTINE_OCCURRENCES : ocorrencias_hibridas

    FINANCIAL_CARDS {
        uuid id PK
        text name
        numeric credit_limit
        numeric initial_balance
        int closing_day
        int due_day
        boolean is_active
    }

    FINANCIAL_TRANSACTIONS {
        uuid id PK
        uuid category_id FK
        uuid card_id FK
        uuid recurring_entry_id FK
        uuid investment_movement_id FK
        text kind "income | expense"
        text payment_method "pix | credit_card | debit | boleto | transfer | cash"
        text status "posted | scheduled | paused"
        numeric amount
        date occurred_on
        text invoice_month "YYYY-MM"
        boolean paid_by_third_party
        text paid_by_name
    }

    FINANCIAL_RECURRING_ENTRIES {
        uuid id PK
        text name
        text mode "fixed | variable"
        numeric expected_amount
        text payment_method
        int billing_day
        boolean auto_debit
        smallint_array reminder_days
        text status "active | paused"
    }

    FINANCIAL_INVESTMENTS {
        uuid id PK
        uuid card_id FK
        text name
        text asset_class
        text indexer "cdi | selic | ipca | prefixado | poupanca | manual"
        numeric rate
        numeric invested_amount
        numeric current_amount
    }

    AGENDA_EVENTS {
        uuid id PK
        text title
        timestamptz starts_at
        timestamptz ends_at
        text status "scheduled | completed | cancelled | not_done"
    }

    TASKS {
        uuid id PK
        text title
        text priority "low | medium | high | urgent"
        text status "pending | in_progress | completed | not_done"
        date due_on
    }

    JOB_APPLICATIONS {
        uuid id PK
        text company
        text role_title
        text status "saved | applied | interview | technical | offer | rejected"
        date next_step_on
    }

    PUSH_SUBSCRIPTIONS {
        uuid id PK
        text endpoint UK
        boolean is_active
    }

    APP_ACTIVITY_LOGS {
        uuid id PK
        text source "http | external_api | system"
        text module
        text action
        int status_code
        int duration_ms
        jsonb metadata "inclui trace_id e span_id"
    }
```

---

## 4. Fluxos de Sequência Principais

### 4.1. Integração Conta ↔ Investimento ↔ Extrato + Auditoria OTLP

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuário (PWA)
    participant API as FastAPI (/finance/investments)
    participant Repo as Finance Repository
    participant BCB as Banco Central (SGS)
    participant DB as Supabase Postgres 16
    participant OTel as OpenTelemetry / Audit

    U->>API: POST /finance/investments/{id}/movements (Aporte R$ 1.000 · Conta Nubank)
    activate API
    API->>Repo: create_investment_movement()
    Repo->>BCB: Atualiza CDI/Selic/IPCA/TR do dia (cache diário)
    BCB-->>Repo: Taxas vigentes
    Repo->>DB: BEGIN TRANSACTION
    Repo->>DB: INSERT financial_investment_movements (contribution)
    Repo->>DB: UPDATE financial_investments (+R$ 1.000 investido/atual)
    Repo->>DB: INSERT financial_transactions (expense, source='investment', card_id=Nubank)
    Repo->>DB: COMMIT (saldo Nubank reduz R$ 1.000 automaticamente)
    API->>OTel: Grava app_activity_logs + envia Span OTLP (trace_id correlacionado)
    API-->>U: 201 Created (Carteira + Saldo por Conta + Extrato sincronizados)
    deactivate API
```

### 4.2. Agente Proativo de Notificações Web Push (VAPID)

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Scheduler / Cron
    participant PushSvc as Notification Service
    participant DB as Supabase Postgres 16
    participant VAPID as Push Service (Browser OS)
    actor U as Dispositivo do Usuário

    Cron->>PushSvc: POST /notifications/dispatch (Bearer CRON_SECRET)
    PushSvc->>DB: Avalia compromissos (<45min), faturas (<=3d), contas manuais (reminder_days), vagas e digest
    DB-->>PushSvc: Lista de ProactiveAlerts candidatos
    loop Para cada alerta candidato
        PushSvc->>DB: Verifica dedupe_key em notification_dispatches
        alt Ainda não enviado
            PushSvc->>VAPID: Envia payload criptografado (ECDSA P-256 VAPID)
            VAPID-->>U: Exibe notificação nativa no Android / Desktop
            PushSvc->>DB: Registra dedupe_key + loga chamada externa
        end
    end
```
