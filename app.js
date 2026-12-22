import { html, render, useState, useEffect, useRef, useMemo } from './preact.js';
import * as api from './api.js';
import { COLORS, DECKS, LENGTHS, QUICK, total, route, deckOf, cardOf } from './data.js';
import { Symbols, HomeArt, Logo, Cover, ChairArt, EndArt, GotArt, Envelope, DeckArt, Treats, Tulip, HEART, Cup, Sip, icon } from './art.js';

const { rpc, load, save } = api;
const hash = () => new URLSearchParams(location.hash.slice(1));
const clearHash = () => history.replaceState(null, '', location.pathname);
const here = () => location.origin + location.pathname;
async function share(text, url, say) {
  try { if (navigator.share) return await navigator.share({ text, url }); await navigator.clipboard.writeText(text + ' ' + url); say('Ссылка скопирована'); }
  catch (e) { if (e.name !== 'AbortError') prompt('Скопируй ссылку', url); }
}
const useStored = (k, d) => { const [v, set] = useState(() => load(k, d)); return [v, (x) => { save(k, x); set(x); }]; };
/* Кнопка сама не даёт нажать себя дважды, пока ждёт сервер */
function Btn({ on, kind = 'red', children, disabled, ...p }) {
  const [busy, setBusy] = useState(false), live = useRef(true); useEffect(() => () => { live.current = false; }, []);
  const go = async () => { if (busy) return; setBusy(true); try { await on(); } finally { if (live.current) setBusy(false); } };
  return html`<button type="button" class=${'btn ' + kind} disabled=${disabled} aria-busy=${busy} onClick=${go} ...${p}>${children}</button>`;
}
const Link = (p) => html`<${Btn} kind="link" ...${p}/>`;
const Icon = ({ name, label, on }) => html`<button type="button" class="ico" aria-label=${label} onClick=${on}>${icon[name]}</button>`;

/* ───── вход ───── */
const Home = ({ go, data }) => html`<div class="screen home"><${HomeArt}/><div class="sheet">
  <h1 class="brand">По душам<${Logo}/></h1><p>Карточки для тех, кто рядом. И для тех, кто далеко.</p>
  ${data && html`<${Inbox} data=${data} go=${go}/>`}
  <div class="foot"><${Btn} on=${() => go('mode')}>Собрать компанию<//><${Link} on=${() => go('code')}>Меня пригласили<//>
  ${api.signedIn() ? html`<${Link} on=${() => go('account')}>Мой аккаунт<//>` : html`<${Link} on=${() => go('login')}>У меня есть аккаунт<//>`}</div></div></div>`;

const Inbox = ({ data, go }) => html`<div class="list">
  ${data.received.map((d) => html`<button class="row night" key=${'r' + d.evening} onClick=${() => go('got', d)}><b>Тебе весть</b><span>Открой, когда будет тихо</span></button>`)}
  ${data.giving.map((d) => html`<button class="row night" key=${'g' + d.evening} onClick=${() => go('days', d.evening)}><b>Тайное дуа</b><span>${d.days.includes(d.today) ? 'Сегодня отмечено' : 'Сегодня ещё не отмечено'}</span></button>`)}
  ${data.letters.some((l) => !l.read) && html`<button class="row warm" onClick=${() => go('letters')}><b>Тебе письмо</b><span>Прочитает только один человек: ты</span></button>`}
  ${data.teams.map((t) => html`<button class="row" key=${t.id} onClick=${() => go('team', t.id)}><b>${t.names ? t.names.join(', ') : 'Пока только ты'}</b><span>${t.far ? 'Мы далеко' : 'Мы рядом'}</span></button>`)}
  ${data.letters.length > 0 && !data.letters.some((l) => !l.read) && html`<button class="row" onClick=${() => go('letters')}><b>Мои письма</b><span>Можно перечитать</span></button>`}</div>`;

const Page = ({ title, back, children, tone = '' }) => html`<div class=${'screen pad ' + tone}><div class="bar"><${Icon} name="back" label="Назад" on=${back}/></div><h1>${title}</h1>${children}</div>`;

function Form({ title, note, fields, cta, submit, back, extra }) {
  const [v, set] = useState(() => Object.fromEntries(fields.map((f) => [f.k, f.v || '']))), form = useRef();
  const ok = fields.every((f) => v[f.k].trim().length >= (f.min || 1));
  return html`<${Page} title=${title} back=${back}><form ref=${form} class="col" onSubmit=${(e) => { e.preventDefault(); form.current.querySelector('.btn').click(); }}>
    ${note && html`<p>${note}</p>`}
    ${fields.map((f) => html`<label class="field" key=${f.k}>${f.label}<input type=${f.type || 'text'} value=${v[f.k]} maxlength=${f.max || 80} autocomplete=${f.auto || 'off'} autocapitalize=${f.caps || 'none'} placeholder=${f.ph || ''} onInput=${(e) => set({ ...v, [f.k]: e.target.value })}/></label>`)}
    <button type="submit" hidden></button><div class="foot"><${Btn} disabled=${!ok} on=${() => submit(v)}>${cta}<//>${extra}</div></form><//>`;
}

