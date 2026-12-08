// @vitest-environment jsdom
import type { AddressInfo } from 'node:net';
import {
  createContact,
  openDatabase,
  runMigrations,
  saveEncryptedCredential,
  updateSettings,
  upsertTemplate,
} from '@eassyupaay/database';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnv } from '../../server/src/config/env.js';
import type { CredentialStore } from '../../server/src/services/credentialStore.js';
import { YCloudClient } from '../../server/src/services/ycloudClient.js';
import { createLogger } from '../../server/src/utils/logger.js';
import { App } from '../src/App.js';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let closeServer: (() => Promise<void>) | null = null;
const originalFetch = globalThis.fetch;

async function waitForText(text: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (container.textContent?.includes(text)) {
      return;
    }
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
  }
  throw new Error(`Timed out waiting for text: "${text}". Current DOM text:\n${container.textContent}`);
}

function clickButton(label: string) {
  const buttons = Array.from(container.querySelectorAll('button'));
  const target = buttons.find((b) => b.textContent?.trim() === label);
  if (!target) {
    throw new Error(`Button "${label}" not found. Available: ${buttons.map((b) => b.textContent?.trim()).join(', ')}`);
  }
  target.click();
}

function setInputValue(input: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(async () => {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
  const app = createApp({ db, env, logger: createLogger('error') });

  const baseUrl = await new Promise<string>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      closeServer = () =>
        new Promise<void>((res, rej) => {
          server.close((err) => {
            db.close();
            if (err) rej(err);
            else res();
          });
        });
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });

  // Route relative /api/* fetches from the React app directly to the live Express test server
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' && input.startsWith('/') ? `${baseUrl}${input}` : input;
    const { signal: _jsdomSignal, ...restInit } = init ?? {};
    if (restInit.body && typeof (restInit.body as FormData).entries === 'function') {
      const boundary = '----VitestJsdomBoundary7MA4YWxkTrZu0gW';
      const chunks: Buffer[] = [];
      for (const [key, val] of (restInit.body as FormData).entries()) {
        if (typeof val === 'string') {
          chunks.push(
            Buffer.from(
              `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${val}\r\n`,
              'utf8',
            ),
          );
        } else {
          const bytes = Buffer.from(await val.arrayBuffer());
          chunks.push(
            Buffer.from(
              `--${boundary}\r\nContent-Disposition: form-data; name="${key}"; filename="${val.name}"\r\nContent-Type: ${val.type || 'application/octet-stream'}\r\n\r\n`,
              'utf8',
            ),
            bytes,
            Buffer.from('\r\n', 'utf8'),
          );
        }
      }
      chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
      return originalFetch(url, {
        ...restInit,
        headers: {
          ...(restInit.headers as Record<string, string> | undefined),
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        body: Buffer.concat(chunks),
      });
    }
    return originalFetch(url, restInit);
  }) as typeof fetch;

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  if (closeServer) {
    await closeServer();
    closeServer = null;
  }
});

