import { readFile, writeFile } from 'node:fs/promises';
import { get, put } from '@vercel/blob';

// fitness.json comes from the PC's sync; entries.json holds what was typed into the app.
const local = (name) => new URL(`../../data/${name}`, import.meta.url);

export async function load(name) {
  if (!process.env.VERCEL) return JSON.parse(await readFile(local(name), 'utf8').catch(() => 'null'));
  const result = await get(name, { access: 'private', useCache: false });
  return result ? new Response(result.stream).json() : null;
}

export async function save(name, value) {
  const text = JSON.stringify(value);
  if (!process.env.VERCEL) return writeFile(local(name), text);
  await put(name, text, { access: 'private', allowOverwrite: true, contentType: 'application/json' });
}
