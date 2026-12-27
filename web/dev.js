// Runs the app on this PC only. `npm run local` skips sign-in.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { sessionCookie } from './lib/auth.js';

const LOCAL = process.argv.includes('--local');
const PORT = process.env.PORT ?? 4173;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const ROUTES = ['/api/login', '/api/data', '/api/ingest', '/api/entries'];

if (LOCAL) {
  process.env.APP_PASSWORD = crypto.randomUUID();
  process.env.SYNC_TOKEN = crypto.randomUUID();
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (ROUTES.includes(url.pathname)) {
    const handler = (await import(`.${url.pathname}.js`))[req.method];
    if (!handler) return res.writeHead(405).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers(req.headers);
    if (LOCAL) headers.set('cookie', sessionCookie(new Request(url)));
    const reply = await handler(new Request(url, { method: req.method, headers, body }));
    return res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
  }
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const file = await readFile(new URL(`./public${path}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(file);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
