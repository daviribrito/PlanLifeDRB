---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

# Surface: PlanLifeDRB web app (all tabs)

Mode: Operate. Audience: Davi alone, desktop-first, morning planning + check-offs through the day. Task: see today, check habits/sessions, read weekly %, manage week grid, money, vault, talk to the AI.
Constraints: pt-BR, BRL, Monday-first week, dark + light with toggle (system on first visit), bottom dock on every width, floating AI button bottom-right, GitHub-style heatmap, expressive but reduced-motion-safe animation.

## Direction contract

THESIS: A personal life dashboard rendered as a faithful Apple Calendar + Health citizen: grouped inset cards, Large Titles, system type, rings. Refuses the generic SaaS sidebar-and-KPI-tiles dashboard.

OWN-WORLD: Apple grouped surfaces. Dark: near-black ground, elevated graphite cards, hairline separators; light: F2F2F7-style cool grey ground, white cards. System font stack (SF/Segoe UI Variable), 34px bold Large Title per tab, tabular numerals. Indigo is the app tint for action/selection; each module carries a Health-style category hue (Rotina indigo, Hábitos green, Finanças teal, Cofre amber, alerts red, now-line red). Translucent blurred dock.

STORY: He opens Início, reads the greeting and the "A seguir" card, sees the week's rings (hábitos, recorrentes, total) and checks habits off; dives into Rotina's week grid; asks the AI to build a plan and watches sessions appear.

FIRST VIEWPORT: Início at 1440×900: Large Title "Bom dia, Davi" + date, theme toggle and avatar top-right. Row 1: "A seguir" card (left, wide) with countdown and today timeline; Week rings card (right) with three concentric rings and per-item fractions (Academia 2/5 · 40%). Row 2: Hábitos de hoje (tap-to-check rows), Finanças summary, Planos ativos. Dock centered at bottom, AI orb bottom-right.

FORM: Pick (user-chosen) "Apple Calendário/Saúde fiel", position 1 of my list; seed key dd986f78. Signature move: Activity-style rings closing with a spring and a burst when a weekly goal hits 100%.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
