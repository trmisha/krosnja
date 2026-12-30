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
-- Za sada jedna krošnja po nalogu. Za više njih dovoljno je obrisati ovaj indeks.
create unique index if not exists trees_one_per_owner on public.trees (owner);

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
create index if not exists stories_person on public.stories (tree_id, person_id);

-- Pristup: svako vidi i menja samo svoju krošnju.
alter table public.trees   enable row level security;
alter table public.people  enable row level security;
alter table public.stories enable row level security;

drop policy if exists trees_owner on public.trees;
create policy trees_owner on public.trees for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

drop policy if exists people_owner on public.people;
create policy people_owner on public.people for all to authenticated
  using (tree_id in (select id from public.trees where owner = (select auth.uid())))
  with check (tree_id in (select id from public.trees where owner = (select auth.uid())));

drop policy if exists stories_owner on public.stories;
create policy stories_owner on public.stories for all to authenticated
  using (tree_id in (select id from public.trees where owner = (select auth.uid())))
  with check (tree_id in (select id from public.trees where owner = (select auth.uid())));

revoke all on public.trees, public.people, public.stories from anon;
grant select, insert, update, delete on public.trees, public.people, public.stories to authenticated;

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
    insert into public.stories (tree_id, id, person_id, question, body, audio_path, photo_path, media_type, created)
      select p_tree, x->>'id', x->>'person_id', x->>'question', x->>'body', x->>'audio_path', x->>'photo_path', x->>'media_type', (x->>'created')::bigint
      from jsonb_array_elements(p_stories) x;
  end if;
  return v;
end $$;
revoke all on function public.save_tree(uuid, text, text, int, jsonb, text[], jsonb) from public, anon;
grant execute on function public.save_tree(uuid, text, text, int, jsonb, text[], jsonb) to authenticated;

-- Slike i snimci: privatan prostor, svako ima folder sa oznakom svog naloga.
insert into storage.buckets (id, name, public, file_size_limit)
  values ('audio', 'audio', false, 52428800)
  on conflict (id) do update set public = false;

drop policy if exists krosnja_audio_select on storage.objects;
create policy krosnja_audio_select on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists krosnja_audio_insert on storage.objects;
create policy krosnja_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists krosnja_audio_delete on storage.objects;
create policy krosnja_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = (select auth.uid())::text);
