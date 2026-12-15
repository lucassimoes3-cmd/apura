// apura. — leitura de arquivos fiscais no navegador (nada é enviado para servidor)
// NF-e (XML), DANFE (PDF), SPED Fiscal (TXT), extrato/DAR da SEFAZ-PB (PDF) e ZIP com XMLs.

const UF_COD = { 11:'RO',12:'AC',13:'AM',14:'RR',15:'PA',16:'AP',17:'TO',21:'MA',22:'PI',23:'CE',24:'RN',25:'PB',26:'PE',27:'AL',28:'SE',29:'BA',
  31:'MG',32:'ES',33:'RJ',35:'SP',41:'PR',42:'SC',43:'RS',50:'MS',51:'MT',52:'GO',53:'DF' };
export const ufDoCodigo = (c) => UF_COD[Number(c)] || '';
export const num = (s) => { if (s === null || s === undefined || s === '') return 0; const t = String(s).trim(); return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) || 0 : Number(t) || 0; };
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const dig = (s) => String(s || '').replace(/\D/g, '');

// ----------------------------------------------------------------- XML NF-e
export function lerXmlNFe(texto, nomeArquivo = '') {
  const doc = new DOMParser().parseFromString(texto, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML inválido');
  const g = (el, tag) => { const x = el?.getElementsByTagNameNS('*', tag)[0] || el?.getElementsByTagName(tag)[0]; return x ? x.textContent.trim() : ''; };
  const all = (el, tag) => Array.from(el.getElementsByTagNameNS('*', tag).length ? el.getElementsByTagNameNS('*', tag) : el.getElementsByTagName(tag));
  const inf = all(doc, 'infNFe')[0];
  if (!inf) {
    if (all(doc, 'NFSe').length || all(doc, 'CompNfse').length) throw new Error('É uma NFS-e (nota de serviço) — use o módulo NFS-e');
    if (all(doc, 'resNFe').length) throw new Error('XML só com resumo: falta a manifestação (Ciência da Operação) para baixar o XML completo');
    throw new Error('Não é um XML de NF-e');
  }
  const chave = dig(inf.getAttribute('Id'));
  const ide = all(inf, 'ide')[0], emit = all(inf, 'emit')[0], dest = all(inf, 'dest')[0], tot = all(inf, 'ICMSTot')[0];
  const transp = all(inf, 'transp')[0];
  const nota = {
    origem: 'xml', arquivo: nomeArquivo, chave,
    numero: String(Number(g(ide, 'nNF'))), serie: g(ide, 'serie'),
    emissao: (g(ide, 'dhEmi') || g(ide, 'dEmi')).slice(0, 10),
    tpNF: g(ide, 'tpNF'), finNFe: g(ide, 'finNFe'), idDest: g(ide, 'idDest'), indFinal: g(ide, 'indFinal'), natOp: g(ide, 'natOp'), mod: g(ide, 'mod'),
    cStat: g(all(doc, 'infProt')[0], 'cStat'),
    emit: { cnpj: dig(g(emit, 'CNPJ') || g(emit, 'CPF')), nome: g(emit, 'xNome'), uf: g(all(emit, 'enderEmit')[0], 'UF'), crt: g(emit, 'CRT') },
    dest: { cnpj: dig(g(dest, 'CNPJ') || g(dest, 'CPF')), nome: g(dest, 'xNome'), uf: g(all(dest || doc, 'enderDest')[0], 'UF'), ie: dig(g(dest, 'IE')), indIEDest: g(dest, 'indIEDest') },
    modFrete: g(transp, 'modFrete'),
    totais: { vProd: num(g(tot, 'vProd')), vFrete: num(g(tot, 'vFrete')), vSeg: num(g(tot, 'vSeg')), vDesc: num(g(tot, 'vDesc')),
      vOutro: num(g(tot, 'vOutro')), vIPI: num(g(tot, 'vIPI')), vICMS: num(g(tot, 'vICMS')), vST: num(g(tot, 'vST')), vNF: num(g(tot, 'vNF')),
      vBC: num(g(tot, 'vBC')), vII: num(g(tot, 'vII')), vIPIDevol: num(g(tot, 'vIPIDevol')), vICMSDeson: num(g(tot, 'vICMSDeson')), vFCPST: num(g(tot, 'vFCPST')), vPIS: num(g(tot, 'vPIS')), vCOFINS: num(g(tot, 'vCOFINS')) },
    infCpl: g(all(inf, 'infAdic')[0], 'infCpl'),
    itens: [],
  };
  for (const det of all(inf, 'det')) {
    const prod = all(det, 'prod')[0], imp = all(det, 'imposto')[0];
    const icmsGrp = all(imp, 'ICMS')[0]; const icms = icmsGrp?.firstElementChild || null;
    const ipi = all(imp, 'IPI')[0];
    nota.itens.push({
      n: Number(det.getAttribute('nItem')),
      cProd: g(prod, 'cProd'), xProd: g(prod, 'xProd'), ncm: dig(g(prod, 'NCM')), cest: dig(g(prod, 'CEST')), cfop: g(prod, 'CFOP'), gtin: dig(g(prod, 'cEAN')),
      uCom: g(prod, 'uCom'), qCom: num(g(prod, 'qCom')),
      vProd: num(g(prod, 'vProd')), vDesc: num(g(prod, 'vDesc')), vFrete: num(g(prod, 'vFrete')), vSeg: num(g(prod, 'vSeg')), vOutro: num(g(prod, 'vOutro')),
      orig: g(icms, 'orig'), cst: g(icms, 'CST') || g(icms, 'CSOSN'),
      vBC: num(g(icms, 'vBC')), pICMS: num(g(icms, 'pICMS')), vICMS: num(g(icms, 'vICMS')), pRedBC: num(g(icms, 'pRedBC')),
      vBCST: num(g(icms, 'vBCST')), vICMSST: num(g(icms, 'vICMSST')) + num(g(icms, 'vICMSSTRet')) * 0,
      pCredSN: num(g(icms, 'pCredSN')), vCredICMSSN: num(g(icms, 'vCredICMSSN')),
      vIPI: num(g(ipi, 'vIPI')),
      // campos extras usados pela Auditoria
      modBC: g(icms, 'modBC'), pMVAST: num(g(icms, 'pMVAST')), vICMSDeson: num(g(icms, 'vICMSDeson')), grupoIcms: icms?.localName || '',
      temIcmsUFDest: !!all(imp, 'ICMSUFDest').length,
      cstIpi: g(ipi, 'CST'), pIPI: num(g(ipi, 'pIPI')),
      ...(() => { const pis = all(imp, 'PIS')[0]?.firstElementChild, cof = all(imp, 'COFINS')[0]?.firstElementChild;
        return { cstPis: g(pis, 'CST'), pPIS: num(g(pis, 'pPIS')), vPIS: num(g(pis, 'vPIS')), cstCofins: g(cof, 'CST'), pCOFINS: num(g(cof, 'pCOFINS')), vCOFINS: num(g(cof, 'vCOFINS')) }; })(),
    });
  }
  return nota;
}

// ----------------------------------------------------------------- PDF (pdf.js embutido)
let pdfjsP = null;
async function pdfjs() {
  if (!pdfjsP) pdfjsP = import('../vendor/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href; return m; });
  return pdfjsP;
}
// devolve páginas: cada uma com itens {s, x, y, w}
export async function textoDoPdf(bytes) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false }).promise;
  const paginas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p); const tc = await pg.getTextContent();
    paginas.push(tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width })));
  }
  return paginas;
}
function linhas(itens, tol = 2) {
  const rows = [];
  for (const it of [...itens].sort((a, b) => b.y - a.y)) {
    const r = rows.find((q) => Math.abs(q.y - it.y) <= tol);
    if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] });
  }
  rows.forEach((r) => r.its.sort((a, b) => a.x - b.x));
  return rows.map((r) => ({ y: r.y, its: r.its, t: r.its.map((i) => i.s).join(' | ') }));
}
export const tipoPdf = (paginas) => {
  const t = paginas.slice(0, 3).flat().map((i) => i.s).join(' ').toUpperCase();
  if (/EXTRATO DEMONSTRATIVO DA FATURA|DAR - MOD|NOSSO N[ÚU]MERO/.test(t)) return 'extrato';
  if (/DANFE|DOCUMENTO AUXILIAR DA NOTA FISCAL ELETR/.test(t)) return 'danfe';
  if (/DANFSE|NFS-E|NOTA FISCAL DE SERVI/.test(t)) return 'nfse';
  if (/RELA[ÇC][ÃA]O DE NOTAS/.test(t)) return 'relacao';
  return 'desconhecido';
};

