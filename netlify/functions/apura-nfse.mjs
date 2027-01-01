// apura. — função do Netlify que emite e cancela a NFS-e na Sefin Nacional (padrão nacional, API).
// Roda em Node (OpenSSL), como a da SEFAZ: a Sefin derruba a conexão segura aberta pelas funções do Supabase
// ("connection reset by peer"). A montagem e a assinatura da DPS são as mesmas (supabase/functions/_fonte/nfse.js).
// O certificado é lido do cofre do Supabase com o login do usuário (as regras do banco decidem quem pode) e
// decifrado aqui com APURA_CERT_KEY. Nada do certificado sai desta função; o navegador só manda empresa e pedido.
import https from 'node:https';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { constants, createHmac, createHash } from 'node:crypto';
import forge from 'node-forge';
import { versaoDoAmbiente, outraVersao, recusaDeLeiaute, dpsAssinada, cancelamentoAssinado, lerNfse, errosSefin, agoraBR } from '../../supabase/functions/_fonte/nfse.js';

const SB_URL = 'https://pwtwbhizfgkxmiwzjjgc.supabase.co';
const SB_KEY = 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
// (NFSE_HOST_TESTE só existe nos testes automáticos do apura.; em produção fica vazio)
const HOST = process.env.NFSE_HOST_TESTE ? JSON.parse(process.env.NFSE_HOST_TESTE) : { 1: { sefin: 'https://sefin.nfse.gov.br', adn: 'https://adn.nfse.gov.br' }, 2: { sefin: 'https://sefin.producaorestrita.nfse.gov.br', adn: 'https://adn.producaorestrita.nfse.gov.br' } };
const ORCAMENTO_MS = 8000; // depois disso não busca o PDF (o apura. mostra o link de consulta)
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// ---------------------------------------------------------------- banco (Supabase, com o login de quem chamou)
async function rest(caminho, { metodo = 'GET', corpo, auth }) {
  const h = { apikey: SB_KEY, Authorization: auth, 'Content-Type': 'application/json' };
  const r = await fetch(`${SB_URL}/rest/v1/${caminho}`, { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) throw new Error(j?.message || `Banco respondeu ${r.status}.`);
  return j;
}
const rpc = (nome, args, auth) => rest(`rpc/${nome}`, { metodo: 'POST', corpo: args, auth });
async function decifrar(dado) {
  const seg = process.env.APURA_CERT_KEY;
  if (!seg || seg.length < 16) throw new Error('Falta cadastrar APURA_CERT_KEY nas variáveis do Netlify.');
  const k = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg)), 'AES-GCM', false, ['decrypt']);
  const u = Buffer.from(dado, 'base64');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)));
}
async function cifrar(texto) {
  const seg = process.env.APURA_CERT_KEY;
  if (!seg || seg.length < 16) throw new Error('Falta cadastrar APURA_CERT_KEY nas variáveis do Netlify.');
  const k = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg)), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(texto)));
  return Buffer.concat([Buffer.from(iv), Buffer.from(ct)]).toString('base64');
}
// confere um .pfx (senha, chave, titular, CNPJ e validade) sem guardar nada
function lerPfxInfo(pfxB64, senha) {
  let c;
  try { c = abrirPfx(pfxB64, senha); } catch (e) { throw new Error(/MAC|password|Invalid/i.test(String(e?.message)) ? 'Senha do certificado incorreta.' : 'Não foi possível abrir o certificado (use o arquivo .pfx do certificado A1).'); }
  const cn = c.cert.subject.getField('CN')?.value || '';
  return { titular: cn.split(':')[0].trim(), cnpj: (cn.match(/(\d{14})/) || [])[1] || '', validade: c.validade.toISOString().slice(0, 10) };
}
function conferirCert(info, cnpjEmpresa) {
  if (info.cnpj && info.cnpj.slice(0, 8) !== String(cnpjEmpresa || '').slice(0, 8)) throw new Error(`Este certificado é do CNPJ ${info.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}, de outra empresa.`);
  if (new Date(info.validade + 'T23:59:59') < new Date()) throw new Error(`Este certificado venceu em ${info.validade.split('-').reverse().join('/')}.`);
}
// cliente envia o próprio certificado (só se o escritório liberou): fica aguardando a aprovação do escritório
async function certClienteEnviar(empresa, pfxB64, senha, auth) {
  if (!pfxB64 || !senha) throw new Error('Escolha o arquivo do certificado e digite a senha.');
  if (String(pfxB64).length > 400000) throw new Error('Arquivo grande demais para um certificado A1.');
  const meus = await rpc('apura_cli_meus', { emp: empresa }, auth);
  if (!meus?.cert_cliente?.permitir) throw new Error('O escritório ainda não liberou o envio do certificado por aqui.');
  const info = lerPfxInfo(pfxB64, senha); conferirCert(info, meus.empresa?.cnpj);
  const dado = await cifrar(JSON.stringify({ pfx: pfxB64, senha }));
  await rpc('apura_cli_cert_enviar', { p_empresa: empresa, p_meta: info, p_dado: dado }, auth);
  return { ok: true, ...info };
}
// escritório aprova: o servidor abre o certificado de novo (titular, CNPJ e validade conferidos aqui, não pelo navegador)
async function certAprovar(empresa, auth) {
  const dado = await rpc('apura_cert_pendente_dado', { p_empresa: empresa }, auth);
  if (!dado) throw new Error('Não há certificado aguardando aprovação.');
  const { pfx, senha } = JSON.parse(await decifrar(dado));
  const info = lerPfxInfo(pfx, senha);
  const emps = await rest(`empresas?id=eq.${encodeURIComponent(empresa)}&select=id,cnpj`, { auth });
  if (!emps?.[0]) throw new Error('Empresa não encontrada.');
  conferirCert(info, emps[0].cnpj);
  await rpc('apura_cert_aprovar', { p_empresa: empresa, p_meta: info }, auth);
  return { ok: true, ...info };
}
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
  return { key: kb.key, cert, validade: cert.validity.notAfter, keyPem: forge.pki.privateKeyToPem(kb.key),
    certPem: cadeiaOrdenada(cert, certs).map((c) => forge.pki.certificateToPem(c)).join('') };
}

