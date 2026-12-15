-- =====================================================================================================
-- Atualização v1.12.0 — Mapa de aplicação: camada base do mapa (contornos de todas as fazendas do KML)
-- Rode UMA vez no Supabase → SQL Editor → New query → cole tudo → Run.
-- Não mexe nos dados existentes. Cria só a tabela mapa_talhoes e a função salvar_mapa.
-- Quem lê: só quem tem acesso liberado (gestor, líder, visualizador). Quem grava: só o Gestor.
-- =====================================================================================================

create table if not exists public.mapa_talhoes (
  id            smallint primary key default 1 check (id = 1),
  dados         jsonb,
  versao        bigint not null default 0,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
insert into public.mapa_talhoes (id, dados, versao) values (1, null, 0) on conflict (id) do nothing;

alter table public.mapa_talhoes enable row level security;
drop policy if exists "mapa: leitura com acesso" on public.mapa_talhoes;
create policy "mapa: leitura com acesso" on public.mapa_talhoes for select to authenticated
  using (public.meu_papel() in ('gestor', 'lider', 'visualizador'));
-- sem políticas de insert/update/delete: a gravação só passa pela função abaixo
revoke all on public.mapa_talhoes from anon, authenticated;
grant select on public.mapa_talhoes to authenticated;

create or replace function public.salvar_mapa(p_dados jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if public.meu_papel() <> 'gestor' then
    raise exception 'somente_gestor: importar o mapa de talhões' using errcode = '42501';
  end if;
  if p_dados is null or coalesce(jsonb_typeof(p_dados -> 'talhoes'), '') <> 'array' then
    raise exception 'mapa inválido: faltam os talhões';
  end if;
  update public.mapa_talhoes
     set dados = p_dados, versao = versao + 1, atualizado_em = now(), atualizado_por = public._quem()
   where id = 1
  returning versao into v;
  return jsonb_build_object('ok', true, 'versao', v);
end $$;

revoke execute on function public.salvar_mapa(jsonb) from public, anon, authenticated;
grant execute on function public.salvar_mapa(jsonb) to authenticated;

-- Conferência (aparece no resultado)
select 'ok' as mapa_instalado, versao, coalesce(jsonb_array_length(dados -> 'talhoes'), 0) as talhoes_no_mapa
  from public.mapa_talhoes where id = 1;