// ----------------------------------------------------------------- Extrato / DAR SEFAZ-PB
export function lerExtrato(paginas, nomeArquivo = '') {
  const rows = paginas.flatMap((p) => linhas(p).map((r) => r.t));
  const tudo = rows.join('\n');
  const g = { arquivo: nomeArquivo, receita: '', descricao: '', numero: '', referencia: '', vencimento: '', total: 0, notas: [] };
  let m = tudo.match(/Nosso N[úu]mero:\s*\|?\s*(\d+)\s*\|\s*Receita:\s*\|?\s*(\d+)\s*\|\s*([^\n|]+)/i);
  if (m) { g.numero = m[1]; g.receita = m[2]; g.descricao = m[3].trim(); }
  m = tudo.match(/(\d{8,12})\s*\|\s*(\d{2}\/\d{4})\s*\|\s*(\d{2}\/\d{2}\/\d{4})/);
  if (m) { if (!g.numero) g.numero = m[1]; g.referencia = m[2]; g.vencimento = m[3].split('/').reverse().join('-'); }
  if (!g.vencimento) { m = tudo.match(/N[ÃA]O RECEBER AP[ÓO]S\s*(\d{2}\/\d{2}\/\d{4})/i); if (m) g.vencimento = m[1].split('/').reverse().join('-'); }
  if (!g.receita) { m = tudo.match(/03 - Receita[\s\S]{0,80}?\|\s*(\d{4})\b/); if (m) g.receita = m[1]; }
  if (!g.descricao) { m = tudo.match(/DAR - MOD 2\s*\|\s*([^|\n]+)/); if (m) g.descricao = m[1].trim(); }
  m = tudo.match(/TOTAL A RECOLHER[\s\S]{0,200}?R\$\s*([\d.]+,\d{2})/i) || tudo.match(/Total:\s*\|\s*([\d.]+,\d{2})/i);
  if (m) g.total = num(m[1]);
  const re = /^(\d{1,9})\s*\|\s*(\d{2}\/\d{2}\/\d{4})\s*\|\s*(\d{2}\/\d{2}\/\d{4})\s*\|(?:.*?\|)?\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\s*\|\s*([A-Z]{2})\s*\|\s*([\d.]+,\d{2})\s*\|\s*([\d.]+,\d{2})\s*\|\s*([\d.]+,\d{2})/;
  for (const l of rows) {
    const x = l.match(re); if (!x) continue;
    g.notas.push({ numero: String(Number(x[1])), cobranca: x[2], emissao: x[3].split('/').reverse().join('-'), cnpj: dig(x[4]), uf: x[5], icms: num(x[6]), bc: num(x[7]), frete: num(x[8]) });
  }
  // extrato da DIFAL (1108): "Extrato demonstrativo de documentos fiscais" — chave | NFe | número | valor
  if (!g.notas.length) {
    const re2 = /(\d{44})\s*\|\s*NF-?e\s*\|\s*(\d{1,9})\s*\|\s*([\d.]+,\d{2})/i;
    for (const l of rows) {
      const x = l.replace(/(\d)\s*\|\s*(?=\d{2,}\s*\|\s*NF)/, '$1').match(re2); if (!x) continue;
      const ch = x[1];
      g.notas.push({ numero: String(Number(x[2])), chave: ch, cobranca: '', emissao: `20${ch.slice(2, 4)}-${ch.slice(4, 6)}-01`, cnpj: ch.slice(6, 20), uf: ufDoCodigo(ch.slice(0, 2)), icms: num(x[3]), bc: 0, frete: 0 });
    }
    if (g.notas.length) {
      m = tudo.match(/DAR:\s*\|?\s*(\d{8,12})/i); if (m) g.numero = m[1];
      m = tudo.match(/Receita:\s*\|?\s*(\d{4})\s*-\s*([^\n|]+)/i); if (m) { g.receita = m[1]; g.descricao = m[2].trim(); }
      m = tudo.match(/Refer[êe]ncia:\s*\|?\s*(\d{2}\/\d{4})/i); if (m) g.referencia = m[1];
      m = tudo.match(/Total:\s*\|?\s*([\d.]+,\d{2})/i); if (m) g.total = num(m[1]);
    }
  }
  if (!g.total) g.total = r2(g.notas.reduce((s, n) => s + n.icms, 0));
  m = tudo.match(/Inscri[çc][ãa]o\/CGC\/CPF[\s\S]{0,160}?(\d{2}\.\d{3}\.\d{3}-\d)/i) || tudo.match(/\b(\d{2}\.\d{3}\.\d{3}-\d)\b/);
  g.ie = m ? dig(m[1]) : '';
  if (!g.receita && !g.notas.length) throw new Error('Não reconheci o extrato da SEFAZ neste PDF');
  return g;
}

