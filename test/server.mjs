// Стенд для проверки: настоящий Postgres + крошечная замена Supabase Auth и REST. Только для тестов.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import pg from 'pg';
const root = path.resolve(import.meta.dirname, '..');
const pool = new pg.Pool({ connectionString: process.env.DB });
export const sql = (q, p) => pool.query(q, p);
const mime = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
export async function setup() {
  await sql(`drop schema if exists public cascade; drop schema if exists priv cascade; drop schema if exists auth cascade; create schema public; create schema auth;
    do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
    grant usage on schema public, auth to anon, authenticated; alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, password text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.sub', true), '')::uuid $$;`);
  await sql(fs.readFileSync(root + '/db/schema.sql', 'utf8'));
}
export async function rpc(sub, name, args = {}) {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query(`select set_config('request.sub', $1, true)`, [sub || '']); await c.query('set local role ' + (sub ? 'authenticated' : 'anon'));
    const k = Object.keys(args); const r = await c.query(`select public."${name}"(${k.map((x, i) => `"${x}" => $${i + 1}`)}) v`, Object.values(args));
    await c.query('commit'); return r.rows[0]?.v === '' ? null : r.rows[0]?.v;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const sess = (u) => ({ access_token: u.id, refresh_token: u.id, expires_in: 3600, user: { id: u.id, email: u.email || '', is_anonymous: !u.email } });
export const serve = (port) => http.createServer(async (q, s) => {
  const url = new URL(q.url, 'http://x'); let b = ''; for await (const x of q) b += x; b = b && JSON.parse(b);
  const out = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o ?? null)); };
  const sub = (q.headers.authorization || '').replace('Bearer ', ''); const me = /^[0-9a-f-]{36}$/.test(sub) ? sub : '';
  try {
    if (url.pathname === '/auth/v1/signup') return out(200, sess((await sql('insert into auth.users default values returning *')).rows[0]));
    if (url.pathname === '/auth/v1/user') { await sql('update auth.users set email=$1,password=$2 where id=$3', [b.email, b.password, me]); return out(200, { id: me, email: b.email }); }
    if (url.pathname === '/auth/v1/token') { const r = url.searchParams.get('grant_type') === 'password' ? await sql('select * from auth.users where email=$1 and password=$2', [b.email, b.password]) : await sql('select * from auth.users where id::text=$1', [b.refresh_token]); return r.rows[0] ? out(200, sess(r.rows[0])) : out(400, { error_code: 'invalid_credentials' }); }
    if (url.pathname.startsWith('/rest/v1/rpc/')) { try { return out(200, await rpc(me, url.pathname.slice(13), b || {})); } catch (e) { return out(400, { message: e.message }); } }
    if (url.pathname === '/config.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(`export const URL_=location.origin, KEY='test';`); }
    const f = path.join(root, 'web', url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    s.writeHead(200, { 'content-type': mime[f.split('.').pop()] || 'text/plain' }); s.end(fs.readFileSync(f));
  } catch (e) { s.writeHead(404); s.end(String(e.message)); }
}).listen(port);
if (process.argv[1] === import.meta.filename) { await setup(); serve(4173); console.log('http://localhost:4173'); }
