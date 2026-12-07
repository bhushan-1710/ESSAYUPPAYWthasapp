# Roadmap

## Phase 1: Project Foundation (Current)
- Establish npm workspace monorepo (`apps/web`, `apps/server`, `packages/shared`, `database`)
- Document approved baseline architecture in `docs/ARCHITECTURE.md`
- Implement shared Zod schemas, SQLite migration runner (`node:sqlite`), Express health API, and React health page
- Verify with Vitest, TypeScript typecheck, production builds, and live connectivity check

## Future Milestones (Per PRD Section 14)
- Milestone 1b: YCloud wrapper, settings & OS-encrypted key storage
- Milestone 2: Templates & contacts import/management
- Milestone 3: Campaigns & background sending engine
- Milestone 4: Webhook server, status tracking & opt-out handling
- Milestone 5: Export, backups & rotating logs
- Milestone 6: Electron shell, Cloudflare Tunnel & Windows installer
