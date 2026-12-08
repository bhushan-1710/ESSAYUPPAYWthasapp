# Roadmap

## Phase 1: Project Foundation (Complete)
- Establish npm workspace monorepo (`apps/web`, `apps/server`, `packages/shared`, `database`)
- Document approved baseline architecture in `docs/ARCHITECTURE.md`
- Implement shared Zod schemas, SQLite migration runner (`node:sqlite`), Express health API, and React health page

## Milestone 2: Contacts Management (Complete & Verified)
- Versioned SQLite migration `002_contacts_and_suppression.sql` (`contacts`, `suppression`, `resubscription_audit`)
- Contacts repository with prepared statements, exact tag matching (`json_each`), transactions, and opt-out/resubscription invariants
- Shared Zod schemas, phone normalization (`libphonenumber-js`), secure CSV/XLSX import (`read-excel-file`), and 3-step import API
- React Contacts Management UI, Add/Edit modal with explicit resubscription flow, and 3-step Import Wizard
- 20/20 Vitest tests passing

## Milestone 3: Settings, Secure Credential Storage & YCloud Foundation (Complete & Verified)
- Versioned SQLite migration `003_settings_and_credentials.sql` (`settings`, `secure_credentials`)
- Windows DPAPI (`DataProtectionScope.CurrentUser`) credential encryption via stdin/stdout PowerShell
- Centralized YCloud v2 API client (`fetch`, Zod validation, `429`/`5xx` retries, pagination)
- Settings & YCloud routes + React `SettingsPage`

## Milestone 4: WhatsApp Templates Management (Complete & Verified)
- Versioned SQLite migration `004_templates.sql` (`templates` table + repository)
- Shared Zod schemas & reusable template variable/component validation (`packages/shared`)
- Extended `YCloudClient` template operations + `TemplatesService` (manual, startup, periodic sync with overlap protection)
- Backend `/api/templates` routes + React `TemplatesPage`, `TemplateEditor`, and live `TemplatePreview`

## Milestone 5A: Campaign Management & Preparation (Complete & Verified)
- Versioned SQLite migration `005_campaigns.sql` (`campaigns`, `campaign_messages` with frozen recipient snapshots)
- Shared Zod campaign schemas (`packages/shared/src/schemas/campaigns.ts`)
- `campaignsRepository.ts` + `campaignsService.ts` + `/api/campaigns` routes (template eligibility, 3-mode audience, suppression checks, variable mapping, server-side preview, cost estimate, IST scheduling)
- React `CampaignsPage` + 4-step `CampaignWizard` (`CampaignTemplateSelector`, `CampaignAudienceSelector`, `CampaignVariableMapper`, `CampaignReview`)

## Remaining Phase 1 Product Milestones (Not Yet Implemented)
- Milestone 1b: YCloud wrapper, settings & OS-encrypted key storage
- Milestone 2b: WhatsApp templates (create, list, sync, preview)
- Milestone 3: Campaigns & background sending engine
- Milestone 4: Webhook server, status tracking & opt-out handling
- Milestone 5: Campaign data export, backups & rotating logs
- Milestone 6: Electron shell, Cloudflare Tunnel & Windows installer
