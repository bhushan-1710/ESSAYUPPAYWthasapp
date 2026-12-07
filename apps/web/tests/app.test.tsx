// @vitest-environment jsdom
import type { AddressInfo } from 'node:net';
import { openDatabase, runMigrations } from '@eassyupaay/database';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnv } from '../../server/src/config/env.js';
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
});
