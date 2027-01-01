// apura. — Edge Function "apura-captura": baixa pelo certificado as NF-e de entrada, os CT-e tomados e as NFS-e
// (padrão nacional) de uma empresa; faz a Ciência da Operação para liberar o XML completo; registra eventos.
// Chamada pelo navegador (com o login) ou pelo agendamento de madrugada (com o segredo do banco).
// Montado a partir de supabase/functions/_fonte.
import forge from 'npm:node-forge@1.3.1';
import { createClient } from 'npm:@supabase/supabase-js@2';
// @@BASE@@
// @@SEFAZ@@

const LIMITE_MS = 120000; // margem para o limite de 150 s da função
let CA_ICP = null;        // raízes ICP-Brasil (carregadas só se o servidor da SEFAZ pedir)
async function raizesIcp() {
  if (CA_ICP) return CA_ICP;
  const urls = ['http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv5.crt', 'http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv10.crt', 'http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv11.crt', 'http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasilv12.crt'];
  const pems = [];
  for (const u of urls) {
    try {
      const r = await fetch(u); if (!r.ok) continue; const der = new Uint8Array(await r.arrayBuffer());
      const txt = new TextDecoder().decode(der);
      pems.push(txt.includes('BEGIN CERTIFICATE') ? txt : '-----BEGIN CERTIFICATE-----\n' + b64(der).replace(/(.{64})/g, '$1\n') + '\n-----END CERTIFICATE-----\n');
    } catch { /* segue */ }
  }
  CA_ICP = pems; return pems;
}
// cadeia do certificado: alguns .pfx vêm só com o certificado da empresa, sem as autoridades intermediárias,
// e o Ambiente Nacional da NFS-e recusa ("Erro Cadeia de Certificação"). Completa pela URL do emissor (AIA) do próprio certificado.
const CADEIA = new Map();
// DER simples: devolve [tag, início do conteúdo, fim] de cada elemento a partir de "pos"
function derLer(b, pos) {
  const tagb = b[pos]; let len = b[pos + 1]; let p = pos + 2;
  if (len === 0x80) return null; // tamanho indefinido (BER): tratado à parte
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = len * 256 + b[p + k]; p += n; }
  return { tag: tagb, ini: p, fim: p + len, todo: [pos, p + len] };
}
function derFilhos(b, el) { const out = []; let p = el.ini; while (p < el.fim) { const f = derLer(b, p); if (!f) break; out.push(f); p = f.fim; } return out; }
// .p7b/.p7c (PKCS#7 "degenerado") ou .cer/.crt (DER ou PEM) → lista de certificados (bytes DER)
export function certsDoArquivo(b) {
  const txt = new TextDecoder('latin1').decode(b);
  if (txt.includes('-----BEGIN')) return [...txt.matchAll(/-----BEGIN (?:CERTIFICATE|PKCS7)-----([\s\S]*?)-----END/g)].flatMap((m) => certsDoArquivo(Uint8Array.from(atob(m[1].replace(/\s+/g, '')), (c) => c.charCodeAt(0))));
  const raiz = derLer(b, 0); if (!raiz) return [];
  const f = derFilhos(b, raiz);
  // ContentInfo: SEQ { OID signedData, [0] { SEQ SignedData { versão, algs, conteúdo, [0] certificados ... } } }
  if (f[0]?.tag === 0x06 && f[1]?.tag === 0xa0) {
    const sd = derFilhos(b, f[1])[0]; if (!sd) return [];
    const cs = derFilhos(b, sd).find((x) => x.tag === 0xa0); if (!cs) return [];
    return derFilhos(b, cs).filter((x) => x.tag === 0x30).map((x) => b.slice(x.todo[0], x.todo[1]));
  }
  return [b]; // um certificado só
}
// endereços "caIssuers" da extensão AIA (ignora o OCSP)
export function urlsAia(bin) {
  // AuthorityInfoAccess ::= SEQUENCE OF { OID método, [6] URI }; caIssuers = 1.3.6.1.5.5.7.48.2
  try {
    const b = Uint8Array.from(String(bin || ''), (c) => c.charCodeAt(0) & 255); const raiz = derLer(b, 0); const out = [];
    for (const ad of derFilhos(b, raiz)) {
      const [oid, nm] = derFilhos(b, ad); if (!oid || !nm || nm.tag !== 0x86) continue;
      if (b[oid.fim - 1] !== 2) continue; // só caIssuers (ignora OCSP)
      const u = String.fromCharCode(...b.slice(nm.ini, nm.fim)); if (/^https?:\/\//i.test(u)) out.push(u);
    }
    return out;
  } catch { return []; }
}
async function completarCadeia(info) {
  const nome = (c) => c.subject.hash; const emissor = (c) => c.issuer.hash;
  const cn = (c) => c.subject.getField('CN')?.value || '?';
  const diag = info.diagCadeia = { noPfx: info.chain.length, baixadas: [], falhas: [] };
  let atual = info.cert;
  for (let nivel = 0; nivel < 5; nivel++) {
    if (emissor(atual) === nome(atual)) break;          // raiz: não precisa enviar
    const ja = info.chain.find((x) => nome(x) === emissor(atual));
    if (ja) { atual = ja; continue; }
    const ext = (atual.extensions || []).find((e) => e.name === 'authorityInfoAccess' || e.id === '1.3.6.1.5.5.7.1.1');
    const urls = urlsAia(ext?.value);
    if (!urls.length) { diag.falhas.push(`${cn(atual)}: sem endereço AIA`); break; }
    let pai = null;
    for (const u of urls) {
      try {
        let certs = CADEIA.get(u);
        if (!certs) {
          const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
          if (!r.ok) { diag.falhas.push(`${u} → ${r.status}`); continue; }
          certs = certsDoArquivo(new Uint8Array(await r.arrayBuffer())).map((d) => forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.binary.raw.encode(d))));
          CADEIA.set(u, certs);
        }
        for (const c of certs) if (nome(c) !== emissor(c) && !info.chain.some((x) => nome(x) === nome(c))) { info.chain.push(c); diag.baixadas.push(cn(c)); }
        pai = certs.find((c) => nome(c) === emissor(atual)) || null;
        if (pai) break;
        diag.falhas.push(`${u}: não trouxe o emissor de ${cn(atual)}`);
      } catch (e) { diag.falhas.push(`${u}: ${String(e?.message || e).slice(0, 80)}`); }
    }
    if (!pai) break;
    atual = pai;
  }
  info.chain = info.chain.filter((c) => nome(c) !== emissor(c)); // não envia a raiz
  // na ordem certa: empresa → AC que a emitiu → AC acima (o envio vai exatamente nesta ordem)
  const ord = []; let at = info.cert;
  for (let k = 0; k < 6; k++) { const p = info.chain.find((x) => nome(x) === emissor(at) && !ord.includes(x)); if (!p) break; ord.push(p); at = p; }
  info.chain = [...ord, ...info.chain.filter((x) => !ord.includes(x))];
  diag.enviadas = info.chain.map(cn);
  return info;
}
function clienteTls(info, ca) {
  const keyPem = forge.pki.privateKeyToPem(info.key);
  const certPem = forge.pki.certificateToPem(info.cert) + info.chain.map((c) => forge.pki.certificateToPem(c)).join('');
  // a SEFAZ e o ADN só aceitam HTTP/1.1
  const o = { cert: certPem, key: keyPem, certChain: certPem, privateKey: keyPem, http1: true, http2: false };
  if (ca?.length) o.caCerts = ca;
  return Deno.createHttpClient(o);
}
// chamada com o certificado da empresa; se o TLS recusar a cadeia da SEFAZ, tenta de novo com as raízes ICP-Brasil
async function chamar(ctx, url, opts) {
  try { return await fetch(url, { ...opts, client: ctx.cli }); }
  catch (e) {
    if (!/certificate|tls|ssl|handshake|issuer/i.test(String(e?.message)) || ctx.comIcp) throw e;
    ctx.comIcp = true; ctx.cli = clienteTls(ctx.info, await raizesIcp());
    return await fetch(url, { ...opts, client: ctx.cli });
  }
}
const soap = (ctx, url, corpo) => chamar(ctx, url, { method: 'POST', headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' }, body: corpo }).then((r) => r.text());
async function gunzipB64(s) { return await new Response(new Blob([deb64(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
async function gzipB64(t) { return b64(new Uint8Array(await new Response(new Blob([new TextEncoder().encode(t)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())); }
const sha1b64 = async (t) => { const md = forge.md.sha1.create(); md.update(t, 'utf8'); return forge.util.encode64(md.digest().getBytes()); };
const maior = (a, b) => (BigInt(a || 0) >= BigInt(b || 0) ? a : b);
const hora = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

async function capturar(sb, empresa, servicos, segredo, t0) {
  const tempo = () => Date.now() - t0 < LIMITE_MS;
  const { data: base, error } = await sb.rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: segredo || null });
  if (error) throw new Error(error.message);
  if (!base?.dado) return { empresa, erro: 'Cadastre o certificado digital desta empresa (Cadastro › Certificado digital).' };
  const { pfx, senha } = JSON.parse(await decifrar(base.dado));
  const info = lerPfx(pfx, senha);
  if (new Date(info.validade + 'T23:59:59') < new Date()) return { empresa, erro: 'O certificado desta empresa está vencido.' };
  await completarCadeia(info);
  const ctx = { info, cli: clienteTls(info) };
  const cnpj = String(base.cnpj); const uf = base.uf || 'PB';
  const notas = new Map(); const estado = {}; const msgs = []; const falhas = [];
  const falhou = (sv, nome, e) => { falhas.push(sv); msgs.push(`${nome}: sem conexão com o servidor (${String(e?.message || e).slice(0, 220)})`); }; const conta = { nfe: 0, cte: 0, nfse_prest: 0, nfse_tom: 0, canceladas: 0 };
  const add = (n) => { const k = n.tipo + n.chave; const a = notas.get(k); if (!a || (n.situacao !== 'resumo' && a.situacao === 'resumo') || n.situacao === 'cancelada') notas.set(k, { ...(a || {}), ...n }); };
  const agora = new Date();

  // ---------------- NF-e de entrada
  if (servicos.includes('nfe')) try {
    const st = base.estado?.nfe || {}; let ult = st.ult_nsu || '0'; let prox = st.prox || null; let res = '';
    if (prox && new Date(prox) > agora) res = `NF-e: a SEFAZ pede para aguardar até ${hora(new Date(prox))} (não havia notas novas).`;
    else {
      prox = null;
      for (let i = 0; i < 15 && tempo(); i++) {
        const r = lerRetDist(await soap(ctx, URL.nfeDist, soapDistNFe({ cnpj, uf, ultNSU: ult })));
        if (r.cStat === '137') { prox = new Date(Date.now() + 61 * 60e3).toISOString(); ult = maior(ult, r.ultNSU); break; }
        if (r.cStat !== '138') { res = `NF-e: ${r.cStat} ${r.xMotivo}`; if (r.cStat === '656') prox = new Date(Date.now() + 61 * 60e3).toISOString(); break; }
        for (const d of r.docs) {
          const x = await gunzipB64(d.b64);
          if (d.schema.startsWith('resNFe')) { const n = lerResNFe(x); add({ ...n, nsu: d.nsu }); }
          else if (d.schema.startsWith('procNFe')) { const n = lerProcNFe(x); if (n.dest_cnpj === cnpj) add({ ...n, nsu: d.nsu, manifestada: true, xml_gz: await gzipB64(x) }); }
          else if (/Evento/i.test(d.schema)) { const ev = lerEventoNFe(x); if (ev.cancelamento && ev.chave) { add({ tipo: 'nfe', chave: ev.chave, situacao: 'cancelada' }); conta.canceladas++; } }
        }
        ult = maior(ult, r.ultNSU);
        if (BigInt(r.ultNSU || 0) >= BigInt(r.maxNSU || 0)) break;
      }
    }
    // Ciência da Operação nas notas que só têm o resumo (libera o XML completo)
    const novasRes = [...notas.values()].filter((n) => n.tipo === 'nfe' && n.situacao === 'resumo' && !n.manifestada).map((n) => n.chave);
    const pend = [...new Set([...(base.pendentes || []), ...novasRes])].slice(0, 20);
    const manifestadas = [];
    if (pend.length && tempo()) {
      try {
        const certB64 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(info.cert)).getBytes());
        const assinarB64 = async (t) => { const md = forge.md.sha1.create(); md.update(t, 'utf8'); return forge.util.encode64(info.key.sign(md)); };
        const evs = []; for (const ch of pend) evs.push(await eventoAssinado({ cnpj, chave: ch, tpEvento: 210210 }, { sha1b64, assinarB64, certB64 }));
        const ret = lerRetEvento(await soap(ctx, URL.nfeEvento, soapEvento(evs)));
        for (const e of ret.eventos) if (eventoOk(e.cStat)) manifestadas.push(e.chave);
        if (!ret.eventos.length && ret.cStat) msgs.push(`Ciência da Operação: ${ret.cStat} ${ret.xMotivo}`);
      } catch (e) { msgs.push('Ciência da Operação não enviada: ' + (e?.message || e)); }
      for (const ch of manifestadas) { const n = notas.get('nfe' + ch); if (n) n.manifestada = true; }
      if (manifestadas.length) await sb.rpc('apura_cap_manifestadas', { p_empresa: empresa, p_chaves: manifestadas, p_segredo: segredo || null });
    }
    // XML completo das já manifestadas (consulta por chave)
    const buscar = [...new Set([...(base.semXml || []), ...manifestadas])].slice(0, 20);
    for (const ch of buscar) {
      if (!tempo()) break;
      const r = lerRetDist(await soap(ctx, URL.nfeDist, soapDistNFe({ cnpj, uf, chave: ch })));
      for (const d of r.docs) if (d.schema.startsWith('procNFe')) { const x = await gunzipB64(d.b64); const n = lerProcNFe(x); add({ ...n, manifestada: true, xml_gz: await gzipB64(x) }); }
    }
    estado.nfe = { ult_nsu: ult, prox, resultado: res };
    if (res) msgs.push(res);
  } catch (e) { falhou('nfe', 'NF-e', e); }

  // ---------------- CT-e (só os tomados pela empresa)
  if (servicos.includes('cte') && tempo()) try {
    const st = base.estado?.cte || {}; let ult = st.ult_nsu || '0'; let prox = st.prox || null; let res = '';
    if (prox && new Date(prox) > agora) res = `CT-e: a SEFAZ pede para aguardar até ${hora(new Date(prox))}.`;
    else {
      prox = null;
      for (let i = 0; i < 10 && tempo(); i++) {
        const r = lerRetDist(await soap(ctx, URL.cteDist, soapDistCTe({ cnpj, uf, ultNSU: ult })));
        if (r.cStat === '137') { prox = new Date(Date.now() + 61 * 60e3).toISOString(); ult = maior(ult, r.ultNSU); break; }
        if (r.cStat !== '138') { res = `CT-e: ${r.cStat} ${r.xMotivo}`; if (r.cStat === '656') prox = new Date(Date.now() + 61 * 60e3).toISOString(); break; }
        for (const d of r.docs) {
          const x = await gunzipB64(d.b64);
          if (/procCTe/i.test(d.schema)) { const n = lerProcCTe(x, cnpj); if (n.tomadora) { delete n.tomadora; add({ ...n, nsu: d.nsu, xml_gz: await gzipB64(x) }); } }
          else if (/Evento/i.test(d.schema) && /<tpEvento>110111<\/tpEvento>/.test(x)) { const ch = tag(x, 'chCTe'); if (ch) add({ tipo: 'cte', chave: ch.trim(), situacao: 'cancelada' }); }
        }
        ult = maior(ult, r.ultNSU);
        if (BigInt(r.ultNSU || 0) >= BigInt(r.maxNSU || 0)) break;
      }
    }
    estado.cte = { ult_nsu: ult, prox, resultado: res }; if (res) msgs.push(res);
  } catch (e) { falhou('cte', 'CT-e', e); }

  let nfseMais = false;
  // ---------------- NFS-e (Ambiente de Dados Nacional: prestadas e tomadas)
  if (servicos.includes('nfse') && tempo()) try {
    const st = base.estado?.nfse || {}; let nsu = Number(st.ult_nsu || 0); let res = ''; let acabou = false;
    let jeito = Number.isInteger(st.jeito) ? st.jeito : 0; let trocas = 0; let andou = false;
    for (let i = 0; i < 20 && tempo(); i++) {
      const r = await chamar(ctx, urlNfse(nsu + 1, cnpj, jeito), { method: 'GET', headers: { Accept: 'application/json' } });
      let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
      if (!r.ok && r.status !== 404 && !andou && trocas < 2 && /E22(1\d|4\d)|cadeia|certific/i.test(JSON.stringify(j?.Erros || ''))) { jeito = (jeito + 1) % 3; trocas++; i--; continue; }
      if (r.ok) andou = true;
      if (!r.ok && r.status !== 404) { res = `NFS-e: o Ambiente Nacional respondeu ${r.status}${j?.Erros?.[0]?.Descricao ? ' · ' + j.Erros[0].Descricao : ''}.`; if (/cadeia/i.test(res) && info.diagCadeia) { const d = info.diagCadeia; res += ` [cadeia enviada: ${d.enviadas.join(' › ') || 'só o certificado da empresa'}${d.falhas.length ? '; problemas: ' + d.falhas.join(' | ') : ''}]`; } break; }
      const ret = lerRetNfse(j); if (!ret.docs.length) { acabou = true; break; }
      for (const d of ret.docs) {
        nsu = Math.max(nsu, Number(d.nsu) || nsu);
        if (!d.b64) continue;
        const x = await gunzipB64(d.b64);
        if (/EVENTO/i.test(d.tipo)) { if (/<(?:\w+:)?e101101>|101101/.test(x) && d.chave) add({ tipo: 'nfse_prest', chave: d.chave, situacao: 'cancelada' }); continue; }
        const n = lerNfse(x, cnpj); if (!n.ok) continue; delete n.ok; if (!n.chave) n.chave = d.chave;
        add({ ...n, nsu: d.nsu, xml_gz: await gzipB64(x) });
      }
    }
    estado.nfse = { ult_nsu: String(nsu), prox: null, jeito, resultado: res }; if (res) msgs.push(res);
    nfseMais = !acabou && !res; // 1.31: ainda há notas no Ambiente Nacional; a tela chama de novo (busca em lote)
  } catch (e) { falhou('nfse', 'NFS-e', e); }

  const lista = [...notas.values()].filter((n) => n.chave);
  for (const n of lista) { if (n.situacao === 'cancelada') continue; if (n.tipo in conta) conta[n.tipo]++; }
  const { error: eg } = await sb.rpc('apura_cap_gravar', { p_empresa: empresa, p_notas: lista, p_estado: estado, p_segredo: segredo || null });
  if (eg) throw new Error(eg.message);
  return { empresa, conta, total: lista.length, mensagens: msgs, falhas, servicos, mais: nfseMais ? ['nfse'] : [] };
}

// manifestação avulsa (ex.: "Operação não Realizada" de uma nota que a empresa não reconhece)
async function manifestar(sb, empresa, chave, tpEvento, just) {
  const { data: base, error } = await sb.rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: null });
  if (error) throw new Error(error.message);
  if (!base?.dado) throw new Error('Cadastre o certificado digital desta empresa.');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado)); const info = lerPfx(pfx, senha);
  const ctx = { info, cli: clienteTls(info) };
  const certB64 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(info.cert)).getBytes());
  const assinarB64 = async (t) => { const md = forge.md.sha1.create(); md.update(t, 'utf8'); return forge.util.encode64(info.key.sign(md)); };
  const ev = await eventoAssinado({ cnpj: String(base.cnpj), chave, tpEvento, just }, { sha1b64, assinarB64, certB64 });
  const ret = lerRetEvento(await soap(ctx, URL.nfeEvento, soapEvento([ev])));
  const e = ret.eventos[0] || { cStat: ret.cStat, xMotivo: ret.xMotivo };
  return { ok: eventoOk(e.cStat), cStat: e.cStat, xMotivo: e.xMotivo };
}

