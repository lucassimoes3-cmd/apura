// apura. — Edge Function "apura-captura": baixa pelo certificado as NF-e de entrada, os CT-e tomados e as NFS-e
// (padrão nacional) de uma empresa; faz a Ciência da Operação para liberar o XML completo; registra eventos.
// Chamada pelo navegador (com o login) ou pelo agendamento de madrugada (com o segredo do banco).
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

// apura. — comunicação com a SEFAZ (NF-e/CT-e) e o Ambiente Nacional da NFS-e.
// Código puro (sem Deno nem Node): montar pedidos, ler respostas, montar e assinar eventos.
// É embutido nas Edge Functions (apura-captura) pelo script de montagem.

const UF_COD = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 };
const URL = {
  nfeDist: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
  nfeEvento: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
  cteDist: 'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
  nfseAdn: 'https://adn.nfse.gov.br/contribuintes/DFe/',
};

// ---------------------------------------------------------------- leitura simples de XML (sem DOM)
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function tag(xml, nome) { const m = String(xml || '').match(new RegExp(`<(?:\\w+:)?${esc(nome)}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${esc(nome)}>`)); return m ? m[1] : ''; }
function tags(xml, nome) { const out = []; const re = new RegExp(`<(?:\\w+:)?${esc(nome)}(\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${esc(nome)}>`, 'g'); let m; while ((m = re.exec(String(xml || '')))) out.push({ attrs: m[1] || '', corpo: m[2] }); return out; }
const attr = (attrs, nome) => (String(attrs).match(new RegExp(`${esc(nome)}="([^"]*)"`)) || [])[1] || '';
const txt = (x) => String(x || '').replace(/<[^>]+>/g, '').trim();
const desesc = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const comp = (data) => (data && data.length >= 7 ? data.slice(0, 7) : '');
const num = (s) => Number(String(s || '0').replace(',', '.')) || 0;