const Mode = ({ back, create }) => html`<${Page} title="Как вы сегодня?" back=${back}>
  <button class="mode near" onClick=${() => create(false)}><b>Мы рядом</b><span>Сидим вместе, пьём чай, говорим вслух. Карточки у всех листаются сразу.</span></button>
  <button class="mode far" onClick=${() => create(true)}><b>Мы далеко</b><span>Каждый пишет, когда удобно. Ответы откроются, когда напишут все.</span></button><//>`;

/* ───── компания ───── */
const cards = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? ' карточка' : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? ' карточки' : ' карточек');
function Lobby({ st, act, leave, back, enter, say }) {
  const { team, members, evening: ev } = st, [len, setLen] = useStored('pd-len', 2), [used, setUsed] = useStored('pd-used-' + team.id, []), active = ev && ev.phase !== 'after';
  const [fresh, setFresh] = useState(false), pick = !active || fresh;
  const link = here() + '#c=' + team.code;
  const status = (c) => c.open ? (c.mine || !c.readable ? 'Открыто' : 'Открыто, можно ответить') : c.mine ? `Ждём: ${ev.seats.length - c.done.length}` : 'Ждёт тебя';
  const list = ev && (team.far || ev.cards.some((c) => c.answers.length));
  return html`<div class="screen pad"><div class="bar"><${Icon} name="back" label="На главную" on=${back}/><span>Код: <b class="code">${team.code}</b></span></div>
    <h1>Кто с нами?</h1>
    <div class="garden"><svg viewBox="0 0 390 288" preserveAspectRatio="none" aria-hidden="true"><path d="M0 214C90 190 280 190 390 214V288H0Z" fill="#c9303a"/><path d="M0 238C100 218 290 218 390 238V288H0Z" fill="#a81f2d"/></svg>
    <div class="beds">${members.map((m, k) => html`<div key=${m.id} style=${{ width: `min(88px, ${100 / Math.min(members.length, 5)}%)` }}><svg viewBox="0 0 88 200" style=${{ color: COLORS[m.color], transform: `translateY(${[0, -20, 4, -12, -6][k % 5]}px)` }} aria-hidden="true"><path d="M44 190V96" stroke="#3f7a55" stroke-width="8"/><path d="M44 178C20 172 8 152 8 132C30 136 44 152 44 178Z" fill="#4d9166"/><path d="M44 186C66 180 80 164 82 144C58 146 44 162 44 186Z" fill="#3f7a55"/><use href="#t" x="0" y="8" width="88" height="96"/><use href=${'#f' + [0, 1, 3, 2][k % 4]} x="0" y="8" width="88" height="96"/></svg><span>${m.id === st.me ? 'Ты' : m.name}</span></div>`)}</div></div>
    ${members.length < 10 && html`<button class="dash" onClick=${() => share('Приходи поговорить по душам.', link, say)}>Позвать друга</button>`}
    ${list && !fresh && html`<h2>Карточки вечера</h2><div class="list">${ev.cards.map((c, i) => (team.far || c.answers.length > 0) && html`${(!i || ev.cards[i - 1].id[0] !== c.id[0]) && html`<h3><${Sip} c=${deckOf(c.id[0]).tea}/>${deckOf(c.id[0]).name}</h3>`}<button class="row" key=${c.id} onClick=${() => enter(i)}><b>${cardOf(c.id)[0]}</b><span>${status(c)}</span></button>`)}</div>`}
    ${pick && html`<h2>Один вечер, пять этапов</h2><ol class="path">${DECKS.map((x) => html`<li key=${x.k}><${Sip} c=${x.tea}/>${x.name}</li>`)}</ol>
      <div class="len" role="group" aria-label="Длина вечера">${LENGTHS.map((x) => html`<button key=${x.n} aria-pressed=${x.n === len} onClick=${() => setLen(x.n)}><b>${x.name}</b>${cards(total(x.n))}</button>`)}</div>`}
    <div class="foot">${pick ? html`<${Btn} disabled=${members.length < 2} on=${() => { const was = [...new Set([...used, ...(ev?.cards || []).map((c) => c.id)])], cs = route(len, was); return act('start_evening', { t: team.id, d: 'mix', cs, prev: ev?.id ?? null }).then((ok) => { if (ok) { const all = [...new Set([...was, ...cs])]; setUsed(DECKS.flatMap((d) => { const mine = all.filter((x) => x[0] === d.k); return mine.length >= d.cards.length ? cs.filter((x) => x[0] === d.k) : mine; })); setFresh(false); } }); }}>${members.length < 2 ? 'Ждём хотя бы одного друга' : 'Начать вечер'}<//>` : html`<${Btn} on=${() => enter(null)}>Продолжить вечер<//>`}
      ${active && html`<${Link} on=${() => setFresh(!fresh)}>${fresh ? 'Вернуться к этому вечеру' : 'Начать новый вечер'}<//>`}
      <${Link} on=${() => confirm('Выйти из компании? Твои ответы здесь удалятся.') && leave()}>Выйти из компании<//></div></div>`;
}

