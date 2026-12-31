// apura. — Edge Function "apura-nfse": emite e cancela NFS-e (padrão nacional) de um pedido feito pelo app do
// cliente e autorizado pelo escritório. Monta a DPS a partir do pedido guardado no banco (nunca do que o navegador
// manda), assina com o certificado A1 da empresa (cofre) e envia à Sefin Nacional com o mesmo certificado (mTLS).
// Ambiente de teste (produção restrita) ou produção, conforme o modelo da NFS-e da empresa.
// Montado a partir de supabase/functions/_fonte.
import forge from 'npm:node-forge@1.3.1';
import { createClient } from 'npm:@supabase/supabase-js@2';
// @@BASE@@
// @@NFSE@@

const HOST = { 1: { sefin: 'https://sefin.nfse.gov.br', adn: 'https://adn.nfse.gov.br' }, 2: { sefin: 'https://sefin.producaorestrita.nfse.gov.br', adn: 'https://adn.producaorestrita.nfse.gov.br' } };
let CA_ICP = null;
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
function clienteTls(info, ca) {
  const keyPem = forge.pki.privateKeyToPem(info.key);
  const certPem = forge.pki.certificateToPem(info.cert) + info.chain.map((c) => forge.pki.certificateToPem(c)).join('');
  const o = { cert: certPem, key: keyPem, certChain: certPem, privateKey: keyPem, http1: true, http2: false };
  if (ca?.length) o.caCerts = ca;
  return Deno.createHttpClient(o);
}
async function chamar(ctx, url, opts) {
  try { return await fetch(url, { ...opts, client: ctx.cli, signal: AbortSignal.timeout(60000) }); }
  catch (e) {
    if (!/certificate|tls|ssl|handshake|issuer/i.test(String(e?.message)) || ctx.comIcp) throw e;
    ctx.comIcp = true; ctx.cli = clienteTls(ctx.info, await raizesIcp());
    return await fetch(url, { ...opts, client: ctx.cli, signal: AbortSignal.timeout(60000) });
  }
}
async function gunzipB64(s) { return await new Response(new Blob([deb64(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
async function gzipB64(t) { return b64(new Uint8Array(await new Response(new Blob([new TextEncoder().encode(t)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())); }
function opcoesAssinatura(info, alg) {
  const certB64 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(info.cert)).getBytes());
  const md = (a) => (a === 'sha256' ? forge.md.sha256.create() : forge.md.sha1.create());
  return { alg, certB64,
    hash: async (t, a) => { const m = md(a); m.update(t, 'utf8'); return forge.util.encode64(m.digest().getBytes()); },
    assinarTexto: async (t, a) => { const m = md(a); m.update(t, 'utf8'); return forge.util.encode64(info.key.sign(m)); } };
}
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const cacheIbge = {};
// código IBGE da cidade pelo nome e UF ("João Pessoa/PB")
async function ibgeDe(cidade, uf) {
  let c = String(cidade || '').trim(); let u = String(uf || '').trim().toUpperCase();
  const m = c.match(/^(.*?)[\s/-]+([A-Za-z]{2})$/); if (m && !u) { c = m[1]; u = m[2].toUpperCase(); } else if (m) c = m[1];
  if (!c || !u) return '';
  if (!cacheIbge[u]) {
    try { const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${u}/municipios`, { signal: AbortSignal.timeout(15000) }); cacheIbge[u] = r.ok ? await r.json() : []; }
    catch { cacheIbge[u] = []; }
  }
  const alvo = semAcento(c);
  const x = cacheIbge[u].find((y) => semAcento(y.nome) === alvo);
  return x ? String(x.id) : '';
}
const num = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;

async function carregar(sb, empresa, itemId) {
  const { data: base, error } = await sb.rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: null });
  if (error) throw new Error(error.message);
  if (!base?.dado) throw new Error('Cadastre o certificado digital A1 desta empresa (Cadastro › Certificado digital) para emitir pelo apura.');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado));
  const info = lerPfx(pfx, senha);
  if (new Date(info.validade + 'T23:59:59') < new Date()) throw new Error('O certificado desta empresa está vencido.');
  const { data: emp, error: e2 } = await sb.from('empresas').select('id,cnpj,razao,uf,regime,perfil_fiscal').eq('id', empresa).single();
  if (e2 || !emp) throw new Error('Empresa não encontrada.');
  const { data: itens, error: e3 } = await sb.rpc('apura_cli_itens_emp', { emp: empresa });
  if (e3) throw new Error(e3.message);
  const it = (itens || []).find((x) => x.id === itemId);
  if (!it || it.tipo !== 'nota') throw new Error('Pedido de nota não encontrado.');
  const m = emp.perfil_fiscal?.nfse || {};
  const amb = m.ambiente === 'producao' ? 1 : 2;
  return { info, emp, it, m, amb, itens, ctx: { info, cli: clienteTls(info) } };
}

async function emitir(sb, empresa, itemId) {
  const { info, emp, it, m, amb, ctx } = await carregar(sb, empresa, itemId);
  const d = it.dados || {};
  if (d.v !== 2) throw new Error('Este pedido não é do formulário de NFS-e do app.');
  if (d.nf?.chave) throw new Error('Esta nota já foi emitida.');
  const t = d.tomador || {}; const s = d.servico || {}; const tr = d.trib || {}; const vl = d.valores || {};
  const simples = /simples|mei/i.test(emp.regime || '');
  const mei = /mei/i.test(emp.regime || '');
  const cidadeEmp = emp.perfil_fiscal?.cidade || '';
  const cLocEmi = String(m.ibge || '') || await ibgeDe(cidadeEmp, emp.uf);
  if (!cLocEmi) throw new Error('Informe o código IBGE do município da empresa no modelo da NFS-e.');
  const cLocPrest = (s.local && await ibgeDe(s.local, '')) || cLocEmi;
  const cMunToma = t.ibge || (t.cidade ? await ibgeDe(t.cidade, t.uf) : '');
  const base = Math.max(0, num(vl.servico) - num(vl.desconto));
  const pct = (k) => num(tr.ret?.[k]);
  const pis = pct('pis'), cofins = pct('cofins'), csll = pct('csll');
  const tpRetPC = pis > 0 && cofins > 0 && csll > 0 ? '3' : pis > 0 && cofins > 0 ? '4' : '0';
  const tt = m.totTrib || {};
  // valor aproximado dos tributos: a Receita aceita uma forma diferente para cada situação no Simples
  //   MEI: nunca a alíquota do Simples (E0710) · ME/EPP: nunca "não informar" (E0712) · não optante: nem um nem outro (E0713)
  const ttPct = tt.tipo === 'pct' && [tt.fed, tt.est, tt.mun].some((x) => String(x ?? '').trim() !== '') ? { fed: num(tt.fed), est: num(tt.est), mun: num(tt.mun) } : null;
  const totTrib = mei ? (ttPct || {})
    : simples ? (tt.tipo === 'sn' && num(tt.sn) > 0 ? { sn: num(tt.sn) } : ttPct)
    : ttPct;
  if (!totTrib) throw new Error(simples
    ? 'Falta a alíquota do Simples Nacional (ex.: 6%) no Modelo da nota. Para ME e EPP a Receita não aceita "não informar". Preencha em Modelo da nota › Valor aproximado dos tributos e autorize de novo.'
    : 'Faltam os percentuais aproximados dos tributos (federal, estadual e municipal) no Modelo da nota. Para empresa fora do Simples a Receita exige esses percentuais. Preencha em Modelo da nota › Valor aproximado dos tributos e autorize de novo.');
  const serie = String(m.serie || '900').replace(/\D/g, '').slice(0, 5) || '900';
  const { data: nDPS, error: en } = await sb.rpc('apura_nfse_proximo', { p_empresa: empresa, p_serie: serie, p_amb: amb });
  if (en) throw new Error(en.message.includes('apura_nfse_proximo') ? 'Rode o schema_v31.sql no Supabase para emitir NFS-e.' : en.message);
  const x = {
    versao: versaoDoAmbiente(amb), tpAmb: String(amb), dhEmi: agoraBR(), serie, nDPS, dCompet: d.data || agoraBR().slice(0, 10), cLocEmi,
    prest: { cnpj: emp.cnpj, im: m.im || '', opSimpNac: mei ? '2' : simples ? '3' : '1', regApTribSN: '1', regEspTrib: m.regEspTrib || '0' },
    toma: { doc: t.doc, nome: t.nome, cMun: cMunToma, cep: t.cep, xLgr: t.logradouro, nro: t.numero, xCpl: t.complemento, xBairro: t.bairro, email: t.email, fone: t.fone },
    serv: { cLocPrestacao: cLocPrest, cTribNac: s.cTribNac, cTribMun: s.cTribMun, xDescServ: s.descricao, cNBS: s.cNBS, xInfComp: [d.obs, d.pedidoB2B ? `Pedido: ${d.pedidoB2B}` : ''].filter(Boolean).join(' · ') },
    valores: { vServ: num(vl.servico), vDescIncond: num(vl.desconto), tribISSQN: tr.tribISS || '1', tpRetISSQN: tr.retISS || '1', pAliq: simples ? 0 : num(tr.aliqISS),
      piscofins: { CST: m.cstPisCofins || '00', tpRet: tpRetPC, vPis: tpRetPC !== '0' ? r2(base * pis / 100) : 0, vCofins: tpRetPC !== '0' ? r2(base * cofins / 100) : 0 },
      vRetCP: r2(base * pct('inss') / 100), vRetIRRF: r2(base * pct('irrf') / 100), vRetCSLL: r2(base * csll / 100), totTrib },
  };
  const enviar = async (alg) => {
    const dps = await dpsAssinada(x, opcoesAssinatura(info, alg));
    const r = await chamar(ctx, `${HOST[amb].sefin}/SefinNacional/nfse`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dpsXmlGZipB64: await gzipB64(dps.xml) }) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* sem JSON */ }
    return { r, j, txt, id: dps.id };
  };
  let { r, j, txt, id } = await enviar('sha1');
  if (!(r.ok && (j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64)) && /assinatura|signature|digest/i.test(txt)) ({ r, j, txt, id } = await enviar('sha256'));
  // leiaute: se a Sefin recusar a versão (E1235 · versao), tenta a versão anterior do esquema
  if (!(r.ok && (j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64)) && recusaDeLeiaute(txt)) { x.versao = outraVersao(x.versao); ({ r, j, txt, id } = await enviar('sha1')); }
  const nz = j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64;
  if (!r.ok || !nz) {
    const erros = errosSefin(j);
    return { ok: false, amb, idDps: id, motivo: erros.length ? erros.join(' | ') : `A Sefin Nacional respondeu ${r.status}: ${txt.slice(0, 400)}` };
  }
  const xml = await gunzipB64(nz);
  const nf = lerNfse(xml);
  if (!nf.chave) nf.chave = j?.chaveAcesso || j?.ChaveAcesso || '';
  // DANFSe (PDF): o ambiente nacional gera; se não vier, o apura. mostra o link de consulta
  let pdfB64 = null;
  for (const url of [`${HOST[amb].adn}/danfse/${nf.chave}`, `${HOST[amb].adn}/contribuintes/danfse/${nf.chave}`]) {
    try { const p = await chamar(ctx, url, { headers: { Accept: 'application/pdf' } }); if (p.ok && /pdf/i.test(p.headers.get('content-type') || '')) { pdfB64 = b64(new Uint8Array(await p.arrayBuffer())); break; } } catch { /* tenta o próximo */ }
  }
  return { ok: true, amb, idDps: id, nf: { ...nf, amb, serie, nDPS }, xml, pdfB64, alertas: (j?.alertas || j?.Alertas || []).map((a) => a.Descricao || a.descricao || '').filter(Boolean) };
}

async function cancelar(sb, empresa, itemId) {
  const { info, emp, it, amb, ctx, itens: ctxItens } = await carregar(sb, empresa, itemId);
  const d = it.dados || {};
  const chave = d.ref?.chave;
  if (d.acao !== 'cancelar' || !/^[0-9A-Za-z]{50}$/.test(String(chave || ''))) throw new Error('Pedido de cancelamento sem a chave da nota.');
  const motivo = String(d.motivo || '').trim();
  const xMotivo = (`${d.motivoTxt ? d.motivoTxt + ': ' : ''}${motivo}`).slice(0, 255);
  if (xMotivo.length < 15) throw new Error('O motivo do cancelamento precisa ter pelo menos 15 letras.');
  // o cancelamento vai ao mesmo ambiente em que a nota foi emitida (não ao ambiente atual do modelo)
  const orig = (ctxItens || []).find((x) => x.id === d.ref?.id);
  const ambNota = Number(d.ref?.amb) || Number(orig?.dados?.nf?.amb) || amb;
  let vEv = versaoDoAmbiente(ambNota); // versão do leiaute do evento pelo ambiente da nota; se a Sefin recusar o leiaute, troca uma vez
  const enviar = async (alg) => {
    const ev = await cancelamentoAssinado({ tpAmb: String(ambNota), chave, cnpj: emp.cnpj, cMotivo: d.cMotivo === '2' ? 2 : d.cMotivo === '9' ? 9 : 1, xMotivo, versao: vEv }, opcoesAssinatura(info, alg));
    const r = await chamar(ctx, `${HOST[ambNota].sefin}/SefinNacional/nfse/${chave}/eventos`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ pedidoRegistroEventoXmlGZipB64: await gzipB64(ev.xml) }) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* sem JSON */ }
    return { r, j, txt };
  };
  let { r, j, txt } = await enviar('sha1');
  if (!r.ok && /assinatura|signature|digest/i.test(txt)) ({ r, j, txt } = await enviar('sha256'));
  if (!r.ok && recusaDeLeiaute(txt)) { vEv = outraVersao(vEv); ({ r, j, txt } = await enviar('sha1')); }
  if (!r.ok) { const erros = errosSefin(j); return { ok: false, motivo: erros.length ? erros.join(' | ') : `A Sefin Nacional respondeu ${r.status}: ${txt.slice(0, 400)}` }; }
  const ez = j?.eventoXmlGZipB64 || j?.EventoXmlGZipB64;
  return { ok: true, amb: ambNota, eventoXml: ez ? await gunzipB64(ez) : '' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const auth = req.headers.get('Authorization') || '';
    const sb = cliente(auth);
    const { data: u } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    if (!u?.user) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
    if (!b.empresa || !b.item) return resp({ erro: 'Informe a empresa e o pedido.' }, 400);
    if (b.acao === 'emitir') return resp(await emitir(sb, b.empresa, b.item));
    if (b.acao === 'cancelar') return resp(await cancelar(sb, b.empresa, b.item));
    return resp({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) { return resp({ erro: e?.message || String(e) }, 400); }
});
