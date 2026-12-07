# EASSYUPAAY.AI

Locally hosted Windows WhatsApp Broadcasting System (Phase 1 Foundation).

## Prerequisites
- Node.js `>= 24.0.0` (uses built-in `node:sqlite`)

## Scripts
- `npm.cmd install` — Install workspace dependencies
- `npm.cmd run dev` — Run backend (`127.0.0.1:3001`) and frontend (`127.0.0.1:5173`) concurrently
- `npm.cmd run db:migrate` — Apply pending SQLite migrations
- `npm.cmd run typecheck` — Run TypeScript type checking across all workspaces
- `npm.cmd run build` — Build all workspaces for production
- `npm.cmd test` — Run Vitest test suite
