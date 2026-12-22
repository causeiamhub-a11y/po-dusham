import { URL_, KEY } from './config.js';
export const ready = !!(URL_ && KEY);
const S = 'pd-session';
export const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } };
let session = load(S, null), renewing = null;
export const signedIn = () => !!session;
export const email = () => session?.user?.email || '';
const TEXT = { no_team: 'Такой компании нет. Проверь код.', team_full: 'В компании уже 10 человек.', alone: 'Нужен хотя бы один друг.', quiet: 'Здесь просили просто выслушать.', no_access: 'Сюда нет доступа.',
  invalid_credentials: 'Почта или пароль не подходят.', email_exists: 'Эта почта уже занята.', user_already_exists: 'Эта почта уже занята.', weak_password: 'Пароль слишком простой.', email_address_invalid: 'Проверь почту.', validation_failed: 'Проверь почту и пароль.', anonymous_provider_disabled: 'Вход по имени пока выключен в настройках сервера.' };
async function call(path, body, { token, method = 'POST' } = {}) {
  let r;
  try { r = await fetch(URL_ + path, { method, headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); }
  catch { throw Object.assign(new Error('Нет связи. Попробуем ещё раз.'), { offline: true }); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const code = j?.error_code || j?.code || ''; throw Object.assign(new Error(TEXT[code] || TEXT[j?.message] || 'Не получилось. Попробуй ещё раз.'), { code: TEXT[j?.message] ? j.message : code, status: r.status }); }
  return j;
}
const keep = (s) => { session = { ...s, until: Date.now() + (s.expires_in - 60) * 1000 }; save(S, session); };
export const enter = async () => keep(await call('/auth/v1/signup', { data: {} }));
export const login = async (email, password) => keep(await call('/auth/v1/token?grant_type=password', { email, password }));
export const forget = () => { session = null; localStorage.clear(); };
async function token() {
  if (Date.now() < session.until) return session.access_token;
  renewing ??= call('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token }).then(keep).finally(() => { renewing = null; });
  try { await renewing; } catch (e) { if (e.status === 400 || e.status === 401) { session = null; localStorage.removeItem(S); e.gone = true; } throw e; }
  return session.access_token;
}
export const protect = async (email, password) => { const u = await call('/auth/v1/user', { email, password }, { token: await token(), method: 'PUT' }); session.user = { ...session.user, ...u }; save(S, session); return u; };
export const rpc = async (fn, args = {}) => call('/rest/v1/rpc/' + fn, args, { token: session ? await token() : null });
