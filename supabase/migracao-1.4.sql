-- OHMEGA UFMT · app v1.4 — menções (@nome), chamada e relatório de frequência.
-- Para quem já rodou o schema.sql da v1.3: rode este arquivo uma vez no SQL Editor do Supabase.
-- Pode rodar de novo sem problema. Instalação nova: basta o schema.sql (já inclui tudo isto).

-- ---------- menções no chat ----------
alter table public.mensagens add column if not exists mencoes uuid[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mensagens_mencoes_max') then
    alter table public.mensagens add constraint mensagens_mencoes_max check (cardinality(mencoes) <= 30);
  end if;
end;
$$;

-- ---------- chamada (presença real nas reuniões) ----------
create table if not exists public.chamada (
  reuniao_id bigint not null references public.reunioes (id) on delete cascade,
  membro_id uuid not null references public.perfis (id) on delete cascade,
  presente boolean not null,
  marcado_por uuid references public.perfis (id) on delete set null,
  marcado_em timestamptz not null default now(),
  primary key (reuniao_id, membro_id)
);
create index if not exists chamada_membro on public.chamada (membro_id);

-- admin ou quem criou a reunião
create or replace function public.pode_fazer_chamada(r bigint) returns boolean
language sql stable set search_path = '' as $$
  select public.eh_admin() or exists (select 1 from public.reunioes where id = r and criado_por = auth.uid());
$$;

-- quem marcou e quando: sempre o usuário logado, no momento da gravação
create or replace function public.carimbar_chamada() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.marcado_por := auth.uid();
  new.marcado_em := now();
  return new;
end;
$$;

-- frequência por membro num período (horas = soma da duração das reuniões em que esteve presente).
-- Roda com a permissão de quem chama: admin recebe a equipe toda; os demais, só a própria linha.
create or replace function public.frequencia(de timestamptz, ate timestamptz)
returns table (membro_id uuid, reunioes integer, presencas integer, minutos integer)
language sql stable set search_path = '' as $$
  select c.membro_id,
         count(*)::integer,
         (count(*) filter (where c.presente))::integer,
         (coalesce(sum(r.duracao_min) filter (where c.presente), 0))::integer
  from public.chamada c
  join public.reunioes r on r.id = c.reuniao_id
  where r.inicio >= de and r.inicio < ate
    and (public.eh_admin() or c.membro_id = auth.uid())
  group by c.membro_id;
$$;

drop trigger if exists chamada_carimbo on public.chamada;
create trigger chamada_carimbo before insert or update on public.chamada
  for each row execute function public.carimbar_chamada();

revoke execute on function public.carimbar_chamada() from public, anon, authenticated;
revoke execute on function public.pode_fazer_chamada(bigint), public.frequencia(timestamptz, timestamptz) from public, anon;
grant execute on function public.pode_fazer_chamada(bigint), public.frequencia(timestamptz, timestamptz) to authenticated;

alter table public.chamada enable row level security;

-- cada membro vê a própria presença; admin e quem criou a reunião veem e marcam a lista toda
drop policy if exists chamada_ver on public.chamada;
create policy chamada_ver on public.chamada for select to authenticated
  using (public.eh_aprovado() and (membro_id = auth.uid() or public.pode_fazer_chamada(reuniao_id)));
drop policy if exists chamada_marcar on public.chamada;
create policy chamada_marcar on public.chamada for insert to authenticated
  with check (public.eh_aprovado() and public.pode_fazer_chamada(reuniao_id));
drop policy if exists chamada_mudar on public.chamada;
create policy chamada_mudar on public.chamada for update to authenticated
  using (public.pode_fazer_chamada(reuniao_id)) with check (public.eh_aprovado() and public.pode_fazer_chamada(reuniao_id));
drop policy if exists chamada_tirar on public.chamada;
create policy chamada_tirar on public.chamada for delete to authenticated using (public.pode_fazer_chamada(reuniao_id));

grant select, insert, update, delete on public.chamada to authenticated;
revoke all on public.chamada from anon;

-- pela API ninguém precisa apagar tabela inteira (truncate ignora as regras por linha) nem criar chave/gatilho
revoke truncate, references, trigger on all tables in schema public from authenticated;
