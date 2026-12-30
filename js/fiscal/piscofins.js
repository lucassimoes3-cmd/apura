// apura. — PIS e COFINS não cumulativo (Lucro Real) por estabelecimento, no layout da planilha de apuração do escritório.
// A planilha manda: o apura. lê os valores (e as fórmulas), refaz a conta com as regras e, onde a planilha usou outra
// fórmula, segue a planilha e mostra a diferença. Resultado: matriz (com as indústrias), filiais e a consolidação.
import { gerarXlsxCelulas } from './xlsx.js';
import { lerZip } from './leitura.js';
import { ehReceita } from './cfop.js';

const dec = (b) => new TextDecoder().decode(b);
const xmlDec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const r6 = (x) => Math.round(x * 1e6) / 1e6;
export const c2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// ------------------------------------------------------------------ leitura do .xlsx (todas as abas, valor e fórmula)
export async function lerPasta(bytes) {
  const arqs = await lerZip(bytes); const get = (n) => arqs.find((a) => a.nome === n);
  const ss = get('xl/sharedStrings.xml');
  const strings = ss ? [...dec(ss.bytes).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlDec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''))) : [];
  const wb = dec(get('xl/workbook.xml')?.bytes || new Uint8Array());
  const rels = dec(get('xl/_rels/workbook.xml.rels')?.bytes || new Uint8Array());
  const alvo = {}; for (const m of rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) alvo[m[1]] = m[2];
  for (const m of rels.matchAll(/<Relationship [^>]*Target="([^"]+)"[^>]*Id="([^"]+)"/g)) alvo[m[2]] = m[1];
  const abas = [];
  for (const m of wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const t = (alvo[m[2]] || '').replace(/^\/?xl\//, ''); const a = get('xl/' + t); if (!a) continue;
    const cel = new Map();
    for (const c of dec(a.bytes).matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = (c[1].match(/r="([A-Z]+\d+)"/) || [])[1]; if (!ref) continue;
      const tp = (c[1].match(/t="(\w+)"/) || [])[1]; const corpo = c[2] || '';
      const v = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1]; const f = (corpo.match(/<f[^>]*>([\s\S]*?)<\/f>/) || [])[1];
      const is = (corpo.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
      const val = tp === 's' ? strings[Number(v)] ?? '' : tp === 'inlineStr' ? xmlDec(is || '') : tp === 'str' ? xmlDec(v || '') : v !== undefined ? Number(v) : null;
      cel.set(ref, { v: val, f: f ? xmlDec(f) : null });
    }
    abas.push({ nome: xmlDec(m[1]), cel });
  }
  return abas;
}

// ------------------------------------------------------------------ interpretação da planilha
const num = (x) => (typeof x === 'number' ? x : Number(String(x ?? '').replace(/\./g, '').replace(',', '.')) || 0);
const txt = (x) => String(x ?? '').trim();
const partes = (f) => (f && /^[\d.+\s]+$/.test(f) ? f.split('+').map((x) => Number(x)).filter((x) => !isNaN(x)) : null);
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// rótulos da composição: chave usada no cálculo
const COMP_CRED = [
  ['dev_ind', /devolu.*(industrializ|produ[cç][aã]o)/i], ['dev_com', /devolu.*(comercializ|adquirid|terceiro)/i], ['industrializacao', /industrializa/i], ['comercializacao', /comercializa/i], ['insumos', /insumo/i], ['fretes', /frete/i], ['energia', /energia/i],
  ['aluguel_maq', /aluguel/i], ['servicos_pj', /servi[cç]os/i], ['depreciacao', /deprecia/i], ['estoque', /estoque/i],
];
const COMP_DEB = [['dev_comp_ind', /devolu.*industrializ/i], ['dev_comp_com', /devolu.*comercializ/i], ['venda_ind', /venda.*industrializ/i], ['venda_terc', /venda.*terceiro/i], ['baixa', /baixa|perda/i], ['financeiras', /financeir/i]];
// CFOPs de cada linha da composição (regra do apura.)
export const GRUPOS_CRED = {
  industrializacao: ['1101', '1401', '2101', '2401'], comercializacao: ['1102', '1403', '2102', '2403'], insumos: ['1407', '1556', '2407', '2556'], fretes: ['1352', '1353', '2352', '2353'],
  dev_ind: ['1201', '1410', '2201', '2410'], dev_com: ['1202', '1411', '2202', '2411'],
};
export const GRUPOS_DEB = { venda_ind: ['5101', '5401', '6101', '6401'], venda_terc: ['5102', '5403', '5405', '6102', '6403'], dev_comp_ind: ['5201', '5410', '6201', '6410'], dev_comp_com: ['5202', '5411', '6202', '6411'], baixa: ['5927'] };
const ALQ = { pis: 0.0165, cof: 0.076 };
const ALQ_EST = { pis: 0.0065, cof: 0.03 }; // estoque de abertura (crédito presumido)
const ALQ_FIN = { pis: 0.0065, cof: 0.04 }; // receitas financeiras

// layout 2 (modelo padrão apura., a partir da 1.21): converte para as mesmas coordenadas do layout antigo,
// para a leitura e a conferência continuarem iguais. O layout antigo continua sendo lido como sempre.
const trocaRefs = (f, mapa) => (f ? f.replace(/(^|[^A-Z!])([A-Z]{1,2})(\d+)\b/g, (m, pre, c, n) => pre + (mapa[c] || c) + n) : f);
function converterLayout2(abas) {
  const main = abas.find((a) => /^\d{2}-\d{4}$/.test(a.nome.trim()));
  if (!main) return null;
  const C = main.cel; const t = (ref) => txt(C.get(ref)?.v);
  let maxR = 0; for (const k of C.keys()) maxR = Math.max(maxR, Number(k.replace(/[A-Z]+/, '')));
  let cab = 0; for (let r = 1; r <= Math.min(maxR, 40); r++) if (/^cfop$/i.test(t('A' + r)) && /^descri/i.test(t('B' + r))) { cab = r; break; }
  if (!cab) return null;
  const N = new Map(); const put = (ref, c) => { if (c) N.set(ref, { v: c.v, f: c.f }); };
  let empresa = '', cnpj = '';
  for (let r = 1; r < cab; r++) for (const c of 'ABCDEFGH') { if (/^empresa$/i.test(t(c + r))) empresa = t(String.fromCharCode(c.charCodeAt(0) + 1) + r); if (/^cnpj$/i.test(t(c + r))) cnpj = t(String.fromCharCode(c.charCodeAt(0) + 1) + r); }
  N.set('A1', { v: empresa, f: null }); N.set('A2', { v: cnpj ? 'CNPJ ' + cnpj : '', f: null });
  const M_CFOP = { C: 'H', D: 'I', E: 'J', F: 'K', G: 'L', H: 'M', I: 'N', J: 'O' };
  const M_COMP = { F: 'G', H: 'H', J: 'I' };
  const M_AP = { H: 'B', J: 'E' };
  let sec = null;
  for (let r = 1; r <= maxR; r++) {
    const a = t('A' + r);
    if (/^cr[eé]dito de pis|^d[eé]bitos de pis/i.test(a)) sec = 'cfop';
    else if (/^composi[cç][aã]o/i.test(a)) sec = 'comp';
    else if (/^apura[cç][aã]o$/i.test(a)) sec = 'ap';
    if (r < cab - 1) continue;
    if (sec === 'cfop') {
      const cod = String(C.get('A' + r)?.v ?? '').trim();
      if (/^\d{4}$/.test(cod)) N.set('A' + r, { v: `${cod} ${t('B' + r)}`, f: null }); else if (a) N.set('A' + r, { v: a, f: null });
      for (const [de, para] of Object.entries(M_CFOP)) { const c = C.get(de + r); if (c) N.set(para + r, { v: c.v, f: trocaRefs(c.f, M_CFOP) }); }
    } else if (sec === 'comp') {
      if (a) N.set('A' + r, { v: a, f: null });
      for (const [de, para] of Object.entries(M_COMP)) { const c = C.get(de + r); if (c) N.set(para + r, { v: c.v, f: trocaRefs(c.f, M_COMP) }); }
    } else if (sec === 'ap') {
      if (/recolher/i.test(a)) { N.set('A' + r, { v: 'PIS a recolher (Receita 6912-01)', f: null }); N.set('D' + r, { v: 'COFINS a recolher (Receita 5856-01)', f: null }); }
      else if (a) N.set('A' + r, { v: a, f: null });
      for (const [de, para] of Object.entries(M_AP)) { const c = C.get(de + r); if (c) N.set(para + r, { v: c.v, f: c.f }); }
    } else if (a) put('A' + r, C.get('A' + r));
  }
  const out = abas.map((x) => x);
  out[out.indexOf(main)] = { nome: main.nome, cel: N };
  // FILIAIS: colunas novas → antigas (o antigo tinha colunas vazias entre os grupos)
  const fi = out.findIndex((x) => /^filiais$/i.test(x.nome.trim()));
  if (fi >= 0 && /^compras$/i.test(txt(out[fi].cel.get('G1')?.v))) {
    const M_F = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E', F: 'F', G: 'H', H: 'I', I: 'J', J: 'K', K: 'L', L: 'M', M: 'O', N: 'P', O: 'Q', P: 'S', Q: 'T', R: 'U', S: 'W' };
    const NF = new Map();
    for (const [ref, c] of out[fi].cel) { const col = ref.replace(/\d+/, ''); const lin = ref.replace(/[A-Z]+/, ''); if (M_F[col]) NF.set(M_F[col] + lin, { v: c.v, f: trocaRefs(c.f, M_F) }); }
    out[fi] = { nome: out[fi].nome, cel: NF };
  }
  // aluguéis (A..G → E..K) e CNPJs (A..C) numa aba só, como no layout antigo
  const ai = out.findIndex((x) => /alugu/i.test(x.nome)); const ci = out.findIndex((x) => /^cnpjs$/i.test(x.nome.trim()));
  if (ai >= 0 && /^filial$/i.test(txt(out[ai].cel.get('A1')?.v))) {
    const NA = new Map(); const L = 'ABCDEFG';
    for (const [ref, c] of out[ai].cel) { const col = ref.replace(/\d+/, ''); const i = L.indexOf(col); if (i >= 0) NA.set('EFGHIJK'[i] + ref.replace(/[A-Z]+/, ''), c); }
    if (ci >= 0) for (const [ref, c] of out[ci].cel) if (/^[ABC]\d+$/.test(ref)) NA.set(ref, c);
    out[ai] = { nome: out[ai].nome, cel: NA };
  }
  return out;
}
// referência de célula do layout antigo → layout 2 (para os avisos apontarem a célula certa na planilha nova)
function celulaLayout2(s) {
  if (!s) return s;
  const INV_COMP = { G: 'F', H: 'H', I: 'J' }; const INV_CFOP = { H: 'C', I: 'D', J: 'E', K: 'F', L: 'G', M: 'H', N: 'I', O: 'J' };
  const INV_F = { H: 'G', I: 'H', J: 'I', K: 'J', L: 'K', M: 'L', O: 'M', P: 'N', Q: 'O', S: 'P', T: 'Q', U: 'R', W: 'S' };
  let m;
  if ((m = s.match(/^(Créditos|Débitos) ([A-Z])(\d+)$/))) return `${m[1]} ${INV_COMP[m[2]] || m[2]}${m[3]}`;
  if ((m = s.match(/^FILIAIS!([A-Z])(\d+)$/))) return `FILIAIS!${INV_F[m[1]] || m[1]}${m[2]}`;
  if ((m = s.match(/^([A-Z])(\d+)$/))) return `${INV_CFOP[m[1]] || m[1]}${m[2]}`;
  return s;
}

export function lerPlanilhaPC(abas0) {
  const conv = converterLayout2(abas0); const abas = conv || abas0;
  const main = abas.find((a) => /^\d{2}-\d{4}$/.test(a.nome.trim())) || abas.find((a) => [...a.cel.values()].some((c) => /cr[eé]dito de pis/i.test(txt(c.v))));
  if (!main) throw new Error('Não encontrei a aba da apuração (ex.: “10-2026”) com “Crédito de PIS-COFINS”.');
  const C = main.cel; const v = (ref) => C.get(ref)?.v; const f = (ref) => C.get(ref)?.f;
  let maxR = 0; for (const k of C.keys()) maxR = Math.max(maxR, Number(k.replace(/[A-Z]+/, '')));
  const A = (r) => txt(v('A' + r));
  const out = { aba: main.nome, empresa: A(1), cnpj: (A(2).match(/[\d./-]{14,}/) || [''])[0].replace(/\D/g, ''), comp: '', cred: [], deb: [], compCred: {}, compDeb: {}, celulas: {}, filiais: [], alugueis: [], cnpjs: [], plan: {} };
  const mc = main.nome.match(/^(\d{2})-?(\d{4})$/) || A(5).match(/(\d{2})\/(\d{4})/); if (mc) out.comp = `${mc[2]}-${mc[1]}`;
  let sec = null;
  for (let r = 1; r <= maxR; r++) {
    const a = A(r);
    if (/^cr[eé]dito de pis/i.test(a)) { sec = 'cred'; continue; }
    if (/^d[eé]bitos de pis/i.test(a)) { sec = 'deb'; continue; }
    if (/^composi[cç][aã]o dos cr[eé]ditos/i.test(a)) { sec = 'ccred'; continue; }
    if (/^composi[cç][aã]o dos d[eé]bitos/i.test(a)) { sec = 'cdeb'; continue; }
    if (/^total dos cr[eé]ditos sobre/i.test(a)) { out.plan.totCred = { H: num(v('H' + r)), I: num(v('I' + r)), J: num(v('J' + r)), K: num(v('K' + r)), M: num(v('M' + r)), O: num(v('O' + r)), fJ: f('J' + r), fK: f('K' + r), row: r }; sec = null; continue; }
    if (/^total dos d[eé]bitos sobre/i.test(a)) { out.plan.totDeb = { H: num(v('H' + r)), I: num(v('I' + r)), J: num(v('J' + r)), K: num(v('K' + r)), M: num(v('M' + r)), O: num(v('O' + r)), row: r }; sec = null; continue; }
    if (/^total dos cr[eé]d/i.test(a) && sec === 'ccred') { out.plan.compCredTot = { G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)) }; sec = null; continue; }
    if (/^total dos d[eé]bitos de pis/i.test(a)) { out.plan.compDebTot = { G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)) }; sec = null; continue; }
    if (/^matriz\b/i.test(a)) sec = 'apm'; else if (/^apura[cç][aã]o das filiais/i.test(a)) sec = 'apf'; else if (/^consolida[cç][aã]o/i.test(a)) sec = 'apc';
    // CFOP escrito de qualquer jeito: "1101 Compra…", "1.101 - Compra…", "1.101 – Compra…"
    const m0 = a.match(/^(\d)\.?(\d{3})\s*[-–—]?\s*(.*)$/);
    const m = m0 ? [m0[0], m0[1] + m0[2], m0[3]] : null;
    if ((sec === 'cred' || sec === 'deb') && m) {
      const linha = { cfop: m[1], nome: m[2], H: num(v('H' + r)), I: num(v('I' + r)), J: num(v('J' + r)), L: num(v('L' + r)) || ALQ.pis, N: num(v('N' + r)) || ALQ.cof, pH: partes(f('H' + r)?.replace(/^=/, '')) || null, pI: partes(f('I' + r)?.replace(/^=/, '')) || null, pJ: partes(f('J' + r)?.replace(/^=/, '')) || null, plan: { K: num(v('K' + r)), M: num(v('M' + r)), O: num(v('O' + r)) }, row: r };
      out[sec].push(linha);
    } else if (sec === 'ccred' && a) {
      const k = (COMP_CRED.find(([, rx]) => rx.test(a)) || [])[0];
      if (k) out.compCred[k] = { rotulo: a, G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)), fG: f('G' + r), fH: f('H' + r), fI: f('I' + r), row: r };
    } else if (sec === 'cdeb' && a) {
      const k = (COMP_DEB.find(([, rx]) => rx.test(a)) || [])[0];
      if (k) out.compDeb[k] = { rotulo: a, G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)), fG: f('G' + r), fH: f('H' + r), fI: f('I' + r), row: r };
    } else if (sec === 'apc' && !a && /recolher/i.test(txt(v('D' + r))) && out.plan.apc?.rec) {
      out.plan.apc.recTot = { v: num(v('E' + r)), f: f('E' + r) || '' }; // total final da planilha (ex.: =E103+B103: sobra de um tributo usada no outro)
    } else if ((sec === 'apm' || sec === 'apf' || sec === 'apc') && a) {
      const k = /^d[eé]bitos/i.test(a) ? 'deb' : /^cr[eé]ditos/i.test(a) ? 'cred' : /^compensar/i.test(a) ? 'comp' : /recolher/i.test(a) ? 'rec' : /^pis$/i.test(a) ? 'saldo' : null;
      if (k) { (out.plan[sec] ||= {})[k] = { pis: num(v('B' + r)), cof: num(v('E' + r)), fPis: f('B' + r), fCof: f('E' + r) }; }
    }
  }
  // consolidação: "PIS a recolher" (B102) e "COFINS a recolher" (E102) — o último "a recolher" da aba
  for (let r = maxR; r >= 1; r--) { if (/recolher/i.test(A(r)) && /\d{4}-\d{2}/.test(A(r)) && !out.plan.final) { out.plan.final = { pis: num(v('B' + r)), cof: num(v('E' + r)), rotPis: A(r), rotCof: txt(v('D' + r)) }; } }
  // aba FILIAIS
  const fil = abas.find((a) => /^filiais$/i.test(a.nome.trim()));
  if (fil) {
    const F = fil.cel; const fv = (ref) => F.get(ref)?.v; const ff = (ref) => F.get(ref)?.f;
    let maxF = 0; for (const k of F.keys()) maxF = Math.max(maxF, Number(k.replace(/[A-Z]+/, '')));
    const cab = {}; COLS.forEach((c) => { cab[c] = txt(fv(c + '1')); });
    for (let r = 2; r <= maxF; r++) {
      const a = txt(fv('A' + r));
      if (/^total/i.test(a)) { out.plan.filTot = Object.fromEntries(['B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M', 'O', 'P', 'Q', 'S', 'T', 'U'].map((c) => [c, num(fv(c + r))])); out.plan.filTotF = Object.fromEntries(['B', 'C', 'D', 'E', 'F', 'K', 'L', 'M', 'O', 'P', 'Q', 'S', 'T', 'U'].map((c) => [c, ff(c + r)])); out.plan.filTotRow = r; break; }
      if (!/^\d{3,5}-?\d{1,2}$/.test(a.replace(/\s/g, ''))) continue;
      out.filiais.push({ suf: a.replace(/\D/g, '').padStart(6, '0'), rot: a, row: r, B: num(fv('B' + r)), C: num(fv('C' + r)), H: num(fv('H' + r)), I: num(fv('I' + r)), J: num(fv('J' + r)), O: num(fv('O' + r)), S: num(fv('S' + r)), pB: partes(ff('B' + r)?.replace(/^=/, '')), fD: ff('D' + r) || '', fP: ff('P' + r) || '', fL: ff('L' + r) || '', fT: ff('T' + r) || '', semMov: /sem mov/i.test(txt(fv('W' + r))),
        plan: { D: num(fv('D' + r)), E: num(fv('E' + r)), F: num(fv('F' + r)), K: num(fv('K' + r)), L: num(fv('L' + r)), M: num(fv('M' + r)), P: num(fv('P' + r)), Q: num(fv('Q' + r)), T: num(fv('T' + r)), U: num(fv('U' + r)) } });
    }
    out.cabFiliais = cab;
  }
  // aba de aluguéis PJ e CNPJs
  const al = abas.find((a) => /alugu/i.test(a.nome));
  if (al) {
    const X = al.cel; const xv = (ref) => X.get(ref)?.v;
    let maxA = 0; for (const k of X.keys()) maxA = Math.max(maxA, Number(k.replace(/[A-Z]+/, '')));
    for (let r = 2; r <= maxA; r++) {
      const cn = txt(xv('A' + r)).replace(/\D/g, ''); if (cn.length === 14) out.cnpjs.push({ cnpj: cn, rot: txt(xv('B' + r)), uf: txt(xv('C' + r)) });
      const fl = txt(xv('E' + r)); const val = xv('H' + r);
      if (/^FL\s*\d+/i.test(fl) && typeof val === 'number') out.alugueis.push({ filial: fl.replace(/\s+/g, ' '), uf: txt(xv('F' + r)), loja: txt(xv('G' + r)), valor: val, data: txt(xv('I' + r)), titular: txt(xv('J' + r)), cnpj: txt(xv('K' + r)) });
    }
  }
  if (!out.cred.length || !out.deb.length) throw new Error('A planilha não tem as linhas de créditos e débitos por CFOP no layout esperado.');
  out.layout = conv ? 2 : 1;
  return out;
}