/* ───── сердце на всех телефонах ───── */
function Heart({ seat, n, offset, act }) {
  const [x, y, k, where] = n === 2 ? [[100, 0][seat], 82, 5, ['слева', 'справа'][seat]] : n === 3 ? [[150, 50, -50][seat], 82, 5, ['слева', 'посередине', 'справа'][seat]]
    : seat < 4 ? [seat % 2 ? 0 : 100, seat < 2 ? 100 : 0, 5, ['слева сверху', 'справа сверху', 'слева снизу', 'справа снизу'][seat]] : [50, 74, 2, ''];
  const delay = useMemo(() => `-${(Date.now() + offset) % 1400}ms`, []);
  return html`<div class=${'screen heart' + (y === 0 ? ' low' : '')}><svg style=${{ left: x + '%', top: y + '%' }} aria-hidden="true"><g transform=${`scale(${k})`}><path d=${HEART} fill="#d42f38"/><g class="beat" style=${{ animationDelay: delay }}><path d=${HEART} fill="#e0393e" transform="scale(.93)"/></g><path d="M-54 -16C-54 -34 -44 -43 -32 -44" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none" opacity=".6"/></g></svg>
    <div class="over"><h1>Положите телефоны рядом</h1><p>${where ? `У каждого своя часть сердца. Твой телефон ${where}.` : 'Четыре телефона собирают большое сердце. Твоё бьётся рядом.'}</p><${Btn} kind="dark" on=${() => act('beat')}>Сердце собралось<//></div></div>`;
}

/* ───── карточка ───── */
function Card({ id, i, n, stages, first, opened, open, exit, talk, write, skip }) {
  const d = deckOf(id[0]), [q, deeper] = cardOf(id), [deep, setDeep] = useState(false), at = stages.indexOf(id[0]);
  return html`<div class="screen pad cardscreen"><div class="bar"><${Icon} name="close" label="К компании" on=${exit}/><b>Карточка ${i + 1} из ${n}</b></div>
    ${stages.length > 1 && html`<div class="steps" role="img" aria-label=${`Этап ${at + 1} из ${stages.length}: ${d.name}`}>${stages.map((k, s) => html`<i key=${k} style=${{ background: s <= at ? deckOf(k).tea : '#f6cfc2' }}/>`)}</div>`}
    <div class=${'flip' + (opened ? ' on' : '')}>
      <button class="face cover" style=${{ background: d.bg, color: d.ink }} onClick=${open} tabindex=${opened ? -1 : 0} aria-hidden=${opened}><${Cover}/>${first && stages.length > 1 && html`<div class="stage"><small>Этап ${at + 1} из ${stages.length}</small><strong>${d.name}</strong><small>Наливаем ${d.brew}</small></div>`}<span>Нажми и открой</span></button>
      <div class="face front" style=${{ background: d.bg, color: d.ink }} aria-hidden=${!opened}><${DeckArt} k=${d.k}/><div class="qbox"><b>${d.name}</b><div class="q">${q}</div>
        ${deep ? html`<div class="deeper">${deeper}</div>` : html`<button class="dig" tabindex=${opened ? 0 : -1} onClick=${() => setDeep(true)}>Копнуть глубже</button>`}</div></div></div>
    <div class="acts">${opened && html`<div class=${talk ? 'two' : 'one'}>${talk && html`<${Btn} on=${talk}>${icon.cup}Вслух<//>`}<${Btn} kind="yellow" on=${write}>${icon.pen}Письменно<//></div><${Link} on=${skip}>Пропустить<//>`}</div></div>`;
}

function Talk({ ev, seats, card, act, offset, me, last }) {
  const d = deckOf(card.id[0]), [q, deeper] = cardOf(card.id), all = ev.speaker >= seats.length, who = seats[ev.speaker], [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 2000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, (Date.now() + offset - Date.parse(ev.talk_at)) / 1000), mine = who?.id === me;
  return html`<div class="screen talk"><div class="tq"><${Icon} name="back" label="Назад к карточке" on=${() => act('back')}/><div class="q small">${q}</div></div>
    <div class="scene">${seats.map((p, k) => html`<svg key=${p.id} viewBox="0 0 88 250" class=${!all && k === ev.speaker ? 'up' : ''} style=${{ color: COLORS[p.color], width: `min(88px, ${100 / seats.length}%)` }} aria-hidden="true"><path d="M44 330V130" stroke="#3f7a55" stroke-width="8"/><path d="M44 212C20 206 8 188 8 168C30 172 44 188 44 212Z" fill="#4d9166"/><path d="M44 216C66 210 78 194 80 176C58 178 44 194 44 216Z" fill="#3f7a55"/><use href="#t" x="0" y="50" width="88" height="96"/><use href=${'#f' + (all || k === ev.speaker ? 1 : k % 2 ? 2 : 0)} x="0" y="50" width="88" height="96"/></svg>`)}</div>
    <div class="table"><svg viewBox="0 0 390 190" aria-hidden="true"><path d="M-60 60C80 14 310 14 450 60V200H-60Z" fill="#d42f38"/><path d="M-60 60C80 14 310 14 450 60V78C310 34 80 34 -60 78Z" fill="#ef5a56"/><${Treats}/><ellipse cx="195" cy="170" rx="78" ry="11" fill="#a81f2d"/><${Cup} d=${d} id="hc" fill=${ev.speaker / seats.length} face=${all ? 1 : 2} steam=${all ? 1 : Math.max(0, 1 - sec / 120)}/></svg>
      <div role="status"><h2>${all ? 'А теперь вместе' : mine ? 'Говоришь ты' : 'Говорит ' + who.name}</h2><p>${all ? deeper : sec >= 120 ? 'Чай остыл. Можно закончить мысль.' : ev.speaker === 0 ? 'С каждым рассказом сердце наполняется.' : 'Остальные слушают и не перебивают.'}</p></div>
      <${Btn} kind="cream" on=${() => act(all ? 'next' : 'pass')}>${all ? (last ? 'Дальше' : 'Следующая карточка') : ev.speaker + 1 < seats.length ? 'Передать слово' : 'Обсудить вместе'}<//></div></div>`;
}

