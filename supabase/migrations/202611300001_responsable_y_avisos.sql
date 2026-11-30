-- Responsable de cada post, «lo mío» y avisos dentro de la app (migración «responsable_y_avisos»).
-- La app trae esta función apagada y la enciende sola cuando encuentra en la base lo que crea este archivo.
-- No cambia nada de lo que ya existía: agrega una columna, una tabla y sus disparadores.
-- Se puede correr más de una vez sin duplicar nada.

-- ───────── 1. Responsable: a quién le toca el post (correo de alguien del equipo; vacío = sin asignar)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'posts' and column_name = 'responsable') then
    alter table public.posts add column responsable text;
    -- Punto de partida: quien ya había tomado un post queda de responsable. Se hace sin disparadores para no
    -- mover «última edición», ni llenar el historial, ni mandar avisos por algo que nadie hizo hoy.
    alter table public.posts disable trigger user;
    update public.posts p set responsable = lower(p.tomado_por)
     where p.tomado_por is not null and exists (select 1 from public.miembros m where lower(m.email) = lower(p.tomado_por));
    alter table public.posts enable trigger user;
  end if;
end $$;
comment on column public.posts.responsable is 'Correo (en minúsculas) de la persona del equipo a quien le toca el post. Vacío = sin asignar.';

create or replace function public.cuidar_responsable() returns trigger
language plpgsql set search_path = '' as $$
declare m text;
begin
  if new.responsable is not null and btrim(new.responsable) = '' then new.responsable := null; end if;
  -- Solo alguien del equipo puede quedar de responsable (se revisa cuando el valor cambia)
  if new.responsable is not null and (tg_op = 'INSERT' or new.responsable is distinct from old.responsable) then
    select lower(mi.email) into m from public.miembros mi where lower(mi.email) = lower(btrim(new.responsable)) limit 1;
    if m is null then raise exception 'responsable_no_es_del_equipo' using errcode = '23514'; end if;
    new.responsable := m;
  end if;
  -- Quien toma un post que nadie tenía asignado queda de responsable
  if new.responsable is null and new.tomado_por is not null
     and (tg_op = 'INSERT' or (old.responsable is null and old.tomado_por is distinct from new.tomado_por)) then
    select lower(mi.email) into m from public.miembros mi where lower(mi.email) = lower(new.tomado_por) limit 1;
    new.responsable := m;
  end if;
  return new;
end $$;
revoke all on function public.cuidar_responsable() from public, anon, authenticated;
-- El nombre importa: los disparadores corren en orden alfabético y este necesita ir después de «posts_tomado»
drop trigger if exists posts_tomado_responsable on public.posts;
create trigger posts_tomado_responsable before insert or update on public.posts
  for each row execute function public.cuidar_responsable();

-- ───────── 2. El historial también anota los cambios de responsable (misma función de antes, con un campo más)
create or replace function public.registrar_historial() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare
  k text;
  quien text := coalesce(auth.jwt() ->> 'email', new.updated_by);
  o jsonb; n jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.historial(post_id, autor, campo) values (new.id, quien, 'creado');
    return new;
  end if;
  o := to_jsonb(old); n := to_jsonb(new);
  foreach k in array array['fecha','dia','semana','mes','tipo','pilar','status','cumplio','copy','caption','inspo','comentarios','contenido','imagen_path','responsable'] loop
    if (o -> k) is distinct from (n -> k) then
      insert into public.historial(post_id, autor, campo, antes, despues)
      values (new.id, quien, k, left(o ->> k, 600), left(n ->> k, 600));
    end if;
  end loop;
  if old.imagenes is distinct from new.imagenes then
    insert into public.historial(post_id, autor, campo, antes, despues)
    values (new.id, quien, 'imagenes', coalesce(array_length(old.imagenes,1),0)::text, coalesce(array_length(new.imagenes,1),0)::text);
  end if;
  return new;
end; $function$;