// ------------------------------------------------------------------ cálculo (regras do apura.) + conferência com a planilha
// ------------------------------------------------------------------ PER/DCOMP
// Cada valor da linha "Compensar" da planilha é um PER/DCOMP (=65553.83+52317.6 → dois). O escritório pode pôr o número
// de cada um (P.perdcompNum) e lançar outros (P.perdcompManual: { id, trib: 'pis'|'cof', valor, num }).
// O débito de cada tributo é quitado primeiro pelos PER/DCOMPs lançados nele; o que sobrar quita o outro tributo
// (o PER/DCOMP declara o crédito e os débitos que extingue, de qualquer tributo da Receita). Saldo credor do mês não é compensação.
export function listaPerdcomp(P) {
  const l = [];
  for (const t of ['pis', 'cof']) {
    const c = P.plan?.apc?.comp?.[t] || 0; if (!c) continue;
    const f = String(P.plan.apc.comp[t === 'pis' ? 'fPis' : 'fCof'] || '').replace(/^=/, '');
    const pts = /^[\d.+\s]+$/.test(f) ? f.split('+').map(Number).filter((x) => x > 0) : [c];
    pts.forEach((valor, i) => { const id = `pl-${t}-${i}`; l.push({ id, trib: t, valor, num: P.perdcompNum?.[id] || '', origem: 'planilha' }); });
  }
  for (const m of P.perdcompManual || []) if (Number(m.valor) > 0) l.push({ id: m.id, trib: m.trib === 'cof' ? 'cof' : 'pis', valor: Number(m.valor), num: m.num || '', origem: 'manual' });
  return l;
}
export function compensacoes(P, saldo) {
  const itens = listaPerdcomp(P);
  const lancado = { pis: itens.filter((i) => i.trib === 'pis').reduce((t, i) => t + i.valor, 0), cof: itens.filter((i) => i.trib === 'cof').reduce((t, i) => t + i.valor, 0) };
  const dev = { pis: Math.max(saldo.pis, 0), cof: Math.max(saldo.cof, 0) };
  const proprio = { pis: Math.min(lancado.pis, dev.pis), cof: Math.min(lancado.cof, dev.cof) };
  const sobra = { pis: lancado.pis - proprio.pis, cof: lancado.cof - proprio.cof };
  const pisNaCof = Math.min(sobra.pis, dev.cof - proprio.cof); const cofNoPis = Math.min(sobra.cof, dev.pis - proprio.pis);
  const quita = { pis: proprio.pis + cofNoPis, cof: proprio.cof + pisNaCof };
  const rec = { pis: saldo.pis < 0 ? saldo.pis : dev.pis - quita.pis, cof: saldo.cof < 0 ? saldo.cof : dev.cof - quita.cof };
  for (const t of ['pis', 'cof']) if (Math.abs(rec[t]) < 0.005) rec[t] = 0;
  return { itens, lancado, quita, rec, saldo, pisNaCof, cofNoPis, naoUsado: Math.max(0, sobra.pis - pisNaCof) + Math.max(0, sobra.cof - cofNoPis), total: lancado.pis + lancado.cof };
}
// texto explicado (tela, Excel e relatório)
export function explicaPerdcomp(K) {
  const x = K.perdcomp; if (!x?.itens.length) return [];
  const b = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nome = { pis: 'PIS (6912)', cof: 'COFINS (5856)' };
  const comNum = x.itens.filter((i) => i.num); const nDist = new Set(comNum.map((i) => i.num.replace(/\D/g, '') || i.num)).size;
  const L = [`Débitos de PIS e COFINS do mês extintos por compensação em PER/DCOMP: ${b(x.total)}, em ${x.itens.length} lançamento${x.itens.length > 1 ? 's' : ''}${comNum.length === x.itens.length && nDist ? ` (${nDist} PER/DCOMP${nDist > 1 ? 's' : ''})` : ''}.`];
  x.itens.forEach((i, k) => L.push(`${k + 1}. ${i.num ? 'PER/DCOMP nº ' + i.num : 'PER/DCOMP (nº não informado)'}: ${b(i.valor)}, lançado em ${nome[i.trib]}${i.origem === 'manual' ? ' (lançado no apura.)' : ' (da planilha)'}.`));
  for (const t of ['pis', 'cof']) if (x.saldo[t] > 0) L.push(`${nome[t]}: débito do mês ${b(x.saldo[t])}; quitado por PER/DCOMP ${b(x.quita[t])}; a recolher ${b(x.rec[t])}.`);
  if (x.pisNaCof > 0.004) L.push(`A compensação lançada no PIS passou do débito do PIS: a sobra de ${b(x.pisNaCof)} foi usada para quitar COFINS.`);
  if (x.cofNoPis > 0.004) L.push(`A compensação lançada na COFINS passou do débito da COFINS: a sobra de ${b(x.cofNoPis)} foi usada para quitar PIS.`);
  if (x.naoUsado > 0.004) L.push(`Sobraram ${b(x.naoUsado)} de PER/DCOMP sem débito para quitar neste mês: confira os valores.`);
  L.push('A compensação não muda a EFD-Contribuições (o bloco M continua com a contribuição apurada). Na DCTFWeb, vincule cada débito ao seu PER/DCOMP.');
  return L;
}
export function calcular(P, { seguirPlanilha = true } = {}) {
  const alertas = [];
  const linha = (l) => { const K = l.H - l.I - l.J; return { ...l, K, M: K * l.L, O: K * l.N }; };
  const cred = P.cred.map(linha), deb = P.deb.map(linha);
  const soma = (arr, cfops, k) => arr.filter((x) => cfops.includes(x.cfop)).reduce((t, x) => t + x[k], 0);
  // composição dos créditos
  const comp = {};
  for (const [k, cfops] of Object.entries(GRUPOS_CRED)) comp[k] = { G: soma(cred, cfops, 'K'), H: soma(cred, cfops, 'M'), I: soma(cred, cfops, 'O') };
  const manual = (k, a = ALQ) => { const G = P.compCred[k]?.G || 0; return { G, H: G * a.pis, I: G * a.cof }; };
  comp.energia = manual('energia'); comp.aluguel_maq = manual('aluguel_maq'); comp.servicos_pj = manual('servicos_pj'); comp.depreciacao = manual('depreciacao'); comp.estoque = manual('estoque', ALQ_EST);
  const compD = {};
  for (const [k, cfops] of Object.entries(GRUPOS_DEB)) compD[k] = { G: soma(deb, cfops, 'K'), H: soma(deb, cfops, 'M'), I: soma(deb, cfops, 'O') };
  const fin = P.compDeb.financeiras?.G || 0; compD.financeiras = { G: fin, H: fin * ALQ_FIN.pis, I: fin * ALQ_FIN.cof };
  // conferência linha a linha da composição: se a planilha deu outro valor, segue a planilha (prioridade) e avisa
  const conf = (grupo, k, calc0, plan, rot) => {
    if (!plan) return calc0;
    let calc = calc0;
    // valor digitado à mão (sem fórmula) numa linha que não tem CFOP no mês — ex.: baixa de estoque só das filiais: vale o digitado, com a alíquota normal
    if (!plan.fG && Math.abs(calc.G) < 0.005 && Math.abs(plan.G) > 0.005) {
      calc = { G: plan.G, H: plan.H, I: plan.I };
      alertas.push({ tipo: 'digitado', onde: rot, celula: `${grupo === 'cred' ? 'Créditos' : 'Débitos'} G${plan.row}`, texto: `Valor digitado na planilha (${brl(plan.G)}), sem CFOP no mês: o apura. mantém a linha como está na planilha (base, PIS e COFINS), mesmo corrigindo as fórmulas. Confira se o tratamento está certo.` });
    }
    const out = { ...calc };
    for (const col of ['G', 'H', 'I']) {
      const d = plan[col] - calc[col];
      if (Math.abs(d) > 0.005) {
        alertas.push({ tipo: 'formula', onde: `${rot} · ${col === 'G' ? 'base' : col === 'H' ? 'PIS' : 'COFINS'}`, celula: `${grupo === 'cred' ? 'Créditos' : 'Débitos'} ${col}${plan.row}`, planilha: plan[col], correto: calc[col], dif: d, formula: plan['f' + col] || '' });
        if (seguirPlanilha) out[col] = plan[col];
      }
    }
    return out;
  };
  for (const k of Object.keys(comp)) comp[k] = conf('cred', k, comp[k], P.compCred[k], P.compCred[k]?.rotulo || k);
  for (const k of Object.keys(compD)) compD[k] = conf('deb', k, compD[k], P.compDeb[k], P.compDeb[k]?.rotulo || k);
  // linhas da planilha que não entram em nenhum grupo da composição (ex.: 1252 energia por CFOP, 2922)
  const usados = new Set(Object.values(GRUPOS_CRED).flat());
  for (const l of cred) if (!usados.has(l.cfop) && Math.abs(l.K) > 0.005) alertas.push({ tipo: 'fora', onde: `CFOP ${l.cfop} (${l.nome.slice(0, 40)})`, planilha: 0, correto: l.M, dif: -l.M, texto: `Base ${brl(l.K)} fora da composição: o crédito não entra no total.` });
  const usadosD = new Set(Object.values(GRUPOS_DEB).flat());
  for (const l of deb) if (!usadosD.has(l.cfop) && Math.abs(l.K) > 0.005) alertas.push({ tipo: 'fora', onde: `CFOP ${l.cfop} (${l.nome.slice(0, 40)})`, planilha: 0, correto: l.M, dif: -l.M, texto: `Base ${brl(l.K)} fora da composição: o débito não entra no total.` });
  const tot = (o) => Object.values(o).reduce((t, x) => ({ G: t.G + x.G, H: t.H + x.H, I: t.I + x.I }), { G: 0, H: 0, I: 0 });
  const totCred = tot(comp), totDeb = tot(compD);
  // totais por CFOP (só conferência dos intervalos da planilha)
  const tC = { H: cred.reduce((t, x) => t + x.H, 0), J: cred.reduce((t, x) => t + x.J, 0), K: cred.reduce((t, x) => t + x.K, 0) };
  if (P.plan.totCred) for (const col of ['J', 'K']) { const d = P.plan.totCred[col] - tC[col]; if (Math.abs(d) > 0.005) alertas.push({ tipo: 'intervalo', onde: `Total dos créditos sobre compras · ${col === 'J' ? 'ICMS' : 'base'}`, celula: `${col}${P.plan.totCred.row}`, planilha: P.plan.totCred[col], correto: tC[col], dif: d, formula: P.plan.totCred['f' + col] || '', texto: 'A soma da planilha não pega todas as linhas (só informativo: o total da composição é que vale).' }); }
  // filiais
  const fil = P.filiais.map((x) => { const D = x.B - x.C, K = x.H - x.I - x.J; return { ...x, D, E: D * ALQ.pis, F: D * ALQ.cof, K, L: K * ALQ.pis, M: K * ALQ.cof, P: x.O * ALQ.pis, Q: x.O * ALQ.cof, T: x.S * ALQ.pis, U: x.S * ALQ.cof }; });
  // linha a linha: onde a planilha calculou diferente (fórmula apontando para a linha errada, fórmula vazia, alíquota zerada)
  const NOMEF = { D: 'base das vendas', E: 'PIS das vendas', F: 'COFINS das vendas', K: 'base das compras', L: 'PIS das compras', M: 'COFINS das compras', P: 'PIS do aluguel', Q: 'COFINS do aluguel', T: 'PIS da energia', U: 'COFINS da energia' };
  const erroLinha = {};
  for (const x of fil) {
    for (const k of Object.keys(NOMEF)) {
      const d = (x.plan[k] || 0) - x[k];
      if (Math.abs(d) > 0.005) (erroLinha[x.rot] ||= []).push({ k, nome: NOMEF[k], planilha: x.plan[k] || 0, correto: x[k], dif: d });
    }
  }
  for (const [rot, itens] of Object.entries(erroLinha)) {
    const x = fil.find((y) => y.rot === rot); const base = itens.find((i) => i.k === 'D');
    const ix = fil.indexOf(x); const ant = fil[ix - 1];
    const usaCima = base && ant && Math.abs((ant.B - x.C) - base.planilha) < 0.01;
    const motivo = base ? (!base.planilha ? 'a linha está sem fórmula: as vendas não entraram na base' : usaCima ? `a base usa as vendas da filial de cima (${ant.rot}) menos o ICMS desta${x.fD ? ` (fórmula “=${x.fD}”)` : ''}` : `a base não é vendas − ICMS${x.fD ? ` (fórmula “=${x.fD}”)` : ''}`) : itens.some((i) => i.k === 'P') ? 'o PIS do aluguel está zerado (digitado), sem a fórmula de 1,65%' : 'valor diferente do cálculo';
    const dPis = itens.filter((i) => ['E', 'L', 'P', 'T'].includes(i.k)).reduce((t, i) => t + (['E'].includes(i.k) ? i.dif : -i.dif), 0);
    const dCof = itens.filter((i) => ['F', 'M', 'Q', 'U'].includes(i.k)).reduce((t, i) => t + (['F'].includes(i.k) ? i.dif : -i.dif), 0);
    alertas.push({ tipo: 'filial', onde: `Filial ${rot}`, celula: `FILIAIS linha ${x.row}`, itens, texto: motivo, planilha: base ? base.planilha : itens[0].planilha, correto: base ? base.correto : itens[0].correto, dif: base ? base.dif : itens[0].dif, efeito: { pis: -dPis, cof: -dCof } });
    if (seguirPlanilha) for (const i of itens) x[i.k] = i.planilha; // segue a planilha
  }
  const sf = (k) => fil.reduce((t, x) => t + x[k], 0);
  let FT = Object.fromEntries(['B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M', 'O', 'P', 'Q', 'S', 'T', 'U'].map((k) => [k, sf(k)]));
  if (P.plan.filTot) {
    const nomes = { B: 'Vendas', C: 'ICMS das vendas', D: 'Base das vendas', E: 'PIS das vendas', F: 'COFINS das vendas', K: 'Base das compras', L: 'PIS das compras', M: 'COFINS das compras', O: 'Aluguel', P: 'PIS do aluguel', Q: 'COFINS do aluguel', S: 'Energia', T: 'PIS da energia', U: 'COFINS da energia' };
    const out = { ...FT };
    for (const k of Object.keys(nomes)) {
      const d = P.plan.filTot[k] - FT[k];
      if (Math.abs(d) > 0.005) { alertas.push({ tipo: 'intervalo', onde: `FILIAIS · total ${nomes[k]}`, celula: `FILIAIS!${k}${P.plan.filTotRow}`, planilha: P.plan.filTot[k], correto: FT[k], dif: d, formula: P.plan.filTotF?.[k] || '', texto: 'A soma da planilha não pega todas as filiais.' }); if (seguirPlanilha) out[k] = P.plan.filTot[k]; }
    }
    FT = out;
  }
  // apuração
  const matriz = { deb: { pis: totDeb.H, cof: totDeb.I }, cred: { pis: totCred.H, cof: totCred.I } };
  matriz.saldo = { pis: matriz.deb.pis - matriz.cred.pis, cof: matriz.deb.cof - matriz.cred.cof };
  const filiais = { deb: { pis: FT.E, cof: FT.F }, cred: { pis: FT.L + FT.P + FT.T, cof: FT.M + FT.Q + FT.U } };
  filiais.saldo = { pis: filiais.deb.pis - filiais.cred.pis, cof: filiais.deb.cof - filiais.cred.cof };
  const cons = { deb: { pis: matriz.deb.pis + filiais.deb.pis, cof: matriz.deb.cof + filiais.deb.cof }, cred: { pis: matriz.cred.pis + filiais.cred.pis, cof: matriz.cred.cof + filiais.cred.cof } };
  cons.saldo = { pis: cons.deb.pis - cons.cred.pis, cof: cons.deb.cof - cons.cred.cof };
  // compensações por PER/DCOMP: quitam o débito do mês; a sobra de um tributo quita o outro; nunca "a recolher" negativo
  const perdcomp = compensacoes(P, cons.saldo);
  const compensar = { pis: perdcomp.lancado.pis, cof: perdcomp.lancado.cof };
  cons.comp = perdcomp.quita;
  cons.rec = perdcomp.rec;
  // conferência final com a planilha
  const fp = P.plan.final;
  const ok0 = (x, y) => Math.abs(c2(x) - c2(y)) < 0.005 || (c2(x) < 0 && Math.abs(c2(y)) < 0.005); // saldo credor: a planilha mostra 0 a recolher
  const totPlan = P.plan.apc?.recTot?.v ?? (P.plan.apc?.rec ? P.plan.apc.rec.pis + P.plan.apc.rec.cof : null);
  const bate = fp ? ok0(cons.rec.pis, fp.pis) && ok0(cons.rec.cof, fp.cof) : totPlan != null ? Math.abs(c2(Math.max(cons.rec.pis, 0) + Math.max(cons.rec.cof, 0)) - c2(totPlan)) < 0.005 : null;
  // estoque de abertura: só 12 parcelas
  if ((P.compCred.estoque?.G || 0) > 0) alertas.push({ tipo: 'estoque', onde: 'Estoque de abertura', texto: 'Crédito presumido do estoque de abertura (Lei 10.833/2003, art. 12): vale só em 12 parcelas a partir da entrada no regime não cumulativo. Informe o mês de início para o apura. contar as parcelas.' });
  if (comp.insumos.G > 0) alertas.push({ tipo: 'insumos', onde: 'Uso e consumo como insumo', texto: `Base de ${brl(comp.insumos.G)} (CFOP ${GRUPOS_CRED.insumos.join(', ')}). Só gera crédito o que for insumo pela essencialidade (STJ, REsp 1.221.170); material de escritório, limpeza e EPI comum não.` });
  if (P.layout === 2) for (const a of alertas) if (a.celula) a.celula = celulaLayout2(a.celula);
  return { cred, deb, comp, compD, totCred, totDeb, fil, FT, matriz, filiais, compensar, perdcomp, cons, bate, alertas, seguirPlanilha };
}

