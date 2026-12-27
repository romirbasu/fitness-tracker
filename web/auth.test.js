import test from 'node:test';
import assert from 'node:assert/strict';
import { isSignedIn, sessionCookie, passwordMatches } from './lib/auth.js';
import { GET } from './api/data.js';
import { POST } from './api/ingest.js';

process.env.APP_PASSWORD = 'a-long-test-password';
process.env.SYNC_TOKEN = 'x'.repeat(40);
const url = 'https://example.test/api/data';
const withCookie = (cookie) => new Request(url, { headers: { cookie } });

test('a real session is accepted; forged, expired and missing ones are not', () => {
  const cookie = sessionCookie(new Request(url)).split(';')[0];
  assert.equal(isSignedIn(withCookie(cookie)), true);
  assert.equal(isSignedIn(withCookie(cookie.replace(/=\d/, '=9'))), false);
  assert.equal(isSignedIn(withCookie('session=1.abc')), false);
  assert.equal(isSignedIn(new Request(url)), false);
});

test('changing the password signs devices out', () => {
  const cookie = sessionCookie(new Request(url)).split(';')[0];
  process.env.APP_PASSWORD = 'another-long-password';
  assert.equal(isSignedIn(withCookie(cookie)), false);
  assert.equal(passwordMatches('another-long-password'), true);
  assert.equal(passwordMatches('a-long-test-password'), false);
});

test('data and ingest refuse strangers', async () => {
  assert.equal((await GET(new Request(url))).status, 401);
  assert.equal((await POST(new Request(url, { method: 'POST', body: '{}' }))).status, 401);
});

test('a missing password locks the app instead of opening it', () => {
  process.env.APP_PASSWORD = '';
  assert.throws(() => passwordMatches(''));
});
