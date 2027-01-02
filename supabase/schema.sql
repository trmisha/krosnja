-- Krošnja: baza, pravila pristupa i prostor za snimke.
-- Pokreni ceo fajl: Supabase → SQL Editor → New query → Run.
-- Posle svake izmene ovog fajla pokreni ga ponovo ceo. Postojeći podaci ostaju.

create table if not exists public.trees (
  id         uuid primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  me_id      text not null,
  version    int  not null default 1,
  updated_at timestamptz not null default now()
);
-- Nalog može da ima više krošnji (porodica).
drop index if exists public.trees_one_per_owner;
create index if not exists trees_owner_idx on public.trees (owner);
-- Folder sa slikama i snimcima. Svaka krošnja ima svoj, da članovi jedne ne vide fajlove druge.
-- Prva krošnja naloga zadržava folder sa oznakom vlasnika. Ostalima ga dodeljuje baza i niko ne može da ga izabere.
alter table public.trees add column if not exists folder text;
update public.trees set folder = owner::text where folder is null;
alter table public.trees alter column folder set default gen_random_uuid()::text, alter column folder set not null;

create table if not exists public.people (
  tree_id uuid not null references public.trees (id) on delete cascade,
  id      text not null,
  pos     int  not null,
  data    jsonb not null,
  primary key (tree_id, id)
);

create table if not exists public.stories (
  tree_id    uuid not null,
  id         text not null,
  person_id  text not null,
  question   text not null default '',
  body       text not null default '',
  audio_path text,
  created    bigint not null,
  primary key (tree_id, id),
  foreign key (tree_id, person_id) references public.people (tree_id, id) on delete cascade
);
-- Album: slika uz stranu i vrsta sećanja ('audio' ili 'video', putanja je u audio_path).
alter table public.stories add column if not exists photo_path text;
alter table public.stories add column if not exists media_type text;
-- Ko je dodao stranu: nalog (author) i osoba u krošnji (author_person).
-- kind se više ne koristi: album i sećanja porodice su jedno. Kolona ostaje zbog ranijih verzija aplikacije.
alter table public.stories add column if not exists kind text not null default 'album' check (kind in ('album', 'about'));
alter table public.stories add column if not exists author uuid references auth.users (id) on delete set null;
alter table public.stories add column if not exists author_person text;
-- Označene osobe: strana se vidi i u njihovim albumima.
alter table public.stories add column if not exists tagged text[] not null default '{}';
-- Kada se dogodilo: '1962', '1962-07' ili '1962-07-14'. Prazno ako se ne zna.
alter table public.stories add column if not exists happened text not null default ''
  check (happened ~ '^([0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?)?$');
create index if not exists stories_person on public.stories (tree_id, person_id);

-- Članovi porodice sa svojim nalogom. person_id je osoba u krošnji koja je taj član.
-- 'member' gleda sve i dodaje svoje strane u albume, 'editor' uz to uređuje stablo.
create table if not exists public.members (
  tree_id   uuid not null references public.trees (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null default 'member' check (role in ('member', 'editor')),
  person_id text not null,
  email     text,
  joined_at timestamptz not null default now(),
  primary key (tree_id, user_id)
);
create index if not exists members_user on public.members (user_id);
-- Strane bez potpisa su iz vremena pre potpisivanja. Pripisuju se vlasniku, osim ako ih je mogao dodati i neko drugi.
update public.stories s set author = t.owner, author_person = t.me_id
from public.trees t
where t.id = s.tree_id and t.folder = t.owner::text and s.author is null and s.author_person is null and not exists (
  select 1 from public.members m where m.tree_id = s.tree_id and m.joined_at <= to_timestamp(s.created / 1000.0)
    and (m.role = 'editor' or m.person_id = s.person_id));

create table if not exists public.invites (
  token      text primary key check (length(token) >= 20),
  tree_id    uuid not null,
  person_id  text not null,
  role       text not null default 'member' check (role in ('member', 'editor')),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at    timestamptz,
  unique (tree_id, person_id),
  foreign key (tree_id, person_id) references public.people (tree_id, id) on delete cascade
);

-- Krošnje u kojima prijavljeni nalog ima bar traženi pristup: 'member', 'editor' ili 'owner'.
create or replace function public.my_trees(need text) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.trees where owner = auth.uid()
  union
  select tree_id from public.members where user_id = auth.uid()
    and (need = 'member' or (need = 'editor' and role = 'editor'))
$$;
-- Folderi sa fajlovima tih krošnji. Svi fajlovi jedne krošnje su u njenom folderu.
create or replace function public.my_folders(need text) returns setof text
language sql stable security definer set search_path = ''
as $$
  select auth.uid()::text
  union
  select folder from public.trees where id in (select public.my_trees(need))
$$;
-- Osoba koja je prijavljeni nalog u datoj krošnji.
create or replace function public.my_person(p_tree uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select me_id from public.trees where id = p_tree and owner = auth.uid()),
    (select person_id from public.members where tree_id = p_tree and user_id = auth.uid()))