// ----------------------------------------------------------------- DANFE (PDF) — leitura aproximada
// O XML é o caminho principal. No PDF, os valores são lidos pela posição das colunas.
function valorAbaixo(its, rotulo, ymax = 26) {
  const lab = its.find((i) => rotulo.test(i.s)); if (!lab) return null;
  const cx = lab.x + lab.w / 2;
  const cand = its.filter((i) => /^-?[\d.]+,\d{2}$/.test(i.s) && i.y < lab.y && lab.y - i.y <= ymax && i.x + i.w >= lab.x - 4 && i.x <= lab.x + Math.max(lab.w, 60) + 6);
  if (!cand.length) return null;
  cand.sort((a, b) => (lab.y - a.y) - (lab.y - b.y) || Math.abs(a.x + a.w / 2 - cx) - Math.abs(b.x + b.w / 2 - cx));
  return num(cand[0].s);
}
export function lerDanfe(paginas, nomeArquivo = '') {
  const notas = []; let atual = null;
  for (const its of paginas) {
    const txt = its.map((i) => i.s).join(' ');
    const mk = txt.replace(/[\s.\-/]/g, '').match(/\d{44}/) || txt.match(/(\d{4}\s){10}\d{4}/);
    let chave = '';
    const mc = txt.match(/(\d{2})-(\d{4})-(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})-(\d{2})-(\d{3})-([\d.]{11})-([\d.]{11})-(\d)/);
    if (mc) chave = dig(mc[0]); else if (mk) chave = dig(mk[0]).slice(0, 44);
    if (!chave || chave.length !== 44) continue;
    if (!atual || atual.chave !== chave) {
      const emitNome = (txt.match(/RECEBEMOS DE (.+?) OS PRODUTOS/i) || [])[1] || '';
      atual = {
        origem: 'pdf', arquivo: nomeArquivo, chave, numero: String(Number(chave.slice(25, 34))), serie: String(Number(chave.slice(22, 25))),
        emissao: '', emit: { cnpj: chave.slice(6, 20), nome: emitNome.trim(), uf: ufDoCodigo(chave.slice(0, 2)), crt: '' },
        dest: { cnpj: '', nome: '', uf: '' }, modFrete: '', totais: {}, infCpl: '', itens: [], avisoPdf: true,
      };
      // data de emissão e destinatário pelo bloco "DESTINATÁRIO / REMETENTE" (linha a linha)
      const rr = linhas(its).map((r) => r.t);
      const iDest = rr.findIndex((t) => /DESTINAT[ÁA]RIO/i.test(t));
      const iEm = rr.findIndex((t, i) => i >= Math.max(0, iDest) && /DATA DA EMISS/i.test(t));
      for (let j = Math.max(0, iEm); iEm >= 0 && j <= iEm + 3; j++) {
        const m = (rr[j] || '').match(/(\d{2}\/\d{2}\/\d{4})|(\d{4}-\d{2}-\d{2})/);
        if (m) { atual.emissao = m[1] ? m[1].split('/').reverse().join('-') : m[2]; break; }
      }
      if (!atual.emissao) { const de = txt.match(/DATA DA EMISS[ÃA]O[\s\S]{0,200}?(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i); if (de) atual.emissao = de[1].includes('/') ? de[1].split('/').reverse().join('-') : de[1]; }
      if (iDest >= 0) {
        for (let j = iDest; j <= iDest + 5; j++) { const m = (rr[j] || '').match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/); if (m) { atual.dest.cnpj = dig(m[0]); break; } }
        const nm = (rr[iDest + 2] || '').split(' | ')[0]; if (nm && !/\d{2}\.\d{3}/.test(nm)) atual.dest.nome = nm.trim();
      }
      if (!atual.dest.cnpj) { const cnpjs = (txt.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g) || []).map(dig).filter((c) => c !== atual.emit.cnpj); atual.dest.cnpj = cnpjs[0] || ''; }
      atual.dest.confiavel = iDest >= 0;
      const t = {
        vProd: valorAbaixo(its, /^VALOR TOTAL DOS PRODUTOS|^V\. TOTAL PRODUTOS|^VALOR TOTAL PRODUTOS/i),
        vFrete: valorAbaixo(its, /^VALOR (DO )?FRETE/i), vSeg: valorAbaixo(its, /^VALOR DO SEGURO|^SEGURO/i), vDesc: valorAbaixo(its, /^DESCONTO/i),
        vOutro: valorAbaixo(its, /^OUTRAS DESPESAS/i), vIPI: valorAbaixo(its, /^(VALOR (TOTAL )?(DO )?)?IPI$|^VALOR TOTAL IPI|^V\. IPI$/i),
        vICMS: valorAbaixo(its, /^VALOR (DO )?ICMS$/i), vST: valorAbaixo(its, /^VALOR (DO )?ICMS (ST|SUBST)/i), vNF: valorAbaixo(its, /^VALOR TOTAL DA NOTA/i),
      };
      for (const k in t) t[k] = t[k] ?? 0;
      atual.totais = t;
      const mf = txt.match(/FRETE POR CONTA[\s\S]{0,120}?\b([0-49])\b/i); if (mf) atual.modFrete = mf[1];
      const ia = txt.match(/(?:INFORMA[ÇC][ÕO]ES (?:COMPLEMENTARES|ADICIONAIS)|DADOS ADICIONAIS)([\s\S]{0,1500})/i); if (ia) atual.infCpl = ia[1];
      notas.push(atual);
    }
    // ---- itens: linha com NCM (8 dígitos) + CST/CSOSN + CFOP; valores pela posição das colunas
    const rows = linhas(its);
    const hdrRow = rows.find((r) => /NCM/i.test(r.t) && /CFOP/i.test(r.t));
    const hdrIts = hdrRow ? its.filter((i) => Math.abs(i.y - hdrRow.y) < 14) : [];
    const col = (re) => { const h = hdrIts.find((i) => re.test(i.s)); return h ? { c: h.x + h.w / 2, x0: h.x, x1: h.x + h.w } : null; };
    const C = { vTot: col(/^(V\.? ?TOTAL|VALOR TOTAL|VLR\.? ?TOTAL|V\. ?TOT)/i), bc: col(/^(BC ICMS|B\.? ?C\.? ?ICMS|BASE C[ÁA]LC|BC\.? ?ICMS)/i),
      icms: col(/^(V\.? ?ICMS|VALOR ICMS|VLR\.? ?ICMS)$/i), ipi: col(/^(V\.? ?IPI|VALOR IPI|VLR\.? ?IPI)$/i), desc: col(/^DESCRI/i), cod: col(/^C[ÓO]D/i), st: col(/^(V\.? ?ICMS ?ST|VALOR ICMS ST|V\. ?ICMS SUBST)/i) };
    // ordem das colunas numéricas do cabeçalho (inclui a linha de cima: ALIQ. ICMS / ALIQ. IPI)
    const ordemNum = [];
    if (hdrRow) {
      const xCfop = (hdrIts.find((i) => /CFOP/i.test(i.s)) || {}).x || 0;
      const nomeCol = (t) => /^QUANT|^QTD/i.test(t) ? 'q' : /UNIT/i.test(t) ? 'vUn' : /^(V\.? ?TOTAL|VALOR TOTAL|VLR\.? ?TOTAL|V\. ?TOT)/i.test(t) ? 'vTot'
        : /DESC/i.test(t) && !/DESCRI/i.test(t) ? 'desc' : /(BC|BASE).*ST|B\.? ?C\.? ?ST/i.test(t) ? 'bcst' : /ICMS ?ST|ICMS SUBST/i.test(t) && /^V|VALOR|VLR/i.test(t) ? 'st'
        : /^(BC|B\.? ?C|BASE)/i.test(t) ? 'bc' : /^ALIQ/i.test(t) ? (/IPI/i.test(t) ? 'aIpi' : 'aIcms') : /^(V\.? ?ICMS|VALOR ICMS|VLR\.? ?ICMS)/i.test(t) ? 'icms'
        : /^(V\.? ?IPI|VALOR IPI|VLR\.? ?IPI)/i.test(t) ? 'ipi' : null;
      its.filter((i) => i.y >= hdrRow.y - 3 && i.y <= hdrRow.y + 22 && i.x > xCfop + 5).flatMap((i) => {
        const partes = i.s.split(/\s+(?=ALIQ)/i); const w = i.w / partes.length;
        return partes.map((t, j) => ({ t, x: i.x + j * w }));
      }).sort((a, b) => a.x - b.x).forEach((c) => { const n = nomeCol(c.t); if (n) ordemNum.push(n); });
    }
    const isNum = (s) => /^-?[\d.]*\d,\d{1,4}$/.test(s);
    const itemRows = rows.filter((r) => /(^|\|\s)\d{8}\s*\|\s*\d{2,4}\s*\|\s*[1-7]\d{3}\b/.test(r.t));
    itemRows.forEach((r, idx) => {
      const tok = r.its.map((i) => i.s);
      const k = tok.findIndex((s, i) => /^\d{8}$/.test(s) && /^\d{2,4}$/.test(tok[i + 1] || '') && /^[1-7]\d{3}$/.test(tok[i + 2] || ''));
      if (k < 0) return;
      const yTop = r.y + 13, yBot = itemRows[idx + 1] ? itemRows[idx + 1].y + 2 : r.y - 45;
      const band = its.filter((i) => i.y <= yTop && i.y > yBot && isNum(i.s));
      const usados = new Set();
      const pega = (cc) => {
        if (!cc) return null;
        const cand = band.filter((i) => !usados.has(i) && i.x + i.w >= cc.x0 - 18 && i.x <= cc.x1 + 18)
          .sort((a, b) => (Math.abs(a.y - r.y) < 3 ? 0 : 1) - (Math.abs(b.y - r.y) < 3 ? 0 : 1) || Math.abs(a.x + a.w / 2 - cc.c) - Math.abs(b.x + b.w / 2 - cc.c));
        if (!cand.length) return null; usados.add(cand[0]); return num(cand[0].s);
      };
      let vTot, bc, vIcms, vIPI, vSTi = null;
      const rowNums = r.its.filter((i) => isNum(i.s) && i.x > r.its[k + 2].x);
      if (ordemNum.length && rowNums.length === ordemNum.length) {
        const at = (nome) => { const j = ordemNum.indexOf(nome); return j >= 0 ? num(rowNums[j].s) : null; };
        vTot = at('vTot'); bc = at('bc'); vIcms = at('icms'); vIPI = at('ipi'); vSTi = at('st');
      } else { vTot = pega(C.vTot); bc = pega(C.bc); vIcms = pega(C.icms); vIPI = pega(C.ipi); vSTi = pega(C.st); }
      if (vTot === null) { const nums = tok.slice(k + 3).filter(isNum).map(num); vTot = nums[2] ?? 0; bc = nums[3] ?? 0; vIcms = nums[4] ?? 0; vIPI = nums.length >= 8 ? nums[5] : 0; }
      // a coluna "CÓD. PROD." fica à esquerda da descrição: o código não entra no nome do produto
      const ehCod = (i) => C.cod && C.cod.x0 < C.desc.x0 && i.x + i.w < C.desc.x0 && i.x <= C.cod.x1 + 6;
      const naFaixa = C.desc ? its.filter((i) => i.y <= yTop && i.y > yBot && !/^\d{8}$/.test(i.s) && i.x > C.desc.x0 - 150 && i.x < C.desc.x1 + 60).sort((a, b) => b.y - a.y || a.x - b.x) : [];
      const cProd = naFaixa.filter(ehCod).map((i) => i.s).join('');
      const desc = naFaixa.filter((i) => !ehCod(i) && !isNum(i.s)).map((i) => i.s).join(' ');
      const cst = tok[k + 1];
      atual.itens.push({ n: atual.itens.length + 1, cProd, xProd: desc.replace(/\s+/g, ' ').replace(/\s*(C[ÁA]LCULO DO ISSQN|INSCRI[ÇC][ÃA]O MUNICIPAL|DADOS ADICIONAIS).*$/i, '').trim().slice(0, 160), ncm: tok[k], cest: '', cfop: tok[k + 2],
        orig: cst.length >= 3 ? cst[0] : '0', cst: cst.length >= 3 ? cst.slice(1) : cst,
        vProd: vTot || 0, vDesc: 0, vFrete: 0, vSeg: 0, vOutro: 0, vBC: bc || 0, pICMS: 0, vICMS: vIcms || 0, vBCST: 0, vICMSST: vSTi || 0, vIPI: vIPI || 0, pCredSN: 0 });
    });
  }
  // rateia frete/seguro/desconto/outras do total da nota pelo valor dos produtos
  for (const n of notas) {
    const soma = n.itens.reduce((s, i) => s + i.vProd, 0) || 1;
    for (const k of ['vFrete', 'vSeg', 'vDesc', 'vOutro']) {
      let resto = n.totais[k] || 0; if (!resto) continue;
      n.itens.forEach((it, i) => { const v = i === n.itens.length - 1 ? r2(resto) : r2((n.totais[k] || 0) * it.vProd / soma); it[k] = v; resto -= v; });
    }
    // ST retido no total vai para os itens com CST de ST, na proporção
    const st = n.totais.vST || 0;
    if (st) { if (n.itens.some((i) => i.vICMSST)) continue;
      const its2 = n.itens.filter((i) => /^(10|30|70|201|202|203)$/.test(i.cst)); const s2 = its2.reduce((s, i) => s + i.vProd, 0) || 1; its2.forEach((i) => { i.vICMSST = r2(st * i.vProd / s2); }); }
  }
  for (const n of notas) {
    // IPI do item: se a soma não bate com o total da nota, rateia o total pelo valor dos produtos
    const sIpi = n.itens.reduce((s, i) => s + i.vIPI, 0);
    if (n.itens.length && Math.abs(sIpi - (n.totais.vIPI || 0)) > 0.05) {
      const base = n.itens.reduce((s, i) => s + i.vProd, 0) || 1; let resto = n.totais.vIPI || 0;
      n.itens.forEach((it, i) => { const v = i === n.itens.length - 1 ? r2(resto) : r2((n.totais.vIPI || 0) * it.vProd / base); it.vIPI = v; resto -= v; });
      if (n.totais.vIPI) n.ipiRateado = true;
    }
    const soma = n.itens.reduce((s, i) => s + i.vProd, 0);
    n.leituraDuvidosa = !n.itens.length || Math.abs(soma - (n.totais.vProd || 0)) > 0.05;
  }
  if (!notas.length) throw new Error('Não encontrei a chave de acesso no PDF (DANFE escaneado ou fora do padrão)');
  return notas;
}

