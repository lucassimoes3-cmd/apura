// apura. — PIS e COFINS não cumulativo (Lucro Real) por estabelecimento, no layout da planilha de apuração do escritório.
// A planilha manda: o apura. lê os valores (e as fórmulas), refaz a conta com as regras e, onde a planilha usou outra
// fórmula, segue a planilha e mostra a diferença. Resultado: matriz (com as indústrias), filiais e a consolidação.
import { lerZip } from './leitura.js';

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

export function lerPlanilhaPC(abas) {
  const main = abas.find((a) => /^\d{2}-\d{4}$/.test(a.nome.trim())) || abas.find((a) => [...a.cel.values()].some((c) => /cr[eé]dito de pis/i.test(txt(c.v))));
  if (!main) throw new Error('Não encontrei a aba da apuração (ex.: “10-2026”) com “Crédito de PIS-COFINS”.');
  const C = main.cel; const v = (ref) => C.get(ref)?.v; const f = (ref) => C.get(ref)?.f;
  let maxR = 0; for (const k of C.keys()) maxR = Math.max(maxR, Number(k.replace(/[A-Z]+/, '')));
  const A = (r) => txt(v('A' + r));
  const out = { aba: main.nome, empresa: A(1), cnpj: (A(2).match(/[\d./-]{14,}/) || [''])[0].replace(/\D/g, ''), comp: '', cred: [], deb: [], compCred: {}, compDeb: {}, celulas: {}, filiais: [], alugueis: [], cnpjs: [], plan: {} };
  const mc = main.nome.match(/^(\d{2})-(\d{4})$/) || A(5).match(/(\d{2})\/(\d{4})/); if (mc) out.comp = `${mc[2]}-${mc[1]}`;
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
    const m = a.match(/^(\d{4})\s*(.*)$/);
    if ((sec === 'cred' || sec === 'deb') && m) {
      const linha = { cfop: m[1], nome: m[2], H: num(v('H' + r)), I: num(v('I' + r)), J: num(v('J' + r)), L: num(v('L' + r)) || ALQ.pis, N: num(v('N' + r)) || ALQ.cof, pH: partes(f('H' + r)?.replace(/^=/, '')) || null, pI: partes(f('I' + r)?.replace(/^=/, '')) || null, pJ: partes(f('J' + r)?.replace(/^=/, '')) || null, plan: { K: num(v('K' + r)), M: num(v('M' + r)), O: num(v('O' + r)) }, row: r };
      out[sec].push(linha);
    } else if (sec === 'ccred' && a) {
      const k = (COMP_CRED.find(([, rx]) => rx.test(a)) || [])[0];
      if (k) out.compCred[k] = { rotulo: a, G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)), fG: f('G' + r), fH: f('H' + r), fI: f('I' + r), row: r };
    } else if (sec === 'cdeb' && a) {
      const k = (COMP_DEB.find(([, rx]) => rx.test(a)) || [])[0];
      if (k) out.compDeb[k] = { rotulo: a, G: num(v('G' + r)), H: num(v('H' + r)), I: num(v('I' + r)), fG: f('G' + r), fH: f('H' + r), fI: f('I' + r), row: r };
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
  return out;
}

