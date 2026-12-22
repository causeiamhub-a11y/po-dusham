-- «По душам»: база целиком. Выполнить один раз в SQL Editor НОВОГО проекта Supabase.
-- Приложение не читает таблицы напрямую: только функции ниже решают, что кому видно.
begin;
create schema if not exists priv;
revoke all on schema priv from public;

create table public.players (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  created_at timestamptz not null default now());
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  far boolean not null,
  created_at timestamptz not null default now());
create table public.members (
  team uuid not null references public.teams(id) on delete cascade,
  player uuid not null references public.players(id) on delete cascade,
  color int not null,
  joined_at timestamptz not null default now(),
  primary key (team, player));
create index on public.members(player);
create table public.evenings (
  id uuid primary key default gen_random_uuid(),
  team uuid not null references public.teams(id) on delete cascade,
  deck text not null check (char_length(deck) <= 4),
  cards text[] not null check (cardinality(cards) between 1 and 40),
  phase text not null check (phase in ('heart','cards','after')),
  pos int not null default 0,
  opened boolean not null default false,
  mode text not null default 'card' check (mode in ('card','talk','write')),
  speaker int not null default 0,
  talk_at timestamptz,
  rev int not null default 0,
  created_at timestamptz not null default now());
create index on public.evenings(team, created_at desc);
create table public.seats (
  evening uuid not null references public.evenings(id) on delete cascade,
  player uuid not null references public.players(id) on delete cascade,
  seat int not null,
  joined_at timestamptz not null default now(),
  primary key (evening, player));
create index on public.seats(player);
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  evening uuid not null references public.evenings(id) on delete cascade,
  card text not null,
  player uuid not null references public.players(id) on delete cascade,
  body text check (char_length(body) between 1 and 600), -- null: пропуск
  quiet boolean not null default false,
  created_at timestamptz not null default now(),
  unique (evening, card, player));
create index on public.answers(player);
create table public.reveals (
  evening uuid not null references public.evenings(id) on delete cascade,
  card text not null,
  at timestamptz not null default now(),
  primary key (evening, card));
create table public.hearts (
  answer uuid not null references public.answers(id) on delete cascade,
  player uuid not null references public.players(id) on delete cascade,
  primary key (answer, player));
create index on public.hearts(player);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  answer uuid not null references public.answers(id) on delete cascade,
  player uuid not null references public.players(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now());
