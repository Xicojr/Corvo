<div align="center">

# 🐦‍⬛ CORVO

### Personal Command Operating System — Finanças, Patrimônio, Agenda, Carreira & IA Proativa

[![CI](https://github.com/Xicojr/Corvo/actions/workflows/ci.yml/badge.svg)](https://github.com/Xicojr/Corvo/actions/workflows/ci.yml)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=070C12)](https://react.dev/)
[![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL 16](https://img.shields.io/badge/Supabase-PostgreSQL_16-3ECF8E?logo=supabase&logoColor=070C12)](https://supabase.com/)
[![OpenTelemetry](https://img.shields.io/badge/Observability-OpenTelemetry_OTLP-F5A800?logo=opentelemetry&logoColor=070C12)](./docs/observability-opentelemetry.md)
[![PWA](https://img.shields.io/badge/PWA-Web_Push_%2B_Passkeys-EE9B1B)](#segurança--autenticação-passwordless)

**Aplicação Full-Stack de nível de produção** concebida como uma mesa de comando pessoal rápida (*keyboard-first* & *mobile-ready PWA*) que unifica **gestão financeira completa**, **carteira de investimentos indexada ao Banco Central**, **agenda híbrida com rotinas**, **pipeline de vagas com extração automática**, **assistente de IA com *function calling*** e **notificações Web Push proativas**.

[Demo em Produção](https://corvo-delta.vercel.app) · [Documentação de Arquitetura](./docs/architecture.md) · [Design System (`4C`)](./DESIGN.md) · [Observabilidade OTLP](./docs/observability-opentelemetry.md)

</div>

---

## Sumário

1. [Por que o Corvo existe?](#1-por-que-o-corvo-existe)
2. [Arquitetura do Sistema](#2-arquitetura-do-sistema)
3. [Funcionalidades Principais por Domínio](#3-funcionalidades-principais-por-domínio)
4. [Destaques de Engenharia & Decisões Técnicas](#4-destaques-de-engenharia--decisões-técnicas)
5. [Design System (`4C · Petróleo & Papel`) & UX Keyboard-First](#5-design-system-4c--petróleo--papel--ux-keyboard-first)
6. [Segurança & Autenticação Passwordless](#6-segurança--autenticação-passwordless)
7. [Observabilidade Distribuída & Auditoria Headless](#7-observabilidade-distribuída--auditoria-headless)
8. [Stack Tecnológica](#8-stack-tecnológica)
9. [Estrutura do Repositório](#9-estrutura-do-repositório)
10. [Executando Localmente](#10-executando-localmente)
11. [Testes Automatizados & Pipeline CI/CD](#11-testes-automatizados--pipeline-cicd)

---

## 1. Por que o Corvo existe?

Ferramentas pessoais costumam fragmentar a rotina em 5 ou 6 apps desconectados — um para lançamentos e cartões, outro para investimentos, outro para tarefas/compromissos, planilhas para vagas de emprego e lembretes avulsos de boletos. Essa fragmentação gera atrito diário e perda de contexto.

O **Corvo** resolve esse problema como um **monólito modular de alta coesão**:
- **Visão unificada do dia (`Hoje`):** cruza compromissos próximos, tarefas urgentes, saldo líquido por conta bancária, faturas prestes a vencer e follow-ups de processos seletivos em uma única tela editorial.
- **Fidelidade contábil real:** cada conta/banco possui seu próprio saldo calculado; aportes e resgates em investimentos/caixinhas movimentam automaticamente o saldo da conta vinculada e o extrato (`1:1`); despesas ou faturas pagas por terceiros contabilizam no custo de vida sem distorcer o caixa pessoal.
- **IA & Automação com ação real:** em vez de um chatbot genérico, o Assistente IA (`Ctrl+J`) executa *tools* tipadas sobre os repositórios reais, e o motor Web Push (VAPID) avisa proativamente no celular/desktop antes de vencimentos e compromissos.

---

## 2. Arquitetura do Sistema

![Arquitetura do Sistema Corvo](./docs/images/corvo-architecture.png)

> Consulte também [docs/architecture.md](./docs/architecture.md) para os diagramas completos de **Casos de Uso**, **Entidade-Relacionamento (ER)** e **Sequência**.

### Fluxo End-to-End de Requisição, Segurança e Telemetria

```mermaid
flowchart LR
    subgraph Client["Client PWA (React 19 + TS)"]
        UI["UI 4C Dual-Theme<br/>Ctrl+K · Ctrl+J"]
        SW["Service Worker<br/>Workbox + push-sw.js"]
        AuthUI["WebAuthn Passkeys<br/>+ TOTP 2FA"]
    end

    subgraph Vercel["Vercel Multi-Service"]
        CDN["Static Edge CDN (/)"]
        API["FastAPI Python 3.12 (/api/*)<br/>Pydantic v2 · Sessão HttpOnly"]
    end

    subgraph External["Integrações & APM"]
        Gemini["Google Gemini API<br/>(Tool Calling)"]
        BCB["Banco Central SGS<br/>(CDI · Selic · IPCA · TR)"]
        VAPID["Web Push VAPID<br/>(ECDSA P-256)"]
        OTLP["Datadog / Grafana Cloud<br/>(OpenTelemetry OTLP)"]
    end

    subgraph Data["Supabase PostgreSQL 16"]
        PG[("21 SQL Migrations<br/>Row-Level Security (RLS)<br/>Ledger · Agenda · Vagas · Audit")]
    end

    UI --> CDN
    UI & AuthUI -->|HTTPS + Cookie HttpOnly| API
    API -->|psycopg3 SQL parametrizado| PG
    API <-->|7 Tools Tipadas| Gemini
    API <-->|Sync Diário de Taxas| BCB
    API -->|Alertas Deduplicados| VAPID
    VAPID -->|Push Nativo| SW
    API -->|Spans HTTP + SQL + URLLib| OTLP
```

---

## 3. Funcionalidades Principais por Domínio

### 3.1. Painel Executivo (`Hoje`)
- **Briefing situacional do dia:** saudação contextual, compromissos agendados, rotinas do dia da semana, tarefas pendentes por prioridade (`urgente`, `alta`, `média`, `baixa`) e follow-ups de carreira.
- **Pulso financeiro imediato:** receitas, despesas, saldo consolidado, saldos individuais por conta bancária e alertas de faturas ou contas variáveis aguardando valor.

### 3.2. Motor Financeiro & Patrimonial (`Finanças`)
- **Saldos por Conta Bancária & Extrato Inteligente:**
  - Cadastro de contas/cartões (ex.: Nubank, Inter, Itaú) com `initial_balance` e cálculo em tempo real do saldo disponível de cada instituição.
  - Suporte a **lançamentos agendados/futuros** (`scheduled` → confirmação em 1 clique quando realizados), parcelamentos automáticos (`Nx`) e filtro por período/categoria/meio de pagamento.
  - **Custo de vida vs. Caixa pessoal (`Pago por outra pessoa`):** permite registrar despesas ou quitações de faturas pagas por terceiros (com nome opcional de quem pagou), mantendo o gasto nas métricas de custo de vida sem descontar do saldo das contas pessoais.
- **Controle Completo de Cartões & Faturas Mensais:**
  - Fechamento e vencimento automáticos por competência (`YYYY-MM`), barra de utilização de limite, status (`aberta`, `fechada`, `paga`, `atrasada`) e liquidação vinculada ao caixa ou a terceiros.
- **Contas Recorrentes, Assinaturas & Aba `Notificações`:**
  - Suporte a assinaturas **fixas** e contas da casa **variáveis** (Luz, Água, Gás, Condomínio).
  - Controle explícito de **Débito Automático (`Sim` / `Não`)**: contas fixas em débito automático (ou no cartão de crédito) são lançadas de forma idempotente no vencimento; contas manuais aguardam confirmação e permitem configurar **dias do mês para lembrar** (ex.: vence dia 19 → lembrar todo dia `05` e `12`).
  - **Aba dedicada `Notificações`:** lista exclusivamente contas manuais ativas, exibindo os dias de alerta Push e o estado no mês (*Pendente* vs. *Paga · armada p/ próximo mês*).
- **Carteira de Investimentos & Caixinhas (Integrada ao Banco Central):**
  - Suporte a Reserva de Emergência/Caixinhas, Renda Fixa, FIIs, Ações, Cripto e Internacional.
  - Indexadores **CDI, Selic, IPCA+, Prefixado, Poupança (regra oficial `0,5% a.m. + TR` ou `70% Selic + TR`) e Manual**, com sincronização diária automática via **API SGS do Banco Central do Brasil**.
  - **Integração 1:1 com Conta & Extrato:** todo aporte debita automaticamente da conta vinculada e gera o registro correspondente no extrato; todo resgate devolve o valor ao saldo da conta sem checkboxes manuais redundantes.
- **Wishlist Financeira & Monitoramento de Preços:**
  - Planejamento de compras futuras por nível de importância, preço-alvo, histórico de *snapshots* de preço (menor valor observado) e conversão direta em despesa ao comprar.

### 3.3. Agenda, Tarefas & Rotinas Híbridas (`Agenda`)
- **Fluxo unificado `+ Nova atividade`:** alternância sem perda de rascunho entre Compromisso (com data/hora de início e fim) e Tarefa, além de conversão em 1 clique de Tarefa → Compromisso.
- **Visões Dia, Semana, Mês e Kanban:** divisores claros por turno/seção na visão diária, reagendamento inteligente (*Smart Reschedule*) e status granular (`scheduled`, `in_progress`, `completed`, `not_done`, `cancelled`).
- **Rotinas semanais com ocorrências híbridas:** recorrência por dias da semana com suporte a exceções pontuais, conclusão ou dispensa por data específica sem afetar a série futura.

### 3.4. Pipeline de Carreira (`Vagas`)
- **Kanban de candidaturas:** estágios `Salva`, `Aplicada`, `Entrevista`, `Teste Técnico`, `Proposta` e `Encerrada`, com controle de salário, modelo (`remoto`, `híbrido`, `presencial`), stack e data de próximo passo (`next_step_on`).
- **Importação automática por URL:** parser server-side que extrai título do cargo, empresa, localização e descrição via metadados `JSON-LD (JobPosting)`, `OpenGraph` e heurísticas HTML a partir do link da vaga.

### 3.5. Assistente Pessoal de IA (`Ctrl+J`) & Command Palette (`Ctrl+K`)
- **Assistente IA com Function Calling (`Google Gemini`):** gaveta lateral acessível de qualquer tela (`Ctrl+J`) capaz de consultar resumo financeiro, listar compromissos/tarefas, checar faturas e **criar despesas, receitas, tarefas ou compromissos reais** invocando ferramentas Python validadas pelo domínio.
- **Command Palette (`Ctrl+K` ou `/`):** lançamento relâmpago por teclado para registrar transações, criar atividades, colar URLs de vagas, navegar entre módulos e alternar temas.

### 3.6. Agente Proativo de Notificações Web Push (`VAPID`)
- **Entrega nativa em background (`push-sw.js`):** funciona no Android e Desktop mesmo com a aba fechada, utilizando chaves assimétricas ECDSA P-256 (`pywebpush`).
- **Motor de avaliação deduplicado (`notification_dispatches`):**
  1. Compromissos iniciando nos próximos **45 minutos**;
  2. Faturas de cartão vencendo em até **3 dias** (ou atrasadas);
  3. Contas recorrentes manuais nos **`reminder_days`** configurados (enquanto não pagas na competência);
  4. Contas variáveis pendentes de valor no mês;
  5. Follow-ups de vagas vencendo no dia e **Resumo Matinal** (`07h–10h`).

---

## 4. Destaques de Engenharia & Decisões Técnicas

| Decisão Arquitetural | Motivação & Benefício Prático |
|---|---|
| **SQL Puro Parametrizado (`psycopg 3`) + 21 Migrations** | Controle total sobre CTEs, agregações financeiras com `NUMERIC(12,2)`, índices parciais de idempotência (`ON CONFLICT ... WHERE`) e zero *N+1 queries* de ORMs. |
| **Idempotência Contábil por Competência** | Índices únicos parciais (`(recurring_entry_id, recurring_competence_month)`) garantem que materializações concorrentes nunca dupliquem cobranças recorrentes. |
| **Contratos Pydantic v2 Estritos (`extra="forbid"`)** | Rejeita qualquer campo inesperado na borda HTTP (evitando vazamento acidental de dados sensíveis de cartão ou *mass assignment*). |
| **Compatibilidade Dupla Supabase & Vanilla Postgres 16** | Todas as migrations com `RLS` e `REVOKE` verificam dinamicamente `pg_roles` (`anon`, `authenticated`), permitindo rodar o mesmo SQL no Supabase em produção e em containers Postgres 16 puros no CI. |
| **OpenTelemetry Vendor-Neutral (`No-Op` por padrão)** | Zero acoplamento a SDK proprietário: basta trocar variáveis de ambiente para alternar entre Datadog Direct OTLP Intake, Grafana Cloud, Honeycomb ou Jaeger, com custo zero quando desabilitado localmente. |

---

## 5. Design System (`4C · Petróleo & Papel`) & UX Keyboard-First

O Corvo segue uma direção de arte autoral documentada em [`DESIGN.md`](./DESIGN.md), fugindo de templates genéricos:

- **Dual-Theme real (sem inversão mecânica):**
  - **Escuro (`Petróleo & Cobre`):** fundo petróleo-noturno (`#070C12` / `#0E1620`), tinta marfim (`#F6F5F0` — contraste AAA) e ações primárias em âmbar/cobre vivo (`#EE9B1B`).
  - **Claro (`Papel Quente & Petróleo`):** folha editorial marfim (`#FAF8F3`), tinta azul-petróleo profunda (`#0A1624` — contraste AAA) e âmbar queimado (`#BC5904`).
- **Hierarquia por fios de `1px` (`border-hairline`):** eliminação de caixas aninhadas e FABs flutuantes em prol de densidade limpa de mesa de operação.
- **Precisão tipográfica:** `Plus Jakarta Sans` para leitura editorial + `JetBrains Mono` (`tabular-nums`) estritamente alinhado em valores `R$`, percentuais, datas e atalhos.
- **Atalhos globais:** `Ctrl+K` (Command Palette) · `Ctrl+J` (Assistente IA) · `1` (`Hoje`) · `2` (`Agenda`) · `3` (`Finanças`) · `4` (`Vagas`) · `T` (Tema) · `R` (Atualizar).

---

## 6. Segurança & Autenticação Passwordless

- **Zero senhas armazenadas:** autenticação baseada em **TOTP (RFC 6238)** compatível com Microsoft/Google Authenticator, somada a **Passkeys / WebAuthn (FIDO2)** para desbloqueio biométrico instantâneo (Touch ID, Windows Hello, Android Biometrics).
- **Sessões `HttpOnly` + Proteção Anti-Brute-Force:** cookies de sessão assinados (`SameSite=Lax`, `Secure` em produção) e bloqueio temporário progressivo após tentativas inválidas (`AUTH_MAX_FAILED_ATTEMPTS` / `AUTH_LOCKOUT_MINUTES`).
- **Hardening no Banco (`RLS`):** todas as tabelas públicas do PostgreSQL possuem *Row-Level Security* ativado e privilégios revogados para roles públicas da API automática do Supabase.
- **Privacidade por design:** o módulo de cartões armazena apenas apelido, limite, saldo inicial e dias de fechamento/vencimento — jamais PAN, CVV ou validade.

---

## 7. Observabilidade Distribuída & Auditoria Headless

Documentado em detalhes em [`docs/observability-opentelemetry.md`](./docs/observability-opentelemetry.md):

1. **Tracing Distribuído (`backend/app/core/telemetry.py`):**
   - Instrumentação automática de rotas **FastAPI**, queries **Psycopg 3** no Postgres e chamadas externas **`urllib`** (Banco Central SGS, Google Gemini e scraper de vagas).
   - Suporte nativo tanto ao padrão `OTEL_EXPORTER_OTLP_*` (Grafana Cloud) quanto ao **Datadog Agentless OTLP Intake** (`DD_API_KEY` + `DD_SITE`) ideal para Vercel Serverless.
2. **Auditoria Headless no Supabase (`public.app_activity_logs`):**
   - Middleware HTTP que registra mutações (`POST`, `PUT`, `PATCH`, `DELETE`) e chamadas a provedores externos com latência (`duration_ms`), `status_code` e **correlação direta de `trace_id` e `span_id`**, consultável via view formatada no fuso de Brasília (`public.v_app_activity_logs_br`) sem poluir a interface do usuário.

---

## 8. Stack Tecnológica

| Camada | Tecnologias |
|---|---|
| **Frontend (Web & PWA)** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4, `vite-plugin-pwa` (Workbox + Custom Push SW), `@simplewebauthn/browser`, `lucide-react` |
| **Backend (API REST)** | Python 3.12+, FastAPI, Pydantic v2 & `pydantic-settings`, `psycopg[binary]` v3, Uvicorn |
| **Segurança** | `pyotp` (TOTP 2FA), `webauthn` (Passkeys FIDO2), Sessões `HttpOnly`, PostgreSQL Row-Level Security (RLS) |
| **IA & Notificações** | Google Gemini API (REST Function Calling), `pywebpush` (Web Push VAPID ECDSA P-256) |
| **Banco de Dados** | PostgreSQL 16 (Supabase em produção · Docker Compose em dev · Service Container no CI) |
| **Observabilidade & Qualidade** | OpenTelemetry SDK + OTLP HTTP Exporter (Datadog / Grafana Cloud), `pytest` (47 suítes end-to-end), `ruff`, TypeScript `tsc --noEmit`, GitHub Actions CI, Vercel Multi-Service |

---

## 9. Estrutura do Repositório

```text
Corvo/
├── app/                          # Frontend React 19 + TypeScript + Tailwind v4 (PWA)
│   ├── public/
│   │   └── push-sw.js            # Handler de eventos Web Push e clique em notificações
│   └── src/
│       ├── components/           # Views (Dashboard, Agenda, Finance, Investments, Recurring, Jobs, AI Drawer...)
│       ├── hooks/                # Estado sincronizado, atalhos globais e tema
│       ├── lib/                  # Formatadores pt-BR, WebAuthn helpers e reagendamento inteligente
│       ├── services/             # Cliente HTTP tipado para a API FastAPI
│       └── types/                # Contratos TypeScript espelhados com os schemas Pydantic
├── backend/                      # API Python 3.12 + FastAPI
│   ├── app/
│   │   ├── api/                  # Rotas REST (auth, dashboard, agenda, finance, jobs, assistant, notifications, activity)
│   │   ├── core/                 # Config tipada, pool/conexão Postgres, segurança, erros e OpenTelemetry
│   │   ├── repositories/         # Camada de persistência SQL (psycopg 3) e regras contábeis
│   │   ├── schemas/              # Modelos Pydantic v2 com validação estrita
│   │   └── services/             # Orquestrador IA Gemini, Web Push VAPID, BCB SGS, Scraper de Vagas e Audit Log
│   └── tests/                    # 12 módulos de testes de integração cobrindo toda a API e banco real
├── supabase/
│   └── migrations/               # 21 migrations SQL incrementais (schema, índices, views e RLS)
├── docs/
│   ├── images/                   # Diagramas vetoriais (SVG) e alta resolução (PNG) da arquitetura
│   ├── architecture.md           # Documentação técnica, Casos de Uso, Diagrama ER e Sequência
│   └── observability-opentelemetry.md
├── .github/workflows/ci.yml      # Pipeline CI (Postgres 16 + Migrations + Ruff + Pytest + Build PWA)
├── DESIGN.md                     # Especificação do Design System 4C (Petróleo & Papel)
├── docker-compose.yml            # Ambiente PostgreSQL local com bootstrap automático de migrations
└── vercel.json                   # Configuração Multi-Service (SPA Edge + FastAPI Serverless)
```

---

## 10. Executando Localmente

### Pré-requisitos
- **Python 3.12+**, **Node.js 22+** e **Docker** (com Docker Compose).

### 1. Subir o Banco PostgreSQL Local
O `docker-compose.yml` inicializa o PostgreSQL e aplica automaticamente as migrations de `supabase/migrations/`:

```bash
docker compose up -d
```

Caso adicione novas migrations posteriormente em um volume já criado:

```bash
for f in supabase/migrations/*.sql; do
  docker compose exec -T db psql -U postgres -d personal_assistant < "$f"
done
```

### 2. Configurar e Iniciar o Backend (`FastAPI`)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
```

Edite `backend/.env` definindo `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/personal_assistant` (as integrações opcionais como `TOTP_SECRET`, `GEMINI_API_KEY`, `VAPID_*` e `OTEL_*` degradam graciosamente em ambiente de desenvolvimento quando omitidas) e inicie o servidor:

```bash
uvicorn app.main:app --reload --port 8000
```

Documentação interativa OpenAPI disponível em `http://127.0.0.1:8000/docs` e health-check em `http://127.0.0.1:8000/health`.

### 3. Configurar e Iniciar o Frontend (`React PWA`)

Em outro terminal:

```bash
cd app
cp .env.example .env
npm install
npm run dev
```

Acesse `http://localhost:5173`. Para validar o bundle de produção e o Service Worker do PWA:

```bash
npm run lint
npm run build
npm run preview
```

---

## 11. Testes Automatizados & Pipeline CI/CD

A cada Pull Request ou push para `main`, o workflow [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) executa dois jobs paralelos:

1. **Backend (`ruff + pytest` com Postgres 16 real):**
   - Sobe um container `postgres:16`, aplica todas as **21 migrations SQL** em ordem cronológica, valida estilo/tipagem estática com `ruff` e executa a suíte de testes de integração (`47 testes` cobrindo autenticação, agenda/rotinas, cartões, faturas, saldos por conta, investimentos/BCB, contas recorrentes/lembretes, assistente IA, Web Push, auditoria e OpenTelemetry).
2. **Frontend (`tsc + vite build`):**
   - Executa checagem estrita de tipos TypeScript (`tsc -b --noEmit`) e compila o bundle de produção + manifesto/Service Worker PWA.

Para rodar toda a verificação localmente:

```bash
# Backend
cd backend
.venv/bin/python -m ruff check app tests
.venv/bin/python -m pytest -q

# Frontend
cd ../app
npm run lint
npm run build
```

---

<div align="center">

Desenvolvido por **Francisco Peres Júnior** · Arquitetura incremental orientada a domínio, performance e simplicidade operacional.

</div>
