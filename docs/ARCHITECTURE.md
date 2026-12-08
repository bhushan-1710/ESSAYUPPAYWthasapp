# EASSYUPAAY.AI — System Architecture Baseline (Phase 1)

## 1. Architectural Baseline
Derived from **EASSYUPAAY.AI – WhatsApp Broadcasting System (Phase 1 PRD, Section 7)** and approved Phase 1 foundation decisions.

## 2. Monorepo Structure (`npm` Workspaces)
- `apps/web` (`@eassyupaay/web`): React + TypeScript + Vite SPA
- `apps/server` (`@eassyupaay/server`): Node.js + Express + TypeScript REST API & static SPA host
- `packages/shared` (`@eassyupaay/shared`): Framework-independent Zod validation schemas & TypeScript types
- `database` (`@eassyupaay/database`): SQLite connection management, repository helpers, and versioned SQL migrations

## 3. Key Technical Decisions
- **Runtime:** Node.js `v24.19.0` with strict TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`).
- **Database:** Built-in `node:sqlite` (`DatabaseSync`). All SQLite access is isolated in `@eassyupaay/database` using prepared statements, parameterized queries, explicit transactions, and versioned `.sql` migrations tracked in `_migrations`.
  - *Note for future Electron milestone:* Verify `node:sqlite` availability in the chosen Electron Node runtime before desktop packaging.
- **HTTP & Origin Strategy:** Express binds to `127.0.0.1` only. No `cors` package is used: Vite proxies `/api` to the backend in development, and Express serves the built `apps/web/dist` bundle on the same origin in production.
- **Validation & Contracts:** Zod schemas in `@eassyupaay/shared` define API responses, error payloads, and environment configuration.
- **Logging & Errors:** Structured JSON logs on the server (`info`, `warn`, `error`) and centralized Express error-handling middleware returning a consistent `ApiErrorResponse`.
- **Credential Storage (Windows DPAPI):** Secrets (`ycloud_api_key`, etc.) are encrypted with Windows DPAPI (`DataProtectionScope.CurrentUser`) via `credentialStore.ts` before persistence in `secure_credentials`. `CurrentUser` scope ties decryption to the Windows user account; restoring a database backup on a different Windows profile or machine requires re-entering credentials.
- **YCloud API v2 Integration:** Centralized in `apps/server/src/services/ycloudClient.ts` (`https://api.ycloud.com/v2`, `X-API-Key` header). Verified endpoints:
  - `GET /whatsapp/businessAccounts` (`ycloud.readme.io/reference/whatsapp_business_account-list`)
  - `GET /whatsapp/phoneNumbers` with `filter.wabaId` (`ycloud.readme.io/reference/whatsapp_phone_number-list`)
  - `GET /balance` returning `{ amount, currency }` (`ycloud.readme.io/reference/balance-retrieve`)
  - `GET /whatsapp/templates` (1-based `page`, `limit` 1-100, `filter.wabaId`, `filter.name`, `filter.language`, `filter.status`)
  - `POST /whatsapp/templates`, `GET /whatsapp/templates/{wabaId}/{name}/{language}`, `PATCH /whatsapp/templates/{wabaId}/{name}/{language}`, `DELETE /whatsapp/templates/{wabaId}/{name}/{language}`
  - **Templates Scope Notes:** Initial builder supports `HEADER` (`TEXT`, `IMAGE`, `VIDEO`, `DOCUMENT` handles), `BODY` (`{{1}}`..`{{N}}` with `example.body_text`), `FOOTER`, and `BUTTONS` (`QUICK_REPLY`, `URL`, `PHONE_NUMBER`). Advanced component types (carousel, limited-time-offer, Flow, advanced OTP) are deferred. Webhook-based template status updates (`PRD FR-7`) are deferred to the Webhook milestone; manual, startup, and periodic sync are active now.