create index on public.comments(answer);
create index on public.comments(player);
create table public.chairs (
  evening uuid primary key references public.evenings(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  token uuid not null unique default gen_random_uuid());
create table public.chair_notes (
  evening uuid not null references public.chairs(evening) on delete cascade,
  player uuid not null references public.players(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  primary key (evening, player));
create index on public.chair_notes(player);
create table public.letters (
  id uuid primary key default gen_random_uuid(),
  evening uuid not null references public.evenings(id) on delete cascade,
  sender uuid not null references public.players(id) on delete cascade,
  receiver uuid not null references public.players(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 600),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (evening, sender, receiver), check (sender <> receiver));
create index on public.letters(receiver);
create index on public.letters(sender);
create table public.duas (
  evening uuid not null references public.evenings(id) on delete cascade,
  giver uuid not null references public.players(id) on delete cascade,
  receiver uuid not null references public.players(id) on delete cascade,
  opened boolean not null default false,
  days int[] not null default '{}',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  primary key (evening, giver), check (giver <> receiver));
create index on public.duas(giver);
create index on public.duas(receiver);

-- Прямой доступ закрыт полностью: RLS включён, правил нет.
do $$ declare t text; begin
  foreach t in array array['players','teams','members','evenings','seats','answers','reveals','hearts','comments','chairs','chair_notes','letters','duas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop; end $$;

-- ───── внутреннее ─────
create function priv.me() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); begin
  if u is null then raise exception 'auth'; end if; return u; end $$;

create function priv.need_seat(e uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := priv.me(); begin
  if not exists (select 1 from public.seats where evening = e and player = u) then raise exception 'no_access'; end if;
  return u; end $$;

-- Карточка открывается, когда ответили все, или через сутки после первого ответа.
create function priv.settle(e uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.reveals(evening, card)
  select a.evening, a.card from public.answers a
    join public.seats s on s.evening = a.evening and s.player = a.player
  where a.evening = e
  group by a.evening, a.card
  having count(*) >= (select count(*) from public.seats where evening = e)
      or min(a.created_at) < now() - interval '24 hours'
  on conflict do nothing $$;

-- Видит ли игрок ответы карточки. Тот, кто пришёл позже, не читает открытое до него.
create function priv.can_read(e uuid, c text, u uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reveals r join public.seats s on s.evening = r.evening
    where r.evening = e and r.card = c and s.player = u and s.joined_at <= r.at) $$;

create function priv.need_answer(a uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := priv.me(); begin
  if not exists (select 1 from public.answers x where x.id = a and x.body is not null and priv.can_read(x.evening, x.card, u))
    then raise exception 'no_access'; end if;
  return u; end $$;

-- ───── состояние команды ─────
create function public.team_state(t uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); ev public.evenings; j jsonb; begin
  if not exists (select 1 from public.members where team = t and player = u) then raise exception 'no_access'; end if;
  select * into ev from public.evenings where team = t order by created_at desc limit 1;
  if ev.id is not null and not exists (select 1 from public.seats where evening = ev.id and player = u) then ev := null; end if;
  if ev.id is not null then
    perform priv.settle(ev.id);
    select jsonb_build_object('id', ev.id, 'deck', ev.deck, 'phase', ev.phase, 'pos', ev.pos, 'opened', ev.opened,
      'mode', ev.mode, 'speaker', ev.speaker, 'talk_at', ev.talk_at, 'rev', ev.rev,
      'seats', (select jsonb_agg(s.player order by s.seat) from public.seats s where s.evening = ev.id),
      'cards', (select jsonb_agg(jsonb_build_object('id', c.id,
          'done', coalesce((select jsonb_agg(a.player) from public.answers a where a.evening = ev.id and a.card = c.id), '[]'),
          'mine', (select jsonb_build_object('id', a.id, 'body', a.body, 'quiet', a.quiet) from public.answers a where a.evening = ev.id and a.card = c.id and a.player = u),
          'open', exists (select 1 from public.reveals r where r.evening = ev.id and r.card = c.id),
          'readable', priv.can_read(ev.id, c.id, u),
          'answers', case when priv.can_read(ev.id, c.id, u) then coalesce((select jsonb_agg(jsonb_build_object(
              'id', a.id, 'player', a.player, 'body', a.body, 'quiet', a.quiet,
              'hearts', coalesce((select jsonb_agg(h.player) from public.hearts h where h.answer = a.id), '[]'),
              'comments', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'player', m.player, 'body', m.body) order by m.created_at) from public.comments m where m.answer = a.id), '[]'))
              order by a.created_at) from public.answers a where a.evening = ev.id and a.card = c.id and a.body is not null), '[]') else '[]' end)
          order by c.n) from unnest(ev.cards) with ordinality c(id, n)),
      'chair', (select jsonb_build_object('name', h.name, 'token', h.token,
          'count', (select count(*) from public.chair_notes n where n.evening = ev.id),
          'mine', (select n.body from public.chair_notes n where n.evening = ev.id and n.player = u)) from public.chairs h where h.evening = ev.id),
      'sent', coalesce((select jsonb_agg(l.receiver) from public.letters l where l.evening = ev.id and l.sender = u), '[]'),
      'dua', (select jsonb_build_object('opened', d.opened) from public.duas d where d.evening = ev.id and d.giver = u),
      'dua_dealt', exists (select 1 from public.duas d where d.evening = ev.id)) into j;
  end if;
  return jsonb_build_object('now', now(), 'me', u, 'evening', j,
    'team', (select jsonb_build_object('id', x.id, 'code', x.code, 'far', x.far) from public.teams x where x.id = t),
    'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', m.color) order by m.joined_at, m.color)
      from public.members m join public.players p on p.id = m.player where m.team = t));
end $$;

-- Главная: мои команды, письма мне, дуа, которые я обещал, и вести о дуа за меня.
create function public.home() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := priv.me(); begin
  return jsonb_build_object('now', now(), 'name', (select name from public.players where id = u),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'far', t.far,
        'names', (select jsonb_agg(p.name order by m2.joined_at) from public.members m2 join public.players p on p.id = m2.player where m2.team = t.id and m2.player <> u)) order by t.created_at desc)
      from public.members m join public.teams t on t.id = m.team where m.player = u), '[]'),
    'letters', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'from', p.name, 'body', l.body, 'at', l.created_at, 'read', l.read_at is not null) order by l.created_at desc)
      from public.letters l join public.players p on p.id = l.sender where l.receiver = u), '[]'),
    'giving', coalesce((select jsonb_agg(jsonb_build_object('evening', d.evening, 'name', p.name, 'days', d.days,
        'today', (now()::date - d.created_at::date) + 1) order by d.created_at desc)
      from public.duas d join public.players p on p.id = d.receiver where d.giver = u and d.opened and now()::date - d.created_at::date < 7), '[]'),
    -- Кто делал дуа, наружу не выходит никогда.
    'received', coalesce((select jsonb_agg(jsonb_build_object('evening', d.evening, 'days', cardinality(d.days)) order by d.created_at desc)
      from public.duas d where d.receiver = u and d.read_at is null and now()::date - d.created_at::date >= 7 and cardinality(d.days) > 0), '[]'));