// ----------------------------------------------------------------- SPED Fiscal (EFD ICMS/IPI)
const UF_IBGE = (codMun) => ufDoCodigo(String(codMun).slice(0, 2));
export function lerSped(texto, nomeArquivo = '') {
  const L = texto.split(/\r?\n/); const part = {}, prod = {}; const notas = []; let cur = null; let cnpjArq = '';
  for (const l of L) {
    const r = l.split('|'); const reg = r[1];
    if (reg === '0000') cnpjArq = dig(r[7]);
    else if (reg === '0150') part[r[2]] = { nome: r[3], cnpj: dig(r[5] || r[6]), uf: UF_IBGE(r[8]) };
    else if (reg === '0200') prod[r[2]] = { desc: r[3], ncm: dig(r[8]), cest: dig(r[13] || '') };
    else if (reg === 'C100') {
      cur = null;
      if (r[2] !== '0' || r[3] !== '1' || !['00', '01', '06', '07', '08'].includes(r[6])) continue;
      const p = part[r[4]] || { nome: r[4], cnpj: '', uf: '' };
      const dt = r[10]; cur = { origem: 'sped', arquivo: nomeArquivo, chave: r[9], numero: String(Number(r[8])), serie: r[7],
        emissao: dt ? `${dt.slice(4, 8)}-${dt.slice(2, 4)}-${dt.slice(0, 2)}` : '', emit: { cnpj: p.cnpj, nome: p.nome, uf: p.uf, crt: '' },
        dest: { cnpj: cnpjArq, nome: '', uf: '' }, modFrete: r[17], infCpl: '',
        totais: { vProd: num(r[16]), vFrete: num(r[18]), vSeg: num(r[19]), vDesc: num(r[14]), vOutro: num(r[20]), vIPI: num(r[25]), vICMS: num(r[22]), vST: num(r[24]), vNF: num(r[12]) }, itens: [] };
      notas.push(cur);
    } else if (reg === 'C170' && cur) {
      const pr = prod[r[3]] || { desc: r[4], ncm: '', cest: '' };
      const cst = r[10] || '';
      cur.itens.push({ n: Number(r[2]), cProd: r[3], xProd: (r[4] || pr.desc || '').slice(0, 160), ncm: pr.ncm, cest: pr.cest, cfop: r[11],
        orig: cst[0] || '', cst: cst.slice(1), vProd: num(r[7]), vDesc: num(r[8]), vFrete: 0, vSeg: 0, vOutro: 0,
        vBC: num(r[13]), pICMS: num(r[14]), vICMS: num(r[15]), vBCST: num(r[16]), vICMSST: num(r[18]), vIPI: num(r[24]), pCredSN: 0, cfopEntrada: true });
    }
  }
  for (const n of notas) {
    if (!n.itens.length) continue;
    const soma = n.itens.reduce((s, i) => s + i.vProd, 0) || 1;
    for (const k of ['vFrete', 'vSeg', 'vOutro']) { let resto = n.totais[k] || 0; if (!resto) continue; n.itens.forEach((it, i) => { const v = i === n.itens.length - 1 ? r2(resto) : r2(n.totais[k] * it.vProd / soma); it[k] = v; resto -= v; }); }
  }
  return notas.filter((n) => n.itens.length);
}

