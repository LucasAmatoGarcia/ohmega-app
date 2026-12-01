// Notificações push: criptografia conferida com a implementação de referência (http_ece), assinatura VAPID
// conferida com jose, regras de destinatários, acesso ao banco e a função completa rodando no Node e no Deno.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as jose from 'jose';
import { gerarChavesVapid, enviarPush, deB64url, b64url, HOSTS_PUSH } from '../supabase/functions/push/webpush.js';
import { criarNucleo, montarCarga, LEMBRETE_DE } from '../supabase/functions/push/nucleo.js';
import { criarDados } from '../supabase/functions/push/dados.js';
import { criarHandler } from '../supabase/functions/push/handler.js';
import { criarMock } from './mock_supabase.mjs';

const DENO = fileURLToPath(new URL('./node_modules/.bin/deno', import.meta.url));
const AGORA = Date.parse('2026-12-01T21:00:00Z'); // 17:00 em Cuiabá
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60e3;

function tabelasBase() {
  return {
    perfis: [
      { id: 'u-lucas', nome: 'Lucas Garcia', aprovado: true, papel: 'admin', notif_chat: true },
      { id: 'u-ana', nome: 'Ana Souza', aprovado: true, papel: 'membro', notif_chat: true },
      { id: 'u-beto', nome: 'Beto Lima', aprovado: true, papel: 'membro', notif_chat: false },
      { id: 'u-novo', nome: 'Novo', aprovado: false, papel: 'membro', notif_chat: true },
    ],
    canais: [{ id: 3, nome: 'eletrica' }],
    avisos: [
      { id: 1, titulo: 'Reunião geral amanhã', corpo: 'Todos no laboratório.', urgente: true, autor_id: 'u-lucas', criado_em: iso(AGORA - MIN) },
      { id: 2, titulo: 'Aviso velho', corpo: null, urgente: false, autor_id: 'u-ana', criado_em: iso(AGORA - 30 * MIN) },
    ],
    reunioes: [
      { id: 5, titulo: 'Semanal', inicio: iso(AGORA + 2 * 86400e3), local: 'LAB 3', link: null, criado_por: 'u-lucas', criado_em: iso(AGORA - MIN) },
      { id: 6, titulo: 'Revisão do BMS', inicio: iso(AGORA + 60 * MIN), local: null, link: 'https://meet.example/abc', criado_por: 'u-ana', criado_em: iso(AGORA - 86400e3) },
      { id: 7, titulo: 'Mais tarde', inicio: iso(AGORA + 100 * MIN), local: null, link: null, criado_por: 'u-ana', criado_em: iso(AGORA - 86400e3) },
    ],
    mensagens: [
      { id: 9, canal_id: 3, texto: 'Chegaram as células LFP!', autor_id: 'u-lucas', mencoes: [], criado_em: iso(AGORA - 5e3) },
      { id: 10, canal_id: 3, texto: '@Beto Lima mede a resistência interna amanhã?', autor_id: 'u-lucas',
        mencoes: ['u-beto', 'u-beto', 'u-novo', 'u-lucas', 'u-fantasma'], criado_em: iso(AGORA - 3e3) },
    ],
    presencas: [{ reuniao_id: 6, membro_id: 'u-beto', resposta: 'nao_vou' }, { reuniao_id: 6, membro_id: 'u-ana', resposta: 'vou' }],
    push_inscricoes: [], push_enviados: [],
    config_privada: [{ chave: 'segredo_agendador', valor: 's3gr3d0-do-cron' }, { chave: 'url_app', valor: 'https://exemplo.github.io/ohmega-app/' }],
  };
}

