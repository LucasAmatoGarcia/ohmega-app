-- =====================================================================
-- Lembrete de reunião (cerca de 1 h antes) + endereço da função de notificações.
-- Rode DEPOIS do schema.sql e de publicar a função "push".
-- Troque os dois valores marcados (ID do projeto e endereço do app) antes de rodar.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;  -- as funções ficam no esquema "net"

insert into public.config_privada (chave, valor) values
  ('url_funcao_push', 'https://ID-DO-PROJETO.supabase.co/functions/v1/push'),  -- << troque
  ('vapid_assunto', 'https://SEU-USUARIO.github.io/ohmega-app/'),             -- << troque
  ('fuso', 'America/Cuiaba')
on conflict (chave) do update set valor = excluded.valor;

-- segredo que só o agendador e a função conhecem (gerado aqui, nunca sai do banco)
insert into public.config_privada (chave, valor)
values ('segredo_agendador', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (chave) do nothing;

-- a cada 10 minutos a função procura reuniões que começam daqui a 45–75 min e avisa quem não disse "não vou"
select cron.schedule('ohmega-lembretes', '*/10 * * * *', $cron$
  select net.http_post(
    url := (select valor from public.config_privada where chave = 'url_funcao_push'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-segredo', (select valor from public.config_privada where chave = 'segredo_agendador')),
    body := '{"acao":"lembretes"}'::jsonb,
    timeout_milliseconds := 8000)
$cron$);

-- limpeza mensal do registro de envios (guarda 60 dias)
select cron.schedule('ohmega-limpeza', '7 4 1 * *', $cron$
  delete from public.push_enviados where enviado_em < now() - interval '60 days'
$cron$);
