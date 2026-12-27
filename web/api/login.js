import { passwordMatches, sessionCookie } from '../lib/auth.js';

export async function POST(request) {
  const { password } = await request.json();
  if (!passwordMatches(password)) {
    await new Promise((done) => setTimeout(done, 1500)); // slows down guessing
    return Response.json({ error: 'Wrong password' }, { status: 401 });
  }
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': sessionCookie(request) } });
}