// ------------------------------------------------------------------ SPED Contribuições do Domínio (grande): lido em partes, sem guardar as linhas
// devolve os estabelecimentos (0140) e, por estabelecimento: vendas (C100 saída válida: VL_DOC e VL_ICMS) e compras por CFOP (C170: valor, ICMS, IPI)
export async function lerContribGrande(file, onProg = () => {}) {
  const out = { ini: '', fim: '', nome: '', cnpj: '', estab: [], vendas: {}, compras: {}, energia: {}, linhas: 0, m200: null, m600: null };
  const n = (x) => (x ? Number(x.replace(',', '.')) : 0);
  let est = null, doc = null, resto = '', lidos = 0, estF = null, en = null;
  const enE = {}; // energia por estabelecimento: C500 (modelo 06/66) com o C501 e F100 de natureza 04
  const dec2 = new TextDecoder('latin1');
  const proc = (l) => {
    if (l.charCodeAt(0) !== 124) return; out.linhas++;
    const r = l.split('|'); const t = r[1];
    if (t === 'C175' || t === 'C181' || t === 'C185') return;
    if (t === '0000') { out.ini = r[6]; out.fim = r[7]; out.nome = r[8]; out.cnpj = r[9]; }
    else if (t === '0140') out.estab.push({ cod: r[2], nome: r[3], cnpj: r[4], uf: r[5], ie: r[6], codMun: r[7] });
    else if (t === 'C010') est = r[2];
    else if (t === 'C100') {
      doc = r;
      if (r[2] === '1' && ['00', '01'].includes(r[6])) { const v = (out.vendas[est] ||= { doc: 0, icms: 0, n: 0 }); v.doc += n(r[12]); v.icms += n(r[22]); v.n++; }
    } else if (t === 'C170' && doc && doc[2] === '0') {
      const cf = r[11]; const e = ((out.compras[est] ||= {})[cf] ||= { valor: 0, icms: 0, ipi: 0, n: 0 }); e.valor += n(r[7]) - n(r[8]); e.icms += n(r[15]); e.ipi += n(r[24]); e.n++;
    } else if (t === 'C500') {
      en = ['06', '66'].includes(r[3]) && est ? (enE[est] ||= { doc: 0, bc: 0, f100: 0 }) : null; if (en) en.doc += n(r[10]);
    } else if (t === 'C501') { if (en) en.bc += n(r[5]); }
    else if (t === 'F010') estF = r[2];
    else if (t === 'F100') { if (r[15] === '04' && estF) (enE[estF] ||= { doc: 0, bc: 0, f100: 0 }).f100 += n(r[8]); }
    else if (t === 'M200') out.m200 = r; else if (t === 'M600') out.m600 = r;
  };
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    lidos += value.length; const s = resto + dec2.decode(value, { stream: true }); const ls = s.split('\n'); resto = ls.pop();
    for (const l of ls) proc(l.replace(/\r$/, ''));
    onProg(lidos / file.size);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  if (resto) proc(resto);
  for (const v of Object.values(out.vendas)) { v.doc = c2(v.doc); v.icms = c2(v.icms); }
  for (const [k, e] of Object.entries(enE)) out.energia[k] = c2((e.bc > 0 ? e.bc : e.doc) + e.f100);
  for (const e of Object.values(out.compras)) for (const x of Object.values(e)) { x.valor = c2(x.valor); x.icms = c2(x.icms); x.ipi = c2(x.ipi); }
  return out;
}

// conferência SPED × planilha, loja por loja (a planilha manda; o SPED só aponta diferença)
export function conferirSped(P, sped) {
  if (!sped) return [];
  const raiz = (P.cnpj || sped.cnpj || '').slice(0, 8);
  const porSuf = {}; for (const e of sped.estab) porSuf[e.cnpj.slice(8)] = e.cnpj;
  const out = [];
  for (const f of P.filiais) {
    const cnpj = porSuf[f.suf] || raiz + f.suf; const v = sped.vendas[cnpj];
    const vendas = v?.doc || 0, icms = v?.icms || 0;
    if (Math.abs(vendas - f.B) > 0.005 || Math.abs(icms - f.C) > 0.005) out.push({ rot: f.rot, cnpj, tipo: !v && f.B ? 'sem_sped' : 'dif', planilha: { vendas: f.B, icms: f.C }, sped: { vendas, icms }, dif: c2(f.B - vendas) });
  }
  return out;
}

const brl = (v) => (v < 0 ? '−' : '') + 'R$ ' + Math.abs(c2(v)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export { brl, r6 };

// ================================================================== SPED Fiscal das filiais (vários arquivos, zip dentro de zip)
// receita da filial = soma do C190 (valor da operação e ICMS) só dos CFOPs de receita (js/fiscal/cfop.js); baixa de estoque, transferências, remessas e devoluções ficam de fora; vale o último arquivo transmitido
// compras das filiais com crédito (como na planilha: VL_ITEM − desconto do C170; IPI e ICMS do item)
const COMPRAS_FIL = new Set(['1102', '2102', '1403', '2403', '1117', '1118', '2117', '2118']);
function zipEntradas(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const out = [];
  let eocd = -1; for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ZIP inválido');
  let off = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(off + 10, true), tm = dv.getUint16(off + 12, true), dt = dv.getUint16(off + 14, true), csize = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
    const flag = dv.getUint16(off + 8, true);
    const nome = new TextDecoder(flag & 0x800 ? 'utf-8' : 'latin1').decode(bytes.subarray(off + 46, off + 46 + nl));
    off += 46 + nl + el + cl;
    if (nome.endsWith('/')) continue;
    const p2 = (x) => String(x).padStart(2, '0');
    const data = `${(dt >> 9) + 1980}-${p2((dt >> 5) & 15)}-${p2(dt & 31)} ${p2(tm >> 11)}:${p2((tm >> 5) & 63)}`;
    out.push({ nome, data, ler: async () => {
      const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true);
      const dados = bytes.subarray(lo + 30 + lnl + lel, lo + 30 + lnl + lel + csize);
      if (metodo === 0) return dados;
      if (metodo === 8) return new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      return null;
    } });
  }
  return out;
}
function lerFiscalTxt(bytes, nome, data) {
  const ini = new TextDecoder('latin1').decode(bytes.subarray(0, 600)); const i0 = ini.indexOf('|0000|'); if (i0 < 0) return null;
  const r0 = ini.slice(i0).split(/\r?\n/)[0].split('|');
  if (!/^\d{8}$/.test(r0[4] || '')) return { tipo: 'contrib', nome, cnpj: r0[9] || '' };
  const txt = new TextDecoder('latin1').decode(bytes); const n = (x) => (x ? Number(x.replace(',', '.')) : 0);
  let rec = 0, icms = 0, cur = null, cf = new Set(), nDoc = 0; const fora = {}; const compras = { val: 0, ipi: 0, icms: 0 }; const cfops = {};
  const fecha = () => {
    if (cur && cur[2] === '1' && ['00', '01', '06', '07', '08'].includes(cur[6])) {
      if ([...cf].some(ehReceita)) nDoc++;
    }
    cur = null;
  };
  let p = 0;
  while (p < txt.length) {
    let q = txt.indexOf('\n', p); if (q < 0) q = txt.length;
    if (txt.charCodeAt(p + 1) === 67) { // |C…
      const l = txt.slice(p, q).replace(/\r$/, '');
      if (l.startsWith('|C100|')) { fecha(); cur = l.split('|'); cf = new Set(); } else if (l.startsWith('|C190|') && cur) { const r = l.split('|'); cf.add(r[3]); if (['00', '01', '06', '07', '08'].includes(cur[6])) { const x = (cfops[r[3]] ||= { val: 0, icms: 0, ipiSt: 0 }); x.val += n(r[5]); x.icms += n(r[7]); x.ipiSt += n(r[9]) + n(r[11]); if (cur[2] === '1') { if (ehReceita(r[3])) { rec += n(r[5]); icms += n(r[7]); } else fora[r[3]] = (fora[r[3]] || 0) + n(r[5]); } } }
      else if (l.startsWith('|C170|') && cur && cur[2] === '0' && ['00', '01'].includes(cur[6])) { const r = l.split('|'); if (COMPRAS_FIL.has(r[11])) { compras.val += n(r[7]) - n(r[8]); compras.ipi += n(r[24]); compras.icms += n(r[15]); } }
    } else if (cur) fecha();
    p = q + 1;
  }
  fecha();
  const di = r0[4]; return { tipo: 'fiscal', nome, data, cnpj: r0[7], razao: r0[6], fin: r0[3], comp: `${di.slice(4)}-${di.slice(2, 4)}`, rec: c2(rec), icms: c2(icms), compras: { val: c2(compras.val), ipi: c2(compras.ipi), icms: c2(compras.icms) }, cfops: Object.fromEntries(Object.entries(cfops).map(([k, x]) => [k, { val: c2(x.val), icms: c2(x.icms), ipiSt: c2(x.ipiSt) }])), nDoc, fora: Object.fromEntries(Object.entries(fora).map(([k, v]) => [k, c2(v)])), remessa: /remessa/i.test(nome) };
}
// files: File[] (txt, zip). onProg(feitos, total, nome)
export async function lerFiscalFiliais(files, onProg = () => {}) {
  const out = []; let feitos = 0; const fila = [];
  for (const f of files) fila.push({ nome: f.name, data: new Date(f.lastModified || 0).toISOString().slice(0, 16).replace('T', ' '), ler: async () => new Uint8Array(await f.arrayBuffer()) });
  let total = fila.length;
  while (fila.length) {
    const e = fila.shift(); feitos++;
    const low = e.nome.toLowerCase();
    try {
      if (low.endsWith('.zip')) { const b = await e.ler(); const ents = zipEntradas(b).filter((x) => /\.(txt|zip)$/i.test(x.nome)).map((x) => ({ ...x, nome: e.nome + ' › ' + x.nome })); fila.unshift(...ents); total += ents.length; }
      else if (low.endsWith('.txt')) { const b = await e.ler(); if (b) { const r = lerFiscalTxt(b, e.nome, e.data); if (r) out.push(r); } }
    } catch (err) { console.warn(e.nome, err); }
    onProg(feitos, total, e.nome.split(' › ').pop());
    if (feitos % 4 === 0) await new Promise((ok) => setTimeout(ok, 0));
  }
  return out;
}
// planilha × SPED Fiscal, filial por filial (a planilha manda)
export function conferirFiscal(P, versoes) {
  const doMes = versoes.filter((v) => v.tipo === 'fiscal' && v.comp === P.comp);
  const por = {}; for (const v of doMes) (por[v.cnpj.slice(8)] ||= []).push(v);
  const ok = (v, f) => Math.abs(v.rec - f.B) < 0.005 && Math.abs(v.icms - f.C) < 0.005;
  const filiais = P.filiais.map((f) => {
    const vs = (por[f.suf] || []).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    if (!vs.length) return { rot: f.rot, suf: f.suf, status: f.B || f.H ? 'falta' : 'sem_mov', planilha: { vendas: f.B, icms: f.C } };
    const tr = vs.filter((v) => v.remessa); const ult = (tr.length ? tr : vs).at(-1);
    const base = { rot: f.rot, suf: f.suf, cnpj: ult.cnpj, planilha: { vendas: f.B, icms: f.C }, sped: { vendas: ult.rec, icms: ult.icms, data: ult.data, fin: ult.fin, arq: ult.nome.split(' › ').pop() }, versoes: vs.length, fora: ult.fora };
    if (ok(ult, f)) return { ...base, status: 'bate' };
    const ant = [...vs].reverse().find((v) => ok(v, f));
    if (ant) return { ...base, status: 'anterior', anterior: { data: ant.data }, dif: { vendas: c2(ult.rec - f.B), icms: c2(ult.icms - f.C) } };
    return { ...base, status: 'dif', dif: { vendas: c2(ult.rec - f.B), icms: c2(ult.icms - f.C) } };
  });
  const cont = (s) => filiais.filter((x) => x.status === s).length;
  const ant = filiais.filter((x) => x.status === 'anterior');
  const efeito = ant.reduce((t, x) => { const b = x.dif.vendas - x.dif.icms; return { base: t.base + b, pis: t.pis + b * ALQ.pis, cof: t.cof + b * ALQ.cof }; }, { base: 0, pis: 0, cof: 0 });
  return { filiais, arquivos: versoes.length, fiscais: doMes.length, outrasComp: versoes.filter((v) => v.tipo === 'fiscal' && v.comp !== P.comp).map((v) => ({ nome: v.nome.split(' › ').pop(), comp: v.comp })), contrib: versoes.filter((v) => v.tipo === 'contrib').length,
    n: { bate: cont('bate'), anterior: cont('anterior'), dif: cont('dif'), falta: cont('falta') }, efeito: { base: c2(efeito.base), pis: c2(efeito.pis), cof: c2(efeito.cof) } };
}

