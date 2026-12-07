# Project State

- **Current Phase:** Phase 1 — Project Foundation Complete (Product Features Pending)
- **Foundation Milestone:** Complete & Verified (build, typecheck, db:migrate, 11/11 tests, live health & proxy checks)
- **Phase 1 Product Features:** **Not Yet Implemented** (YCloud API integration, templates, contacts, campaigns, sending worker, webhooks, export, backups, Electron)
- **Runtime:** Node.js v24.19.0 (`node:sqlite`)
- **Decisions:**
  - Use `node:sqlite` (`DatabaseSync`) behind repository abstraction; no `better-sqlite3` or Drizzle ORM
  - No `cors` dependency; Vite proxy in dev, same-origin Express static serving in prod
  - Use `npm.cmd` in Windows PowerShell
