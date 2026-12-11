# Arquitetura do Projeto — Corvo

## Visão Geral
Aplicação pessoal de **controle financeiro, tarefas/rotinas e compromissos**, com:
- **Aplicação Web e Mobile (React PWA)** para visualização, registro manual, instalação no celular/desktop e telas de confirmação.
- **Backend em Python** para regras de negócio, persistência, integração com Google Calendar e orquestração de linguagem natural.
- **Banco de Dados PostgreSQL (Supabase)** como fonte principal de dados estruturados.
- **LLM / AGY** para interpretar comandos em linguagem natural e gerar prévia de confirmação antes de salvar.
- **Google Calendar API** integrada **exclusivamente** a compromissos e rotinas (em sentido mútuo: app <-> Google Agenda).

## Front-End (Web & Mobile)
- **React + TypeScript + Vite (PWA)**: Base única responsiva para Web e Mobile (instalável via `vite-plugin-pwa` com manifest e Service Worker).
- **Estilização & Ícones**: Tailwind CSS + `lucide-react`.
- **Formatação de Datas e Moeda**: `Intl.NumberFormat` / `pt-BR` (`R$`).

## Back-End
- **Python 3.12+**: Linguagem principal do servidor e serviços.
- **FastAPI**: API REST tipada com **Pydantic** para validação de entrada/saída e documentação automática.
- **Google API Client / OAuth 2.0**: Integração bidirecional com o Google Calendar restrita a compromissos e rotinas.
- **Camada LLM / AGY**: Parser de linguagem natural que transforma texto livre em rascunho estruturado (`draft`) para confirmação do usuário antes da gravação definitiva.

## Banco de Dados
- **Supabase (PostgreSQL)**: Tabelas relacionais, índices, constraints e políticas de acesso (RLS quando aplicável).
- **Migrations SQL**: Versionamento incremental de schema (`supabase/migrations/`).

## Fluxos & Integrações
- **Google Agenda (Mútuo / Exclusivo para Compromissos e Rotinas)**:
  - Cria, atualiza e remove eventos no Google Calendar a partir de compromissos/rotinas confirmados no app.
  - Puxa/sincroniza eventos do Google Calendar para o app, sem enviar gastos, lembretes ou notas soltas para o calendário.
- **Confirmação em Linguagem Natural**:
  - Texto livre -> LLM/AGY extrai intenção e campos -> UI exibe resumo para confirmação (ou ajuste/cancelamento) -> só então persiste no banco e, se for compromisso/rotina, sincroniza com o Google Agenda.

## Convenções de Desenvolvimento Incremental
- Construir em fatias pequenas e testáveis (uma capacidade por vez).
- Evitar criar telas ou funcionalidades futuras antes da base correspondente estar funcionando.

## Plano Incremental (Fatias)
1. **Fatia 1 — Fundação:** estrutura inicial, primeira migration SQL (domínio financeiro) e backend FastAPI com `/health` e testes.
2. **Fatia 2 — Controle Financeiro (Backend):** CRUD de categorias e lançamentos financeiros conectado ao PostgreSQL/Supabase.
3. **Fatia 3 — Controle Financeiro (React PWA):** app web/mobile instalável em React + TypeScript + Vite PWA consumindo a API financeira.
4. **Fatia 4 — Agenda, Tarefas e Painel Geral:** schema `agenda_events` e `tasks` (preparados para Google Calendar), endpoint agregado `GET /dashboard/overview` e navegação no PWA entre Painel Geral, Financeiro e Agenda.
5. **Fatia 5+:** camada LLM/AGY (`draft` com confirmação), integração WhatsApp multimodal e sincronização bidirecional OAuth com Google Calendar.
