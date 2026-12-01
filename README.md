# OHMEGA UFMT — app da equipe

App interno da OHMEGA UFMT (chat por canais, tarefas e metas, reuniões e avisos, com notificações no celular),
instalável no iPhone e no Android direto pelo navegador. Dados, login e notificações no Supabase; site no GitHub Pages.

**No ar:** https://lucasamatogarcia.github.io/ohmega-app/ · Supabase: projeto `ohmega-app` (organização OHMEGA UFMT, São Paulo)

- Como configurar, publicar e dar suporte: [GUIA.md](GUIA.md)
- Banco de dados e regras de acesso: [supabase/schema.sql](supabase/schema.sql)
- Notificações (Edge Function): [supabase/functions/push](supabase/functions/push) e [supabase/agendador.sql](supabase/agendador.sql)

Sem `SUPABASE_URL` e `SUPABASE_KEY` no `config.js`, o app abre em modo demonstração.
A chave do `config.js` é a publishable/anon (pública por natureza); a proteção dos dados é feita pelas regras do banco (RLS).