// ------------------------------------------------------------------ cálculo (regras do apura.) + conferência com a planilha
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
  const conf = (grupo, k, calc, plan, rot) => {
    if (!plan) return calc;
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
  const compensar = { pis: P.plan.apc?.comp?.pis || 0, cof: P.plan.apc?.comp?.cof || 0 };
  const cons = { deb: { pis: matriz.deb.pis + filiais.deb.pis, cof: matriz.deb.cof + filiais.deb.cof }, cred: { pis: matriz.cred.pis + filiais.cred.pis, cof: matriz.cred.cof + filiais.cred.cof } };
  cons.saldo = { pis: cons.deb.pis - cons.cred.pis, cof: cons.deb.cof - cons.cred.cof };
  cons.rec = { pis: cons.saldo.pis - compensar.pis, cof: cons.saldo.cof - compensar.cof };
  // conferência final com a planilha
  const fp = P.plan.final;
  const bate = fp ? Math.abs(c2(cons.rec.pis) - c2(fp.pis)) < 0.005 && Math.abs(c2(cons.rec.cof) - c2(fp.cof)) < 0.005 : null;
  // estoque de abertura: só 12 parcelas
  if ((P.compCred.estoque?.G || 0) > 0) alertas.push({ tipo: 'estoque', onde: 'Estoque de abertura', texto: 'Crédito presumido do estoque de abertura (Lei 10.833/2003, art. 12): vale só em 12 parcelas a partir da entrada no regime não cumulativo. Informe o mês de início para o apura. contar as parcelas.' });
  if (comp.insumos.G > 0) alertas.push({ tipo: 'insumos', onde: 'Uso e consumo como insumo', texto: `Base de ${brl(comp.insumos.G)} (CFOP ${GRUPOS_CRED.insumos.join(', ')}). Só gera crédito o que for insumo pela essencialidade (STJ, REsp 1.221.170); material de escritório, limpeza e EPI comum não.` });
  return { cred, deb, comp, compD, totCred, totDeb, fil, FT, matriz, filiais, compensar, cons, bate, alertas, seguirPlanilha };
}