// ---------------------------------------------------------------- criptografia e VAPID
test('webpush: o aparelho decifra a mensagem e a assinatura VAPID confere', async () => {
  const mock = await criarMock({ tabelas: tabelasBase() });
  try {
    const ap = mock.aparelho('celular-ana', 'u-ana');
    const vapid = { ...(await gerarChavesVapid()), assunto: 'https://exemplo.github.io/ohmega-app/' };
    const msg = { titulo: 'URGENTE · Ação', corpo: 'Acentuação e emoji ⚡ funcionam', url: './#avisos', tag: 'aviso-1' };
    const r = await enviarPush(ap, msg, vapid, { ttl: 60, urgencia: 'high', topico: 'chat-3!' });
    assert.equal(r.ok, true);
    const [rec] = mock.recebidos;
    assert.deepEqual(rec.msg, msg);
    assert.equal(rec.cab['content-encoding'], 'aes128gcm');
    assert.equal(rec.cab.ttl, '60');
    assert.equal(rec.cab.urgency, 'high');
    assert.equal(rec.cab.topic, 'chat-3');
    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(rec.cab.authorization);
    assert.equal(k, vapid.publica);
    const ponto = deB64url(k);
    assert.equal(ponto.length, 65);
    const chave = await jose.importJWK({ kty: 'EC', crv: 'P-256', x: b64url(ponto.slice(1, 33)), y: b64url(ponto.slice(33)) }, 'ES256');
    const { payload, protectedHeader } = await jose.jwtVerify(t, chave, { audience: mock.base });
    assert.equal(protectedHeader.alg, 'ES256');
    assert.equal(payload.sub, vapid.assunto);
    assert.ok(payload.exp > Date.now() / 1000 + 11 * 3600 && payload.exp <= Date.now() / 1000 + 12 * 3600 + 5);
    mock.inscricaoMorta('x', 'u-ana');
    const morta = mock.tabelas.push_inscricoes.at(-1);
    const r2 = await enviarPush(morta, msg, vapid);
    assert.deepEqual([r2.ok, r2.expirada], [false, true]);
  } finally { await mock.fechar(); }
});

test('webpush: recusa inscrição inválida e mensagem grande demais', async () => {
  const vapid = { ...(await gerarChavesVapid()), assunto: 'mailto:a@b.c' };
  await assert.rejects(enviarPush({ endpoint: 'https://x.y/z', p256dh: 'abc', auth: 'abc' }, 'oi', vapid), /inválida/);
  const mock = await criarMock({ tabelas: tabelasBase() });
  try {
    const ap = mock.aparelho('grande', 'u-ana');
    await assert.rejects(enviarPush(ap, 'x'.repeat(5000), vapid), /grande demais/);
  } finally { await mock.fechar(); }
});

// ---------------------------------------------------------------- regras (núcleo isolado)
function nucleoFalso() {
  const t = tabelasBase();
  const insc = [
    { endpoint: 'e-lucas', membro_id: 'u-lucas' }, { endpoint: 'e-ana-1', membro_id: 'u-ana' },
    { endpoint: 'e-ana-velho', membro_id: 'u-ana' }, { endpoint: 'e-beto', membro_id: 'u-beto' }, { endpoint: 'e-novo', membro_id: 'u-novo' },
  ];
  const enviados = new Set();
  const envios = [];
  const removidas = [];
  const dados = {
    perfil: async (id) => t.perfis.find((p) => p.id === id) || null,
    aprovados: async () => t.perfis.filter((p) => p.aprovado),
    item: async (tipo, id) => t[{ aviso: 'avisos', reuniao: 'reunioes', mensagem: 'mensagens' }[tipo]].find((x) => x.id === id) || null,
    canal: async (id) => t.canais.find((c) => c.id === id) || null,
    inscricoes: async (ids) => insc.filter((i) => ids.includes(i.membro_id)),
    removerInscricoes: async (eps) => removidas.push(...eps),
    marcarEnviado: async (tipo, id) => { const k = `${tipo}:${id}`; if (enviados.has(k)) return false; enviados.add(k); return true; },
    reunioesEntre: async (de, ate) => t.reunioes.filter((r) => r.inicio >= de && r.inicio < ate),
    presencas: async (rid) => t.presencas.filter((p) => p.reuniao_id === rid),
    chavePublica: async () => 'CHAVE-PUBLICA',
  };
  const enviar = async (i, msg, op) => { envios.push({ para: i.endpoint, msg, op }); return i.endpoint.includes('velho') ? { ok: false, expirada: true } : { ok: true }; };
  return { nucleo: criarNucleo({ dados, enviar, agora: () => AGORA }), envios, removidas };
}

