# Phase 1 Foundation Requirements

- **REQ-F1:** Monorepo workspace with strict TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)
- **REQ-F2:** Shared Zod schemas (`HealthResponse`, `ApiErrorResponse`, `EnvConfig`) in `packages/shared`
- **REQ-F3:** SQLite database module using `node:sqlite` (`DatabaseSync`) with prepared statements, explicit transactions, and versioned SQL migrations in `database`
- **REQ-F4:** Express backend (`apps/server`) bound to `127.0.0.1`, startup env validation, structured JSON logging, centralized error handling, and `GET /api/health` checking DB connectivity
- **REQ-F5:** React + Vite frontend (`apps/web`) with a Health Status page displaying live `/api/health` status via Vite proxy (dev) and same-origin Express serving (prod)
- **REQ-F6:** Automated Vitest tests covering shared schemas, env validation, DB initialization/migrations, and `GET /api/health`
