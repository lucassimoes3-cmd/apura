// apura. — comunicação com a SEFAZ (NF-e/CT-e) e o Ambiente Nacional da NFS-e.
// Código puro (sem Deno nem Node): montar pedidos, ler respostas, montar e assinar eventos.
// É embutido nas Edge Functions (apura-captura) pelo script de montagem.

export const UF_COD = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 };
export const URL = {
  nfeDist: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
  nfeEvento: 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
  cteDist: 'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
  nfseAdn: 'https://adn.nfse.gov.br/contribuintes/DFe/',
};

// ---------------------------------------------------------------- leitura simples de XML (sem DOM)
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function tag(xml, nome) { const m = String(xml || '').match(new RegExp(`<(?:\\w+:)?${esc(nome)}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${esc(nome)}>`)); return m ? m[1] : ''; }
export function tags(xml, nome) { const out = []; const re = new RegExp(`<(?:\\w+:)?${esc(nome)}(\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${esc(nome)}>`, 'g'); let m; while ((m = re.exec(String(xml || '')))) out.push({ attrs: m[1] || '', corpo: m[2] }); return out; }
export const attr = (attrs, nome) => (String(attrs).match(new RegExp(`${esc(nome)}="([^"]*)"`)) || [])[1] || '';
const txt = (x) => String(x || '').replace(/<[^>]+>/g, '').trim();
const desesc = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const comp = (data) => (data && data.length >= 7 ? data.slice(0, 7) : '');
const num = (s) => Number(String(s || '0').replace(',', '.')) || 0;

