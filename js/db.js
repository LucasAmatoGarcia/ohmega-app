/* Camada de dados: Supabase (produção) ou memória local (demonstração). Mesma interface nos dois. */
window.Omega = window.Omega || {};
(function (O) {
  'use strict';

  const TABELAS_COM_ID = ['canais', 'mensagens', 'metas', 'tarefas', 'reunioes', 'avisos'];

  function traduzErro(e) {
    const msg = String((e && (e.message || e.error_description)) || e || 'Erro desconhecido');
    const mapa = [
      [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
      [/email not confirmed/i, 'Confirme o e-mail antes de entrar (veja sua caixa de entrada).'],
      [/user already registered/i, 'Este e-mail já tem cadastro. Use "Entrar".'],
      [/password should be at least/i, 'A senha precisa ter pelo menos 8 caracteres.'],
      [/row-level security|permission denied|PGRST116|no rows/i, 'Sem permissão para isso.'],
      [/rate limit/i, 'Muitas tentativas. Espere alguns minutos.'],
      [/failed to fetch|network/i, 'Sem conexão. Tente de novo.'],
      [/relation .* does not exist/i, 'Banco não configurado: rode o schema.sql no Supabase.'],
      [/email address not authorized|error sending recovery email/i, 'Não foi possível enviar o e-mail. Peça a um admin para redefinir sua senha.'],
      [/signups not allowed/i, 'Cadastro fechado no momento. Fale com um admin.'],
      [/edge function|functionsfetch|functionshttp|functionsrelay/i, 'Notificações indisponíveis agora. Tente mais tarde.'],
      [/reunioes_link_http/i, 'O link precisa começar com https://'],
      [/mensagens_mencoes_max/i, 'Menções demais numa mensagem (máximo 30).'],
      [/email address .* is invalid|unable to validate email/i, 'E-mail inválido.'],
    ];
    for (const [rx, txt] of mapa) if (rx.test(msg)) return new Error(txt);
    return new Error(msg);
  }

  // ------------------------------------------------------------------ Supabase
  class SupaDB {
    constructor(cfg) {
      if (!window.supabase || !window.supabase.createClient) throw new Error('Biblioteca do Supabase não carregou.');
      this.modo = 'supabase';
      this.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
    }
    _u(s) { return s && s.user ? { id: s.user.id, email: s.user.email } : null; }
    async sessao() {
      const { data } = await this.sb.auth.getSession();
      return this._u(data.session);
    }
    aoMudarSessao(cb) {
      this.sb.auth.onAuthStateChange((evento, s) => cb(this._u(s), evento));
    }
    async entrar(email, senha) {
      const { error } = await this.sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw traduzErro(error);
    }
    async cadastrar({ nome, area, email, senha }) {
      const { data, error } = await this.sb.auth.signUp({ email, password: senha, options: { data: { nome, area } } });
      if (error) throw traduzErro(error);
      return { precisaConfirmar: !data.session };
    }
    async sair() { await this.sb.auth.signOut(); }
    async pedirNovaSenha(email) {
      const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) throw traduzErro(error);
    }
    async trocarSenha(nova) {
      const { error } = await this.sb.auth.updateUser({ password: nova });
      if (error) throw traduzErro(error);
    }
    async redefinirSenha(membro, nova) {
      const { error } = await this.sb.rpc('redefinir_senha', { membro, nova });
      if (error) throw traduzErro(error);
    }
    // ---- notificações push (função "push" no Supabase)
    async chamarPush(corpo) {
      const { data, error } = await this.sb.functions.invoke('push', { body: corpo });
      if (error) throw traduzErro(error);
      return data;
    }
    async chavePush() { return ((await this.chamarPush({ acao: 'chave' })) || {}).chave || null; }
    async testarPush() { return this.chamarPush({ acao: 'teste' }); }
    /** Avisa a função que algo novo foi criado; quem recebe é decidido lá. Nunca trava a interface. */
    avisarPush(acao, id) { return this.chamarPush({ acao, id }).catch(() => null); }
    async registrarPush(inscricao) {
      const j = typeof inscricao.toJSON === 'function' ? inscricao.toJSON() : inscricao;
      const { error } = await this.sb.rpc('registrar_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
      if (error) throw traduzErro(error);
    }
    async removerPush(endpoint) {
      const { error } = await this.sb.from('push_inscricoes').delete().eq('endpoint', endpoint);
      if (error) throw traduzErro(error);
    }
    async listar(tabela, o = {}) {
      let q = this.sb.from(tabela).select('*');
      for (const [k, v] of Object.entries(o.eq || {})) q = q.eq(k, v);
      for (const [k, v] of Object.entries(o.gte || {})) q = q.gte(k, v);
      for (const [k, v] of Object.entries(o.lt || {})) q = q.lt(k, v);
      if (o.order) q = q.order(o.order, { ascending: o.asc !== false });
      if (o.limit) q = q.limit(o.limit);
      const { data, error } = await q;
      if (error) throw traduzErro(error);
      return data || [];
    }
    async inserir(tabela, linha) {
      const { data, error } = await this.sb.from(tabela).insert(linha).select().single();
      if (error) throw traduzErro(error);
      return data;
    }
    async atualizar(tabela, id, patch) {
      const { data, error } = await this.sb.from(tabela).update(patch).eq('id', id).select().single();
      if (error) throw traduzErro(error);
      return data;
    }
    async remover(tabela, id) {
      const { error } = await this.sb.from(tabela).delete().eq('id', id);
      if (error) throw traduzErro(error);
    }
    async upsert(tabela, linha, conflito) {
      const { data, error } = await this.sb.from(tabela).upsert(linha, { onConflict: conflito }).select().single();
      if (error) throw traduzErro(error);
      return data;
    }
    async upsertVarios(tabela, linhas, conflito) {
      if (!linhas.length) return [];
      const { data, error } = await this.sb.from(tabela).upsert(linhas, { onConflict: conflito }).select();
      if (error) throw traduzErro(error);
      return data || [];
    }
    /** Frequência por membro no período (admin: equipe toda; membro: só a própria). */
    async frequencia(de, ate) {
      const { data, error } = await this.sb.rpc('frequencia', { de, ate });
      if (error) throw traduzErro(error);
      return data || [];
    }
    async removerOnde(tabela, eq) {
      let q = this.sb.from(tabela).delete();
      for (const [k, v] of Object.entries(eq)) q = q.eq(k, v);
      const { error } = await q;
      if (error) throw traduzErro(error);
    }
    ouvir(tabela, cb) {
      const nome = `rt-${tabela}-${Math.random().toString(36).slice(2, 8)}`;
      const canal = this.sb.channel(nome)
        .on('postgres_changes', { event: '*', schema: 'public', table: tabela },
          (p) => cb({ tipo: p.eventType, novo: p.new, antigo: p.old }))
        .subscribe();
      return () => this.sb.removeChannel(canal);
    }
  }

  // ------------------------------------------------------------------ Demonstração
  class DemoDB {
    constructor(semente, opcoes = {}) {
      this.modo = 'demo';
      this.t = semente();
      this.eu = this.t.__eu;
      delete this.t.__eu;
      this.usuario = null;
      this.ouvintes = {};
      this.cbsSessao = [];
      this.seq = 5000;
      this.simular = opcoes.simular !== false;
      this.jaRespondeu = false;
    }
    async sessao() { return this.usuario; }
    aoMudarSessao(cb) { this.cbsSessao.push(cb); }
    _avisarSessao(ev) { this.cbsSessao.forEach((cb) => cb(this.usuario, ev)); }
    async entrar(email, senha) {
      if (!email || !senha) throw new Error('Preencha e-mail e senha.');
      this.usuario = { id: this.eu, email };
      this._avisarSessao('SIGNED_IN');
      if (this.simular) setTimeout(() => this._mensagemDeColega(), 7000);
    }
    async cadastrar(d) { await this.entrar(d.email, d.senha); return { precisaConfirmar: false }; }
    async sair() { this.usuario = null; this._avisarSessao('SIGNED_OUT'); }
    async pedirNovaSenha() { /* na demonstração não há e-mail */ }
    async trocarSenha() { }
    async redefinirSenha() { /* na demonstração nada é salvo */ }
    async chavePush() { return null; }
    async testarPush() { return { enviados: 0 }; }
    avisarPush() { return Promise.resolve(null); }
    async registrarPush() { }
    async removerPush() { }
    _copia(x) { return JSON.parse(JSON.stringify(x)); }
    async listar(tabela, o = {}) {
      let r = (this.t[tabela] || []).filter((l) =>
        Object.entries(o.eq || {}).every(([k, v]) => l[k] === v) &&
        Object.entries(o.gte || {}).every(([k, v]) => l[k] >= v) &&
        Object.entries(o.lt || {}).every(([k, v]) => l[k] < v));
      if (o.order) {
        const s = o.asc === false ? -1 : 1;
        r = r.slice().sort((a, b) => (a[o.order] > b[o.order] ? s : a[o.order] < b[o.order] ? -s : 0));
      }
      if (o.limit) r = r.slice(0, o.limit);
      return this._copia(r);
    }
    _padroes(tabela, linha) {
      const agora = new Date().toISOString();
      const l = { ...linha };
      if (TABELAS_COM_ID.includes(tabela) && l.id == null) l.id = ++this.seq;
      if (['canais', 'mensagens', 'metas', 'tarefas', 'reunioes', 'avisos'].includes(tabela) && !l.criado_em) l.criado_em = agora;
      if (tabela === 'mensagens' && !Array.isArray(l.mencoes)) l.mencoes = [];
      if (tabela === 'chamada') { l.marcado_por = this.eu; l.marcado_em = agora; }
      if (['mensagens', 'avisos'].includes(tabela) && !l.autor_id) l.autor_id = this.eu;
      if (['metas', 'tarefas', 'reunioes'].includes(tabela) && !l.criado_por) l.criado_por = this.eu;
      if (['leituras', 'presencas', 'avisos_lidos'].includes(tabela) && !l.membro_id) l.membro_id = this.eu;
      if (tabela === 'tarefas') { l.status = l.status || 'a_fazer'; l.atualizado_em = agora; }
      if (tabela === 'reunioes') l.duracao_min = l.duracao_min || 60;
      if (tabela === 'avisos') l.urgente = !!l.urgente;
      if (tabela === 'leituras' && !l.lido_em) l.lido_em = agora;
      return l;
    }
    _emitir(tabela, tipo, novo, antigo) {
      (this.ouvintes[tabela] || []).forEach((cb) => setTimeout(() => cb({ tipo, novo: novo ? this._copia(novo) : {}, antigo: antigo ? this._copia(antigo) : {} }), 0));
    }
    async inserir(tabela, linha) {
      const l = this._padroes(tabela, linha);
      (this.t[tabela] = this.t[tabela] || []).push(l);
      this._emitir(tabela, 'INSERT', l);
      if (tabela === 'mensagens' && this.simular && !this.jaRespondeu && l.autor_id === this.eu) {
        this.jaRespondeu = true;
        setTimeout(() => this.inserir('mensagens', { canal_id: l.canal_id, autor_id: 'u-ana', texto: 'Boa! Vejo isso hoje à noite e te falo.' }), 2500);
      }
      return this._copia(l);
    }
    async atualizar(tabela, id, patch) {
      const l = (this.t[tabela] || []).find((x) => x.id === id);
      if (!l) throw new Error('Sem permissão para isso.');
      const antigo = this._copia(l);
      Object.assign(l, patch);
      if (tabela === 'tarefas') l.atualizado_em = new Date().toISOString();
      this._emitir(tabela, 'UPDATE', l, antigo);
      return this._copia(l);
    }
    async remover(tabela, id) {
      const arr = this.t[tabela] || [];
      const i = arr.findIndex((x) => x.id === id);
      if (i >= 0) { const [ant] = arr.splice(i, 1); this._emitir(tabela, 'DELETE', null, ant); }
    }
    async upsert(tabela, linha, conflito) {
      const l = this._padroes(tabela, linha);
      const chaves = conflito.split(',').map((s) => s.trim());
      const arr = (this.t[tabela] = this.t[tabela] || []);
      const ex = arr.find((x) => chaves.every((k) => x[k] === l[k]));
      if (ex) { const ant = this._copia(ex); Object.assign(ex, l); this._emitir(tabela, 'UPDATE', ex, ant); return this._copia(ex); }
      arr.push(l); this._emitir(tabela, 'INSERT', l); return this._copia(l);
    }
    async upsertVarios(tabela, linhas, conflito) {
      const r = [];
      for (const l of linhas) r.push(await this.upsert(tabela, l, conflito));
      return r;
    }
    async frequencia(de, ate) {
      const reun = new Map((this.t.reunioes || []).filter((r) => r.inicio >= de && r.inicio < ate).map((r) => [r.id, r]));
      const admin = ((this.t.perfis || []).find((p) => p.id === this.eu) || {}).papel === 'admin';
      const acc = {};
      for (const c of this.t.chamada || []) {
        const r = reun.get(c.reuniao_id);
        if (!r || (!admin && c.membro_id !== this.eu)) continue;
        const a = (acc[c.membro_id] = acc[c.membro_id] || { membro_id: c.membro_id, reunioes: 0, presencas: 0, minutos: 0 });
        a.reunioes++;
        if (c.presente) { a.presencas++; a.minutos += r.duracao_min || 60; }
      }
      return this._copia(Object.values(acc));
    }
    async removerOnde(tabela, eq) {
      const arr = this.t[tabela] || [];
      for (let i = arr.length - 1; i >= 0; i--) {
        if (Object.entries(eq).every(([k, v]) => arr[i][k] === v)) {
          const [ant] = arr.splice(i, 1); this._emitir(tabela, 'DELETE', null, ant);
        }
      }
    }
    ouvir(tabela, cb) {
      (this.ouvintes[tabela] = this.ouvintes[tabela] || []).push(cb);
      return () => { this.ouvintes[tabela] = this.ouvintes[tabela].filter((x) => x !== cb); };
    }
    _mensagemDeColega() {
      if (!this.usuario) return;
      const canal = (this.t.canais || []).find((c) => c.nome === 'eletrica');
      if (canal) this.inserir('mensagens', { canal_id: canal.id, autor_id: 'u-bruno', texto: 'Chegaram as células de teste. Alguém ajuda a medir a resistência interna amanhã?' });
    }
  }

  O.traduzErro = traduzErro;
  O.SupaDB = SupaDB;
  O.DemoDB = DemoDB;
  O.criarDB = function (cfg) {
    if (cfg && cfg.SUPABASE_URL && cfg.SUPABASE_KEY) return new SupaDB(cfg);
    return new DemoDB(O.sementeDemo, { simular: cfg ? cfg.DEMO_SIMULAR !== false : true });
  };
})(window.Omega);