end $$;

-- ───── команда ─────
create function public.set_name(n text) returns void language plpgsql security definer set search_path = '' as $$
begin insert into public.players(id, name) values (priv.me(), btrim(n)) on conflict (id) do update set name = excluded.name; end $$;

create function public.create_team(far boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); t uuid; c text; abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; begin
  if (select count(*) from public.members where player = u) >= 30 then raise exception 'too_many'; end if;
  loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); c := '';
    for i in 0..5 loop c := c || substr(abc, 1 + get_byte(b, i) % char_length(abc), 1); end loop;
    begin insert into public.teams(code, far) values (c, create_team.far) returning id into t; exit;
    exception when unique_violation then null; end;
  end loop;
  insert into public.members(team, player, color) values (t, u, 0);
  return t; end $$;

create function public.join_team(c text) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); t uuid; ev public.evenings; begin
  select id into t from public.teams where code = upper(regexp_replace(c, '[^[:alnum:]]', '', 'g')) for update;
  if t is null then raise exception 'no_team'; end if;
  if exists (select 1 from public.members where team = t and player = u) then return t; end if;
  if (select count(*) from public.members where team = t) >= 10 then raise exception 'team_full'; end if;
  insert into public.members(team, player, color)
    select t, u, min(g) from generate_series(0, 9) g where g not in (select color from public.members where team = t);
  select * into ev from public.evenings where team = t order by created_at desc limit 1;
  if ev.id is not null and ev.phase <> 'after' then
    insert into public.seats(evening, player, seat) select ev.id, u, coalesce(max(seat), -1) + 1 from public.seats where evening = ev.id;
  end if;
  return t; end $$;

create function public.leave_team(t uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); begin
  perform 1 from public.teams where id = t for update;
  delete from public.answers a using public.evenings e where a.evening = e.id and e.team = t and a.player = u;
  delete from public.seats s using public.evenings e where s.evening = e.id and e.team = t and s.player = u;
  delete from public.members where team = t and player = u;
  delete from public.teams x where x.id = t and not exists (select 1 from public.members where team = t);
end $$;

create function public.delete_me() returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); t uuid; begin
  for t in select team from public.members where player = u loop perform public.leave_team(t); end loop;
  delete from auth.users where id = u; end $$;