test('núcleo: aviso urgente vai para os outros aprovados, uma vez só, e limpa aparelho que saiu', async () => {
  const { nucleo, envios, removidas } = nucleoFalso();
  const r = await nucleo.processar({ acao: 'aviso', id: 1 }, { usuario: 'u-lucas' });
  assert.deepEqual(r, { status: 200, enviados: 2, falhas: 1, removidas: 1 });
  assert.deepEqual(envios.map((e) => e.para).sort(), ['e-ana-1', 'e-ana-velho', 'e-beto']);
  assert.equal(envios[0].msg.titulo, 'URGENTE · Reunião geral amanhã');
  assert.equal(envios[0].op.urgencia, 'high');
  assert.deepEqual(removidas, ['e-ana-velho']);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 1 }, { usuario: 'u-lucas' })).motivo, 'repetido');
});

test('núcleo: só quem criou dispara, só itens recentes, só membros aprovados', async () => {
  const { nucleo, envios } = nucleoFalso();
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 1 }, { usuario: 'u-ana' })).status, 403);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 2 }, { usuario: 'u-ana' })).motivo, 'antigo');
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 1 }, { usuario: 'u-novo' })).status, 403);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 1 }, {})).status, 401);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 'x' }, { usuario: 'u-lucas' })).status, 400);
  assert.equal((await nucleo.processar({ acao: 'apagar_tudo', id: 1 }, { usuario: 'u-lucas' })).status, 400);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 99 }, { usuario: 'u-lucas' })).status, 404);
  assert.equal((await nucleo.processar({ acao: 'lembretes' }, { usuario: 'u-lucas' })).status, 403);
  assert.equal(envios.length, 0);
  assert.equal((await nucleo.processar({ acao: 'aviso', id: 1 }, { usuario: 'u-lucas' })).status, 200); // depois de recusas, ainda envia
});

test('núcleo: mensagem respeita "notificar mensagens do chat" e reunião mostra hora de Cuiabá', async () => {
  const { nucleo, envios } = nucleoFalso();
  const r = await nucleo.processar({ acao: 'mensagem', id: 9 }, { usuario: 'u-lucas' });
  assert.equal(r.status, 200);
  assert.deepEqual([...new Set(envios.map((e) => e.para))].sort(), ['e-ana-1', 'e-ana-velho']); // Beto desligou o chat
  assert.deepEqual(envios[0].msg, { titulo: '#eletrica · Lucas', corpo: 'Chegaram as células LFP!', url: './#chat/3', tag: 'chat-3' });
  envios.length = 0;
  await nucleo.processar({ acao: 'reuniao', id: 5 }, { usuario: 'u-lucas' });
  assert.equal(envios[0].msg.titulo, 'Nova reunião · Semanal');
  assert.match(envios[0].msg.corpo, /às 17:00 · LAB 3$/);
});

test('núcleo: menção (@nome) chega a quem desligou o chat; nunca ao autor nem a quem não é aprovado', async () => {
  const { nucleo, envios } = nucleoFalso();
  const r = await nucleo.processar({ acao: 'mensagem', id: 10 }, { usuario: 'u-lucas' });
  assert.equal(r.mencionados, 1);
  const beto = envios.filter((e) => e.para === 'e-beto');
  assert.equal(beto.length, 1, 'Beto recebe só a menção, uma vez');
  assert.deepEqual(beto[0].msg, { titulo: 'Lucas mencionou você · #eletrica', corpo: '@Beto Lima mede a resistência interna amanhã?', url: './#chat/3', tag: 'mencao-10' });
  assert.equal(beto[0].op.urgencia, 'high');
  assert.deepEqual(envios.filter((e) => e.para.startsWith('e-ana')).map((e) => e.msg.titulo), ['#eletrica · Lucas', '#eletrica · Lucas']);
  assert.ok(!envios.some((e) => e.para === 'e-lucas' || e.para === 'e-novo'));
  assert.equal((await nucleo.processar({ acao: 'mensagem', id: 9 }, { usuario: 'u-lucas' })).mencionados, undefined);
});

