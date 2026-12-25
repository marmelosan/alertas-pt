-- Bloco 16 — alertas por email, por concelho, sem conta.
-- Double opt-in de propósito: sem isto, bastava alguém escrever o email de
-- outra pessoa para a inscrever à força. Só depois de confirmado é que a
-- subscrição entra em vigor; token_cancelar dá baixa com um clique a
-- partir do rodapé de qualquer email enviado.
create table if not exists public.subscricoes_email (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  concelho text not null,
  token_confirmacao text not null unique,
  token_cancelar text not null unique,
  confirmado_em timestamptz,
  ultima_notificacao_em timestamptz,
  criado_em timestamptz not null default now()
);

create unique index if not exists subscricoes_email_unica
  on public.subscricoes_email (lower(email), concelho);

create index if not exists subscricoes_email_concelho_confirmado
  on public.subscricoes_email (concelho)
  where confirmado_em is not null;

alter table public.subscricoes_email enable row level security;

-- Sem políticas de SELECT/INSERT para o cliente anónimo — toda a escrita e
-- leitura desta tabela passa pelas rotas de servidor (service role),
-- exatamente como limitador_ip e geocodificacao_cp já fazem.
