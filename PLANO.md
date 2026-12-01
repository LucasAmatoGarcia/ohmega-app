# OHMEGA UFMT — app: brief, revisão e plano (v1.4)

## 1. Brief do app

- **Objetivo:** um lugar só para a equipe (~30 pessoas) conversar, organizar tarefas e metas, marcar reuniões e
  receber avisos no celular, no lugar de grupos soltos e planilhas.
- **Quem usa:** membros aprovados. Admins (diretoria) aprovam cadastros, moderam e publicam aviso urgente.
- **Regras fixas:** custo zero; iPhone e Android sem loja; dados protegidos no banco (não no app);
  ninguém vê nada antes de ser aprovado; identidade visual OHMEGA.
- **Módulos:** Chat por canais (com menções @nome) · Tarefas e metas · Reuniões (presença, lembrete e chamada) · Avisos ·
  Equipe (aprovação, papéis, senha provisória, notificações, frequência e horas).
- **Fora do escopo por enquanto:** fotos e arquivos, chamada de vídeo, integração com WhatsApp.
- **Pronto quando:** link no ar; Lucas admin; 3 membros usando; notificação chegando no Android e no iPhone.

## 2. Revisão: o que foi achado e corrigido

| Achado | Risco | Correção |
| --- | --- | --- |
| Link de reunião aceitava `javascript:` | Um membro poderia rodar código no app de quem tocasse no link (roubo de sessão) | App só aceita http(s) e o banco recusa o resto |
| Alerta do app usava uma API que o Android não aceita | Alertas nunca apareciam no Android | Alertas pelo service worker |
| Celular em segundo plano perde eventos do tempo real | Ao voltar ao app, o que chegou nesse meio-tempo não aparecia | Ressincroniza ao voltar (após 30 s) e ao reconectar |
| Chat só trazia as 200 últimas mensagens | Histórico antigo inacessível | Botão "Carregar mensagens anteriores" |
| Sem notificação com o app fechado | Aviso urgente só era visto quando alguém abria o app | Push pelo Supabase + lembrete 1 h antes de cada reunião |
| Plano Free pausa após 7 dias sem uso | App fora do ar nas férias | Ping a cada 3 dias pelo GitHub Actions |
| "Esqueci a senha" dependia de e-mail que não chega aos membros | Membro trancado fora | Admin gera senha provisória no app |
| Testes só rodavam na minha máquina | Mudança futura quebrando regra de acesso sem ninguém ver | Testes no GitHub a cada mudança |
| v1.4 · Push no iPhone dependia do service worker acordar | Notificação perdida e risco de o iOS cortar a permissão | Formato Declarative Web Push (iOS 18.4+): o sistema mostra sozinho; os outros navegadores leem o mesmo JSON |
| v1.4 · Sem política de segurança de conteúdo | Um script injetado poderia carregar código de fora | CSP: só scripts do próprio site; conexões só com o Supabase |
| v1.4 · Horas de extensão anotadas à mão | Certificado de horas sem base confiável | Chamada por reunião + relatório por período com CSV |
| v1.4 · Notificação podia abrir endereço de fora | Link indevido num push | Service worker só abre páginas do próprio app |

## 3. Arquitetura

```
Celular (app instalado) ── login, dados, tempo real ──▶ Supabase: Postgres + regras por linha (RLS)
        ▲                                                     │
        │ push                                  função "push" ◀── pg_cron a cada 10 min (lembretes)
        └── serviço de push (Apple/Google/Mozilla/Microsoft) ◀┘
GitHub: código, site (Pages), testes e ping anti-pausa.
```

- **Sem servidor próprio:** Supabase (banco, login, tempo real, função) e GitHub Pages. R$ 0.
- **Regras no banco:** o código do app pode ser público; os dados, não.
- **Push sem bibliotecas externas:** criptografia Web Push (RFC 8291/8292) com WebCrypto, conferida contra a
  implementação de referência e testada no Deno (o mesmo runtime do Supabase). Chaves VAPID geradas no próprio
  servidor; cada item notifica uma vez; só envia para os serviços oficiais dos navegadores; aparelho que saiu é limpo.
- **Folga do plano grátis:** 500 MB de banco, 5 GB de tráfego, 200 conexões em tempo real, 500 mil chamadas de função/mês
  (o agendador usa ~4.300).
- **Testes:** 44 automáticos (regras do banco em Postgres real, migração v1.3.1 → v1.4 idêntica a instalação nova,
  camada de dados, notificações em Node e Deno) + o app inteiro clicado em modo demonstração.
- **Atualizações sem perder dados:** cada versão que muda o banco traz `supabase/migracao-X.Y.sql`.

## 4. Lançamento (quando você avisar)

**Você (~5 min, no celular):**
1. Conectar o Supabase (cartão no chat) e o GitHub (link no chat).
2. Quando eu mandar o link: abrir e criar a sua conta primeiro (vira admin).
3. Instalar na tela inicial, tocar em **Equipe › Ativar notificações** e depois em **Testar**.

**Eu, sem precisar de você:**
1. Criar o projeto Supabase Free (São Paulo), aplicar o banco e rodar o verificador de segurança do Supabase.
2. Publicar a função de notificações e o agendador de lembretes.
3. Desligar "Confirm email" e ajustar a Site URL. Se o conector não permitir, faço pelo seu Chrome (se você estiver no computador)
   ou te passo os 2 toques no painel.
4. Criar o repositório `ohmega-app`, publicar no GitHub Pages com o `config.js` preenchido e ligar os testes e o ping.
5. Conferir no ar: site, cadastro, aprovação, chat em tempo real e push.
6. Te entregar o link e um texto pronto para você mandar à equipe. Eu não mando nada em seu nome.

## 5. Próximos passos (por prioridade)

Feito na v1.4: menções @nome · chamada e frequência com horas (CSV) · push declarativo no iPhone · CSP.

1. **Caçador de Editais → app:** o robô posta os editais novos no #patrocinio toda semana (curto).
2. **Enquetes** no chat para decisões rápidas (curto).
3. **Backup semanal** automático dos dados (curto).
4. **Fotos e arquivos** no chat e nas tarefas (Storage grátis de 1 GB) (médio).
5. **Captcha no cadastro** se aparecer spam (curto).
6. **Domínio próprio** (custo do registro do domínio).
