# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite + TypeScript SPA in `apps/web`, consuming the existing Fastify API in `apps/api` (REST under `/api`, Bearer session token, `X-Vault-Token` for the vault). API base URL must be configurable (`VITE_API_URL`) because the target deploy is Vercel (front) with Supabase or Neon (Postgres).

## Users

One person: Davi, the owner. Personal, single-user system. He opens it mainly on his computer (desktop-first), in the morning to see the day and through the day to check things off; also on the phone. Interface can address him directly and personally.

## Product Purpose

A personal life-planning hub that puts routine/agenda, habits, finances and a password vault in one place, with notifications and an AI assistant that executes requests (e.g. "create a 3-month programming study routine from this roadmap" becomes real sessions on the calendar). Success: he plans the week, follows it, sees his consistency and money at a glance, and keeps passwords fresh.

## Positioning

Not separate apps glued together: the agenda, habits, study plans and finances share one model, and an AI agent can act on all of them (never on the vault). Concluding a habit-linked event checks the habit; study plans are distributed by a deterministic planner with conflict detection.

## Operating Context

- Tabs: Início (aggregate), Rotina (week grid like Google/Apple Calendar), Hábitos (preset catalog, check-ins, streaks, heatmap), Finanças (accounts, transactions, goals, emergency reserve, budgets, simulator), Cofre (master phrase + TOTP 2FA, 90-day expiry alerts, generator), Notificações, Configurações (profile/timezone, AI provider/key, vault settings).
- Floating AI assistant available from every screen.
- Weekly goal percentages (habits and recurring tasks, e.g. gym 2/5 = 40%) are a first-class number on Início.
- Language: Brazilian Portuguese; currency BRL; dates dd/mm; week starts Monday; timezone America/Sao_Paulo by default.

## Capabilities and Constraints

- Backend is complete (100 tests). Money is integer cents in the API. Dates are civil `YYYY-MM-DD` + `HH:mm`.
- Vault session lives only in server memory and expires after 10 min idle; the UI must handle `423 VAULT_LOCKED` by returning to the unlock screen. Passwords are revealed only via an explicit reveal call.
- Notifications are polled (`GET /api/notifications/count`), no realtime push.
- Open decision: production deploy on Vercel + Supabase/Neon requires migrating the API persistence from node:sqlite to Postgres and rethinking the in-memory vault session and the interval scheduler for serverless.

## Brand Commitments

Name: PlanLifeDRB. No logo or brand assets exist yet; do not fabricate any.

## Evidence on Hand

No real user data, imagery or testimonials. Seeds/demo content must be clearly the user's own entries created through the UI.

## Product Principles

1. Today first: the next thing to do is always one glance away.
2. Show consistency, not just tasks: weekly percentages and streaks make progress visible.
3. The AI does, the user decides: every AI action is listed and reversible through normal UI.
4. Security is felt, not fought: the vault is clearly locked/unlocked, auto-locks, and never leaks secrets into lists.
5. One model, many views: the same event appears in Início, Rotina and notifications consistently.

## Accessibility & Inclusion

No specific requirement stated; target WCAG 2.2 AA, keyboard operable, and respect `prefers-reduced-motion` (the chosen expressive motion must degrade gracefully).
