# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Uso pessoal diário em desktop e celular (PWA instalável) para operar, em um único lugar rápido e privado, compromissos/rotinas, tarefas, controle financeiro em BRL e funil de candidaturas a vagas.

## Product Purpose

Centralizar a execução prática do dia — o que precisa ser feito hoje, como está o fluxo de caixa do mês e quais processos seletivos exigem próximo passo — eliminando atrito de captura e troca entre planilhas, calendários e blocos de notas separados.

## Positioning

Mesa de comando pessoal unificada que combina agenda híbrida (compromissos + rotinas recorrentes com exceções por ocorrência e sincronização bidirecional com Google Calendar), captura rápida em linguagem natural (gastos, receitas, tarefas e importação de vagas por link), operação offline com fila de sincronização e autenticação própria com TOTP e Passkeys (WebAuthn).

## Operating Context

Consultado várias vezes ao longo do dia entre blocos de trabalho: abertura rápida pela manhã para revisar o roteiro de hoje, lançamentos relâmpago de gastos ou tarefas via teclado/celular em poucos segundos e revisão semanal de agenda (modo Dia e Kanban Semana), finanças e candidaturas.

## Capabilities and Constraints

- Quatro áreas integradas: `Hoje` (visão consolidada e captura rápida), `Agenda` (modos Dia com swipe e Semana em Kanban com drag-and-drop, rotinas e reagendamento inteligente), `Finanças` (resumo, gráficos mensais/por categoria, histórico e categorias) e `Vagas` (importação via URL, funil por etapa e controle de follow-ups).
- Funcionamento offline-first no navegador/PWA com fila local de mutações e sincronização ao reconectar.
- Segurança opcional por sessão com código TOTP e biometria/Passkeys.
- Idioma: Português do Brasil (`pt-BR`), moeda em Real (`BRL`).

## Brand Commitments

- Nome: **Corvo**.
- Esquema cromático confirmado: sistema dual-theme de alto contraste **4C · Petróleo & Papel** — no modo escuro, **Azul-Petróleo & Âmbar/Cobre** (`#070C12` trilho, `#0E1620` folha, `#F6F5F0` tinta marfim e `#EE9B1B` ação primária com texto escuro `#081018`); no modo claro, **Papel Editorial Quente & Petróleo** (`#EAE8E1` trilho, `#FAF8F3` folha, `#0A1624` tinta azul-petróleo e `#BC5904` ação primária com texto claro `#FFFFFF`), com alternância entre Escuro, Claro e Sistema.
- Direção de experiência confirmada: ferramenta de precisão rápida e fluida (referência funcional: Linear / Things / Raycast), navegação horizontal enxuta com captura global (`Ctrl+K` / `⌘K`), sem barra lateral administrativa larga e sem aparência de template genérico de IA.

## Evidence on Hand

- API real em FastAPI + PostgreSQL/Supabase (`backend/`) e cliente React + TypeScript + Tailwind CSS v4 + Vite PWA (`app/`).
- Ícones e manifesto PWA em `app/public/`.

## Product Principles

- **Velocidade de captura acima de cerimônia:** registrar um gasto, tarefa ou link de vaga deve levar segundos, direto da tela atual ou por atalho global de teclado.
- **Clareza operacional imediata:** a primeira dobra responde o que vence hoje, qual o próximo compromisso e qual o saldo real do mês sem exigir cliques exploratórios.
- **Densidade respirável e zero gordura visual:** controles integrados ao fluxo de leitura, largura aproveitada para o trabalho real e ausência de caixas decorativas redundantes.
- **Confiabilidade em qualquer rede:** feedback imediato, estados vazios instrutivos e sincronização transparente quando offline.

## Accessibility & Inclusion

- Tema escuro de alto contraste legível, navegação completa por teclado (atalhos globais, anéis `:focus-visible` nítidos, `Esc` em diálogos), alvos de toque confortáveis no mobile e respeito integral a `prefers-reduced-motion`.
