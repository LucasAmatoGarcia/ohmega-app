// Web Push sem dependências, só com WebCrypto (roda no Deno do Supabase e no Node):
// criptografia aes128gcm (RFC 8291) e assinatura VAPID (RFC 8292).
const te = new TextEncoder();

export function b64url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function deB64url(txt) {
  const s = String(txt).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Serviços de push dos navegadores (Google/Chrome/Android, Apple/Safari/iPhone, Mozilla/Firefox, Microsoft/Edge).
 *  A função só envia para eles: uma inscrição apontando para outro servidor é ignorada. */
export const HOSTS_PUSH = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//i;

function juntar(...partes) {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { out.set(p, i); i += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, bytes) {
  const chave = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, chave, bytes * 8));
}

/** Par de chaves VAPID: a pública vai para o navegador; a privada (JWK) fica só no servidor. */
export async function gerarChavesVapid() {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publica = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', par.privateKey);
  return { publica: b64url(publica), privada: JSON.stringify({ kty, crv, x, y, d }) };
}

/** Cifra a mensagem para uma inscrição (p256dh e auth vêm do navegador). Retorna o corpo aes128gcm. */
export async function cifrar(texto, p256dh, auth, rs = 4096) {
  const uaPublica = deB64url(p256dh);
  const segredo = deB64url(auth);
  if (uaPublica.length !== 65 || uaPublica[0] !== 4 || segredo.length < 16) throw new Error('Inscrição de push inválida.');
  const efemera = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublica = new Uint8Array(await crypto.subtle.exportKey('raw', efemera.publicKey));
  const uaChave = await crypto.subtle.importKey('raw', uaPublica, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const compartilhado = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaChave }, efemera.privateKey, 256));
  const ikm = await hkdf(segredo, compartilhado, juntar(te.encode('WebPush: info\0'), uaPublica, asPublica), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const claro = juntar(te.encode(texto), new Uint8Array([2])); // 0x02 = último (e único) registro
  if (claro.length + 16 > rs) throw new Error('Mensagem de push grande demais.');
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, claro));
  const cab = new Uint8Array(21);
  cab.set(salt, 0);
  new DataView(cab.buffer).setUint32(16, rs);
  cab[20] = asPublica.length;
  return juntar(cab, asPublica, cifrado);
}

/** JWT VAPID (ES256) válido por 12 h para o serviço de push do endpoint. */
export async function tokenVapid(endpoint, vapid, agora = Date.now()) {
  const cab = b64url(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const dados = b64url(te.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: vapid.assunto,
  })));
  const chave = await crypto.subtle.importKey('jwk', JSON.parse(vapid.privada), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const ass = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave, te.encode(`${cab}.${dados}`)));
  return `${cab}.${dados}.${b64url(ass)}`;
}

/**
 * Envia uma notificação. inscricao = { endpoint, p256dh, auth }; vapid = { publica, privada, assunto }.
 * Retorna { ok, status, expirada } — expirada = o aparelho saiu (404/410) e a inscrição pode ser apagada.
 */
export async function enviarPush(inscricao, mensagem, vapid, { ttl = 86400, urgencia = 'normal', topico } = {}) {
  const texto = typeof mensagem === 'string' ? mensagem : JSON.stringify(mensagem);
  const corpo = await cifrar(texto, inscricao.p256dh, inscricao.auth);
  const cab = {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(ttl),
    Urgency: urgencia,
    Authorization: `vapid t=${await tokenVapid(inscricao.endpoint, vapid)}, k=${vapid.publica}`,
  };
  if (topico) cab.Topic = String(topico).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const r = await fetch(inscricao.endpoint, { method: 'POST', headers: cab, body: corpo });
  const detalhe = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 200);
  if (r.ok) await r.body?.cancel?.().catch(() => {});
  return { ok: r.ok, status: r.status, expirada: r.status === 404 || r.status === 410, detalhe };
}
