import { parsePhoneNumberFromString } from 'libphonenumber-js';

export type PhoneNormalizationResult =
  | { ok: true; e164: string }
  | { ok: false; reason: string };

/**
 * Converts Excel/CSV cell values to a clean string without scientific notation or ".0" suffixes.
 */
export function cellValueToPhoneString(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '';
    }
    return Math.trunc(value).toString();
  }
  const str = String(value).trim();
  // Handle stringified scientific notation or trailing .0 from spreadsheets
  if (/^\d+\.0+$/.test(str)) {
    return str.replace(/\.0+$/, '');
  }
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) {
      return Math.trunc(num).toString();
    }
  }
  return str;
}

/**
 * Normalizes a phone number to strict E.164 format.
 * - Explicit `+` numbers are parsed as international.
 * - `00` prefixed numbers are converted to `+` international dialing format.
 * - 10-digit Indian numbers (or 11-digit `0` + 10-digit) use default country `IN` (+91).
 * - Other numbers without `+` or `00` are rejected as ambiguous rather than assumed Indian.
 */
export function normalizePhoneNumber(raw: unknown): PhoneNormalizationResult {
  const rawStr = cellValueToPhoneString(raw);
  if (!rawStr) {
    return { ok: false, reason: 'Phone number is empty' };
  }

  // Strip spaces, dashes, parentheses, dots, and non-breaking spaces
  const compact = rawStr.replace(/[\s\-().\u00A0]/g, '');

  let candidate: string;
  if (compact.startsWith('+')) {
    candidate = compact;
  } else if (compact.startsWith('00')) {
    candidate = `+${compact.slice(2)}`;
  } else {
    const digitsOnly = compact.replace(/\D/g, '');
    if (digitsOnly !== compact) {
      return { ok: false, reason: 'Phone number contains invalid characters' };
    }
    if (digitsOnly.length === 10 || (digitsOnly.length === 11 && digitsOnly.startsWith('0'))) {
      const parsedIndian = parsePhoneNumberFromString(digitsOnly, 'IN');
      if (parsedIndian && parsedIndian.isValid() && parsedIndian.country === 'IN') {
        return { ok: true, e164: parsedIndian.number };
      }
      return { ok: false, reason: 'Invalid 10-digit Indian phone number' };
    }
    return {
      ok: false,
      reason: 'Ambiguous number: include country code (e.g. +91 or +1) for non-10-digit numbers',
    };
  }

  if (!/^\+\d{7,15}$/.test(candidate)) {
    return { ok: false, reason: 'Invalid international phone format' };
  }

  const parsed = parsePhoneNumberFromString(candidate);
  if (!parsed || !parsed.isValid()) {
    return { ok: false, reason: 'Invalid phone number' };
  }

  return { ok: true, e164: parsed.number };
}
