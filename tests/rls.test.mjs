// Testa o schema.sql num Postgres real (PGlite) imitando o Supabase:
// schema auth, função auth.uid() e papéis authenticated/anon.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const ADMIN = '00000000-0000-4000-8000-000000000001';
const ANA = '00000000-0000-4000-8000-000000000002';
const BETO = '00000000-0000-4000-8000-000000000003';
let db;

async function como(uid, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role authenticated; set local request.jwt.claim.sub = '${uid}';`);
    return fn(tx);
  });
}
async function falha(promessa, trecho) {
  await assert.rejects(promessa, (e) => {
    if (trecho) assert.match(String(e.message), trecho);
    return true;
  });
}

before(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb,
      encrypted_password text, updated_at timestamptz);
    create schema extensions;
    create function extensions.gen_salt(text, int) returns text language sql as $$ select '$2a$' || $2 || '$' $$;
    create function extensions.crypt(text, text) returns text language sql as $$ select $2 || md5($1) $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role authenticated nologin;
    create role anon nologin;
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
  `);
  await db.exec(SCHEMA);
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
    ('${ADMIN}', 'lucas@exemplo.com', '{"nome":"Lucas","area":"Elétrica"}'),
    ('${ANA}', 'ana@exemplo.com', '{"nome":"Ana","area":"Mecânica"}'),
    ('${BETO}', 'beto@exemplo.com', '{}')`);
});

test('1º cadastro vira admin aprovado; os outros ficam pendentes', async () => {
  const { rows } = await db.query('select id, nome, area, papel, aprovado from public.perfis order by id');
  assert.deepEqual(rows.map((r) => [r.nome, r.papel, r.aprovado]), [
    ['Lucas', 'admin', true], ['Ana', 'membro', false], ['beto', 'membro', false]]);
  assert.equal(rows[2].area, 'Outra');
});

test('pendente só vê o próprio perfil e não escreve nada', async () => {
  await como(ANA, async (tx) => {
    assert.equal((await tx.query('select * from public.canais')).rows.length, 0);
    const perfis = (await tx.query('select id from public.perfis')).rows;
    assert.deepEqual(perfis.map((p) => p.id), [ANA]);
  });
  await falha(como(ANA, (tx) => tx.query(`insert into public.mensagens (canal_id, texto) values (1, 'oi')`)), /row-level security/);
});

test('membro não aprova outro membro; admin aprova', async () => {
  await como(ANA, (tx) => tx.query(`update public.perfis set aprovado = true where id = '${BETO}'`));
  assert.equal((await db.query(`select aprovado from public.perfis where id = '${BETO}'`)).rows[0].aprovado, false);
  const r = await como(ADMIN, (tx) => tx.query(`update public.perfis set aprovado = true where id in ('${ANA}', '${BETO}')`));
  assert.equal(r.affectedRows, 2);
});

test('aprovado conversa; não vira admin sozinho; muda o próprio nome', async () => {
  await como(ANA, async (tx) => {
    assert.equal((await tx.query('select * from public.canais')).rows.length, 5);
    const m = await tx.query(`insert into public.mensagens (canal_id, texto) values (1, 'bom dia') returning autor_id`);
    assert.equal(m.rows[0].autor_id, ANA);
    await tx.query(`update public.perfis set papel = 'admin', aprovado = true, nome = 'Ana Paula' where id = '${ANA}'`);
  });
  const p = (await db.query(`select nome, papel from public.perfis where id = '${ANA}'`)).rows[0];
  assert.deepEqual([p.nome, p.papel], ['Ana Paula', 'membro']);
});

test('ninguém escreve em nome de outro', async () => {
  await falha(como(ANA, (tx) => tx.query(`insert into public.mensagens (canal_id, texto, autor_id) values (1, 'fake', '${ADMIN}')`)), /row-level security/);
  await falha(como(ANA, (tx) => tx.query(`insert into public.presencas (reuniao_id, membro_id, resposta)
      select 1, '${ADMIN}', 'vou' where false union all select 1, '${ADMIN}', 'vou'`)));
});

test('aviso urgente só admin', async () => {
  await falha(como(ANA, (tx) => tx.query(`insert into public.avisos (titulo, urgente) values ('urgente!', true)`)), /row-level security/);
  await como(ANA, (tx) => tx.query(`insert into public.avisos (titulo) values ('aviso normal')`));
  await como(ADMIN, (tx) => tx.query(`insert into public.avisos (titulo, urgente) values ('Reunião geral amanhã', true)`));
  assert.equal((await db.query('select count(*)::int n from public.avisos')).rows[0].n, 2);
});

test('apagar mensagem: só autor ou admin', async () => {
  const id = (await como(ADMIN, (tx) => tx.query(`insert into public.mensagens (canal_id, texto) values (1, 'do admin') returning id`))).rows[0].id;
  const r1 = await como(ANA, (tx) => tx.query(`delete from public.mensagens where id = ${id}`));
  assert.equal(r1.affectedRows, 0);
  const idAna = (await db.query(`select id from public.mensagens where autor_id = '${ANA}' limit 1`)).rows[0].id;
  const r2 = await como(ADMIN, (tx) => tx.query(`delete from public.mensagens where id = ${idAna}`));
  assert.equal(r2.affectedRows, 1);
});

test('canais: só admin cria', async () => {
  await falha(como(ANA, (tx) => tx.query(`insert into public.canais (nome) values ('festa')`)), /row-level security/);
  await como(ADMIN, (tx) => tx.query(`insert into public.canais (nome) values ('aerodinamica')`));
});

test('tarefas, metas, reuniões e presenças', async () => {
  const meta = (await como(ANA, (tx) => tx.query(`insert into public.metas (titulo) values ('Carro andando em março') returning id`))).rows[0].id;
  const t = (await como(ADMIN, (tx) => tx.query(
    `insert into public.tarefas (titulo, responsavel_id, meta_id) values ('Montar pack', '${ANA}', ${meta}) returning id, criado_por`))).rows[0];
  assert.equal(t.criado_por, ADMIN);
  await como(ANA, (tx) => tx.query(`update public.tarefas set status = 'fazendo' where id = ${t.id}`));
  assert.equal((await db.query(`select status from public.tarefas where id = ${t.id}`)).rows[0].status, 'fazendo');
  const r = await como(ANA, (tx) => tx.query(`delete from public.tarefas where id = ${t.id}`));
  assert.equal(r.affectedRows, 0, 'Ana não apaga tarefa do admin');
  const reu = (await como(ANA, (tx) => tx.query(
    `insert into public.reunioes (titulo, inicio) values ('Reunião semanal', now() + interval '2 days') returning id`))).rows[0].id;
  await como(BETO, (tx) => tx.query(`insert into public.presencas (reuniao_id, resposta) values (${reu}, 'vou')
                                     on conflict (reuniao_id, membro_id) do update set resposta = excluded.resposta`));
  await como(BETO, (tx) => tx.query(`insert into public.presencas (reuniao_id, resposta) values (${reu}, 'talvez')
                                     on conflict (reuniao_id, membro_id) do update set resposta = excluded.resposta`));
  await falha(como(BETO, (tx) => tx.query(`insert into public.presencas (reuniao_id, membro_id, resposta) values (${reu}, '${ANA}', 'vou')`)), /row-level security/);
  const pres = (await db.query(`select membro_id, resposta from public.presencas`)).rows;
  assert.deepEqual(pres, [{ membro_id: BETO, resposta: 'talvez' }]);
});

test('leituras e avisos lidos: cada um vê só os seus', async () => {
  await como(ANA, (tx) => tx.query(`insert into public.leituras (canal_id) values (1)
                                     on conflict (canal_id, membro_id) do update set lido_em = now()`));
  await como(BETO, (tx) => tx.query(`insert into public.leituras (canal_id) values (1)`));
  const vistas = (await como(ANA, (tx) => tx.query('select membro_id from public.leituras'))).rows;
  assert.deepEqual(vistas.map((v) => v.membro_id), [ANA]);
});

test('admin tira o acesso: membro deixa de ver tudo', async () => {
  await como(ADMIN, (tx) => tx.query(`update public.perfis set aprovado = false where id = '${BETO}'`));
  await como(BETO, async (tx) => {
    assert.equal((await tx.query('select * from public.mensagens')).rows.length, 0);
    assert.equal((await tx.query('select * from public.tarefas')).rows.length, 0);
  });
});

test('anon não lê nada', async () => {
  await falha(db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    await tx.query('select * from public.perfis');
  }), /permission denied/);
});

test('socorro pelo SQL Editor (sem login) consegue promover admin', async () => {
  await db.query(`update public.perfis set papel = 'admin' where id = '${ANA}'`);
  assert.equal((await db.query(`select papel from public.perfis where id = '${ANA}'`)).rows[0].papel, 'admin');
});

test('senha esquecida: só admin redefine, com no mínimo 8 caracteres', async () => {
  await db.query(`update public.perfis set papel = 'membro', aprovado = true where id = '${ANA}'`);
  await falha(como(ANA, (tx) => tx.query(`select public.redefinir_senha('${BETO}', 'NovaSenha123')`)), /Só um admin/);
  await falha(como(ADMIN, (tx) => tx.query(`select public.redefinir_senha('${ANA}', 'curta')`)), /8 caracteres/);
  await falha(como(ADMIN, (tx) => tx.query(`select public.redefinir_senha('00000000-0000-4000-8000-0000000000ff', 'NovaSenha123')`)), /não encontrada/);
  await como(ADMIN, (tx) => tx.query(`select public.redefinir_senha('${ANA}', 'NovaSenha123')`));
  const u = (await db.query(`select encrypted_password, updated_at from auth.users where id = '${ANA}'`)).rows[0];
  assert.match(u.encrypted_password, /^\$2a\$10\$/);
  assert.ok(u.updated_at);
  await falha(db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    return tx.query(`select public.redefinir_senha('${ANA}', 'NovaSenha123')`);
  }), /permission denied/);
});

test('push: cada aprovado cadastra o próprio aparelho; ninguém lê o dos outros nem a config privada', async () => {
  const EP = 'https://fcm.googleapis.com/fcm/send/abc123';
  const P = 'B' + 'x'.repeat(86);
  const A = 'y'.repeat(22);
  const reg = (uid, ep = EP) => como(uid, (tx) => tx.query('select public.registrar_push($1, $2, $3)', [ep, P, A]));
  const minhas = async (uid) => (await como(uid, (tx) => tx.query('select membro_id from public.push_inscricoes'))).rows;
  await reg(ANA);
  assert.deepEqual((await minhas(ANA)).map((r) => r.membro_id), [ANA]);
  assert.equal((await minhas(ADMIN)).length, 0);
  await reg(ADMIN); // mesmo navegador, outra pessoa logada: a inscrição muda de dono
  assert.equal((await minhas(ANA)).length, 0);
  assert.equal((await minhas(ADMIN)).length, 1);
  await falha(reg(BETO, 'https://fcm.googleapis.com/fcm/send/beto'), /Sem permissão/); // Beto está sem acesso
  await falha(reg(ANA, 'http://inseguro/x'), /check constraint/);
  await falha(como(ANA, (tx) => tx.query(`insert into public.push_inscricoes (endpoint, membro_id, p256dh, auth) values ('https://x/y', '${ANA}', '${P}', '${A}')`)), /permission denied/);
  await como(ANA, (tx) => tx.query('delete from public.push_inscricoes')); // RLS: não apaga o do admin
  assert.equal((await minhas(ADMIN)).length, 1);
  await como(ADMIN, (tx) => tx.query('delete from public.push_inscricoes where endpoint = $1', [EP]));
  assert.equal((await minhas(ADMIN)).length, 0);
  await falha(como(ANA, (tx) => tx.query('select * from public.config_privada')), /permission denied/);
  await falha(como(ADMIN, (tx) => tx.query('select * from public.push_enviados')), /permission denied/);
  await como(ANA, (tx) => tx.query(`update public.perfis set notif_chat = false where id = '${ANA}'`));
  assert.equal((await db.query(`select notif_chat from public.perfis where id = '${ANA}'`)).rows[0].notif_chat, false);
  const anon = (sql, args) => db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(sql, args); });
  assert.equal((await anon('select public.ping() as r')).rows[0].r, 'ok');
  await falha(anon('select public.registrar_push($1, $2, $3)', [EP, P, A]), /permission denied/);
});

test('reunião: link só http(s)', async () => {
  const sql = (link) => `insert into public.reunioes (titulo, inicio, link) values ('X', now(), '${link}')`;
  await falha(como(ADMIN, (tx) => tx.query(sql('javascript:alert(document.cookie)'))), /reunioes_link_http/);
  await como(ADMIN, (tx) => tx.query(sql('https://meet.google.com/abc-defg-hij')));
});

test('chamada: admin ou quem criou a reunião marca; os outros só veem', async () => {
  const reu = (await como(ANA, (tx) => tx.query(`insert into public.reunioes (titulo, inicio) values ('Treino', now() - interval '1 hour') returning id`))).rows[0].id;
  const reuAdmin = (await como(ADMIN, (tx) => tx.query(`insert into public.reunioes (titulo, inicio) values ('Geral', now() - interval '2 hours') returning id`))).rows[0].id;
  await como(ANA, (tx) => tx.query(`insert into public.chamada (reuniao_id, membro_id, presente) values (${reu}, '${ADMIN}', true), (${reu}, '${ANA}', true)`));
  assert.equal((await db.query(`select marcado_por from public.chamada where reuniao_id = ${reu} limit 1`)).rows[0].marcado_por, ANA);
  await falha(como(ANA, (tx) => tx.query(`insert into public.chamada (reuniao_id, membro_id, presente) values (${reuAdmin}, '${ANA}', true)`)), /row-level security/);
  await como(ADMIN, (tx) => tx.query(`insert into public.chamada (reuniao_id, membro_id, presente) values (${reu}, '${ANA}', false)
      on conflict (reuniao_id, membro_id) do update set presente = excluded.presente`));
  const d = (await db.query(`select presente, marcado_por from public.chamada where reuniao_id = ${reu} and membro_id = '${ANA}'`)).rows[0];
  assert.deepEqual([d.presente, d.marcado_por], [false, ADMIN]);
  await como(ADMIN, (tx) => tx.query(`update public.chamada set marcado_por = '${ANA}' where reuniao_id = ${reu} and membro_id = '${ADMIN}'`));
  assert.equal((await db.query(`select marcado_por from public.chamada where reuniao_id = ${reu} and membro_id = '${ADMIN}'`)).rows[0].marcado_por, ADMIN, 'carimbo não se forja');
  assert.equal((await como(ANA, (tx) => tx.query('select * from public.chamada'))).rows.length, 2, 'quem criou vê a lista da sua reunião');
  await como(ADMIN, (tx) => tx.query(`insert into public.chamada (reuniao_id, membro_id, presente) values (${reuAdmin}, '${ANA}', true), (${reuAdmin}, '${ADMIN}', true)`));
  const daAna = (await como(ANA, (tx) => tx.query(`select membro_id from public.chamada where reuniao_id = ${reuAdmin}`))).rows;
  assert.deepEqual(daAna.map((x) => x.membro_id), [ANA], 'nas outras reuniões, só a própria presença');
  assert.equal((await como(ADMIN, (tx) => tx.query('select * from public.chamada'))).rows.length, 4);
  assert.equal((await como(BETO, (tx) => tx.query('select * from public.chamada'))).rows.length, 0);
  const r1 = await como(ANA, (tx) => tx.query(`delete from public.chamada where reuniao_id = ${reuAdmin}`));
  assert.equal(r1.affectedRows, 0, 'não apaga chamada de reunião alheia');
  // frequência: admin vê todos; membro só a própria linha; período filtra pelo início da reunião
  const de = "now() - interval '1 day'";
  const freqAdmin = (await como(ADMIN, (tx) => tx.query(`select * from public.frequencia(${de}, now() + interval '1 day') order by membro_id`))).rows;
  assert.deepEqual(freqAdmin.map((f) => [f.membro_id, f.reunioes, f.presencas]), [[ADMIN, 2, 2], [ANA, 2, 1]]);
  assert.equal(freqAdmin[0].minutos, 120, 'duas reuniões de 60 min');
  const freqAna = (await como(ANA, (tx) => tx.query(`select * from public.frequencia(${de}, now() + interval '1 day')`))).rows;
  assert.deepEqual(freqAna.map((f) => [f.membro_id, f.reunioes, f.presencas, f.minutos]), [[ANA, 2, 1, 60]]);
  assert.equal((await como(ADMIN, (tx) => tx.query(`select * from public.frequencia(now() - interval '30 minutes', now())`))).rows.length, 0);
  await falha(db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query('select * from public.frequencia(now(), now())'); }), /permission denied/);
  await falha(db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query('select * from public.chamada'); }), /permission denied/);
  await falha(db.transaction(async (tx) => { await tx.exec('set local role anon'); return tx.query(`select public.pode_fazer_chamada(${reu})`); }), /permission denied/);
});

test('menções: guardadas na mensagem, no máximo 30', async () => {
  const m = (await como(ADMIN, (tx) => tx.query(`insert into public.mensagens (canal_id, texto, mencoes) values (1, '@Ana olha isso', array['${ANA}']::uuid[]) returning mencoes`))).rows[0];
  assert.deepEqual(m.mencoes, [ANA]);
  const sem = (await como(ADMIN, (tx) => tx.query(`insert into public.mensagens (canal_id, texto) values (1, 'sem menção') returning mencoes`))).rows[0];
  assert.deepEqual(sem.mencoes, []);
  const muitas = Array.from({ length: 31 }, () => `'${ANA}'`).join(',');
  await falha(como(ADMIN, (tx) => tx.query(`insert into public.mensagens (canal_id, texto, mencoes) values (1, 'spam', array[${muitas}]::uuid[])`)), /mensagens_mencoes_max/);
});

test('rodar o schema de novo não quebra nada', async () => {
  await db.exec(SCHEMA);
  assert.equal((await db.query('select count(*)::int n from public.canais')).rows[0].n, 6);
});