// ----------------------------------------------------------------- ZIP (somente leitura, com XMLs)
export async function lerZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const out = [];
  let eocd = -1; for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ZIP inválido');
  let off = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
    const nome = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nl));
    off += 46 + nl + el + cl;
    if (nome.endsWith('/')) continue;
    const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true);
    const dados = bytes.subarray(lo + 30 + lnl + lel, lo + 30 + lnl + lel + csize);
    let conteudo;
    if (metodo === 0) conteudo = dados;
    else if (metodo === 8) conteudo = new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out.push({ nome, bytes: conteudo });
  }
  return out;
}

// ----------------------------------------------------------------- Entrada única
// arquivos: FileList/Array<File>. Retorna { notas, guias, erros, avisos }
export async function lerArquivos(arquivos, aoProgresso = () => {}) {
  const res = { notas: [], guias: [], erros: [], avisos: [] };
  const fila = Array.from(arquivos).map((f) => ({ nome: f.name, obter: () => f.arrayBuffer().then((b) => new Uint8Array(b)) }));
  let feitos = 0;
  while (fila.length) {
    const f = fila.shift(); aoProgresso(++feitos, feitos + fila.length, f.nome);
    try {
      const bytes = await f.obter(); const ext = f.nome.toLowerCase().split('.').pop();
      if (ext === 'zip') { (await lerZip(bytes)).forEach((z) => fila.push({ nome: z.nome, obter: async () => z.bytes })); continue; }
      if (ext === 'xml') { res.notas.push(lerXmlNFe(new TextDecoder('utf-8').decode(bytes), f.nome)); continue; }
      if (ext === 'txt') { const t = new TextDecoder('latin1').decode(bytes); if (!t.startsWith('|0000|')) throw new Error('TXT não parece um SPED Fiscal'); res.notas.push(...lerSped(t, f.nome)); continue; }
      if (ext === 'pdf') {
        const pags = await textoDoPdf(bytes);
        const tipo = tipoPdf(pags);
        if (!pags.flat().length) throw new Error('PDF sem texto (escaneado). Use o XML ou confira manualmente');
        if (tipo === 'extrato') res.guias.push(lerExtrato(pags, f.nome));
        else if (tipo === 'danfe') { const ns = lerDanfe(pags, f.nome); res.notas.push(...ns); res.avisos.push(`${f.nome}: lido do PDF (DANFE). Confira frete, IPI e ST — o XML é mais preciso.`); }
        else if (tipo === 'nfse') throw new Error('É uma NFS-e (nota de serviço) — use o módulo NFS-e');
        else throw new Error('PDF não reconhecido (nem DANFE nem extrato da SEFAZ)');
        continue;
      }
      throw new Error('Formato não suportado');
    } catch (e) { res.erros.push(`${f.nome}: ${e.message}`); }
  }
  // remove notas repetidas (mesma chave), preferindo XML
  const porChave = new Map();
  for (const n of res.notas) { const k = n.chave || `${n.emit.cnpj}-${n.numero}`; const ex = porChave.get(k); if (!ex || (ex.origem !== 'xml' && n.origem === 'xml')) porChave.set(k, n); }
  const rep = res.notas.length - porChave.size; if (rep > 0) res.avisos.push(`${rep} nota(s) repetida(s) ignorada(s).`);
  res.notas = [...porChave.values()];
  return res;
}
