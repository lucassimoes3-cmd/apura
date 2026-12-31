// ---- NFS-e padrão nacional: montagem da DPS e do pedido de cancelamento, assinatura XMLDSig (envelopada,
// C14N 1.0). Sem dependências: quem chama passa as funções de hash e de assinatura (forge no servidor,
// crypto nos testes). Leiaute da DPS 1.00 (o mesmo que a Sefin Nacional autorizou para empresas de João Pessoa
// emitindo pela API em dezembro de 2026).
// 1.31: nome com inicial maiúscula em cada palavra (menos de/da/do/das/dos/e no meio); o resto fica como foi digitado
function iniciaisMaiusculas(t) {
  return String(t || '').replace(/\s+/g, ' ').trim().replace(/(^|[\s-])([^\s-]+)/g, (m, a, w) => a + (a && /^(de|da|do|das|dos|e|d')$/i.test(w) && w === w.toLowerCase() ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)));
}

export const NS_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
// leiaute atual da DPS (o Emissor Nacional emite em 1.02 desde dez/2026; a Sefin recusa 1.00 com E1235)
export const VERSAO_DPS = '1.02';
// a produção da Sefin ainda valida no leiaute 1.01 (sem finNFSe/indDest, cNBS depois da descrição) e a produção
// restrita já exige o 1.02 (NT 009). A versão vai pelo ambiente; se a Sefin recusar o leiaute (E1235), troca e tenta de novo.
export const versaoDoAmbiente = (amb) => (Number(amb) === 1 ? '1.01' : '1.02');
export const outraVersao = (v) => (v === '1.02' ? '1.01' : '1.02');
// recusa por leiaute (E1235 citando versão ou elementos que só existem num dos leiautes)
export const recusaDeLeiaute = (txt) => /E1235/.test(txt) && /versao|TVerNFSe|finNFSe|indDest|cNBS|xDescServ|TSIdPedRegEvt|TSChaveNFSe|nPedRegEvento/i.test(txt);
const NS_DS = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
export const ALG = {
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
export const v2 = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

export function idDps({ cMun, doc, serie, nDPS }) {
  const d = dig(doc);
  return 'DPS' + dig(cMun).padStart(7, '0') + (d.length === 11 ? '1' : '2') + d.padStart(14, '0') + String(serie).padStart(5, '0') + String(nDPS).padStart(15, '0');
}
// data e hora em Brasília, no formato AAAA-MM-DDThh:mm:ss-03:00
export function agoraBR(d = new Date()) {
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
export function montarInfDps(x) {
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
export async function assinar(id, canon, { hash, assinarTexto, certB64, alg = 'sha1' }) {
  const A = ALG[alg];
  const digest = await hash(canon, alg);
  const si = `<SignedInfo xmlns="${NS_DS}"><CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod><SignatureMethod Algorithm="${A.sig}"></SignatureMethod><Reference URI="#${id}"><Transforms><Transform Algorithm="${NS_DS}enveloped-signature"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms><DigestMethod Algorithm="${A.dig}"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const valor = await assinarTexto(si, alg);
  return `<Signature xmlns="${NS_DS}">${si.replace(` xmlns="${NS_DS}"`, '')}<SignatureValue>${valor}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
}
export async function dpsAssinada(x, opts) {
  const r = montarInfDps(x);
  const sig = await assinar(r.id, r.canon, opts);
  return { id: r.id, xml: `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NS_NFSE}" versao="${x.versao || VERSAO_DPS}">${r.xml}${sig}</DPS>` };
}
// pedido de cancelamento (evento 101101): 1 erro na emissão, 2 serviço não prestado, 9 outros
// leiaute novo (esquemas de 2026): o Id é "PRE" + chave (50, com letras) + código do evento (6); o nPedRegEvento saiu do Id e do corpo
export async function cancelamentoAssinado({ tpAmb, chave, cnpj, cMotivo, xMotivo, verAplic = 'apura_1.30', dhEvento, versao }, opts) {
  const id = 'PRE' + chave + '101101';
  const corpo = el('tpAmb', tpAmb) + el('verAplic', verAplic) + el('dhEvento', dhEvento || agoraBR()) + el('CNPJAutor', dig(cnpj)) + el('chNFSe', chave)
    + grupo('e101101', el('xDesc', 'Cancelamento de NFS-e') + el('cMotivo', String(cMotivo || 1)) + el('xMotivo', limpa(xMotivo, 255)));
  const canon = `<infPedReg xmlns="${NS_NFSE}" Id="${id}">${corpo}</infPedReg>`;
  const sig = await assinar(id, canon, opts);
  return { id, xml: `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento xmlns="${NS_NFSE}" versao="${versao || VERSAO_DPS}"><infPedReg Id="${id}">${corpo}</infPedReg>${sig}</pedRegEvento>` };
}
// leitura da NFS-e autorizada (o que interessa ao apura.)
export function lerNfse(xml) {
  const g = (t) => (String(xml).match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '';
  const chave = (String(xml).match(/<infNFSe[^>]*Id="NFS([0-9A-Za-z]{50})"/) || [])[1] || '';
  return { num: g('nNFSe'), chave, emissao: (g('dhProc') || g('dhEmi')).slice(0, 10), total: Number(g('vServ') || 0), liquido: Number(g('vLiq') || 0), cStat: g('cStat') };
}
// mensagens de erro da Sefin, em qualquer das formas que a API devolve
export function errosSefin(j) {
  const l = j?.erros || j?.Erros || j?.erro || j?.Erro || [];
  const arr = Array.isArray(l) ? l : [l];
  return arr.filter(Boolean).map((e) => [e.Codigo || e.codigo, e.Descricao || e.descricao || e.mensagem, e.Complemento || e.complemento].filter(Boolean).join(' · ')).filter(Boolean);
}