// ---------------------------------------------------------------- HTTPS com o certificado da empresa
let ICP = null; // raízes ICP-Brasil, só se o servidor não for reconhecido pelas raízes padrão
async function raizesIcp() {
  if (ICP) return ICP;
  const pems = [];
  for (const v of ['v5', 'v10', 'v11', 'v12']) {
    try {
      const r = await fetch(`http://acraiz.icpbrasil.gov.br/credenciadas/RAIZ/ICP-Brasil${v}.crt`, { signal: AbortSignal.timeout(2500) });
      if (!r.ok) continue; const b = Buffer.from(await r.arrayBuffer()); const t = b.toString('latin1');
      if (t.includes('BEGIN CERTIFICATE')) pems.push(...(t.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []));
      else pems.push('-----BEGIN CERTIFICATE-----\n' + b.toString('base64').replace(/(.{64})/g, '$1\n').trim() + '\n-----END CERTIFICATE-----');
    } catch { /* segue */ }
  }
  ICP = pems; return pems;
}
const ERRO_CADEIA = /UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF|SELF_SIGNED_CERT_IN_CHAIN|CERT_UNTRUSTED|unable to get (local )?issuer|unable to verify the first certificate/i;
function pedir1(url, { metodo = 'GET', corpo = null, tipo = 'application/json', aceita = 'application/json', cert, ca = null, limite = 9000 }) {
  return new Promise((ok, falha) => {
    const o = { method: metodo, agent: false, timeout: limite, secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT, key: cert.keyPem, cert: cert.certPem, headers: { Accept: aceita } };
    if (ca) o.ca = [...tls.rootCertificates, ...ca];
    if (corpo != null) { o.headers['Content-Type'] = tipo; o.headers['Content-Length'] = Buffer.byteLength(corpo); }
    let rq;
    try {
      rq = https.request(url, o, (r) => {
        const partes = []; r.on('data', (d) => partes.push(d));
        r.on('end', () => ok({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, tipo: String(r.headers['content-type'] || ''), buf: Buffer.concat(partes) }));
        r.on('error', falha);
      });
    } catch (e) { falha(e); return; }
    rq.on('timeout', () => rq.destroy(new Error('a Sefin Nacional não respondeu a tempo')));
    rq.on('error', falha);
    if (corpo != null) rq.write(corpo);
    rq.end();
  });
}
async function pedir(url, opts) {
  try { return await pedir1(url, { ...opts, ca: ICP }); }
  catch (e) {
    if (!ERRO_CADEIA.test(String(e?.code || '') + ' ' + String(e?.message || ''))) throw e;
    return await pedir1(url, { ...opts, ca: await raizesIcp() });
  }
}

