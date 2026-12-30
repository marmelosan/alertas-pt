-- O orçamento de geocodificação por corrida (eredes-sync.ts) gastava-se
-- sempre nos mesmos códigos postais que a LocationIQ nunca consegue
-- resolver (404 "not found") — essa falha nunca ficava registada em lado
-- nenhum, por isso a corrida seguinte tentava exatamente os mesmos
-- códigos outra vez, gastando o orçamento todo neles e nunca chegando
-- aos códigos novos a seguir na lista. Visto em produção: o mesmo grupo
-- de ~80 registos por geocodificar, 3 dias seguidos, sem nunca diminuir.
--
-- Agora uma falha também fica registada aqui (latitude/longitude/concelho
-- nulos, falhou_em preenchido) — a corrida seguinte sabe que já foi
-- tentado e não volta a gastar orçamento nele, com uma janela de
-- repetição (JANELA_RETENTATIVA_FALHA_DIAS em eredes-sync.ts) para não
-- ficar bloqueado para sempre se a causa for só transitória.
alter table public.geocodificacao_cp alter column latitude drop not null;
alter table public.geocodificacao_cp alter column longitude drop not null;
alter table public.geocodificacao_cp alter column concelho drop not null;
alter table public.geocodificacao_cp add column falhou_em timestamptz;
