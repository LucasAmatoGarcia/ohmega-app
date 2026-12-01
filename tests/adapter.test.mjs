// Confere se a camada de dados chama a biblioteca do Supabase do jeito certo (cliente falso que grava as chamadas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const registro = [];
let erroProximo = null;

function consulta(tabela) {
  const q = { tabela, ops: [] };
  const p = new Proxy(q, {
    get(alvo, prop) {
      if (prop === 'then') {
        const unica = alvo.ops.some(([o]) => o === 'single');
        const resp = erroProximo ? { data: null, error: erroProximo } : { data: unica ? { id: 1 } : [{ id: 1 }], error: null };
        erroProximo = null;
        return (ok) => ok(resp);
      }
      if (prop === 'ops' || prop === 'tabela') return alvo[prop];
      return (...args) => { alvo.ops.push([prop, ...args]); return p; };
    },
  });
  registro.push(p);
  return p;
}

const falso = {
  from: consulta,
  auth: {
    getSession: async () => ({ data: { session: { user: { id: 'u1', email: 'a@b.com' } } } }),
    onAuthStateChange: (cb) => registro.push(['onAuthStateChange', typeof cb]),
    signInWithPassword: async (x) => { registro.push(['signIn', x]); return { error: null }; },
    signUp: async (x) => { registro.push(['signUp', x]); return { data: { session: null }, error: null }; },
    signOut: async () => registro.push(['signOut']),
    resetPasswordForEmail: async (e, o) => { registro.push(['reset', e, o]); return { error: null }; },
    updateUser: async (x) => { registro.push(['updateUser', x]); return { error: null }; },
  },
  channel: (nome) => {
    const ch = { nome, on: (...a) => { registro.push(['on', ...a]); return ch; }, subscribe: () => { registro.push(['subscribe']); return ch; } };
    return ch;
  },
  removeChannel: (ch) => registro.push(['removeChannel', ch.nome]),
  rpc: async (nome, args) => { registro.push(['rpc', nome, args]); return { data: null, error: null }; },
  functions: { invoke: async (nome, op) => { registro.push(['invoke', nome, op]); return { data: { chave: 'BPUB', enviados: 1 }, error: null }; } },
};

