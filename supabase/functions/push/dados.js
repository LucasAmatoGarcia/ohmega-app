// Acesso ao banco pela API REST do Supabase com a chave de serviço (só existe dentro da função, nunca no app).
import { gerarChavesVapid } from './webpush.js';

export function criarDados(urlProjeto, chave) {
  const base = String(urlProjeto).replace(/\/+$/, '') + '/rest/v1/';
  const cab = { apikey: chave, 'Content-Type': 'application/json' };
  if (!String(chave).startsWith('sb_')) cab.Authorization = `Bearer ${chave}`; // chaves antigas (JWT)
  const q = encodeURIComponent;
  let vapid = null;
  const cfg = {};

  async function req(caminho, { method = 'GET', body, prefer } = {}) {
    const r = await fetch(base + caminho, {
      method, headers: prefer ? { ...cab, Prefer: prefer } : cab, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`Banco ${r.status} em ${caminho.split('?')[0]}: ${texto.slice(0, 300)}`);
    return texto ? JSON.parse(texto) : null;
  }

  const dados = {
    async perfil(id) { return (await req(`perfis?select=id,nome,aprovado,papel&id=eq.${q(id)}`))[0] || null; },
    async aprovados() { return req('perfis?select=id,nome,notif_chat&aprovado=is.true'); },
    async item(tipo, id) {
      const tabela = { aviso: 'avisos', reuniao: 'reunioes', mensagem: 'mensagens' }[tipo];
      return (await req(`${tabela}?select=*&id=eq.${Number(id)}`))[0] || null;
    },
    async canal(id) { return (await req(`canais?select=id,nome&id=eq.${Number(id)}`))[0] || null; },
    async inscricoes(ids) {
      if (!ids.length) return [];
      return req(`push_inscricoes?select=endpoint,p256dh,auth,membro_id&membro_id=in.(${ids.map(q).join(',')})`);
    },
    async removerInscricoes(endpoints) {
      for (const e of endpoints) await req(`push_inscricoes?endpoint=eq.${q(e)}`, { method: 'DELETE' });
    },
    /** true só na primeira vez (cada item notifica uma única vez). */
    async marcarEnviado(tipo, id) {
      const r = await req('push_enviados?on_conflict=tipo,item_id', {
        method: 'POST', body: [{ tipo, item_id: Number(id) }], prefer: 'resolution=ignore-duplicates,return=representation',
      });
      return Array.isArray(r) && r.length > 0;
    },
    async reunioesEntre(de, ate) {
      return req(`reunioes?select=id,titulo,inicio,local,link&inicio=gte.${q(de)}&inicio=lt.${q(ate)}&order=inicio`);
    },
    async presencas(reuniaoId) { return req(`presencas?select=membro_id,resposta&reuniao_id=eq.${Number(reuniaoId)}`); },
    /** Lê várias chaves de configuração numa consulta só (cada pedido à função faz uma ida ao banco a menos por chave). */
    async precarregar(nomes) {
      const faltam = nomes.filter((n) => !(n in cfg));
      if (!faltam.length) return;
      const linhas = await req(`config_privada?select=chave,valor&chave=in.(${faltam.map(q).join(',')})`);
      for (const n of faltam) cfg[n] = null;
      for (const l of linhas || []) if (faltam.includes(l.chave)) cfg[l.chave] = l.valor;
    },
    async config(nome) {
      if (!(nome in cfg)) cfg[nome] = ((await req(`config_privada?select=valor&chave=eq.${q(nome)}`))[0] || {}).valor ?? null;
      return cfg[nome];
    },
    /** Chaves VAPID: criadas na primeira chamada e guardadas no banco (a privada nunca sai do servidor). */
    async vapid() {
      if (vapid) return vapid;
      let guardado = await dados.config('vapid');
      if (!guardado) {
        const novas = await gerarChavesVapid();
        await req('config_privada?on_conflict=chave', {
          method: 'POST', body: [{ chave: 'vapid', valor: JSON.stringify(novas) }], prefer: 'resolution=ignore-duplicates,return=minimal',
        });
        delete cfg.vapid;
        guardado = await dados.config('vapid'); // se duas chamadas criaram ao mesmo tempo, vale a que foi gravada
      }
      const { publica, privada } = JSON.parse(guardado);
      vapid = { publica, privada, assunto: (await dados.config('vapid_assunto')) || String(urlProjeto) };
      return vapid;
    },
    async chavePublica() { return (await dados.vapid()).publica; },
  };
  return dados;
}