test('carga: formato declarativo (iPhone) com endereço absoluto; formato simples sem endereço', () => {
  const msg = { titulo: 'Aviso · Oi', corpo: 'Tudo certo', url: './#chat/3', tag: 'chat-3' };
  assert.deepEqual(montarCarga(msg, 'https://exemplo.github.io/ohmega-app/'), {
    web_push: 8030,
    notification: { title: 'Aviso · Oi', body: 'Tudo certo', navigate: 'https://exemplo.github.io/ohmega-app/#chat/3', lang: 'pt-BR', dir: 'ltr', tag: 'chat-3' },
  });
  assert.equal(montarCarga({ titulo: 'x' }, 'https://exemplo.github.io/ohmega-app/').notification.navigate, 'https://exemplo.github.io/ohmega-app/');
  assert.equal('tag' in montarCarga({ titulo: 'x' }, 'https://a.b/').notification, false);
  for (const ruim of ['', null, 'http://exemplo.com/', 'mailto:a@b.c', 'javascript:alert(1)', 'nada']) {
    assert.deepEqual(montarCarga(msg, ruim), { titulo: 'Aviso · Oi', corpo: 'Tudo certo', url: './#chat/3', tag: 'chat-3' }, String(ruim));
  }
});

test('núcleo: lembrete 1 h antes, sem quem disse "não vou", uma vez por reunião', async () => {
  const { nucleo, envios } = nucleoFalso();
  const r = await nucleo.processar({ acao: 'lembretes' }, { agendador: true });
  assert.equal(r.reunioes, 1); // a de 100 min ainda não
  assert.deepEqual([...new Set(envios.map((e) => e.para))].sort(), ['e-ana-1', 'e-ana-velho', 'e-lucas']);
  assert.equal(envios[0].msg.titulo, 'Reunião às 18:00 · Revisão do BMS');
  assert.equal(envios[0].msg.corpo, 'Reunião online: o link está no app.');
  envios.length = 0;
  assert.equal((await nucleo.processar({ acao: 'lembretes' }, { agendador: true })).reunioes, 0);
  assert.equal(envios.length, 0);
  assert.ok(LEMBRETE_DE < 60 * MIN);
});

test('núcleo: teste vai só para os aparelhos de quem pediu; chave devolve a pública', async () => {
  const { nucleo, envios } = nucleoFalso();
  await nucleo.processar({ acao: 'teste' }, { usuario: 'u-beto' });
  assert.deepEqual(envios.map((e) => e.para), ['e-beto']);
  assert.deepEqual(await nucleo.processar({ acao: 'chave' }, { usuario: 'u-beto' }), { status: 200, chave: 'CHAVE-PUBLICA' });
});

