// apura. — função do Netlify que conversa com a SEFAZ (NF-e de entrada, Ciência da Operação, "Não reconheço" e CT-e tomados).
// Roda em Node (OpenSSL), que aceita os padrões de conexão dos servidores da Receita.
// A NFS-e continua pela função do Supabase. Tudo é gravado no Supabase pelas mesmas funções do banco (RPC).
// O certificado é lido do cofre do Supabase (login do usuário ou segredo do agendamento) e decifrado aqui com
// APURA_CERT_KEY (variável do Netlify, a mesma senha usada no Supabase). Nada do certificado sai desta função.
// O Netlify limita o tempo de cada chamada: a captura anda em partes e responde "continuar" quando ainda há o que buscar.
import https from 'node:https';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { constants, X509Certificate } from 'node:crypto';
import forge from 'node-forge';
import {
  URL as SEFAZ, tag, soapDistNFe, soapDistCTe, lerRetDist, lerResNFe, lerProcNFe, lerEventoNFe, lerProcCTe,
  eventoAssinado, soapEvento, lerRetEvento, eventoOk, ieIgual, urlNfse, lerRetNfse, lerNfse,
} from '../../supabase/functions/_fonte/sefaz.js';

const SB_URL = 'https://pwtwbhizfgkxmiwzjjgc.supabase.co';
const SB_KEY = 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const ORCAMENTO_MS = 7000; // não começa uma nova consulta à SEFAZ depois disso (o Netlify encerra a chamada em ~10 s)
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// ---------------------------------------------------------------- banco (Supabase, via RPC)
async function rpc(nome, args, auth) {
  const h = { apikey: SB_KEY, 'Content-Type': 'application/json' }; if (auth) h.Authorization = auth;
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: h, body: JSON.stringify(args) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) throw new Error(j?.message || `Banco respondeu ${r.status}.`);
  return j;
}
async function decifrar(dado) {
  const seg = process.env.APURA_CERT_KEY;
  if (!seg || seg.length < 16) throw new Error('Falta cadastrar APURA_CERT_KEY nas variáveis do Netlify.');
  const k = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg)), 'AES-GCM', false, ['decrypt']);
  const u = Buffer.from(dado, 'base64');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)));
}
// .pfx → chave e certificado (o OpenSSL 3 recusa .pfx antigos; o forge lê todos)
// 1.31: cadeia na ordem que o TLS exige (empresa → AC que emitiu → AC acima), sem a raiz. Alguns .pfx vêm fora de ordem
// (ex.: Receita v4 antes da SAFEWEB v5): a Sefin aceita, mas o Ambiente Nacional (ADN) recusa com E2212
function cadeiaOrdenada(cert, certs) {
  const nome = (c) => c.subject.hash; const emissor = (c) => c.issuer.hash;
  const resto = certs.filter((c) => c !== cert && nome(c) !== emissor(c)); const ord = []; let at = cert;
  for (let k = 0; k < 6; k++) { const p = resto.find((x) => nome(x) === emissor(at) && !ord.includes(x)); if (!p) break; ord.push(p); at = p; }
  return [cert, ...ord, ...resto.filter((x) => !ord.includes(x))];
}
function abrirPfx(pfxB64, senha) {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(pfxB64)), String(senha || ''));
  const O = forge.pki.oids;
  const kb = (p12.getBags({ bagType: O.pkcs8ShroudedKeyBag })[O.pkcs8ShroudedKeyBag] || [])[0] || (p12.getBags({ bagType: O.keyBag })[O.keyBag] || [])[0];
  const certs = (p12.getBags({ bagType: O.certBag })[O.certBag] || []).map((b) => b.cert).filter(Boolean);
  if (!kb?.key || !certs.length) throw new Error('O certificado guardado não tem chave e certificado.');
  const cert = certs.find((c) => c.publicKey?.n && c.publicKey.n.equals(kb.key.n)) || certs[0];
  return {
    key: kb.key, cert, validade: cert.validity.notAfter,
    keyPem: forge.pki.privateKeyToPem(kb.key),
    certPem: cadeiaOrdenada(cert, certs).map((c) => forge.pki.certificateToPem(c)).join(''),
    certPemSo: forge.pki.certificateToPem(cert), nCadeia: cadeiaOrdenada(cert, certs).length - 1,
  };
}

