// apura. — Edge Function "apura-nfse": emite e cancela NFS-e (padrão nacional) de um pedido feito pelo app do
// cliente e autorizado pelo escritório. Monta a DPS a partir do pedido guardado no banco (nunca do que o navegador
// manda), assina com o certificado A1 da empresa (cofre) e envia à Sefin Nacional com o mesmo certificado (mTLS).
// Ambiente de teste (produção restrita) ou produção, conforme o modelo da NFS-e da empresa.
// Montado a partir de supabase/functions/_fonte.
import forge from 'npm:node-forge@1.3.1';
import { createClient } from 'npm:@supabase/supabase-js@2';
// ---- comum às funções do apura. (CORS, resposta, cofre do certificado, leitura do .pfx)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-apura-cron, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL');
const CHAVE_PUB = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const cliente = (auth) => createClient(URL_SB, CHAVE_PUB, { global: { headers: auth ? { Authorization: auth } : {} }, auth: { persistSession: false, autoRefreshToken: false } });
const fmtCnpj = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const deb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// cofre: AES-GCM com a chave guardada em Edge Functions › Secrets (APURA_CERT_KEY)
async function chaveCofre() {
  const seg = Deno.env.get('APURA_CERT_KEY');
  if (!seg || seg.length < 16) throw new Error('Falta configurar o segredo APURA_CERT_KEY no Supabase (Edge Functions › Secrets).');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function cifrar(texto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveCofre(), new TextEncoder().encode(texto)));
  const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return b64(out);
}
async function decifrar(dado) {
  const u = deb64(dado);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, await chaveCofre(), u.subarray(12)));
}
// .pfx → chave, certificado, titular, CNPJ e validade
function lerPfx(pfxB64, senha) {
  let p12;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(pfxB64)), String(senha || '')); }
  catch (e) { throw new Error(/MAC|password|senha/i.test(String(e?.message)) ? 'Senha do certificado incorreta.' : 'Não foi possível abrir o certificado (' + (e?.message || e) + ').'); }
  const O = forge.pki.oids;
  const kb = (p12.getBags({ bagType: O.pkcs8ShroudedKeyBag })[O.pkcs8ShroudedKeyBag] || [])[0] || (p12.getBags({ bagType: O.keyBag })[O.keyBag] || [])[0];
  const certs = (p12.getBags({ bagType: O.certBag })[O.certBag] || []).map((b) => b.cert).filter(Boolean);
  if (!kb?.key || !certs.length) throw new Error('O arquivo não contém a chave e o certificado (use o .pfx do certificado A1).');
  const key = kb.key;
  const cert = certs.find((c) => c.publicKey?.n && c.publicKey.n.equals(key.n)) || certs[0];
  const cn = cert.subject.getField('CN')?.value || '';
  const cnpj = (cn.match(/(\d{14})/) || [])[1] || '';
  return { key, cert, chain: certs.filter((c) => c !== cert), titular: cn.split(':')[0].trim(), cnpj, validade: cert.validity.notAfter.toISOString().slice(0, 10) };
}

