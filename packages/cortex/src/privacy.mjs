/**
 * Selected patterns ported from GoonersBot src/utils/secrets.ts.
 * Copyright (c) 2026 0xfunboy. See ../GOONERSBOT_LICENSE.md.
 * Changes: pure ESM, sensitive-turn omission, email redaction, bounded text.
 */
const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /\b(?:authorization|bearer)\b\s*[:=]?\s*[A-Za-z0-9._-]{16,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s:@/]+@/i,
  /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASS(?:WORD)?|PWD|CREDENTIAL|PRIVATE)[A-Z0-9_]*\s*[:=]\s*\S{6,}/i,
  /\b(?:password|credit card|social security|ssn|iban|home address|codice fiscale)\b/i,
  /\b\+?\d[\d\s().-]{7,}\d\b/,
];
export function containsSensitive(text) { return SECRET_PATTERNS.some(pattern => pattern.test(text)); }
export function redactSecrets(value) {
  let s = String(value ?? '');
  if (containsSensitive(s)) return '[Sensitive content omitted]';
  s = s.replace(/(https?:\/\/[^\s?#]+)\?[^\s]*/gi, '$1?[redacted]');
  s = s.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email omitted]');
  return s;
}
export function boundedText(value, max = 4_000) {
  if (typeof value !== 'string') throw new TypeError('Text must be a string');
  if (value.length > max) throw new RangeError(`Text exceeds ${max} characters`);
  return redactSecrets(value.trim());
}