// ---------------------------------------------------------------- NF-e: Distribuição DF-e
function soapDistNFe({ cnpj, uf, ultNSU, chave }) {
  const corpo = chave ? `<consChNFe><chNFe>${chave}</chNFe></consChNFe>` : `<distNSU><ultNSU>${String(ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${UF_COD[uf] || 91}</cUFAutor><CNPJ>${cnpj}</CNPJ>${corpo}</distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
function soapDistCTe({ cnpj, uf, ultNSU }) {
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><cteDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe"><cteDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00"><tpAmb>1</tpAmb><cUFAutor>${UF_COD[uf] || 91}</cUFAutor><CNPJ>${cnpj}</CNPJ><distNSU><ultNSU>${String(ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU></distDFeInt></cteDadosMsg></cteDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
// resposta: { cStat, xMotivo, ultNSU, maxNSU, docs:[{nsu, schema, b64}] }
function lerRetDist(xml) {
  const r = tag(xml, 'retDistDFeInt') || xml;
  return { cStat: txt(tag(r, 'cStat')), xMotivo: txt(tag(r, 'xMotivo')), ultNSU: txt(tag(r, 'ultNSU')) || '0', maxNSU: txt(tag(r, 'maxNSU')) || '0',
    docs: tags(r, 'docZip').map((d) => ({ nsu: attr(d.attrs, 'NSU'), schema: attr(d.attrs, 'schema'), b64: d.corpo.trim() })) };
}

// NF-e: resumo, nota completa e eventos
function lerResNFe(x) {
  const dh = txt(tag(x, 'dhEmi'));
  return { tipo: 'nfe', chave: txt(tag(x, 'chNFe')), numero: String(Number(txt(tag(x, 'chNFe')).slice(25, 34)) || ''), emit_cnpj: txt(tag(x, 'CNPJ')) || txt(tag(x, 'CPF')), emit_nome: desesc(txt(tag(x, 'xNome'))),
    emit_uf: '', dest_cnpj: '', emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(x, 'vNF'))), situacao: ['2', '3'].includes(txt(tag(x, 'cSitNFe'))) ? (txt(tag(x, 'cSitNFe')) === '3' ? 'cancelada' : 'denegada') : 'resumo' };
}
function lerProcNFe(x) {
  const inf = tag(x, 'infNFe'); const ide = tag(inf, 'ide'); const emit = tag(inf, 'emit'); const dest = tag(inf, 'dest');
  const dh = txt(tag(ide, 'dhEmi')) || txt(tag(ide, 'dEmi'));
  const chave = (String(x).match(/Id="NFe(\d{44})"/) || [])[1] || txt(tag(x, 'chNFe'));
  return { tipo: 'nfe', chave, numero: String(Number(txt(tag(ide, 'nNF')))), emit_cnpj: txt(tag(emit, 'CNPJ')) || txt(tag(emit, 'CPF')), emit_nome: desesc(txt(tag(emit, 'xNome'))), emit_uf: txt(tag(tag(emit, 'enderEmit'), 'UF')),
    dest_cnpj: txt(tag(dest, 'CNPJ')) || txt(tag(dest, 'CPF')), dest_ie: txt(tag(dest, 'IE')), emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(tag(inf, 'ICMSTot'), 'vNF'))), situacao: 'completa', modelo: txt(tag(ide, 'mod')) };
}
// eventos: só interessa cancelamento (110111) e o "cancelamento por substituição" (110112)
function lerEventoNFe(x) {
  const tp = txt(tag(x, 'tpEvento')); const ch = txt(tag(x, 'chNFe'));
  return { chave: ch, tpEvento: tp, cancelamento: tp === '110111' || tp === '110112' };
}

// ---------------------------------------------------------------- CT-e (só onde a empresa é a tomadora)
function lerProcCTe(x, cnpjEmpresa) {
  const inf = tag(x, 'infCte'); const ide = tag(inf, 'ide'); const emit = tag(inf, 'emit');
  const chave = (String(x).match(/Id="CTe(\d{44})"/) || [])[1] || txt(tag(x, 'chCTe'));
  let tomador = ''; let tomadorIe = '';
  const t3 = tag(ide, 'toma3'); const t4 = tag(ide, 'toma4');
  if (t4) { tomador = txt(tag(t4, 'CNPJ')) || txt(tag(t4, 'CPF')); tomadorIe = txt(tag(t4, 'IE')); }
  else if (t3 || ide.includes('<toma>')) {
    const t = txt(tag(t3 || ide, 'toma'));
    const bloco = { 0: 'rem', 1: 'exped', 2: 'receb', 3: 'dest' }[t];
    const b = bloco ? tag(inf, bloco) : ''; tomador = txt(tag(b, 'CNPJ')) || txt(tag(b, 'CPF')); tomadorIe = txt(tag(b, 'IE'));
  }
  const dh = txt(tag(ide, 'dhEmi'));
  return { tipo: 'cte', chave, numero: String(Number(txt(tag(ide, 'nCT')))), emit_cnpj: txt(tag(emit, 'CNPJ')), emit_nome: desesc(txt(tag(emit, 'xNome'))), emit_uf: txt(tag(tag(emit, 'enderEmit'), 'UF')),
    dest_cnpj: tomador, dest_ie: tomadorIe, emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(tag(inf, 'vPrest'), 'vTPrest'))), situacao: 'completa', tomadora: !!cnpjEmpresa && tomador === cnpjEmpresa };
}

// IE: só dígitos, sem zeros à esquerda ("ISENTO" e vazio não conferem)
const ieIgual = (a, b) => { const n = (x) => String(x || '').replace(/\D/g, '').replace(/^0+/, ''); return !n(a) || !n(b) || n(a) === n(b); };

// ---------------------------------------------------------------- NFS-e (Ambiente de Dados Nacional)
// 1.31: manual do ADN v1.1 (03/11/2026): sem parâmetros o ADN devolve os documentos do CNPJ do próprio certificado;
// cnpjConsulta é só para OUTRO CNPJ (filial). Jeito 0 = em lote, sem cnpjConsulta; 1 = simples; 2 = o antigo, com cnpjConsulta
const JEITOS_NFSE = 3;
function urlNfse(nsu, cnpj, jeito = 0) { return `${URL.nfseAdn}${nsu || 0}` + (jeito === 0 ? '?lote=true' : jeito === 2 ? `?cnpjConsulta=${cnpj}&lote=true` : ''); }
function lerRetNfse(json) {
  const j = json || {}; const lote = j.LoteDFe || j.loteDFe || [];
  return { status: j.StatusProcessamento || j.statusProcessamento || '', docs: lote.map((d) => ({ nsu: String(d.NSU ?? d.nsu ?? ''), chave: d.ChaveAcesso || d.chaveAcesso || '', tipo: d.TipoDocumento || d.tipoDocumento || '', b64: d.ArquivoXml || d.arquivoXml || '' })) };
}
function lerNfse(x, cnpjEmpresa) {
  const inf = tag(x, 'infNFSe') || x; const dps = tag(inf, 'infDPS') || inf;
  const prest = txt(tag(tag(dps, 'prest'), 'CNPJ')) || txt(tag(tag(inf, 'emit'), 'CNPJ'));
  const toma = txt(tag(tag(dps, 'toma'), 'CNPJ')) || txt(tag(tag(dps, 'toma'), 'CPF'));
  const dh = txt(tag(dps, 'dhEmi')) || txt(tag(inf, 'dhProc'));
  const chave = (String(x).match(/Id="NFS([0-9A-Za-z]{50})"/) || [])[1] || '';
  const ehPrest = prest === cnpjEmpresa;
  return { tipo: ehPrest ? 'nfse_prest' : 'nfse_tom', chave, numero: txt(tag(inf, 'nNFSe')), emit_cnpj: prest, emit_nome: desesc(txt(tag(tag(inf, 'emit'), 'xNome')) || txt(tag(tag(dps, 'prest'), 'xNome'))),
    emit_uf: txt(tag(tag(inf, 'emit'), 'UF')), dest_cnpj: toma, emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(tag(dps, 'vServPrest'), 'vServ')) || txt(tag(inf, 'vLiq'))), situacao: 'completa', origem: 'adn',
    ok: ehPrest || toma === cnpjEmpresa };
}

// ---------------------------------------------------------------- eventos da NF-e (manifestação), assinados
const NS = 'http://www.portalfiscal.inf.br/nfe';
const DESC = { 210210: 'Ciencia da Operacao', 210200: 'Confirmacao da Operacao', 210220: 'Desconhecimento da Operacao', 210240: 'Operacao nao Realizada' };
const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function dhBrasil(d = new Date()) {
  const t = new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 19);
  return t + '-03:00';
}
// infEvento já na forma canônica (C14N): namespace herdado declarado, atributos em ordem, sem espaços
function infEvento({ cnpj, chave, tpEvento, just, dh, seq = 1 }) {
  const id = `ID${tpEvento}${chave}${String(seq).padStart(2, '0')}`;
  const det = `<detEvento versao="1.00"><descEvento>${DESC[tpEvento]}</descEvento>${just && Number(tpEvento) === 210240 ? `<xJust>${xe(just)}</xJust>` : ''}</detEvento>`;
  const corpo = `<cOrgao>91</cOrgao><tpAmb>1</tpAmb><CNPJ>${cnpj}</CNPJ><chNFe>${chave}</chNFe><dhEvento>${dh || dhBrasil()}</dhEvento><tpEvento>${tpEvento}</tpEvento><nSeqEvento>${seq}</nSeqEvento><verEvento>1.00</verEvento>${det}`;
  return { id, canonico: `<infEvento xmlns="${NS}" Id="${id}">${corpo}</infEvento>`, semNs: `<infEvento Id="${id}">${corpo}</infEvento>` };
}
const DS = 'http://www.w3.org/2000/09/xmldsig#';
function signedInfo(id, digest) {
  return `<SignedInfo xmlns="${DS}"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod><SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod><Reference URI="#${id}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms><DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
}
// assinar: sha1b64(texto) e assinarB64(texto) vêm de fora (WebCrypto no servidor; Node nos testes)
async function eventoAssinado(dados, { sha1b64, assinarB64, certB64 }) {
  const inf = infEvento(dados);
  const digest = await sha1b64(inf.canonico);
  const si = signedInfo(inf.id, digest);
  const sv = await assinarB64(si);
  const sig = `<Signature xmlns="${DS}">${si}<SignatureValue>${sv}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return `<evento versao="1.00">${inf.semNs}${sig}</evento>`;
}
function soapEvento(eventos, idLote = String(Date.now()).slice(-15)) {
  const env = `<envEvento xmlns="${NS}" versao="1.00"><idLote>${idLote}</idLote>${eventos.join('')}</envEvento>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">${env}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;
}
function lerRetEvento(xml) {
  const r = tag(xml, 'retEnvEvento') || xml;
  return { cStat: txt(tag(r, 'cStat')), xMotivo: txt(tag(r, 'xMotivo')),
    eventos: tags(r, 'retEvento').map((e) => ({ chave: txt(tag(e.corpo, 'chNFe')), cStat: txt(tag(e.corpo, 'cStat')), xMotivo: txt(tag(e.corpo, 'xMotivo')) })) };
}
// 135 = evento registrado; 136 = registrado sem vínculo; 573 = duplicidade (já manifestada)
const eventoOk = (c) => ['135', '136', '573'].includes(String(c));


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
