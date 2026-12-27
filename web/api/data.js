import { isSignedIn } from '../lib/auth.js';
import { load } from '../lib/store.js';

export async function GET(request) {
  if (!isSignedIn(request)) return Response.json({ error: 'Sign in' }, { status: 401 });
  const [snapshot, entries] = await Promise.all([load('fitness.json'), load('entries.json')]);
  return Response.json({ snapshot, entries }, { headers: { 'Cache-Control': 'private, no-store' } });
}