function Write({ evId, card, submit, back }) {
  const [t, set] = useStored('pd-draft-' + evId + card.id, ''), [quiet, setQuiet] = useState(false);
  return html`<div class="screen pad peach"><div class="bar"><${Icon} name="back" label="Назад к карточке" on=${back}/></div><div class="q small">${cardOf(card.id)[0]}</div>
    <label class="paper">Твой ответ<textarea value=${t} maxlength="600" placeholder="Пиши как есть…" onInput=${(e) => set(e.target.value)}></textarea></label>
    <label class="check"><input type="checkbox" checked=${quiet} onChange=${(e) => setQuiet(e.target.checked)}/>Просто выслушайте меня, без комментариев</label>
    <${Btn} disabled=${!t.trim()} on=${() => submit(t, quiet)}>Запечатать ответ<//></div>`;
}

function Wait({ card, seats, far, next, redo, exit, last }) {
  const d = deckOf(card.id[0]), done = (p) => card.done.includes(p.id), n = seats.filter(done).length;
  return html`<div class="screen pad peach"><div class="bar"><${Icon} name="close" label="К компании" on=${exit}/></div><div role="status"><h1>Наливаем чай</h1><p>Уже ответили: ${n} из ${seats.length}</p></div>
    <svg class="bigcup" viewBox="0 0 342 330" aria-hidden="true"><circle cx="171" cy="168" r="158" fill="#d42f38"/><circle cx="171" cy="168" r="122" fill="#e2474c"/><g transform="translate(-141 46) scale(1.6)"><${Cup} d=${d} id="hw" fill=${n / seats.length} face=${2}/></g></svg>
    <div class="mails">${seats.map((p) => html`<div key=${p.id}><svg viewBox="0 0 160 170" style=${{ color: COLORS[p.color], opacity: done(p) ? 1 : .55 }} aria-hidden="true"><use href="#t" x="28" y="0" width="104" height="113"/><use href="#f2" x="28" y="0" width="104" height="113"/>${done(p) && html`<g><rect x="14" y="82" width="132" height="84" rx="12" fill="#fff3ec"/><path d="M18 88L80 134L142 88" stroke="#f0bfb1" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M80 126C76 118 64 120 64 131C64 141 73 146 80 151C87 146 96 141 96 131C96 120 84 118 80 126Z" fill="#e0393e"/></g>`}</svg>${p.name}</div>`)}</div>
    <p class="center">Письма откроются, когда ответят все, или через сутки.</p>
    ${far && html`<${Btn} on=${next}>${last ? 'Дальше' : 'Следующая карточка'}<//>`}${card.mine && html`<${Link} on=${redo}>${card.mine.body ? 'Переписать ответ' : 'Всё-таки ответить'}<//>`}</div>`;
}

function Reveal({ card, people, me, act, next, exit, answer, last }) {
  const [talk, setTalk] = useState(null), [note, setNote] = useState('');
  const post = async (a, txt) => { if (txt.trim() && await act('comment', { a, txt })) setNote(''); };
  return html`<div class="screen reveal"><div class="rq"><${Icon} name="close" label="К компании" on=${exit}/><div class="q small">${cardOf(card.id)[0]}</div></div>
    <div class="replies">${!card.readable && html`<p class="center">Эту карточку открыли до того, как ты здесь. Ответы остались между теми, кто был.</p>`}
      ${card.readable && !card.answers.length && html`<p class="center">Здесь все решили промолчать. Так тоже можно.</p>`}
      ${card.answers.map((r) => { const p = people(r.player), own = r.player === me, loved = r.hearts.includes(me), open = talk === r.id; return html`<article key=${r.id}><div class="said"><${Tulip} c=${p.c} f=${loved ? 1 : 0}/><div><b>${p.name}</b><div class="body">${r.body}</div></div></div>
        <div class="under"><button class="love" aria-label="Сердце" aria-pressed=${loved} onClick=${() => act('heart', { a: r.id, yes: !loved })}><svg width="28" height="26" viewBox="0 0 28 26" aria-hidden="true"><path d="M14 23C6 17 2.5 13 2.5 8.5C2.5 2 11 1 14 7C17 1 25.5 2 25.5 8.5C25.5 13 22 17 14 23Z" fill=${loved ? '#e0393e' : 'none'} stroke="#d42f38" stroke-width="2.6" stroke-linejoin="round"/></svg>${r.hearts.map((h) => people(h).name).join(', ')}</button>
          ${r.quiet ? html`<span class="hush">Просто выслушайте</span>` : html`<button class="more" aria-expanded=${open} onClick=${() => { setTalk(open ? null : r.id); setNote(''); }}>${r.comments.length ? 'Комментарии: ' + r.comments.length : 'Комментарии'}</button>`}</div>
        ${open && !r.quiet && html`<div class="talkbox">${r.comments.map((c) => html`<div class="note" key=${c.id}><b>${people(c.player).name}</b> ${c.body}${c.player === me && html`<button aria-label="Удалить комментарий" onClick=${() => act('uncomment', { m: c.id })}>×</button>`}</div>`)}
          <div class="quick">${QUICK.map((k) => html`<button key=${k} onClick=${() => post(r.id, k)}>${k}</button>`)}</div>
          <form onSubmit=${(e) => { e.preventDefault(); post(r.id, note); }}><input aria-label="Комментарий" placeholder="Написать тепло" maxlength="200" value=${note} onInput=${(e) => setNote(e.target.value)}/><button aria-label="Отправить">${icon.send}</button></form></div>`}
        ${own && html`<button class="del" onClick=${() => confirm('Удалить свой ответ?') && act('unanswer', { a: r.id })}>Удалить мой ответ</button>`}</article>`; })}
      ${(!card.mine || !card.mine.body) && html`<${Link} on=${answer}>Ответить тоже<//>`}</div>
    <div class="rfoot"><${Btn} on=${next}>${last ? 'Дальше' : 'Следующая карточка'}<//></div></div>`;
}