$$;
revoke all on function public.my_trees(text), public.my_folders(text), public.my_person(uuid) from public, anon;
grant execute on function public.my_trees(text), public.my_folders(text), public.my_person(uuid) to authenticated;

alter table public.trees   enable row level security;
alter table public.people  enable row level security;
alter table public.stories enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;

-- Krošnja: vide je članovi, menjaju urednici, briše samo vlasnik.
drop policy if exists trees_owner on public.trees;
drop policy if exists trees_select on public.trees;
create policy trees_select on public.trees for select to authenticated
  using (owner = (select auth.uid()) or id in (select public.my_trees('member')));
drop policy if exists trees_insert on public.trees;
create policy trees_insert on public.trees for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists trees_update on public.trees;
create policy trees_update on public.trees for update to authenticated using (id in (select public.my_trees('editor')));
drop policy if exists trees_delete on public.trees;
create policy trees_delete on public.trees for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists people_owner on public.people;
drop policy if exists people_select on public.people;
create policy people_select on public.people for select to authenticated using (tree_id in (select public.my_trees('member')));
drop policy if exists people_insert on public.people;
create policy people_insert on public.people for insert to authenticated with check (tree_id in (select public.my_trees('editor')));
drop policy if exists people_update on public.people;
create policy people_update on public.people for update to authenticated using (tree_id in (select public.my_trees('editor')));
drop policy if exists people_delete on public.people;
create policy people_delete on public.people for delete to authenticated using (tree_id in (select public.my_trees('editor')));

-- Strane albuma: dodaje ih svaki član, pod svojim imenom. Menja ih samo ko ih je dodao, a vlasnik može da ih obriše.
-- Posle vraćanja kopije strana nema nalog, pa važi osoba iz potpisa. Strane bez ikakvog potpisa uređuju urednici.
drop policy if exists stories_owner on public.stories;
drop policy if exists stories_select on public.stories;
create policy stories_select on public.stories for select to authenticated using (tree_id in (select public.my_trees('member')));
drop policy if exists stories_insert on public.stories;
create policy stories_insert on public.stories for insert to authenticated with check (
  tree_id in (select public.my_trees('owner')) and author is null
  or tree_id in (select public.my_trees('member')) and author = (select auth.uid()) and author_person = public.my_person(tree_id));
drop policy if exists stories_update on public.stories;
create policy stories_update on public.stories for update to authenticated using (
  tree_id in (select public.my_trees('member')) and (author = (select auth.uid())
    or author is null and author_person = public.my_person(tree_id)
    or author is null and author_person is null and tree_id in (select public.my_trees('editor'))));
drop policy if exists stories_delete on public.stories;
create policy stories_delete on public.stories for delete to authenticated using (
  tree_id in (select public.my_trees('owner'))
  or tree_id in (select public.my_trees('member')) and (author = (select auth.uid())
    or author is null and author_person = public.my_person(tree_id)
    or author is null and author_person is null and tree_id in (select public.my_trees('editor'))));

-- Članove i pozive vodi vlasnik. Član vidi samo sebe i može da napusti krošnju.
drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (user_id = (select auth.uid()) or tree_id in (select public.my_trees('owner')));
drop policy if exists members_update on public.members;
create policy members_update on public.members for update to authenticated using (tree_id in (select public.my_trees('owner')));
drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete to authenticated
  using (user_id = (select auth.uid()) or tree_id in (select public.my_trees('owner')));
drop policy if exists invites_owner on public.invites;
create policy invites_owner on public.invites for all to authenticated
  using (tree_id in (select public.my_trees('owner'))) with check (tree_id in (select public.my_trees('owner')));

-- Ko je vlasnik, čije je sećanje i kojoj krošnji pripada ne može da se menja, zato su izmene dozvoljene po kolonama.
revoke all on public.trees, public.people, public.stories, public.members, public.invites from anon, authenticated;
grant select, insert, delete on public.people, public.stories to authenticated;
grant select, delete on public.trees to authenticated;
grant insert (id, owner, name, me_id) on public.trees to authenticated;
grant update (name, me_id, version, updated_at) on public.trees to authenticated;
grant update (pos, data) on public.people to authenticated;
grant update (question, body, audio_path, photo_path, media_type, tagged, happened) on public.stories to authenticated;
grant select, delete on public.members to authenticated;
grant update (role) on public.members to authenticated;
grant select, insert, delete on public.invites to authenticated;