// ================================================================== SPED Contribuições consertado (a partir do arquivo do Domínio)
// documentos com CST certo (saída 01, entrada com crédito 50, sem crédito 70, resto 49), créditos sem nota no bloco F,
// e o bloco M fechando EXATAMENTE com a planilha: a diferença entre documentos e planilha vai em ajuste (M110/M220, M510/M620) com a explicação
const v2 = (x) => c2(x).toFixed(2).replace('.', ',');
const a4 = (x) => x.toFixed(4).replace('.', ',');
const CFOP_CRED = new Set(Object.values(GRUPOS_CRED).flat());
const CFOP_VENDA = new Set([...GRUPOS_DEB.venda_ind, ...GRUPOS_DEB.venda_terc]);
const CFOP_DEVCOMP = new Set([...GRUPOS_DEB.dev_comp_ind, ...GRUPOS_DEB.dev_comp_com]);
const natDe = (cf) => (GRUPOS_CRED.comercializacao.includes(cf) ? '01' : GRUPOS_CRED.dev_ind.includes(cf) || GRUPOS_CRED.dev_com.includes(cf) ? '12' : GRUPOS_CRED.fretes.includes(cf) ? '14' : '02');

// o TextDecoder 'latin1' é na verdade windows-1252: volta cada caractere ao byte original
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };
const paraBytes = (l) => (/[^\x00-\xff]/.test(l) ? l.replace(/[^\x00-\xff]/g, (c) => String.fromCharCode(CP1252[c.charCodeAt(0)] ?? 63)) : l);
// texto do Domínio com acento quebrado: UTF-8 dentro do arquivo ISO (Ã + byte) e o caractere SUB (0x1A) no lugar de Ç/Ã
export function limparTexto(l) {
  if (!/[\x00-\x08\x0b\x0c\x0e-\x1f\x80-\xff]/.test(l)) return l;
  return l.replace(/\xC3\x1A(.)?/g, (m, nx, off, str) => (nx === 'O' && str[off - 1] !== 'A' ? 'Ã' : 'Ç') + (nx || ''))
    .replace(/[\xC2\xC3]([\x80-\xBF])/g, (m, b, off, str) => String.fromCharCode(((m.charCodeAt(0) & 0x1f) << 6) | (b.charCodeAt(0) & 0x3f)))
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');
}
// 1ª leitura rápida: município de cada estabelecimento, participantes sem CNPJ/CPF, contas contábeis usadas por estabelecimento e as contas do 0500
async function prepassContrib(file, onProg) {
  const X = { mun: {}, uf: {}, ruins: {}, pf: {}, ctaC175: {}, ctaEnt: {}, ctaSai: {}, contas: new Set(), nomes: {} };
  const conta = (o, est, c) => { if (!c) return; const m = (o[est] ||= {}); m[c] = (m[c] || 0) + 1; };
  let est140 = null, est = null, dir = null, resto = '', lidos = 0; const dec = new TextDecoder('latin1');
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    lidos += value.length; const ls = (resto + dec.decode(value, { stream: true })).split('\n'); resto = ls.pop();
    for (const l of ls) {
      const c1 = l.charCodeAt(1);
      if (c1 === 48) { // |0…
        if (l.startsWith('|0140|')) { const r = l.split('|'); est140 = r[4]; X.mun[r[4]] = r[7]; X.uf[r[4]] = r[5]; }
        else if (l.startsWith('|0150|')) { const r = l.split('|'); if (!r[5] && !r[6]) (X.ruins[est140] ||= new Set()).add(r[2]); else if (!r[5] && r[6]) (X.pf[est140] ||= new Set()).add(r[2]); }
        else if (l.startsWith('|0500|')) { const r = l.split('|'); X.contas.add(r[6]); X.nomes[r[6]] = r[7]; }
      } else if (c1 === 67) { // |C…
        if (l.startsWith('|C010|')) est = l.split('|')[2];
        else if (l.startsWith('|C100|')) dir = l.split('|')[2];
        else if (l.startsWith('|C175|')) conta(X.ctaC175, est, l.split('|')[17]);
        else if (l.startsWith('|C170|')) conta(dir === '0' ? X.ctaEnt : X.ctaSai, est, l.split('|')[37]);
      }
    }
    onProg(lidos / file.size);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  const maior = (m) => (m ? Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] : '') || '';
  X.cta = (tipo, est) => maior((tipo === 'C175' ? X.ctaC175 : tipo === 'ent' ? X.ctaEnt : X.ctaSai)[est]) || maior((tipo === 'ent' ? X.ctaEnt : X.ctaC175)[Object.keys(X.ctaC175)[0]]) || '';
  return X;
}
// conferência rápida antes de consertar: mês e CNPJ do arquivo e se ele tem notas (o arquivo transmitido baixado do ReceitaNetBX vem sem as notas)
export async function cabecalhoContrib(file) {
  const fatia = file.slice(0, Math.min(file.size, 4 * 1024 * 1024));
  const t = new TextDecoder('latin1').decode(await fatia.arrayBuffer());
  const l0 = t.split(/\r?\n/).find((l) => l.startsWith('|0000|')); if (!l0) return null;
  const r = l0.split('|'); const ini = r[6] || ''; const comp = /^\d{8}$/.test(ini) ? `${ini.slice(4, 8)}-${ini.slice(2, 4)}` : '';
  const c001 = (t.match(/\|C001\|(\d)\|/) || [])[1];
  const temNotas = /\|C1(00|75)\|/.test(t);
  return { comp, cnpj: r[9] || '', tipo: r[3] || '0', recibo: r[5] || '', nome: r[8] || '', semNotas: c001 === '1' || (!temNotas && file.size < 2 * 1024 * 1024), tamanho: file.size };
}
// contas contábeis dos créditos sem nota (F100/F120): códigos do plano da empresa; as que não existirem no 0500 entram nele
export const CONTAS_F = [['energia', 'Energia eletrica'], ['aluguel', 'Alugueis de predios (PJ)'], ['aluguel_maq', 'Alugueis de maquinas e equipamentos'], ['servicos', 'Servicos tomados de PJ (insumo)'], ['depreciacao', 'Depreciacao de maquinas e equipamentos'], ['estoque', 'Estoque de abertura']];
export async function consertarContrib(file, P, K, onProg = () => {}, { estoque = 'ajuste', contas = {}, tipo = null, recibo = '', servicos = [], ufPorCnpj = {}, pares = {} } = {}) {
  const X = await prepassContrib(file, (p) => onProg(p * 0.3));
  const onProg2 = onProg; onProg = (p) => onProg2(0.3 + p * 0.7);
  const ctaF = (k) => contas[k]?.cod || '';
  const novas0500 = CONTAS_F.filter(([k]) => contas[k]?.cod && !X.contas.has(contas[k].cod)).map(([k, rot]) => `|0500|0101${P.comp.slice(0, 4)}|${k === 'estoque' ? '01' : '04'}|A|5|${contas[k].cod}|${(contas[k].nome || rot).toUpperCase()}|||`);
  const n = (x) => (x ? Number(x.replace(',', '.')) : 0);
  const raiz = P.cnpj.slice(0, 8);
  // estabelecimentos que a planilha põe no bloco da matriz: a matriz e as indústrias (as parcelas das fórmulas); filiais com compras na planilha também têm crédito
  // pares: filial da planilha (sufixo) → CNPJ dela no arquivo, quando a planilha usa outro número para a loja
  const cnpjDe = (suf) => (pares[suf] && String(pares[suf]).length === 14 ? String(pares[suf]) : raiz + suf);
  const filPorCnpj = Object.fromEntries(P.filiais.map((f) => [cnpjDe(f.suf), f]));
  const kfil = Object.fromEntries(K.fil.map((f) => [f.suf, f]));
  const temCredito = (cnpj) => { const f = filPorCnpj[String(cnpj)]; return cnpj === P.cnpj || !f || (kfil[f.suf]?.H || 0) > 0 || (!f.B && !f.H); };
  // detalhe por estabelecimento, para a conciliação: vendas e compras por CFOP e notas canceladas
  const det = {}; const detE = (e) => (det[e] ||= { v: {}, c: {}, canc: { n: 0, v: 0 } });
  const detAdd = (e, k, cf, bc) => { const o = detE(e)[k]; const x = (o[cf] ||= { n: 0, bc: 0 }); x.n++; x.bc += bc; };
  const R = { deb: { brt: 0, bc: 0, pis: 0, cof: 0 }, cred: {}, docs: 0, linhas: 0, cst: {}, ctaPreenchida: 0, partLimpo: 0, part0150Novos: 0, part0150: 0, mun0150: 0, contasNovas: novas0500.length, semConta: [] };
  const cred = (nat, bc, e = null) => { const c = (R.cred[nat] ||= { bc: 0 }); c.bc += bc; if (e) R.credEst[e] = (R.credEst[e] || 0) + bc; };
  R.debEst = {}; R.credEst = {}; R.c501Est = {}; let c500mod = '';
  const perAtual = P.comp.slice(5, 7) + P.comp.slice(0, 4);
  const chunks = []; let buf = ''; const cont = {}; let blocoN = 0; let total = 0;
  const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[i] = c < 256 ? c : 63; } return u; };
  const put = (l) => { const t = l.slice(1, 5); cont[t] = (cont[t] || 0) + 1; blocoN++; total++; buf += l + '\r\n'; if (buf.length > 1 << 20) { chunks.push(enc(buf)); buf = ''; } };
  const fimBloco = (b) => { put(`|${b}990|${blocoN + 1}|`); blocoN = 0; };
  const abre = (b, vazio) => { blocoN = 0; put(`|${b}001|${vazio ? 1 : 0}|`); };
  // documento em espera (C100 + filhos) para recalcular os totais de PIS/COFINS do C100
  let est = null, doc = null, filhos = []; const est0140 = new Set(); let est140 = null, ult0 = null, dTemFilho = false, pend150 = [];
  const soltaDoc = () => {
    if (!doc) return;
    if (doc[2] === '1' && ['02', '03', '04', '05'].includes(doc[6])) { const c = detE(est).canc; c.n++; c.v += n(doc[12]); }
    let vp = 0, vc = 0;
    const venda = doc[2] === '1' && ['00', '01'].includes(doc[6]);
    // NFC-e sem C175: o PVA exige o consolidado por CFOP; monta a partir do C100 (com ICMS → 5102, sem ICMS → 5405)
    if (doc[5] === '65' && venda && !filhos.some((r) => r[1] === 'C175' || r[1] === 'C170') && n(doc[12]) > 0) { filhos.push(['', 'C175', n(doc[22]) > 0 ? '5102' : '5405', doc[12], v2(n(doc[22])), '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']); R.c175Criado = (R.c175Criado || 0) + 1; }
    // C175 repetido com a mesma chave (CFOP, CST, alíquotas, conta) no mesmo documento: junta numa linha só
    if (filhos.filter((r) => r[1] === 'C175').length > 1) {
      const m = new Map(); const out = [];
      for (const r of filhos) {
        if (r[1] !== 'C175') { out.push(r); continue; }
        const cst = venda && CFOP_VENDA.has(r[2]) ? '01' : '49'; const cta = r[17] || X.cta('C175', est); const key = r[2] + '|' + cst + '|' + cta;
        const j = m.get(key);
        if (j) { j[3] = v2(n(j[3]) + n(r[3])); j[4] = v2(n(j[4]) + n(r[4])); R.c175Junto = (R.c175Junto || 0) + 1; }
        else { const x = r.slice(); x[17] = cta; m.set(key, x); out.push(x); }
      }
      filhos = out;
    }
    const fl = filhos.map((r) => {
      const t = r[1];
      if (t === 'C175') {
        const cf = r[2], opr = n(r[3]), desc = n(r[4]);
        if (doc[2] === '1' && CFOP_VENDA.has(cf) && ['00', '01'].includes(doc[6])) {
          const bc = c2(opr - desc), p = c2(bc * ALQ.pis), c = c2(bc * ALQ.cof); vp += p; vc += c;
          R.deb.brt += opr; R.deb.bc += bc; R.deb.pis += p; R.deb.cof += c; R.cst['01'] = (R.cst['01'] || 0) + 1; R.debEst[est] = (R.debEst[est] || 0) + bc; detAdd(est, 'v', cf, bc);
          return ['', 'C175', cf, r[3], r[4], '01', v2(bc), '1,6500', '', '', v2(p), '01', v2(bc), '7,6000', '', '', v2(c), r[17] || (R.ctaPreenchida++, X.cta('C175', est)), r[18] || '', ''];
        }
        R.cst['49'] = (R.cst['49'] || 0) + 1;
        return ['', 'C175', cf, r[3], r[4], '49', '0,00', '0,0000', '', '', '0,00', '49', '0,00', '0,0000', '', '', '0,00', r[17] || (R.ctaPreenchida++, X.cta('C175', est)), r[18] || '', ''];
      }
      if (t === 'C170') {
        const cf = r[11], bc0 = n(r[7]) - n(r[8]) - n(r[15]); let cst = doc[2] === '1' ? '49' : '70', bc = 0;
        if (doc[2] === '1' && CFOP_VENDA.has(cf) && ['00', '01'].includes(doc[6])) { cst = '01'; bc = c2(bc0); R.deb.brt += n(r[7]); R.deb.bc += bc; R.debEst[est] = (R.debEst[est] || 0) + bc; detAdd(est, 'v', cf, bc); }
        else if (doc[2] === '0' && CFOP_CRED.has(cf) && temCredito(est) && ['00', '01'].includes(doc[6]) && !X.pf[est]?.has(doc[4])) { cst = '50'; bc = c2(bc0); cred(natDe(cf), bc, est); detAdd(est, 'c', cf, bc); }
        const p = cst === '01' || cst === '50' ? c2(bc * ALQ.pis) : 0, c = cst === '01' || cst === '50' ? c2(bc * ALQ.cof) : 0;
        if (cst === '01') { R.deb.pis += p; R.deb.cof += c; vp += p; vc += c; } else if (cst === '50') { vp += p; vc += c; }
        R.cst[cst] = (R.cst[cst] || 0) + 1;
        const al = cst === '01' || cst === '50';
        const s = r.slice(); s[25] = cst; s[26] = v2(bc); s[27] = al ? '1,6500' : '0,0000'; s[28] = ''; s[29] = ''; s[30] = v2(p); s[31] = cst; s[32] = v2(bc); s[33] = al ? '7,6000' : '0,0000'; s[34] = ''; s[35] = ''; s[36] = v2(c); if (!s[37]) { s[37] = X.cta(doc[2] === '0' ? 'ent' : 'sai', est); R.ctaPreenchida++; }
        return s;
      }
      return r;
    });
    const d = doc.slice(); if (d[4] && X.ruins[est]?.has(d[4])) { d[4] = ''; R.partLimpo++; } if (d.length > 27 && fl.some((r) => r[1] === 'C175' || r[1] === 'C170')) { d[26] = v2(vp); d[27] = v2(vc); }
    put(d.join('|')); for (const r of fl) put(r.join('|'));
    R.docs++; doc = null; filhos = [];
  };
  // bloco F: créditos sem nota, da planilha
  // plano do bloco F: cada crédito sem nota com o seu fornecedor (0150 do estabelecimento); sem fornecedor conhecido vira ajuste de crédito
  const DISTRIB = { PB: ['09095183000140', 'ENERGISA PARAIBA - DISTRIBUIDORA DE ENERGIA S.A.', '', '2507507'], PE: ['10835932000108', 'COMPANHIA ENERGETICA DE PERNAMBUCO - CELPE', '', '2611606'] };
  const so = (x) => String(x || '').replace(/\D/g, '');
  const planoF = { porEst: {}, part: {}, semPart: [] };
  const addPart = (est, cnpj, nome, ie, mun) => { const cod = 'APU' + cnpj; ((planoF.part[est] ||= {})[cod]) ||= `|0150|${cod}|${String(nome).toUpperCase().slice(0, 100)}|1058|${cnpj}||${ie || ''}|${mun || X.mun[est] || ''}|||S/N|||`; return cod; };
  const addF = (est, it) => (planoF.porEst[est] ||= []).push(it);
  {
    const cc = P.compCred; const ufDe = (suf) => P.cnpjs.find((c) => c.cnpj.slice(8) === suf)?.uf || ufPorCnpj[raiz + suf] || null; const rotDe = (suf) => P.cnpjs.find((c) => c.cnpj.slice(8) === suf)?.rot;
    const energia = (est, uf, valor, desc) => { const d = DISTRIB[uf]; if (!d) { planoF.semPart.push({ nat: '04', valor, desc }); return; } addF(est, { nat: '04', valor, desc, cta: ctaF('energia'), part: addPart(est, d[0], d[1], d[2], d[3]) }); };
    const aluguel = (est, f, desc) => {
      const ls = P.alugueis.filter((a) => a.filial && a.filial === rotDe(f.suf) && [11, 14].includes(so(a.cnpj).length));
      if (!ls.length) { planoF.semPart.push({ nat: '05', valor: f.O, desc: desc + ' (sem locador na planilha)' }); return; }
      const soma = ls.reduce((t, a) => t + a.valor, 0);
      const partes = Math.abs(soma - f.O) < 0.01 ? ls.map((a) => [a, a.valor]) : [[ls[0], f.O]];
      for (const [a, v] of partes) { const doc = so(a.cnpj); if (doc.length !== 14) { planoF.semPart.push({ nat: '05', valor: v, desc: desc + ' (locador pessoa física)' }); continue; } addF(est, { nat: '05', valor: v, desc, cta: ctaF('aluguel'), part: addPart(est, doc, a.titular || 'LOCADOR', '', '') }); }
    };
    const m = P.cnpj;
    if ((cc.energia?.G || 0) > 0) energia(m, X.uf[m] || 'PB', cc.energia.G, 'Energia eletrica consumida nos estabelecimentos');
    if ((cc.aluguel_maq?.G || 0) > 0) planoF.semPart.push({ nat: '06', valor: cc.aluguel_maq.G, desc: 'Alugueis de maquinas e equipamentos' });
    // serviços de PJ (insumo): um F100 por prestador (das NFS-e tomadas); o que faltar identificar fica em ajuste, com o motivo
    if ((cc.servicos_pj?.G || 0) > 0) {
      let resto = c2(cc.servicos_pj.G);
      for (const sv of servicos || []) { const doc = so(sv.cnpj); const v = c2(Math.min(Number(sv.valor) || 0, resto)); if (doc.length !== 14 || v <= 0) continue; addF(m, { nat: '03', valor: v, desc: 'Servicos utilizados como insumo (NFS-e tomadas)', cta: ctaF('servicos'), part: addPart(m, doc, sv.nome || doc, '', '') }); resto = c2(resto - v); (R.servPJ ||= []).push({ cnpj: doc, nome: sv.nome, valor: v }); }
      if (resto > 0.004) planoF.semPart.push({ nat: '03', valor: resto, desc: servicos?.length ? 'Servicos utilizados como insumo (PJ) sem NFS-e identificada' : 'Servicos utilizados como insumo (PJ)' });
    }
    for (const f of K.fil) {
      if (!(f.O > 0 || f.S > 0)) continue;
      const cnpj = cnpjDe(f.suf); const noArq = X.uf[cnpj] !== undefined; const est = noArq ? cnpj : m; const sufixo = noArq ? '' : ` - filial ${f.rot}`;
      if (f.O > 0) aluguel(est, f, 'Aluguel de predio (pessoa juridica)' + sufixo);
      if (f.S > 0) energia(est, noArq ? X.uf[cnpj] : ufDe(f.suf), f.S, 'Energia eletrica consumida no estabelecimento' + sufixo);
      if (!noArq) (R.foraDo0140 ||= []).push(f.rot);
    }
    R.semPart = planoF.semPart.map((x) => ({ ...x, valor: c2(x.valor) }));
  }
  if ((P.compCred.estoque?.G || 0) > 0) { const bc = c2(P.compCred.estoque.G); R.estoque = { bc, pis: c2(bc * ALQ_EST.pis), cof: c2(bc * ALQ_EST.cof), modo: estoque }; }
  const faltaCta = new Set();
  const blocoF = () => {
    abre('F', false);
    const linhaF100 = (nat, valor, desc, cta = '', part = '') => { const bc = c2(valor), p = c2(bc * ALQ.pis), c = c2(bc * ALQ.cof); cred(nat, bc); put(`|F100|0|${part}||${dataRef}|${v2(valor)}|50|${v2(bc)}|1,6500|${v2(p)}|50|${v2(bc)}|7,6000|${v2(c)}|${nat}|0|${cta}||${desc}|`); };
    const cc = P.compCred;
    const ests = [P.cnpj, ...Object.keys(planoF.porEst).filter((e) => e !== P.cnpj)];
    for (const est of ests) {
      const its = planoF.porEst[est] || []; const temMatriz = est === P.cnpj && ((cc.depreciacao?.G || 0) > 0 || (estoque === 'f150' && (cc.estoque?.G || 0) > 0));
      if (!its.length && !temMatriz) continue;
      put(`|F010|${est}|`);
      let jaNoC = c2(R.c501Est?.[est] || 0);
      for (const it of its) {
        let v = it.valor;
        if (it.nat === '04' && jaNoC > 0 && !/ - filial /.test(it.desc)) { const tira = Math.min(v, jaNoC); v = c2(v - tira); jaNoC = c2(jaNoC - tira); R.energiaSemDup = c2((R.energiaSemDup || 0) + tira); if (v <= 0.004) continue; }
        if (!it.cta) faltaCta.add({ '04': 'energia', '05': 'aluguel', '03': 'servicos' }[it.nat] || 'energia');
        linhaF100(it.nat, v, it.desc, it.cta, it.part);
      }
      if (est === P.cnpj) {
        if ((cc.depreciacao?.G || 0) > 0 && !ctaF('depreciacao')) faltaCta.add('depreciacao');
        if ((cc.estoque?.G || 0) > 0 && estoque === 'f150' && !ctaF('estoque')) faltaCta.add('estoque');
        if ((cc.depreciacao?.G || 0) > 0) { const bc = c2(cc.depreciacao.G); cred('09', bc); put(`|F120|09|03|0|1|${v2(bc)}|0,00|50|${v2(bc)}|1,6500|${v2(bc * ALQ.pis)}|50|${v2(bc)}|7,6000|${v2(bc * ALQ.cof)}|${ctaF('depreciacao')}||Depreciacao de maquinas e equipamentos|`); }
        if ((cc.estoque?.G || 0) > 0 && estoque === 'f150') { const mes = R.estoque.bc, tot = c2(mes * 12); put(`|F150|18|${v2(tot)}|0,00|${v2(tot)}|${v2(mes)}|50|0,6500|${v2(R.estoque.pis)}|50|3,0000|${v2(R.estoque.cof)}|Estoque de abertura (credito presumido em 12 parcelas, art. 12 da Lei 10.833/2003)|${ctaF('estoque') || ''}|`); }
      }
    }
    fimBloco('F');
  };
  const dataRef = (() => { const [a, m] = P.comp.split('-'); const d = new Date(Number(a), Number(m), 0).getDate(); return `${d}${m}${a}`; })();
  // bloco M: fecha com a planilha. As diferenças entre os documentos e a planilha saem por estabelecimento, cada uma com o motivo;
  // onde o usuário escolheu "seguir as notas", o valor do mês passa a ser o dos documentos (sem ajuste).
  const ALQT = { pis: ALQ.pis, cof: ALQ.cof };
  const genM = (linhas, dec = {}) => {
    const out = []; const pm = (l) => out.push(l);
    const devc = { pis: (K.compD.dev_comp_ind?.H || 0) + (K.compD.dev_comp_com?.H || 0), cof: (K.compD.dev_comp_ind?.I || 0) + (K.compD.dev_comp_com?.I || 0) };
    const tgt = (t) => { const deb = c2(K.cons.deb[t] - devc[t]); const rec = c2(K.cons.rec[t]); return { deb, rec, cred: c2(deb - rec) }; };
    const plan = { pis: tgt('pis'), cof: tgt('cof') };
    // efeito das escolhas "seguir as notas"
    const notas = linhas.filter((x) => dec[x.id] === 'notas'), daPlan = linhas.filter((x) => dec[x.id] !== 'notas');
    R.alvo = {}; R.saldoCredor = false;
    for (const t of ['pis', 'cof']) {
      const dDeb = c2(notas.filter((x) => x.tipo === 'vendas').reduce((a, x) => a + c2(x.dif * ALQT[t]), 0));
      const dCred = c2(notas.filter((x) => x.tipo === 'compras').reduce((a, x) => a + c2(x.dif * ALQT[t]), 0));
      const deb = c2(plan[t].deb + dDeb); let rec = c2(plan[t].rec + dDeb - dCred); if (rec < 0) { rec = 0; R.saldoCredor = true; }
      R.alvo[t] = { deb, rec, cred: c2(deb - rec), plan: plan[t].rec };
    }
    const bcCred = c2(Object.values(R.cred).reduce((s0, x) => s0 + x.bc, 0));
    const est = R.estoque || { bc: 0, pis: 0, cof: 0 };
    pm('|M001|0|');
    const desc = (x, oque) => `${x.rot === 'Matriz' ? 'Matriz e industrias' : 'Filial ' + x.rot} (${x.cnpj}): ${oque} conforme planilha de apuracao (documentos ${v2(x.docs)}, planilha ${v2(x.plan)})`;
    const um = (t, rM100, rM105, rM110, rM200, rM205, rM210, rM220, codRec) => {
      const al = ALQT[t], alS = t === 'pis' ? '1,6500' : '7,6000', alE = t === 'pis' ? '0,6500' : '3,0000';
      const A = R.alvo[t];
      const estAj = est.modo === 'f150' ? 0 : est[t] || 0; // estoque como ajuste de crédito (sem F150)
      const spAj = c2((R.semPart || []).reduce((x, it) => x + c2(c2(it.valor) * al), 0)); // créditos sem fornecedor identificado
      const vCred = c2(bcCred * al); const credAlvo101 = c2(A.cred - (est.modo === 'f150' ? est[t] : 0)); const aj = c2(credAlvo101 - vCred - estAj - spAj);
      const devAj = c2(devc[t]); const resAj = c2(aj + devAj);
      // ajustes de crédito: um por estabelecimento que segue a planilha; o resto (fretes, energia, arredondamentos) numa linha com o motivo
      const ajC = daPlan.filter((x) => x.tipo === 'compras').map((x) => ({ v: c2(-x.dif * al), d: desc(x, 'base das compras com credito') })).filter((x) => x.v);
      const restoC = c2(resAj - ajC.reduce((a, x) => a + x.v, 0));
      const itensC = [...(estAj ? [{ v: estAj, d: 'Credito presumido do estoque de abertura (Lei 10.833/2003, art. 12) conforme planilha de apuracao', cod: '05' }] : []),
        ...(spAj ? [{ v: spAj, d: `Creditos sem documento conforme planilha de apuracao (${(R.semPart || []).map((x) => x.desc.split(' (')[0].split(' - ')[0]).filter((v, i2, a2) => a2.indexOf(v) === i2).join('; ').slice(0, 180)})` }] : []),
        ...(devAj ? [{ v: -devAj, d: 'Estorno de credito: devolucoes de compras (CFOP 5201/5202/5411/6201/6202/6411) conforme planilha de apuracao', cod: '06' }] : []),
        ...ajC, ...(restoC ? [{ v: restoC, d: 'Demais diferencas entre os documentos e a planilha de apuracao (fretes, energia e arredondamentos)' }] : [])];
      const acr = c2(itensC.filter((x) => x.v > 0).reduce((a, x) => a + x.v, 0)), red = c2(-itensC.filter((x) => x.v < 0).reduce((a, x) => a + x.v, 0));
      pm(`|${rM100}|101|0|${v2(bcCred)}|${a4(al * 100)}|||${v2(vCred)}|${v2(acr)}|${v2(red)}|0,00|${v2(credAlvo101)}|0|${v2(credAlvo101)}|0,00|`);
      for (const [nat, x] of Object.entries(R.cred).sort()) if (x.bc) pm(`|${rM105}|${nat}|50|${v2(x.bc)}||${v2(x.bc)}|${v2(x.bc)}||||`);
      for (const x of itensC) pm(`|${rM110}|${x.v > 0 ? 1 : 0}|${v2(Math.abs(x.v))}|${x.cod || '05'}||${x.d}|${dataRef}|`);
      if (est[t] && est.modo === 'f150') { pm(`|${rM100}|104|0|${v2(est.bc)}|${alE}|||${v2(est[t])}|0,00|0,00|0,00|${v2(est[t])}|0|${v2(est[t])}|0,00|`); pm(`|${rM105}|18|50|${v2(est.bc)}||${v2(est.bc)}|${v2(est.bc)}||||`); }
      const vApur = c2(R.deb.bc * al); const ajD = c2(A.deb - vApur);
      pm(`|${rM200}|${v2(A.deb)}|${v2(A.cred)}|0,00|${v2(A.rec)}|0,00|0,00|${v2(A.rec)}|0,00|0,00|0,00|0,00|${v2(A.rec)}|`);
      if (A.rec > 0) pm(`|${rM205}|08|${codRec}|${v2(A.rec)}|`);
      const ajV = daPlan.filter((x) => x.tipo === 'vendas').map((x) => ({ v: c2(-x.dif * al), d: desc(x, 'base das vendas') })).filter((x) => x.v);
      const restoV = c2(ajD - ajV.reduce((a, x) => a + x.v, 0));
      const itensV = [...ajV, ...(restoV ? [{ v: restoV, d: 'Demais diferencas da contribuicao conforme planilha de apuracao (outras receitas e arredondamentos)' }] : [])];
      const acrD = c2(itensV.filter((x) => x.v > 0).reduce((a, x) => a + x.v, 0)), redD = c2(-itensV.filter((x) => x.v < 0).reduce((a, x) => a + x.v, 0));
      pm(`|${rM210}|01|${v2(R.deb.brt)}|${v2(R.deb.bc)}|0,00|0,00|${v2(R.deb.bc)}|${alS}|||${v2(vApur)}|${v2(acrD)}|${v2(redD)}|0,00|0,00|${v2(A.deb)}|`);
      for (const x of itensV) pm(`|${rM220}|${x.v > 0 ? 1 : 0}|${v2(Math.abs(x.v))}|05||${x.d}|${dataRef}|`);
      R.ajustes = { ...(R.ajustes || {}), [t]: { credito: aj, devolucoes: c2(-devAj), conferencia: resAj, porEstCred: c2(ajC.reduce((a, x) => a + x.v, 0)), restoCred: restoC, estoque: estAj, semDoc: spAj, contribuicao: ajD, porEstContrib: c2(ajV.reduce((a, x) => a + x.v, 0)), restoContrib: restoV, docsBc: R.deb.bc, docsCred: vCred,
        pctCred: A.cred ? Math.abs(restoC) / A.cred : 0, pctContrib: A.deb ? Math.abs(restoV) / A.deb : 0, linhasEst: ajC.length + ajV.length } };
    };
    um('pis', 'M100', 'M105', 'M110', 'M200', 'M205', 'M210', 'M220', '691201');
    um('cof', 'M500', 'M505', 'M510', 'M600', 'M605', 'M610', 'M620', '585601');
    pm(`|M990|${out.length + 1}|`);
    return out;
  };
  // leitura em partes
  let resto = '', lidos = 0, pular = null, posM = null; const dec = new TextDecoder('latin1');
  const proc = (l0) => {
    if (l0.charCodeAt(0) !== 124) return; R.linhas++;
    const l = limparTexto(paraBytes(l0));
    const r = l.split('|'); const t = r[1]; const b = t[0];
    if (pular) { if (t === pular) pular = null; return; }
    if (novas0500.length && b === '0' && t !== '0500' && (ult0 === '0500' || t === '0600' || t === '0900' || t === '0990')) { for (const x of novas0500.splice(0)) put(x); }
    ult0 = t;
    if (t === 'C175' || t === 'C170' || t === 'C110' || t === 'C120' || t === 'C111') { if (doc) { filhos.push(r); return; } }
    if (doc && t !== 'C175' && t !== 'C170') soltaDoc();
    if (t === '0000' && tipo !== null) { r[3] = tipo === '1' ? '1' : '0'; r[5] = tipo === '1' ? String(recibo || '').trim() : ''; R.tipo = r[3]; R.recibo = r[5]; put(r.join('|')); return; }
    if (t === '0111') return;
    if (t === '0110') { put('|0110|1|1|1||'); return; }
    if (t.endsWith('990') && t !== '9990') { if (t === '0990' || t === 'C990' || t === '1990' || t === 'A990' || t === 'D990' || t === 'I990' || t === 'P990') fimBloco(b); return; }
    if (t === '0001') { blocoN++; total++; cont['0001'] = 1; buf += l + '\r\n'; return; }
    if (t.endsWith('001') && b !== '9' && t.length === 4) { if (b === 'F') { blocoF(); pular = 'F990'; return; } if (b === 'M') { chunks.push(enc(buf)); buf = ''; posM = chunks.length; chunks.push(null); pular = 'M990'; return; } abre(b, r[2] === '1'); return; }
    if (b === '9') return;
    if (b === '0' && pend150.length && !['0145', '0150'].includes(t)) { for (const x of pend150.splice(0)) { put(x); R.part0150Novos++; } }
    if (t === '0140') { est0140.add(r[4]); est140 = r[4]; pend150 = Object.values(planoF.part[r[4]] || {}); }
    if (t === '0150') {
      if (!r[5] && !r[6]) { R.part0150++; return; } // participante genérico sem CNPJ/CPF: sai (as NFC-e não precisam de participante)
      if (!r[8]) { r[8] = X.mun[est140] || '9999999'; R.mun0150++; put(r.join('|')); return; }
    }

    if (t === 'C010') est = r[2];
    if (t === 'C100') { doc = r; filhos = []; return; }
    // contas de energia, água e gás (C500): conta contábil obrigatória nos C501/C505; o crédito do C501 entra na base do M105/M505
    if (t === 'C500') c500mod = r[3];
    if (t === 'C501' || t === 'C505') {
      if (!r[8]) { r[8] = (['06', '66'].includes(c500mod) && ctaF('energia')) || X.cta('ent', est) || ''; if (r[8]) R.ctaPreenchida++; }
      const cst = Number(r[2]);
      if (t === 'C501' && cst >= 50 && cst <= 56 && n(r[5]) > 0) { cred(r[4] || '04', n(r[5])); R.c501Est[est] = c2((R.c501Est[est] || 0) + n(r[5])); }
      put(r.join('|')); return;
    }
    // saldo de crédito de períodos anteriores (1100/1500): a apuração segue a planilha e não usa esse saldo; ele passa inteiro para os próximos meses
    if ((t === '1100' || t === '1500') && r[2] !== perAtual && n(r[13]) > 0) {
      const usado = n(r[13]); r[18] = v2(n(r[18]) + usado); r[13] = '0,00';
      (R.saldoAnt ||= {})[t === '1100' ? 'pis' : 'cof'] = { usado: c2(usado), saldo: c2(n(r[18])), per: r[2] };
      put(r.join('|')); return;
    }
    // CT-e de frete na compra (D100 de entrada) sem D101/D105: crédito sobre o frete, sem o ICMS (registros filhos obrigatórios)
    if (t === 'D101' || t === 'D105') { if (dTemFilho) return; }
    if (t === 'D100') {
      put(l); dTemFilho = false;
      if (r[2] === '0' && ['00', '01'].includes(r[6])) {
        const bc = c2(n(r[18]) - n(r[20])), p = c2(bc * ALQ.pis), c = c2(bc * ALQ.cof); cred('03', bc); R.fretes = c2((R.fretes || 0) + bc);
        put(`|D101|2|${r[18]}|50|03|${v2(bc)}|1,6500|${v2(p)}|${r[23] || ''}|`); put(`|D105|2|${r[18]}|50|03|${v2(bc)}|7,6000|${v2(c)}|${r[23] || ''}|`); dTemFilho = true;
      }
      return;
    }
    put(l);
  };
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    lidos += value.length; const s = resto + dec.decode(value, { stream: true }); const ls = s.split('\n'); resto = ls.pop();
    for (const l of ls) proc(l.replace(/\r$/, ''));
    onProg(lidos / file.size);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  if (resto) proc(resto.replace(/\r$/, ''));
  soltaDoc();
  chunks.push(enc(buf)); buf = '';
  if (posM === null) throw new Error('O arquivo não tem o bloco M (apuração).');
  const contBase = { ...cont }, totalBase = total;
  R.deb.brt = c2(R.deb.brt); R.deb.bc = c2(R.deb.bc);
  for (const x of Object.values(R.cred)) x.bc = c2(x.bc);
  R.semConta = CONTAS_F.filter(([k]) => faltaCta.has(k)).map(([, rot]) => rot);
  R.semNoArquivo = P.filiais.filter((f) => X.uf[cnpjDe(f.suf)] === undefined && ((f.B || 0) > 0 || (f.H || 0) > 0)).map((f) => f.rot);
  R.periodo = X.periodo || null;
  R.det = det; R.pares = { ...pares };
  // conciliação por estabelecimento: documentos do arquivo × planilha (a matriz junto com as indústrias que a planilha soma nela)
  const conciliar = ({ naMatriz = [] } = {}) => {
    const naM = new Set([P.cnpj, ...naMatriz]);
    const docsV = (e) => c2(R.debEst[e] || 0), docsC = (e) => c2(R.credEst[e] || 0);
    const linhas = [];
    const add = (rot, cnpj, tipo, docs, plan, extra = {}) => { const dif = c2(docs - plan); if (Math.abs(dif) > 1) linhas.push({ id: `${cnpj}|${tipo}`, rot, cnpj, tipo, docs, plan, dif, efeito: { pis: c2(dif * ALQ.pis), cof: c2(dif * ALQ.cof) }, ...extra }); };
    // matriz: vendas e compras por CFOP do bloco da matriz da planilha
    const cd = K.compD, cc = K.comp; const g = (o, ks) => c2(ks.reduce((a, k) => a + (o[k]?.G || 0), 0));
    const mV = [...naM].reduce((a, e) => a + docsV(e), 0), mC = [...naM].reduce((a, e) => a + docsC(e), 0) + (R.fretes || 0);
    add('Matriz', P.cnpj, 'vendas', c2(mV), g(cd, ['venda_ind', 'venda_terc']), { grupo: [...naM] });
    add('Matriz', P.cnpj, 'compras', c2(mC), g(cc, ['industrializacao', 'comercializacao', 'insumos', 'fretes', 'dev_ind', 'dev_com']), { grupo: [...naM] });
    const naPlan = new Set();
    for (const f of K.fil) {
      const e = cnpjDe(f.suf); naPlan.add(e); if (naM.has(e)) continue;
      const noArq = X.uf[e] !== undefined;
      add(f.rot, e, 'vendas', docsV(e), c2(f.D || 0), { noArq, par: pares[f.suf] ? f.suf : null });
      add(f.rot, e, 'compras', docsC(e), c2(f.K || 0), { noArq, par: pares[f.suf] ? f.suf : null });
    }
    // estabelecimentos do arquivo que a planilha não tem
    for (const e of Object.keys(X.uf)) {
      if (naM.has(e) || naPlan.has(e)) continue;
      const rot = e.slice(8, 12) + '-' + e.slice(12); add(rot, e, 'vendas', docsV(e), 0, { foraPlan: true }); add(rot, e, 'compras', docsC(e), 0, { foraPlan: true });
    }
    linhas.sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    // sugestões: lojas da planilha sem notas no arquivo × lojas do arquivo fora da planilha (pelo valor mais próximo); indústrias: só compras, sem vendas na planilha
    const semArq = K.fil.filter((f) => X.uf[cnpjDe(f.suf)] === undefined && ((f.D || 0) > 0 || (f.K || 0) > 0)).map((f) => ({ suf: f.suf, rot: f.rot, vendas: c2(f.D || 0), compras: c2(f.K || 0) }));
    const soArq = Object.keys(X.uf).filter((e) => !naPlan.has(e) && e !== P.cnpj && (docsV(e) > 0 || docsC(e) > 0)).map((e) => ({ cnpj: e, rot: e.slice(8, 12) + '-' + e.slice(12), vendas: docsV(e), compras: docsC(e) }));
    const zerados = K.fil.filter((f) => X.uf[cnpjDe(f.suf)] !== undefined && !(f.D > 0) && !(f.K > 0)).map((f) => cnpjDe(f.suf)).filter((e) => !naM.has(e) && docsC(e) > 2 * docsV(e) && docsC(e) > 10000);
    const indSug = [...zerados, ...soArq.filter((x) => x.compras > 2 * x.vendas && x.compras > 10000).map((x) => x.cnpj)];
    return { linhas, semArq, soArq, indSug: [...new Set(indSug)], naMatriz: [...naM].filter((e) => e !== P.cnpj) };
  };
  const ord = (a) => ({ '0': 0, A: 1, C: 2, D: 3, F: 4, I: 5, M: 6, P: 7, 1: 8, 9: 9 }[a[0]] ?? 9);
  // monta o arquivo final com as escolhas (só o bloco M e o bloco 9 mudam; o resto do arquivo fica pronto)
  const montar = ({ naMatriz = [], decisoes = {} } = {}) => {
    const conc = conciliar({ naMatriz });
    const mL = genM(conc.linhas, decisoes);
    const cont2 = { ...contBase }; for (const l of mL) { const t = l.slice(1, 5); cont2[t] = (cont2[t] || 0) + 1; }
    const b9 = ['|9001|0|']; cont2['9001'] = 1;
    const regs = Object.keys(cont2); const n9 = regs.length + 3;
    for (const k of regs.sort((a, b) => ord(a) - ord(b) || a.localeCompare(b))) b9.push(`|9900|${k}|${cont2[k]}|`);
    b9.push(`|9900|9900|${n9}|`, '|9900|9990|1|', '|9900|9999|1|');
    b9.push(`|9990|${b9.length + 2}|`); b9.push(`|9999|${totalBase + mL.length + b9.length + 1}|`);
    const partes = chunks.map((c, i) => (i === posM ? enc(mL.join('\r\n') + '\r\n') : c));
    partes.push(enc(b9.join('\r\n') + '\r\n'));
    // conferência por estabelecimento (compatível com a tela antiga)
    R.difEst = conc.linhas.map((x) => ({ rot: x.rot, cnpj: x.cnpj, tipo: x.tipo, docs: x.docs, plan: x.plan, dif: x.dif }));
    R.concil = { n: conc.linhas.length, notas: conc.linhas.filter((x) => decisoes[x.id] === 'notas').length };
    R.limite = 0.01; R.acimaLimite = ['pis', 'cof'].some((t) => (R.ajustes?.[t]?.pctCred || 0) > R.limite || (R.ajustes?.[t]?.pctContrib || 0) > R.limite);
    return { blob: new Blob(partes, { type: 'text/plain' }), resumo: R };
  };
  const pronto = montar();
  return { ...pronto, conciliar, montar };
}