// ---------------------------------------------------------------- banco (REST) e função completa
test('dados: consultas REST, chave VAPID criada uma vez e guardada, cabeçalhos certos', async () => {
  const mock = await criarMock({ tabelas: tabelasBase() });
  try {
    const d = criarDados(mock.base + '/', mock.chave);
    assert.equal((await d.perfil('u-ana')).nome, 'Ana Souza');
    assert.deepEqual((await d.aprovados()).map((p) => p.id), ['u-lucas', 'u-ana', 'u-beto']);
    assert.equal(await d.marcarEnviado('aviso', 1), true);
    assert.equal(await d.marcarEnviado('aviso', 1), false);
    assert.deepEqual((await d.reunioesEntre(iso(AGORA + 45 * MIN), iso(AGORA + 75 * MIN))).map((r) => r.id), [6]);
    const k1 = await d.chavePublica();
    const k2 = await criarDados(mock.base, mock.chave).chavePublica();
    assert.equal(k1, k2);
    assert.equal(mock.tabelas.config_privada.filter((c) => c.chave === 'vapid').length, 1);
    mock.aparelho('a1', 'u-ana'); mock.aparelho('b1', 'u-beto');
    assert.equal((await d.inscricoes(['u-ana', 'u-beto'])).length, 2);
    await d.removerInscricoes([mock.tabelas.push_inscricoes[0].endpoint]);
    assert.deepEqual(mock.tabelas.push_inscricoes.map((i) => i.membro_id), ['u-beto']);
    assert.ok(mock.pedidos.every((p) => p.auth === `Bearer ${mock.chave}`));
    const d2 = criarDados(mock.base, mock.chave);
    const antes = mock.pedidos.length;
    await d2.precarregar(['segredo_agendador', 'url_app', 'nao_existe']);
    assert.equal(mock.pedidos.length, antes + 1, 'várias chaves numa consulta só');
    assert.deepEqual([await d2.config('segredo_agendador'), await d2.config('url_app'), await d2.config('nao_existe')],
      ['s3gr3d0-do-cron', 'https://exemplo.github.io/ohmega-app/', null]);
    assert.equal(mock.pedidos.length, antes + 1, 'depois vem do cache');
  } finally { await mock.fechar(); }
  const mockNovo = await criarMock({ tabelas: tabelasBase(), chave: 'sb_secret_abc' });
  try { // chave nova (sb_secret_...) vai só no cabeçalho apikey, sem Authorization
    assert.equal((await criarDados(mockNovo.base, 'sb_secret_abc').perfil('u-ana')).id, 'u-ana');
    assert.equal(mockNovo.pedidos[0].auth, null);
  } finally { await mockNovo.fechar(); }
});

async function cenarioCompleto(chamar, mock) {
  const fone = { lucas: mock.aparelho('lucas', 'u-lucas'), ana: mock.aparelho('ana', 'u-ana'), beto: mock.aparelho('beto', 'u-beto') };
  mock.inscricaoMorta('ana-antigo', 'u-ana');
  const r1 = await chamar({ acao: 'aviso', id: 1 }, { Authorization: 'Bearer tok.en.lucas' });
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.corpo, { enviados: 2, falhas: 1, removidas: 1 });
  assert.deepEqual(mock.recebidos.map((r) => r.endpoint).sort(), [fone.ana.endpoint, fone.beto.endpoint].sort());
  assert.deepEqual(mock.recebidos[0].msg, { web_push: 8030, notification: {
    title: 'URGENTE · Reunião geral amanhã', body: 'Todos no laboratório.', navigate: 'https://exemplo.github.io/ohmega-app/#avisos',
    lang: 'pt-BR', dir: 'ltr', tag: 'aviso-1' } });
  assert.equal(mock.tabelas.push_inscricoes.length, 3);
  const r2 = await chamar({ acao: 'chave' }, { Authorization: 'Bearer tok.en.ana' });
  assert.equal(deB64url(r2.corpo.chave).length, 65);
  assert.equal((await chamar({ acao: 'aviso', id: 1 }, { Authorization: 'Bearer tok.en.invalido' })).status, 401);
  assert.equal((await chamar({ acao: 'aviso', id: 1 }, { Authorization: 'Bearer sb_publishable_x' })).status, 401);
  assert.equal((await chamar({ acao: 'lembretes' }, { 'x-segredo': 'errado' })).status, 403);
  mock.recebidos.length = 0;
  const r3 = await chamar({ acao: 'lembretes' }, { 'x-segredo': 's3gr3d0-do-cron' });
  assert.deepEqual(r3.corpo, { enviados: 2, falhas: 0, removidas: 0, reunioes: 1 });
  assert.deepEqual(mock.recebidos.map((r) => r.endpoint).sort(), [fone.ana.endpoint, fone.lucas.endpoint].sort());
  assert.equal(mock.recebidos[0].msg.notification.title, 'Reunião às 18:00 · Revisão do BMS'); // fuso de Cuiabá no runtime
  mock.recebidos.length = 0;
  const r4 = await chamar({ acao: 'mensagem', id: 10 }, { Authorization: 'Bearer tok.en.lucas' });
  assert.deepEqual(r4.corpo, { enviados: 2, falhas: 0, removidas: 0, mencionados: 1 });
  const porAparelho = Object.fromEntries(mock.recebidos.map((r) => [r.endpoint, r.msg.notification]));
  assert.equal(porAparelho[fone.beto.endpoint].title, 'Lucas mencionou você · #eletrica');
  assert.equal(porAparelho[fone.beto.endpoint].navigate, 'https://exemplo.github.io/ohmega-app/#chat/3');
  assert.equal(porAparelho[fone.ana.endpoint].title, '#eletrica · Lucas');
  assert.equal(mock.recebidos.find((r) => r.endpoint === fone.beto.endpoint).cab.urgency, 'high');
}