-- ───────── 3. Avisos: cada persona ve solo los suyos y lo único que puede cambiar es marcarlos como leídos.
--            Nadie los escribe desde la app: los crean los disparadores de abajo.
create table if not exists public.avisos (
  id bigint generated always as identity primary key,
  para text not null,                                   -- correo (en minúsculas) de quien lo recibe
  tipo text not null check (tipo in ('asignado', 'reasignado', 'status', 'comentario')),
  post_id uuid not null references public.posts(id) on delete cascade,
  de text,                                              -- correo de quien hizo el cambio
  dato text,                                            -- status nuevo, inicio del comentario o nuevo responsable
  leido boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists avisos_para_idx on public.avisos (para, created_at desc);
create index if not exists avisos_post_idx on public.avisos (post_id);
alter table public.avisos enable row level security;
revoke all on public.avisos from anon, authenticated;
grant select, update (leido) on public.avisos to authenticated;
drop policy if exists "cada quien ve sus avisos" on public.avisos;
create policy "cada quien ve sus avisos" on public.avisos for select to authenticated
  using (para = lower((select auth.jwt()) ->> 'email') and (select public.es_miembro()));
drop policy if exists "cada quien marca sus avisos" on public.avisos;
create policy "cada quien marca sus avisos" on public.avisos for update to authenticated
  using (para = lower((select auth.jwt()) ->> 'email') and (select public.es_miembro()))
  with check (para = lower((select auth.jwt()) ->> 'email'));

-- Te asignaron un post, te lo pasaron a otra persona, o alguien más cambió el status de uno tuyo
create or replace function public.avisar_post() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quien text := lower(coalesce(auth.jwt() ->> 'email', ''));
  antes text := case when tg_op = 'UPDATE' then lower(old.responsable) end;
  ahora text := lower(new.responsable);
begin
  if ahora is distinct from antes then
    if ahora is not null and ahora <> quien then
      insert into public.avisos (para, tipo, post_id, de) values (ahora, 'asignado', new.id, nullif(quien, ''));
    end if;
    if antes is not null and antes <> quien and exists (select 1 from public.miembros m where lower(m.email) = antes) then
      insert into public.avisos (para, tipo, post_id, de, dato) values (antes, 'reasignado', new.id, nullif(quien, ''), ahora);
    end if;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and ahora is not null and ahora <> quien then
    insert into public.avisos (para, tipo, post_id, de, dato) values (ahora, 'status', new.id, nullif(quien, ''), left(new.status, 80));
  end if;
  return null;
end $$;
revoke all on function public.avisar_post() from public, anon, authenticated;
drop trigger if exists posts_avisos on public.posts;
create trigger posts_avisos after insert or update on public.posts
  for each row execute function public.avisar_post();

-- Comentaron un post tuyo o uno donde ya habías comentado (a quien escribe el comentario no se le avisa)
create or replace function public.avisar_comentario() returns trigger
language plpgsql security definer set search_path = '' as $$
declare quien text := lower(coalesce(new.autor, ''));
begin
  insert into public.avisos (para, tipo, post_id, de, dato)
  select d.correo, 'comentario', new.post_id, nullif(quien, ''), left(new.texto, 200)
  from (
    select lower(p.responsable) as correo from public.posts p where p.id = new.post_id and p.responsable is not null
    union
    select lower(c.autor) from public.comentarios c where c.post_id = new.post_id and c.id <> new.id and coalesce(c.autor, '') <> ''
  ) d
  where d.correo <> quien and exists (select 1 from public.miembros m where lower(m.email) = d.correo);
  return null;
end $$;
revoke all on function public.avisar_comentario() from public, anon, authenticated;
drop trigger if exists comentarios_avisos on public.comentarios;
create trigger comentarios_avisos after insert on public.comentarios
  for each row execute function public.avisar_comentario();

-- Si quien administra quita a alguien del equipo, sus posts quedan sin asignar y sus avisos se borran
create or replace function public.limpiar_al_quitar_miembro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.posts set responsable = null where lower(responsable) = lower(old.email);
  delete from public.avisos where para = lower(old.email);
  return null;
end $$;
revoke all on function public.limpiar_al_quitar_miembro() from public, anon, authenticated;
drop trigger if exists miembros_limpieza on public.miembros;
create trigger miembros_limpieza after delete on public.miembros
  for each row execute function public.limpiar_al_quitar_miembro();

-- ───────── 4. Tiempo real: el aviso llega solo, sin recargar (cada quien recibe únicamente los suyos por las reglas de arriba)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'avisos') then
    alter publication supabase_realtime add table public.avisos;
  end if;
end $$;
notify pgrst, 'reload schema';