// ---- NFS-e padrão nacional: montagem da DPS e do pedido de cancelamento, assinatura XMLDSig (envelopada,
// C14N 1.0). Sem dependências: quem chama passa as funções de hash e de assinatura (forge no servidor,
// crypto nos testes). Leiaute da DPS 1.00 (o mesmo que a Sefin Nacional autorizou para empresas de João Pessoa
// emitindo pela API em dezembro de 2026).
// 1.31: nome com inicial maiúscula em cada palavra (menos de/da/do/das/dos/e no meio); o resto fica como foi digitado
function iniciaisMaiusculas(t) {
  return String(t || '').replace(/\s+/g, ' ').trim().replace(/(^|[\s-])([^\s-]+)/g, (m, a, w) => a + (a && /^(de|da|do|das|dos|e|d')$/i.test(w) && w === w.toLowerCase() ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)));
}

const NS_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
// leiaute atual da DPS (o Emissor Nacional emite em 1.02 desde dez/2026; a Sefin recusa 1.00 com E1235)
const VERSAO_DPS = '1.02';
// a produção da Sefin ainda valida no leiaute 1.01 (sem finNFSe/indDest, cNBS depois da descrição) e a produção
// restrita já exige o 1.02 (NT 009). A versão vai pelo ambiente; se a Sefin recusar o leiaute (E1235), troca e tenta de novo.
const versaoDoAmbiente = (amb) => (Number(amb) === 1 ? '1.01' : '1.02');
const outraVersao = (v) => (v === '1.02' ? '1.01' : '1.02');
// recusa por leiaute (E1235 citando versão ou elementos que só existem num dos leiautes)
const recusaDeLeiaute = (txt) => /E1235/.test(txt) && /versao|TVerNFSe|finNFSe|indDest|cNBS|xDescServ|TSIdPedRegEvt|TSChaveNFSe|nPedRegEvento/i.test(txt);
const NS_DS = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ALG = {
  sha1: { sig: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', dig: 'http://www.w3.org/2000/09/xmldsig#sha1' },
  sha256: { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', dig: 'http://www.w3.org/2001/04/xmlenc#sha256' },
};
// texto já na forma canônica (C14N): só & < > e CR são trocados
const tx = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const limpa = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\s+$/g, '').slice(0, max);
const vazio = (v) => v === undefined || v === null || v === '';
const el = (t, v) => (vazio(v) ? '' : `<${t}>${tx(v)}</${t}>`);
const grupo = (t, dentro) => (dentro ? `<${t}>${dentro}</${t}>` : '');
const dig = (v) => String(v ?? '').replace(/\D/g, '');
const v2 = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

function idDps({ cMun, doc, serie, nDPS }) {
  const d = dig(doc);
  return 'DPS' + dig(cMun).padStart(7, '0') + (d.length === 11 ? '1' : '2') + d.padStart(14, '0') + String(serie).padStart(5, '0') + String(nDPS).padStart(15, '0');
}
// data e hora em Brasília, no formato AAAA-MM-DDThh:mm:ss-03:00
function agoraBR(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}-03:00`;
}

/**
 * x = { tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, cLocEmi,
 *   prest: { cnpj, im, fone, email, opSimpNac (1 não optante, 2 MEI, 3 ME/EPP), regApTribSN, regEspTrib },
 *   toma: { doc, im, nome, cMun, cep, xLgr, nro, xCpl, xBairro, fone, email },
 *   serv: { cLocPrestacao, cTribNac, cTribMun, xDescServ, cNBS, xInfComp },
 *   valores: { vServ, vDescIncond, vDescCond, tribISSQN, tpRetISSQN, pAliq,
 *     piscofins: { CST, vBC, pPis, pCofins, vPis, vCofins, tpRet }, vRetCP, vRetIRRF, vRetCSLL,
 *     totTrib: { sn } | { fed, est, mun } } }
 */
function montarInfDps(x) {
  const novo = !/^1\.0[01]$/.test(x.versao || VERSAO_DPS); // leiaute 1.02 (NT 009)
  const p = x.prest || {}; const t = x.toma || {}; const s = x.serv || {}; const v = x.valores || {};
  const id = idDps({ cMun: x.cLocEmi, doc: p.cnpj, serie: x.serie, nDPS: x.nDPS });
  const td = dig(t.doc);
  const prest = el('CNPJ', dig(p.cnpj)) + el('IM', p.im) + el('fone', dig(p.fone).slice(0, 20) || '') + el('email', limpa(p.email, 80))
    + grupo('regTrib', el('opSimpNac', p.opSimpNac || '1') + (String(p.opSimpNac) === '3' ? el('regApTribSN', p.regApTribSN || '1') : '') + el('regEspTrib', p.regEspTrib ?? '0'));
  const toma = !td ? '' : (td.length === 11 ? el('CPF', td) : el('CNPJ', td)) + el('IM', t.im) + el('xNome', limpa(iniciaisMaiusculas(t.nome), 300))
    // endereço do tomador só completo (município, CEP, rua e bairro): pessoa física sem endereço vai sem o grupo, que é opcional
    + (t.cMun && dig(t.cep).length === 8 && limpa(t.xLgr, 255) && limpa(t.xBairro, 60) ? grupo('end', grupo('endNac', el('cMun', dig(t.cMun)) + el('CEP', dig(t.cep))) + el('xLgr', limpa(t.xLgr, 255)) + el('nro', limpa(t.nro || 'S/N', 60)) + el('xCpl', limpa(t.xCpl, 156)) + el('xBairro', limpa(t.xBairro, 60))) : '')
    + el('fone', dig(t.fone).slice(0, 20) || '') + el('email', limpa(t.email, 80));
  const serv = grupo('locPrest', el('cLocPrestacao', dig(s.cLocPrestacao)))
    + grupo('cServ', el('cTribNac', dig(s.cTribNac)) + el('cTribMun', s.cTribMun) + (novo ? el('cNBS', dig(s.cNBS)) + el('xDescServ', limpa(s.xDescServ, 2000)) : el('xDescServ', limpa(s.xDescServ, 2000)) + el('cNBS', dig(s.cNBS))))
    + (s.xInfComp ? grupo('infoCompl', el('xInfComp', limpa(s.xInfComp, 2000))) : '');
  const desc = (Number(v.vDescIncond) > 0 || Number(v.vDescCond) > 0) ? grupo('vDescCondIncond', (Number(v.vDescIncond) > 0 ? el('vDescIncond', v2(v.vDescIncond)) : '') + (Number(v.vDescCond) > 0 ? el('vDescCond', v2(v.vDescCond)) : '')) : '';
  const pc = v.piscofins;
  const piscofins = pc && pc.CST && (String(pc.tpRet ?? '0') !== '0' || pc.CST !== '00') ? grupo('piscofins', el('CST', pc.CST) + (Number(pc.vBC) > 0 ? el('vBCPisCofins', v2(pc.vBC)) : '') + (Number(pc.pPis) > 0 ? el('pAliqPis', v2(pc.pPis)) : '') + (Number(pc.pCofins) > 0 ? el('pAliqCofins', v2(pc.pCofins)) : '')
    + (Number(pc.vPis) > 0 ? el('vPis', v2(pc.vPis)) : '') + (Number(pc.vCofins) > 0 ? el('vCofins', v2(pc.vCofins)) : '') + el('tpRetPisCofins', pc.tpRet ?? '0')) : '';
  const fed = piscofins + (Number(v.vRetCP) > 0 ? el('vRetCP', v2(v.vRetCP)) : '') + (Number(v.vRetIRRF) > 0 ? el('vRetIRRF', v2(v.vRetIRRF)) : '') + (Number(v.vRetCSLL) > 0 ? el('vRetCSLL', v2(v.vRetCSLL)) : '');
  const tt = v.totTrib || {};
  const totTrib = !vazio(tt.sn) ? el('pTotTribSN', v2(tt.sn))
    : (!vazio(tt.fed) || !vazio(tt.est) || !vazio(tt.mun)) ? grupo('pTotTrib', el('pTotTribFed', v2(tt.fed)) + el('pTotTribEst', v2(tt.est)) + el('pTotTribMun', v2(tt.mun))) : el('indTotTrib', '0');
  const trib = grupo('tribMun', el('tribISSQN', v.tribISSQN || '1') + el('tpRetISSQN', v.tpRetISSQN || '1') + (Number(v.pAliq) > 0 ? el('pAliq', v2(v.pAliq)) : ''))
    + grupo('tribFed', fed) + grupo('totTrib', totTrib);
  const corpo = el('tpAmb', x.tpAmb) + el('dhEmi', x.dhEmi) + el('verAplic', x.verAplic || 'apura_1.30') + el('serie', String(x.serie)) + el('nDPS', String(Number(x.nDPS)))
    + el('dCompet', x.dCompet) + el('tpEmit', '1') + (novo ? el('finNFSe', '0') : '') + el('cLocEmi', dig(x.cLocEmi))
    + grupo('prest', prest) + grupo('toma', toma) + (novo && td ? el('indDest', '0') : '') + grupo('serv', serv)
    + grupo('valores', grupo('vServPrest', el('vServ', v2(v.vServ))) + desc + grupo('trib', trib));
  // forma canônica do elemento assinado: a declaração do namespace do pai entra nele (C14N inclusivo)
  return { id, canon: `<infDPS xmlns="${NS_NFSE}" Id="${id}">${corpo}</infDPS>`, xml: `<infDPS Id="${id}">${corpo}</infDPS>` };
}

// assinatura envelopada: hash(texto) e assinar(texto) devolvem base64; certB64 é o certificado (DER) em base64
async function assinar(id, canon, { hash, assinarTexto, certB64, alg = 'sha1' }) {
  const A = ALG[alg];
  const digest = await hash(canon, alg);
  const si = `<SignedInfo xmlns="${NS_DS}"><CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod><SignatureMethod Algorithm="${A.sig}"></SignatureMethod><Reference URI="#${id}"><Transforms><Transform Algorithm="${NS_DS}enveloped-signature"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms><DigestMethod Algorithm="${A.dig}"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const valor = await assinarTexto(si, alg);
  return `<Signature xmlns="${NS_DS}">${si.replace(` xmlns="${NS_DS}"`, '')}<SignatureValue>${valor}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
}
async function dpsAssinada(x, opts) {
  const r = montarInfDps(x);
  const sig = await assinar(r.id, r.canon, opts);
  return { id: r.id, xml: `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NS_NFSE}" versao="${x.versao || VERSAO_DPS}">${r.xml}${sig}</DPS>` };
}
// pedido de cancelamento (evento 101101): 1 erro na emissão, 2 serviço não prestado, 9 outros
// leiaute novo (esquemas de 2026): o Id é "PRE" + chave (50, com letras) + código do evento (6); o nPedRegEvento saiu do Id e do corpo
async function cancelamentoAssinado({ tpAmb, chave, cnpj, cMotivo, xMotivo, verAplic = 'apura_1.30', dhEvento, versao }, opts) {
  const id = 'PRE' + chave + '101101';
  const corpo = el('tpAmb', tpAmb) + el('verAplic', verAplic) + el('dhEvento', dhEvento || agoraBR()) + el('CNPJAutor', dig(cnpj)) + el('chNFSe', chave)
    + grupo('e101101', el('xDesc', 'Cancelamento de NFS-e') + el('cMotivo', String(cMotivo || 1)) + el('xMotivo', limpa(xMotivo, 255)));
  const canon = `<infPedReg xmlns="${NS_NFSE}" Id="${id}">${corpo}</infPedReg>`;
  const sig = await assinar(id, canon, opts);
  return { id, xml: `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento xmlns="${NS_NFSE}" versao="${versao || VERSAO_DPS}"><infPedReg Id="${id}">${corpo}</infPedReg>${sig}</pedRegEvento>` };
}
// leitura da NFS-e autorizada (o que interessa ao apura.)
function lerNfse(xml) {
  const g = (t) => (String(xml).match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '';
  const chave = (String(xml).match(/<infNFSe[^>]*Id="NFS([0-9A-Za-z]{50})"/) || [])[1] || '';
  return { num: g('nNFSe'), chave, emissao: (g('dhProc') || g('dhEmi')).slice(0, 10), total: Number(g('vServ') || 0), liquido: Number(g('vLiq') || 0), cStat: g('cStat') };
}
// mensagens de erro da Sefin, em qualquer das formas que a API devolve
function errosSefin(j) {
  const l = j?.erros || j?.Erros || j?.erro || j?.Erro || [];
  const arr = Array.isArray(l) ? l : [l];
  return arr.filter(Boolean).map((e) => [e.Codigo || e.codigo, e.Descricao || e.descricao || e.mensagem, e.Complemento || e.complemento].filter(Boolean).join(' · ')).filter(Boolean);
}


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
