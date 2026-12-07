# Requirements

## Phase 1 Foundation (Complete)
- **REQ-F1:** Monorepo workspace with strict TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) — **Done**
- **REQ-F2:** Shared Zod schemas (`HealthResponse`, `ApiErrorResponse`, `EnvConfig`) in `packages/shared` — **Done**
- **REQ-F3:** SQLite database module using `node:sqlite` (`DatabaseSync`) with prepared statements, explicit transactions, and versioned SQL migrations in `database` — **Done**
- **REQ-F4:** Express backend (`apps/server`) bound to `127.0.0.1`, startup env validation, structured JSON logging, centralized error handling, and `GET /api/health` checking DB connectivity — **Done**
- **REQ-F5:** React + Vite frontend (`apps/web`) with a Health Status page displaying live `/api/health` status via Vite proxy (dev) and same-origin Express serving (prod) — **Done**
- **REQ-F6:** Automated Vitest tests covering shared schemas, env validation, DB initialization/migrations, and `GET /api/health` — **Done**

## Milestone 2: Contacts Management (Complete & Verified)
- **REQ-C1:** Versioned migration `002_contacts_and_suppression.sql` with `contacts`, independent `suppression`, and `resubscription_audit` tables — **Done**
- **REQ-C2:** Contacts repository with pagination, name/phone search, exact tag filtering, opt-out filtering, CRUD, and suppression invariants — **Done**
- **REQ-C3:** Shared Zod schemas for contact CRUD, listing, import preview/report, and confirmation — **Done**
- **REQ-C4:** Secure CSV & XLSX import with 10 MB limit, row/col caps, no formula evaluation, auto + manual column mapping, `libphonenumber-js` E.164 normalization (`+91` default, `00` international), and UTF-8 BOM + Hindi/Marathi support — **Done**
- **REQ-C5:** Three-step import workflow (Upload → Validation Report + downloadable formula-safe CSV → Confirm) with single-use 15-min preview tokens and revalidation inside transaction — **Done**
- **REQ-C6:** React `ContactsPage`, `ContactFormModal`, `ContactImportWizard`, and `contactsApi` preserving `HealthPage` — **Done**
- **REQ-C7:** Automated Vitest tests covering DB, normalization, CSV/XLSX parsing, token safety, rollback, and API CRUD/import scenarios — **Done**
