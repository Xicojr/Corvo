# Observabilidade com OpenTelemetry (Datadog → Grafana Cloud)

O backend FastAPI do **Corvo** está instrumentado com **OpenTelemetry (OTLP HTTP)** sem *vendor lock-in* (`backend/app/core/telemetry.py`), cobrindo automaticamente:
- **Rotas HTTP FastAPI** (`FastAPIInstrumentor`)
- **Queries SQL no Supabase Postgres** (`PsycopgInstrumentor`)
- **Consultas a APIs externas via `urllib`** (`URLLibInstrumentor` — Banco Central SGS e importador de vagas)
- **Correlação automática com `public.app_activity_logs`:** quando um trace está ativo, `trace_id` e `span_id` são salvos junto ao `metadata` da auditoria no Supabase.

Quando nenhuma variável está configurada, o OpenTelemetry opera em modo *no-op* (custo e latência zero).

---

## Fase 1 — Ativar no Datadog (Free Trial de 14 dias, Agentless na Vercel)

Como o Corvo roda em **Vercel Serverless**, usamos o **Datadog Direct OTLP Intake** (sem precisar de Datadog Agent):

Configure nas variáveis de ambiente da Vercel (e opcionalmente no `backend/.env`):

```env
OTEL_SERVICE_NAME=corvo-api
DD_API_KEY=<SUA_API_KEY_DO_DATADOG>
DD_SITE=datadoghq.com
```
*(Nota: verifique a URL do seu painel Datadog — ex.: `us5.datadoghq.com`, `us3.datadoghq.com`, `datadoghq.eu` ou `datadoghq.com` — e use exatamente esse domínio em `DD_SITE`.)*

---

## Fase 2 — Migrar para o Grafana Cloud Free Tier (antes de vencer os 14 dias!)

Para evitar cobrança ao fim do trial do Datadog:
1. No Datadog: cancele/encerre o trial ou remova métodos de pagamento e revogue a API Key.
2. Crie uma conta gratuita no **Grafana Cloud** (50 GB de traces + 50 GB de logs grátis/mês) → *Connections → OpenTelemetry (OTLP)*.
3. Na Vercel (`Settings → Environment Variables`), **remova** `DD_API_KEY` / `DD_SITE` e adicione:

```env
OTEL_SERVICE_NAME=corvo-api
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod-sa-east-1.grafana.net/otlp
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic <SEU_TOKEN_BASE64_DO_GRAFANA>
```

4. Faça um redeploy (ou aguarde o próximo commit) — **nenhuma linha de código precisa mudar**.
