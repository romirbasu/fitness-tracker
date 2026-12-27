import { isSync } from '../lib/auth.js';
import { save } from '../lib/store.js';

export async function POST(request) {
  if (!isSync(request)) return Response.json({ error: 'Not allowed' }, { status: 401 });
  const snapshot = await request.json();
  if (!snapshot.days || !snapshot.workouts) return Response.json({ error: 'Not a snapshot' }, { status: 400 });
  await save('fitness.json', snapshot);
  return Response.json({ ok: true });
}
