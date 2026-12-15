// apura. — função do Netlify que conversa com a SEFAZ (NF-e e CT-e).
// Roda em Node (OpenSSL), que aceita os padrões de conexão dos servidores da Receita.
// Etapa 1 (1.10.4): só o "Testar conexão" — não baixa nem grava notas e não envia eventos.
// O certificado é lido do cofre do Supabase com o login do usuário e decifrado aqui com APURA_CERT_KEY
// (variável de ambiente do Netlify, a mesma senha usada no Supabase).
import https from 'node:https';
import { constants } from 'node:crypto';
import forge from 'node-forge';

const SB_URL = 'https://pwtwbhizfgkxmiwzjjgc.supabase.co';
const SB_KEY = 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const ALVOS = [
  { nome: 'NF-e · Distribuição (Ambiente Nacional)', url: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx?wsdl' },
  { nome: 'NF-e · Eventos (Ciência da Operação)', url: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx?wsdl' },
  { nome: 'CT-e · Distribuição', url: 'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx?wsdl' },
];
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function carregar(auth, empresa) {
  const r = await fetch(SB_URL + '/rest/v1/rpc/apura_cap_carregar', { method: 'POST', headers: { apikey: SB_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_empresa: empresa, p_segredo: null }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.message || 'Sem acesso a esta empresa.');
  return j;
}
async function decifrar(dado) {
  const seg = process.env.APURA_CERT_KEY;
  if (!seg || seg.length < 16) throw new Error('Falta cadastrar APURA_CERT_KEY nas variáveis de ambiente do Netlify.');
  const k = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg)), 'AES-GCM', false, ['decrypt']);
  const u = Buffer.from(dado, 'base64');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)));
}
// .pfx → chave e certificado em PEM (o OpenSSL 3 recusa .pfx antigos; o forge lê todos)
function pem(pfxB64, senha) {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(pfxB64)), String(senha || ''));
  const O = forge.pki.oids;
  const kb = (p12.getBags({ bagType: O.pkcs8ShroudedKeyBag })[O.pkcs8ShroudedKeyBag] || [])[0] || (p12.getBags({ bagType: O.keyBag })[O.keyBag] || [])[0];
  const certs = (p12.getBags({ bagType: O.certBag })[O.certBag] || []).map((b) => b.cert).filter(Boolean);
  const cert = certs.find((c) => c.publicKey?.n && c.publicKey.n.equals(kb.key.n)) || certs[0];
  return { key: forge.pki.privateKeyToPem(kb.key), cert: [cert, ...certs.filter((c) => c !== cert)].map((c) => forge.pki.certificateToPem(c)).join('') };
}
function tentar(url, extra) {
  return new Promise((ok) => {
    const t = Date.now(); let rq;
    try { rq = https.request(url, { method: 'GET', agent: false, timeout: 7000, rejectUnauthorized: false, secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT, ...extra }, (r) => {
      const s = r.socket;
      ok({ ok: true, status: r.statusCode, ms: Date.now() - t, tls: s.getProtocol?.() || '', cifra: s.getCipher?.()?.name || '', confiavel: !!s.authorized, motivo: s.authorizationError ? String(s.authorizationError) : '' });
      r.resume(); rq.destroy();
    });
    } catch (e) { ok({ ok: false, erro: 'Certificado não aceito: ' + String(e?.message || e).slice(0, 200), ms: 0 }); return; }
    rq.on('timeout', () => rq.destroy(new Error('tempo esgotado (7 s)')));
    rq.on('error', (e) => ok({ ok: false, erro: String(e?.message || e).slice(0, 240), ms: Date.now() - t }));
    rq.end();
  });
}

export default async (req) => {
  if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
  const b = await req.json().catch(() => ({}));
  if (b.acao !== 'testar') return resp({ erro: 'Ação não disponível nesta etapa.' }, 400);
  let cert = null; let semCert = '';
  try {
    const base = await carregar(auth, b.empresa_id);
    if (!base?.dado) semCert = 'Empresa sem certificado cadastrado.';
    else { const { pfx, senha } = JSON.parse(await decifrar(base.dado)); cert = pem(pfx, senha); }
  } catch (e) { semCert = String(e?.message || e); }
  const testes = await Promise.all(ALVOS.map(async (a) => {
    const [sem, com] = await Promise.all([tentar(a.url, {}), cert ? tentar(a.url, { key: cert.key, cert: cert.cert }) : Promise.resolve({ ok: false, erro: semCert, ms: 0 })]);
    return { nome: a.nome, sem, com };
  }));
  let rede = {};
  try { const r = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(2500) }); const j = await r.json(); rede = { ip: j.ip, pais: j.country, cidade: j.city }; } catch { /* sem informação */ }
  return resp({ ok: true, via: 'netlify', regiao: process.env.AWS_REGION || '', ...rede, testes });
};