-- ───── вечер ─────
create function public.start_evening(t uuid, d text, cs text[], prev uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.me(); e uuid; last uuid; f boolean; begin
  select far into f from public.teams where id = t for update;
  if not exists (select 1 from public.members where team = t and player = u) then raise exception 'no_access'; end if;
  if (select count(*) from public.members where team = t) < 2 then raise exception 'alone'; end if;
  select id into last from public.evenings where team = t order by created_at desc limit 1;
  if last is distinct from prev then return last; end if; -- двое нажали одновременно
  insert into public.evenings(team, deck, cards, phase) values (t, d, cs, case when f then 'cards' else 'heart' end) returning id into e;
  insert into public.seats(evening, player, seat) select e, player, row_number() over (order by joined_at, color) - 1 from public.members where team = t;
  return e; end $$;

create function public.step(e uuid, r int, act text) returns void language plpgsql security definer set search_path = '' as $$
declare ev public.evenings; n int; begin
  perform priv.need_seat(e);
  select * into ev from public.evenings where id = e for update;
  if ev.rev <> r then return; end if; -- кто-то уже нажал
  select count(*) into n from public.seats where evening = e;
  if act = 'beat' and ev.phase = 'heart' then ev.phase := 'cards';
  elsif ev.phase <> 'cards' then return;
  elsif act = 'open' then ev.opened := true;
  elsif act = 'talk' then ev.mode := 'talk'; ev.speaker := 0; ev.talk_at := now();
  elsif act = 'pass' and ev.mode = 'talk' then ev.speaker := least(ev.speaker + 1, n); ev.talk_at := now();
  elsif act = 'write' then ev.mode := 'write';
  elsif act = 'back' then ev.mode := 'card';
  elsif act = 'next' then
    if ev.pos + 1 >= cardinality(ev.cards) then ev.phase := 'after';
    else ev.pos := ev.pos + 1; ev.opened := false; ev.mode := 'card'; ev.speaker := 0; end if;
  else return; end if;
  update public.evenings set phase = ev.phase, pos = ev.pos, opened = ev.opened, mode = ev.mode, speaker = ev.speaker, talk_at = ev.talk_at, rev = rev + 1 where id = e;
end $$;

-- ───── ответы ─────
create function public.answer(e uuid, c text, txt text, q boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_seat(e); begin
  if not exists (select 1 from public.evenings where id = e and c = any(cards)) then raise exception 'no_access'; end if;
  insert into public.answers(evening, card, player, body, quiet) values (e, c, u, nullif(btrim(txt), ''), q) on conflict do nothing;
  perform priv.settle(e); end $$;

create function public.unanswer(a uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.answers where id = a and player = priv.me() $$;

create function public.heart(a uuid, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_answer(a); begin
  if yes then insert into public.hearts values (a, u) on conflict do nothing;
  else delete from public.hearts where answer = a and player = u; end if; end $$;

create function public.comment(a uuid, txt text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_answer(a); begin
  if (select quiet from public.answers where id = a) then raise exception 'quiet'; end if;
  insert into public.comments(answer, player, body) values (a, u, btrim(txt)); end $$;

create function public.uncomment(m uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.comments where id = m and player = priv.me() $$;

-- ───── после карточек ─────
create function public.chair_note(e uuid, who text, txt text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_seat(e); begin
  insert into public.chairs(evening, name) values (e, btrim(who)) on conflict do nothing;
  insert into public.chair_notes values (e, u, btrim(txt)) on conflict (evening, player) do update set body = excluded.body; end $$;

-- Письмо с пустого стула читает любой, у кого есть секретная ссылка.
create function public.chair_letter(k uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', c.name, 'notes', (select jsonb_agg(jsonb_build_object('from', p.name, 'body', n.body)) from public.chair_notes n join public.players p on p.id = n.player where n.evening = c.evening))
  from public.chairs c where c.token = k $$;

create function public.send_letter(e uuid, whom uuid, txt text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_seat(e); begin
  if not exists (select 1 from public.seats where evening = e and player = whom) then raise exception 'no_access'; end if;
  insert into public.letters(evening, sender, receiver, body) values (e, u, whom, btrim(txt)) on conflict do nothing; end $$;

create function public.read_letter(l uuid) returns void language sql security definer set search_path = '' as $$
  update public.letters set read_at = coalesce(read_at, now()) where id = l and receiver = priv.me() $$;

-- Все сидят по случайному кругу: каждый делает дуа за следующего.
create function public.open_dua(e uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := priv.need_seat(e); ids uuid[]; begin
  perform 1 from public.evenings where id = e for update;
  if not exists (select 1 from public.duas where evening = e) then
    select array_agg(player order by gen_random_uuid()) into ids from public.seats where evening = e;
    if cardinality(ids) > 1 then
      insert into public.duas(evening, giver, receiver)
        select e, ids[i], ids[i % cardinality(ids) + 1] from generate_subscripts(ids, 1) i;
    end if;
  end if;
  update public.duas set opened = true where evening = e and giver = u;
  return (select jsonb_build_object('player', receiver) from public.duas where evening = e and giver = u); end $$;

create function public.mark_dua(e uuid, d int, yes boolean) returns void language sql security definer set search_path = '' as $$
  update public.duas set days = case when yes then array(select distinct x from unnest(days || d) x order by x) else array_remove(days, d) end
  where evening = e and giver = priv.me() and opened and d between 1 and least(7, now()::date - created_at::date + 1) $$;

create function public.read_dua(e uuid) returns void language sql security definer set search_path = '' as $$
  update public.duas set read_at = now() where evening = e and receiver = priv.me() and now()::date - created_at::date >= 7 $$;

-- ───── права ─────
revoke all on all functions in schema priv from public;
do $$ declare f text; begin
  foreach f in array array['team_state(uuid)','home()','set_name(text)','create_team(boolean)','join_team(text)','leave_team(uuid)','delete_me()',
    'start_evening(uuid,text,text[],uuid)','step(uuid,int,text)','answer(uuid,text,text,boolean)','unanswer(uuid)','heart(uuid,boolean)','comment(uuid,text)','uncomment(uuid)',
    'chair_note(uuid,text,text)','chair_letter(uuid)','send_letter(uuid,uuid,text)','read_letter(uuid)','open_dua(uuid)','mark_dua(uuid,int,boolean)','read_dua(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;
grant execute on function public.chair_letter(uuid) to anon;
commit;