// ---------------------------------------------------------------- utilidades
const gunzipB64 = (s) => zlib.gunzipSync(Buffer.from(s, 'base64')).toString('utf8');
const gzipB64 = (t) => zlib.gzipSync(Buffer.from(t, 'utf8')).toString('base64');
const num = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const cacheIbge = {};
async function ibgeDe(cidade, uf) {
  let c = String(cidade || '').trim(); let u = String(uf || '').trim().toUpperCase();
  const m = c.match(/^(.*?)[\s/-]+([A-Za-z]{2})$/); if (m && !u) { c = m[1]; u = m[2].toUpperCase(); } else if (m) c = m[1];
  if (!c || !u) return '';
  if (!cacheIbge[u]) {
    try { const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${u}/municipios`, { signal: AbortSignal.timeout(4000) }); cacheIbge[u] = r.ok ? await r.json() : []; }
    catch { cacheIbge[u] = []; }
  }
  const x = cacheIbge[u].find((y) => semAcento(y.nome) === semAcento(c));
  return x ? String(x.id) : '';
}
function opcoesAssinatura(cert, alg) {
  const certB64 = forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(cert.cert)).getBytes());
  const md = (a) => (a === 'sha256' ? forge.md.sha256.create() : forge.md.sha1.create());
  return { alg, certB64,
    hash: async (t, a) => { const m = md(a); m.update(t, 'utf8'); return forge.util.encode64(m.digest().getBytes()); },
    assinarTexto: async (t, a) => { const m = md(a); m.update(t, 'utf8'); return forge.util.encode64(cert.key.sign(m)); } };
}
const json = (r) => { const txt = r.buf.toString('utf8'); let j = null; try { j = JSON.parse(txt); } catch { /* sem JSON */ } return { j, txt }; };

// ---------------------------------------------------------------- emissão e cancelamento
async function carregar(empresa, itemId, auth) {
  const base = await rpc('apura_cap_carregar', { p_empresa: empresa, p_segredo: null }, auth);
  if (!base?.dado) throw new Error('Cadastre o certificado digital A1 desta empresa (Cadastro › Certificado digital) para emitir pelo apura.');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado));
  const cert = abrirPfx(pfx, senha);
  if (cert.validade < new Date()) throw new Error('O certificado desta empresa está vencido.');
  const emps = await rest(`empresas?id=eq.${encodeURIComponent(empresa)}&select=id,cnpj,razao,uf,regime,perfil_fiscal`, { auth });
  const emp = emps?.[0]; if (!emp) throw new Error('Empresa não encontrada.');
  const itens = await rpc('apura_cli_itens_emp', { emp: empresa }, auth);
  const it = (itens || []).find((x) => x.id === itemId);
  if (!it || it.tipo !== 'nota') throw new Error('Pedido de nota não encontrado.');
  const m = emp.perfil_fiscal?.nfse || {};
  return { cert, emp, it, m, itens, amb: m.ambiente === 'producao' ? 1 : 2 };
}

// emissão automática (pedido do cliente numa empresa no automático): tudo pelo segredo do servidor
const segredoAuto = () => { const seg = process.env.APURA_CERT_KEY; if (!seg || seg.length < 16) throw new Error('Falta cadastrar APURA_CERT_KEY nas variáveis do Netlify.'); return createHmac('sha256', seg).update('apura-nfse-auto-v1').digest('hex'); };
async function carregarAuto(itemId, auth) {
  const seg = segredoAuto();
  const base = await rpc('apura_nfse_auto_carregar', { p_item: itemId, p_seg: seg }, auth);
  if (!base?.dado) throw new Error('Cadastre o certificado digital A1 desta empresa (Cadastro › Certificado digital) para emitir pelo apura.');
  const { pfx, senha } = JSON.parse(await decifrar(base.dado));
  const cert = abrirPfx(pfx, senha);
  if (cert.validade < new Date()) throw new Error('O certificado desta empresa está vencido.');
  const emp = base.emp; const it = base.item; const m = emp.perfil_fiscal?.nfse || {};
  return { cert, emp, it, m, amb: m.ambiente === 'producao' ? 1 : 2, proximo: (serie, amb) => rpc('apura_nfse_auto_proximo', { p_item: itemId, p_seg: seg, p_serie: serie, p_amb: amb }, auth), semPdf: true };
}
async function emitir(empresa, itemId, auth, t0, fonte = null) {
  const ctx = fonte || await carregar(empresa, itemId, auth);
  const { cert, emp, it, m, amb } = ctx;
  const d = it.dados || {};
  if (d.v !== 2) throw new Error('Este pedido não é do formulário de NFS-e do app.');
  if (d.nf?.chave) throw new Error('Esta nota já foi emitida.');
  const t = d.tomador || {}; const s = d.servico || {}; const tr = d.trib || {}; const vl = d.valores || {};
  const simples = /simples|mei/i.test(emp.regime || ''); const mei = /mei/i.test(emp.regime || '');
  const cLocEmi = String(m.ibge || '') || await ibgeDe(emp.perfil_fiscal?.cidade || '', emp.uf);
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
  let nDPS;
  try { nDPS = ctx.proximo ? await ctx.proximo(serie, amb) : await rpc('apura_nfse_proximo', { p_empresa: empresa, p_serie: serie, p_amb: amb }, auth); }
  catch (e) { throw new Error(/apura_nfse_proximo/.test(String(e.message)) ? 'Rode o schema_v31.sql no Supabase para emitir NFS-e.' : e.message); }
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
    const dps = await dpsAssinada(x, opcoesAssinatura(cert, alg));
    const r = await pedir(`${HOST[amb].sefin}/SefinNacional/nfse`, { metodo: 'POST', corpo: JSON.stringify({ dpsXmlGZipB64: gzipB64(dps.xml) }), cert });
    return { r, ...json(r), id: dps.id };
  };
  let { r, j, txt, id } = await enviar('sha1');
  if (!(r.ok && (j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64)) && /assinatura|signature|digest/i.test(txt)) ({ r, j, txt, id } = await enviar('sha256'));
  const primeira = { r, j, txt, versao: x.versao };
  // leiaute: se a Sefin recusar a versão (E1235 · versao), tenta a versão anterior do esquema
  if (!(r.ok && (j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64)) && recusaDeLeiaute(txt)) { x.versao = outraVersao(x.versao); ({ r, j, txt, id } = await enviar('sha1')); }
  const nz = j?.nfseXmlGZipB64 || j?.NfseXmlGZipB64;
  if (!r.ok || !nz) {
    // se a troca de leiaute também foi recusada, o motivo que vale é o da primeira tentativa (no leiaute certo do ambiente)
    if (x.versao !== primeira.versao && !(primeira.r.ok)) ({ r, j, txt } = primeira);
    const erros = errosSefin(j);
    return { ok: false, amb, idDps: id, motivo: erros.length ? erros.join(' | ') : `A Sefin Nacional respondeu ${r.status}: ${txt.slice(0, 400)}` };
  }
  const xml = gunzipB64(nz);
  const nf = lerNfse(xml);
  if (!nf.chave) nf.chave = j?.chaveAcesso || j?.ChaveAcesso || '';
  // DANFSe (PDF): o ambiente nacional gera; se não der tempo ou não vier, o apura. mostra o link de consulta
  let pdfB64 = null;
  for (const url of ctx.semPdf ? [] : [`${HOST[amb].adn}/danfse/${nf.chave}`, `${HOST[amb].adn}/contribuintes/danfse/${nf.chave}`]) {
    if (Date.now() - t0 > ORCAMENTO_MS) break;
    try { const p = await pedir(url, { cert, aceita: 'application/pdf, */*', limite: 3000 }); if (p.ok && ehPdf(p.buf)) { pdfB64 = p.buf.toString('base64'); break; } } catch { /* tenta o próximo */ }
  }
  return { ok: true, via: 'netlify', amb, idDps: id, nf: { ...nf, amb, serie, nDPS }, xml, pdfB64, alertas: (j?.alertas || j?.Alertas || []).map((a) => a.Descricao || a.descricao || '').filter(Boolean) };
}

async function cancelar(empresa, itemId, auth) {
  const { cert, emp, it, amb, itens: ctxItens } = await carregar(empresa, itemId, auth);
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
    const ev = await cancelamentoAssinado({ tpAmb: String(ambNota), chave, cnpj: emp.cnpj, cMotivo: d.cMotivo === '2' ? 2 : d.cMotivo === '9' ? 9 : 1, xMotivo, versao: vEv }, opcoesAssinatura(cert, alg));
    const r = await pedir(`${HOST[ambNota].sefin}/SefinNacional/nfse/${chave}/eventos`, { metodo: 'POST', corpo: JSON.stringify({ pedidoRegistroEventoXmlGZipB64: gzipB64(ev.xml) }), cert });
    return { r, ...json(r) };
  };
  let { r, j, txt } = await enviar('sha1');
  if (!r.ok && /assinatura|signature|digest/i.test(txt)) ({ r, j, txt } = await enviar('sha256'));
  if (!r.ok && recusaDeLeiaute(txt)) { vEv = outraVersao(vEv); ({ r, j, txt } = await enviar('sha1')); }
  if (!r.ok) { const erros = errosSefin(j); return { ok: false, motivo: erros.length ? erros.join(' | ') : `A Sefin Nacional respondeu ${r.status}: ${txt.slice(0, 400)}` }; }
  const ez = j?.eventoXmlGZipB64 || j?.EventoXmlGZipB64;
  return { ok: true, via: 'netlify', amb: ambNota, eventoXml: ez ? gunzipB64(ez) : '' };
}

// PDF oficial (DANFSe do ambiente nacional) de uma nota já emitida: o escritório pede de novo quando não veio na emissão
const ehPdf = (buf) => Buffer.isBuffer(buf) && buf.subarray(0, 4).toString('latin1') === '%PDF';
async function pdfOficial(empresa, itemId, auth) {
  const { cert, it, amb } = await carregar(empresa, itemId, auth);
  const nf = it.dados?.nf || {};
  if (!/^[0-9A-Za-z]{50}$/.test(String(nf.chave || ''))) throw new Error('Esta nota ainda não tem a chave de acesso.');
  const a = Number(nf.amb) || amb; const fim = Date.now() + 8500; const tent = [];
  for (const url of [`${HOST[a].adn}/danfse/${nf.chave}`, `${HOST[a].adn}/contribuintes/danfse/${nf.chave}`]) {
    const resta = fim - Date.now(); if (resta < 800) break;
    try {
      const p = await pedir(url, { cert, aceita: 'application/pdf, */*', limite: Math.min(7000, resta) });
      if (p.ok && ehPdf(p.buf)) return { ok: true, pdfB64: p.buf.toString('base64'), amb: a };
      tent.push(`${p.status}${p.buf?.length ? ': ' + p.buf.toString('utf8').slice(0, 160).replace(/\s+/g, ' ') : ''}`);
    } catch (e) { tent.push(`${e?.code ? e.code + ' ' : ''}${e?.message || e}`); }
  }
  return { ok: false, amb: a, motivo: tent.join(' | ') || 'o ambiente nacional não respondeu' };
}

// guarda o XML da nota emitida no armazenamento, na pasta do cliente desta empresa (com o login do cliente)
async function guardarXml(esc, emp, nome, xml, auth) {
  const caminho = `${esc}/${emp}/cli/${Date.now().toString(36)}-${nome}`;
  const r = await fetch(`${SB_URL}/storage/v1/object/cliente/${caminho.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: auth, 'Content-Type': 'application/xml', 'x-upsert': 'false' }, body: xml });
  if (!r.ok) throw new Error(`Não deu para guardar o XML (${r.status}).`);
  return caminho;
}
// notificação para o escritório (no celular e no computador), pela função de notificações do Supabase
async function avisarEscritorio(emp, titulo, corpo, auth) {
  try { await fetch(`${SB_URL}/functions/v1/apura-push`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'enviar', emp, titulo, corpo, url: '/cliente', urlContador: `/contador?abrir=pedidos&emp=${emp}`, tag: `auto-${emp}-${Date.now()}` }) }); } catch { /* sem notificação */ }
}
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function emitirAuto(itemId, auth, t0) {
  const ini = await rpc('apura_cli_nfse_auto_iniciar', { p_item: itemId }, auth); // confere e trava (login do cliente)
  const seg = segredoAuto();
  let it = null; let emp = null;
  const fim = (res) => rpc('apura_nfse_auto_concluir', { p_item: itemId, p_seg: seg, p_res: res }, auth);
  try {
    const fonte = await carregarAuto(itemId, auth); it = fonte.it; emp = fonte.emp;
    const r = await emitir(ini.empresa, itemId, auth, t0, fonte);
    const d = it.dados || {}; const nome = emp.razao || 'Empresa';
    if (!r.ok) {
      await fim({ ok: false, motivo: r.motivo, amb: r.amb });
      await avisarEscritorio(ini.empresa, `${nome} · NFS-e automática falhou`, `Pedido para ${d.tomador?.nome || 'tomador'} (${brl(d.total)}): ${String(r.motivo || '').slice(0, 140)}. Está em Pedidos › Autorizar.`, auth);
      return { ok: false, amb: r.amb, motivo: r.motivo };
    }
    const base = `NFSe ${r.nf.num || ''} ${String(d.tomador?.nome || '').slice(0, 30)}`.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
    let xml = null; try { xml = { a: await guardarXml(ini.escritorio, ini.empresa, `${base}.xml`, r.xml, auth), n: `${base}.xml` }; } catch { /* a nota já existe; o XML fica no ambiente nacional */ }
    const nf = { num: r.nf.num, serie: r.nf.serie || '', emissao: r.nf.emissao, chave: r.nf.chave, total: r.nf.total || d.total, amb: r.amb };
    await fim({ ok: true, nf, xml });
    await avisarEscritorio(ini.empresa, `${nome} · NFS-e nº ${nf.num} emitida${r.amb === 2 ? ' (teste)' : ''}`, `O cliente pediu e a nota saiu automaticamente para ${d.tomador?.nome || 'o tomador'} · ${brl(nf.total)}.`, auth);
    return { ok: true, amb: r.amb, nf, xml };
  } catch (e) {
    const motivo = String(e?.message || e);
    try { await fim({ ok: false, motivo }); } catch { /* o pedido continua para o escritório */ }
    await avisarEscritorio(ini.empresa, `${emp?.razao || 'Cliente'} · NFS-e automática falhou`, `${motivo.slice(0, 160)}. O pedido está em Pedidos › Autorizar.`, auth);
    return { ok: false, motivo };
  }
}

export default async (req) => {
  const t0 = Date.now();
  if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
  const b = await req.json().catch(() => ({}));
  if (!b.empresa) return resp({ erro: 'Informe a empresa.' }, 400);
  try {
    if (b.acao === 'auto_registrar') { await rpc('apura_nfse_auto_registrar', { p_hash: createHash('sha256').update(segredoAuto()).digest('hex') }, auth); return resp({ ok: true }); }
    if (b.acao === 'cert_enviar') return resp(await certClienteEnviar(b.empresa, b.pfx_b64, b.senha, auth));
    if (b.acao === 'cert_aprovar') return resp(await certAprovar(b.empresa, auth));
    if (!b.item) return resp({ erro: 'Informe o pedido.' }, 400);
    if (b.acao === 'emitir') return resp(await emitir(b.empresa, b.item, auth, t0));
    if (b.acao === 'emitir_auto') return resp(await emitirAuto(b.item, auth, t0));
    if (b.acao === 'cancelar') return resp(await cancelar(b.empresa, b.item, auth));
    if (b.acao === 'pdf') return resp(await pdfOficial(b.empresa, b.item, auth));
    return resp({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) { return resp({ erro: String(e?.code ? e.code + ': ' : '') + String(e?.message || e) }, 400); }
};