test('só envia para os serviços de push dos navegadores', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc:def', 'https://web.push.apple.com/QGx9', 'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYA', 'https://android.googleapis.com/gcm/send/x']) assert.ok(HOSTS_PUSH.test(ok), ok);
  for (const ruim of ['https://evil.example/fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.example/x', 'http://fcm.googleapis.com/fcm/send/x',
    'https://push.apple.com.attacker.io/', 'https://127.0.0.1/push']) assert.ok(!HOSTS_PUSH.test(ruim), ruim);
});

test('função completa (Node): aviso, chave, recusas e lembretes do agendador', async () => {
  const mock = await criarMock({ tabelas: tabelasBase(), tokens: { 'tok.en.lucas': 'u-lucas', 'tok.en.ana': 'u-ana' } });
  try {
    const handler = criarHandler({ url: mock.base, chave: mock.chave, agora: () => AGORA, hostValido: (u) => u.startsWith(mock.base) });
    const chamar = async (corpo, cab) => {
      const r = await handler(new Request('http://funcao/push', { method: 'POST', headers: { 'Content-Type': 'application/json', ...cab }, body: JSON.stringify(corpo) }));
      return { status: r.status, corpo: await r.json() };
    };
    await cenarioCompleto(chamar, mock);
    const op = await handler(new Request('http://funcao/push', { method: 'OPTIONS' }));
    assert.equal(op.headers.get('access-control-allow-origin'), '*');
  } finally { await mock.fechar(); }
});

// ---------------------------------------------------------------- mesmo código no Deno (o runtime do Supabase)
let deno;
let mockDeno;
before(async () => {
  mockDeno = await criarMock({ tabelas: tabelasBase(), tokens: { 'tok.en.lucas': 'u-lucas', 'tok.en.ana': 'u-ana' } });
});
after(async () => { if (deno) deno.kill(); await mockDeno.fechar(); });

test('função no Deno: o index.ts passa na checagem de tipos e responde igual', async () => {
  const raiz = fileURLToPath(new URL('../supabase/functions/push/', import.meta.url));
  execFileSync(DENO, ['check', 'index.ts'], { cwd: raiz, stdio: 'pipe', env: { ...process.env, DENO_NO_UPDATE_CHECK: '1' } });
  const script = `import { criarHandler } from '${new URL('handler.js', 'file://' + raiz).href}';
    Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: (a) => console.log('PORTA=' + a.port) },
      criarHandler({ url: Deno.env.get('MOCK_URL'), chave: 'chave-servico', agora: () => ${AGORA},
        hostValido: (u) => u.startsWith(Deno.env.get('MOCK_URL')) }));`;
  deno = spawn(DENO, ['eval', '--ext=js', script], { env: { ...process.env, MOCK_URL: mockDeno.base, DENO_NO_UPDATE_CHECK: '1' } });
  const porta = await new Promise((ok, falha) => {
    let saida = '';
    deno.stdout.on('data', (c) => { saida += c; const m = /PORTA=(\d+)/.exec(saida); if (m) ok(Number(m[1])); });
    deno.stderr.on('data', (c) => { saida += c; });
    deno.on('exit', (c) => falha(new Error('deno saiu: ' + c + '\n' + saida)));
    setTimeout(() => falha(new Error('deno não subiu:\n' + saida)), 30000);
  });
  const chamar = async (corpo, cab) => {
    const r = await fetch(`http://127.0.0.1:${porta}/`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cab }, body: JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json() };
  };
  await cenarioCompleto(chamar, mockDeno);
});
