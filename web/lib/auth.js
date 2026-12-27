import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const DAYS = 60;
const hash = (text) => createHash('sha256').update(text).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));

function secret(name, minLength) {
  const value = process.env[name] ?? '';
  if (value.length < minLength) throw new Error(`${name} must be at least ${minLength} characters`);
  return value;
}

const password = () => secret('APP_PASSWORD', 12);
const syncToken = () => secret('SYNC_TOKEN', 32);

// Changing the password or the sync token signs every device out.
const sign = (expires) =>
  createHmac('sha256', syncToken()).update(`${expires}.${password()}`).digest('hex');

export const passwordMatches = (given) => same(String(given), password());

export const isSync = (request) =>
  same(request.headers.get('authorization') ?? '', `Bearer ${syncToken()}`);

export function isSignedIn(request) {
  const [, expires, signature] =
    /(?:^|;\s*)session=(\d+)\.([0-9a-f]+)/.exec(request.headers.get('cookie') ?? '') ?? [];
  return Boolean(signature) && Number(expires) > Date.now() && same(signature, sign(expires));
}

export function sessionCookie(request) {
  const expires = Date.now() + DAYS * 86400000;
  const secure = new URL(request.url).protocol === 'https:' ? ' Secure;' : '';
  return `session=${expires}.${sign(expires)}; Path=/; HttpOnly;${secure} SameSite=Strict; Max-Age=${DAYS * 86400}`;
}