-- Šta piše na pozivnici, za onoga ko ima link.
create or replace function public.get_invite(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case
    when i.used_at is not null then jsonb_build_object('state', 'used')
    when i.expires_at < now() then jsonb_build_object('state', 'expired')
    else jsonb_build_object('state', 'open', 'tree', t.name, 'from', me.data->>'first', 'person', who.data->>'first')
  end
  from public.invites i
  join public.trees t on t.id = i.tree_id
  join public.people who on who.tree_id = i.tree_id and who.id = i.person_id
  left join public.people me on me.tree_id = t.id and me.id = t.me_id
  where i.token = p_token
$$;

-- Prihvata pozivnicu i vraća oznaku krošnje. Pozivnica važi jednom.
create or replace function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare i public.invites;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into i from public.invites where token = p_token and used_at is null and expires_at > now() for update;
  if i.token is null then raise exception 'invite_closed'; end if;
  if exists (select 1 from public.trees where id = i.tree_id and owner = auth.uid()) then raise exception 'own_tree'; end if;
  insert into public.members (tree_id, user_id, role, person_id, email)
    values (i.tree_id, auth.uid(), i.role, i.person_id, (select email from auth.users where id = auth.uid()))
    on conflict (tree_id, user_id) do update set role = excluded.role, person_id = excluded.person_id;
  update public.invites set used_at = now() where token = p_token;
  return i.tree_id;
end $$;
revoke all on function public.get_invite(text), public.accept_invite(text) from public, anon;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.accept_invite(text) to authenticated;

-- Čuva izmene krošnje odjednom: ili uspe sve ili ništa.
-- p_version je verzija koju je pregledač poslednju video (0 za novu krošnju).
-- Ako je neko u međuvremenu sačuvao noviju, izmena se odbija.
create or replace function public.save_tree(
  p_tree uuid, p_name text, p_me text, p_version int,
  p_people jsonb, p_delete text[], p_stories jsonb default null
) returns int
language plpgsql security invoker set search_path = ''
as $$
declare v int;
begin
  if p_stories is not null and p_version > 0 and p_tree not in (select public.my_trees('owner')) then
    raise exception 'owner_only';
  end if;
  if p_version = 0 then
    insert into public.trees (id, name, me_id) values (p_tree, p_name, p_me) returning version into v;
  else
    update public.trees set name = p_name, me_id = p_me, version = version + 1, updated_at = now()
      where id = p_tree and version = p_version returning version into v;
    if v is null then raise exception 'tree_conflict'; end if;
  end if;

  if p_stories is not null then delete from public.stories where tree_id = p_tree; end if;

  insert into public.people (tree_id, id, pos, data)
    select p_tree, x->>'id', (x->>'pos')::int, x->'data' from jsonb_array_elements(p_people) x
    on conflict (tree_id, id) do update set pos = excluded.pos, data = excluded.data;
  delete from public.people where tree_id = p_tree and id = any (p_delete);

  if p_stories is not null then
    insert into public.stories (tree_id, id, person_id, question, body, audio_path, photo_path, media_type, created, kind, author_person, tagged, happened)
      select p_tree, x->>'id', x->>'person_id', x->>'question', x->>'body', x->>'audio_path', x->>'photo_path', x->>'media_type', (x->>'created')::bigint,
        coalesce(x->>'kind', 'album'), x->>'author_person',
        array(select jsonb_array_elements_text(coalesce(x->'tagged', '[]'))), coalesce(x->>'happened', '')
      from jsonb_array_elements(p_stories) x;
  end if;
  return v;
end $$;
revoke all on function public.save_tree(uuid, text, text, int, jsonb, text[], jsonb) from public, anon;
grant execute on function public.save_tree(uuid, text, text, int, jsonb, text[], jsonb) to authenticated;

-- Kad se ukloni osoba, strane iz njenog albuma na kojima je još neko označen prelaze kod prvog od njih, a ostale se brišu.
create or replace function public.keep_tagged_pages() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.stories s set person_id = heir.id
  from (
    select distinct on (q.id) q.id as story, p.id
    from public.stories q cross join lateral unnest(q.tagged) with ordinality x (id, n)
    join public.people p on p.tree_id = q.tree_id and p.id = x.id
    where q.tree_id = old.tree_id and q.person_id = old.id and x.id <> old.id
    order by q.id, x.n
  ) heir
  where s.tree_id = old.tree_id and s.id = heir.story;
  update public.stories set tagged = array_remove(array_remove(tagged, old.id), person_id)
  where tree_id = old.tree_id and (old.id = any (tagged) or person_id = any (tagged));
  return old;
end $$;
revoke all on function public.keep_tagged_pages() from public, anon, authenticated;
drop trigger if exists people_keep_tagged_pages on public.people;
create trigger people_keep_tagged_pages before delete on public.people for each row execute function public.keep_tagged_pages();

-- Slike i snimci: privatan prostor. Svaka krošnja ima svoj folder.
insert into storage.buckets (id, name, public, file_size_limit)
  values ('audio', 'audio', false, 52428800)
  on conflict (id) do update set public = false;

drop policy if exists krosnja_audio_select on storage.objects;
create policy krosnja_audio_select on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] in (select public.my_folders('member')));
drop policy if exists krosnja_audio_insert on storage.objects;
create policy krosnja_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] in (select public.my_folders('member')));
-- Član briše samo fajlove koje je sam poslao.
drop policy if exists krosnja_audio_delete on storage.objects;
create policy krosnja_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and ((storage.foldername(name))[1] in (select public.my_folders('editor'))
    or owner_id = (select auth.uid())::text and (storage.foldername(name))[1] in (select public.my_folders('member'))));