// ---------------------------------------------------------------- NF-e: Distribuição DF-e
export function soapDistNFe({ cnpj, uf, ultNSU, chave }) {
  const corpo = chave ? `<consChNFe><chNFe>${chave}</chNFe></consChNFe>` : `<distNSU><ultNSU>${String(ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${UF_COD[uf] || 91}</cUFAutor><CNPJ>${cnpj}</CNPJ>${corpo}</distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
export function soapDistCTe({ cnpj, uf, ultNSU }) {
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><cteDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe"><cteDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00"><tpAmb>1</tpAmb><cUFAutor>${UF_COD[uf] || 91}</cUFAutor><CNPJ>${cnpj}</CNPJ><distNSU><ultNSU>${String(ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU></distDFeInt></cteDadosMsg></cteDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
// resposta: { cStat, xMotivo, ultNSU, maxNSU, docs:[{nsu, schema, b64}] }
export function lerRetDist(xml) {
  const r = tag(xml, 'retDistDFeInt') || xml;
  return { cStat: txt(tag(r, 'cStat')), xMotivo: txt(tag(r, 'xMotivo')), ultNSU: txt(tag(r, 'ultNSU')) || '0', maxNSU: txt(tag(r, 'maxNSU')) || '0',
    docs: tags(r, 'docZip').map((d) => ({ nsu: attr(d.attrs, 'NSU'), schema: attr(d.attrs, 'schema'), b64: d.corpo.trim() })) };
}

// NF-e: resumo, nota completa e eventos
export function lerResNFe(x) {
  const dh = txt(tag(x, 'dhEmi'));
  return { tipo: 'nfe', chave: txt(tag(x, 'chNFe')), numero: String(Number(txt(tag(x, 'chNFe')).slice(25, 34)) || ''), emit_cnpj: txt(tag(x, 'CNPJ')) || txt(tag(x, 'CPF')), emit_nome: desesc(txt(tag(x, 'xNome'))),
    emit_uf: '', dest_cnpj: '', emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(x, 'vNF'))), situacao: ['2', '3'].includes(txt(tag(x, 'cSitNFe'))) ? (txt(tag(x, 'cSitNFe')) === '3' ? 'cancelada' : 'denegada') : 'resumo' };
}
export function lerProcNFe(x) {
  const inf = tag(x, 'infNFe'); const ide = tag(inf, 'ide'); const emit = tag(inf, 'emit'); const dest = tag(inf, 'dest');
  const dh = txt(tag(ide, 'dhEmi')) || txt(tag(ide, 'dEmi'));
  const chave = (String(x).match(/Id="NFe(\d{44})"/) || [])[1] || txt(tag(x, 'chNFe'));
  return { tipo: 'nfe', chave, numero: String(Number(txt(tag(ide, 'nNF')))), emit_cnpj: txt(tag(emit, 'CNPJ')) || txt(tag(emit, 'CPF')), emit_nome: desesc(txt(tag(emit, 'xNome'))), emit_uf: txt(tag(tag(emit, 'enderEmit'), 'UF')),
    dest_cnpj: txt(tag(dest, 'CNPJ')) || txt(tag(dest, 'CPF')), dest_ie: txt(tag(dest, 'IE')), emissao: dh.slice(0, 10), competencia: comp(dh), valor: num(txt(tag(tag(inf, 'ICMSTot'), 'vNF'))), situacao: 'completa', modelo: txt(tag(ide, 'mod')) };
}
// eventos: só interessa cancelamento (110111) e o "cancelamento por substituição" (110112)
export function lerEventoNFe(x) {
  const tp = txt(tag(x, 'tpEvento')); const ch = txt(tag(x, 'chNFe'));
  return { chave: ch, tpEvento: tp, cancelamento: tp === '110111' || tp === '110112' };
}

// ---------------------------------------------------------------- CT-e (só onde a empresa é a tomadora)
export function lerProcCTe(x, cnpjEmpresa) {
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
export const ieIgual = (a, b) => { const n = (x) => String(x || '').replace(/\D/g, '').replace(/^0+/, ''); return !n(a) || !n(b) || n(a) === n(b); };

// ---------------------------------------------------------------- NFS-e (Ambiente de Dados Nacional)
// 1.31: manual do ADN v1.1 (03/11/2026): sem parâmetros o ADN devolve os documentos do CNPJ do próprio certificado;
// cnpjConsulta é só para OUTRO CNPJ (filial). Jeito 0 = em lote, sem cnpjConsulta; 1 = simples; 2 = o antigo, com cnpjConsulta
export const JEITOS_NFSE = 3;
export function urlNfse(nsu, cnpj, jeito = 0) { return `${URL.nfseAdn}${nsu || 0}` + (jeito === 0 ? '?lote=true' : jeito === 2 ? `?cnpjConsulta=${cnpj}&lote=true` : ''); }
export function lerRetNfse(json) {
  const j = json || {}; const lote = j.LoteDFe || j.loteDFe || [];
  return { status: j.StatusProcessamento || j.statusProcessamento || '', docs: lote.map((d) => ({ nsu: String(d.NSU ?? d.nsu ?? ''), chave: d.ChaveAcesso || d.chaveAcesso || '', tipo: d.TipoDocumento || d.tipoDocumento || '', b64: d.ArquivoXml || d.arquivoXml || '' })) };
}
export function lerNfse(x, cnpjEmpresa) {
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
export function dhBrasil(d = new Date()) {
  const t = new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 19);
  return t + '-03:00';
}
// infEvento já na forma canônica (C14N): namespace herdado declarado, atributos em ordem, sem espaços
export function infEvento({ cnpj, chave, tpEvento, just, dh, seq = 1 }) {
  const id = `ID${tpEvento}${chave}${String(seq).padStart(2, '0')}`;
  const det = `<detEvento versao="1.00"><descEvento>${DESC[tpEvento]}</descEvento>${just && Number(tpEvento) === 210240 ? `<xJust>${xe(just)}</xJust>` : ''}</detEvento>`;
  const corpo = `<cOrgao>91</cOrgao><tpAmb>1</tpAmb><CNPJ>${cnpj}</CNPJ><chNFe>${chave}</chNFe><dhEvento>${dh || dhBrasil()}</dhEvento><tpEvento>${tpEvento}</tpEvento><nSeqEvento>${seq}</nSeqEvento><verEvento>1.00</verEvento>${det}`;
  return { id, canonico: `<infEvento xmlns="${NS}" Id="${id}">${corpo}</infEvento>`, semNs: `<infEvento Id="${id}">${corpo}</infEvento>` };
}
const DS = 'http://www.w3.org/2000/09/xmldsig#';
export function signedInfo(id, digest) {
  return `<SignedInfo xmlns="${DS}"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod><SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod><Reference URI="#${id}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms><DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
}
// assinar: sha1b64(texto) e assinarB64(texto) vêm de fora (WebCrypto no servidor; Node nos testes)
export async function eventoAssinado(dados, { sha1b64, assinarB64, certB64 }) {
  const inf = infEvento(dados);
  const digest = await sha1b64(inf.canonico);
  const si = signedInfo(inf.id, digest);
  const sv = await assinarB64(si);
  const sig = `<Signature xmlns="${DS}">${si}<SignatureValue>${sv}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return `<evento versao="1.00">${inf.semNs}${sig}</evento>`;
}
export function soapEvento(eventos, idLote = String(Date.now()).slice(-15)) {
  const env = `<envEvento xmlns="${NS}" versao="1.00"><idLote>${idLote}</idLote>${eventos.join('')}</envEvento>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">${env}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;
}
export function lerRetEvento(xml) {
  const r = tag(xml, 'retEnvEvento') || xml;
  return { cStat: txt(tag(r, 'cStat')), xMotivo: txt(tag(r, 'xMotivo')),
    eventos: tags(r, 'retEvento').map((e) => ({ chave: txt(tag(e.corpo, 'chNFe')), cStat: txt(tag(e.corpo, 'cStat')), xMotivo: txt(tag(e.corpo, 'xMotivo')) })) };
}
// 135 = evento registrado; 136 = registrado sem vínculo; 573 = duplicidade (já manifestada)
export const eventoOk = (c) => ['135', '136', '573'].includes(String(c));
