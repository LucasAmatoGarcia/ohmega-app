// Supabase de mentira para testar a função de push: REST (PostgREST simplificado), /auth/v1/user
// e um "serviço de push" que decifra as mensagens com http_ece (implementação de referência da RFC 8188).
import http from 'node:http';
import crypto from 'node:crypto';
import ece from 'http_ece';

const b64u = (buf) => Buffer.from(buf).toString('base64url');

/** Cria um aparelho (como o navegador faria): chaves ECDH P-256 + segredo de 16 bytes. */
export function novoAparelho(base, nome) {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { endpoint: `${base}/push/${nome}`, p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth), ecdh, authBuf: auth };
}

function casa(linha, chave, filtro) {
  const v = linha[chave];
  const [op, ...resto] = filtro.split('.');
  const alvo = resto.join('.');
  const comp = (x) => (typeof v === 'number' ? Number(x) : x);
  switch (op) {
    case 'eq': return String(v) === alvo;
    case 'neq': return String(v) !== alvo;
    case 'is': return alvo === 'null' ? v == null : v === (alvo === 'true');
    case 'gte': return v >= comp(alvo);
    case 'gt': return v > comp(alvo);
    case 'lt': return v < comp(alvo);
    case 'lte': return v <= comp(alvo);
    case 'in': return alvo.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(v));
    default: throw new Error('filtro não suportado: ' + filtro);
  }
}
const ESPECIAIS = new Set(['select', 'order', 'limit', 'on_conflict']);
const CHAVES = { push_enviados: ['tipo', 'item_id'], config_privada: ['chave'], push_inscricoes: ['endpoint'] };

export async function criarMock({ tabelas, tokens = {}, chave = 'chave-servico' }) {
  const recebidos = []; // pushes decifrados
  const aparelhos = new Map(); // endpoint -> aparelho
  const pedidos = []; // log das chamadas REST
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (c) => partes.push(c));
    req.on('end', () => {
      const corpo = Buffer.concat(partes);
      const u = new URL(req.url, 'http://x');
      const responder = (status, dados, cab = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...cab });
        res.end(dados === undefined ? '' : JSON.stringify(dados));
      };
      try {
        if (u.pathname.startsWith('/push/')) {
          const ap = aparelhos.get(`${base}${u.pathname}`);
          if (!ap || u.pathname.startsWith('/push/saiu')) return responder(410, { erro: 'gone' });
          const claro = ece.decrypt(corpo, { version: 'aes128gcm', privateKey: ap.ecdh, authSecret: ap.authBuf });
          recebidos.push({ endpoint: ap.endpoint, cab: req.headers, msg: JSON.parse(claro.toString('utf8')) });
          return responder(201);
        }
        if (u.pathname === '/auth/v1/user') {
          const t = (req.headers.authorization || '').replace(/^Bearer /, '');
          return tokens[t] ? responder(200, { id: tokens[t] }) : responder(401, { msg: 'invalid JWT' });
        }
        const m = /^\/rest\/v1\/(\w+)$/.exec(u.pathname);
        if (!m) return responder(404, { erro: 'rota' });
        if (req.headers.apikey !== chave) return responder(401, { erro: 'apikey' });
        const tabela = m[1];
        pedidos.push({ metodo: req.method, tabela, busca: u.search, auth: req.headers.authorization || null, prefer: req.headers.prefer || null });
        const linhas = (tabelas[tabela] = tabelas[tabela] || []);
        const filtros = [...u.searchParams.entries()].filter(([k]) => !ESPECIAIS.has(k));
        const filtrar = (l) => filtros.every(([k, f]) => casa(l, k, f));
        if (req.method === 'GET') {
          let r = linhas.filter(filtrar);
          const ord = u.searchParams.get('order');
          if (ord) r = r.slice().sort((a, b) => (a[ord] > b[ord] ? 1 : -1));
          return responder(200, r);
        }
        if (req.method === 'DELETE') {
          tabelas[tabela] = linhas.filter((l) => !filtrar(l));
          return responder(204);
        }
        if (req.method === 'POST') {
          const novos = [].concat(JSON.parse(corpo.toString('utf8')));
          const prefer = req.headers.prefer || '';
          const pk = CHAVES[tabela] || ['id'];
          const inseridos = [];
          for (const n of novos) {
            const existe = linhas.some((l) => pk.every((k) => String(l[k]) === String(n[k])));
            if (existe) {
              if (prefer.includes('ignore-duplicates')) continue;
              return responder(409, { erro: 'duplicado' });
            }
            linhas.push({ ...n }); inseridos.push({ ...n });
          }
          return prefer.includes('return=representation') ? responder(201, inseridos) : responder(201);
        }
        return responder(405, {});
      } catch (e) {
        return responder(500, { erro: String(e.message || e) });
      }
    });
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    base, chave, tabelas, recebidos, pedidos,
    aparelho(nome, membro) {
      const ap = novoAparelho(base, nome);
      aparelhos.set(ap.endpoint, ap);
      (tabelas.push_inscricoes = tabelas.push_inscricoes || []).push({ endpoint: ap.endpoint, p256dh: ap.p256dh, auth: ap.auth, membro_id: membro });
      return ap;
    },
    inscricaoMorta(nome, membro) {
      tabelas.push_inscricoes.push({ endpoint: `${base}/push/saiu-${nome}`, p256dh: novoAparelho(base, 'x').p256dh, auth: b64u(crypto.randomBytes(16)), membro_id: membro });
    },
    fechar: () => new Promise((ok) => servidor.close(ok)),
  };
}