// teste de conexão: tenta cada servidor sem e com o certificado; não grava nada e não envia evento
async function testar(sb, empresa) {
  const { data: base, error } = await sb.rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: null });
  if (error) throw new Error(error.message);
  if (!base?.dado) throw new Error('Cadastre o certificado digital desta empresa.');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado)); const info = lerPfx(pfx, senha); await completarCadeia(info);
  const simples = Deno.createHttpClient({ http1: true, http2: false });
  const ctx = { info, cli: clienteTls(info) };
  const tenta = async (fn) => { const t = Date.now(); try { const r = await fn(); try { await r.body?.cancel(); } catch { /* */ } return { ok: true, status: r.status, ms: Date.now() - t }; } catch (e) { return { ok: false, erro: String(e?.message || e).slice(0, 240), ms: Date.now() - t }; } };
  const alvos = [
    { nome: 'NF-e · Distribuição (Ambiente Nacional)', url: URL.nfeDist + '?wsdl' },
    { nome: 'NF-e · Eventos (Ciência da Operação)', url: URL.nfeEvento + '?wsdl' },
    { nome: 'CT-e · Distribuição', url: URL.cteDist + '?wsdl' },
    { nome: 'NFS-e · Ambiente de Dados Nacional', url: 'https://adn.nfse.gov.br/' },
  ];
  const testes = [];
  for (const a of alvos) {
    const sem = await tenta(() => fetch(a.url, { client: simples, signal: AbortSignal.timeout(20000) }));
    const com = await tenta(() => chamar(ctx, a.url, { signal: AbortSignal.timeout(20000) }));
    testes.push({ nome: a.nome, sem, com });
  }
  let rede = {};
  try { const r = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(6000) }); const j = await r.json(); rede = { ip: j.ip, pais: j.country, cidade: j.city }; } catch { /* sem informação */ }
  return { ok: true, regiao: Deno.env.get('SB_REGION') || '', ...rede, testes };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const t0 = Date.now();
  try {
    const b = await req.json().catch(() => ({}));
    const segredo = req.headers.get('x-apura-cron');
    if (segredo) {
      // agendamento: algumas empresas por chamada (o Cron chama a cada 10 minutos de madrugada)
      const sb = cliente(null);
      const { data: fila, error } = await sb.rpc('apura_cap_fila', { p_segredo: segredo, p_limite: 4 });
      if (error) return resp({ erro: error.message }, 403);
      const out = [];
      for (const id of fila || []) { try { out.push(await capturar(sb, id, ['nfse'], segredo, Date.now())); /* NF-e e CT-e vão pelo Netlify */ } catch (e) { out.push({ empresa: id, erro: e?.message || String(e) }); } }
      return resp({ ok: true, automatico: true, resultado: out });
    }
    const auth = req.headers.get('Authorization') || '';
    const sb = cliente(auth);
    const { data: u } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    if (!u?.user) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
    if (b.acao === 'testar') return resp(await testar(sb, b.empresa_id));
    if (b.acao === 'manifestar') return resp(await manifestar(sb, b.empresa_id, b.chave, Number(b.tpEvento), b.just));
    const servicos = (b.servicos || ['nfe', 'cte', 'nfse']).filter((s) => ['nfe', 'cte', 'nfse'].includes(s));
    return resp({ ok: true, ...(await capturar(sb, b.empresa_id, servicos, null, t0)) });
  } catch (e) { return resp({ erro: e?.message || String(e) }, 400); }
});
