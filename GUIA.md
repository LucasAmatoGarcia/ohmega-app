# App da OHMEGA UFMT — guia (grátis)

App instalável no iPhone e no Android (sem loja), com cadastro por e-mail e senha, chat por canais,
tarefas e metas, reuniões com presença, avisos, aprovação de membros e **notificações no celular mesmo com o app fechado**.

Custo: R$ 0. Banco, login e notificações no Supabase (plano Free); site no GitHub Pages.

## Como funciona

```
Celular (app instalado)  ── login, dados e tempo real ──▶  Supabase: Postgres + regras por linha (RLS)
        ▲                                                        │
        │ notificação push                         função "push" (Edge Function) ◀── pg_cron a cada 10 min
        └──── serviço de push do aparelho (Apple / Google / Mozilla) ◀──┘      (lembrete 1 h antes da reunião)

GitHub: guarda o código, publica o site (Pages), roda os testes e chama o banco a cada 3 dias (não pausar).
```

- **Segurança:** quem protege os dados são as regras do banco (`supabase/schema.sql`). A chave do `config.js` é a
  pública (publishable/anon). A chave de serviço só existe dentro da função, no servidor.
- **Notificações:** ao criar um aviso, reunião ou mensagem, o app pede à função que avise os outros membros
  aprovados. A função cifra cada mensagem para cada aparelho (padrão Web Push) e envia; aparelho que saiu é limpo.
  Cada item notifica uma vez só. As chaves VAPID são geradas pela própria função e ficam no banco.

## Colocar no ar

1. **Supabase:** projeto novo (região São Paulo). No SQL Editor, rode `supabase/schema.sql`
   (tabelas, regras de acesso, canais iniciais). Pode rodar de novo sem problema.
2. **Login sem e-mail de confirmação:** Authentication › Sign In / Providers › Email › desligue **Confirm email**.
   O e-mail grátis do Supabase só envia para quem é da equipe do projeto no painel; a segurança fica na aprovação por um admin.
   Se o painel tiver a opção de tamanho mínimo de senha, use **8** (o app já exige 8).
3. **Função de notificações:** publique a pasta `supabase/functions/push` como Edge Function `push`
   com **"Verify JWT" desligado** (a função confere o login sozinha e aceita o agendador pelo segredo).
4. **Lembretes de reunião:** em `supabase/agendador.sql`, troque o ID do projeto e o endereço do app e rode no SQL Editor.
5. **Ligar o app ao banco:** em `config.js`, preencha `SUPABASE_URL` e `SUPABASE_KEY` (publishable/anon).
   Nunca coloque a chave secret / service_role no app.
6. **Publicar o site:** repositório no GitHub › Settings › Pages › Deploy from branch (`main`, pasta raiz).
   O endereço fica `https://seu-usuario.github.io/nome-do-repo/`. No Supabase, em Authentication › URL Configuration,
   ponha esse endereço em **Site URL**.
7. **Primeiro acesso:** abra o site e **crie a sua conta primeiro**: o primeiro cadastro vira **admin**.
   Depois mande o link para a equipe e aprove cada um em **Equipe › Aguardando aprovação**.

**Atualizar um app já no ar:** rode no SQL Editor o arquivo `supabase/migracao-X.Y.sql` da versão nova (a v1.4 traz
`migracao-1.4.sql`), publique de novo a função `push` e envie o código para o GitHub. Instalação nova não precisa:
o `schema.sql` já tem tudo. O endereço que as notificações abrem vem de `vapid_assunto` (em `agendador.sql`);
para usar outro, grave a chave `url_app` em `config_privada`.

## Para os membros

- **Instalar:** iPhone: Safari › Compartilhar › **Adicionar à Tela de Início**. Android: Chrome › ⋮ › **Instalar app**.
- **Ativar notificações:** abra o app instalado › **Equipe › Ativar notificações** › Permitir. No iPhone só funciona
  com o app instalado na Tela de Início (iOS 16.4 ou mais novo).
- Avisos, reuniões novas, **menções a você** e o lembrete 1 h antes de cada reunião chegam sempre; as demais
  mensagens do chat podem ser desligadas em **Equipe › Avisar também as mensagens do chat**.
- **Mencionar alguém:** no chat, digite **@** e escolha a pessoa (ou escreva @Nome). Ela recebe notificação mesmo
  com o chat desligado, e o canal mostra **@** até ela ler.