// ---------------------------------------------------------------- raízes ICP-Brasil (para conferir a identidade da SEFAZ)
// Alguns servidores da Receita usam certificado ICP-Brasil e não mandam a cadeia inteira: carregamos o pacote oficial
// de certificados das ACs (raízes e intermediárias) só quando a conferência falhar, e guardamos enquanto a função estiver ativa.
let ICP = null;
function lerZip(buf) {
  const out = []; let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) return out;
  let p = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const metodo = buf.readUInt16LE(p + 10); const tam = buf.readUInt32LE(p + 20); const ln = buf.readUInt16LE(p + 28); const lx = buf.readUInt16LE(p + 30); const lc = buf.readUInt16LE(p + 32); const off = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + ln).toString('latin1'); p += 46 + ln + lx + lc;
    const ini = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28); const dado = buf.subarray(ini, ini + tam);
    try { out.push({ nome, dado: metodo === 8 ? zlib.inflateRawSync(dado) : metodo === 0 ? dado : null }); } catch { /* segue */ }
  }
  return out;
}
const paraPem = (b) => { const t = b.toString('latin1'); if (t.includes('BEGIN CERTIFICATE')) return t.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []; return ['-----BEGIN CERTIFICATE-----\n' + b.toString('base64').replace(/(.{64})/g, '$1\n').trim() + '\n-----END CERTIFICATE-----']; };
async function raizesIcp() {
  if (ICP) return ICP;
  const pems = [];
  try {
    const r = await fetch('http://acraiz.icpbrasil.gov.br/credenciadas/CertificadosAC-ICP-Brasil/ACcompactado.zip', { signal: AbortSignal.timeout(4000) });
    if (r.ok) for (const f of lerZip(Buffer.from(await r.arrayBuffer()))) if (f.dado && /\.(crt|cer|pem)$/i.test(f.nome)) pems.push(...paraPem(f.dado));
  } catch { /* segue com as raízes */ }
  if (!pems.length) {
    for (const v of ['v5', 'v10', 'v11', 'v12']) {
      try { const r = await fetch(`http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasil${v}.crt`, { signal: AbortSignal.timeout(2500) }); if (r.ok) pems.push(...paraPem(Buffer.from(await r.arrayBuffer()))); } catch { /* segue */ }
    }
  }
  ICP = pems; return pems;
}
const ERRO_CADEIA = /UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF|SELF_SIGNED_CERT_IN_CHAIN|CERT_UNTRUSTED|unable to get (local )?issuer|unable to verify the first certificate/i;