// ================================================================== modelo da planilha (vazio ou preenchido pelos SPED Fiscal das filiais)
// mesmo layout que o apura. lê; fórmulas certas em todas as linhas (cada filial usa só a própria linha)
const NOME_CFOP = { 1101: 'Compra para industrialização', 1401: 'Compra para industrialização (ST)', 2101: 'Compra para industrialização', 2401: 'Compra para industrialização (ST)', 1102: 'Compra para comercialização', 1403: 'Compra para comercialização (ST)', 2102: 'Compra para comercialização', 2403: 'Compra para comercialização (ST)', 1407: 'Compra de material de uso e consumo (ST)', 1556: 'Compra de material de uso e consumo', 2407: 'Compra de material de uso e consumo (ST)', 2556: 'Compra de material de uso e consumo', 1352: 'Aquisição de serviço de transporte (industrialização)', 1353: 'Aquisição de serviço de transporte (comercialização)', 2352: 'Aquisição de serviço de transporte (industrialização)', 2353: 'Aquisição de serviço de transporte (comercialização)', 1201: 'Devolução de venda de produção do estabelecimento', 1410: 'Devolução de venda de produção do estabelecimento (ST)', 2201: 'Devolução de venda de produção do estabelecimento', 2410: 'Devolução de venda de produção do estabelecimento (ST)', 1202: 'Devolução de venda de mercadoria adquirida de terceiros', 1411: 'Devolução de venda de mercadoria adquirida de terceiros (ST)', 2202: 'Devolução de venda de mercadoria adquirida de terceiros', 2411: 'Devolução de venda de mercadoria adquirida de terceiros (ST)', 5101: 'Venda de produção do estabelecimento', 5401: 'Venda de produção do estabelecimento (ST)', 6101: 'Venda de produção do estabelecimento', 6401: 'Venda de produção do estabelecimento (ST)', 5102: 'Venda de mercadoria adquirida de terceiros', 5403: 'Venda de mercadoria adquirida de terceiros (ST)', 5405: 'Venda de mercadoria adquirida de terceiros (ST)', 6102: 'Venda de mercadoria adquirida de terceiros', 6403: 'Venda de mercadoria adquirida de terceiros (ST)', 5201: 'Devolução de compra para industrialização', 5410: 'Devolução de compra para industrialização (ST)', 6201: 'Devolução de compra para industrialização', 6410: 'Devolução de compra para industrialização (ST)', 5202: 'Devolução de compra para comercialização', 5411: 'Devolução de compra para comercialização (ST)', 6202: 'Devolução de compra para comercialização', 6411: 'Devolução de compra para comercialização (ST)', 5927: 'Baixa de estoque (perda, roubo ou deterioração)' };
const ROT_CRED = { industrializacao: 'Aquisição para industrialização', comercializacao: 'Aquisição para comercialização', insumos: 'Insumos (material de uso e consumo)', fretes: 'Fretes sobre compras', energia: 'Aquisição de Energia Elétrica', dev_ind: 'Devolução de vendas de produção própria', dev_com: 'Devolução de vendas de mercadorias de terceiros', aluguel_maq: 'Aluguel de máquinas e equipamentos', servicos_pj: 'Serviços tomados de pessoa jurídica', depreciacao: 'Depreciação do ativo imobilizado', estoque: 'Estoque de abertura' };
const ROT_DEB = { venda_ind: 'Venda de produção (industrialização)', venda_terc: 'Venda de mercadorias adquiridas de terceiros', dev_comp_ind: 'Devolução de compras para industrialização', dev_comp_com: 'Devolução de compras para comercialização', baixa: 'Baixa de estoque ou perda', financeiras: 'Receitas financeiras' };
const ORD_CRED = ['industrializacao', 'comercializacao', 'insumos', 'fretes', 'energia', 'dev_ind', 'dev_com', 'aluguel_maq', 'servicos_pj', 'depreciacao', 'estoque'];
const ORD_DEB = ['venda_ind', 'venda_terc', 'dev_comp_ind', 'dev_comp_com', 'baixa', 'financeiras'];
const MANUAL_CRED = { energia: ALQ, aluguel_maq: ALQ, servicos_pj: ALQ, depreciacao: ALQ, estoque: ALQ_EST };
const REPETE_CRED = new Set(['aluguel_maq', 'depreciacao', 'estoque']); // valores fixos repetem; energia e serviços ficam em branco
const rotFil = (suf) => `${suf.slice(0, 4)}-${suf.slice(4)}`;
// dígitos verificadores do CNPJ (aceita também o CNPJ alfanumérico): raiz (8) + filial (4) + DV (2)
const valCnpj = (c) => c.charCodeAt(0) - 48;
function dvCnpj(base12) {
  const calc = (b, pesos) => { let t = 0; for (let i = 0; i < b.length; i++) t += valCnpj(b[i]) * pesos[i]; const r = t % 11; return r < 2 ? 0 : 11 - r; };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; const d1 = calc(base12, p1); const d2 = calc(base12 + d1, [6, ...p1]);
  return `${d1}${d2}`;
}
export function sufValido(raiz, suf) {
  const r = String(raiz || '').toUpperCase(); const s = String(suf || '').toUpperCase();
  if (!/^[0-9A-Z]{8}$/.test(r) || !/^[0-9A-Z]{4}\d{2}$/.test(s)) return false;
  return dvCnpj(r + s.slice(0, 4)) === s.slice(4);
}