-- Link za sećanje: neko bez naloga vidi jednu stranu i pošalje svoj snimak.
-- Ko ima link, ne može da vidi ništa drugo. Link važi 30 dana i koristi se jednom.
create table if not exists public.links (
  token      text primary key check (length(token) >= 20),
  tree_id    uuid not null,
  story_id   text not null,
  photo_url  text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at    timestamptz,
  unique (tree_id, story_id),
  foreign key (tree_id, story_id) references public.stories (tree_id, id) on delete cascade
);
alter table public.links enable row level security;
drop policy if exists links_owner on public.links;
create policy links_owner on public.links for all to authenticated
  using (tree_id in (select id from public.trees where owner = (select auth.uid())))
  with check (tree_id in (select id from public.trees where owner = (select auth.uid())));
revoke all on public.links from anon;
grant select, insert, update, delete on public.links to authenticated;

-- Sadržaj jedne strane za onoga ko zna link.
create or replace function public.get_memory_link(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case
    when l.used_at is not null then jsonb_build_object('state', 'used')
    when l.expires_at < now() then jsonb_build_object('state', 'expired')
    when s.audio_path is not null then jsonb_build_object('state', 'used')
    else jsonb_build_object('state', 'open', 'title', s.question, 'text', s.body, 'photo', l.photo_url,
      'from', me.data->>'first', 'folder', t.folder || '/link/' || l.token)
  end
  from public.links l
  join public.stories s on s.tree_id = l.tree_id and s.id = l.story_id
  join public.trees t on t.id = l.tree_id
  left join public.people me on me.tree_id = t.id and me.id = t.me_id
  where l.token = p_token
$$;

-- Sme li fajl sa ovom putanjom da se pošalje: folder/link/token/fajl, najviše 4 pokušaja po linku.
create or replace function public.memory_upload_allowed(p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.links l join public.trees t on t.id = l.tree_id
    where l.token = split_part(p_name, '/', 3) and l.used_at is null and l.expires_at > now()
      and p_name ~ ('^' || t.folder || '/link/[A-Za-z0-9_-]+/[A-Za-z0-9-]+$')
      and (select count(*) from storage.objects o where o.bucket_id = 'audio'
           and starts_with(o.name, t.folder || '/link/' || l.token || '/')) < 4
  )
$$;

-- Vezuje poslati snimak za stranu i zatvara link.
create or replace function public.submit_memory(p_token text, p_path text, p_type text) returns void
language plpgsql security definer set search_path = ''
as $$
declare l public.links;
begin
  if p_type is null or p_type not in ('audio', 'video') then raise exception 'bad_type'; end if;
  update public.links set used_at = now()
    where token = p_token and used_at is null and expires_at > now() returning * into l;
  if l.token is null then raise exception 'link_closed'; end if;
  if not exists (
    select 1 from storage.objects o join public.trees t on t.id = l.tree_id
    where o.bucket_id = 'audio' and o.name = p_path and starts_with(p_path, t.folder || '/link/' || l.token || '/')
  ) then raise exception 'bad_path'; end if;
  update public.stories set audio_path = p_path, media_type = p_type
    where tree_id = l.tree_id and id = l.story_id and audio_path is null;
  if not found then raise exception 'link_closed'; end if;
end $$;

revoke all on function public.get_memory_link(text), public.memory_upload_allowed(text), public.submit_memory(text, text, text) from public;
grant execute on function public.get_memory_link(text), public.memory_upload_allowed(text), public.submit_memory(text, text, text) to anon;

drop policy if exists krosnja_link_insert on storage.objects;
create policy krosnja_link_insert on storage.objects for insert to anon
  with check (bucket_id = 'audio' and public.memory_upload_allowed(name));
