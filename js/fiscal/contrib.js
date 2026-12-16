// apura. — SPED Contribuições (EFD-Contribuições): ler, conferir, propor e gerar o TXT corrigido.
// Valores internos em centavos (inteiros). Vale para qualquer segmento: as regras vêm da Biblioteca fiscal.
import { classePC, NCM_PC, cadeia } from './biblioteca.js';
import { limparDescricao } from './produto.js';

const c = (s) => { const t = String(s ?? '').trim(); if (!t) return 0; return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100) || 0; };
const v = (n) => (n / 100).toFixed(2).replace('.', ',');
const pct = (s) => Number(String(s || '0').replace(',', '.')) || 0;
export const brl = (n) => 'R$ ' + (n / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ------------------------------------------------------------ leitura
export function decodificar(bytes) {
  try { return { texto: new TextDecoder('utf-8', { fatal: true }).decode(bytes), enc: 'utf-8' }; } catch { /* latin1 */ }
  let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return { texto: s, enc: 'latin1' };
}
export function codificar(texto, enc) {
  if (enc === 'utf-8') return new TextEncoder().encode(texto);
  const b = new Uint8Array(texto.length); for (let i = 0; i < texto.length; i++) b[i] = texto.charCodeAt(i) & 0xFF; return b;
}
export function lerContrib(texto) {
  const linhas = texto.split(/\r?\n/).filter((l) => l.startsWith('|'));
  const regs = linhas.map((l) => l.split('|'));
  const r0 = regs.find((r) => r[1] === '0000');
  if (!r0 || r0[2] === undefined || !regs.some((r) => r[1] === 'M001' || r[1] === 'F001')) throw new Error('Este arquivo não parece uma EFD-Contribuições (faltam os blocos M/F).');
  const r110 = regs.find((r) => r[1] === '0110') || [];
  const ini = r0[6], fim = r0[7];
  const sp = {
    regs, nome: r0[8], cnpj: r0[9], uf: r0[10], ini, fim,
    comp: `${fim.slice(4, 8)}-${fim.slice(2, 4)}`,
    incTrib: r110[2] || '', regCum: r110[5] || '', // 1 NC, 2 cumulativo, 3 ambos; 9 detalhado, 2 competência consolidado, 1 caixa
    docs: [], c175: [], c170: [], f550: [], a170: [], m: {},
  };
  sp.cumulativo = sp.incTrib === '2';
  let doc = null;
  regs.forEach((r, i) => {
    const t = r[1];
    if (t === 'C100') { doc = { i, oper: r[2], emit: r[3], mod: r[5], sit: r[6], num: r[8], chave: r[9], dt: r[10], vDoc: c(r[12]), vDesc: c(r[14]), vMerc: c(r[16]), vOut: c(r[20]), bcIcms: c(r[21]), vIcms: c(r[22]), vPis: c(r[26]), vCof: c(r[27]), c175: [], c170: [] }; sp.docs.push(doc); }
    else if (t === 'C175' && doc) { const x = { i, doc, cfop: r[2], vOpr: c(r[3]), vDesc: c(r[4]), cstPis: r[5], bcPis: c(r[6]), aPis: pct(r[7]), vPis: c(r[10]), cstCof: r[11], bcCof: c(r[12]), aCof: pct(r[13]), vCof: c(r[16]) }; doc.c175.push(x); sp.c175.push(x); }
    else if (t === 'C170' && doc) { const x = { i, doc, item: r[3], desc: r[4], vItem: c(r[7]), vDesc: c(r[8]), cfop: r[11], vIcms: c(r[15]), cstPis: r[25], bcPis: c(r[26]), aPis: pct(r[27]), vPis: c(r[30]), cstCof: r[31], bcCof: c(r[32]), aCof: pct(r[33]), vCof: c(r[36]) }; doc.c170.push(x); sp.c170.push(x); }
    else if (t === 'F550') sp.f550.push({ i, vRec: c(r[2]), cstPis: r[3], descPis: c(r[4]), bcPis: c(r[5]), aPis: pct(r[6]), vPis: c(r[7]), cstCof: r[8], vCof: c(r[12]), cfop: r[14], info: r[16] || '' });
    else if (t === 'A170') sp.a170.push({ i, vItem: c(r[5]), cstPis: r[9], vPis: c(r[13]), cstCof: r[14], vCof: c(r[18]) });
    else if (/^M(200|210|220|600|610|620|400|800|100|500)$/.test(t)) (sp.m[t] ||= []).push({ i, r });
    else if (t === '0200') (sp.prod ||= {})[r[2]] = { desc: r[3], ncm: r[8], gtin: r[4] };
  });
  return sp;
}

// ------------------------------------------------------------ base para o cálculo
const ehSaida = (d) => d.oper === '1' && d.emit === '0';
const valida = (d) => !['02', '03', '04', '05'].includes(d.sit); // canceladas, denegadas, inutilizadas
const ehSaidaCfop = (cfop) => /^[567]/.test(String(cfop || ''));
// receitas com XML: separar por classe (bebidas frias, monofásico, alimentos) e achar taxa de serviço
// 1.18.2: taxa de serviço pelo nome do item ("TAXA SERVICO", "TAXA DE SERVIÇO", gorjeta, couvert); a descrição corrige NCM errado
// (prato cadastrado com NCM de bebida fica tributado; refrigerante/cerveja com NCM errado vai para bebidas frias)
const TAXA_RX = /\btaxa\s*(de\s*)?servi[cç]o|\bgorjeta|\bcouvert|\bservi[cç]o\s*(de\s*)?(10|garçom|garcom)|\b10\s*%\s*(servi|gar)/i;
const COMIDA_RX = /\b(fil[eé]|picanha|peixe|frango|carne|camar[aã]o|arroz|feij|fava|macarr|batata|salada|sobremesa|prato|executivo|parmeg|lasanha|pizza|hamb[uú]rg|sandu[ií]che|por[cç][aã]o|sopa|espeto|tapioca|cuscuz|bolo|torta|pudim|sorvete|a[cç]a[ií]|moqueca|peixada|lingui[cç]a|queijo|mist[aã]o|medalh|salm[aã]o|isca|del[ií]cia)/i;
const BEBIDA_FRIA_RX = /\b(refrigerante|refri|coca|guaran[aá]|fanta|sprite|pepsi|soda|kuat|schweppes|t[oô]nica|[aá]gua\s*(mineral|c\/|s\/|com g|sem g|de coco)|h2o|cerveja|chopp?|heineken|budweiser|brahma|skol|antarctica|stella|spaten|itaipava|amstel|corona|eisenbahn|energ[eé]tico|red ?bull|monster|isot[oô]nico|gatorade)/i;
const NAO_FRIA_RX = /\b(suco|dose|caipi|drink|mojito|vinho|whisky|vodka|cacha[cç]a|licor|batida)/i;
export function classeItem(ncm, desc, seg) {
  let cl = classePC(ncm, seg); let ajuste = null;
  if (cl === 'bebidas_frias' && COMIDA_RX.test(desc)) { cl = null; ajuste = 'comida'; }
  else if (!cl && BEBIDA_FRIA_RX.test(desc) && !NAO_FRIA_RX.test(desc) && !COMIDA_RX.test(desc)) { cl = 'bebidas_frias'; ajuste = 'bebida'; }
  return { cl, ajuste };
}
export function baseDeXmls(xmls, seg) {
  const out = { porClasse: {}, porClasseCfop: {}, taxa: 0, notasTaxa: 0, icms: 0, total: 0, bruto: 0, notas: 0, canceladas: 0, itensClasse: {}, ncmAjustes: [] };
  const ajustes = new Map();
  for (const n of xmls || []) {
    if (n.tpNF && String(n.tpNF) !== '1') continue;
    if (n.cStat && !['100', '150'].includes(String(n.cStat))) { out.canceladas++; continue; }
    out.notas++;
    const tot = n.totais || {};
    let taxaNota = Math.round((tot.vOutro || 0) * 100);
    for (const it of n.itens || []) {
      const val = Math.round(((it.vProd || 0) - (it.vDesc || 0)) * 100);
      const desc = String(it.xProd || '');
      if (TAXA_RX.test(desc)) { taxaNota += val; continue; }
      const { cl, ajuste } = classeItem(it.ncm, desc, seg);
      if (ajuste) { const kk = desc + '|' + it.ncm; const a = ajustes.get(kk) || { desc, ncm: it.ncm, tipo: ajuste, valor: 0 }; a.valor += val; ajustes.set(kk, a); }
      if (cl) {
        out.porClasse[cl] = (out.porClasse[cl] || 0) + val;
        const cf = String(it.cfop || '');
        (out.porClasseCfop[cl] ||= {})[cf] = (out.porClasseCfop[cl][cf] || 0) + val;
        (out.itensClasse[cl] ||= new Map()).set(limparDescricao(desc).nome, (out.itensClasse[cl].get(limparDescricao(desc).nome) || 0) + val);
      }
      out.total += val;
    }
    if (taxaNota) { out.taxa += taxaNota; out.notasTaxa++; }
    out.icms += Math.round((tot.vICMS || 0) * 100);
  }
  out.bruto = out.total + out.taxa;
  out.ncmAjustes = [...ajustes.values()].sort((a, b) => b.valor - a.valor);
  return out;
}
// SPED Fiscal do mesmo período: ICMS a recolher (E110/E116) e receita das saídas por CFOP/CST (C190)
export function lerFiscalResumo(texto) {
  const regs = texto.split(/\r?\n/).filter((l) => l.startsWith('|')).map((l) => l.split('|'));
  const r0 = regs.find((r) => r[1] === '0000');
  if (!r0 || !regs.some((r) => r[1] === 'E110' || r[1] === 'C190')) throw new Error('Este arquivo não parece um SPED Fiscal (EFD ICMS/IPI).');
  const out = { cnpj: r0[7], ini: r0[4], fim: r0[5], nome: r0[6], uf: r0[9], ie: r0[10], codMun: r0[11], im: r0[12] || '', icmsRecolher: 0, saidas: 0, porCfopCst: {}, cst41: 0, cst60: 0, docs: 0 };
  const e110 = regs.find((r) => r[1] === 'E110'); if (e110) out.icmsRecolher = c(e110[13]);
  let doc = null;
  for (const r of regs) {
    if (r[1] === 'C100') doc = r;
    else if (r[1] === 'C190' && doc && doc[2] === '1' && !['02', '03', '04', '05'].includes(doc[6])) {
      const cfop = r[3]; if (!/^[56]/.test(cfop) || /^[56](20[1-9]|41[0-2]|55[3-6]|90[0-9]|91[0-9]|949)$/.test(cfop)) continue;
      const cst = String(r[2]).slice(-2); const val = c(r[5]);
      out.saidas += val; out.docsSet = out.docsSet || new Set(); out.docsSet.add(doc); const kk = cfop + '/' + cst; out.porCfopCst[kk] = (out.porCfopCst[kk] || 0) + val;
      if (cst === '41') out.cst41 += val; if (cst === '60') out.cst60 += val;
    }
  }
  out.docs = out.docsSet ? out.docsSet.size : 0; delete out.docsSet;
  return out;
}
// 1.19.0: EFD-Contribuições construída a partir do SPED Fiscal (Lucro Presumido, cumulativo, consolidado no F550).
// Monta só a estrutura (0000, 0100, 0110, 0140 e blocos vazios); o F e o M saem do cálculo, como na correção.
export function esqueletoContrib({ fiscal, emp = {}, contador = {} }) {
  const d = (x) => String(x || '').replace(/\D/g, '');
  const tipos = emp.tipos || [];
  const ativ = tipos.includes('industria') ? '0' : (tipos.length === 1 && tipos[0] === 'servicos') ? '1' : '2';
  const ct = contador || {};
  const lin = [
    L('0000', '006', '0', '', '', fiscal.ini, fiscal.fim, fiscal.nome || emp.razao || '', d(fiscal.cnpj || emp.cnpj), fiscal.uf || emp.uf || '', fiscal.codMun || '', '', '00', ativ),
    L('0001', '0'),
    L('0100', ct.nome || '', d(ct.cpf), ct.crc || '', d(ct.cnpj), d(ct.cep), ct.end || '', ct.num || '', ct.compl || '', ct.bairro || '', d(ct.fone), '', ct.email || '', d(ct.cod_mun)),
    L('0110', '2', '', '1', '2'),
    L('0140', '', fiscal.nome || emp.razao || '', d(fiscal.cnpj || emp.cnpj), fiscal.uf || emp.uf || '', d(fiscal.ie || emp.ie), fiscal.codMun || '', d(fiscal.im), ''),
    L('0990', '6'), L('A001', '1'), L('A990', '2'), L('C001', '1'), L('C990', '2'), L('D001', '1'), L('D990', '2'),
    L('F001', '1'), L('F990', '2'), L('I001', '1'), L('I990', '2'), L('M001', '1'), L('M990', '2'), L('P001', '1'), L('P990', '2'), L('1001', '1'), L('1990', '2'),
  ];
  return lin.join('\r\n') + '\r\n';
}
// arquivo que já veio tratado: receitas fora da base no F550 (CST 04/06/07...), exclusão no próprio F550 e LC 224 no M220/M620
function classeDoF550(f, seg) {
  const t = (f.info || '').toLowerCase();
  if (/bebida/.test(t)) return 'bebidas_frias';
  if (/farm|medic|10\.147/.test(t)) return 'monofasico_farma';
  if (/autope|10\.485/.test(t)) return 'monofasico_auto';
  if (/aliment|10\.925|10\.865/.test(t)) return 'alimentos_zero';
  if (f.cstPis === '04') return cadeia(seg).includes('autopecas') ? 'monofasico_auto' : 'monofasico_farma';
  return f.cfop === '5405' || f.cfop === '6405' ? 'bebidas_frias' : (cadeia(seg).includes('restaurante') ? 'bebidas_frias' : 'alimentos_zero');
}
export function base(sp, { xml = null, fiscal = null, seg = '', gerado = false } = {}) {
  const b = { receita: 0, porCfop: {}, porCst: {}, icmsDestacado: 0, taxaSped: 0, docs: 0, canceladas: 0, pisDecl: 0, cofDecl: 0, cstErrado: 0, c175Soma: { pis: 0, cof: 0 } };
  for (const d of sp.docs) {
    if (!ehSaida(d)) continue;
    if (!valida(d)) { b.canceladas++; continue; }
    b.docs++; b.icmsDestacado += d.vIcms; b.taxaSped += d.vOut;
    const linhas = d.c175.length ? d.c175.map((x) => ({ cfop: x.cfop, val: x.vOpr - x.vDesc, cst: x.cstPis, pis: x.vPis, cof: x.vCof })) : d.c170.map((x) => ({ cfop: x.cfop, val: x.vItem - x.vDesc, cst: x.cstPis, pis: x.vPis, cof: x.vCof }));
    if (!linhas.length) { b.receita += d.vDoc; b.porCfop.outros = (b.porCfop.outros || 0) + d.vDoc; continue; }
    // o "desconto" do Domínio às vezes já traz o ICMS: a receita parte do valor do documento
    const soma = linhas.reduce((a, x) => a + x.val, 0) || 1;
    for (const x of linhas) {
      const val = Math.round(d.vDoc * (x.val / soma));
      b.receita += val; b.porCfop[x.cfop] = (b.porCfop[x.cfop] || 0) + val; b.porCst[x.cst] = (b.porCst[x.cst] || 0) + val;
      b.c175Soma.pis += x.pis; b.c175Soma.cof += x.cof;
      if (!['01', '02', '04', '05', '06', '07', '08', '09'].includes(x.cst)) b.cstErrado += val;
    }
  }
  b.f550 = { fora: {}, foraCfop: {}, excl: 0, tratado: false };
  for (const f of sp.f550) {
    b.receita += f.vRec; b.porCst[f.cstPis] = (b.porCst[f.cstPis] || 0) + f.vRec; b.porCfop[f.cfop || 'outros'] = (b.porCfop[f.cfop || 'outros'] || 0) + f.vRec;
    if (['04', '05', '06', '07', '08', '09'].includes(f.cstPis)) { const cl = classeDoF550(f, seg); b.f550.fora[cl] = (b.f550.fora[cl] || 0) + f.vRec; const cf = f.cfop || ''; (b.f550.foraCfop[cl] ||= {})[cf] = (b.f550.foraCfop[cl][cf] || 0) + f.vRec; }
    else if (['01', '02', '03'].includes(f.cstPis)) b.f550.excl += f.descPis;
  }
  b.f550.lc224 = !!((sp.m.M220 || []).length || (sp.m.M620 || []).length);
  b.f550.tratado = sp.f550.length > 0 && (Object.keys(b.f550.fora).length > 0 || b.f550.excl > 0 || b.f550.lc224);
  b.servicos = 0;
  for (const a of sp.a170) { b.servicos += a.vItem; b.receita += a.vItem; b.porCst[a.cstPis] = (b.porCst[a.cstPis] || 0) + a.vItem; b.porCfop.servicos = (b.porCfop.servicos || 0) + a.vItem; }
  const m210 = sp.m.M210 || [], m610 = sp.m.M610 || [];
  b.pisDecl = m210.reduce((a, x) => a + c(x.r[16] ?? x.r[13]), 0);
  b.cofDecl = m610.reduce((a, x) => a + c(x.r[16] ?? x.r[13]), 0);
  b.m200 = sp.m.M200?.[0]?.r; b.m600 = sp.m.M600?.[0]?.r;
  b.xml = xml; b.fiscal = fiscal; b.gerado = gerado;
  return b;
}

// ------------------------------------------------------------ opções (o que você marca)
export function opcoesPadrao(sp, b, emp) {
  const resp = emp?.perfil_fiscal?.respostas || {};
  const tratado = b.f550?.tratado && !b.xml;
  const temXml = !!(b.xml && b.xml.bruto > 0);
  const icms = b.fiscal?.icmsRecolher ? 'recolher' : tratado && b.f550.excl ? 'informado' : 'destacado';
  return {
    modo: sp.cumulativo ? 'consolidado' : 'detalhado',
    icms,
    icmsValor: tratado && b.f550.excl ? b.f550.excl : (b.fiscal?.icmsRecolher || 0),
    taxa: 'excluir',
    taxaValor: b.xml?.taxa || b.taxaSped || 0,
    fonteXml: temXml,
    fonteFiscal: !temXml && !!b.gerado && !!b.fiscal?.saidas,
    separar: { bebidas_frias: true, monofasico_farma: true, monofasico_auto: true, alimentos_zero: true },
    manual: tratado ? { bebidas_frias: 0, monofasico_farma: 0, monofasico_auto: 0, alimentos_zero: 0, ...b.f550.fora } : { bebidas_frias: 0, monofasico_farma: 0, monofasico_auto: 0, alimentos_zero: 0 },
    lc224: !!b.f550?.lc224 || (String(sp.fim || '').slice(4) >= '2026' && (Object.values(b.xml?.porClasse || {}).some((x) => x > 0) || Object.keys(b.f550?.fora || {}).length > 0)),
    beneficio24: resp.beneficio_24 === 'sim',
    corrigirCst: true,
    tratado,
  };
}
const ALIQ = (cumul) => (cumul ? { pis: 0.65, cof: 3 } : { pis: 1.65, cof: 7.6 });

// calcula tudo com as opções escolhidas (é o "depois" do antes × depois)
export function calcular(sp, b, P, seg) {
  const a = ALIQ(sp.cumulativo);
  const receitaBruta = P.fonteXml && b.xml?.bruto ? b.xml.bruto : (P.fonteFiscal && b.fiscal?.saidas) ? b.fiscal.saidas : b.receita;
  const taxa = P.taxa === 'excluir' ? Math.min(P.taxaValor || 0, receitaBruta) : 0;
  const receita = receitaBruta - taxa;
  // classes que saem da base (por XML ou valor informado)
  const classes = {};
  for (const k of Object.keys(NCM_PC)) {
    if (!P.separar[k]) continue;
    const val = P.manual[k] || b.xml?.porClasse?.[k] || 0;
    if (val > 0) classes[k] = Math.min(val, receita);
  }
  const fora = Object.values(classes).reduce((x, y) => x + y, 0);
  const tributavel = Math.max(0, receita - fora);
  // ICMS a excluir
  const refeicoes = Math.max(0, tributavel - (b.porCfop['5405'] || 0));
  const icmsEfetivo = P.beneficio24 ? Math.round(refeicoes * 0.024) : b.icmsDestacado;
  const icmsExcl = (P.icms === 'recolher' || P.icms === 'informado') ? Math.min(Math.max(0, P.icmsValor || 0), tributavel) : P.icms === 'destacado' ? Math.round(b.icmsDestacado * (tributavel / (receitaBruta || 1))) : P.icms === 'efetivo' ? Math.round(icmsEfetivo * (tributavel / (receita || 1))) : 0;
  const bc = Math.max(0, tributavel - icmsExcl);
  const pis = Math.round(bc * a.pis / 100), cof = Math.round(bc * a.cof / 100);
  // redução linear (LC 224/2025): 10% das alíquotas cheias sobre o que tem alíquota zero/monofásico
  const baseLc = P.lc224 ? fora : 0;
  const pisLc = Math.round(baseLc * a.pis / 100 * 0.1), cofLc = Math.round(baseLc * a.cof / 100 * 0.1);
  return { a, receitaBruta, taxa, receita, classes, fora, tributavel, icmsExcl, icmsEfetivo, icmsDestacado: b.icmsDestacado, bc, pis, cof, pisLc, cofLc, pisTotal: pis + pisLc, cofTotal: cof + cofLc, total: pis + cof + pisLc + cofLc, seg };
}

// ------------------------------------------------------------ conferência (achados, com opções e o porquê)
export function analisar(sp, b, emp, seg) {
  const A = [];
  const add = (x) => A.push({ grav: 'erro', ...x });
  const declTot = b.pisDecl + b.cofDecl;
  const P = opcoesPadrao(sp, b, emp); const calc = calcular(sp, b, P, seg);
  if (b.receita > 0 && b.cofDecl === 0 && !(sp.m.M610 || []).length) add({ id: 'cofins_zero', titulo: 'COFINS zerada', detalhe: 'M600 sem o M610: nenhuma COFINS apurada no mês.', impacto: calc.cofTotal, regra: 'comercio.pc_presumido', corrige: true });
  if (b.cstErrado > 0) add({ id: 'cst_receita', titulo: 'Receita tributada com CST de "outras operações"', detalhe: `${brl(b.cstErrado)} com CST 49/99 e base zero. Venda de mercadoria é CST 01, salvo monofásico (04) ou alíquota zero (06).`, impacto: Math.round(b.cstErrado * (calc.a.pis + calc.a.cof) / 100), regra: 'comercio.st_nao_cst05', corrige: true });
  if ((b.porCfop['5405'] || 0) > 0 && (b.porCst['99'] || b.porCst['49'] || b.porCst['05'] || b.porCst['07'] || b.porCst['08'])) add({ id: 'st_isento', grav: 'atencao', titulo: 'Vendas com ST de ICMS fora da base', detalhe: `CFOP 5405: ${brl(b.porCfop['5405'])}. ST de ICMS não torna a receita isenta de PIS/COFINS.`, regra: 'comercio.st_nao_cst05', corrige: true });
  const cls = b.xml?.porClasse || {};
  for (const [k, val] of Object.entries(cls)) if (val > 0 && Math.abs((b.f550?.fora?.[k] || 0) - val) > 100) add({ id: 'classe_' + k, grav: 'atencao', titulo: NCM_PC[k].nome + (b.gerado ? ' separadas pelos XMLs' : ' sem separação'), detalhe: `${brl(val)} identificados pelos NCMs dos XMLs. Sai da base com CST ${NCM_PC[k].cst}.`, impacto: -Math.round(val * (calc.a.pis + calc.a.cof) / 100), regra: k === 'bebidas_frias' ? 'restaurante.bebidas_frias' : k === 'monofasico_farma' ? 'farmacia.monofasico' : k === 'monofasico_auto' ? 'autopecas.monofasico' : 'supermercado.alimentos_zero', corrige: true });
  if (!b.xml && cadeia(seg).some((s) => ['restaurante', 'supermercado', 'farmacia', 'autopecas'].includes(s))) add({ id: 'sem_xml', grav: 'sugestao', titulo: 'Sem os XMLs para separar por produto', detalhe: 'Importe os XMLs das notas de saída (NFC-e/NF-e) para o apura separar bebidas frias, monofásicos e alimentos com alíquota zero. Ou informe os valores à mão.', regra: 'restaurante.bebidas_frias' });
  if (b.icmsDestacado > 0) add({ id: 'icms_base', grav: 'atencao', titulo: 'ICMS dentro da base do PIS/COFINS', detalhe: `ICMS destacado nas saídas: ${brl(b.icmsDestacado)}.${P.beneficio24 ? ` No benefício de 2,4% o efetivo seria cerca de ${brl(calc.icmsEfetivo)}.` : ''}`, regra: 'comercio.tema69', corrige: true, escolha: 'icms' });
  const taxa = b.xml?.taxa || b.taxaSped;
  if (taxa > 0) add({ id: 'taxa_servico', grav: 'atencao', titulo: 'Taxa de serviço / gorjeta identificada', detalhe: `${brl(taxa)}${b.xml?.notasTaxa ? ` em ${b.xml.notasTaxa} notas` : ''} (${b.xml?.taxa ? 'XMLs: outras despesas e itens de serviço' : 'SPED: outras despesas do C100'}). Não é receita quando repassada aos empregados.`, regra: 'restaurante.taxa_servico', corrige: true, escolha: 'taxa' });
  if (Math.abs((b.c175Soma.pis || 0) - b.pisDecl) > 100 && b.c175Soma.pis) add({ id: 'soma_m210', grav: 'atencao', titulo: 'PIS dos documentos diferente do M210', detalhe: `Documentos: ${brl(b.c175Soma.pis)} · M210: ${brl(b.pisDecl)}.`, regra: 'comercio.pc_presumido', corrige: true });
  if (b.canceladas) add({ id: 'canceladas', grav: 'sugestao', titulo: `${b.canceladas} nota(s) cancelada(s) ou denegada(s)`, detalhe: 'Ficaram fora da receita, como deve ser.' });
  // não cumulativo: créditos indevidos nas entradas
  if (!sp.cumulativo) {
    const usoComCred = sp.c170.filter((x) => !ehSaidaCfop(x.cfop) && /^[12](556|407)$/.test(x.cfop) && /^5[0-6]$/.test(x.cstPis));
    if (usoComCred.length) add({ id: 'cred_uso', titulo: 'Crédito de PIS/COFINS em uso e consumo', detalhe: `${usoComCred.length} item(ns) com CFOP de uso e consumo e CST de crédito. Só gera crédito o que for insumo (essencialidade).`, impacto: usoComCred.reduce((a, x) => a + x.vPis + x.vCof, 0), regra: 'industria.pc_insumo', corrige: false });
    const monoCred = sp.c170.filter((x) => !ehSaidaCfop(x.cfop) && /^5[0-6]$/.test(x.cstPis) && classePC(sp.prod?.[x.item]?.ncm, seg)?.startsWith('monofasico'));
    if (monoCred.length) add({ id: 'cred_mono', titulo: 'Crédito na compra de produto monofásico para revenda', detalhe: `${monoCred.length} item(ns). A revenda de monofásico não gera crédito.`, impacto: monoCred.reduce((a, x) => a + x.vPis + x.vCof, 0), regra: 'farmacia.monofasico', corrige: false });
  }
  // 1.18.2: arquivo já tratado, SPED Fiscal, descrições x NCM e receita dos XMLs
  if (P.tratado) {
    const fora = Object.values(b.f550.fora).reduce((x, y) => x + y, 0);
    const igual = Math.abs(calc.total - declTot) <= 100;
    A.unshift({ id: 'ja_tratado', grav: igual ? 'ok' : 'atencao', titulo: igual ? 'Arquivo já tratado · nada a corrigir' : 'Arquivo já tratado, com diferença no cálculo',
      detalhe: `O F550 já traz ${brl(fora)} fora da base (CST 04/06)${b.f550.excl ? `, exclusão de ${brl(b.f550.excl)} (provável ICMS, Tema 69)` : ''}${b.f550.lc224 ? ' e a redução linear da LC 224/2025 (M220/M620)' : ''}. ${igual ? 'O apura. refez a conta e chegou no mesmo valor declarado.' : `Recalculado: ${brl(calc.total)} · declarado: ${brl(declTot)}.`}`, regra: 'comercio.pc_presumido' });
  }
  if (b.fiscal) {
    const f = b.fiscal;
    add({ id: 'icms_fiscal', grav: 'atencao', titulo: 'ICMS do mês (SPED Fiscal) fora da base', detalhe: `ICMS a recolher no SPED Fiscal: ${brl(f.icmsRecolher)} (E110/E116). Excluído da base do PIS/COFINS (STF, Tema 69). Se quem tratou usou outro valor, informe abaixo.`, regra: 'comercio.tema69', corrige: true, escolha: 'icms' });
    if (b.xml?.bruto && Math.abs(b.xml.bruto - f.saidas) > 100) add({ id: 'fiscal_xml', grav: 'atencao', titulo: 'Receita dos XMLs diferente do SPED Fiscal', detalhe: `XMLs: ${brl(b.xml.bruto)} · SPED Fiscal (C190 das saídas): ${brl(f.saidas)}. Confira se faltam XMLs ou notas canceladas.` });
    if (!b.xml && f.cst41 > 0) add({ id: 'cst41', grav: 'sugestao', titulo: 'Saídas não tributadas (CST 41) no SPED Fiscal', detalhe: `${brl(f.cst41)} em CST 41 — em restaurantes costuma ser a taxa de serviço. Importe os XMLs para o apura. separar a taxa item a item, ou informe o valor da taxa.`, escolha: 'taxaValor' });
    if (!b.xml && f.cst60 > 0) add({ id: 'cst60', grav: 'sugestao', titulo: 'Saídas com ST (CST 60) no SPED Fiscal', detalhe: `${brl(f.cst60)} com ST de ICMS. Só bebidas frias e monofásicos saem da base do PIS/COFINS; importe os XMLs para separar pelo NCM.` });
  }
  if (b.xml?.bruto && !P.tratado && Math.abs(b.xml.bruto - b.receita) > 100 && Math.abs(b.xml.total - b.receita) > 100 && b.receita > 0) add({ id: 'receita_xml', grav: 'atencao', titulo: 'Receita do arquivo diferente da soma dos XMLs', detalhe: `Arquivo: ${brl(b.receita)} · XMLs (${b.xml.notas} notas válidas): ${brl(b.xml.bruto)}. O cálculo usa os XMLs, que trazem cada item.` });
  if (b.xml?.ncmAjustes?.length) {
    const com = b.xml.ncmAjustes.filter((x) => x.tipo === 'comida'), beb = b.xml.ncmAjustes.filter((x) => x.tipo === 'bebida');
    add({ id: 'ncm_desc', grav: 'sugestao', titulo: 'Produtos com NCM que não combina com a descrição', detalhe: [com.length ? `Pratos com NCM de bebida, mantidos tributados: ${com.slice(0, 5).map((x) => `${x.desc} (${x.ncm}, ${brl(x.valor)})`).join('; ')}${com.length > 5 ? '…' : ''}.` : '', beb.length ? `Bebidas frias com NCM errado, separadas pela descrição: ${beb.slice(0, 5).map((x) => `${x.desc} (${x.ncm}, ${brl(x.valor)})`).join('; ')}${beb.length > 5 ? '…' : ''}.` : '', 'Corrija o NCM no cadastro de produtos do PDV.'].filter(Boolean).join(' ') });
  }
  const depois = calc.total;
  return { achados: A, antes: declTot, depois, calc, P };
}

// ------------------------------------------------------------ guias (DARF) do PIS/COFINS
// feriados nacionais (fixos e móveis pela Páscoa) para antecipar o vencimento
function pascoa(a) { const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h2 = Math.floor((c - g + 1) / 3), i = (19 * b + c - e - h2 + 15) % 30, k2 = Math.floor(d / 4), l = d % 4, m = (32 + 2 * f + 2 * k2 - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451), mes = Math.floor((i + m - 7 * n + 114) / 31), dia = ((i + m - 7 * n + 114) % 31) + 1; return new Date(a, mes - 1, dia); }
const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
export function feriadosNacionais(ano) {
  const f = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((x) => `${ano}-${x}`));
  const p = pascoa(ano); const mais = (n) => { const d = new Date(p); d.setDate(d.getDate() + n); return iso(d); };
  [-48, -47, -2, 60].forEach((n) => f.add(mais(n))); // carnaval (seg e ter), sexta-feira santa, Corpus Christi
  return f;
}
// vencimento federal: dia X do mês seguinte à competência 'AAAA-MM'; se não for dia útil, antecipa
export function vencimentoFederal(comp, dia = 25) {
  const [a, m] = comp.split('-').map(Number); const dt = new Date(a, m, dia);
  const fer = feriadosNacionais(dt.getFullYear());
  while (dt.getDay() === 0 || dt.getDay() === 6 || fer.has(iso(dt))) dt.setDate(dt.getDate() - 1);
  return iso(dt);
}
// guias do mês: cumulativo 8109/2172; não cumulativo 6912/5856 (já descontados os créditos do M200/M600)
export function guiasContrib(sp, b, calc) {
  const comp = sp.comp;
  if (sp.cumulativo) return [
    { receita: '8109', nome: 'PIS/Pasep – Faturamento (cumulativo)', valor: calc.pisTotal, venc: vencimentoFederal(comp) },
    { receita: '2172', nome: 'COFINS – Faturamento (cumulativa)', valor: calc.cofTotal, venc: vencimentoFederal(comp) },
  ].filter((g) => g.valor > 0);
  const m200 = b.m200 || [], m600 = b.m600 || [];
  const pis = Math.max(0, calc.pisTotal - c(m200[3]) - c(m200[4])), cof = Math.max(0, calc.cofTotal - c(m600[3]) - c(m600[4]));
  return [
    { receita: '6912', nome: 'PIS/Pasep – não cumulativo', valor: pis, venc: vencimentoFederal(comp) },
    { receita: '5856', nome: 'COFINS – não cumulativa', valor: cof, venc: vencimentoFederal(comp) },
  ].filter((g) => g.valor > 0);
}