// emp {razao, cnpj}; comp 'AAAA-MM'; P = planilha do mês anterior (modelo) ou null; filiais [{ suf }] do cadastro;
// versoes = lerFiscalFiliais(...) ou null (modelo vazio); alter = { suf: novo valor do aluguel }
// Modelo vazio: genérico, sem nenhum dado de empresa. Planilha preenchida: dados da própria empresa.
// Layout 2 (padrão apura.): CFOP e descrição em colunas separadas, colunas de valor lado a lado, sem colunas vazias.
export function gerarModeloPC({ emp, comp, P = null, filiais = [], versoes = null, alter = {}, modelo = false, energia = null }) {
  const [ano, mes] = comp.split('-'); const raiz = String(emp?.cnpj || '').slice(0, 8); const vazio = !versoes;
  // faturas de energia (opcional): valor por estabelecimento; a da matriz vai na linha de energia dos créditos
  const msufE = String(emp?.cnpj || '').slice(8); const enSuf = (!vazio && energia?.porSuf) || {};
  const resEn = { comEnergia: [], matriz: 0, outroMes: [], soltas: energia?.soltas || [], ilegiveis: energia?.ilegiveis || [], lidas: energia?.lidas || 0, usou: !!energia && !vazio };
  const M = new Map(); const set = (ref, c) => M.set(ref, c); const r2 = (x) => Math.round(x * 100) / 100;
  const mg = []; const alt = {};
  const fmtCnpj = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  // cabeçalho: logo e, logo abaixo, os campos da empresa (as duas linhas ficam fixas); depois o título e o aviso
  alt[1] = 52; alt[2] = 24; alt[3] = 10; alt[4] = 24; alt[5] = 30; alt[6] = 12;
  const semEmp = vazio && !modelo;
  set('A2', { v: 'Empresa', s: 'rot' }); set('B2', { v: semEmp ? '' : emp.razao, s: 'campo' });
  set('C2', { v: 'CNPJ', s: 'rot' }); set('D2', { v: semEmp ? '' : fmtCnpj(emp.cnpj), s: 'campo' }); set('E2', { v: '', s: 'campo' }); mg.push('D2:E2');
  set('F2', { v: 'Competência', s: 'rot' }); set('G2', { v: `${mes}/${ano}`, s: 'campo' }); set('H2', { v: '', s: 'campo' }); mg.push('G2:H2');
  set('A4', { v: 'Apuração do PIS e da COFINS · regime não cumulativo', s: 'h1' }); mg.push('A4:J4');
  set('A5', { v: 'Preencha só as células amarelas: as demais são calculadas. Para incluir algo que não está no modelo, peça pelo apura. em “Falar com o suporte” e anexe esta planilha.', s: 'nota' }); mg.push('A5:J5');
  let r = 7;
  const secao = (t) => { set('A' + r, { v: t, s: 'sec' }); for (const c of 'BCDEFGHIJ') set(c + r, { v: '', s: 'sec' }); mg.push(`A${r}:J${r}`); alt[r] = 22; r++; };
  const linhasCfop = (titulo, lista, totRot) => {
    secao(titulo);
    [['A', 'CFOP'], ['B', 'Descrição'], ['C', 'Valor total'], ['D', 'IPI / ICMS ST'], ['E', 'ICMS'], ['F', 'Base PIS e COFINS'], ['G', 'Alíq. PIS'], ['H', 'PIS'], ['I', 'Alíq. COFINS'], ['J', 'COFINS']].forEach(([c, t]) => set(c + r, { v: t, s: 'th' })); alt[r] = 30; r++;
    const ini = r; const rows = {};
    for (const { cfop, nome } of lista) {
      set('A' + r, { v: Number(cfop), s: 'cod' }); set('B' + r, { v: nome, s: 'td' }); ['C', 'D', 'E'].forEach((c) => set(c + r, { v: '', s: 'in' }));
      set('F' + r, { f: `C${r}-D${r}-E${r}`, v: 0, s: 'calc' }); set('G' + r, { v: ALQ.pis, s: 'pctc' }); set('H' + r, { f: `F${r}*G${r}`, v: 0, s: 'calc' }); set('I' + r, { v: ALQ.cof, s: 'pctc' }); set('J' + r, { f: `F${r}*I${r}`, v: 0, s: 'calc' });
      alt[r] = 18; rows[cfop] = r; r++;
    }
    set('A' + r, { v: totRot, s: 'totr' }); set('B' + r, { v: '', s: 'totr' }); mg.push(`A${r}:B${r}`);
    ['C', 'D', 'E', 'F', 'H', 'J'].forEach((c) => set(c + r, { f: `SUM(${c}${ini}:${c}${r - 1})`, v: 0, s: 'totv' })); ['G', 'I'].forEach((c) => set(c + r, { v: '', s: 'totr' })); alt[r] = 20; r += 2;
    return rows;
  };
  const lista = (tpl, grupos) => { const vis = new Set(); const out = []; for (const l of tpl || []) if (!vis.has(l.cfop)) { vis.add(l.cfop); out.push({ cfop: l.cfop, nome: NOME_CFOP[l.cfop] || l.nome || '' }); } for (const c of Object.values(grupos).flat()) if (!vis.has(c)) { vis.add(c); out.push({ cfop: c, nome: NOME_CFOP[c] || '' }); } return out.sort((a, b) => String(a.cfop).localeCompare(String(b.cfop))); };
  // modelo vazio: lista padrão de CFOPs (não repete nada da planilha anterior)
  const rowsC = linhasCfop('Crédito de PIS-COFINS sobre compras', lista(vazio ? null : P?.cred, GRUPOS_CRED), 'Total dos créditos sobre compras');
  const rowsD = linhasCfop('Débitos de PIS-COFINS sobre vendas', lista(vazio ? null : P?.deb, GRUPOS_DEB), 'Total dos débitos sobre vendas');
  // matriz: valores por CFOP do SPED Fiscal da própria matriz (C190: valor da operação, IPI + ICMS ST, ICMS)
  const res0 = { matriz: false, cfopsFora: [] };
  if (versoes && emp) {
    const vm = versoes.filter((x) => x.tipo === 'fiscal' && x.comp === comp && String(x.cnpj) === String(emp.cnpj));
    if (vm.length) {
      const s2 = [...vm].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)); const tr = s2.filter((x) => x.remessa); const um = (tr.length ? tr : s2).at(-1);
      res0.matriz = true;
      for (const [cf, x] of Object.entries(um.cfops || {})) {
        const row = rowsC[cf] || rowsD[cf];
        if (!row) { if (/^[1256]/.test(cf) && Math.abs(x.val) > 0.005) res0.cfopsFora.push(cf); continue; }
        set('C' + row, { v: x.val, s: 'in' }); set('D' + row, { v: x.ipiSt, s: 'in' }); set('E' + row, { v: x.icms, s: 'in' });
      }
    }
  }
  // composição: base (F), PIS (H) e COFINS (J), alinhados com as colunas de cima
  const comp_ = (titulo, ordem, rot, grupos, tpl, totRot, manuais, rowsX) => {
    secao(titulo);
    set('A' + r, { v: 'Linha', s: 'th' }); ['B', 'C', 'D', 'E'].forEach((c) => set(c + r, { v: '', s: 'th' })); mg.push(`A${r}:E${r}`);
    [['F', 'Base'], ['G', ''], ['H', 'PIS'], ['I', ''], ['J', 'COFINS']].forEach(([c, t]) => set(c + r, { v: t, s: 'th' })); alt[r] = 22; r++; const ini = r;
    for (const k of ordem) {
      set('A' + r, { v: rot[k], s: 'td' }); ['B', 'C', 'D', 'E', 'G', 'I'].forEach((c) => set(c + r, { v: '', s: 'td' })); mg.push(`A${r}:E${r}`);
      const cf = (grupos[k] || []).filter((c) => rowsX[c]);
      if (manuais[k]) {
        let val = !vazio && REPETE_CRED.has(k) ? Number(tpl?.[k]?.G || 0) : '';
        if (k === 'energia' && enSuf[msufE]?.valor > 0) { val = enSuf[msufE].valor; resEn.matriz = val; if (enSuf[msufE].outroMes.length) resEn.outroMes.push(`Matriz (${enSuf[msufE].outroMes.join(', ')})`); }
        set('F' + r, { v: val, s: 'in' }); const g = Number(val) || 0;
        set('H' + r, { f: `F${r}*${manuais[k].pis}`, v: r2(g * manuais[k].pis), s: 'calc' }); set('J' + r, { f: `F${r}*${manuais[k].cof}`, v: r2(g * manuais[k].cof), s: 'calc' });
        set('G' + r, { v: manuais[k].pis, s: 'pctc' }); set('I' + r, { v: manuais[k].cof, s: 'pctc' });
      } else if (cf.length) {
        set('F' + r, { f: cf.map((c) => `F${rowsX[c]}`).join('+'), v: 0, s: 'calc' }); set('H' + r, { f: cf.map((c) => `H${rowsX[c]}`).join('+'), v: 0, s: 'calc' }); set('J' + r, { f: cf.map((c) => `J${rowsX[c]}`).join('+'), v: 0, s: 'calc' });
      } else { ['F', 'H', 'J'].forEach((c) => set(c + r, { v: '', s: 'in' })); }
      alt[r] = 18; r++;
    }
    set('A' + r, { v: totRot, s: 'totr' }); ['B', 'C', 'D', 'E', 'G', 'I'].forEach((c) => set(c + r, { v: '', s: 'totr' })); mg.push(`A${r}:E${r}`);
    ['F', 'H', 'J'].forEach((c) => set(c + r, { f: `SUM(${c}${ini}:${c}${r - 1})`, v: 0, s: 'totv' })); alt[r] = 20; const tot = r; r += 2;
    return tot;
  };
  const totCred = comp_('Composição dos créditos de PIS e COFINS', ORD_CRED, ROT_CRED, GRUPOS_CRED, P?.compCred, 'Total dos créditos de PIS e COFINS', MANUAL_CRED, rowsC);
  const totDeb = comp_('Composição dos débitos de PIS e COFINS', ORD_DEB, ROT_DEB, GRUPOS_DEB, P?.compDeb, 'Total dos débitos de PIS e COFINS', { financeiras: ALQ_FIN }, rowsD);
  // ---- FILIAIS (uma linha por filial; grupos com cores: vendas, compras, aluguel e energia)
  const F = new Map(); const fs = (ref, c) => F.set(ref, c);
  const CABF = [['A', 'Filial', 'th'], ['B', 'Vendas', 'thv'], ['C', 'ICMS das vendas', 'thv'], ['D', 'Base das vendas', 'thv'], ['E', 'PIS sobre vendas', 'thv'], ['F', 'COFINS sobre vendas', 'thv'],
    ['G', 'Compras', 'thc'], ['H', 'IPI das compras', 'thc'], ['I', 'ICMS das compras', 'thc'], ['J', 'Base das compras', 'thc'], ['K', 'PIS sobre compras', 'thc'], ['L', 'COFINS sobre compras', 'thc'],
    ['M', 'Aluguel PJ', 'tha'], ['N', 'PIS sobre aluguel', 'tha'], ['O', 'COFINS sobre aluguel', 'tha'], ['P', 'Energia', 'the'], ['Q', 'PIS sobre energia', 'the'], ['R', 'COFINS sobre energia', 'the'], ['S', 'Observação', 'th']];
  CABF.forEach(([c, t, st]) => fs(c + '1', { v: t, s: st }));
  const tplF = Object.fromEntries((P?.filiais || []).map((x) => [x.suf, x]));
  // SPED Fiscal: o último transmitido de cada filial no mês
  const porSuf = {};
  if (versoes) for (const v of versoes.filter((x) => x.tipo === 'fiscal' && x.comp === comp && x.cnpj.slice(0, 8) === raiz)) (porSuf[v.cnpj.slice(8)] ||= []).push(v);
  // filiais: as da planilha anterior, as do cadastro e as que vieram nos arquivos (mesmo sem cadastro)
  const sufs = vazio ? [] : [...new Set([...(P?.filiais || []).map((x) => x.suf), ...filiais.map((x) => x.suf), ...Object.keys(porSuf), ...Object.keys(enSuf)])].filter((x) => x && x !== String(emp.cnpj).slice(8)).sort();
  const ultimo = (l) => { const s2 = [...l].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)); const tr = s2.filter((v) => v.remessa); return (tr.length ? tr : s2).at(-1); };
  const res = { preenchidas: [], faltam: [], conferir: [], aluguelAlterado: [], numeroErrado: [], energiaEmBranco: 0, ...res0 };
  const n0 = (x) => Number(x) || 0;
  const linhaFil = (fr, rot, B, C, H, I, J, O, obs, EN = '') => {
    fs('A' + fr, rot === null ? { v: '', s: 'intxt' } : { v: rot, s: 'tdc' }); fs('B' + fr, { v: B, s: 'in' }); fs('C' + fr, { v: C, s: 'in' });
    const D = n0(B) - n0(C); fs('D' + fr, { f: `B${fr}-C${fr}`, v: r2(D), s: 'calc' }); fs('E' + fr, { f: `D${fr}*1.65%`, v: r2(D * ALQ.pis), s: 'calc' }); fs('F' + fr, { f: `D${fr}*7.6%`, v: r2(D * ALQ.cof), s: 'calc' });
    fs('G' + fr, { v: H, s: 'in' }); fs('H' + fr, { v: I, s: 'in' }); fs('I' + fr, { v: J, s: 'in' });
    const K = n0(H) - n0(I) - n0(J); fs('J' + fr, { f: `G${fr}-H${fr}-I${fr}`, v: r2(K), s: 'calc' }); fs('K' + fr, { f: `J${fr}*1.65%`, v: r2(K * ALQ.pis), s: 'calc' }); fs('L' + fr, { f: `J${fr}*7.6%`, v: r2(K * ALQ.cof), s: 'calc' });
    fs('M' + fr, { v: O, s: 'in' }); fs('N' + fr, { f: `M${fr}*1.65%`, v: r2(n0(O) * ALQ.pis), s: 'calc' }); fs('O' + fr, { f: `M${fr}*7.6%`, v: r2(n0(O) * ALQ.cof), s: 'calc' });
    fs('P' + fr, { v: EN, s: 'in' }); fs('Q' + fr, { f: `P${fr}*1.65%`, v: r2(n0(EN) * ALQ.pis), s: 'calc' }); fs('R' + fr, { f: `P${fr}*7.6%`, v: r2(n0(EN) * ALQ.cof), s: 'calc' });
    fs('S' + fr, { v: obs || '', s: rot === null ? 'intxt' : 'obs' });
  };
  let fr = 2;
  // número da filial: confere o dígito do CNPJ (raiz + filial); se não fechar, avisa e sugere a filial parecida
  const conhecidos = [...new Set([...filiais.map((x) => x.suf), ...Object.keys(porSuf), ...sufs])].filter((x) => sufValido(raiz, x));
  const sem0 = (x) => String(x || '').replace(/\D/g, '').replace(/^0+/, '');
  for (const suf of sufs) {
    const t = tplF[suf]; const rot = rotFil(suf); const v = porSuf[suf] ? ultimo(porSuf[suf]) : null;
    let B = '', C = '', H = '', I = '', J = '', obs = '';
    let aviso = '';
    if (raiz.length === 8 && !sufValido(raiz, suf)) {
      const lido = t?.rot || rot; const dig = sem0(lido);
      const parecidas = dig.length >= 2 ? conhecidos.filter((x) => x !== suf && (sem0(x).startsWith(dig) || dig.startsWith(sem0(x)))) : [];
      aviso = `Confira o número: “${lido}” não fecha com o dígito do CNPJ${parecidas.length === 1 ? `; talvez seja a filial ${rotFil(parecidas[0])}` : ''}.`;
      res.numeroErrado.push(parecidas.length === 1 ? `${lido} (talvez ${rotFil(parecidas[0])})` : lido);
    }
    if (t && !t.B && !t.H && !t.C && v && (v.rec || v.compras.val)) { B = 0; C = 0; H = 0; I = 0; J = 0; obs = `Conferir: o SPED Fiscal tem vendas de ${brl(v.rec)} e compras de ${brl(v.compras.val)}, e a linha estava zerada no mês anterior.`; res.conferir.push(rot); }
    else if (v) { B = v.rec; C = v.icms; H = v.compras.val; I = v.compras.ipi; J = v.compras.icms; res.preenchidas.push(rot); }
    else if (!modelo) { obs = 'Falta o SPED Fiscal desta filial.'; res.faltam.push(rot); }
    if (aviso) obs = obs ? `${aviso} ${obs}` : aviso;
    const O = alter[suf] != null && alter[suf] !== '' ? Number(alter[suf]) : Number(t?.O || 0);
    if (alter[suf] != null && alter[suf] !== '' && Number(alter[suf]) !== Number(t?.O || 0)) res.aluguelAlterado.push(rot);
    const en = enSuf[suf]; let EN = '';
    if (en?.valor > 0) {
      EN = en.valor; resEn.comEnergia.push(rot);
      if (en.n > 1) obs = obs ? `${obs} Energia: soma de ${en.n} faturas.` : `Energia: soma de ${en.n} faturas.`;
      if (en.outroMes.length) { const t = `Confira o mês da fatura de energia (referência ${en.outroMes.join(', ')}).`; obs = obs ? `${obs} ${t}` : t; resEn.outroMes.push(`${rot} (${en.outroMes.join(', ')})`); }
    }
    linhaFil(fr, rot, B, C, H, I, J, O, obs, EN); fr++;
  }
  // modelo vazio: linhas em branco prontas para cada filial (código da filial: 0061-02)
  if (vazio) for (let k = 0; k < 200; k++) { linhaFil(fr, null, '', '', '', '', '', '', ''); fr++; }
  res.energiaEmBranco = sufs.length - resEn.comEnergia.length; res.energia = resEn;
  const filTot = fr;
  fs('A' + fr, { v: 'Total', s: 'totr' }); fs('S' + fr, { v: '', s: 'totr' });
  'BCDEFGHIJKLMNOPQR'.split('').forEach((c) => { let t = 0; for (let x = 2; x < fr; x++) t += Number(F.get(c + x)?.v) || 0; fs(c + fr, { f: `SUM(${c}2:${c}${fr - 1})`, v: r2(t), s: 'totv' }); });
  // ---- apuração (matriz, filiais e consolidação), com PIS e COFINS nas mesmas colunas de cima
  const V = (ref) => Number(F.get(ref)?.v) || 0;
  secao('Apuração');
  const linhaAp = (rot, fP, vP, fC, vC, st = 'td') => { set('A' + r, { v: rot, s: st }); ['B', 'C', 'D', 'E', 'F', 'G', 'I'].forEach((c) => set(c + r, { v: '', s: st })); mg.push(`A${r}:G${r}`); if (fP != null) set('H' + r, { f: fP, v: vP, s: 'calc' }); else set('H' + r, { v: '', s: st }); if (fC != null) set('J' + r, { f: fC, v: vC, s: 'calc' }); else set('J' + r, { v: '', s: st }); alt[r] = 18; return r++; };
  set('A' + r, { v: '', s: 'th' }); ['B', 'C', 'D', 'E', 'F', 'G', 'I'].forEach((c) => set(c + r, { v: '', s: 'th' })); mg.push(`A${r}:G${r}`); set('H' + r, { v: 'PIS', s: 'th' }); set('J' + r, { v: 'COFINS', s: 'th' }); alt[r] = 22; r++;
  linhaAp('Matriz', null, 0, null, 0, 'tdc');
  const mDeb = linhaAp('Débitos', `H${totDeb}`, 0, `J${totDeb}`, 0);
  const mCred = linhaAp('Créditos', `H${totCred}`, 0, `J${totCred}`, 0);
  linhaAp('Saldo da matriz', `H${mDeb}-H${mCred}`, 0, `J${mDeb}-J${mCred}`, 0);
  linhaAp('Apuração das filiais', null, 0, null, 0, 'tdc');
  const fDeb = linhaAp('Débitos', `FILIAIS!E${filTot}`, V('E' + filTot), `FILIAIS!F${filTot}`, V('F' + filTot));
  const fCred = linhaAp('Créditos', `FILIAIS!K${filTot}+FILIAIS!N${filTot}+FILIAIS!Q${filTot}`, r2(V('K' + filTot) + V('N' + filTot) + V('Q' + filTot)), `FILIAIS!L${filTot}+FILIAIS!O${filTot}+FILIAIS!R${filTot}`, r2(V('L' + filTot) + V('O' + filTot) + V('R' + filTot)));
  linhaAp('Consolidação', null, 0, null, 0, 'tdc');
  const cDeb = linhaAp('Débitos', `H${mDeb}+H${fDeb}`, M.get('H' + fDeb).v, `J${mDeb}+J${fDeb}`, M.get('J' + fDeb).v);
  const cCred = linhaAp('Créditos', `H${mCred}+H${fCred}`, M.get('H' + fCred).v, `J${mCred}+J${fCred}`, M.get('J' + fCred).v);
  const cComp = r; linhaAp('Compensar (saldo credor de meses anteriores)', null, 0, null, 0); set('H' + cComp, { v: 0, s: 'in' }); set('J' + cComp, { v: 0, s: 'in' });
  const recP = Math.max(0, r2(M.get('H' + cDeb).v - M.get('H' + cCred).v)), recC = Math.max(0, r2(M.get('J' + cDeb).v - M.get('J' + cCred).v));
  set('A' + r, { v: 'A recolher · PIS 6912-01 · COFINS 5856-01', s: 'finr' }); ['B', 'C', 'D', 'E', 'F', 'G', 'I'].forEach((c) => set(c + r, { v: '', s: 'finr' })); mg.push(`A${r}:G${r}`);
  set('H' + r, { f: `MAX(0,H${cDeb}-H${cCred}-H${cComp})`, v: recP, s: 'finv' }); set('J' + r, { f: `MAX(0,J${cDeb}-J${cCred}-J${cComp})`, v: recC, s: 'finv' }); alt[r] = 24;
  // ---- aluguéis PJ (uma linha por loja) e CNPJs dos estabelecimentos
  const Al = new Map(); const as = (ref, c) => Al.set(ref, c);
  [['A', 'Filial'], ['B', 'UF'], ['C', 'Loja'], ['D', 'Valor'], ['E', 'Vencimento'], ['F', 'Locador'], ['G', 'CNPJ do locador']].forEach(([c, t]) => as(c + '1', { v: t, s: 'th' }));
  const alug = vazio ? [] : (P?.alugueis || []);
  const cn = vazio ? [] : P?.cnpjs?.length ? P.cnpjs : [{ cnpj: String(emp.cnpj), rot: 'Matriz', uf: emp.uf || '' }, ...filiais.map((x) => ({ cnpj: raiz + x.suf, rot: x.rot || rotFil(x.suf), uf: x.uf || '' }))];
  const fl2suf = Object.fromEntries(cn.map((c) => [c.rot, c.cnpj.slice(8)]));
  const nAl = Math.max(alug.length + 10, 30);
  for (let i = 0; i < nAl; i++) {
    const a = alug[i]; const rr = i + 2;
    const suf = a && fl2suf[a.filial]; const so1 = a && alug.filter((x) => x.filial === a.filial).length === 1;
    const val = !a ? '' : suf && so1 && alter[suf] != null && alter[suf] !== '' ? Number(alter[suf]) : a.valor;
    as('A' + rr, { v: a?.filial || '', s: 'intxt' }); as('B' + rr, { v: a?.uf || '', s: 'intxt' }); as('C' + rr, { v: a?.loja || '', s: 'intxt' }); as('D' + rr, { v: val, s: 'in' });
    as('E' + rr, { v: a?.data || '', s: 'intxt' }); as('F' + rr, { v: a?.titular || '', s: 'intxt' }); as('G' + rr, { v: a?.cnpj || '', s: 'intxt' });
  }
  const Cn = new Map(); [['A', 'CNPJ'], ['B', 'Estabelecimento'], ['C', 'UF']].forEach(([c, t]) => Cn.set(c + '1', { v: t, s: 'th' }));
  const nCn = Math.max(cn.length + 10, 30);
  for (let i = 0; i < nCn; i++) { const c = cn[i]; const rr = i + 2; Cn.set('A' + rr, { v: c?.cnpj || '', s: 'intxt' }); Cn.set('B' + rr, { v: c?.rot || '', s: 'intxt' }); Cn.set('C' + rr, { v: c?.uf || '', s: 'intxt' }); }
  // ---- como preencher
  const Ins = new Map(); const insAlt = { 1: 52, 2: 26 }; const insMg = ['A2:H2'];
  Ins.set('A2', { v: 'Como preencher este modelo', s: 'h1' });
  const passos = [
    ['Células amarelas', 'São as únicas que você preenche. As brancas e cinzas têm fórmula e se calculam sozinhas.'],
    [`Aba ${mes}-${ano}`, 'Empresa, CNPJ e os valores de cada CFOP da matriz. Créditos, débitos e a apuração saem prontos.'],
    ['Aba FILIAIS', 'Uma linha por filial. No código da filial, use os 4 números da filial e os 2 do final do CNPJ, por exemplo 0061-02.'],
    ['Aba Aluguéis PJ', 'Um aluguel por linha: filial (por exemplo FL 61), loja, valor, vencimento, locador e CNPJ do locador.'],
    ['Aba CNPJs', 'CNPJ e nome de cada estabelecimento (Matriz, FL 61…), para ligar os aluguéis às filiais.'],
    ['Não mude o layout', 'Não troque colunas nem nomes das abas: o apura. lê a planilha por eles. A competência é o nome da aba do mês.'],
    ['Precisa de algo a mais?', 'Se faltar um CFOP, uma linha de crédito ou um campo, peça pelo apura. em “Falar com o suporte” e anexe esta planilha. A gente inclui no modelo.'],
  ];
  passos.forEach(([t, d], i) => { const rr = 4 + i; Ins.set('A' + rr, { v: t, s: 'tdc' }); Ins.set('B' + rr, { v: '', s: 'tdc' }); insMg.push(`A${rr}:B${rr}`); Ins.set('C' + rr, { v: d, s: 'obs' }); ['D', 'E', 'F', 'G', 'H'].forEach((c) => Ins.set(c + rr, { v: '', s: 'obs' })); insMg.push(`C${rr}:H${rr}`); insAlt[rr] = 34; });
  // valores já calculados nas células de fórmula (quem abrir no apura. sem passar pelo Excel lê o mesmo resultado)
  calcularCelulas({ [`${mes}-${ano}`]: M, FILIAIS: F }, `${mes}-${ano}`);
  res.recolher = { pis: M.get('H' + r).v, cof: M.get('J' + r).v };
  const logo = { tam: [165, 43], col: 0, lin: 0, dx: 4, dy: 12 };
  const blob = gerarXlsxCelulas([
    { nome: `${mes}-${ano}`, cels: M, larguras: { A: 8, B: 52, C: 15, D: 15, E: 15, F: 17, G: 9, H: 15, I: 11, J: 15 }, mesclar: mg, alturas: alt, grade: false, imagem: logo, congelar: 'A3', proteger: true, paisagem: true },
    { nome: 'FILIAIS', cels: F, larguras: { A: 12, ...Object.fromEntries('BCDEFGHIJKLMNOPQR'.split('').map((c) => [c, 14])), S: 50 }, alturas: { 1: 34 }, grade: false, congelar: 'B2', paisagem: true },
    { nome: 'Aluguéis PJ', cels: Al, larguras: { A: 11, B: 6, C: 30, D: 15, E: 13, F: 38, G: 21 }, alturas: { 1: 26 }, grade: false, congelar: 'A2' },
    { nome: 'CNPJs', cels: Cn, larguras: { A: 20, B: 24, C: 7 }, alturas: { 1: 26 }, grade: false, congelar: 'A2' },
    { nome: 'Como preencher', cels: Ins, larguras: { A: 14, B: 12, C: 11, D: 11, E: 11, F: 11, G: 11, H: 11 }, mesclar: insMg, alturas: insAlt, grade: false, imagem: logo, paisagem: true },
  ], vazio ? 'Modelo de apuração do PIS e da COFINS · apura.' : `PIS e COFINS ${mes}/${ano}`);
  return { blob, resumo: { ...res, filiais: sufs.length, comp } };
}

