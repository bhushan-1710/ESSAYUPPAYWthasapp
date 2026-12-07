# EASSYUPAAY.AI — Project Context

## Overview
EASSYUPAAY.AI is a locally hosted Windows WhatsApp Broadcasting System for small businesses (target: ~4,000 customers) using the YCloud WhatsApp API.

## Phase 1 Foundation Scope
Deliver a minimal, strictly typed, testable full-stack foundation:
- Monorepo (`npm` workspaces): `apps/web`, `apps/server`, `packages/shared`, `database`
- Frontend: React + TypeScript + Vite with a Health Status page
- Backend: Node.js + Express + TypeScript with `GET /api/health`, structured logging, centralized error handling, and Zod env validation
- Database: SQLite via Node.js built-in `node:sqlite` (`DatabaseSync`) with versioned SQL migrations
- Shared: Framework-independent Zod schemas and inferred TypeScript types

## Out of Scope for Foundation
YCloud API integration, WhatsApp templates, contacts, campaigns, messaging worker, webhooks, Cloudflare Tunnel, Electron packaging.
