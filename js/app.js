/* App da OHMEGA UFMT — interface. Funciona com Supabase (produção) ou em modo demonstração. */
window.Omega = window.Omega || {};
(function (O) {
  'use strict';
  const { esc, $, $$, fmtHora, fmtDia, fmtPrazo, quando, linkify, iniciais, dataLocal, pad, MESES, SEMANA } = O.u;
  const CFG = Object.assign({
    NOME: 'OHMEGA UFMT', CURTO: 'OHMEGA', ACENTO: '#59BE48', LOGO: 'icons/simbolo.png', MARCA: 'icons/marca.png',
    AREAS: ['Elétrica', 'Mecânica', 'Gestão', 'Marketing', 'Outra'],
  }, window.OMEGA_CONFIG || {});
  const VERSAO = '1.4.0';

  let db;
  const S = {
    eu: null, perfil: null, perfis: [], canais: [], msgs: {}, leituras: {}, naoLidas: {},
    tarefas: [], metas: [], reunioes: [], presencas: [], avisos: [], lidos: new Set(),
    aba: 'chat', canal: null, filtro: 'minhas', area: '', desligar: [], instalar: null, entrando: null,
    push: { ativo: false }, temMais: {}, sincronizando: false, mencoes: {}, chamada: {}, freq: null,
  };

  const ICONE = {
    chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    tarefas: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/><path d="M8 12l3 3 5-6"/></svg>',
    reunioes: '<svg viewBox="0 0 24 24"><path d="M4 6h16v14H4z"/><path d="M4 10h16M9 3v5M15 3v5"/></svg>',
    avisos: '<svg viewBox="0 0 24 24"><path d="M4 10v4h3l7 4V6L7 10z"/><path d="M18 9a4 4 0 010 6"/></svg>',
    equipe: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><circle cx="17" cy="8" r="2.4"/><path d="M16 13.2c2.4.2 4.2 1.8 5 4.8"/></svg>',
  };
  const ABAS = [['chat', 'Chat'], ['tarefas', 'Tarefas'], ['reunioes', 'Reuniões'], ['avisos', 'Avisos'], ['equipe', 'Equipe']];
  const STATUS = { a_fazer: 'A fazer', fazendo: 'Fazendo', feito: 'Feito' };
  const RESPOSTA = { vou: 'Vou', talvez: 'Talvez', nao_vou: 'Não vou' };

  // ------------------------------------------------------------------ utilidades de interface
  const app = () => $('#app');
  const perfilDe = (id) => S.perfis.find((p) => p.id === id);
  const nomeDe = (id) => (perfilDe(id) || {}).nome || 'Ex-membro';
  const primeiroNome = (id) => nomeDe(id).split(' ')[0];
  const ehAdmin = () => !!(S.perfil && S.perfil.aprovado && S.perfil.papel === 'admin');
  const canalDe = (id) => S.canais.find((c) => c.id === id);
  const vazio = (txt) => `<p class="vazio">${esc(txt)}</p>`;
  // só links http(s): "javascript:" e afins viram texto
  const linkSeguro = (u) => { const s = String(u || '').trim(); return /^https?:\/\/\S+$/i.test(s) ? s : ''; };

  // ------------------------------------------------------------------ menções (@nome)
  const MAX_MENCOES = 30;
  const normaliza = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const citaMe = (m) => !!(S.eu && Array.isArray(m.mencoes) && m.mencoes.includes(S.eu.id));
  const mencionaveis = () => S.perfis.filter((p) => p.aprovado && p.id !== S.eu.id);

  /** Quem foi citado no texto: "@Nome Completo" ou "@Primeiro" (quando só uma pessoa tem esse primeiro nome). */
  function mencoesDoTexto(texto) {
    let t = normaliza(texto);
    const ids = new Set();
    const achar = (nome, id) => {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}_@])@${escRe(nome)}(?![\\p{L}\\p{N}_])`, 'gu');
      t = t.replace(re, (tudo, antes) => { ids.add(id); return antes + ' '.repeat(tudo.length - antes.length); });
    };
    const membros = mencionaveis();
    membros.map((p) => [normaliza(p.nome), p.id]).filter(([n]) => n)
      .sort((a, b) => b[0].length - a[0].length).forEach(([n, id]) => achar(n, id)); // nome mais longo primeiro: "Ana Paula" antes de "Ana"
    const porPrimeiro = {};
    membros.forEach((p) => { const pn = normaliza(p.nome).split(' ')[0]; if (pn) (porPrimeiro[pn] = porPrimeiro[pn] || []).push(p.id); });
    Object.entries(porPrimeiro).forEach(([pn, lista]) => { if (lista.length === 1) achar(pn, lista[0]); });
    return [...ids].slice(0, MAX_MENCOES);
  }

  /** Texto da mensagem com links e as menções destacadas. */
  function textoMsg(m) {
    const html = linkify(m.texto);
    const ids = Array.isArray(m.mencoes) ? m.mencoes : [];
    if (!ids.length) return html;
    const nomes = new Set();
    ids.forEach((id) => { const p = perfilDe(id); if (p && p.nome) { nomes.add(esc(p.nome)); nomes.add(esc(p.nome.split(' ')[0])); } });
    const alts = [...nomes].filter(Boolean).sort((a, b) => b.length - a.length).map(escRe);
    if (!alts.length) return html;
    const re = new RegExp(`(^|[\\s(>])@(${alts.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
    return html.replace(re, (_, antes, nome) => `${antes}<span class="mencao">@${nome}</span>`);
  }

  function avatar(id) {
    const p = perfilDe(id);
    return `<span class="av ${id === (S.eu && S.eu.id) ? 'eu' : ''}" aria-hidden="true">${esc(iniciais(p ? p.nome : '?'))}</span>`;
  }

  let timerToast;
  function toast(txt, tipo = '') {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.textContent = txt;
    el.className = `mostrar ${tipo}`;
    clearTimeout(timerToast);
    timerToast = setTimeout(() => { el.className = ''; }, 3200);
  }

  async function tentar(fn, ok) {
    try {
      const r = await fn();
      if (ok) toast(ok);
      return r;
    } catch (e) {
      toast(O.traduzErro(e).message, 'erro');
      return undefined;
    }
  }

  async function notificar(titulo, corpo, tag) {
    try {
      if (document.visibilityState === 'visible' || S.push.ativo) return; // com push ativo, a notificação vem pelo servidor
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      const op = { body: corpo, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag };
      if (reg) await reg.showNotification(titulo, op); else new Notification(titulo, op);
    } catch (_) { /* navegador sem suporte */ }
  }

  function abrirFolha(html, aoMontar) {
    const f = $('#folha');
    const fundo = $('#folha-fundo');
    f.innerHTML = `<div class="puxador"></div>${html}`;
    f.hidden = false; fundo.hidden = false;
    requestAnimationFrame(() => { f.classList.add('aberta'); fundo.classList.add('aberto'); });
    $$('[data-fechar]', f).forEach((b) => { b.onclick = fecharFolha; });
    if (aoMontar) aoMontar(f);
  }
  function fecharFolha() {
    const f = $('#folha');
    const fundo = $('#folha-fundo');
    if (!f) return;
    f.classList.remove('aberta'); fundo.classList.remove('aberto');
    setTimeout(() => { f.hidden = true; fundo.hidden = true; f.innerHTML = ''; }, 180);
  }


  // diálogos próprios (alguns navegadores e o visualizador bloqueiam confirm/prompt)
  function perguntar(texto, { ok = 'Confirmar', perigo = true, cancelar = true } = {}) {
    return new Promise((resolve) => {
      const d = document.createElement('div');
      d.className = 'dialogo-fundo';
      d.innerHTML = `<div class="dialogo" role="alertdialog" aria-modal="true"><p>${esc(texto)}</p>
        <div class="botoes">${cancelar ? '<button type="button" class="btn" data-r="0">Cancelar</button>' : ''}
        <button type="button" class="btn ${perigo ? 'perigo' : 'primario'}" data-r="1">${esc(ok)}</button></div></div>`;
      document.body.appendChild(d);
      const fim = (v) => { d.remove(); resolve(v); };
      d.onclick = (e) => {
        const b = e.target.closest('[data-r]');
        if (b) fim(b.dataset.r === '1'); else if (e.target === d) fim(false);
      };
      $('[data-r="1"]', d).focus();
    });
  }
  function pedirTexto(rotulo, tipo = 'text') {
    return new Promise((resolve) => {
      const d = document.createElement('div');
      d.className = 'dialogo-fundo';
      d.innerHTML = `<form class="dialogo form"><label>${esc(rotulo)}<input name="v" type="${esc(tipo)}" required></label>
        <div class="botoes"><button type="button" class="btn" data-r="0">Cancelar</button><button class="btn primario">OK</button></div></form>`;
      document.body.appendChild(d);
      const fim = (v) => { d.remove(); resolve(v); };
      $('form', d).onsubmit = (e) => { e.preventDefault(); fim($('input', d).value); };
      d.onclick = (e) => { if (e.target.closest('[data-r="0"]') || e.target === d) fim(null); };
      $('input', d).focus();
    });
  }

  function opcoesPerfis(sel, vazioTxt = 'Ninguém') {
    const aprovados = S.perfis.filter((p) => p.aprovado).sort((a, b) => a.nome.localeCompare(b.nome));
    return `<option value="">${esc(vazioTxt)}</option>` + aprovados.map((p) =>
      `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');
  }
  const opcoesAreas = (sel, comVazio) => (comVazio ? '<option value="">Todas as áreas</option>' : '') +
    CFG.AREAS.map((a) => `<option ${a === sel ? 'selected' : ''}>${esc(a)}</option>`).join('');

  function aplicarEvento(lista, ev, mesmo = (a, b) => a.id === b.id) {
    if (ev.tipo === 'INSERT' || ev.tipo === 'UPDATE') {
      const i = lista.findIndex((x) => mesmo(x, ev.novo));
      if (i >= 0) lista[i] = ev.novo; else lista.push(ev.novo);
    } else if (ev.tipo === 'DELETE') {
      const i = lista.findIndex((x) => mesmo(x, ev.antigo));
      if (i >= 0) lista.splice(i, 1);
    }
  }
  const mesmaPresenca = (a, b) => a.reuniao_id === b.reuniao_id && a.membro_id === b.membro_id;
  // #geral sempre primeiro; o resto em ordem alfabética
  const ordemCanais = (a, b) => (a.nome === 'geral' ? -1 : b.nome === 'geral' ? 1 : a.nome.localeCompare(b.nome));

  // ------------------------------------------------------------------ início e sessão
  // Do ACENTO saem os outros tons: fundo claro, versão escura legível como texto (contraste >= 5:1 no branco)
  // e a cor de texto sobre o acento (tinta ou branco, o que tiver mais contraste).
  function tonsDoAcento(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    const cor = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const mistura = (c, alvo, t) => c.map((v, i) => Math.round(v + (alvo[i] - v) * t));
    const hexa = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    const branco = [255, 255, 255], tinta = [22, 22, 22];
    let forte = cor;
    for (let t = 0.02; contraste(forte, branco) < 5 && t <= 1; t += 0.02) forte = mistura(cor, [0, 0, 0], t);
    return { tint: hexa(mistura(cor, branco, 0.88)), forte: hexa(forte), sobre: contraste(tinta, cor) >= contraste(branco, cor) ? '#161616' : '#ffffff' };
  }

  function aplicarTema() {
    const r = document.documentElement.style;
    const tons = tonsDoAcento(CFG.ACENTO);
    if (tons) {
      r.setProperty('--acc', CFG.ACENTO);
      r.setProperty('--acc-tint', tons.tint); r.setProperty('--acc-forte', tons.forte); r.setProperty('--sobre-acc', tons.sobre);
    }
    if (CFG.TINTA) r.setProperty('--ink', CFG.TINTA);
    document.title = CFG.NOME;
  }

  function registrarSW() {
    if (CFG.SEM_SW || !('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  async function iniciar() {
    aplicarTema();
    // link de "esqueci a senha" chega com type=recovery (o Supabase limpa a URL depois)
    S.recuperando = /type=recovery/.test(location.hash + location.search);
    try {
      db = O.criarDB(CFG);
    } catch (e) {
      app().innerHTML = `<div class="ohm-entrada"><p>${esc(e.message)}</p></div>`;
      return;
    }
    O.db = db; // acessível para testes
    registrarSW();
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.instalar = e; });
    let ocultoDesde = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { ocultoDesde = Date.now(); return; }
      if (S.aba === 'chat' && S.canal) marcarLido(S.canal);
      // no celular o app "dorme" em segundo plano e perde eventos do tempo real: ao voltar, busca o que mudou
      if (ocultoDesde && Date.now() - ocultoDesde > 30e3) ressincronizar();
      ocultoDesde = 0;
    });
    window.addEventListener('online', () => ressincronizar());
    window.addEventListener('hashchange', () => { if (abrirRota(location.hash)) limparRota(); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.tipo === 'abrir') abrirRota(e.data.url);
      });
    }
    // o Supabase pede para não chamar o banco dentro deste callback: por isso o setTimeout
    db.aoMudarSessao((u, ev) => setTimeout(() => {
      if (ev === 'PASSWORD_RECOVERY') { S.recuperando = true; telaNovaSenha(); return; }
      if (ev === 'SIGNED_OUT') { limpar(); telaLogin(); return; }
      if (u && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') && (!S.eu || S.eu.id !== u.id)) entrar(u);
    }, 0));
    const u = await db.sessao();
    if (u && !S.eu) await entrar(u);
    else if (!u) telaLogin();
  }

  function limpar() {
    pararOuvintes();
    Object.assign(S, { eu: null, perfil: null, perfis: [], canais: [], msgs: {}, leituras: {}, naoLidas: {},
      tarefas: [], metas: [], reunioes: [], presencas: [], avisos: [], lidos: new Set(), canal: null, aba: 'chat', temMais: {} });
    atualizarBadges();
  }

  async function entrar(u) {
    if (S.entrando) return S.entrando;
    S.entrando = (async () => {
      S.eu = u;
      if (S.recuperando) { telaNovaSenha(); return; }
      const perfis = await tentar(() => db.listar('perfis', { order: 'nome' }));
      S.perfis = perfis || [];
      S.perfil = S.perfis.find((p) => p.id === u.id) || null;
      if (!S.perfil || !S.perfil.aprovado) { telaAguardando(); return; }
      await carregarTudo();
      montarApp();
      ouvirTudo();
      if (abrirRota(location.hash)) limparRota();
      prepararPush().catch(() => {}); // renova a inscrição deste aparelho, sem pedir nada
    })();
    try { await S.entrando; } finally { S.entrando = null; }
  }

  async function carregarTudo({ silencioso = false } = {}) {
    const desde = new Date(Date.now() - 30 * 864e5).toISOString();
    let r;
    try {
      r = await Promise.all([
        db.listar('canais', { order: 'nome' }),
        db.listar('mensagens', { gte: { criado_em: desde }, order: 'criado_em', asc: false, limit: 1500 }),
        db.listar('leituras', { eq: { membro_id: S.eu.id } }),
        db.listar('metas', { order: 'criado_em' }),
        db.listar('tarefas', { order: 'criado_em', asc: false }),
        db.listar('reunioes', { order: 'inicio' }),
        db.listar('presencas'),
        db.listar('avisos', { order: 'criado_em', asc: false, limit: 200 }),
        db.listar('avisos_lidos', { eq: { membro_id: S.eu.id } }),
      ]);
    } catch (e) {
      if (silencioso) throw e;
      toast(O.traduzErro(e).message, 'erro');
      r = [[], [], [], [], [], [], [], [], []];
    }
    const [canais, msgs, leit, metas, tarefas, reunioes, pres, avisos, lidos] = r;
    Object.assign(S, { canais: canais.sort(ordemCanais), metas, tarefas, reunioes, presencas: pres, avisos });
    S.lidos = new Set(lidos.map((l) => l.aviso_id));
    S.leituras = Object.fromEntries(leit.map((l) => [l.canal_id, l.lido_em]));
    S.msgs = {};
    msgs.slice().reverse().forEach((m) => (S.msgs[m.canal_id] = S.msgs[m.canal_id] || []).push(m));
    recalcularNaoLidas();
  }

  async function ressincronizar() {
    if (!S.eu || !S.perfil || !S.perfil.aprovado || S.sincronizando || !$('#tela')) return;
    S.sincronizando = true;
    try {
      const perfis = await db.listar('perfis', { order: 'nome' });
      S.perfis = perfis;
      S.perfil = perfis.find((p) => p.id === S.eu.id) || null;
      if (!S.perfil || !S.perfil.aprovado) { pararOuvintes(); telaAguardando(); return; }
      await carregarTudo({ silencioso: true });
      ouvirTudo();
      if (S.aba === 'chat' && S.canal) { await atualizarCanal(S.canal); renderMensagens(false); } // não apaga o que está sendo digitado
      else render();
      atualizarBadges();
    } catch (_) { /* sem rede: tenta de novo na próxima volta */ } finally { S.sincronizando = false; }
  }

  // ------------------------------------------------------------------ rotas (links de notificação: #avisos, #chat/3…)
  function abrirRota(url) {
    let hash = '';
    try { hash = new URL(String(url || ''), location.href).hash; } catch (_) { return false; }
    const m = /^#(chat|tarefas|reunioes|avisos|equipe)(?:\/(\d+))?$/.exec(hash);
    if (!m || !S.eu || !$('#tela')) return false;
    const f = $('#folha');
    if (f && !f.hidden) fecharFolha();
    if (m[1] === 'chat' && m[2] && canalDe(Number(m[2]))) { irPara('chat'); abrirCanal(Number(m[2])); } else irPara(m[1]);
    return true;
  }
  function limparRota() { history.replaceState(null, '', location.pathname + location.search); }

  // ------------------------------------------------------------------ notificações push (app fechado)
  const temPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  function bytesDeB64(t) {
    const s = String(t).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }
  function mesmaChave(sub, chave) {
    try {
      const atual = sub.options && sub.options.applicationServerKey;
      if (!atual) return true; // navegador não informa: mantém
      const a = new Uint8Array(atual);
      const b = bytesDeB64(chave);
      return a.length === b.length && a.every((x, i) => x === b[i]);
    } catch (_) { return true; }
  }
  /** Liga as notificações neste aparelho. pedir=true só a partir de um toque (exigência do iPhone). */
  async function prepararPush({ pedir = false } = {}) {
    if (db.modo !== 'supabase' || !temPush()) return 'indisponivel';
    let perm = Notification.permission;
    if (perm === 'default' && pedir) perm = await Notification.requestPermission();
    if (perm !== 'granted') return perm;
    const reg = await Promise.race([navigator.serviceWorker.ready,
      new Promise((_, falha) => setTimeout(() => falha(new Error('O app ainda está carregando. Tente de novo.')), 10000))]);
    let chave = null;
    try { chave = localStorage.getItem('ohmega-push-chave'); } catch (_) { /* sem armazenamento */ }
    let sub = await reg.pushManager.getSubscription();
    if (!chave || pedir || (sub && !mesmaChave(sub, chave))) {
      chave = await db.chavePush();
      if (!chave) return 'indisponivel';
      try { localStorage.setItem('ohmega-push-chave', chave); } catch (_) { /* sem armazenamento */ }
    }
    if (sub && !mesmaChave(sub, chave)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDeB64(chave) });
    await db.registrarPush(sub);
    S.push = { ativo: true, endpoint: sub.endpoint };
    if (S.aba === 'equipe' && $('#tela')) render();
    return 'ativo';
  }
  async function desligarPushAparelho() {
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      const sub = reg && reg.pushManager ? await reg.pushManager.getSubscription() : null;
      if (sub) { await db.removerPush(sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    } catch (_) { /* nada */ }
    S.push = { ativo: false };
  }
  // ao sair, o aparelho deixa de receber as notificações desta conta
  async function sairDoApp() { await desligarPushAparelho(); db.sair(); }

  function recalcularNaoLidas() {
    S.naoLidas = {};
    S.mencoes = {};
    const base0 = (S.perfil && S.perfil.criado_em) || new Date(0).toISOString();
    for (const c of S.canais) {
      const base = S.leituras[c.id] || base0;
      const novas = (S.msgs[c.id] || []).filter((m) => m.autor_id !== S.eu.id && m.criado_em > base);
      S.naoLidas[c.id] = novas.length;
      S.mencoes[c.id] = novas.filter(citaMe).length;
    }
  }

  // ------------------------------------------------------------------ tempo real
  function pararOuvintes() { S.desligar.forEach((f) => { try { f(); } catch (_) { /* nada */ } }); S.desligar = []; }

  function ouvirTudo() {
    pararOuvintes();
    const re = (aba) => () => { if (S.aba === aba) render(); };
    S.desligar.push(db.ouvir('mensagens', aoMudarMensagem));
    S.desligar.push(db.ouvir('tarefas', (ev) => { aplicarEvento(S.tarefas, ev); re('tarefas')(); }));
    S.desligar.push(db.ouvir('metas', (ev) => { aplicarEvento(S.metas, ev); re('tarefas')(); }));
    S.desligar.push(db.ouvir('reunioes', (ev) => { aplicarEvento(S.reunioes, ev); re('reunioes')(); }));
    S.desligar.push(db.ouvir('presencas', (ev) => { aplicarEvento(S.presencas, ev, mesmaPresenca); re('reunioes')(); }));
    S.desligar.push(db.ouvir('canais', (ev) => { aplicarEvento(S.canais, ev); S.canais.sort(ordemCanais); re('chat')(); }));
    S.desligar.push(db.ouvir('avisos', (ev) => {
      aplicarEvento(S.avisos, ev);
      S.avisos.sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
      if (ev.tipo === 'INSERT' && ev.novo.autor_id !== S.eu.id) {
        toast(`${ev.novo.urgente ? 'URGENTE · ' : 'Aviso · '}${ev.novo.titulo}`, ev.novo.urgente ? 'urgente' : '');
        notificar(ev.novo.urgente ? 'Aviso urgente' : 'Novo aviso', ev.novo.titulo, `aviso-${ev.novo.id}`);
      }
      atualizarBadges(); re('avisos')();
    }));
    S.desligar.push(db.ouvir('perfis', (ev) => {
      aplicarEvento(S.perfis, ev);
      const meu = S.perfis.find((p) => p.id === S.eu.id);
      if (meu) S.perfil = meu;
      if (!meu || !meu.aprovado) { pararOuvintes(); telaAguardando(); return; }
      atualizarBadges(); re('equipe')();
    }));
  }

  function aoMudarMensagem(ev) {
    if (ev.tipo === 'INSERT') {
      const m = ev.novo;
      const lista = (S.msgs[m.canal_id] = S.msgs[m.canal_id] || []);
      if (lista.some((x) => x.id === m.id)) return;
      lista.push(m);
      const aberto = S.aba === 'chat' && S.canal === m.canal_id;
      if (aberto) {
        renderMensagens(m.autor_id === S.eu.id);
        if (document.visibilityState === 'visible') marcarLido(m.canal_id);
      } else if (m.autor_id !== S.eu.id) {
        S.naoLidas[m.canal_id] = (S.naoLidas[m.canal_id] || 0) + 1;
        const c = canalDe(m.canal_id);
        const nomeC = `#${c ? c.nome : 'canal'}`;
        const curto = m.texto.length > 70 ? m.texto.slice(0, 70) + '…' : m.texto;
        if (citaMe(m)) {
          S.mencoes[m.canal_id] = (S.mencoes[m.canal_id] || 0) + 1;
          toast(`${primeiroNome(m.autor_id)} mencionou você em ${nomeC}: ${curto}`);
          notificar(`${primeiroNome(m.autor_id)} mencionou você · ${nomeC}`, m.texto.slice(0, 120), `mencao-${m.id}`);
        } else {
          toast(`${nomeC} · ${primeiroNome(m.autor_id)}: ${curto}`);
          notificar(nomeC, `${primeiroNome(m.autor_id)}: ${m.texto.slice(0, 120)}`, `chat-${m.canal_id}`);
        }
        if (S.aba === 'chat' && !S.canal) render();
      }
      atualizarBadges();
    } else if (ev.tipo === 'DELETE') {
      for (const k of Object.keys(S.msgs)) S.msgs[k] = S.msgs[k].filter((x) => x.id !== ev.antigo.id);
      if (S.aba === 'chat' && S.canal) renderMensagens(false);
    }
  }

  function atualizarBadges() {
    const chat = Object.values(S.naoLidas).reduce((a, b) => a + b, 0);
    const avisos = S.avisos.filter((a) => !S.lidos.has(a.id) && a.autor_id !== (S.eu && S.eu.id)).length;
    const pend = ehAdmin() ? S.perfis.filter((p) => !p.aprovado).length : 0;
    const pinta = (id, n) => { const b = $(`#b-${id}`); if (b) { b.textContent = n > 99 ? '99+' : n; b.hidden = !n; } };
    pinta('chat', chat); pinta('avisos', avisos); pinta('equipe', pend);
    const total = chat + avisos;
    document.title = total ? `(${total}) ${CFG.NOME}` : CFG.NOME;
    try { if (navigator.setAppBadge) (total ? navigator.setAppBadge(total) : navigator.clearAppBadge()); } catch (_) { /* sem suporte */ }
  }

  // ------------------------------------------------------------------ telas de acesso
  function marcaAuth(sub) {
    if (CFG.MARCA) {
      return `<div class="ohm-entrada-marca"><img src="${esc(CFG.LOGO)}" alt="" class="logo-g"><img src="${esc(CFG.MARCA)}" alt="" class="marca-g">
        <h1 class="sr">${esc(CFG.NOME)}</h1><div class="kick">${esc(CFG.NOME)} · ${esc(sub)}</div></div>`;
    }
    return `<div class="ohm-entrada-marca"><img src="${esc(CFG.LOGO)}" alt="" class="logo-g">
      <div class="kick">${esc(sub)}</div><h1>${esc(CFG.NOME)}</h1></div>`;
  }

  function telaLogin(modo = 'entrar') {
    const demo = db.modo === 'demo';
    const criar = modo === 'criar';
    app().innerHTML = `<div class="ohm-entrada">
      ${marcaAuth('App da equipe')}
      ${demo ? '<div class="faixa-demo">Demonstração: entre com qualquer e-mail e senha. Nada é salvo.</div>' : ''}
      <div class="seg" role="tablist">
        <button type="button" data-m="entrar" class="${criar ? '' : 'ativo'}">Entrar</button>
        <button type="button" data-m="criar" class="${criar ? 'ativo' : ''}">Criar conta</button>
      </div>
      <form id="f-auth" class="form" novalidate>
        ${criar ? `<label>Nome<input name="nome" required maxlength="60" autocomplete="name"></label>
        <label>Área<select name="area">${opcoesAreas('Elétrica')}</select></label>` : ''}
        <label>E-mail<input name="email" type="email" required autocomplete="email" inputmode="email"></label>
        <label>Senha<input name="senha" type="password" required minlength="8" autocomplete="${criar ? 'new-password' : 'current-password'}"></label>
        ${criar ? '<label>Repita a senha<input name="senha2" type="password" required minlength="8" autocomplete="new-password"></label>' : ''}
        <button class="btn primario" type="submit">${criar ? 'Criar conta' : 'Entrar'}</button>
      </form>
      ${criar ? '<p class="nota">Depois do cadastro, um admin da equipe aprova seu acesso.</p>' : '<button class="link" id="esqueci" type="button">Esqueci minha senha</button>'}
    </div>`;
    $$('.seg button').forEach((b) => { b.onclick = () => telaLogin(b.dataset.m); });
    const esq = $('#esqueci');
    if (esq) esq.onclick = esqueciSenha;
    $('#f-auth').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      const botao = $('button[type=submit]', e.target);
      if (!d.email || !d.senha) return toast('Preencha e-mail e senha.', 'erro');
      if (criar) {
        if (!d.nome || !d.nome.trim()) return toast('Preencha seu nome.', 'erro');
        if (d.senha.length < 8) return toast('A senha precisa ter pelo menos 8 caracteres.', 'erro');
        if (d.senha !== d.senha2) return toast('As senhas não conferem.', 'erro');
      }
      botao.disabled = true;
      try {
        if (criar) {
          const r = await db.cadastrar({ nome: d.nome.trim(), area: d.area, email: d.email.trim(), senha: d.senha });
          if (r && r.precisaConfirmar) {
            app().innerHTML = `<div class="ohm-entrada">${marcaAuth('Quase lá')}<p>Enviamos um link de confirmação para <b>${esc(d.email)}</b>. Confirme e depois entre.</p>
              <button class="btn" id="voltar">Voltar para entrar</button></div>`;
            $('#voltar').onclick = () => telaLogin('entrar');
          }
        } else {
          await db.entrar(d.email.trim(), d.senha);
        }
      } catch (err) {
        toast(O.traduzErro(err).message, 'erro');
      } finally {
        botao.disabled = false;
      }
    };
  }

  async function esqueciSenha() {
    if (!(CFG.RESET_POR_EMAIL && db.modo === 'supabase')) {
      await perguntar('Peça para um admin da equipe redefinir sua senha: no app, aba Equipe › seu nome › Redefinir senha. '
        + 'Você recebe uma senha provisória e depois troca em Equipe › Trocar senha.', { ok: 'Entendi', perigo: false, cancelar: false });
      return;
    }
    const email = ((await pedirTexto('Seu e-mail de cadastro:', 'email')) || '').trim();
    if (!email) return;
    if (db.modo === 'demo') return toast('Na demonstração não há e-mail. Entre com qualquer senha.');
    await tentar(() => db.pedirNovaSenha(email), 'Se o e-mail existir, chega um link para criar nova senha.');
  }

  function telaNovaSenha() {
    app().innerHTML = `<div class="ohm-entrada">${marcaAuth('Nova senha')}
      <form id="f-senha" class="form"><label>Nova senha<input name="s1" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Repita<input name="s2" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primario">Salvar senha</button></form></div>`;
    $('#f-senha').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      if (d.s1.length < 8 || d.s1 !== d.s2) return toast('Senhas diferentes ou com menos de 8 caracteres.', 'erro');
      const ok = await tentar(() => db.trocarSenha(d.s1).then(() => true), 'Senha alterada.');
      if (ok) {
        S.recuperando = false;
        history.replaceState(null, '', location.pathname);
        const u = await db.sessao();
        if (u) { S.eu = null; entrar(u); } else telaLogin();
      }
    };
  }

  function telaAguardando() {
    const nome = S.perfil ? S.perfil.nome.split(' ')[0] : '';
    app().innerHTML = `<div class="ohm-entrada">${marcaAuth('Cadastro recebido')}
      <p class="grande">Olá${nome ? ', ' + esc(nome) : ''}! Um admin da equipe precisa aprovar seu acesso.</p>
      <p class="nota">Avise no grupo da equipe. Esta tela abre o app sozinha quando você for aprovado(a).</p>
      <button class="btn" id="recheck">Verificar de novo</button>
      <button class="link" id="sair">Sair</button></div>`;
    $('#recheck').onclick = () => { const u = S.eu; S.eu = null; entrar(u); };
    $('#sair').onclick = () => sairDoApp();
    pararOuvintes();
    S.desligar.push(db.ouvir('perfis', (ev) => {
      if (ev.novo && S.eu && ev.novo.id === S.eu.id && ev.novo.aprovado) { const u = S.eu; S.eu = null; entrar(u); }
    }));
  }

  // ------------------------------------------------------------------ estrutura principal
  function montarApp() {
    app().innerHTML = `
      <header class="topo">
        <div class="marca"><img src="${esc(CFG.LOGO)}" alt="" class="logo"><div><div class="kick">${esc(CFG.NOME)}</div><h1 id="titulo"></h1></div></div>
        <div id="acao-topo"></div>
      </header>
      ${db.modo === 'demo' ? '<div class="faixa-demo">Demonstração — pessoas e dados fictícios; nada é salvo.</div>' : ''}
      <main id="tela"></main>
      <nav class="abas">${ABAS.map(([k, n]) => `<button data-aba="${k}" aria-label="${n}">${ICONE[k]}<span>${n}</span><b class="badge" id="b-${k}" hidden></b></button>`).join('')}</nav>
      <div id="folha-fundo" class="folha-fundo" hidden></div>
      <section id="folha" class="folha" role="dialog" aria-modal="true" hidden></section>`;
    $$('.abas button').forEach((b) => { b.onclick = () => irPara(b.dataset.aba); });
    $('#folha-fundo').onclick = fecharFolha;
    irPara(S.aba);
  }

  function irPara(aba) {
    S.aba = aba;
    if (aba !== 'chat') S.canal = null;
    $$('.abas button').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === aba));
    render();
    atualizarBadges();
  }

  function render() {
    const tela = $('#tela');
    if (!tela) return;
    tela.className = '';
    ({ chat: renderChat, tarefas: renderTarefas, reunioes: renderReunioes, avisos: renderAvisos, equipe: renderEquipe })[S.aba]();
  }
  const titulo = (t) => { const h = $('#titulo'); if (h) h.textContent = t; };
  function acaoTopo(rotulo, fn) {
    const a = $('#acao-topo');
    if (!a) return;
    a.innerHTML = rotulo ? `<button class="btn pequeno primario" id="btn-topo">${esc(rotulo)}</button>` : '';
    if (rotulo) $('#btn-topo').onclick = fn;
  }

  // ------------------------------------------------------------------ chat
  function ultimaMsg(cid) { const l = S.msgs[cid] || []; return l[l.length - 1]; }

  function renderChat() {
    if (S.canal) return renderCanal();
    titulo('Chat');
    acaoTopo(ehAdmin() ? '+ Canal' : null, formCanal);
    const itens = S.canais.map((c) => {
      const u = ultimaMsg(c.id);
      const n = S.naoLidas[c.id] || 0;
      return `<button class="linha canal ${n ? 'tem-novas' : ''}" data-c="${c.id}">
        <span class="hash">#</span>
        <span class="corpo"><span class="l1"><b>${esc(c.nome)}</b><span class="hora">${u ? esc(quando(u.criado_em)) : ''}</span></span>
        <span class="l2">${u ? esc(`${primeiroNome(u.autor_id)}: ${u.texto}`) : esc(c.descricao || 'Sem mensagens ainda')}</span></span>
        ${S.mencoes[c.id] ? '<span class="contador cita" title="Menção a você">@</span>' : ''}${n ? `<span class="contador">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
    }).join('');
    $('#tela').innerHTML = `<div class="lista">${itens || vazio('Nenhum canal ainda.')}</div>`;
    $$('.canal').forEach((b) => { b.onclick = () => abrirCanal(Number(b.dataset.c)); });
  }

  const POR_PAGINA = 200;
  function juntarMsgs(id, novas) {
    const mapa = new Map((S.msgs[id] || []).map((m) => [m.id, m]));
    novas.forEach((m) => mapa.set(m.id, m));
    S.msgs[id] = Array.from(mapa.values()).sort((a, b) => (a.criado_em > b.criado_em ? 1 : -1));
  }
  async function atualizarCanal(id) {
    const ult = await db.listar('mensagens', { eq: { canal_id: id }, order: 'criado_em', asc: false, limit: POR_PAGINA });
    juntarMsgs(id, ult);
    if (S.temMais[id] === undefined) S.temMais[id] = ult.length >= POR_PAGINA;
  }
  async function abrirCanal(id) {
    S.canal = id;
    renderCanal();
    const ok = await tentar(() => atualizarCanal(id).then(() => true));
    if (ok && S.canal === id) renderMensagens(true);
    marcarLido(id);
  }
  async function carregarAnteriores() {
    const id = S.canal;
    const lista = S.msgs[id] || [];
    if (!lista.length) return;
    const box = $('#msgs');
    const doFim = box ? box.scrollHeight - box.scrollTop : 0;
    const velhas = await tentar(() => db.listar('mensagens', { eq: { canal_id: id }, lt: { criado_em: lista[0].criado_em }, order: 'criado_em', asc: false, limit: 100 }));
    if (!velhas || S.canal !== id) return;
    S.temMais[id] = velhas.length >= 100;
    juntarMsgs(id, velhas);
    renderMensagens(false);
    const b = $('#msgs');
    if (b) b.scrollTop = b.scrollHeight - doFim; // mantém a mensagem que estava na tela
  }

  function renderCanal() {
    const c = canalDe(S.canal);
    if (!c) { S.canal = null; return renderChat(); }
    titulo(`#${c.nome}`);
    acaoTopo(ehAdmin() ? 'Editar' : null, () => formCanal(c));
    const tela = $('#tela');
    tela.className = 'modo-canal';
    tela.innerHTML = `
      <div class="canal-topo"><button class="voltar" aria-label="Voltar para os canais">‹ Canais</button><span class="desc">${esc(c.descricao || '')}</span></div>
      <div class="msgs" id="msgs"></div>
      <form class="compor" id="compor">
        <div class="sugestoes" id="sugestoes" role="listbox" aria-label="Mencionar alguém" hidden></div>
        <textarea rows="1" maxlength="4000" placeholder="Mensagem para #${esc(c.nome)} · @ para mencionar" aria-label="Mensagem"></textarea>
        <button class="enviar" aria-label="Enviar"><svg viewBox="0 0 24 24"><path d="M3 20l18-8L3 4l2 8z"/></svg></button>
      </form>`;
    $('.voltar', tela).onclick = () => { S.canal = null; render(); };
    const ta = $('textarea', tela);
    const ajusta = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
    // sugestões ao digitar "@"
    const caixa = $('#sugestoes', tela);
    let sug = { lista: [], i: 0, ini: 0 };
    const fecharSug = () => { caixa.hidden = true; sug.lista = []; ta.removeAttribute('aria-activedescendant'); };
    const pintarSug = () => {
      caixa.innerHTML = sug.lista.map((p, k) => `<button type="button" role="option" id="sug-${k}" class="sug ${k === sug.i ? 'ativo' : ''}" data-k="${k}" aria-selected="${k === sug.i}">
        ${avatar(p.id)}<span class="corpo"><b>${esc(p.nome)}</b><span class="l2">${esc(p.area)}</span></span></button>`).join('');
      ta.setAttribute('aria-activedescendant', `sug-${sug.i}`);
    };
    const abrirSug = () => {
      const ate = ta.selectionStart;
      if (ate !== ta.selectionEnd) return fecharSug();
      const mm = /(^|\s)@([\p{L}\p{N}._-]{0,30})$/u.exec(ta.value.slice(0, ate));
      if (!mm) return fecharSug();
      const termo = normaliza(mm[2]);
      const lista = mencionaveis()
        .map((p) => ({ p, n: normaliza(p.nome) }))
        .filter(({ n }) => !termo || n.startsWith(termo) || n.split(' ').some((x) => x.startsWith(termo)))
        .sort((a, b) => (b.n.startsWith(termo) - a.n.startsWith(termo)) || a.n.localeCompare(b.n))
        .slice(0, 6).map((x) => x.p);
      if (!lista.length) return fecharSug();
      sug = { lista, i: 0, ini: ate - mm[2].length - 1 };
      pintarSug();
      caixa.hidden = false;
    };
    const escolher = (k) => {
      const p = sug.lista[k];
      if (!p) return;
      const rotulo = `@${p.nome} `;
      const fim = ta.selectionStart;
      ta.value = ta.value.slice(0, sug.ini) + rotulo + ta.value.slice(fim);
      const pos = sug.ini + rotulo.length;
      ta.setSelectionRange(pos, pos);
      fecharSug(); ajusta(); ta.focus();
    };
    let tocouSug = 0;
    caixa.onpointerdown = (e) => { e.preventDefault(); tocouSug = Date.now(); }; // não tira o foco do campo
    caixa.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) escolher(Number(b.dataset.k)); };
    ta.oninput = () => { ajusta(); abrirSug(); };
    // fecha só se o foco saiu mesmo do campo (e não foi um toque na própria lista)
    ta.onblur = () => setTimeout(() => { if (document.activeElement !== ta && Date.now() - tocouSug > 600) fecharSug(); }, 150);
    ta.onfocus = () => abrirSug(); // voltou ao campo (ou ao app) com um @ pela metade: mostra de novo
    ta.onkeydown = (e) => {
      if (!caixa.hidden && sug.lista.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          sug.i = (sug.i + (e.key === 'ArrowDown' ? 1 : -1) + sug.lista.length) % sug.lista.length;
          return pintarSug();
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return escolher(sug.i); }
        if (e.key === 'Escape') { e.preventDefault(); return fecharSug(); }
      }
      const toque = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (e.key === 'Enter' && !e.shiftKey && !toque) { e.preventDefault(); $('#compor').requestSubmit(); }
    };
    $('#compor').onsubmit = async (e) => {
      e.preventDefault();
      const texto = ta.value.trim();
      if (!texto) return;
      const canalId = S.canal;
      const mencoes = mencoesDoTexto(texto);
      ta.value = ''; ajusta(); fecharSug();
      const m = await tentar(() => db.inserir('mensagens', mencoes.length ? { canal_id: canalId, texto, mencoes } : { canal_id: canalId, texto }));
      if (m) { aoMudarMensagem({ tipo: 'INSERT', novo: m }); db.avisarPush('mensagem', m.id); }
      else ta.value = texto;
      ta.focus();
    };
    $('#msgs').onclick = async (e) => {
      const el = e.target.closest('.msg');
      if (!el || e.target.closest('a')) return;
      const id = Number(el.dataset.id);
      const m = (S.msgs[S.canal] || []).find((x) => x.id === id);
      if (!m || (m.autor_id !== S.eu.id && !ehAdmin())) return;
      if (await perguntar('Apagar esta mensagem?', { ok: 'Apagar' })) {
        tentar(async () => {
          await db.remover('mensagens', id);
          aoMudarMensagem({ tipo: 'DELETE', antigo: { id } });
        }, 'Mensagem apagada.');
      }
    };
    renderMensagens(true);
  }

  function renderMensagens(rolarFim) {
    const box = $('#msgs');
    if (!box) return;
    const lista = S.msgs[S.canal] || [];
    const pertoDoFim = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    let html = '';
    let diaAnt = '';
    let autorAnt = '';
    let tAnt = 0;
    for (const m of lista) {
      const dia = dataLocal(new Date(m.criado_em));
      if (dia !== diaAnt) { html += `<div class="dia"><span>${esc(fmtDia(m.criado_em))}</span></div>`; diaAnt = dia; autorAnt = ''; }
      const t = new Date(m.criado_em).getTime();
      const junta = m.autor_id === autorAnt && t - tAnt < 5 * 60e3;
      const minha = m.autor_id === S.eu.id;
      html += `<div class="msg ${minha ? 'minha' : ''} ${junta ? 'junta' : ''} ${!minha && citaMe(m) ? 'cita-eu' : ''}" data-id="${m.id}">
        ${junta ? '<span class="av-esp"></span>' : avatar(m.autor_id)}
        <div class="bolha">${junta ? '' : `<div class="quem"><b>${esc(nomeDe(m.autor_id))}</b><span>${fmtHora(m.criado_em)}</span></div>`}
        <div class="txt">${textoMsg(m)}</div></div></div>`;
      autorAnt = m.autor_id; tAnt = t;
    }
    const mais = S.temMais[S.canal] && lista.length ? '<button type="button" class="link mais-antigas" id="mais-antigas">Carregar mensagens anteriores</button>' : '';
    box.innerHTML = html ? mais + html : vazio('Nenhuma mensagem ainda. Comece a conversa!');
    const ma = $('#mais-antigas');
    if (ma) ma.onclick = carregarAnteriores;
    if (rolarFim || pertoDoFim) box.scrollTop = box.scrollHeight;
  }

  const salvarLeitura = {};
  function marcarLido(cid) {
    S.naoLidas[cid] = 0;
    S.mencoes[cid] = 0;
    const agora = new Date().toISOString();
    S.leituras[cid] = agora;
    atualizarBadges();
    clearTimeout(salvarLeitura[cid]);
    salvarLeitura[cid] = setTimeout(() => {
      db.upsert('leituras', { canal_id: cid, membro_id: S.eu.id, lido_em: agora }, 'canal_id,membro_id').catch(() => {});
    }, 800);
  }

  function formCanal(c) {
    const ed = !!(c && c.id);
    abrirFolha(`<h2>${ed ? 'Editar canal' : 'Novo canal'}</h2>
      <form class="form" id="f-canal">
        <label>Nome (sem #)<input name="nome" required maxlength="40" value="${esc(ed ? c.nome : '')}" placeholder="ex.: aerodinamica"></label>
        <label>Descrição<input name="descricao" maxlength="120" value="${esc(ed ? c.descricao || '' : '')}"></label>
        <div class="botoes">${ed ? '<button type="button" class="btn perigo" id="apagar">Apagar canal</button>' : ''}
        <button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div>
      </form>`, (f) => {
      $('#f-canal', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        d.nome = d.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
          .replace(/^#/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
        if (d.nome.length < 2) return toast('Nome do canal muito curto.', 'erro');
        const r = await tentar(() => (ed ? db.atualizar('canais', c.id, d) : db.inserir('canais', d)), 'Canal salvo.');
        if (r) { aplicarEvento(S.canais, { tipo: ed ? 'UPDATE' : 'INSERT', novo: r }); S.canais.sort(ordemCanais); fecharFolha(); render(); }
      };
      const ap = $('#apagar', f);
      if (ap) ap.onclick = async () => {
        if (!(await perguntar(`Apagar #${c.nome} e todas as mensagens dele?`, { ok: 'Apagar canal' }))) return;
        const ok = await tentar(() => db.remover('canais', c.id).then(() => true), 'Canal apagado.');
        if (ok) { aplicarEvento(S.canais, { tipo: 'DELETE', antigo: c }); S.canal = null; fecharFolha(); render(); }
      };
    });
  }

  // ------------------------------------------------------------------ tarefas e metas
  function renderTarefas() {
    titulo('Tarefas');
    acaoTopo('+ Tarefa', () => formTarefa());
    const minhas = S.filtro === 'minhas';
    const hoje = dataLocal();
    const lista = S.tarefas.filter((t) => (!minhas || t.responsavel_id === S.eu.id) && (!S.area || t.area === S.area));
    const g = { a_fazer: [], fazendo: [], feito: [] };
    lista.forEach((t) => (g[t.status] || g.a_fazer).push(t));
    const porPrazo = (a, b) => (a.prazo || '9999') < (b.prazo || '9999') ? -1 : (a.prazo || '9999') > (b.prazo || '9999') ? 1 : 0;
    g.a_fazer.sort(porPrazo); g.fazendo.sort(porPrazo);
    g.feito.sort((a, b) => (a.atualizado_em < b.atualizado_em ? 1 : -1));

    const metas = S.metas.map((m) => {
      const ts = S.tarefas.filter((t) => t.meta_id === m.id);
      const feitas = ts.filter((t) => t.status === 'feito').length;
      const pct = ts.length ? Math.round((100 * feitas) / ts.length) : 0;
      return `<button class="meta" data-m="${m.id}"><span class="l1"><b>${esc(m.titulo)}</b><span class="mono">${m.prazo ? 'até ' + esc(fmtPrazo(m.prazo)) : ''}</span></span>
        <span class="barra"><span style="width:${pct}%"></span></span><span class="l2 mono">${feitas}/${ts.length} tarefas · ${pct}%</span></button>`;
    }).join('');

    const card = (t) => {
      const atrasada = t.prazo && t.prazo < hoje && t.status !== 'feito';
      const meta = S.metas.find((m) => m.id === t.meta_id);
      return `<div class="tarefa ${t.status}" data-t="${t.id}">
        <button class="st-dot" data-avancar="${t.id}" aria-label="Avançar status (${STATUS[t.status]})"></button>
        <span class="corpo"><span class="tt">${esc(t.titulo)}</span>
        <span class="info">${t.responsavel_id ? avatar(t.responsavel_id) + esc(primeiroNome(t.responsavel_id)) : '<span class="sem">sem responsável</span>'}
        ${t.prazo ? `<span class="mono ${atrasada ? 'atraso' : ''}">${atrasada ? 'atrasada · ' : ''}${esc(fmtPrazo(t.prazo))}</span>` : ''}
        ${t.area ? `<span class="tag">${esc(t.area)}</span>` : ''}${meta ? `<span class="tag meta-tag">${esc(meta.titulo)}</span>` : ''}</span></span></div>`;
    };
    const secao = (k, itens, limite) => `<h3 class="sec">${STATUS[k]} <span class="mono">${itens.length}</span></h3>
      ${itens.slice(0, limite || itens.length).map(card).join('') || vazio('Nada aqui.')}`;

    $('#tela').innerHTML = `
      <section class="bloco"><div class="sec-cab"><h3 class="sec">Metas</h3><button class="link" id="nova-meta">+ Meta</button></div>
        ${metas || vazio('Nenhuma meta ainda.')}</section>
      <div class="filtros">
        <div class="seg pequeno"><button data-f="minhas" class="${minhas ? 'ativo' : ''}">Minhas</button><button data-f="todas" class="${minhas ? '' : 'ativo'}">Todas</button></div>
        <select id="f-area" aria-label="Área">${opcoesAreas(S.area, true)}</select>
      </div>
      ${secao('a_fazer', g.a_fazer)}${secao('fazendo', g.fazendo)}${secao('feito', g.feito, 15)}`;
    $$('.filtros .seg button').forEach((b) => { b.onclick = () => { S.filtro = b.dataset.f; render(); }; });
    $('#f-area').onchange = (e) => { S.area = e.target.value; render(); };
    $('#nova-meta').onclick = () => formMeta();
    $$('.meta').forEach((b) => { b.onclick = () => formMeta(S.metas.find((m) => m.id === Number(b.dataset.m))); });
    $$('.tarefa').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('[data-avancar]')) return;
        formTarefa(S.tarefas.find((t) => t.id === Number(el.dataset.t)));
      };
    });
    $$('[data-avancar]').forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        const t = S.tarefas.find((x) => x.id === Number(b.dataset.avancar));
        const prox = { a_fazer: 'fazendo', fazendo: 'feito', feito: 'a_fazer' }[t.status];
        const r = await tentar(() => db.atualizar('tarefas', t.id, { status: prox }), `${STATUS[prox]}: ${t.titulo}`);
        if (r) { aplicarEvento(S.tarefas, { tipo: 'UPDATE', novo: r }); render(); }
      };
    });
  }

  function formTarefa(t) {
    const ed = !!t;
    t = t || { status: 'a_fazer', responsavel_id: S.eu.id, area: S.perfil.area };
    const podeApagar = ed && (t.criado_por === S.eu.id || ehAdmin());
    abrirFolha(`<h2>${ed ? 'Tarefa' : 'Nova tarefa'}</h2>
      <form class="form" id="f-tarefa">
        <label>Título<input name="titulo" required maxlength="200" value="${esc(t.titulo || '')}"></label>
        <label>Detalhes<textarea name="descricao" rows="3" maxlength="2000">${esc(t.descricao || '')}</textarea></label>
        <div class="seg status">${Object.entries(STATUS).map(([k, n]) => `<button type="button" data-s="${k}" class="${t.status === k ? 'ativo' : ''}">${n}</button>`).join('')}</div>
        <div class="duas"><label>Responsável<select name="responsavel_id">${opcoesPerfis(t.responsavel_id)}</select></label>
        <label>Prazo<input name="prazo" type="date" value="${esc(t.prazo || '')}"></label></div>
        <div class="duas"><label>Área<select name="area"><option value="">—</option>${opcoesAreas(t.area)}</select></label>
        <label>Meta<select name="meta_id"><option value="">—</option>${S.metas.map((m) => `<option value="${m.id}" ${m.id === t.meta_id ? 'selected' : ''}>${esc(m.titulo)}</option>`).join('')}</select></label></div>
        ${ed ? `<p class="nota">Criada por ${esc(nomeDe(t.criado_por))}</p>` : ''}
        <div class="botoes">${podeApagar ? '<button type="button" class="btn perigo" id="apagar">Apagar</button>' : ''}
        <button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div>
      </form>`, (f) => {
      let status = t.status;
      $$('.seg.status button', f).forEach((b) => {
        b.onclick = () => { status = b.dataset.s; $$('.seg.status button', f).forEach((x) => x.classList.toggle('ativo', x === b)); };
      });
      $('#f-tarefa', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const linha = {
          titulo: d.titulo.trim(), descricao: d.descricao.trim() || null, status,
          responsavel_id: d.responsavel_id || null, prazo: d.prazo || null, area: d.area || null,
          meta_id: d.meta_id ? Number(d.meta_id) : null,
        };
        if (!linha.titulo) return toast('Dê um título à tarefa.', 'erro');
        const r = await tentar(() => (ed ? db.atualizar('tarefas', t.id, linha) : db.inserir('tarefas', linha)), 'Tarefa salva.');
        if (r) { aplicarEvento(S.tarefas, { tipo: ed ? 'UPDATE' : 'INSERT', novo: r }); fecharFolha(); render(); }
      };
      const ap = $('#apagar', f);
      if (ap) ap.onclick = async () => {
        if (!(await perguntar('Apagar esta tarefa?', { ok: 'Apagar' }))) return;
        const ok = await tentar(() => db.remover('tarefas', t.id).then(() => true), 'Tarefa apagada.');
        if (ok) { aplicarEvento(S.tarefas, { tipo: 'DELETE', antigo: t }); fecharFolha(); render(); }
      };
    });
  }

  function formMeta(m) {
    const ed = !!m;
    m = m || {};
    const podeApagar = ed && (m.criado_por === S.eu.id || ehAdmin());
    abrirFolha(`<h2>${ed ? 'Meta' : 'Nova meta'}</h2>
      <form class="form" id="f-meta">
        <label>Objetivo<input name="titulo" required maxlength="200" value="${esc(m.titulo || '')}" placeholder="ex.: Protótipo rodando no campus"></label>
        <label>Descrição<textarea name="descricao" rows="2" maxlength="1000">${esc(m.descricao || '')}</textarea></label>
        <label>Prazo<input name="prazo" type="date" value="${esc(m.prazo || '')}"></label>
        <p class="nota">O progresso conta as tarefas ligadas a esta meta.</p>
        <div class="botoes">${podeApagar ? '<button type="button" class="btn perigo" id="apagar">Apagar</button>' : ''}
        <button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div>
      </form>`, (f) => {
      $('#f-meta', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const linha = { titulo: d.titulo.trim(), descricao: d.descricao.trim() || null, prazo: d.prazo || null };
        const r = await tentar(() => (ed ? db.atualizar('metas', m.id, linha) : db.inserir('metas', linha)), 'Meta salva.');
        if (r) { aplicarEvento(S.metas, { tipo: ed ? 'UPDATE' : 'INSERT', novo: r }); fecharFolha(); render(); }
      };
      const ap = $('#apagar', f);
      if (ap) ap.onclick = async () => {
        if (!(await perguntar('Apagar esta meta? As tarefas continuam, só perdem o vínculo.', { ok: 'Apagar' }))) return;
        const ok = await tentar(() => db.remover('metas', m.id).then(() => true), 'Meta apagada.');
        if (ok) {
          aplicarEvento(S.metas, { tipo: 'DELETE', antigo: m });
          S.tarefas.forEach((t) => { if (t.meta_id === m.id) t.meta_id = null; });
          fecharFolha(); render();
        }
      };
    });
  }

  // ------------------------------------------------------------------ reuniões
  const fimDe = (r) => new Date(r.inicio).getTime() + (r.duracao_min || 60) * 60e3;

  function resumoPresenca(r) {
    const p = S.presencas.filter((x) => x.reuniao_id === r.id);
    const n = (k) => p.filter((x) => x.resposta === k).length;
    const minha = p.find((x) => x.membro_id === S.eu.id);
    return { vou: n('vou'), talvez: n('talvez'), nao: n('nao_vou'), minha: minha ? minha.resposta : null, lista: p };
  }

  function renderReunioes() {
    titulo('Reuniões');
    acaoTopo('+ Reunião', () => formReuniao());
    const agora = Date.now();
    const prox = S.reunioes.filter((r) => fimDe(r) >= agora).sort((a, b) => (a.inicio > b.inicio ? 1 : -1));
    const ant = S.reunioes.filter((r) => fimDe(r) < agora).sort((a, b) => (a.inicio < b.inicio ? 1 : -1)).slice(0, 10);
    const card = (r) => {
      const d = new Date(r.inicio);
      const p = resumoPresenca(r);
      return `<button class="reuniao" data-r="${r.id}">
        <span class="data-bloco"><b>${pad(d.getDate())}</b><span>${MESES[d.getMonth()]}</span></span>
        <span class="corpo"><b>${esc(r.titulo)}</b>
        <span class="mono">${SEMANA[d.getDay()]} · ${fmtHora(r.inicio)}–${fmtHora(new Date(fimDe(r)).toISOString())}</span>
        <span class="l2">${esc(r.local || (r.link ? 'Online' : 'Local a definir'))}</span>
        <span class="l2">${p.vou} vão · ${p.talvez} talvez${p.minha ? ` · <span class="tag resp-${p.minha}">você: ${RESPOSTA[p.minha]}</span>` : ''}</span></span></button>`;
    };
    $('#tela').innerHTML = `<h3 class="sec">Próximas</h3>${prox.map(card).join('') || vazio('Nenhuma reunião marcada.')}
      ${ant.length ? `<h3 class="sec">Anteriores</h3>${ant.map(card).join('')}` : ''}`;
    $$('.reuniao').forEach((b) => { b.onclick = () => detalheReuniao(Number(b.dataset.r)); });
  }

  function detalheReuniao(id) {
    const r = S.reunioes.find((x) => x.id === id);
    if (!r) return;
    const p = resumoPresenca(r);
    const d = new Date(r.inicio);
    const nomes = (k) => p.lista.filter((x) => x.resposta === k).map((x) => esc(nomeDe(x.membro_id))).join(', ') || '—';
    const podeApagar = r.criado_por === S.eu.id || ehAdmin();
    abrirFolha(`<h2>${esc(r.titulo)}</h2>
      <p class="mono">${esc(fmtDia(r.inicio))} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)} · ${fmtHora(r.inicio)}–${fmtHora(new Date(fimDe(r)).toISOString())}</p>
      ${r.local ? `<p>${esc(r.local)}</p>` : ''}
      ${linkSeguro(r.link) ? `<p><a href="${esc(linkSeguro(r.link))}" target="_blank" rel="noopener" class="btn pequeno">Abrir link da reunião</a></p>` : ''}
      <div class="seg rsvp">${Object.entries(RESPOSTA).map(([k, n]) => `<button type="button" data-resp="${k}" class="${p.minha === k ? 'ativo' : ''}">${n}</button>`).join('')}</div>
      <dl class="presencas"><dt>Vão (${p.vou})</dt><dd>${nomes('vou')}</dd><dt>Talvez (${p.talvez})</dt><dd>${nomes('talvez')}</dd><dt>Não vão (${p.nao})</dt><dd>${nomes('nao_vou')}</dd></dl>
      <div id="bloco-chamada" data-r="${r.id}">${htmlChamada(r)}</div>
      ${r.pauta ? `<h3 class="sec">Pauta</h3><div class="texto">${linkify(r.pauta)}</div>` : ''}
      <h3 class="sec">Ata</h3>
      <form id="f-ata" class="form"><textarea name="ata" rows="4" maxlength="8000" placeholder="Decisões e responsáveis">${esc(r.ata || '')}</textarea>
      <button class="btn pequeno">Salvar ata</button></form>
      <div class="botoes">
        <button type="button" class="btn" id="ics">Adicionar ao calendário</button>
        <button type="button" class="btn" id="editar">Editar</button>
        ${podeApagar ? '<button type="button" class="btn perigo" id="apagar">Apagar</button>' : ''}
      </div>`, (f) => {
      $$('[data-resp]', f).forEach((b) => {
        b.onclick = async () => {
          const r2 = await tentar(() => db.upsert('presencas', { reuniao_id: r.id, membro_id: S.eu.id, resposta: b.dataset.resp }, 'reuniao_id,membro_id'));
          if (r2) { aplicarEvento(S.presencas, { tipo: 'UPDATE', novo: r2 }, mesmaPresenca); detalheReuniao(r.id); if (S.aba === 'reunioes') render(); }
        };
      });
      $('#f-ata', f).onsubmit = async (e) => {
        e.preventDefault();
        const ata = new FormData(e.target).get('ata').trim();
        const r2 = await tentar(() => db.atualizar('reunioes', r.id, { ata: ata || null }), 'Ata salva.');
        if (r2) aplicarEvento(S.reunioes, { tipo: 'UPDATE', novo: r2 });
      };
      $('#ics', f).onclick = () => {
        if (CFG.PREVIEW) { toast('Na demonstração o download fica bloqueado; no app publicado isto cria o lembrete.'); return; }
        O.baixarICS(r, CFG.NOME);
        toast('Abra o arquivo para criar o lembrete no seu calendário.');
      };
      $('#editar', f).onclick = () => formReuniao(r);
      ligarChamada(r);
      if (chamadaAberta(r)) {
        db.listar('chamada', { eq: { reuniao_id: r.id } }).then((lista) => {
          S.chamada[r.id] = lista;
          const b = $('#bloco-chamada');
          if (b && b.dataset.r === String(r.id)) { b.innerHTML = htmlChamada(r); ligarChamada(r); }
        }).catch(() => {
          const b = $('#bloco-chamada');
          if (b && b.dataset.r === String(r.id) && !S.chamada[r.id]) b.innerHTML = '<h3 class="sec">Chamada</h3><p class="nota">Sem conexão para carregar a chamada agora.</p>';
        });
      }
      const ap = $('#apagar', f);
      if (ap) ap.onclick = async () => {
        if (!(await perguntar('Apagar esta reunião?', { ok: 'Apagar' }))) return;
        const ok = await tentar(() => db.remover('reunioes', r.id).then(() => true), 'Reunião apagada.');
        if (ok) { aplicarEvento(S.reunioes, { tipo: 'DELETE', antigo: r }); fecharFolha(); render(); }
      };
    });
  }

  // ------------------------------------------------------------------ chamada (presença real) e frequência
  const podeChamada = (r) => ehAdmin() || r.criado_por === S.eu.id;
  const chamadaAberta = (r) => Date.now() >= new Date(r.inicio).getTime() - 30 * 60e3;
  const fmtHoras = (min) => `${Math.floor(min / 60)}h${min % 60 ? pad(min % 60) : ''}`;

  function htmlChamada(r) {
    const linhas = S.chamada[r.id];
    const cab = '<h3 class="sec">Chamada</h3>';
    if (!podeChamada(r)) {
      const minha = (linhas || []).find((c) => c.membro_id === S.eu.id);
      if (!minha) return '';
      return `${cab}<p class="nota">${minha.presente ? 'Sua presença foi registrada.' : 'Você ficou como ausente nesta reunião.'}</p>`;
    }
    if (!chamadaAberta(r)) return `${cab}<p class="nota">A chamada abre 30 min antes do início.</p>`;
    if (!linhas) return `${cab}<p class="nota">Carregando…</p>`;
    const pres = linhas.filter((c) => c.presente).length;
    const resumo = linhas.length ? `${pres} presente${pres === 1 ? '' : 's'} de ${linhas.length}.` : 'Ainda não foi feita.';
    return `${cab}<p class="nota">${resumo} Conta para o relatório de frequência e horas (aba Equipe).</p>
      <div class="botoes esq"><button type="button" class="btn pequeno ${linhas.length ? '' : 'primario'}" id="fazer-chamada">${linhas.length ? 'Editar chamada' : 'Fazer chamada'}</button></div>`;
  }
  function ligarChamada(r) {
    const b = $('#fazer-chamada');
    if (b) b.onclick = () => formChamada(r);
  }

  function formChamada(r) {
    const atual = Object.fromEntries((S.chamada[r.id] || []).map((c) => [c.membro_id, c.presente]));
    const rsvp = Object.fromEntries(S.presencas.filter((x) => x.reuniao_id === r.id).map((x) => [x.membro_id, x.resposta]));
    const membros = S.perfis.filter((x) => x.aprovado).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const marcado = (x) => (x.id in atual ? atual[x.id] : rsvp[x.id] === 'vou');
    // quem entrou no app depois da reunião só ganha registro se for marcado como presente
    const jaEstava = (x) => x.id in atual || !x.criado_em || new Date(x.criado_em).getTime() <= fimDe(r);
    abrirFolha(`<h2>Chamada</h2>
      <p class="mono">${esc(r.titulo)} · ${esc(fmtDia(r.inicio))} · ${fmtHora(r.inicio)}</p>
      <p class="nota">Já vem marcado quem respondeu "Vou". Confira e salve.</p>
      <div class="botoes esq"><button type="button" class="btn pequeno" id="ch-todos">Marcar todos</button>
        <button type="button" class="btn pequeno" id="ch-nenhum">Desmarcar todos</button></div>
      <form id="f-chamada" class="form-chamada">
        <div class="lista-chamada">${membros.map((x) => `<label class="linha chamada-item">${avatar(x.id)}
          <span class="corpo"><b>${esc(x.nome)}</b><span class="l2">${esc(x.area)}${rsvp[x.id] ? ' · respondeu ' + esc(RESPOSTA[rsvp[x.id]]) : ''}</span></span>
          <input type="checkbox" name="presente" value="${esc(x.id)}" ${marcado(x) ? 'checked' : ''} aria-label="${esc(x.nome)} presente"></label>`).join('')}</div>
        <button class="btn primario" id="ch-salvar">Salvar chamada</button>
      </form>`, (f) => {
      const caixas = $$('input[name=presente]', f);
      const conta = () => { const n = caixas.filter((c) => c.checked).length; $('#ch-salvar', f).textContent = `Salvar chamada · ${n} presente${n === 1 ? '' : 's'}`; };
      caixas.forEach((c) => { c.onchange = conta; });
      conta();
      $('#ch-todos', f).onclick = () => { caixas.forEach((c) => { c.checked = true; }); conta(); };
      $('#ch-nenhum', f).onclick = () => { caixas.forEach((c) => { c.checked = false; }); conta(); };
      $('#f-chamada', f).onsubmit = async (e) => {
        e.preventDefault();
        const linhas = caixas.filter((c) => c.checked || jaEstava(perfilDe(c.value) || {}))
          .map((c) => ({ reuniao_id: r.id, membro_id: c.value, presente: c.checked }));
        const salvas = await tentar(() => db.upsertVarios('chamada', linhas, 'reuniao_id,membro_id'), 'Chamada salva.');
        if (!salvas) return;
        const mapa = new Map((S.chamada[r.id] || []).map((c) => [c.membro_id, c]));
        salvas.forEach((c) => mapa.set(c.membro_id, c));
        S.chamada[r.id] = [...mapa.values()];
        S.freq = null;
        detalheReuniao(r.id);
      };
    });
  }

  function periodoPadrao() {
    const hoje = new Date();
    return { de: `${hoje.getFullYear()}-01-01`, ate: dataLocal(hoje) };
  }
  /** "AAAA-MM-DD" (dia local) → intervalo [de 00:00, dia seguinte a "até" 00:00) em ISO. */
  function intervalo(de, ate) {
    const a = new Date(`${de}T00:00:00`);
    const b = new Date(`${ate}T00:00:00`);
    b.setDate(b.getDate() + 1);
    return isNaN(a) || isNaN(b) || a >= b ? null : { de: a.toISOString(), ate: b.toISOString() };
  }
  function linhasFrequencia(res) {
    const porId = Object.fromEntries(res.map((x) => [x.membro_id, x]));
    const base = ehAdmin() ? S.perfis.filter((x) => x.aprovado || porId[x.id]) : S.perfis.filter((x) => x.id === S.eu.id);
    return base.map((x) => {
      const f = porId[x.id] || { reunioes: 0, presencas: 0, minutos: 0 };
      return { nome: x.nome, area: x.area, reunioes: f.reunioes, presencas: f.presencas, faltas: f.reunioes - f.presencas,
        pct: f.reunioes ? Math.round((100 * f.presencas) / f.reunioes) : null, minutos: f.minutos };
    }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  function tabelaFrequencia(linhas) {
    if (!linhas.length) return vazio('Nenhuma chamada no período.');
    return `<table class="tab-freq"><thead><tr><th>Membro</th><th>Presença</th><th>%</th><th>Horas</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr><td><b>${esc(l.nome)}</b><span class="l2">${esc(l.area)}</span></td>
        <td class="num">${l.presencas}/${l.reunioes}</td><td class="num">${l.pct == null ? '—' : l.pct + '%'}</td><td class="num">${fmtHoras(l.minutos)}</td></tr>`).join('')}
      </tbody></table>`;
  }
  function baixarCSV(linhas, de, ate) {
    if (CFG.PREVIEW) { toast('Na demonstração o download fica bloqueado; no app publicado isto baixa a planilha.'); return; }
    // ponto e vírgula + BOM: abre direto no Excel em português; célula que começa com = + - @ vira texto
    const cel = (v) => {
      let t = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const tab = [['Nome', 'Área', 'Reuniões com chamada', 'Presenças', 'Faltas', 'Frequência (%)', 'Horas'],
      ...linhas.map((l) => [l.nome, l.area, l.reunioes, l.presencas, l.faltas, l.pct == null ? '' : l.pct, (l.minutos / 60).toFixed(1).replace('.', ',')])];
    const blob = new Blob(['\ufeff' + tab.map((r) => r.map(cel).join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `frequencia-${normaliza(CFG.CURTO).replace(/[^a-z0-9]+/g, '-')}-${de}-a-${ate}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function relatorioFrequencia() {
    const pp = periodoPadrao();
    abrirFolha(`<h2>${ehAdmin() ? 'Frequência da equipe' : 'Minha frequência'}</h2>
      <form id="f-freq" class="form"><div class="duas">
        <label>De<input type="date" name="de" value="${pp.de}" required></label>
        <label>Até<input type="date" name="ate" value="${pp.ate}" required></label></div>
        <button class="btn pequeno">Atualizar</button></form>
      <div id="freq-tab"><p class="nota">Carregando…</p></div>
      <p class="nota">Conta só as reuniões com chamada feita. Horas = soma da duração das reuniões em que a pessoa esteve presente.</p>
      ${ehAdmin() ? '<div class="botoes esq"><button type="button" class="btn pequeno" id="freq-csv" disabled>Baixar planilha (CSV)</button></div>' : ''}`, (f) => {
      let atual = { linhas: [], de: pp.de, ate: pp.ate };
      const carregar = async () => {
        const fd = new FormData($('#f-freq', f));
        const de = String(fd.get('de')), ate = String(fd.get('ate'));
        const iv = intervalo(de, ate);
        if (!iv) { toast('Período inválido.', 'erro'); return; }
        const res = await tentar(() => db.frequencia(iv.de, iv.ate));
        const alvo = $('#freq-tab', f);
        if (!res || !alvo) return; // a folha já foi fechada ou trocada
        atual = { linhas: res.length ? linhasFrequencia(res) : [], de, ate };
        alvo.innerHTML = tabelaFrequencia(atual.linhas);
        const b = $('#freq-csv', f);
        if (b) b.disabled = !atual.linhas.length;
      };
      $('#f-freq', f).onsubmit = (e) => { e.preventDefault(); carregar(); };
      const b = $('#freq-csv', f);
      if (b) b.onclick = () => baixarCSV(atual.linhas, atual.de, atual.ate);
      carregar();
    });
  }
  /** Resumo da própria frequência no ano, na aba Equipe (guardado por 1 min). */
  async function minhaFrequencia() {
    const el = $('#minha-freq');
    if (!el) return;
    if (!S.freq || Date.now() - S.freq.em > 60e3) {
      const pp = periodoPadrao();
      const iv = intervalo(pp.de, pp.ate);
      try { S.freq = { em: Date.now(), linha: (await db.frequencia(iv.de, iv.ate)).find((x) => x.membro_id === S.eu.id) || null }; } catch (_) { return; }
    }
    const l = S.freq.linha;
    const alvo = $('#minha-freq');
    if (!alvo) return;
    alvo.textContent = l && l.reunioes
      ? `Este ano: ${l.presencas} de ${l.reunioes} reuniões com chamada (${Math.round((100 * l.presencas) / l.reunioes)}%) · ${fmtHoras(l.minutos)} de reunião.`
      : 'Este ano ainda não há chamada registrada para você.';
  }

  function formReuniao(r) {
    const ed = !!r;
    const base = ed ? new Date(r.inicio) : (() => { const d = new Date(Date.now() + 864e5); d.setHours(19, 0, 0, 0); return d; })();
    r = r || { duracao_min: 60 };
    const durs = [...new Set([30, 60, 90, 120, 180, 240, 360, 480, r.duracao_min || 60])].sort((a, b) => a - b);
    abrirFolha(`<h2>${ed ? 'Editar reunião' : 'Nova reunião'}</h2>
      <form class="form" id="f-reuniao">
        <label>Título<input name="titulo" required maxlength="200" value="${esc(r.titulo || '')}" placeholder="ex.: Reunião semanal"></label>
        <div class="duas"><label>Data<input name="data" type="date" required value="${dataLocal(base)}"></label>
        <label>Hora<input name="hora" type="time" required value="${pad(base.getHours())}:${pad(base.getMinutes())}"></label></div>
        <label>Duração<select name="duracao_min">${durs.map((m) => `<option value="${m}" ${m === r.duracao_min ? 'selected' : ''}>${m < 60 ? m + ' min' : fmtHoras(m).replace('h', ' h ').trim()}</option>`).join('')}</select></label>
        <label>Local<input name="local" maxlength="200" value="${esc(r.local || '')}" placeholder="Sala, laboratório…"></label>
        <label>Link (online)<input name="link" type="url" maxlength="500" value="${esc(r.link || '')}" placeholder="https://"></label>
        <label>Pauta<textarea name="pauta" rows="4" maxlength="4000">${esc(r.pauta || '')}</textarea></label>
        <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div>
      </form>`, (f) => {
      $('#f-reuniao', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const inicio = new Date(`${d.data}T${d.hora}:00`);
        if (isNaN(inicio.getTime())) return toast('Data ou hora inválida.', 'erro');
        if (d.link.trim() && !linkSeguro(d.link)) return toast('O link precisa começar com https://', 'erro');
        const linha = {
          titulo: d.titulo.trim(), inicio: inicio.toISOString(), duracao_min: Number(d.duracao_min),
          local: d.local.trim() || null, link: d.link.trim() || null, pauta: d.pauta.trim() || null,
        };
        const res = await tentar(() => (ed ? db.atualizar('reunioes', r.id, linha) : db.inserir('reunioes', linha)), 'Reunião salva.');
        if (res) {
          aplicarEvento(S.reunioes, { tipo: ed ? 'UPDATE' : 'INSERT', novo: res }); fecharFolha(); render();
          if (!ed) db.avisarPush('reuniao', res.id);
        }
      };
    });
  }

  // ------------------------------------------------------------------ avisos
  function renderAvisos() {
    titulo('Avisos');
    acaoTopo('+ Aviso', formAviso);
    const novos = S.avisos.filter((a) => !S.lidos.has(a.id) && a.autor_id !== S.eu.id).length;
    const itens = S.avisos.map((a) => {
      const lido = S.lidos.has(a.id) || a.autor_id === S.eu.id;
      const pode = a.autor_id === S.eu.id || ehAdmin();
      return `<article class="aviso ${a.urgente ? 'urgente' : ''} ${lido ? '' : 'novo'}" data-a="${a.id}">
        <div class="a-topo">${a.urgente ? '<span class="chip-urg">Urgente</span>' : ''}<span class="mono">${esc(primeiroNome(a.autor_id))} · ${esc(quando(a.criado_em))}</span>${lido ? '' : '<span class="ponto" aria-label="não lido"></span>'}</div>
        <h3>${esc(a.titulo)}</h3>${a.corpo ? `<div class="texto">${linkify(a.corpo)}</div>` : ''}
        ${pode ? '<button class="link apagar-aviso">Apagar</button>' : ''}</article>`;
    }).join('');
    $('#tela').innerHTML = `${novos ? '<div class="sec-cab"><span class="mono">' + novos + ' não lido(s)</span><button class="link" id="ler-todos">Marcar todos como lidos</button></div>' : ''}
      ${itens || vazio('Nenhum aviso.')}`;
    const lt = $('#ler-todos');
    if (lt) lt.onclick = () => S.avisos.forEach((a) => marcarAvisoLido(a.id));
    $$('.aviso').forEach((el) => {
      el.onclick = async (e) => {
        const id = Number(el.dataset.a);
        if (e.target.closest('.apagar-aviso')) {
          if (!(await perguntar('Apagar este aviso?', { ok: 'Apagar' }))) return;
          tentar(async () => {
            await db.remover('avisos', id);
            aplicarEvento(S.avisos, { tipo: 'DELETE', antigo: { id } }); render(); atualizarBadges();
          }, 'Aviso apagado.');
          return;
        }
        marcarAvisoLido(id);
      };
    });
  }

  function marcarAvisoLido(id) {
    if (S.lidos.has(id)) return;
    S.lidos.add(id);
    db.upsert('avisos_lidos', { aviso_id: id, membro_id: S.eu.id, lido_em: new Date().toISOString() }, 'aviso_id,membro_id').catch(() => {});
    atualizarBadges();
    if (S.aba === 'avisos') render();
  }

  function formAviso() {
    abrirFolha(`<h2>Novo aviso</h2>
      <form class="form" id="f-aviso">
        <label>Título<input name="titulo" required maxlength="200"></label>
        <label>Texto<textarea name="corpo" rows="4" maxlength="4000"></textarea></label>
        ${ehAdmin() ? '<label class="check"><input type="checkbox" name="urgente"> Urgente (destaque e alerta para todos)</label>' : ''}
        <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Publicar</button></div>
      </form>`, (f) => {
      $('#f-aviso', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const linha = { titulo: d.titulo.trim(), corpo: (d.corpo || '').trim() || null, urgente: !!d.urgente };
        const r = await tentar(() => db.inserir('avisos', linha), 'Aviso publicado.');
        if (r) {
          aplicarEvento(S.avisos, { tipo: 'INSERT', novo: r });
          S.avisos.sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
          fecharFolha(); render();
          db.avisarPush('aviso', r.id);
        }
      };
    });
  }

  // ------------------------------------------------------------------ equipe
  function renderEquipe() {
    titulo('Equipe');
    acaoTopo(null);
    const eu = S.perfil;
    const pend = S.perfis.filter((p) => !p.aprovado);
    const aprov = S.perfis.filter((p) => p.aprovado);
    const porArea = {};
    aprov.forEach((p) => (porArea[p.area] = porArea[p.area] || []).push(p));
    const ordemAreas = Object.keys(porArea).sort((a, b) => CFG.AREAS.indexOf(a) - CFG.AREAS.indexOf(b));
    const pessoa = (p) => `<button class="linha pessoa" data-p="${esc(p.id)}">${avatar(p.id)}<span class="corpo"><b>${esc(p.nome)}</b>
      <span class="l2">${esc(p.area)}${p.id === S.eu.id ? ' · você' : ''}</span></span>${p.papel === 'admin' ? '<span class="tag adm">admin</span>' : ''}</button>`;
    $('#tela').innerHTML = `
      <section class="perfil-card">${avatar(eu.id)}<div><b>${esc(eu.nome)}</b><div class="l2">${esc(eu.area)} · ${eu.papel === 'admin' ? 'admin' : 'membro'}</div><div class="l2 mono">${esc(S.eu.email || '')}</div></div></section>
      <div class="botoes esq">
        <button class="btn pequeno" id="ed-perfil">Editar perfil</button>
        ${db.modo === 'supabase' ? '<button class="btn pequeno" id="tr-senha">Trocar senha</button>' : ''}
        ${S.instalar ? '<button class="btn pequeno primario" id="instalar">Instalar app</button>' : ''}
        <button class="btn pequeno" id="sair">Sair</button>
      </div>
      <h3 class="sec">Frequência</h3>
      <p class="nota" id="minha-freq">${db.modo === 'demo' || S.freq ? '' : 'Carregando…'}</p>
      <div class="botoes esq"><button class="btn pequeno" id="freq">${ehAdmin() ? 'Relatório da equipe' : 'Ver por período'}</button></div>
      ${blocoNotificacoes()}
      ${ehAdmin() && pend.length ? `<h3 class="sec">Aguardando aprovação <span class="mono">${pend.length}</span></h3>
        ${pend.map((p) => `<div class="linha pendente">${avatar(p.id)}<span class="corpo"><b>${esc(p.nome)}</b><span class="l2">${esc(p.area)} · cadastro ${esc(quando(p.criado_em))}</span></span>
        <button class="btn pequeno primario" data-aprovar="${esc(p.id)}">Aprovar</button></div>`).join('')}` : ''}
      ${ordemAreas.map((a) => `<h3 class="sec">${esc(a)} <span class="mono">${porArea[a].length}</span></h3>${porArea[a].map(pessoa).join('')}`).join('')}
      <details class="instalar-dica"><summary>Como instalar no celular</summary>
        <p><b>iPhone:</b> abra no Safari › Compartilhar › Adicionar à Tela de Início.</p>
        <p><b>Android:</b> abra no Chrome › menu ⋮ › Instalar app (ou Adicionar à tela inicial).</p>
        <p><b>Lembretes de reunião:</b> em cada reunião, toque em "Adicionar ao calendário".</p></details>
      <p class="nota mono">${esc(CFG.NOME)} · app v${VERSAO} · ${db.modo === 'demo' ? 'modo demonstração' : 'conectado ao Supabase'}</p>`;
    $('#ed-perfil').onclick = formPerfil;
    $('#freq').onclick = relatorioFrequencia;
    minhaFrequencia();
    const ts = $('#tr-senha'); if (ts) ts.onclick = formSenha;
    ligarNotificacoes();
    const ins = $('#instalar'); if (ins) ins.onclick = async () => { S.instalar.prompt(); S.instalar = null; };
    $('#sair').onclick = async () => { if (await perguntar('Sair do app neste aparelho?', { ok: 'Sair', perigo: false })) sairDoApp(); };
    $$('[data-aprovar]').forEach((b) => {
      b.onclick = async () => {
        const r = await tentar(() => db.atualizar('perfis', b.dataset.aprovar, { aprovado: true }), 'Acesso aprovado.');
        if (r) { aplicarEvento(S.perfis, { tipo: 'UPDATE', novo: r }); render(); atualizarBadges(); }
      };
    });
    $$('.pessoa').forEach((b) => { b.onclick = () => acoesMembro(b.dataset.p); });
  }

  function blocoNotificacoes() {
    let estado;
    let botao = '';
    if (db.modo !== 'supabase') estado = 'Na demonstração as notificações não são enviadas.';
    else if (!temPush()) {
      estado = ehIOS() && !instalado()
        ? 'No iPhone: instale o app (Safari › Compartilhar › Adicionar à Tela de Início) e abra pelo ícone para ativar.'
        : 'Este navegador não recebe notificações.';
    } else if (Notification.permission === 'denied') estado = 'Bloqueadas neste aparelho: libere nas configurações do navegador para este site.';
    else if (S.push.ativo) { estado = 'Ativadas neste aparelho.'; botao = '<button class="btn pequeno" id="push-teste">Testar</button>'; }
    else { estado = 'Desligadas neste aparelho.'; botao = '<button class="btn pequeno primario" id="push-ativar">Ativar notificações</button>'; }
    return `<h3 class="sec">Notificações</h3>
      <p class="nota">${esc(estado)}</p>${botao ? `<div class="botoes esq">${botao}</div>` : ''}
      <label class="interruptor"><input type="checkbox" id="push-chat" ${S.perfil.notif_chat !== false ? 'checked' : ''}> Avisar também as mensagens do chat</label>
      <p class="nota">Avisos, reuniões novas, menções a você (@nome) e o lembrete 1 h antes de cada reunião chegam sempre.</p>`;
  }
  function ligarNotificacoes() {
    const pa = $('#push-ativar');
    if (pa) pa.onclick = async () => {
      pa.disabled = true;
      try {
        const r = await prepararPush({ pedir: true });
        if (r === 'ativo') toast('Notificações ativadas neste aparelho.');
        else toast(r === 'denied' ? 'Permissão negada: libere nas configurações do navegador.' : 'Não foi possível ativar agora.', 'erro');
      } catch (e) { toast(O.traduzErro(e).message, 'erro'); }
      render();
    };
    const pt = $('#push-teste');
    if (pt) pt.onclick = () => tentar(() => db.testarPush(), 'Enviado: deve chegar em alguns segundos.');
    const pc = $('#push-chat');
    if (pc) pc.onchange = async () => {
      const r = await tentar(() => db.atualizar('perfis', S.perfil.id, { notif_chat: pc.checked }), pc.checked ? 'Mensagens do chat: vou avisar.' : 'Mensagens do chat: não vou avisar.');
      if (r) { aplicarEvento(S.perfis, { tipo: 'UPDATE', novo: r }); S.perfil = r; } else pc.checked = !pc.checked;
    };
  }

  function acoesMembro(id) {
    const p = perfilDe(id);
    if (!p) return;
    const minhasT = S.tarefas.filter((t) => t.responsavel_id === id && t.status !== 'feito').length;
    const podeGerir = ehAdmin() && id !== S.eu.id;
    abrirFolha(`<div class="perfil-card">${avatar(id)}<div><b>${esc(p.nome)}</b><div class="l2">${esc(p.area)} · ${p.papel}</div>
      <div class="l2 mono">${minhasT} tarefa(s) em aberto</div></div></div>
      ${podeGerir ? `<div class="botoes esq">
        <button class="btn pequeno" id="papel">${p.papel === 'admin' ? 'Remover admin' : 'Tornar admin'}</button>
        <button class="btn pequeno" id="redef">Redefinir senha</button>
        <button class="btn pequeno perigo" id="tirar">Tirar acesso</button></div>
        <p class="nota">Tirar acesso bloqueia a conta no app. Para apagar a conta de vez: Supabase › Authentication › Users.</p>` : ''}
      <div class="botoes"><button class="btn" data-fechar>Fechar</button></div>`, (f) => {
      const pa = $('#papel', f);
      if (pa) pa.onclick = async () => {
        const novo = p.papel === 'admin' ? 'membro' : 'admin';
        const r = await tentar(() => db.atualizar('perfis', id, { papel: novo }), novo === 'admin' ? 'Agora é admin.' : 'Admin removido.');
        if (r) { aplicarEvento(S.perfis, { tipo: 'UPDATE', novo: r }); fecharFolha(); render(); }
      };
      const rs = $('#redef', f);
      if (rs) rs.onclick = async () => {
        if (!(await perguntar(`Gerar uma senha provisória para ${p.nome}? A senha atual deixa de valer.`, { ok: 'Gerar senha', perigo: false }))) return;
        const nova = senhaProvisoria();
        const ok = await tentar(() => db.redefinirSenha(id, nova).then(() => true));
        if (ok) mostrarSenhaProvisoria(p, nova);
      };
      const ti = $('#tirar', f);
      if (ti) ti.onclick = async () => {
        if (!(await perguntar(`Tirar o acesso de ${p.nome}?`, { ok: 'Tirar acesso' }))) return;
        const r = await tentar(() => db.atualizar('perfis', id, { aprovado: false }), 'Acesso removido.');
        if (r) { aplicarEvento(S.perfis, { tipo: 'UPDATE', novo: r }); fecharFolha(); render(); atualizarBadges(); }
      };
    });
  }

  // senha provisória fácil de ditar: sem 0/O nem 1/I
  function senhaProvisoria() {
    const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = new Uint32Array(8);
    crypto.getRandomValues(r);
    const s = Array.from(r, (n) => letras[n % letras.length]).join('');
    return `Ohm-${s.slice(0, 4)}-${s.slice(4)}`;
  }

  function mostrarSenhaProvisoria(p, senha) {
    abrirFolha(`<h2>Senha provisória</h2>
      <p>Mande para <b>${esc(p.nome)}</b> em particular. Depois de entrar, a pessoa troca em Equipe › Trocar senha.</p>
      <div class="senha-prov mono" id="senha-prov">${esc(senha)}</div>
      <div class="botoes"><button type="button" class="btn" id="copiar">Copiar</button><button type="button" class="btn primario" data-fechar>Pronto</button></div>`, (f) => {
      $('#copiar', f).onclick = async () => {
        try { await navigator.clipboard.writeText(senha); toast('Senha copiada.'); } catch (_) {
          const r = document.createRange(); r.selectNodeContents($('#senha-prov', f));
          const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Senha selecionada: copie pelo menu.');
        }
      };
    });
  }

  function formPerfil() {
    const p = S.perfil;
    abrirFolha(`<h2>Meu perfil</h2><form class="form" id="f-perfil">
      <label>Nome<input name="nome" required maxlength="60" value="${esc(p.nome)}"></label>
      <label>Área<select name="area">${opcoesAreas(p.area)}</select></label>
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`, (f) => {
      $('#f-perfil', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const r = await tentar(() => db.atualizar('perfis', p.id, { nome: d.nome.trim(), area: d.area }), 'Perfil salvo.');
        if (r) { aplicarEvento(S.perfis, { tipo: 'UPDATE', novo: r }); S.perfil = r; fecharFolha(); render(); }
      };
    });
  }

  function formSenha() {
    abrirFolha(`<h2>Trocar senha</h2><form class="form" id="f-ts">
      <label>Nova senha<input name="s1" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Repita<input name="s2" type="password" minlength="8" required autocomplete="new-password"></label>
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`, (f) => {
      $('#f-ts', f).onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        if (d.s1.length < 8 || d.s1 !== d.s2) return toast('Senhas diferentes ou com menos de 8 caracteres.', 'erro');
        const ok = await tentar(() => db.trocarSenha(d.s1).then(() => true), 'Senha alterada.');
        if (ok) fecharFolha();
      };
    });
  }

  O.iniciarApp = iniciar;
  O.estado = S;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})(window.Omega);