/* ───── после карточек ───── */
function Chair({ ev, act, next, say }) {
  const c = ev.chair, [who, setWho] = useState(''), [t, set] = useState(c?.mine || '');
  return html`<div class="screen"><div class="peachtop"><${ChairArt}/></div><div class="pad col"><h1>Пустой стул</h1>
    ${c?.mine ? html`<p>Кому: ${c.name}. Написали: ${c.count} из ${ev.seats.length}. Когда все допишут, отправьте ссылку. Прочитает любой, у кого она есть.</p><div class="foot"><${Btn} on=${() => share(`${c.name}, тебя сегодня не хватало. Мы написали тебе письмо.`, here() + '#l=' + c.token, say)}>Отправить письмо<//><${Link} on=${next}>Дальше<//></div>`
    : html`<p>${c ? `Друзья пишут общее письмо. Кому: ${c.name}. Добавь своё слово.` : 'Кого сегодня не хватает за столом? Напишите этому человеку вместе.'}</p>
      ${!c && html`<input class="in" aria-label="Имя" placeholder="Имя" maxlength="20" value=${who} onInput=${(e) => setWho(e.target.value)}/>`}
      <textarea class="in grow" aria-label="Твои слова" placeholder="Твои слова…" maxlength="300" value=${t} onInput=${(e) => set(e.target.value)}></textarea>
      <${Btn} disabled=${!t.trim() || !(c || who.trim())} on=${() => act('chair_note', { e: ev.id, who: c?.name || who, txt: t })}>Положить в письмо<//><${Link} on=${next}>${c ? 'Пропустить' : 'Сегодня все здесь'}<//>`}</div></div>`;
}

function Letter({ ev, others, act, next }) {
  const free = others.filter((p) => !ev.sent.includes(p.id)), [to, setTo] = useState(null), p = free.find((x) => x.id === to) || free[0], [t, set] = useStored('pd-letter-' + ev.id, '');
  if (!p) return html`<div class="screen pad coral"><h1>Письма отправлены</h1><p>Каждый найдёт своё на главной.</p><div class="foot"><${Btn} on=${next}>Дальше<//></div></div>`;
  return html`<div class="screen pad coral"><h1>Последнее письмо</h1><p>Кому хочется сказать тёплое слово? Прочитает только этот человек.</p>
    <div class="to">${free.map((x) => html`<button key=${x.id} aria-pressed=${x.id === p.id} onClick=${() => setTo(x.id)}><${Tulip} c=${COLORS[x.color]} f=${x.id === p.id ? 1 : 2}/>${x.name}</button>`)}</div>
    <label class="paper lined"><span class="q small">Кому: ${p.name}</span><textarea value=${t} maxlength="600" placeholder="Мне давно хочется сказать…" onInput=${(e) => set(e.target.value)}></textarea></label>
    <${Btn} disabled=${!t.trim()} on=${async () => { if (await act('send_letter', { e: ev.id, whom: p.id, txt: t })) { set(''); setTo(null); } }}>Отправить письмо<//><${Link} on=${next}>${ev.sent.length ? 'Дальше' : 'Не сегодня'}<//></div>`;
}

