import { spawn } from 'node:child_process';
import { AppError } from '../middleware/errorHandler.js';

export interface CredentialStore {
  encrypt(plaintext: string): Promise<string>;
  decrypt(encryptedBase64: string): Promise<string>;
}

const DPAPI_TIMEOUT_MS = 5000;

// Fixed PowerShell scripts (no secret interpolation; data flows strictly via stdin/stdout)
const ENCRYPT_PS_SCRIPT = `
Add-Type -AssemblyName System.Security
$raw = [Console]::In.ReadToEnd()
$bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)
$protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Convert]::ToBase64String($protected))
`.trim();

const DECRYPT_PS_SCRIPT = `
Add-Type -AssemblyName System.Security
$b64 = [Console]::In.ReadToEnd().Trim()
$protected = [Convert]::FromBase64String($b64)
$bytes = [System.Security.Cryptography.ProtectedData]::Unprotect($protected, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($bytes))
`.trim();

function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

const ENCRYPT_ENCODED = encodePowerShellCommand(ENCRYPT_PS_SCRIPT);
const DECRYPT_ENCODED = encodePowerShellCommand(DECRYPT_PS_SCRIPT);

function runDpapiPowerShell(encodedCommand: string, stdinData: string): Promise<string> {
  if (process.platform !== 'win32') {
    throw new AppError(
      500,
      'DPAPI_UNSUPPORTED',
      'Windows DPAPI credential storage requires a Windows environment',
    );
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand],
      {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new AppError(500, 'DPAPI_TIMEOUT', 'Windows DPAPI operation timed out'));
      }
    }, DPAPI_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new AppError(500, 'DPAPI_UNAVAILABLE', `DPAPI process failed: ${err.message}`));
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;

      const outBuf = Buffer.concat(stdoutChunks);
      const errBuf = Buffer.concat(stderrChunks);
      try {
        if (code !== 0) {
          reject(
            new AppError(
              500,
              'DPAPI_FAILED',
              'Failed to process credential with Windows DPAPI',
            ),
          );
          return;
        }
        resolve(outBuf.toString('utf8').trim());
      } finally {
        outBuf.fill(0);
        errBuf.fill(0);
      }
    });

    const inputBuf = Buffer.from(stdinData, 'utf8');
    child.stdin.end(inputBuf, () => {
      inputBuf.fill(0);
    });
  });
}

/**
 * Windows DPAPI credential store (DataProtectionScope.CurrentUser).
 * Note: CurrentUser scope binds decryption to the current Windows user profile.
 * Restoring a database backup on another Windows user or machine requires re-entering credentials.
 */
export class WindowsDpapiCredentialStore implements CredentialStore {
  async encrypt(plaintext: string): Promise<string> {
    if (!plaintext) {
      throw new AppError(400, 'INVALID_CREDENTIAL', 'Credential value cannot be empty');
    }
    return runDpapiPowerShell(ENCRYPT_ENCODED, plaintext);
  }

  async decrypt(encryptedBase64: string): Promise<string> {
    if (!encryptedBase64) {
      throw new AppError(500, 'INVALID_CREDENTIAL_BLOB', 'Encrypted credential blob is empty');
    }
    return runDpapiPowerShell(DECRYPT_ENCODED, encryptedBase64);
  }
}
