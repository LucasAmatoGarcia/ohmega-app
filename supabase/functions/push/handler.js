// Atende as chamadas da função "push": do app (com o login do membro) e do agendador (com o segredo).
import { criarNucleo, montarCarga } from './nucleo.js';
import { criarDados } from './dados.js';
import { enviarPush, HOSTS_PUSH } from './webpush.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-segredo, x-region, traceparent, tracestate, baggage',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function iguais(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/** @param {{ url: string, chave: string, agora?: () => number, hostValido?: (url: string) => boolean }} cfg */
export function criarHandler({ url, chave, agora, hostValido = (u) => HOSTS_PUSH.test(u) }) {
  async function quemChamou(req) {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (token.split('.').length !== 3) return null; // só token de login (JWT); chave do app não identifica ninguém
    const r = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: chave } });
    if (!r.ok) { await r.body?.cancel?.().catch(() => {}); return null; }
    const u = await r.json();
    return (u && u.id) || null;
  }

  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return json(405, { erro: 'Use POST.' });
    if (!url || !chave) return json(500, { erro: 'Função sem configuração do Supabase.' });
    try {
      const pedido = await req.json().catch(() => ({}));
      const dados = criarDados(url, chave);
      await dados.precarregar(['segredo_agendador', 'fuso', 'url_app', 'vapid_assunto', 'vapid']);
      const segredo = req.headers.get('x-segredo');
      const agendador = !!segredo && iguais(segredo, (await dados.config('segredo_agendador')) || '');
      const usuario = agendador ? null : await quemChamou(req);
      const urlApp = (await dados.config('url_app')) || (await dados.config('vapid_assunto')) || '';
      const nucleo = criarNucleo({
        dados, agora, hostValido, fuso: (await dados.config('fuso')) || 'America/Cuiaba',
        enviar: async (insc, msg, op) => enviarPush(insc, montarCarga(msg, urlApp), await dados.vapid(), op),
      });
      const { status, ...corpo } = await nucleo.processar(pedido, { usuario, agendador });
      return json(status, corpo);
    } catch (e) {
      console.error('push:', e && e.message ? e.message : e);
      return json(500, { erro: 'Falha ao processar as notificações.' });
    }
  };
}