// ---------------------------------------------------------------- chamada HTTPS com o certificado da empresa
function https1(url, { metodo = 'GET', corpo = null, cert = null, ca = null, confere = true, limite = 7000 } = {}) {
  return new Promise((ok, falha) => {
    const t = Date.now(); let rq;
    const o = { method: metodo, agent: false, timeout: limite, secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT, rejectUnauthorized: confere };
    if (cert) { o.key = cert.keyPem; o.cert = cert.certPem; }
    if (ca) o.ca = [...tls.rootCertificates, ...ca];
    if (corpo) o.headers = { 'Content-Type': 'application/soap+xml; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo) };
    try {
      rq = https.request(url, o, (r) => {
        const s = r.socket; const info = { status: r.statusCode, ms: Date.now() - t, tls: s.getProtocol?.() || '', cifra: s.getCipher?.()?.name || '', confiavel: !!s.authorized, motivo: s.authorizationError ? String(s.authorizationError) : '' };
        const partes = []; r.on('data', (d) => partes.push(d)); r.on('end', () => ok({ ...info, texto: Buffer.concat(partes).toString('utf8') })); r.on('error', falha);
      });
    } catch (e) { falha(e); return; }
    rq.on('timeout', () => rq.destroy(new Error('a SEFAZ não respondeu a tempo')));
    rq.on('error', falha);
    if (corpo) rq.write(corpo);
    rq.end();
  });
}
// cadeia do servidor pelo próprio certificado dele (AIA "CA Issuers"), como o navegador faz:
// baixa só as autoridades intermediárias; a raiz tem de estar entre as confiáveis (padrão do sistema ou ICP-Brasil oficial)
const CADEIAS = new Map(); // host -> Promise<{ pems, diag }>
function certDoServidor(host, port = 443) {
  return new Promise((ok, falha) => {
    const s = tls.connect({ host, port, servername: host, rejectUnauthorized: false, secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT }, () => { const c = s.getPeerCertificate(true); s.end(); ok(c); });
    s.setTimeout(4000, () => s.destroy(new Error('o servidor não respondeu a tempo')));
    s.on('error', falha);
  });
}
const cn = (o) => (o && (o.CN || o.O)) || '';
const aiaDe = (info) => { if (!info) return []; if (typeof info === 'object') return [...(info['CA Issuers - URI'] || [])].filter((u) => /^https?:/i.test(u)); return [...String(info).matchAll(/CA Issuers - URI:(\S+)/g)].map((m) => m[1]).filter((u) => /^https?:/i.test(u)); };
async function baixarCerts(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(3000) }); if (!r.ok) throw new Error(`AIA ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  try { return [new X509Certificate(b)]; } catch { /* pode ser PKCS#7 */ }
  try {
    const t = b.toString('latin1'); const der = t.includes('-----BEGIN') ? forge.util.decode64(t.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')) : t;
    const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(der));
    return (p7.certificates || []).map((c) => new X509Certificate(forge.pki.certificateToPem(c)));
  } catch { throw new Error('formato do certificado da autoridade não reconhecido'); }
}
function cadeiaAia(host, port = 443) {
  const chave = host + ':' + port;
  if (!CADEIAS.has(chave)) CADEIAS.set(chave, (async () => {
    const diag = { emissor: '', aia: [], intermediarias: [] }; const pems = [];
    const c = await certDoServidor(host, port);
    diag.emissor = cn(c.issuer);
    let ult = c; const vistos = new Set(); // último certificado que o servidor mandou
    while (ult.issuerCertificate && ult.issuerCertificate !== ult && !vistos.has(ult.fingerprint256)) { vistos.add(ult.fingerprint256); ult = ult.issuerCertificate; }
    let urls = aiaDe(ult.infoAccess);
    for (let n = 0; n < 4 && urls.length; n++) {
      diag.aia.push(urls[0]);
      const xs = await baixarCerts(urls[0]); const x = xs[0]; if (!x) break;
      if (x.subject === x.issuer) break; // raiz: não entra pela AIA (só as raízes confiáveis valem)
      pems.push(x.toString()); diag.intermediarias.push((x.subject.match(/CN=([^\n]+)/) || [])[1] || x.subject);
      urls = aiaDe(x.infoAccess);
    }
    return { pems, diag };
  })().catch((e) => { CADEIAS.delete(chave); throw e; }));
  return CADEIAS.get(chave);
}
// confere a identidade do servidor; se faltar a cadeia, completa (ICP-Brasil + intermediárias pela AIA) e tenta de novo
async function seguro(url, opts) {
  const u = new URL(url); const host = u.hostname; const port = Number(u.port) || 443;
  try { return await https1(url, { ...opts, ca: ICP ? [...ICP, ...(EXTRA.get(host) || [])] : null }); }
  catch (e) {
    if (!ERRO_CADEIA.test(String(e?.code || '') + ' ' + String(e?.message || ''))) throw e;
    let diag = {};
    try {
      const [icp, aia] = await Promise.all([raizesIcp(), cadeiaAia(host, port).catch((x) => ({ pems: [], diag: { falha: String(x?.message || x) } }))]);
      diag = { ...aia.diag, raizesIcp: icp.length }; EXTRA.set(host, aia.pems);
      return await https1(url, { ...opts, ca: [...icp, ...aia.pems] });
    } catch (e2) {
      if (!ERRO_CADEIA.test(String(e2?.code || '') + ' ' + String(e2?.message || ''))) throw e2;
      e2.diag = diag; throw e2;
    }
  }
}
const EXTRA = new Map(); // host -> intermediárias já baixadas
async function soap(cert, url, corpo, resta) {
  const r = await seguro(url, { metodo: 'POST', corpo, cert, limite: Math.max(2500, Math.min(7000, resta())) });
  if (r.status >= 400 && !/<(?:\w+:)?Envelope/.test(r.texto)) throw new Error(`a SEFAZ respondeu ${r.status}`);
  return r.texto;
}

// ---------------------------------------------------------------- utilidades
const gunzipB64 = (s) => zlib.gunzipSync(Buffer.from(s, 'base64')).toString('utf8');
const gzipB64 = (t) => zlib.gzipSync(Buffer.from(t, 'utf8')).toString('base64');
const sha1b64 = async (t) => { const md = forge.md.sha1.create(); md.update(t, 'utf8'); return forge.util.encode64(md.digest().getBytes()); };
const maior = (a, b) => (BigInt(a || 0) >= BigInt(b || 0) ? a : b);
const hora = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const espera61 = () => new Date(Date.now() + 61 * 60e3).toISOString();
// resposta da SEFAZ em português claro (código, motivo e posição na fila)
function explica(nome, r, ult, prox) {
  const ate = prox ? ` Próxima consulta às ${hora(new Date(prox))}.` : '';
  const fila = r.maxNSU && r.maxNSU !== '0' ? ` Fila da SEFAZ até o NSU ${Number(r.maxNSU)}; o apura. está no ${Number(ult)}.` : '';
  if (r.cStat === '137') return `${nome}: fila em dia (SEFAZ 137 – nenhum documento novo).${fila}${ate}`;
  if (r.cStat === '656') return `${nome}: SEFAZ 656 – limite de consultas deste CNPJ atingido (outro sistema também consulta). O apura. continua do NSU ${Number(ult)}, sem pular notas.${ate}`;
  return `${nome}: SEFAZ ${r.cStat} – ${r.xMotivo}.${ate}`;
}
function assinador(cert) {
  const certB64 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(cert.cert)).getBytes());
  const assinarB64 = async (t) => { const md = forge.md.sha1.create(); md.update(t, 'utf8'); return forge.util.encode64(cert.key.sign(md)); };
  return { sha1b64, assinarB64, certB64 };
}
async function abrirEmpresa(empresa, auth, segredo) {
  const base = await rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: segredo || null }, auth);
  if (!base?.dado) throw new Error('Cadastre o certificado digital desta empresa (Cadastro › Certificado digital).');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado));
  const cert = abrirPfx(pfx, senha);
  if (cert.validade < new Date()) throw new Error('O certificado desta empresa está vencido.');
  return { base, cert };
}

// ---------------------------------------------------------------- captura (uma parte)
async function capturar(empresa, servicos, auth, segredo, t0) {
  const resta = () => ORCAMENTO_MS - (Date.now() - t0); const tempo = () => resta() > 1500;
  const { base, cert } = await abrirEmpresa(empresa, auth, segredo);
  const cnpj = String(base.cnpj); const uf = base.uf || 'PB'; const ie = base.ie || '';
  // só entra o que é deste estabelecimento: CNPJ completo e IE do destinatário/tomador
  const ign = { nfe: 0, cte: 0 }; const ignorar = (t, ch) => { ign[t]++; if (ch) add({ tipo: t, chave: ch, situacao: 'ignorada' }); };
  const notas = new Map(); const estado = {}; const msgs = []; const falhas = []; let continuar = false;
  const conta = { nfe: 0, cte: 0, nfse_prest: 0, nfse_tom: 0, canceladas: 0 };
  const add = (n) => { const k = n.tipo + n.chave; const a = notas.get(k); if (!a || (n.situacao !== 'resumo' && a.situacao === 'resumo') || n.situacao === 'cancelada') notas.set(k, { ...(a || {}), ...n }); };
  const falhou = (sv, nome, e) => { falhas.push(sv); msgs.push(`${nome}: sem conexão com a SEFAZ (${String(e?.message || e).slice(0, 200)})`); };
  const agora = new Date();

  // NF-e de entrada
  if (servicos.includes('nfe')) try {
    const st = base.estado?.nfe || {}; let ult = st.ult_nsu || '0'; let prox = st.prox || null; let res = ''; let mexeu = false; let esperando = false; let ultR = null;
    if (prox && new Date(prox) > agora) { esperando = true; msgs.push(`NF-e: aguardando a liberação da SEFAZ até ${hora(new Date(prox))} (o motivo está em “Última resposta da SEFAZ”).`); }
    else {
      prox = null; let fim = false;
      while (tempo()) {
        const r = lerRetDist(await soap(cert, SEFAZ.nfeDist, soapDistNFe({ cnpj, uf, ultNSU: ult }), resta)); mexeu = true; ultR = r;
        if (r.cStat === '137') { prox = espera61(); ult = maior(ult, r.ultNSU); res = explica('NF-e', r, ult, prox); fim = true; break; }
        if (r.cStat !== '138') { if (r.cStat === '656') prox = espera61(); res = explica('NF-e', r, ult, prox); fim = true; break; }
        for (const d of r.docs) {
          const x = gunzipB64(d.b64);
          if (d.schema.startsWith('resNFe')) add({ ...lerResNFe(x), nsu: d.nsu });
          else if (d.schema.startsWith('procNFe')) { const n = lerProcNFe(x); if (n.dest_cnpj === cnpj && ieIgual(n.dest_ie, ie)) { delete n.dest_ie; add({ ...n, nsu: d.nsu, manifestada: true, xml_gz: gzipB64(x) }); } else ign.nfe++; }
          else if (/Evento/i.test(d.schema)) { const ev = lerEventoNFe(x); if (ev.cancelamento && ev.chave) { add({ tipo: 'nfe', chave: ev.chave, situacao: 'cancelada' }); conta.canceladas++; } }
        }
        ult = maior(ult, r.ultNSU);
        if (BigInt(r.ultNSU || 0) >= BigInt(r.maxNSU || 0)) { fim = true; res = `NF-e: fila lida até o NSU ${Number(ult)} (SEFAZ 138 – documentos recebidos).`; break; }
      }
      if (!fim) { continuar = true; if (ultR) res = `NF-e: lendo a fila da SEFAZ (NSU ${Number(ult)} de ${Number(ultR.maxNSU || ult)}).`; }
    }
    // Ciência da Operação nas notas que só têm o resumo (libera o XML completo)
    const novasRes = [...notas.values()].filter((n) => n.tipo === 'nfe' && n.situacao === 'resumo' && !n.manifestada).map((n) => n.chave);
    const pend = [...new Set([...(base.pendentes || []), ...novasRes])];
    const manifestadas = [];
    if (pend.length && tempo()) {
      try {
        const ass = assinador(cert); const lote = pend.slice(0, 20); const evs = [];
        for (const ch of lote) evs.push(await eventoAssinado({ cnpj, chave: ch, tpEvento: 210210 }, ass));
        const ret = lerRetEvento(await soap(cert, SEFAZ.nfeEvento, soapEvento(evs), resta));
        for (const e of ret.eventos) if (eventoOk(e.cStat)) manifestadas.push(e.chave);
        if (!ret.eventos.length && ret.cStat) msgs.push(`Ciência da Operação: ${ret.cStat} ${ret.xMotivo}`);
        if (pend.length > lote.length) continuar = true;
      } catch (e) { msgs.push('Ciência da Operação não enviada: ' + String(e?.message || e).slice(0, 200)); }
      for (const ch of manifestadas) { const n = notas.get('nfe' + ch); if (n) n.manifestada = true; }
      if (manifestadas.length) { await rpc('apura_cap_manifestadas', { p_empresa: empresa, p_chaves: manifestadas, p_segredo: segredo || null }, auth); continuar = true; }
    } else if (pend.length) continuar = true;
    // XML completo das já manifestadas (consulta por chave), em partes
    const buscar = [...new Set(base.semXml || [])];
    let feitas = 0;
    for (const ch of buscar) {
      if (!tempo()) { continuar = true; break; }
      const r = lerRetDist(await soap(cert, SEFAZ.nfeDist, soapDistNFe({ cnpj, uf, chave: ch }), resta)); feitas++;
      for (const d of r.docs) if (d.schema.startsWith('procNFe')) { const x = gunzipB64(d.b64); const n = lerProcNFe(x); if (n.dest_cnpj === cnpj && ieIgual(n.dest_ie, ie)) { delete n.dest_ie; add({ ...n, manifestada: true, xml_gz: gzipB64(x) }); } else ignorar('nfe', ch); }
    }
    void feitas; void mexeu;
    if (!esperando) estado.nfe = { ult_nsu: ult, prox, resultado: res }; // na espera, a última resposta guardada continua valendo
    if (res) msgs.push(res);
  } catch (e) { falhou('nfe', 'NF-e', e); }

  // CT-e (só os tomados pela empresa)
  if (servicos.includes('cte')) {
    if (!tempo()) continuar = true;
    else try {
      const st = base.estado?.cte || {}; let ult = st.ult_nsu || '0'; let prox = st.prox || null; let res = ''; let esperando = false; let ultR = null;
      if (prox && new Date(prox) > agora) { esperando = true; msgs.push(`CT-e: aguardando a liberação da SEFAZ até ${hora(new Date(prox))} (o motivo está em “Última resposta da SEFAZ”).`); }
      else {
        prox = null; let fim = false;
        while (tempo()) {
          const r = lerRetDist(await soap(cert, SEFAZ.cteDist, soapDistCTe({ cnpj, uf, ultNSU: ult }), resta)); ultR = r;
          if (r.cStat === '137') { prox = espera61(); ult = maior(ult, r.ultNSU); res = explica('CT-e', r, ult, prox); fim = true; break; }
          if (r.cStat !== '138') { if (r.cStat === '656') prox = espera61(); res = explica('CT-e', r, ult, prox); fim = true; break; }
          for (const d of r.docs) {
            const x = gunzipB64(d.b64);
            if (/procCTe/i.test(d.schema)) { const n = lerProcCTe(x, cnpj); if (n.tomadora && ieIgual(n.dest_ie, ie)) { delete n.tomadora; delete n.dest_ie; add({ ...n, nsu: d.nsu, xml_gz: gzipB64(x) }); } else ign.cte++; }
            else if (/Evento/i.test(d.schema) && /<tpEvento>110111<\/tpEvento>/.test(x)) { const ch = tag(x, 'chCTe'); if (ch) add({ tipo: 'cte', chave: ch.trim(), situacao: 'cancelada' }); }
          }
          ult = maior(ult, r.ultNSU);
          if (BigInt(r.ultNSU || 0) >= BigInt(r.maxNSU || 0)) { fim = true; res = `CT-e: fila lida até o NSU ${Number(ult)} (SEFAZ 138 – documentos recebidos).`; break; }
        }
        if (!fim) { continuar = true; if (ultR) res = `CT-e: lendo a fila da SEFAZ (NSU ${Number(ult)} de ${Number(ultR.maxNSU || ult)}).`; }
      }
      if (!esperando) estado.cte = { ult_nsu: ult, prox, resultado: res }; if (res) msgs.push(res);
    } catch (e) { falhou('cte', 'CT-e', e); }
  }

  // 1.31: NFS-e (Ambiente de Dados Nacional) pelo Node/OpenSSL, o mesmo caminho da emissão, que o sistema nacional aceita
  if (servicos.includes('nfse')) try {
    const st = base.estado?.nfse || {}; let nsu = Number(st.ult_nsu || 0); let res = ''; let acabou = false;
    // 1.31: formas de perguntar — com ou sem as autoridades intermediárias junto do certificado (o ADN confere a lista de
    // revogação de cada certificado recebido; E2214 = não conseguiu) × com/sem cnpjConsulta. Guarda a que funcionou.
    const FORMAS = [['so', 0], ['so', 2], ['cadeia', 0], ['cadeia', 2], ['so', 1], ['cadeia', 1]];
    let fi = Math.max(0, FORMAS.findIndex((f) => f[0] === st.modo && f[1] === st.jeito)); let [modo, jeito] = FORMAS[fi]; let tentativas = [];
    const certSo = { ...cert, certPem: cert.certPemSo };
    while (tempo()) {
      const r = await seguro(urlNfse(nsu + 1, cnpj, jeito), { metodo: 'GET', cert: modo === 'so' ? certSo : cert, limite: Math.max(2500, Math.min(6000, resta())) });
      let j = null; try { j = JSON.parse(r.texto); } catch { /* sem corpo */ }
      if (r.status >= 400 && r.status !== 404) {
        const er = j?.Erros?.[0] || j?.erros?.[0]; const cod = er?.Codigo || er?.codigo || '';
        tentativas.push(`${modo === 'so' ? 'só certificado' : 'com cadeia (' + cert.nCadeia + ')'}/${jeito}: ${r.status}${cod ? ' ' + cod : ''}`);
        // recusa de certificado/parâmetro antes de ler qualquer página: tenta a próxima forma antes de desistir
        if (!tentativas.some((x) => x.startsWith('ok')) && tentativas.length < FORMAS.length && tempo() && /E22(1\d|4\d)|cadeia|certific/i.test(cod + ' ' + (er?.Descricao || ''))) { fi = (fi + 1) % FORMAS.length; [modo, jeito] = FORMAS[fi]; continue; }
        res = `NFS-e: o Ambiente Nacional respondeu ${r.status}${cod ? ' (' + cod + ')' : ''}${er?.Descricao || er?.descricao ? ' · ' + (er.Descricao || er.descricao) : ''}.${tentativas.length > 1 ? ' [tentativas: ' + tentativas.join(' | ') + ']' : ''}`; falhas.push('nfse'); break;
      }
      if (!tentativas.some((x) => x.startsWith('ok'))) tentativas.push('ok ' + jeito);
      const ret = lerRetNfse(j); if (!ret.docs.length) { acabou = true; break; }
      for (const d of ret.docs) {
        nsu = Math.max(nsu, Number(d.nsu) || nsu);
        if (!d.b64) continue;
        const x = gunzipB64(d.b64);
        if (/EVENTO/i.test(d.tipo)) { if (/<(?:\w+:)?e101101>|101101/.test(x) && d.chave) add({ tipo: 'nfse_prest', chave: d.chave, situacao: 'cancelada' }); continue; }
        const n = lerNfse(x, cnpj); if (!n.ok) continue; delete n.ok; if (!n.chave) n.chave = d.chave;
        add({ ...n, nsu: d.nsu, xml_gz: gzipB64(x) });
      }
    }
    if (!acabou && !res) continuar = true;
    estado.nfse = { ult_nsu: String(nsu), prox: null, jeito, modo, resultado: res || (acabou ? `NFS-e: lidas até o NSU ${nsu}.` : `NFS-e: lendo (NSU ${nsu}).`) }; if (res) msgs.push(res);
  } catch (e) { falhas.push('nfse'); msgs.push(`NFS-e: sem conexão com o Ambiente Nacional (${String(e?.message || e).slice(0, 200)})`); }

  if (ign.nfe) msgs.push(`${ign.nfe} NF-e ignorada(s): a empresa não é a destinatária (CNPJ/IE de outro estabelecimento, transportadora ou só autorizada a baixar o XML)`);
  if (ign.cte) msgs.push(`${ign.cte} CT-e ignorado(s): a empresa não é a tomadora deste estabelecimento`);
  if (base.cert_matriz) msgs.push('Certificado da matriz');
  const lista = [...notas.values()].filter((n) => n.chave);
  for (const n of lista) { if (n.situacao === 'cancelada' || n.situacao === 'ignorada') continue; if (n.tipo in conta) conta[n.tipo]++; }
  await rpc('apura_cap_gravar', { p_empresa: empresa, p_notas: lista, p_estado: estado, p_segredo: segredo || null }, auth);
  if (falhas.length) continuar = false;
  return { empresa, conta, total: lista.length, chaves: lista.filter((n) => n.situacao !== 'cancelada' && n.situacao !== 'ignorada').map((n) => n.tipo + ':' + n.chave), canceladas: lista.filter((n) => n.situacao === 'cancelada').map((n) => n.tipo + ':' + n.chave), ignoradas: lista.filter((n) => n.situacao === 'ignorada').map((n) => n.tipo + ':' + n.chave), mensagens: msgs, falhas, servicos, continuar };
}

// busca pela chave (não depende da fila): NF-e que o apura. conhece pelo SPED, pelo Fronteira ou por lista colada
async function porChave(empresa, chaves, auth, t0) {
  const resta = () => ORCAMENTO_MS - (Date.now() - t0); const tempo = () => resta() > 1500;
  const { base, cert } = await abrirEmpresa(empresa, auth, null);
  const cnpj = String(base.cnpj); const uf = base.uf || 'PB'; const ie = base.ie || '';
  const feitas = [], completas = [], resumos = [], fora = [], naoAchou = []; const notas = []; let parou = '';
  for (const ch of chaves) {
    if (!/^\d{44}$/.test(ch) || ch.slice(20, 22) !== '55') { feitas.push(ch); naoAchou.push({ chave: ch, motivo: 'não é chave de NF-e (modelo 55)' }); continue; }
    if (!tempo()) break;
    const r = lerRetDist(await soap(cert, SEFAZ.nfeDist, soapDistNFe({ cnpj, uf, chave: ch }), resta));
    if (r.cStat === '656') { parou = explica('NF-e', r, '0', espera61()); break; }
    feitas.push(ch);
    if (r.cStat !== '138') { naoAchou.push({ chave: ch, motivo: `SEFAZ ${r.cStat} – ${r.xMotivo}` }); continue; }
    let achou = false;
    for (const d of r.docs) {
      const x = gunzipB64(d.b64);
      if (d.schema.startsWith('procNFe')) { const n = lerProcNFe(x); achou = true; if (n.dest_cnpj === cnpj && ieIgual(n.dest_ie, ie)) { delete n.dest_ie; notas.push({ ...n, manifestada: true, xml_gz: gzipB64(x) }); completas.push(ch); } else fora.push(ch); }
      else if (d.schema.startsWith('resNFe')) { achou = true; notas.push({ ...lerResNFe(x) }); resumos.push(ch); }
    }
    if (!achou) naoAchou.push({ chave: ch, motivo: 'a SEFAZ não devolveu o documento' });
  }
  // Ciência nas que vieram só com o resumo: na próxima busca o XML completo já vem
  let manifestadas = [];
  if (resumos.length && tempo()) {
    try {
      const ass = assinador(cert); const evs = [];
      for (const ch of resumos.slice(0, 20)) evs.push(await eventoAssinado({ cnpj, chave: ch, tpEvento: 210210 }, ass));
      const ret = lerRetEvento(await soap(cert, SEFAZ.nfeEvento, soapEvento(evs), resta));
      manifestadas = ret.eventos.filter((e) => eventoOk(e.cStat)).map((e) => e.chave);
    } catch { /* tenta na próxima */ }
  }
  for (const n of notas) if (manifestadas.includes(n.chave)) n.manifestada = true;
  if (notas.length) await rpc('apura_cap_gravar', { p_empresa: empresa, p_notas: notas, p_estado: {}, p_segredo: null }, auth);
  return { ok: true, feitas, completas, resumos, rebuscar: manifestadas, fora, naoAchou, parou };
}

// manifestação avulsa (ex.: "Operação não Realizada" de uma nota que a empresa não reconhece)
async function manifestar(empresa, chave, tpEvento, just, auth, t0) {
  const resta = () => ORCAMENTO_MS + 1500 - (Date.now() - t0);
  const { base, cert } = await abrirEmpresa(empresa, auth, null);
  const ev = await eventoAssinado({ cnpj: String(base.cnpj), chave, tpEvento, just }, assinador(cert));
  const ret = lerRetEvento(await soap(cert, SEFAZ.nfeEvento, soapEvento([ev]), resta));
  const e = ret.eventos[0] || { cStat: ret.cStat, xMotivo: ret.xMotivo };
  return { ok: eventoOk(e.cStat), cStat: e.cStat, xMotivo: e.xMotivo };
}

// teste de conexão: sem e com o certificado, conferindo a identidade do servidor; não grava nada
async function testar(empresa, auth) {
  let cert = null; let semCert = '';
  try { cert = (await abrirEmpresa(empresa, auth, null)).cert; } catch (e) { semCert = String(e?.message || e); }
  const alvos = [
    { nome: 'NF-e · Distribuição (Ambiente Nacional)', url: SEFAZ.nfeDist + '?wsdl' },
    { nome: 'NF-e · Eventos (Ciência da Operação)', url: SEFAZ.nfeEvento + '?wsdl' },
    { nome: 'CT-e · Distribuição', url: SEFAZ.cteDist + '?wsdl' },
  ];
  const tenta = async (opts) => { try { const r = await seguro(opts.url, { cert: opts.cert, limite: 4000 }); return { ok: true, status: r.status, ms: r.ms, tls: r.tls, cifra: r.cifra, motivo: r.confiavel ? 'identidade conferida' : r.motivo }; } catch (e) { const d = e?.diag; const extra = d ? ` · emissor do servidor: ${d.emissor || '?'} · AIA: ${(d.aia || []).join(', ') || 'nenhuma'} · intermediárias baixadas: ${(d.intermediarias || []).join(', ') || 'nenhuma'} · raízes ICP-Brasil carregadas: ${d.raizesIcp ?? 0}${d.falha ? ' · falha: ' + d.falha : ''}` : ''; return { ok: false, erro: String(e?.code ? e.code + ': ' : '') + String(e?.message || e).slice(0, 220) + extra }; } };
  const testes = await Promise.all(alvos.map(async (a) => {
    const [sem, com] = await Promise.all([tenta({ url: a.url }), cert ? tenta({ url: a.url, cert }) : Promise.resolve({ ok: false, erro: semCert })]);
    return { nome: a.nome, sem, com };
  }));
  let rede = {};
  try { const r = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(2000) }); const j = await r.json(); rede = { ip: j.ip, pais: j.country, cidade: j.city }; } catch { /* sem informação */ }
  return { ok: true, via: 'netlify', regiao: process.env.AWS_REGION || '', ...rede, testes };
}

// madrugada: uma empresa por vez, enquanto houver tempo
async function automatico(segredo, t0) {
  const out = [];
  while (Date.now() - t0 < ORCAMENTO_MS - 2500) {
    const id = await rpc('apura_sefaz_fila', { p_segredo: segredo });
    if (!id) break;
    let terminou = true;
    try { const r = await capturar(id, ['nfe', 'cte'], null, segredo, t0); terminou = !r.continuar; out.push({ empresa: id, conta: r.conta, falhas: r.falhas, continuar: r.continuar }); }
    catch (e) { out.push({ empresa: id, erro: String(e?.message || e).slice(0, 200) }); }
    await rpc('apura_sefaz_fim', { p_segredo: segredo, p_empresa: id, p_terminou: terminou });
    if (!terminou) break;
  }
  return out;
}

export default async (req) => {
  const t0 = Date.now();
  if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
  const b = await req.json().catch(() => ({}));
  const segredo = req.headers.get('x-apura-cron');
  const auth = req.headers.get('authorization') || '';
  const conta = () => rpc('apura_sefaz_conta', { p_ms: Date.now() - t0, p_segredo: segredo || null }, segredo ? null : auth).catch(() => null);
  try {
    if (segredo) { const r = await automatico(segredo, t0); await conta(); return resp({ ok: true, automatico: true, resultado: r }); }
    if (!/^Bearer\s+\S+/.test(auth)) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
    let r;
    if (b.acao === 'testar') r = await testar(b.empresa_id, auth);
    else if (b.acao === 'chaves') r = await porChave(b.empresa_id, (b.chaves || []).slice(0, 40), auth, t0);
    else if (b.acao === 'manifestar') r = await manifestar(b.empresa_id, b.chave, Number(b.tpEvento), b.just, auth, t0);
    else if (b.acao === 'capturar') r = { ok: true, ...(await capturar(b.empresa_id, (b.servicos || ['nfe', 'cte']).filter((s) => s === 'nfe' || s === 'cte' || s === 'nfse'), auth, null, t0)) };
    else return resp({ erro: 'Ação desconhecida.' }, 400);
    await conta();
    return resp(r);
  } catch (e) { await conta(); return resp({ erro: String(e?.message || e) }, 400); }
};