// ------------------------------------------------------------ gerar o TXT corrigido
function L(...f) { return '|' + f.join('|') + '|'; }
function recontar(linhas) {
  // fechamentos de bloco e 9900/9990/9999
  const corpo = linhas.filter((l) => !/^\|(9900|9990|9999)\|/.test(l));
  const blocos = {};
  for (const l of corpo) { const b = l.split('|')[1][0]; blocos[b] = (blocos[b] || 0) + 1; }
  const out = corpo.map((l) => { const r = l.split('|'); if (/^[0A-Z19]990$/.test(r[1]) && r[1] !== '9990') { return L(r[1], String(blocos[r[1][0]])); } return l; });
  const cont = new Map(); for (const l of out) { const t = l.split('|')[1]; if (/^9(001|900|990|999)$/.test(t)) continue; cont.set(t, (cont.get(t) || 0) + 1); }
  cont.set('9001', 1);
  const regs9 = [...cont.keys(), '9900', '9990', '9999'];
  const n9900 = regs9.length;
  const l9900 = regs9.map((t) => L('9900', t, String(t === '9900' ? n9900 : (cont.get(t) || 1))));
  const sem9 = out.filter((l) => !/^\|9(001|990|999)\|/.test(l));
  const r9001 = out.find((l) => l.startsWith('|9001|')) || L('9001', '0');
  const bloco9 = [r9001, ...l9900];
  const n990 = bloco9.length + 1;
  const final = [...sem9, ...bloco9, L('9990', String(n990 + 1))];
  final.push(L('9999', String(final.length + 1)));
  return final;
}
// divide o valor de uma classe pelos CFOPs de onde veio (XMLs ou F550 já tratado); sobra vai para o maior
function partesCfop(cl, val, P, b) {
  const mapa = (!P.manual?.[cl] || P.tratado) && b.xml?.porClasseCfop?.[cl] && !P.tratado ? b.xml.porClasseCfop[cl] : P.tratado ? b.f550?.foraCfop?.[cl] : null;
  const ents = Object.entries(mapa || {}).filter(([, x]) => x > 0);
  const soma = ents.reduce((a, [, x]) => a + x, 0);
  if (!ents.length || !soma) return [['', val]];
  if (soma === val) return ents.sort((a2, b2) => b2[1] - a2[1]);
  let resto = val; const out = ents.sort((a2, b2) => b2[1] - a2[1]).map(([cf, x]) => { const p = Math.round(val * x / soma); resto -= p; return [cf, p]; });
  out[0][1] += resto; return out;
}
export function gerar(sp, b, P, seg, { decisoes = {} } = {}) {
  const k = calcular(sp, b, P, seg);
  const cumul = sp.cumulativo;
  const aP = cumul ? '0,6500' : '1,6500', aC = cumul ? '3,0000' : '7,6000';
  const codCont = cumul ? '51' : '01';
  const out = [];
  const regs = sp.regs;
  const consolidado = P.modo === 'consolidado' && cumul;
  const dtFim = sp.fim;
  let pulando = false;
  const porI = new Map([...sp.c175, ...sp.c170].map((x) => [x.i, x]));
  for (let ri = 0; ri < regs.length; ri++) {
    const r = regs[ri]; const t = r[1];
    if (t === '0110') { const x = r.slice(); if (consolidado) x[5] = '2'; out.push(x.slice(0, -1).join('|') + '|'); continue; }
    if (/^9/.test(t)) continue;
    if (/^M/.test(t)) continue; // bloco M é refeito
    if (consolidado && /^C/.test(t)) { if (t === 'C001') { out.push(L('C001', '1')); out.push(L('C990', '2')); pulando = true; } continue; }
    if (consolidado && /^F/.test(t)) continue; // refeito
    if (consolidado && t === '0140') { out.push(r.slice(0, -1).join('|') + '|'); continue; }
    if (consolidado && /^0(150|190|200|400)$/.test(t)) continue;
    void pulando;
    // detalhado: corrige CST e bases dos C175/C170 de saída
    if (!consolidado && P.corrigirCst && (t === 'C175' || t === 'C170')) {
      const x = r.slice();
      const ehC175 = t === 'C175';
      const cfop = ehC175 ? x[2] : x[11];
      if (ehSaidaCfop(cfop)) {
        const it = porI.get(ri); const d = it?.doc;
        const irmaos = d ? (ehC175 ? d.c175.map((y) => y.vOpr - y.vDesc) : d.c170.map((y) => y.vItem - y.vDesc)) : [];
        const somaIr = irmaos.reduce((a2, y) => a2 + y, 0) || 1;
        const bruto = ehC175 ? c(x[3]) - c(x[4]) : c(x[7]) - c(x[8]);
        const val = d && valida(d) ? Math.round(d.vDoc * bruto / somaIr) : 0;
        const prop = k.receita ? (k.tributavel / k.receita) : 1;
        const bcx = Math.max(0, Math.round(val * prop - (k.icmsExcl * (val / (k.receita || 1)))));
        const iP = ehC175 ? [5, 6, 7, 10] : [25, 26, 27, 30], iC = ehC175 ? [11, 12, 13, 16] : [31, 32, 33, 36];
        x[iP[0]] = '01'; x[iP[1]] = v(bcx); x[iP[2]] = aP; x[iP[3]] = v(Math.round(bcx * k.a.pis / 100));
        x[iC[0]] = '01'; x[iC[1]] = v(bcx); x[iC[2]] = aC; x[iC[3]] = v(Math.round(bcx * k.a.cof / 100));
        out.push(x.slice(0, -1).join('|') + '|'); continue;
      }
    }
    out.push(r.slice(0, -1).join('|') + '|');
  }
  // bloco F consolidado (F550 por CST)
  const fLinhas = [];
  if (consolidado) {
    fLinhas.push(L('F001', '0'), L('F010', sp.cnpj));
    const info = b.gerado ? 'Gerado pelo apura. a partir do SPED Fiscal' : 'Ajustado no apura.';
    fLinhas.push(L('F550', v(k.tributavel), '01', v(k.icmsExcl), v(k.bc), aP, v(k.pis), '01', v(k.icmsExcl), v(k.bc), aC, v(k.cof), '65', '', '', info));
    for (const [cl, val] of Object.entries(k.classes)) {
      const d = NCM_PC[cl];
      for (const [cf, vv] of partesCfop(cl, val, P, b)) fLinhas.push(L('F550', v(vv), d.cst, '0,00', '0,00', '0,0000', '0,00', d.cst, '0,00', '0,00', '0,0000', '0,00', '65', cf, '', d.nome));
    }
    fLinhas.push(L('F990', String(fLinhas.length + 1)));
  }
  // bloco M
  const M = [L('M001', '0')];
  const totPis = k.pis + k.pisLc, totCof = k.cof + k.cofLc;
  const descLc = 'Redução linear de benefícios fiscais - LC 224/2025';
  const ddmm = dtFim;
  if (cumul) {
    M.push(L('M200', '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', v(totPis), '0,00', '0,00', v(totPis), v(totPis)));
    if (totPis) M.push(L('M205', '12', '810902', v(totPis)));
  } else {
    const m200 = b.m200 || [];
    const credDesc = c(m200[3]), credAnt = c(m200[4]);
    const devido = Math.max(0, totPis - credDesc - credAnt);
    M.push(L('M200', v(totPis), v(credDesc), v(credAnt), v(devido), '0,00', '0,00', v(devido), '0,00', '0,00', '0,00', '0,00', v(devido)));
    if (devido) M.push(L('M205', '08', '691201', v(devido)));
  }
  M.push(L('M210', codCont, v(k.tributavel), v(k.bc), '0,00', '0,00', v(k.bc), aP, '', '', v(k.pis), v(k.pisLc), '0,00', '0,00', '0,00', v(totPis)));
  if (k.pisLc) M.push(L('M220', '1', v(k.pisLc), '11', '', descLc, ddmm));
  for (const [cl, val] of Object.entries(k.classes)) { const d = NCM_PC[cl]; M.push(L('M400', d.cst, v(val), '', d.nome)); M.push(L('M410', d.nat || '999', v(val), '', d.nome)); }
  if (cumul) {
    M.push(L('M600', '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', v(totCof), '0,00', '0,00', v(totCof), v(totCof)));
    if (totCof) M.push(L('M605', '12', '217201', v(totCof)));
  } else {
    const m600 = b.m600 || [];
    const credDesc = c(m600[3]), credAnt = c(m600[4]);
    const devido = Math.max(0, totCof - credDesc - credAnt);
    M.push(L('M600', v(totCof), v(credDesc), v(credAnt), v(devido), '0,00', '0,00', v(devido), '0,00', '0,00', '0,00', '0,00', v(devido)));
    if (devido) M.push(L('M605', '08', '585601', v(devido)));
  }
  M.push(L('M610', codCont, v(k.tributavel), v(k.bc), '0,00', '0,00', v(k.bc), aC, '', '', v(k.cof), v(k.cofLc), '0,00', '0,00', '0,00', v(totCof)));
  if (k.cofLc) M.push(L('M620', '1', v(k.cofLc), '11', '', descLc, ddmm));
  for (const [cl, val] of Object.entries(k.classes)) { const d = NCM_PC[cl]; M.push(L('M800', d.cst, v(val), '', d.nome)); M.push(L('M810', d.nat || '999', v(val), '', d.nome)); }
  // no não cumulativo, mantém os créditos (M100/M500 e filhos) como vieram
  if (!cumul) for (const r of regs) if (/^M(1\d\d|5\d\d)$/.test(r[1])) M.splice(1, 0, r.slice(0, -1).join('|') + '|');
  M.push(L('M990', String(M.length + 1)));
  // monta na ordem dos blocos: 0, A, C, D, F, I, M, P, 1, 9
  const ordem = (l) => { const ch = l.split('|')[1][0]; return '0ACDFIMP19'.indexOf(ch); };
  const semF = out.filter((l) => !(consolidado && l.startsWith('|F')));
  const todas = [...semF, ...fLinhas, ...M].map((l, i) => ({ l, i, o: ordem(l) })).sort((a, b2) => a.o - b2.o || a.i - b2.i).map((x) => x.l);
  void decisoes;
  return { linhas: recontar(todas), calc: k };
}
// resumo do que será gravado no histórico/demonstrativo
export function resumoDe(sp, b, calc) {
  return { receita: calc.receita, taxa: calc.taxa, fora: calc.fora, icmsExcl: calc.icmsExcl, pisAntes: b.pisDecl, cofAntes: b.cofDecl, pis: calc.pisTotal, cof: calc.cofTotal, total: calc.total, antes: b.pisDecl + b.cofDecl, classes: calc.classes, docs: b.docs, cumulativo: sp.cumulativo, servicos: b.servicos || 0 };
}