const Sky = () => html`<svg class="sky" viewBox="0 0 390 300" aria-hidden="true"><circle cx="330" cy="190" r="3" fill="#ffd27a"/><circle cx="300" cy="40" r="2" fill="#ffd27a"/><circle cx="362" cy="100" r="2" fill="#ffd27a"/><path d="M306 44A44 44 0 1 0 346 110A37 37 0 1 1 306 44Z" fill="#ffd27a"/></svg>`;
function Dua({ ev, people, two, open, next }) {
  const [who, setWho] = useState(null), p = who && people(who);
  return html`<div class="screen pad night"><${Sky}/><h1>Тайное<br/>дуа</h1>
    ${!p ? html`<p class="narrow">${two ? 'Вас двое, так что тайны не выйдет. Зато выйдет дуа друг за друга.' : 'В этом письме имя одного из вас. Открой так, чтобы никто не видел.'}</p><button class="env" onClick=${async () => { const r = await open(); if (r) setWho(r.player); else if (r === null) next(); }}><${Envelope}/>Открыть тайно</button><${Link} on=${next}>${ev.dua?.opened ? 'Дальше' : 'Без меня'}<//>`
    : html`<div class="reveal1"><div class="halo"><${Tulip} c=${p.c} f=${2} w=${136}/></div><div class="q big">${p.name}</div><p>Целую неделю делай дуа за этого человека. Имя никому не говори. Напоминание ждёт на главной.</p></div><${Btn} kind="yellow" on=${next}>Сохраню в тайне<//>`}</div>`;
}
const Days = ({ d, back, mark }) => html`<${Page} title="Тайное дуа" back=${back} tone="night"><div class="reveal1"><div class="q big">${d.name}</div><p>Имя никому не говори.</p>
  <div class="moons">${[1, 2, 3, 4, 5, 6, 7].map((k) => { const on = d.days.includes(k); return html`<button key=${k} disabled=${k > d.today} aria-label=${'День ' + k} aria-pressed=${on} onClick=${() => mark(k, !on)}><svg viewBox="0 0 46 50" aria-hidden="true"><path d="M25 7A18 18 0 1 0 41 31A15 15 0 1 1 25 7Z" fill=${on ? '#ffd27a' : 'none'} stroke="#ffd27a" stroke-width="2.5" stroke-linejoin="round"/></svg></button>`; })}</div><p>${d.days.length ? `Отмечено дней: ${d.days.length} из 7` : 'Отмечай каждый день луной'}</p></div><//>`;
const Got = ({ d, amen }) => html`<div class="screen pad night"><${GotArt}/><b class="gold">Неделю спустя</b><h1>${d.days >= 7 ? 'Кто-то всю неделю делал за тебя дуа' : 'Кто-то делал за тебя дуа'}</h1><p>Кто именно, останется тайной.</p><div class="foot"><${Btn} kind="yellow" on=${amen}>Аминь<//></div></div>`;
const End = ({ far, back }) => html`<div class="screen pad night"><${EndArt}/><h1>Спасибо за этот вечер</h1><p>${far ? 'Ответы друзей откроются в списке карточек.' : 'Вот ваш общий букет.'}</p><div class="foot"><${Btn} kind="yellow" on=${back}>До следующего вечера<//></div></div>`;

function Letters({ data, back, seen }) {
  useEffect(() => { data.letters.filter((l) => !l.read).forEach((l) => seen(l.id)); }, []);
  return html`<${Page} title="Письма тебе" back=${back} tone="coral">${data.letters.map((l) => html`<div class="paper lined read" key=${l.id}><span class="q small">От: ${l.from}</span><div class="lines">${l.body}</div></div>`)}<//>`;
}
function ChairLetter({ token, home }) {
  const [d, set] = useState(undefined); useEffect(() => { rpc('chair_letter', { k: token }).then(set).catch(() => set(null)); }, []);
  if (d === undefined) return html`<${Loading}/>`;
  if (!d) return html`<div class="screen pad"><h1>Письмо не нашлось</h1><p>Попроси друзей прислать ссылку ещё раз.</p><div class="foot"><${Btn} on=${home}>На главную<//></div></div>`;
  return html`<div class="screen"><div class="peachtop"><${ChairArt}/></div><div class="pad col"><h1>${d.name}, твоё место ждёт</h1>${(d.notes || []).map((n, i) => html`<div class="paper note1" key=${i}>${n.body}<b>${n.from}</b></div>`)}<div class="foot"><${Btn} on=${home}>Что такое «По душам»?<//></div></div></div>`;
}
const Loading = () => html`<div class="screen center load"><${Tulip} c="#e0393e" f=${2} w=${110}/></div>`;