describe('Frontend Contacts & Health UI Integration', () => {
  it('verifies Contacts listing, CRUD, suppression/resubscription, 3-step CSV import, manual mapping, search/filter, and System Health', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // 1. Initial empty state
    await waitForText('Contacts (0)');
    await waitForText('No contacts match the current filters.');

    // 2. Add contact error state + success state
    await act(async () => {
      clickButton('+ Add Contact');
    });
    const nameInput = container.querySelector('input[placeholder*="राजेश"]') as HTMLInputElement;
    const phoneInput = container.querySelector('input[placeholder*="9876543210"]') as HTMLInputElement;
    const tagsInput = container.querySelector('input[placeholder*="vip"]') as HTMLInputElement;

    await act(async () => {
      setInputValue(nameInput, 'Test Bad');
      setInputValue(phoneInput, '12345');
    });
    await act(async () => {
      clickButton('Create Contact');
    });
    await waitForText('Ambiguous number');

    await act(async () => {
      setInputValue(nameInput, 'Suresh Nair');
      setInputValue(phoneInput, '9876512345');
      setInputValue(tagsInput, 'retail, pune');
    });
    await act(async () => {
      clickButton('Create Contact');
    });
    await waitForText('Added contact "Suresh Nair".');
    await waitForText('+919876512345');
    await waitForText('ACTIVE');

    // 3. Edit contact -> opt out -> verify SUPPRESSED -> explicit resubscribe
    await act(async () => {
      clickButton('Edit');
    });
    const optOutCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      optOutCheckbox.click();
    });
    await act(async () => {
      clickButton('Save Changes');
    });
    await waitForText('SUPPRESSED');

    await act(async () => {
      clickButton('Edit');
    });
    await waitForText('This number is on the suppression list');
    await act(async () => {
      clickButton('Explicit Resubscribe…');
    });
    const reasonInput = container.querySelector('input[placeholder*="WhatsApp"]') as HTMLInputElement;
    const confirmBox = container.querySelector('.resub-panel input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(reasonInput, 'Customer opted back in');
      confirmBox.click();
    });
    await act(async () => {
      clickButton('Confirm Resubscription');
    });
    await waitForText('Resubscribed "Suresh Nair" with audit log.');
    await waitForText('ACTIVE');

    // 4. 3-Step Import Wizard (auto-detected CSV + report link + confirm)
    await act(async () => {
      clickButton('Import CSV / XLSX');
    });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const autoCsv = new File(
      ['\uFEFFName,Mobile,Tags\r\nराजेश पाटील,9876543210,"vip,pune"\r\nअनीता शर्मा,+14155552671,usa\r\nBad,12345,bad\r\n'],
      'auto.csv',
      { type: 'text/csv' },
    );
    Object.defineProperty(fileInput, 'files', { value: [autoCsv], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      clickButton('Validate File');
    });
    await waitForText('Invalid Phones');
    await waitForText('Download Report CSV');

    const reportLink = container.querySelector('a[download="import-validation-report.csv"]') as HTMLAnchorElement;
    expect(reportLink.getAttribute('href')).toMatch(/^\/api\/contacts\/import\/.+\/report\.csv$/);
    const reportFetch = await fetch(reportLink.getAttribute('href')!);
    expect(reportFetch.status).toBe(200);
    expect(await reportFetch.text()).toContain('12345');

    await act(async () => {
      clickButton('Confirm Import (2 contacts)');
    });
    await waitForText('Imported 2 contacts successfully');
    await act(async () => {
      clickButton('Done');
    });
    await waitForText('राजेश पाटील');
    await waitForText('अनीता शर्मा');

    // 5. 3-Step Import Wizard (manual column mapping)
    await act(async () => {
      clickButton('Import CSV / XLSX');
    });
    const fileInput2 = container.querySelector('input[type="file"]') as HTMLInputElement;
    const manualCsv = new File(['Person,Cell\r\nमहेश कुलकर्णी,9876500001\r\n'], 'manual.csv', {
      type: 'text/csv',
    });
    Object.defineProperty(fileInput2, 'files', { value: [manualCsv], configurable: true });
    await act(async () => {
      fileInput2.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      clickButton('Validate File');
    });
    await waitForText('Could not automatically detect both Name and Phone columns');

    const selects = Array.from(container.querySelectorAll('.mapping-grid select')) as HTMLSelectElement[];
    await act(async () => {
      setInputValue(selects[0]!, 'Person');
      setInputValue(selects[1]!, 'Cell');
    });
    await act(async () => {
      clickButton('Apply Mapping');
    });
    await waitForText('Confirm Import (1 contacts)');
    await act(async () => {
      clickButton('Confirm Import (1 contacts)');
    });
    await waitForText('Imported 1 contacts successfully');
    await act(async () => {
      clickButton('Done');
    });
    await waitForText('महेश कुलकर्णी');

    // 6. Search & Filters
    const searchInput = container.querySelector('input[aria-label="Search contacts"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, 'राजेश');
    });
    await waitForText('Contacts (1)');
    await act(async () => {
      setInputValue(searchInput, '');
    });
    await waitForText('Contacts (4)');

    const tagSelect = container.querySelector('select[aria-label="Filter by tag"]') as HTMLSelectElement;
    await act(async () => {
      setInputValue(tagSelect, 'vip');
    });
    await waitForText('Contacts (1)');
    await act(async () => {
      setInputValue(tagSelect, '');
    });
    await waitForText('Contacts (4)');

    // 7. Delete contact
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => {
      const deleteButtons = Array.from(container.querySelectorAll('button')).filter(
        (b) => b.textContent?.trim() === 'Delete',
      );
      deleteButtons[deleteButtons.length - 1]!.click(); // Suresh Nair (oldest, ordered DESC)
    });
    await waitForText('Deleted contact "Suresh Nair".');
    await waitForText('Contacts (3)');

    // 8. System Health tab
    await act(async () => {
      clickButton('System Health');
    });
    await waitForText('Backend & Database Connectivity');
    await waitForText('OK');
    await waitForText('connected');
  });

  it('verifies Settings UI: first-run setup, API key save & clear, test connection, WABA/sender selection, balance, costs, and error state', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
    const logger = createLogger('error');
    const fakeStore: CredentialStore = {
      encrypt: async (p) => `ENC(${p})`,
      decrypt: async (c) => c.slice(4, -1),
    };
    let shouldFailAuth = false;
    const ycloudClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (input) => {
        if (shouldFailAuth) {
          return new Response(JSON.stringify({ message: 'bad key' }), { status: 401 });
        }
        const url = String(input);
        if (url.includes('/whatsapp/businessAccounts')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'waba_99', name: 'Anand Quality' }] }),
            { status: 200 },
          );
        }
        if (url.includes('/whatsapp/phoneNumbers')) {
          return new Response(
            JSON.stringify({
              items: [{ phoneNumber: '+919876543210', wabaId: 'waba_99', verifiedName: 'Anand' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes('/balance')) {
          return new Response(JSON.stringify({ amount: 500.25, currency: 'INR' }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      },
    });

    const settingsApp = createApp({ db, env, logger, credentialStore: fakeStore, ycloudClient });
    const settingsBaseUrl = await new Promise<string>((resolve) => {
      const s = settingsApp.listen(0, '127.0.0.1', () => {
        const addr = s.address() as AddressInfo;
        const prevClose = closeServer;
        closeServer = async () => {
          await new Promise<void>((r) => s.close(() => r()));
          db.close();
          if (prevClose) await prevClose();
        };
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });

    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' && input.startsWith('/') ? `${settingsBaseUrl}${input}` : input;
      const { signal: _sig, ...rest } = init ?? {};
      return originalFetch(url, rest);
    }) as typeof fetch;

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      clickButton('Settings');
    });

    await waitForText('First-Run Setup:');
    await waitForText('Not Configured');

    // Save API key and verify field clears
    const keyInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(keyInput, 'yc_test_key_123456');
    });
    await act(async () => {
      clickButton('Save API Key');
    });
    await waitForText('YCloud API key encrypted and saved securely.');
    await waitForText('Configured (DPAPI Encrypted)');
    const freshKeyInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    expect(freshKeyInput.value).toBe('');

    // Failure state on connection test
    shouldFailAuth = true;
    await act(async () => {
      clickButton('Test Connection & Fetch Balance');
    });
    await waitForText('YCloud API key is invalid or unauthorized');

    // Success state: WABA, phone, balance
    shouldFailAuth = false;
    await act(async () => {
      clickButton('Test Connection & Fetch Balance');
    });
    await waitForText('Balance: 500.25 INR');
    await waitForText('Anand Quality (waba_99)');

    const selects = Array.from(container.querySelectorAll('select')) as HTMLSelectElement[];
    await act(async () => {
      setInputValue(selects[0]!, 'waba_99');
    });
    await act(async () => {
      setInputValue(selects[1]!, '+919876543210');
    });

    const textInputs = Array.from(container.querySelectorAll('input[type="text"]')) as HTMLInputElement[];
    await act(async () => {
      setInputValue(textInputs[0]!, '+91');
    });
    const numInputs = Array.from(container.querySelectorAll('input[type="number"]')) as HTMLInputElement[];
    await act(async () => {
      setInputValue(numInputs[0]!, '0.95');
    });

    await act(async () => {
      clickButton('Save Settings');
    });
    await waitForText('Application settings saved.');
  });

  it('verifies Templates UI: sync, filters, rejection reasons, edit restrictions, live preview, create validation, and delete', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    updateSettings(db, { selectedWabaId: 'waba_tpl' });
    saveEncryptedCredential(db, 'ycloud_api_key', 'ENC(yc_tpl_key)');

    const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
    const logger = createLogger('error');
    const fakeStore: CredentialStore = {
      encrypt: async (p) => `ENC(${p})`,
      decrypt: async (c) => c.slice(4, -1),
    };

    const ycloudClient = new YCloudClient(logger, {
      sleepFn: async () => {},
      fetchFn: async (input, init) => {
        const url = String(input);
        if (init?.method === 'GET' && url.includes('/whatsapp/templates')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  wabaId: 'waba_tpl',
                  name: 'approved_welcome',
                  language: 'en_US',
                  category: 'UTILITY',
                  status: 'APPROVED',
                  qualityRating: 'GREEN',
                  components: [{ type: 'BODY', text: 'Welcome {{1}}', example: { body_text: [['Asha']] } }],
                },
                {
                  wabaId: 'waba_tpl',
                  name: 'rejected_promo',
                  language: 'hi',
                  category: 'MARKETING',
                  status: 'REJECTED',
                  reason: 'Missing opt-out footer',
                  components: [{ type: 'BODY', text: 'ऑफर देखें' }],
                },
                {
                  wabaId: 'waba_tpl',
                  name: 'archived_old',
                  language: 'en',
                  category: 'UTILITY',
                  status: 'ARCHIVED',
                  components: [{ type: 'BODY', text: 'Old notice' }],
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (init?.method === 'POST' && url.endsWith('/whatsapp/templates')) {
          return new Response(
            JSON.stringify({
              wabaId: 'waba_tpl',
              name: 'diwali_sale_2026',
              language: 'en_US',
              category: 'MARKETING',
              status: 'PENDING',
              components: [
                { type: 'BODY', text: 'Hi {{1}}', example: { body_text: [['Priya']] } },
              ],
            }),
            { status: 201 },
          );
        }
        if (init?.method === 'DELETE') {
          return new Response(null, { status: 204 });
        }
        return new Response('', { status: 404 });
      },
    });

    const tplApp = createApp({ db, env, logger, credentialStore: fakeStore, ycloudClient });
    const tplBaseUrl = await new Promise<string>((resolve) => {
      const s = tplApp.listen(0, '127.0.0.1', () => {
        const addr = s.address() as AddressInfo;
        const prevClose = closeServer;
        closeServer = async () => {
          await new Promise<void>((r) => s.close(() => r()));
          db.close();
          if (prevClose) await prevClose();
        };
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });

    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `${tplBaseUrl}${input}` : input;
      const { signal: _sig, ...rest } = init ?? {};
      return originalFetch(url, rest);
    }) as typeof fetch;

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      clickButton('Templates');
    });

    await waitForText('WABA: waba_tpl');
    await waitForText('No templates found.');
    await act(async () => {
      clickButton('Sync Templates');
    });

    await waitForText('approved_welcome');
    await waitForText('Campaign Eligible');
    await waitForText('Reason: Missing opt-out footer');
    await waitForText('ARCHIVED');

    // ARCHIVED row must have Edit button disabled
    const archivedRow = Array.from(container.querySelectorAll('tbody tr')).find((tr) =>
      tr.textContent?.includes('archived_old'),
    )!;
    const archivedEditBtn = archivedRow.querySelector('button') as HTMLButtonElement;
    expect(archivedEditBtn.disabled).toBe(true);

    // Filter by status APPROVED
    const statusSelect = container.querySelector('select[aria-label="Filter by status"]') as HTMLSelectElement;
    await act(async () => {
      setInputValue(statusSelect, 'APPROVED');
    });
    await waitForText('Message Templates (1)');
    await act(async () => {
      setInputValue(statusSelect, '');
    });
    await waitForText('Message Templates (3)');

    // Create template flow with live validation & live WhatsApp preview
    await act(async () => {
      clickButton('+ Create Template');
    });

    const nameInput = container.querySelector('input[placeholder="diwali_offer_2026"]') as HTMLInputElement;
    const bodyArea = container.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(nameInput, 'diwali_sale_2026');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(bodyArea, 'Hi {{1}}');
      bodyArea.dispatchEvent(new Event('input', { bubbles: true }));
      bodyArea.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitForText('All body variable sample values must be non-empty');

    const sampleInput = container.querySelector('input[placeholder="Sample 1"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(sampleInput, 'Priya');
    });
    // Live preview updates with substituted sample value
    await waitForText('Hi Priya');

    await act(async () => {
      clickButton('Submit Template');
    });
    await waitForText('submitted to YCloud (status: PENDING until Meta review)');
    await waitForText('diwali_sale_2026');
    await waitForText('Message Templates (4)');
    await waitForText('PENDING');

    // Delete with confirmation
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => {
      const delBtns = Array.from(container.querySelectorAll('button')).filter(
        (b) => b.textContent?.trim() === 'Delete',
      );
      delBtns[0]!.click();
    });
    await waitForText('Deleted template');
  });

  it('verifies Campaigns UI: 4-step wizard, approved template filter, audience, variable mapping, preview, cost, scheduling, details, and delete', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    updateSettings(db, {
      selectedWabaId: 'waba_camp',
      selectedPhoneNumber: '+919800000000',
      costTable: { marketing: 0.88, utility: 0.125, authentication: 0.125, currency: 'INR' },
    });

    createContact(db, { name: 'राजेश पाटील', phone: '+919876543210', tags: ['vip'] });
    createContact(db, { name: 'Suppressed User', phone: '+919876543211', tags: ['vip'], optedOut: true });

    upsertTemplate(db, {
      wabaId: 'waba_camp',
      name: 'diwali_camp',
      language: 'hi',
      category: 'MARKETING',
      status: 'APPROVED',
      components: [
        {
          type: 'BODY',
          text: 'नमस्ते {{1}}, आपका ऑफर तैयार है।',
          example: { body_text: [['राजेश']] },
        },
      ],
    });
    upsertTemplate(db, {
      wabaId: 'waba_camp',
      name: 'pending_camp',
      language: 'en',
      category: 'UTILITY',
      status: 'PENDING',
      components: [{ type: 'BODY', text: 'Pending' }],
    });

    const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'error' });
    const campApp = createApp({ db, env, logger: createLogger('error') });
    const campBaseUrl = await new Promise<string>((resolve) => {
      const s = campApp.listen(0, '127.0.0.1', () => {
        const addr = s.address() as AddressInfo;
        const prevClose = closeServer;
        closeServer = async () => {
          await new Promise<void>((r) => s.close(() => r()));
          db.close();
          if (prevClose) await prevClose();
        };
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });

    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' && input.startsWith('/') ? `${campBaseUrl}${input}` : input;
      const { signal: _sig, ...rest } = init ?? {};
      return originalFetch(url, rest);
    }) as typeof fetch;

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      clickButton('Campaigns');
    });
    await waitForText('Campaigns (0)');

    await act(async () => {
      clickButton('+ Create Campaign');
    });
    await waitForText('diwali_camp');
    // PENDING template must not be selectable
    expect(container.textContent).not.toContain('pending_camp (en)');

    const campNameInput = container.querySelector('input[placeholder*="Diwali"]') as HTMLInputElement;
    const radio = container.querySelector('input[name="campaignTemplate"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(campNameInput, 'Diwali VIP Broadcast');
      radio.click();
    });
    await act(async () => {
      clickButton('Next: Audience');
    });

    await act(async () => {
      clickButton('By Tags');
    });
    await waitForText('vip');
    const tagCheckbox = container.querySelector('.tag-list input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      tagCheckbox.click();
    });
    await act(async () => {
      clickButton('Next: Variables');
    });

    await waitForText('BODY {{1}}');
    await act(async () => {
      clickButton('Next: Review');
    });

    await waitForText('Milestone 5A Preparation:');
    await waitForText('नमस्ते राजेश पाटील, आपका ऑफर तैयार है।');
    await waitForText('0.88 INR');

    // Save as Draft
    const draftRadio = Array.from(container.querySelectorAll('input[name="prepMode"]'))[0] as HTMLInputElement;
    await act(async () => {
      draftRadio.click();
    });
    await waitForText('Save Draft');
    await act(async () => {
      clickButton('Save Draft');
    });

    await waitForText('prepared (DRAFT) with 1 frozen recipient(s)');
    await waitForText('Campaigns (1)');

    // View Details
    await act(async () => {
      clickButton('Details');
    });
    await waitForText('Diwali VIP Broadcast — Frozen Recipients (1)');
    await waitForText('+919876543210');

    // Delete campaign
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => {
      clickButton('Delete');
    });
    await waitForText('Deleted campaign "Diwali VIP Broadcast".');
    await waitForText('Campaigns (0)');
  });
});
