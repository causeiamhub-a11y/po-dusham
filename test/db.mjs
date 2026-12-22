import assert from 'node:assert/strict'; import { setup, sql, rpc } from './server.mjs';
await setup();
const mk = async (n) => { const id = (await sql('insert into auth.users default values returning id')).rows[0].id; await rpc(id, 'set_name', { n }); return id; };
const no = (p, m) => assert.rejects(p, (e) => { if (m) assert.match(e.message, m); return true; });
const [A, B, C, D, X] = await Promise.all(['Ты', 'Амина', 'Тимур', 'Дана', 'Чужой'].map(mk));
const T = await rpc(A, 'create_team', { far: true }); const st = (u, t = T) => rpc(u, 'team_state', { t });
const code = (await st(A)).team.code; assert.match(code, /^[A-Z2-9]{6}$/);
await no(rpc(A, 'start_evening', { t: T, d: 'd', cs: ['d1'], prev: null }), /alone/);
await rpc(B, 'join_team', { c: ' ' + code.toLowerCase().slice(0, 3) + '-' + code.slice(3) }); await rpc(C, 'join_team', { c: code }); await rpc(C, 'join_team', { c: code });
await no(rpc(X, 'join_team', { c: 'ZZZZZZ' }), /no_team/);
// Чужой и аноним не видят ничего
await no(st(X), /no_access/); await no(rpc('', 'home'), /permission/); await no(rpc(X, 'start_evening', { t: T, d: 'd', cs: ['d1'], prev: null }), /no_access/);
for (const r of ['anon', 'authenticated']) for (const t of ['answers', 'letters', 'duas', 'chairs', 'players']) { await sql('begin').catch(() => {}); await sql('rollback'); await no(sql(`do $$ begin set local role ${r}; perform * from public.${t}; end $$`), /permission/); }
// Два одновременных старта дают один вечер
const [e1, e2] = await Promise.all([A, B].map((u) => rpc(u, 'start_evening', { t: T, d: 'd', cs: ['d1', 'd2'], prev: null }))); assert.equal(e1, e2); const e = e1;
// Ответы запечатаны
await rpc(A, 'answer', { e, c: 'd1', txt: 'секрет А', q: false }); await rpc(B, 'answer', { e, c: 'd1', txt: 'секрет Б', q: true });
let s = await st(C); assert(!JSON.stringify(s).includes('секрет')); assert.equal(s.evening.cards[0].done.length, 2); assert.equal(s.evening.cards[0].open, false);
assert((await st(A)).evening.cards[0].mine.body === 'секрет А' && !JSON.stringify(await st(A)).includes('секрет Б'));
await no(rpc(X, 'answer', { e, c: 'd1', txt: 'x', q: false }), /no_access/); await no(rpc(C, 'answer', { e, c: 'zz', txt: 'x', q: false }), /no_access/);
await rpc(C, 'answer', { e, c: 'd1', txt: '  ', q: false }); // пропуск никого не держит
s = await st(C); const an = s.evening.cards[0].answers; assert.equal(an.length, 2); const a = an.find((x) => x.player === A), b = an.find((x) => x.player === B);
// Сердце, комментарий, тихий ответ
await rpc(C, 'heart', { a: a.id, yes: true }); await rpc(C, 'heart', { a: a.id, yes: true }); await rpc(C, 'comment', { a: a.id, txt: 'Обнимаю' }); await no(rpc(C, 'comment', { a: b.id, txt: 'x' }), /quiet/); await no(rpc(X, 'heart', { a: a.id, yes: true }), /no_access/); await no(rpc(X, 'comment', { a: a.id, txt: 'x' }), /no_access/);
s = await st(A); const a2 = s.evening.cards[0].answers.find((x) => x.player === A); assert.equal(a2.hearts.length, 1); assert.equal(a2.comments[0].body, 'Обнимаю');
await rpc(A, 'uncomment', { m: a2.comments[0].id }); assert.equal((await st(A)).evening.cards[0].answers.find((x) => x.player === A).comments.length, 1);
await rpc(C, 'unanswer', { a: a.id }); assert.equal((await st(A)).evening.cards[0].answers.length, 2);
// Опоздавший не читает открытое до него
await rpc(D, 'join_team', { c: code }); s = await st(D); assert(!JSON.stringify(s).includes('секрет')); assert.equal(s.evening.cards[0].readable, false); await no(rpc(D, 'heart', { a: a.id, yes: true }), /no_access/);
// Через сутки карточка открывается сама
await rpc(A, 'answer', { e, c: 'd2', txt: 'второй', q: false }); assert.equal((await st(B)).evening.cards[1].open, false);
await sql(`update answers set created_at = now() - interval '25 hours' where card='d2'`); assert.equal((await st(B)).evening.cards[1].answers[0].body, 'второй');
// Стул и письма
await rpc(A, 'chair_note', { e, who: 'Сауле', txt: 'Скучаю' }); await rpc(B, 'chair_note', { e, who: 'Другое', txt: 'И я' }); s = await st(C); assert.equal(s.evening.chair.name, 'Сауле'); assert.equal(s.evening.chair.count, 2); assert(!JSON.stringify(s).includes('Скучаю'));
assert.equal((await rpc('', 'chair_letter', { k: s.evening.chair.token })).notes.length, 2); assert.equal(await rpc('', 'chair_letter', { k: e }), null);
await rpc(A, 'send_letter', { e, whom: B, txt: 'только тебе' }); await no(rpc(A, 'send_letter', { e, whom: X, txt: 'x' }), /no_access/);
assert.equal((await rpc(B, 'home')).letters[0].body, 'только тебе'); for (const u of [A, C, D]) assert(!JSON.stringify([await rpc(u, 'home'), await st(u)]).includes('только тебе'));
// Дуа: одновременное открытие, круг без повторов, дарителя не видно
const got = await Promise.all([A, B, C, D].map((u) => rpc(u, 'open_dua', { e }))); assert.equal(new Set(got.map((g) => g.player)).size, 4); [A, B, C, D].forEach((u, i) => assert.notEqual(got[i].player, u));
await rpc(A, 'mark_dua', { e, d: 1, yes: true }); await rpc(A, 'mark_dua', { e, d: 2, yes: true }); assert.deepEqual((await rpc(A, 'home')).giving[0].days, [1]);
const R = got[0].player; assert.equal((await rpc(R, 'home')).received.length, 0); await sql(`update duas set created_at = now() - interval '7 days'`);
assert.deepEqual((await rpc(R, 'home')).received, [{ evening: e, days: 1 }]); for (const u of [A, B, C, D].filter((u) => u !== R)) assert.equal((await rpc(u, 'home')).received.length, 0);
await rpc(R, 'read_dua', { e }); assert.equal((await rpc(R, 'home')).received.length, 0);
// Рядом: общий шаг, двойное нажатие не перескакивает
const N = await rpc(A, 'create_team', { far: false }); await rpc(B, 'join_team', { c: (await st(A, N)).team.code }); const n = await rpc(A, 'start_evening', { t: N, d: 'a', cs: ['a1', 'a2'], prev: null });
const go = async (act) => { const r = (await st(A, N)).evening.rev; await Promise.all([A, B].map((u) => rpc(u, 'step', { e: n, r, act }))); return (await st(B, N)).evening; };
let v = await go('beat'); assert.equal(v.phase, 'cards'); v = await go('open'); assert(v.opened); v = await go('talk'); v = await go('pass'); assert.equal(v.speaker, 1); v = await go('pass'); v = await go('pass'); assert.equal(v.speaker, 2);
v = await go('next'); assert.equal(v.pos, 1); assert.equal(v.mode, 'card'); await no(rpc(X, 'step', { e: n, r: v.rev, act: 'next' }), /no_access/); v = await go('next'); assert.equal(v.phase, 'after');
// Уход и удаление
await rpc(C, 'leave_team', { t: T }); await no(st(C), /no_access/); await rpc(B, 'delete_me'); assert.equal((await sql('select 1 from auth.users where id=$1', [B])).rowCount, 0); assert.equal((await st(A)).members.length, 2);
await rpc(A, 'delete_me'); await rpc(D, 'delete_me'); for (const t of ['teams', 'answers', 'letters', 'duas', 'chair_notes']) assert.equal((await sql('select 1 from ' + t)).rowCount, 0, t);
console.log('DB OK'); process.exit(0);