const ctx = { console, location: { origin: 'https://omega.exemplo', pathname: '/app/' } };
ctx.window = ctx;
ctx.supabase = { createClient: (url, chave, opcoes) => { registro.push(['createClient', url, chave, opcoes]); return falso; } };
vm.createContext(ctx);
for (const f of ['util.js', 'db.js', 'demo.js']) vm.runInContext(readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8'), ctx);
const O = ctx.Omega;
const db = O.criarDB({ SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_KEY: 'sb_publishable_x' });
const ultima = () => registro[registro.length - 1];
const ops = (q) => JSON.parse(JSON.stringify(q.ops));

test('cria o cliente com sessão persistente', () => {
  assert.equal(db.modo, 'supabase');
  const c = registro.find((r) => r[0] === 'createClient');
  assert.equal(c[1], 'https://proj.supabase.co');
  assert.deepEqual(JSON.parse(JSON.stringify(c[3].auth)), { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true });
});

test('listar monta select/eq/gte/order/limit', async () => {
  await db.listar('mensagens', { eq: { canal_id: 3 }, gte: { criado_em: '2026-11-01' }, order: 'criado_em', asc: false, limit: 200 });
  const q = ultima();
  assert.equal(q.tabela, 'mensagens');
  assert.deepEqual(ops(q), [['select', '*'], ['eq', 'canal_id', 3], ['gte', 'criado_em', '2026-11-01'],
    ['order', 'criado_em', { ascending: false }], ['limit', 200]]);
});

test('inserir, atualizar, upsert e remover', async () => {
  assert.deepEqual(JSON.parse(JSON.stringify(await db.inserir('tarefas', { titulo: 'x' }))), { id: 1 });
  assert.deepEqual(ops(ultima()), [['insert', { titulo: 'x' }], ['select'], ['single']]);
  await db.atualizar('perfis', 'uuid-1', { aprovado: true });
  assert.deepEqual(ops(ultima()), [['update', { aprovado: true }], ['eq', 'id', 'uuid-1'], ['select'], ['single']]);
  await db.upsert('leituras', { canal_id: 1, membro_id: 'u1' }, 'canal_id,membro_id');
  assert.deepEqual(ops(ultima()), [['upsert', { canal_id: 1, membro_id: 'u1' }, { onConflict: 'canal_id,membro_id' }], ['select'], ['single']]);
  await db.remover('avisos', 5);
  assert.deepEqual(ops(ultima()), [['delete'], ['eq', 'id', 5]]);
  await db.removerOnde('presencas', { reuniao_id: 2, membro_id: 'u1' });
  assert.deepEqual(ops(ultima()), [['delete'], ['eq', 'reuniao_id', 2], ['eq', 'membro_id', 'u1']]);
});

test('erro do banco vira mensagem em português', async () => {
  erroProximo = { message: 'new row violates row-level security policy for table "avisos"' };
  await assert.rejects(db.inserir('avisos', { titulo: 'x', urgente: true }), /Sem permissão/);
});

test('tempo real assina postgres_changes e desliga', () => {
  const desligar = db.ouvir('mensagens', () => {});
  const on = registro.find((r) => r[0] === 'on');
  assert.equal(on[1], 'postgres_changes');
  assert.deepEqual(JSON.parse(JSON.stringify(on[2])), { event: '*', schema: 'public', table: 'mensagens' });
  assert.ok(registro.some((r) => r[0] === 'subscribe'));
  desligar();
  assert.equal(ultima()[0], 'removeChannel');
});

test('autenticação: cadastro com nome/área, login e nova senha', async () => {
  const r = await db.cadastrar({ nome: 'Ana', area: 'Mecânica', email: 'ana@x.com', senha: '12345678' });
  assert.equal(r.precisaConfirmar, true);
  const s = registro.find((x) => x[0] === 'signUp')[1];
  assert.deepEqual(JSON.parse(JSON.stringify(s)), { email: 'ana@x.com', password: '12345678', options: { data: { nome: 'Ana', area: 'Mecânica' } } });
  await db.entrar('ana@x.com', '12345678');
  assert.deepEqual(JSON.parse(JSON.stringify(ultima()[1])), { email: 'ana@x.com', password: '12345678' });
  await db.pedirNovaSenha('ana@x.com');
  assert.equal(ultima()[2].redirectTo, 'https://omega.exemplo/app/');
  assert.deepEqual(JSON.parse(JSON.stringify(await db.sessao())), { id: 'u1', email: 'a@b.com' });
});

test('senha provisória e notificações push: rpc e função com os nomes certos', async () => {
  await db.redefinirSenha('u9', 'Ohm-AAAA-BBBB');
  assert.deepEqual(JSON.parse(JSON.stringify(ultima())), ['rpc', 'redefinir_senha', { membro: 'u9', nova: 'Ohm-AAAA-BBBB' }]);
  assert.equal(await db.chavePush(), 'BPUB');
  assert.deepEqual(JSON.parse(JSON.stringify(ultima())), ['invoke', 'push', { body: { acao: 'chave' } }]);
  await db.registrarPush({ toJSON: () => ({ endpoint: 'https://push/x', keys: { p256dh: 'P', auth: 'A' } }) });
  assert.deepEqual(JSON.parse(JSON.stringify(ultima())), ['rpc', 'registrar_push', { p_endpoint: 'https://push/x', p_p256dh: 'P', p_auth: 'A' }]);
  await db.avisarPush('mensagem', 42);
  assert.deepEqual(JSON.parse(JSON.stringify(ultima())), ['invoke', 'push', { body: { acao: 'mensagem', id: 42 } }]);
  await db.removerPush('https://push/x');
  assert.deepEqual(ops(ultima()), [['delete'], ['eq', 'endpoint', 'https://push/x']]);
  await db.listar('mensagens', { eq: { canal_id: 3 }, lt: { criado_em: '2026-01-01' }, order: 'criado_em', asc: false, limit: 100 });
  assert.deepEqual(ops(ultima()), [['select', '*'], ['eq', 'canal_id', 3], ['lt', 'criado_em', '2026-01-01'], ['order', 'criado_em', { ascending: false }], ['limit', 100]]);
});

test('chamada em lote e relatório de frequência', async () => {
  const linhas = [{ reuniao_id: 7, membro_id: 'a', presente: true }, { reuniao_id: 7, membro_id: 'b', presente: false }];
  const r = await db.upsertVarios('chamada', linhas, 'reuniao_id,membro_id');
  assert.equal(r.length, 1);
  assert.deepEqual(ops(ultima()), [['upsert', linhas, { onConflict: 'reuniao_id,membro_id' }], ['select']]);
  const antes = registro.length;
  assert.equal((await db.upsertVarios('chamada', [], 'reuniao_id,membro_id')).length, 0);
  assert.equal(registro.length, antes, 'lista vazia não chama o banco');
  await db.frequencia('2026-01-01T03:00:00.000Z', '2026-12-02T03:00:00.000Z');
  assert.deepEqual(JSON.parse(JSON.stringify(ultima())), ['rpc', 'frequencia', { de: '2026-01-01T03:00:00.000Z', ate: '2026-12-02T03:00:00.000Z' }]);
  assert.equal(O.traduzErro({ message: 'new row violates check constraint "mensagens_mencoes_max"' }).message, 'Menções demais numa mensagem (máximo 30).');
});

test('demonstração: chamada, frequência e menções', async () => {
  const demo = O.criarDB({ SUPABASE_URL: '', SUPABASE_KEY: '', DEMO_SIMULAR: false });
  const f = await demo.frequencia('2000-01-01T00:00:00Z', '2999-01-01T00:00:00Z');
  const diego = f.find((x) => x.membro_id === 'u-diego');
  assert.deepEqual([diego.reunioes, diego.presencas, diego.minutos], [1, 0, 0]);
  assert.deepEqual(f.find((x) => x.membro_id === 'u-ana').minutos, 90);
  await demo.upsertVarios('chamada', [{ reuniao_id: 3, membro_id: 'u-diego', presente: true }], 'reuniao_id,membro_id');
  const f2 = await demo.frequencia('2000-01-01T00:00:00Z', '2999-01-01T00:00:00Z');
  assert.equal(f2.find((x) => x.membro_id === 'u-diego').presencas, 1);
  assert.equal((await demo.frequencia('2000-01-01T00:00:00Z', '2000-02-01T00:00:00Z')).length, 0);
  const m = await demo.inserir('mensagens', { canal_id: 1, texto: 'oi' });
  assert.equal(JSON.stringify(m.mencoes), '[]');
});

test('sem URL/chave abre em demonstração', () => {
  const demo = O.criarDB({ SUPABASE_URL: '', SUPABASE_KEY: '', DEMO_SIMULAR: false });
  assert.equal(demo.modo, 'demo');
});