/* ───── вечер ───── */
function Play({ st, act, exit, start, say, offset }) {
  const { evening: ev, members, me, team } = st, far = team.far;
  const seats = ev.seats.map((id) => members.find((m) => m.id === id)).filter(Boolean).map((m) => ({ ...m, name: m.id === me ? 'Ты' : m.name }));
  const people = (id) => { const m = members.find((x) => x.id === id); return m ? { name: id === me ? 'Ты' : m.name, c: COLORS[m.color] } : { name: 'Гость', c: '#c9a39b' }; };
  const [L, setL] = useStored('pd-play-' + ev.id, { pos: 0, after: null }), [look, setLook] = useState(start), [opened, setOpened] = useState(false), [writing, setWriting] = useState(false);
  const step = (a) => act('step', { e: ev.id, r: ev.rev, act: a });
  const single = look != null, shared = !far && !single;
  if (shared && ev.phase === 'heart') return html`<${Heart} seat=${Math.max(0, seats.findIndex((s) => s.id === me))} n=${seats.length} offset=${offset} act=${step}/>`;
  const after = !single && (far ? L.after : ev.phase === 'after' ? L.after || 'chair' : null), to = (a) => setL({ ...L, after: a });
  if (after === 'chair') return html`<${Chair} ev=${ev} act=${act} say=${say} next=${() => to('letter')}/>`;
  if (after === 'letter') return html`<${Letter} ev=${ev} act=${act} others=${seats.filter((s) => s.id !== me)} next=${() => to(ev.dua_dealt && !ev.dua ? 'end' : 'dua')}/>`;
  if (after === 'dua') return html`<${Dua} ev=${ev} people=${people} two=${seats.length === 2} open=${() => act('open_dua', { e: ev.id }, true)} next=${() => to('end')}/>`;
  if (after) return html`<${End} far=${far} back=${exit}/>`;
  const i = Math.min(single ? look : far ? L.pos : ev.pos, ev.cards.length - 1), card = ev.cards[i], last = i + 1 >= ev.cards.length;
  const next = single ? exit : far ? () => { setOpened(false); setWriting(false); setL(last ? { ...L, after: 'chair' } : { ...L, pos: i + 1 }); } : () => step('next');
  const send = async (txt, quiet) => { if (await act('answer', { e: ev.id, c: card.id, txt, q: quiet })) { localStorage.removeItem('pd-draft-' + ev.id + card.id); setWriting(false); return true; } };
  const again = async () => { if (!card.mine || await act('unanswer', { a: card.mine.id })) setWriting(true); };
  if (shared && ev.mode === 'talk') return html`<${Talk} ev=${ev} seats=${seats} card=${card} act=${step} offset=${offset} me=${me} last=${last}/>`;
  if (writing) return html`<${Write} key=${card.id} evId=${ev.id} card=${card} submit=${send} back=${() => setWriting(false)}/>`;
  if (card.open && (card.mine || single || ev.mode === 'write')) return html`<${Reveal} key=${card.id} card=${card} people=${people} me=${me} act=${act} next=${next} exit=${exit} answer=${again} last=${last && !single}/>`;
  if (card.mine) return html`<${Wait} card=${card} seats=${seats} far=${far} next=${next} redo=${again} exit=${exit} last=${last && !single}/>`;
  if (shared && ev.mode === 'write') return html`<${Write} key=${card.id} evId=${ev.id} card=${card} submit=${send} back=${() => step('back')}/>`;
  return html`<${Card} key=${card.id} id=${card.id} i=${i} n=${ev.cards.length} stages=${[...new Set(ev.cards.map((c) => c.id[0]))]} first=${!i || ev.cards[i - 1].id[0] !== card.id[0]} opened=${shared ? ev.opened : opened} open=${() => shared ? step('open') : setOpened(true)} exit=${exit}
    talk=${shared && (() => step('talk'))} write=${() => shared ? step('write') : setWriting(true)} skip=${shared ? next : async () => { if (await send('', false)) next(); }}/>`;
}

function Team({ id, back, say, fail }) {
  const [st, setSt] = useState(null), [play, setPlay] = useState(null), offset = useRef(0), seq = useRef(0), seenEv = useRef(undefined);
  const pull = async () => {
    const n = ++seq.current, s = await rpc('team_state', { t: id }); if (n !== seq.current) return; // пришёл более свежий ответ
    offset.current = Date.parse(s.now) - Date.now(); const ev = s.evening;
    if (ev && ev.id !== seenEv.current) { if (!s.team.far && ev.phase !== 'after') setPlay({ i: null }); else if (seenEv.current !== undefined) setPlay(null); }
    seenEv.current = ev?.id ?? null; setSt((o) => JSON.stringify({ ...o, now: 0 }) === JSON.stringify({ ...s, now: 0 }) ? o : s);
  };
  useEffect(() => {
    let t, live = true, bad = 0;
    const loop = async () => { if (!document.hidden) try { await pull(); bad = 0; } catch (e) { if (!live) return; if (e.gone || e.code === 'no_access') { fail(e); return back(); } if (++bad === 2) fail(e); } if (live) t = setTimeout(loop, 2000 * Math.min(1 + bad, 5)); };
    const wake = () => { if (!document.hidden) { clearTimeout(t); loop(); } };
    loop(); document.addEventListener('visibilitychange', wake); return () => { live = false; clearTimeout(t); document.removeEventListener('visibilitychange', wake); };
  }, [id]);
  const act = async (fn, args, value) => { try { const r = await rpc(fn, args); await pull().catch(() => {}); return value ? r : true; } catch (e) { fail(e); return false; } };
  if (!st) return html`<${Loading}/>`;
  if (play && st.evening) return html`<${Play} key=${st.evening.id + play.i} st=${st} act=${act} start=${play.i} say=${say} offset=${offset.current} exit=${() => setPlay(null)}/>`;
  return html`<${Lobby} st=${st} act=${async (...a) => { const ok = await act(...a); if (ok) setPlay({ i: null }); return ok; }} say=${say} back=${back} enter=${(i) => setPlay({ i })} leave=${async () => { if (await act('leave_team', { t: id })) back(); }}/>`;
}