// avaliador simples das fórmulas do modelo: + − * /, %, referências (com ABA!), SUM(intervalo) e MAX(a,b)
function calcularCelulas(abas, principal) {
  const memo = new Map();
  const val = (aba, ref) => {
    const k = aba + '!' + ref; if (memo.has(k)) return memo.get(k);
    const c = abas[aba]?.get(ref); if (!c) return 0;
    let x = c.f ? avalia(aba, c.f) : Number(c.v) || 0; x = Math.round(x * 1e6) / 1e6;
    memo.set(k, x); if (c.f) c.v = x; return x;
  };
  const faixa = (aba, a, b) => { const ca = a.replace(/\d+/, ''), ra = +a.replace(/[A-Z]+/, ''), rb = +b.replace(/[A-Z]+/, ''); let t = 0; for (let i = ra; i <= rb; i++) t += val(aba, ca + i); return t; };
  const avalia = (aba, f) => {
    let e = f.replace(/^=/, '');
    e = e.replace(/SUM\(([A-Z]+\d+):([A-Z]+\d+)\)/g, (m, a, b) => `(${faixa(aba, a, b)})`);
    e = e.replace(/([A-Za-zÀ-ú]+)!([A-Z]+\d+)/g, (m, ab, ref) => `(${val(ab, ref)})`);
    e = e.replace(/\b([A-Z]{1,2}\d+)\b/g, (m, ref) => `(${val(aba, ref)})`);
    e = e.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    return conta(e);
  };
  for (const [aba, mapa] of Object.entries(abas)) for (const [ref, c] of mapa) if (c.f) val(aba, ref);
  void principal;
}