- **Chamada:** quem criou a reunião (ou um admin) abre a reunião › **Fazer chamada** (libera 30 min antes do início).
  Já vem marcado quem respondeu "Vou"; é só conferir e salvar. Cada membro vê só a própria presença.
- **Frequência e horas:** **Equipe › Frequência** mostra a sua no ano; o admin vê a equipe toda por período e baixa
  a planilha (CSV, abre no Excel) para declarações e certificados de horas de extensão.
- **Esqueceu a senha:** peça a um admin (veja abaixo).

## Quem pode o quê

| Ação | Membro aprovado | Admin |
| --- | --- | --- |
| Conversar, criar tarefas, metas, reuniões e avisos | sim | sim |
| Apagar o que outra pessoa criou | não | sim |
| Criar e apagar canais | não | sim |
| Aviso **urgente** | não | sim |
| Aprovar membros, dar admin, tirar acesso, gerar senha provisória | não | sim |
| Fazer a chamada | só nas reuniões que criou | sim |
| Ver frequência e horas | só a própria | da equipe toda (e baixar CSV) |

## Socorro

- **Alguém esqueceu a senha:** um admin abre **Equipe › nome da pessoa › Redefinir senha** e manda a senha
  provisória em particular; a pessoa entra e troca em **Equipe › Trocar senha**. (Para ligar o "esqueci a senha"
  por e-mail, configure um SMTP em Authentication › Emails e ponha `RESET_POR_EMAIL: true` no `config.js`.)
  Sem admin disponível, no SQL Editor:

  ```sql
  update auth.users
  set encrypted_password = extensions.crypt('NovaSenha123', extensions.gen_salt('bf'))
  where email = 'membro@exemplo.com';
  ```

- **Ficou sem admin:** no SQL Editor, `update public.perfis set papel = 'admin', aprovado = true where id = (select id from auth.users where email = 'seu@email.com');`
- **Apagar a conta de alguém de vez:** Authentication › Users › excluir.
- **Notificação não chega:** Equipe › **Testar**. Se não chegar: confira se o app está instalado (iPhone), se as
  notificações do site estão permitidas no aparelho e veja os logs da função `push` no painel do Supabase.
- **Projeto pausado:** o GitHub Actions chama o banco a cada 3 dias (`.github/workflows/manter-ativo.yml`).
  O GitHub desliga agendamentos de repositórios sem nenhum commit há 60 dias: nas férias longas, rode o
  workflow à mão (Actions › Manter o Supabase ativo › Run workflow) ou clique em Restore no painel do Supabase.

## Identidade visual

| Item | Valor |
|---|---|
| Verde OHMEGA | `#59BE48` (botões, barras, destaques) |
| Verde escuro para texto | `#3B7D30` (o mesmo verde, legível no branco) |
| Texto sobre o verde | preto `#161616` (branco sobre esse verde fica com contraste baixo no celular) |
| Fundo / painéis | branco / cinza-claro `#F8F8F8` |
| Fontes | Montserrat (títulos em caixa alta, espaçados) e Libre Baskerville itálico (detalhes) |
| Logo | símbolo Ω (`icons/simbolo.png`) e marca "OHMEGA" (`icons/marca.png`) |

A pasta `identidade/` tem os logos em alta resolução. Para trocar: em `config.js`, `ACENTO` (os outros tons saem dele),
`LOGO`, `MARCA` e `NOME`. Ao publicar uma versão nova, mude `VERSAO` em `sw.js` para os celulares atualizarem.

## Limites do plano grátis (sobram para 30 pessoas)

Banco de 500 MB, 50 mil usuários ativos por mês, 5 GB de tráfego, 200 conexões em tempo real
e 500 mil chamadas de função por mês (o agendador usa cerca de 4.300; cada aviso/mensagem, 1).

## Testes (para quem for mexer no código)

```bash
cd tests && npm install && node --test   # regras do banco (Postgres real), camada de dados e notificações (Node e Deno)
python3 tests/ui_test.py                 # interface completa em modo demonstração (Playwright + Chrome)
```

O GitHub roda o `node --test` a cada mudança (`.github/workflows/testes.yml`). O teste `migracao.test.mjs` confere
que a migração aplicada sobre o banco da versão anterior (`tests/base/`) fica idêntica a uma instalação nova.