function App() {
  const [view, setView] = useState({ v: 'home' }), [data, setData] = useState(null), [toast, setToast] = useState(''), timer = useRef();
  const say = (t) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 4000); }, fail = (e) => { say(e.message); if (e.gone) { setData(null); setView({ v: 'home' }); } };
  const go = (v, x) => { setView({ v, x }); scrollTo(0, 0); }, home = () => { clearHash(); go('home'); refresh(); };
  const refresh = async () => { if (!api.signedIn()) return null; try { const d = await rpc('home'); setData(d); return d; } catch (e) { fail(e); return null; } };
  const tryIt = async (f) => { try { return await f(); } catch (e) { fail(e); return false; } };
  /* Имя спрашиваем один раз, в тот момент, когда оно нужно */
  const named = async (then) => { const d = await refresh(); if (d?.name) return then(); if (!api.signedIn() || d) go('name', then); };
  const create = (far) => named(() => tryIt(async () => go('team', await rpc('create_team', { far }))));
  const join = (c) => named(() => tryIt(async () => { const t = await rpc('join_team', { c }); clearHash(); go('team', t); }));
  useEffect(() => { const h = hash(); if (!api.ready) return; if (h.get('l')) return go('chair', h.get('l')); if (h.get('c')) return void join(h.get('c')); refresh();
    }, []);
  useEffect(() => { const f = () => { const h = hash(); if (h.get('c')) join(h.get('c')); else if (h.get('l')) go('chair', h.get('l')); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const patch = (f) => setData((d) => ({ ...d, ...f(d) })), { v, x } = view, days = v === 'days' && data?.giving.find((g) => g.evening === x);
  const body = !api.ready ? html`<div class="screen pad"><h1>Почти готово</h1><p>Осталось подключить базу: впиши адрес и публичный ключ в config.js.</p></div>`
    : v === 'name' ? html`<${Form} key=${v} title="Как тебя зовут?" note="Так тебя увидят друзья." back=${home} cta="Дальше" fields=${[{ k: 'n', label: 'Имя', max: 20, caps: 'words', auto: 'given-name' }]} extra=${!api.signedIn() && html`<${Link} on=${() => go('login', x)}>У меня есть аккаунт<//>`} submit=${({ n }) => tryIt(async () => { if (!api.signedIn()) await api.enter(); await rpc('set_name', { n }); refresh(); await x(); })}/>`
    : v === 'mode' ? html`<${Mode} back=${home} create=${create}/>`
    : v === 'code' ? html`<${Form} key=${v} title="Какой код?" note="Его видно у друга вверху экрана. По ссылке код вводить не нужно." back=${home} cta="Войти в компанию" fields=${[{ k: 'c', label: 'Код', max: 12, min: 6, caps: 'characters' }]} submit=${({ c }) => join(c)}/>`
    : v === 'login' ? html`<${Form} key=${v} title="С возвращением" back=${home} cta="Войти" fields=${[{ k: 'e', label: 'Почта', type: 'email', auto: 'email', max: 120 }, { k: 'p', label: 'Пароль', type: 'password', auto: 'current-password', min: 6 }]} submit=${({ e, p }) => tryIt(async () => { await api.login(e.trim(), p); if (typeof x === 'function') { await named(x); } else home(); })}/>`
    : v === 'account' ? (api.email() ? html`<${Page} title="Мой аккаунт" back=${home}><p>Вход: ${api.email()}</p><${Account} say=${say} tryIt=${tryIt} done=${() => location.reload()} saved=${true}/><//>`
      : html`<${Form} key=${v} title="Мой аккаунт" note="Сейчас ты есть только на этом телефоне. Добавь почту и пароль, чтобы не потерять письма и друзей." back=${home} cta="Сохранить аккаунт" fields=${[{ k: 'e', label: 'Почта', type: 'email', auto: 'email', max: 120 }, { k: 'p', label: 'Пароль, от 8 символов', type: 'password', auto: 'new-password', min: 8 }]} submit=${({ e, p }) => tryIt(async () => { await api.protect(e.trim(), p); say(api.email() ? 'Аккаунт сохранён' : 'Проверь почту и подтверди адрес'); home(); })} extra=${html`<${Account} tryIt=${tryIt} done=${() => location.reload()}/>`}/>`)
    : v === 'team' ? html`<${Team} key=${x} id=${x} back=${home} say=${say} fail=${fail}/>`
    : v === 'letters' && data ? html`<${Letters} data=${data} back=${home} seen=${(l) => rpc('read_letter', { l }).catch(() => {})}/>`
    : days ? html`<${Days} d=${days} back=${home} mark=${(d, yes) => tryIt(async () => { await rpc('mark_dua', { e: x, d, yes }); patch((o) => ({ giving: o.giving.map((g) => g.evening === x ? { ...g, days: yes ? [...g.days, d] : g.days.filter((k) => k !== d) } : g) })); })}/>`
    : v === 'got' ? html`<${Got} d=${x} amen=${() => tryIt(async () => { await rpc('read_dua', { e: x.evening }); home(); })}/>`
    : v === 'chair' ? html`<${ChairLetter} token=${x} home=${home}/>`
    : html`<${Home} go=${go} data=${data}/>`;
  return html`<${Symbols}/>${body}<div class=${'toast' + (toast ? ' on' : '')} role="status">${toast}</div>`;
}
const Account = ({ tryIt, done, saved }) => html`<div class="foot">${saved && html`<${Btn} on=${() => { api.forget(); done(); }}>Выйти на этом телефоне<//>`}<${Link} on=${() => confirm('Удалить аккаунт, все ответы и письма? Вернуть их не получится.') && tryIt(async () => { await rpc('delete_me'); api.forget(); done(); })}>Удалить аккаунт и всё моё<//></div>`;
render(html`<${App}/>`, document.getElementById('app'));