// conta aritmética sem eval (a página não permite código dinâmico): números, + − * /, parênteses e MAX(a, b, …)
function conta(e) {
  let i = 0; const s = e.replace(/\s+/g, '');
  const num = () => { const m = /^-?\d+(\.\d+)?(e-?\d+)?/i.exec(s.slice(i)); if (!m) throw new Error('número'); i += m[0].length; return Number(m[0]); };
  const fator = () => {
    if (s[i] === '-') { i++; return -fator(); }
    if (s[i] === '+') { i++; return fator(); }
    if (s.startsWith('MAX(', i)) { i += 4; const args = [soma()]; while (s[i] === ',') { i++; args.push(soma()); } i++; return Math.max(...args); }
    if (s[i] === '(') { i++; const v = soma(); i++; return v; }
    return num();
  };
  const prod = () => { let v = fator(); while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const w = fator(); v = op === '*' ? v * w : v / w; } return v; };
  const soma = () => { let v = prod(); while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const w = prod(); v = op === '+' ? v + w : v - w; } return v; };
  try { const v = soma(); return i === s.length && isFinite(v) ? v : 0; } catch { return 0; }
}

// tipo da escrituração do arquivo (0000): 0 original, 1 retificadora, e o recibo anterior
export async function tipoEscrituracao(file) {
  const ini = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 2048).arrayBuffer()));
  const l = ini.split(/\r?\n/).find((x) => x.startsWith('|0000|')); if (!l) return null;
  const r = l.split('|'); return { tipo: r[3] === '1' ? '1' : '0', recibo: r[5] || '' };
}
