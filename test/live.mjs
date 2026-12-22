// Короткая проверка на настоящем сервере. Создаёт двух пробных людей и удаляет их за собой.
import assert from 'node:assert/strict'; import { URL_, KEY } from '../web/config.js';
const req = async (p, b, t, method = 'POST') => { const r = await fetch(URL_ + p, { method, headers: { apikey: KEY, 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b && JSON.stringify(b) }); const x = await r.text(); return { s: r.status, j: x ? JSON.parse(x) : null }; };
const rpc = async (t, f, a = {}) => { const r = await req('/rest/v1/rpc/' + f, a, t); if (r.s >= 300) throw new Error(f + ' ' + r.s + ' ' + JSON.stringify(r.j)); return r.j; };
const set = (await req('/auth/v1/settings', null, null, 'GET')).j; console.log('вход по имени:', set.external?.anonymous_users, '| почта без подтверждения:', set.mailer_autoconfirm);
const direct = await req('/rest/v1/answers?select=*', null, null, 'GET'); console.log('таблица напрямую:', direct.s, direct.j?.code || direct.j); assert(direct.s >= 400);
assert.equal(await rpc(null, 'chair_letter', { k: crypto.randomUUID() }), null); console.log('функции базы на месте');
if (!set.external?.anonymous_users) { console.log('СТОП: включи Allow anonymous sign-ins'); process.exit(2); }
const people = []; try {
  for (const n of ['Проба1', 'Проба2']) { const r = await req('/auth/v1/signup', { data: {} }); assert.equal(r.s, 200, JSON.stringify(r.j)); people.push(r.j); await rpc(r.j.access_token, 'set_name', { n }); }
  const [a, b] = people.map((p) => p.access_token);
  assert((await req('/rest/v1/answers?select=*', null, a, 'GET')).s >= 400);
  const t = await rpc(a, 'create_team', { far: true }), code = (await rpc(a, 'team_state', { t })).team.code; await rpc(b, 'join_team', { c: code });
  const e = await rpc(a, 'start_evening', { t, d: 'd', cs: ['d1'], prev: null }); await rpc(a, 'answer', { e, c: 'd1', txt: 'секрет', q: false }); assert(!JSON.stringify(await rpc(b, 'team_state', { t })).includes('секрет'));
  await rpc(b, 'answer', { e, c: 'd1', txt: 'ответ', q: false }); const c = (await rpc(b, 'team_state', { t })).evening.cards[0]; assert.equal(c.answers.length, 2); await rpc(b, 'heart', { a: c.answers[0].id, yes: true }); await rpc(b, 'comment', { a: c.answers[0].id, txt: 'Тепло' });
  await rpc(a, 'chair_note', { e, who: 'Сауле', txt: 'Ждём' }); const k = (await rpc(a, 'team_state', { t })).evening.chair.token; assert.equal((await rpc(null, 'chair_letter', { k })).name, 'Сауле');
  await rpc(a, 'send_letter', { e, whom: people[1].user.id, txt: 'письмо' }); assert.equal((await rpc(b, 'home')).letters.length, 1); assert((await rpc(a, 'open_dua', { e })).player === people[1].user.id); await rpc(a, 'mark_dua', { e, d: 1, yes: true });
  const f = await req('/auth/v1/token?grant_type=refresh_token', { refresh_token: people[0].refresh_token }); assert.equal(f.s, 200); console.log('ВСЁ РАБОТАЕТ');
} finally { for (const p of people) await rpc(p.access_token, 'delete_me').then(() => console.log('пробный удалён'), (x) => console.log('НЕ УДАЛЁН', p.user.id, x.message)); }