// ------------------------------------------------------------------ SPED Contribuições do Domínio (grande): lido em partes, sem guardar as linhas
// devolve os estabelecimentos (0140) e, por estabelecimento: vendas (C100 saída válida: VL_DOC e VL_ICMS) e compras por CFOP (C170: valor, ICMS, IPI)
export async function lerContribGrande(file, onProg = () => {}) {
  const out = { ini: '', fim: '', nome: '', cnpj: '', estab: [], vendas: {}, compras: {}, linhas: 0, m200: null, m600: null };
  const n = (x) => (x ? Number(x.replace(',', '.')) : 0);
  let est = null, doc = null, resto = '', lidos = 0;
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
    } else if (t === 'M200') out.m200 = r; else if (t === 'M600') out.m600 = r;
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
// receita da filial = C100 de saída válida, sem as notas só de baixa de estoque/remessas (5927, 5949…); vale o último arquivo transmitido
const NAO_RECEITA = new Set(['5927', '5929', '5949', '5152', '5409', '5151', '5408', '5915', '5916', '5910', '5911', '5907', '6152', '6409', '6949']);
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
  let rec = 0, icms = 0, cur = null, cf = new Set(), nDoc = 0; const fora = {};
  const fecha = () => {
    if (cur && cur[2] === '1' && ['00', '01', '06', '07', '08'].includes(cur[6])) {
      if (cf.size && [...cf].every((c) => NAO_RECEITA.has(c))) { const k = [...cf].sort().join('/'); fora[k] = (fora[k] || 0) + n(cur[12]); }
      else { rec += n(cur[12]); icms += n(cur[22]); nDoc++; }
    }
    cur = null;
  };
  let p = 0;
  while (p < txt.length) {
    let q = txt.indexOf('\n', p); if (q < 0) q = txt.length;
    if (txt.charCodeAt(p + 1) === 67) { // |C…
      const l = txt.slice(p, q).replace(/\r$/, '');
      if (l.startsWith('|C100|')) { fecha(); cur = l.split('|'); cf = new Set(); } else if (l.startsWith('|C190|') && cur) cf.add(l.split('|')[3]);
    } else if (cur) fecha();
    p = q + 1;
  }
  fecha();
  const di = r0[4]; return { tipo: 'fiscal', nome, data, cnpj: r0[7], razao: r0[6], fin: r0[3], comp: `${di.slice(4)}-${di.slice(2, 4)}`, rec: c2(rec), icms: c2(icms), nDoc, fora: Object.fromEntries(Object.entries(fora).map(([k, v]) => [k, c2(v)])), remessa: /remessa/i.test(nome) };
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
  const X = { mun: {}, ruins: {}, ctaC175: {}, ctaEnt: {}, ctaSai: {}, contas: new Set(), nomes: {} };
  const conta = (o, est, c) => { if (!c) return; const m = (o[est] ||= {}); m[c] = (m[c] || 0) + 1; };
  let est140 = null, est = null, dir = null, resto = '', lidos = 0; const dec = new TextDecoder('latin1');
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    lidos += value.length; const ls = (resto + dec.decode(value, { stream: true })).split('\n'); resto = ls.pop();
    for (const l of ls) {
      const c1 = l.charCodeAt(1);
      if (c1 === 48) { // |0…
        if (l.startsWith('|0140|')) { const r = l.split('|'); est140 = r[4]; X.mun[r[4]] = r[7]; }
        else if (l.startsWith('|0150|')) { const r = l.split('|'); if (!r[5] && !r[6]) (X.ruins[est140] ||= new Set()).add(r[2]); }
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
// contas contábeis dos créditos sem nota (F100/F120): códigos do plano da empresa; as que não existirem no 0500 entram nele
export const CONTAS_F = [['energia', 'Energia eletrica'], ['aluguel', 'Alugueis de predios (PJ)'], ['aluguel_maq', 'Alugueis de maquinas e equipamentos'], ['servicos', 'Servicos tomados de PJ (insumo)'], ['depreciacao', 'Depreciacao de maquinas e equipamentos']];
export async function consertarContrib(file, P, K, onProg = () => {}, { estoque = 'ajuste', contas = {} } = {}) {
  const X = await prepassContrib(file, (p) => onProg(p * 0.3));
  const onProg2 = onProg; onProg = (p) => onProg2(0.3 + p * 0.7);
  const ctaF = (k) => contas[k]?.cod || '';
  const novas0500 = CONTAS_F.filter(([k]) => contas[k]?.cod && !X.contas.has(contas[k].cod)).map(([k, rot]) => `|0500|0101${P.comp.slice(0, 4)}|04|A|5|${contas[k].cod}|${(contas[k].nome || rot).toUpperCase()}|||`);
  const n = (x) => (x ? Number(x.replace(',', '.')) : 0);
  const raiz = P.cnpj.slice(0, 8);
  // estabelecimentos que a planilha põe no bloco da matriz: a matriz e as indústrias (as parcelas das fórmulas); filiais com compras na planilha também têm crédito
  const filPorSuf = Object.fromEntries(P.filiais.map((f) => [f.suf, f]));
  const kfil = Object.fromEntries(K.fil.map((f) => [f.suf, f]));
  const temCredito = (cnpj) => { const f = filPorSuf[String(cnpj).slice(8)]; return cnpj === P.cnpj || !f || (kfil[f.suf]?.H || 0) > 0 || (!f.B && !f.H); };
  const R = { deb: { brt: 0, bc: 0, pis: 0, cof: 0 }, cred: {}, docs: 0, linhas: 0, cst: {}, ctaPreenchida: 0, partLimpo: 0, part0150: 0, mun0150: 0, contasNovas: novas0500.length, semConta: CONTAS_F.filter(([k]) => !ctaF(k)).map(([, rot]) => rot) };
  const cred = (nat, bc) => { const c = (R.cred[nat] ||= { bc: 0 }); c.bc += bc; };
  const chunks = []; let buf = ''; const cont = {}; let blocoN = 0; let total = 0;
  const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[i] = c < 256 ? c : 63; } return u; };
  const put = (l) => { const t = l.slice(1, 5); cont[t] = (cont[t] || 0) + 1; blocoN++; total++; buf += l + '\r\n'; if (buf.length > 1 << 20) { chunks.push(enc(buf)); buf = ''; } };
  const fimBloco = (b) => { put(`|${b}990|${blocoN + 1}|`); blocoN = 0; };
  const abre = (b, vazio) => { blocoN = 0; put(`|${b}001|${vazio ? 1 : 0}|`); };
  // documento em espera (C100 + filhos) para recalcular os totais de PIS/COFINS do C100
  let est = null, doc = null, filhos = []; const est0140 = new Set(); let est140 = null, ult0 = null, dTemFilho = false;
  const soltaDoc = () => {
    if (!doc) return;
    let vp = 0, vc = 0;
    const fl = filhos.map((r) => {
      const t = r[1];
      if (t === 'C175') {
        const cf = r[2], opr = n(r[3]), desc = n(r[4]);
        if (doc[2] === '1' && CFOP_VENDA.has(cf) && ['00', '01'].includes(doc[6])) {
          const bc = c2(opr - desc), p = c2(bc * ALQ.pis), c = c2(bc * ALQ.cof); vp += p; vc += c;
          R.deb.brt += opr; R.deb.bc += bc; R.deb.pis += p; R.deb.cof += c; R.cst['01'] = (R.cst['01'] || 0) + 1;
          return ['', 'C175', cf, r[3], r[4], '01', v2(bc), '1,6500', '', '', v2(p), '01', v2(bc), '7,6000', '', '', v2(c), r[17] || (R.ctaPreenchida++, X.cta('C175', est)), r[18] || '', ''];
        }
        R.cst['49'] = (R.cst['49'] || 0) + 1;
        return ['', 'C175', cf, r[3], r[4], '49', '0,00', '0,0000', '', '', '0,00', '49', '0,00', '0,0000', '', '', '0,00', r[17] || (R.ctaPreenchida++, X.cta('C175', est)), r[18] || '', ''];
      }
      if (t === 'C170') {
        const cf = r[11], bc0 = n(r[7]) - n(r[8]) - n(r[15]); let cst = doc[2] === '1' ? '49' : '70', bc = 0;
        if (doc[2] === '1' && CFOP_VENDA.has(cf) && ['00', '01'].includes(doc[6])) { cst = '01'; bc = c2(bc0); R.deb.brt += n(r[7]); R.deb.bc += bc; }
        else if (doc[2] === '0' && CFOP_CRED.has(cf) && temCredito(est) && ['00', '01'].includes(doc[6])) { cst = '50'; bc = c2(bc0); cred(natDe(cf), bc); }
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
  const blocoF = () => {
    abre('F', false);
    const linhaF100 = (nat, valor, desc, cta = '') => { const bc = c2(valor), p = c2(bc * ALQ.pis), c = c2(bc * ALQ.cof); cred(nat, bc); put(`|F100|0|||${dataRef}|${v2(valor)}|50|${v2(bc)}|1,6500|${v2(p)}|50|${v2(bc)}|7,6000|${v2(c)}|${nat}|0|${cta}||${desc}|`); };
    const cc = P.compCred;
    // filial da planilha que não está no 0140 do arquivo: o crédito fica no estabelecimento da matriz, identificado na descrição
    const fora = K.fil.filter((f) => (f.O > 0 || f.S > 0) && !est0140.has(raiz + f.suf));
    put(`|F010|${P.cnpj}|`);
    for (const f of fora) { if (f.O > 0) linhaF100('05', f.O, `Aluguel de predio (pessoa juridica) - filial ${f.rot}`, ctaF('aluguel')); if (f.S > 0) linhaF100('04', f.S, `Energia eletrica - filial ${f.rot}`, ctaF('energia')); }
    R.foraDo0140 = fora.map((f) => f.rot);
    if ((cc.energia?.G || 0) > 0) linhaF100('04', cc.energia.G, 'Energia eletrica consumida nos estabelecimentos', ctaF('energia'));
    if ((cc.aluguel_maq?.G || 0) > 0) linhaF100('06', cc.aluguel_maq.G, 'Alugueis de maquinas e equipamentos', ctaF('aluguel_maq'));
    if ((cc.servicos_pj?.G || 0) > 0) linhaF100('03', cc.servicos_pj.G, 'Servicos utilizados como insumo (PJ)', ctaF('servicos'));
    if ((cc.depreciacao?.G || 0) > 0) { const bc = c2(cc.depreciacao.G); cred('09', bc); put(`|F120|09|03|0|1|${v2(bc)}|0,00|50|${v2(bc)}|1,6500|${v2(bc * ALQ.pis)}|50|${v2(bc)}|7,6000|${v2(bc * ALQ.cof)}|${ctaF('depreciacao')}||Depreciacao de maquinas e equipamentos|`); }
    if ((cc.estoque?.G || 0) > 0) { const bc = c2(cc.estoque.G); R.estoque = { bc, pis: c2(bc * ALQ_EST.pis), cof: c2(bc * ALQ_EST.cof), modo: estoque }; if (estoque === 'f150') put(`|F150|18|${v2(bc)}|0,00|${v2(bc)}|${v2(bc)}|50|0,6500|${v2(R.estoque.pis)}|50|3,0000|${v2(R.estoque.cof)}|Estoque de abertura||`); }
    for (const f of K.fil) {
      if (!(f.O > 0 || f.S > 0) || !est0140.has(raiz + f.suf)) continue;
      put(`|F010|${raiz}${f.suf}|`);
      if (f.O > 0) linhaF100('05', f.O, 'Aluguel de predio (pessoa juridica)', ctaF('aluguel'));
      if (f.S > 0) linhaF100('04', f.S, 'Energia eletrica consumida no estabelecimento', ctaF('energia'));
    }
    fimBloco('F');
  };
  const dataRef = (() => { const [a, m] = P.comp.split('-'); const d = new Date(Number(a), Number(m), 0).getDate(); return `${d}${m}${a}`; })();
  // bloco M: fecha com a planilha
  const blocoM = () => {
    const devc = { pis: (K.compD.dev_comp_ind?.H || 0) + (K.compD.dev_comp_com?.H || 0), cof: (K.compD.dev_comp_ind?.I || 0) + (K.compD.dev_comp_com?.I || 0) };
    const tgt = (t) => { const deb = c2(K.cons.deb[t] - devc[t]); const rec = c2(K.cons.rec[t]); return { deb, rec, cred: c2(deb - rec) }; };
    R.alvo = { pis: tgt('pis'), cof: tgt('cof') };
    const bcCred = c2(Object.values(R.cred).reduce((s, x) => s + x.bc, 0));
    const est = R.estoque || { bc: 0, pis: 0, cof: 0 };
    abre('M', false);
    const um = (t, rM100, rM105, rM110, rM200, rM205, rM210, rM220, codRec) => {
      const al = t === 'pis' ? ALQ.pis : ALQ.cof, alS = t === 'pis' ? '1,6500' : '7,6000', alE = t === 'pis' ? '0,6500' : '3,0000';
      const A = R.alvo[t];
      const estAj = est.modo === 'f150' ? 0 : est[t] || 0; // estoque como ajuste de crédito (sem F150)
      const vCred = c2(bcCred * al); const credAlvo101 = c2(A.cred - (est.modo === 'f150' ? est[t] : 0)); const aj = c2(credAlvo101 - vCred - estAj);
      const acr = c2((aj > 0 ? aj : 0) + estAj), red = aj < 0 ? -aj : 0;
      put(`|${rM100}|101|0|${v2(bcCred)}|${a4(al * 100)}|||${v2(vCred)}|${v2(acr)}|${v2(red)}|0,00|${v2(credAlvo101)}|0|${v2(credAlvo101)}|0,00|`);
      for (const [nat, x] of Object.entries(R.cred).sort()) if (x.bc) put(`|${rM105}|${nat}|50|${v2(x.bc)}||${v2(x.bc)}|${v2(x.bc)}||||`);
      if (estAj) put(`|${rM110}|1|${v2(estAj)}|05||Credito presumido do estoque de abertura (Lei 10.833/2003, art. 12) conforme planilha de apuracao|${dataRef}|`);
      if (aj) put(`|${rM110}|${aj > 0 ? 1 : 0}|${v2(Math.abs(aj))}|05||Ajuste do credito conforme planilha de apuracao (devolucoes de compras e conferencia)|${dataRef}|`);
      if (est[t] && est.modo === 'f150') { put(`|${rM100}|104|0|${v2(est.bc)}|${alE}|||${v2(est[t])}|0,00|0,00|0,00|${v2(est[t])}|0|${v2(est[t])}|0,00|`); put(`|${rM105}|18|50|${v2(est.bc)}||${v2(est.bc)}|${v2(est.bc)}||||`); }
      const vApur = c2(R.deb.bc * al); const ajD = c2(A.deb - vApur);
      put(`|${rM200}|${v2(A.deb)}|${v2(A.cred)}|0,00|${v2(A.rec)}|0,00|0,00|${v2(A.rec)}|0,00|0,00|0,00|0,00|${v2(A.rec)}|`);
      if (A.rec > 0) put(`|${rM205}|08|${codRec}|${v2(A.rec)}|`);
      put(`|${rM210}|01|${v2(R.deb.brt)}|${v2(R.deb.bc)}|0,00|0,00|${v2(R.deb.bc)}|${alS}|||${v2(vApur)}|${v2(ajD > 0 ? ajD : 0)}|${v2(ajD < 0 ? -ajD : 0)}|0,00|0,00|${v2(A.deb)}|`);
      if (ajD) put(`|${rM220}|${ajD > 0 ? 1 : 0}|${v2(Math.abs(ajD))}|05||Ajuste da contribuicao conforme planilha de apuracao por estabelecimento|${dataRef}|`);
      R.ajustes = { ...(R.ajustes || {}), [t]: { credito: aj, estoque: estAj, contribuicao: ajD, docsBc: R.deb.bc, docsCred: vCred } };
    };
    um('pis', 'M100', 'M105', 'M110', 'M200', 'M205', 'M210', 'M220', '691201');
    um('cof', 'M500', 'M505', 'M510', 'M600', 'M605', 'M610', 'M620', '585601');
    fimBloco('M');
  };
  // leitura em partes
  let resto = '', lidos = 0, pular = null; const dec = new TextDecoder('latin1');
  const proc = (l0) => {
    if (l0.charCodeAt(0) !== 124) return; R.linhas++;
    const l = limparTexto(paraBytes(l0));
    const r = l.split('|'); const t = r[1]; const b = t[0];
    if (pular) { if (t === pular) pular = null; return; }
    if (novas0500.length && b === '0' && t !== '0500' && (ult0 === '0500' || t === '0600' || t === '0900' || t === '0990')) { for (const x of novas0500.splice(0)) put(x); }
    ult0 = t;
    if (t === 'C175' || t === 'C170' || t === 'C110' || t === 'C120' || t === 'C111') { if (doc) { filhos.push(r); return; } }
    if (doc && t !== 'C175' && t !== 'C170') soltaDoc();
    if (t === '0111') return;
    if (t === '0110') { put('|0110|1|1|1||'); return; }
    if (t.endsWith('990') && t !== '9990') { if (t === '0990' || t === 'C990' || t === '1990' || t === 'A990' || t === 'D990' || t === 'I990' || t === 'P990') fimBloco(b); return; }
    if (t === '0001') { blocoN++; total++; cont['0001'] = 1; buf += l + '\r\n'; return; }
    if (t.endsWith('001') && b !== '9' && t.length === 4) { if (b === 'F') { blocoF(); pular = 'F990'; return; } if (b === 'M') { blocoM(); pular = 'M990'; return; } abre(b, r[2] === '1'); return; }
    if (b === '9') return;
    if (t === '0140') { est0140.add(r[4]); est140 = r[4]; }
    if (t === '0150') {
      if (!r[5] && !r[6]) { R.part0150++; return; } // participante genérico sem CNPJ/CPF: sai (as NFC-e não precisam de participante)
      if (!r[8]) { r[8] = X.mun[est140] || '9999999'; R.mun0150++; put(r.join('|')); return; }
    }

    if (t === 'C010') est = r[2];
    if (t === 'C100') { doc = r; filhos = []; return; }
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
  // bloco 9
  blocoN = 0; put('|9001|0|');
  const regs = Object.keys(cont); const n9 = regs.length + 3; // + 9900 de 9900, 9990, 9999
  const ord = (a) => ({ '0': 0, A: 1, C: 2, D: 3, F: 4, I: 5, M: 6, P: 7, 1: 8, 9: 9 }[a[0]] ?? 9);
  for (const k of regs.sort((a, b) => ord(a) - ord(b) || a.localeCompare(b))) put(`|9900|${k}|${cont[k]}|`);
  put(`|9900|9900|${n9}|`);
  put('|9900|9990|1|'); put('|9900|9999|1|');
  put(`|9990|${blocoN + 2}|`); put(`|9999|${total + 1}|`);
  chunks.push(enc(buf));
  R.deb.brt = c2(R.deb.brt); R.deb.bc = c2(R.deb.bc);
  for (const x of Object.values(R.cred)) x.bc = c2(x.bc);
  return { blob: new Blob(chunks, { type: 'text/plain' }), resumo: R };
}
