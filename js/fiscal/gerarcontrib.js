// apura. — 1.21.0: EFD-Contribuições gerada a partir do SPED Fiscal da matriz e das filiais (página PIS e COFINS).
// Lucro Real: não cumulativo, escrituração consolidada (C180/C190 por CFOP), créditos sem nota no bloco F e fretes no bloco D.
// Lucro Presumido: cumulativo, consolidado no F550 por estabelecimento e CFOP.
// Base: receita (valor da operação sem IPI e ICMS ST) menos o ICMS destacado (STF, Tema 69); créditos na mesma regra da planilha.
// O arquivo sai pronto para o PVA, mas precisa ser validado nele antes de transmitir.
import { ehReceita, ehExportacao } from './cfop.js';

const c2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const num = (x) => (x ? Number(String(x).replace(',', '.')) || 0 : 0);
const v2 = (x) => c2(x).toFixed(2).replace('.', ',');
const L = (...f) => '|' + f.join('|') + '|';
const so = (x) => String(x || '').replace(/\D/g, '');
const SIT_OK = new Set(['00', '01', '06', '07', '08']);

export const ALIQ = { real: { pis: 0.0165, cof: 0.076, tp: '1,6500', tc: '7,6000' }, presumido: { pis: 0.0065, cof: 0.03, tp: '0,6500', tc: '3,0000' } };

// ------------------------------------------------------------------ CFOPs
const CRED_PADRAO = {
  '01': ['1102', '2102', '1403', '2403', '1117', '1118', '2117', '2118'], // aquisição de bens para revenda
  '02': ['1101', '2101', '1401', '2401', '1407', '2407', '1556', '2556', '1116', '2116'], // bens usados como insumo
  '03': ['1352', '1353', '2352', '2353'], // serviços (fretes) usados como insumo
  '12': ['1201', '2201', '1202', '2202', '1410', '2410', '1411', '2411'], // devolução de vendas
};
const NAT_DE = Object.fromEntries(Object.entries(CRED_PADRAO).flatMap(([nat, l]) => l.map((cf) => [cf, nat])));
export const natCredito = (cf) => NAT_DE[cf] || (/^[12]10[0-9]|^[12]40[0-9]/.test(cf) ? '02' : '02');
export const DEV_COMPRA = new Set(['5201', '5202', '5410', '5411', '6201', '6202', '6410', '6411']);
export const NOME_CST = { '01': 'Tributada', '02': 'Alíquota diferenciada', '04': 'Monofásica (revenda a alíquota zero)', '05': 'Substituição tributária', '06': 'Alíquota zero', '07': 'Isenta', '08': 'Sem incidência', '09': 'Suspensão', '49': 'Não é receita (outras saídas)' };
export const NOME_NAT = { '01': 'Aquisição de bens para revenda', '02': 'Aquisição de bens usados como insumo', '03': 'Serviços usados como insumo', '04': 'Energia elétrica', '05': 'Aluguéis de prédios', '06': 'Aluguéis de máquinas e equipamentos', '09': 'Depreciação de máquinas e equipamentos', '12': 'Devolução de vendas' };
// saída: o que é receita (CST 01, lista fechada em cfop.js) e o que não é (49: baixa de estoque, transferência, remessa…); exportação sem incidência (08)
export function cstSaidaPadrao(cf) {
  if (ehExportacao(cf)) return '08';
  if (ehReceita(cf)) return '01';
  return '49';
}
export const creditoPadrao = (cf) => !!NAT_DE[cf];
export const TRIB = new Set(['01', '02']);
export const COM_M400 = new Set(['04', '05', '06', '07', '08', '09']);

// ------------------------------------------------------------------ leitura do SPED Fiscal (um estabelecimento por arquivo)
export function lerFiscalParaContrib(bytes, nome = '') {
  const txt = typeof bytes === 'string' ? bytes : new TextDecoder('latin1').decode(bytes);
  const E = { arq: nome, part: {}, sai: {}, ent: {}, cte: [], icmsRec: 0, docs: { sai: 0, ent: 0, cte: 0 }, entPf: 0 };
  let doc = null, d100 = null; let p = 0;
  while (p < txt.length) {
    let q = txt.indexOf('\n', p); if (q < 0) q = txt.length;
    const ch = txt.charCodeAt(p + 1);
    if (ch === 48 || ch === 67 || ch === 68 || ch === 69) { // 0, C, D, E
      const l = txt.slice(p, q).replace(/\r$/, '');
      const t = l.slice(1, 5);
      if (t === '0000') {
        const r = l.split('|');
        if (!/^\d{8}$/.test(r[4] || '') || !/^\d{14}$/.test(r[7] || '')) throw new Error(`${nome || 'O arquivo'} não parece um SPED Fiscal (EFD ICMS/IPI).`);
        Object.assign(E, { fin: r[3], ini: r[4], fim: r[5], nome: r[6], cnpj: r[7], uf: r[9], ie: r[10], codMun: r[11], im: r[12] || '' });
      } else if (t === '0110') throw new Error(`${nome || 'O arquivo'} é uma EFD-Contribuições, não um SPED Fiscal.`);
      else if (t === '0150') { const r = l.split('|'); E.part[r[2]] = r; }
      else if (t === 'C100') { doc = l.split('|'); const ok = SIT_OK.has(doc[6]); if (ok) E.docs[doc[2] === '1' ? 'sai' : 'ent']++; if (!ok) doc = null; }
      else if (t === 'C190' && doc) {
        const r = l.split('|'); const cf = r[3]; const mod = doc[5] || '55';
        const x = { opr: num(r[5]), icms: num(r[7]), st: num(r[9]), ipi: num(r[11]) };
        if (doc[2] === '1') { const a = (E.sai[mod + '|' + cf] ||= { mod, cf, opr: 0, icms: 0, st: 0, ipi: 0 }); for (const k of ['opr', 'icms', 'st', 'ipi']) a[k] += x[k]; }
        else {
          const pr = E.part[doc[4]]; const cnpj = pr ? so(pr[5]) : ''; const cpf = pr ? so(pr[6]) : '';
          if (cnpj.length !== 14) E.entPf += x.opr;
          else { const a = (E.ent[mod + '|' + cf + '|' + cnpj] ||= { mod, cf, cnpj, opr: 0, icms: 0, st: 0, ipi: 0 }); for (const k of ['opr', 'icms', 'st', 'ipi']) a[k] += x[k]; }
          void cpf;
        }
      } else if (t === 'C990' || t === 'C001') doc = null;
      else if (t === 'D100') { const r = l.split('|'); d100 = r[2] === '0' && ['00', '01'].includes(r[6]) ? r : null; if (d100) { E.cte.push(r); E.docs.cte++; } }
      else if (t === 'E110') { const r = l.split('|'); E.icmsRec = num(r[13]); }
    } else if (doc && ch !== 67) doc = null;
    p = q + 1;
  }
  void d100;
  if (!E.cnpj) throw new Error(`${nome || 'O arquivo'} não parece um SPED Fiscal (EFD ICMS/IPI).`);
  for (const o of [E.sai, E.ent]) for (const x of Object.values(o)) for (const k of ['opr', 'icms', 'st', 'ipi']) x[k] = c2(x[k]);
  E.comp = `${E.ini.slice(4)}-${E.ini.slice(2, 4)}`;
  E.matriz = E.cnpj.slice(8, 12) === '0001';
  return E;
}

// vários arquivos: um por estabelecimento (se vier o mesmo duas vezes, vale o último da lista) e todos do mesmo mês
export function juntarEstabs(lidos) {
  const por = {}; for (const e of lidos) por[e.cnpj] = e;
  const estabs = Object.values(por).sort((a, b) => (a.matriz === b.matriz ? a.cnpj.localeCompare(b.cnpj) : a.matriz ? -1 : 1));
  const comps = [...new Set(estabs.map((e) => e.comp))];
  const raizes = [...new Set(estabs.map((e) => e.cnpj.slice(0, 8)))];
  const erros = [];
  if (comps.length > 1) erros.push(`Os arquivos são de meses diferentes (${comps.join(', ')}). Envie só os do mesmo mês.`);
  if (raizes.length > 1) erros.push('Os arquivos são de empresas diferentes (CNPJ base diferente).');
  return { estabs, comp: comps[0], raiz: raizes[0], repetidos: lidos.length - estabs.length, erros };
}

// CFOPs do mês com valores, para a pessoa conferir o CST de cada saída e o crédito de cada entrada
export function resumoCfops(estabs) {
  const s = {}, e = {};
  for (const E of estabs) {
    for (const x of Object.values(E.sai)) { const a = (s[x.cf] ||= { cf: x.cf, opr: 0, icms: 0, st: 0, ipi: 0 }); for (const k of ['opr', 'icms', 'st', 'ipi']) a[k] += x[k]; }
    for (const x of Object.values(E.ent)) { const a = (e[x.cf] ||= { cf: x.cf, opr: 0, icms: 0, st: 0, ipi: 0 }); for (const k of ['opr', 'icms', 'st', 'ipi']) a[k] += x[k]; }
  }
  const fim = (o) => Object.values(o).map((x) => ({ ...x, opr: c2(x.opr), icms: c2(x.icms), st: c2(x.st), ipi: c2(x.ipi), base: c2(x.opr - x.ipi - x.st - x.icms) })).sort((a, b) => a.cf.localeCompare(b.cf));
  return { saidas: fim(s), entradas: fim(e) };
}

// ------------------------------------------------------------------ geração
// G = { estabs, emp, contador, regime: 'real' | 'presumido', tipo: '0' | '1', recibo, cst: { cfop: cst }, credito: { cfop: bool },
//       excluirIcms, fretes, porEstab: { cnpj: { energia, energiaCnpj, energiaNome, aluguel, locCnpj, locNome } },
//       aluguelMaq, servicos, depreciacao, saldoAnt: { pis, cof, per }, contas: { chave: { cod, nome } } }
export const CONTAS_PADRAO = { vendas: ['99910', 'RECEITA DE VENDAS'], compras: ['99911', 'COMPRAS DE MERCADORIAS E INSUMOS'], fretes: ['99912', 'FRETES SOBRE COMPRAS'], energia: ['99901', 'ENERGIA ELETRICA'], aluguel: ['99902', 'ALUGUEIS DE PREDIOS'], aluguel_maq: ['99903', 'ALUGUEIS DE MAQUINAS E EQUIPAMENTOS'], servicos: ['99904', 'SERVICOS TOMADOS DE PESSOA JURIDICA'], depreciacao: ['99905', 'DEPRECIACAO DE MAQUINAS E EQUIPAMENTOS'] };
export const DISTRIB = { PB: ['09095183000140', 'ENERGISA PARAIBA - DISTRIBUIDORA DE ENERGIA S.A.'], PE: ['10835932000108', 'COMPANHIA ENERGETICA DE PERNAMBUCO - CELPE'] };

export function gerarContribDoFiscal(G) {
  const real = G.regime === 'real'; const A = real ? ALIQ.real : ALIQ.presumido;
  const estabs = G.estabs; const m = estabs.find((e) => e.matriz) || estabs[0];
  const ini = m.ini, fim = m.fim; const emp = G.emp || {}; const ct = G.contador || {};
  const cta = (k) => G.contas?.[k]?.cod || '';
  const cstS = (cf) => G.cst?.[cf] || cstSaidaPadrao(cf);
  const temCred = (cf) => (G.credito && cf in G.credito ? !!G.credito[cf] : creditoPadrao(cf));
  const icmsFora = G.excluirIcms !== false;
  const R = { regime: G.regime, estabs: estabs.length, deb: { rec: 0, bc: 0 }, nao: {}, cred: {}, devCompra: 0, semPart: [], fretes: 0, avisos: [], semConta: [] };
  const out = [];
  const tipos = emp.tipos || []; const ativ = tipos.includes('industria') ? '0' : (tipos.length === 1 && tipos[0] === 'servicos') ? '1' : '2';
  // receita, exclusão e base de uma linha consolidada
  const partes = (x) => { const rec = c2(x.opr - x.ipi - x.st); const exc = icmsFora ? Math.min(c2(x.icms), Math.max(0, rec)) : 0; return { rec, exc, bc: c2(Math.max(0, rec - exc)) }; };
  // ---- bloco 0
  out.push(L('0000', '006', G.tipo === '1' ? '1' : '0', '', G.tipo === '1' ? String(G.recibo || '').trim() : '', ini, fim, (m.nome || emp.razao || '').slice(0, 100), m.cnpj, m.uf || emp.uf || '', m.codMun || '', '', '00', ativ));
  out.push(L('0001', '0'));
  out.push(L('0100', ct.nome || '', so(ct.cpf), ct.crc || '', so(ct.cnpj), so(ct.cep), ct.end || '', ct.num || '', ct.compl || '', ct.bairro || '', so(ct.fone), '', ct.email || '', so(ct.cod_mun)));
  out.push(real ? L('0110', '1', '1', '1', '') : L('0110', '2', '', '1', '2'));
  // participantes e itens de cada estabelecimento (itens genéricos por CFOP: o SPED Fiscal não traz o item das notas próprias)
  const itens = {}; const parts = {};
  const usaItem = (est, cf, dir) => { const cod = `CFOP${cf}`; (itens[est] ||= {})[cod] = L('0200', cod, `${dir === 'S' ? 'SAIDAS' : 'ENTRADAS'} CONSOLIDADAS DO CFOP ${cf}`, '', '', 'UN', '99', '', '', '', '', ''); return cod; };
  const usaPart = (est, linha, cod) => { (parts[est] ||= {})[cod] = linha; return cod; };
  // ---- bloco C (Real) / F550 (Presumido)
  const C = [], D = [], F = [];
  const dir = (cf) => cf.slice(0, 1);
  for (const E of estabs) {
    const sai = Object.values(E.sai).sort((a, b) => a.cf.localeCompare(b.cf) || a.mod.localeCompare(b.mod));
    if (real) {
      const cEst = [];
      for (const x of sai) {
        const cst = cstS(x.cf); const p = partes(x); const trib = TRIB.has(cst);
        if (DEV_COMPRA.has(x.cf)) R.devCompra = c2(R.devCompra + p.bc);
        if (trib) { R.deb.rec = c2(R.deb.rec + p.rec); R.deb.bc = c2(R.deb.bc + p.bc); }
        else if (COM_M400.has(cst)) R.nao[cst] = c2((R.nao[cst] || 0) + p.rec);
        const cod = usaItem(E.cnpj, x.cf, 'S');
        const vp = trib ? v2(p.bc * A.pis) : '0,00', vc = trib ? v2(p.bc * A.cof) : '0,00';
        cEst.push(L('C180', x.mod, ini, fim, cod, '', '', v2(p.rec)));
        cEst.push(L('C181', cst, x.cf, v2(p.rec), v2(trib ? p.exc : 0), trib ? v2(p.bc) : '0,00', trib ? A.tp : '0,0000', '', '', vp, cta('vendas')));
        cEst.push(L('C185', cst, x.cf, v2(p.rec), v2(trib ? p.exc : 0), trib ? v2(p.bc) : '0,00', trib ? A.tc : '0,0000', '', '', vc, cta('vendas')));
      }
      // entradas com crédito: um C190 por modelo e CFOP, um C191/C195 por fornecedor
      const ent = Object.values(E.ent).filter((x) => temCred(x.cf));
      const grupos = {}; for (const x of ent) (grupos[x.mod + '|' + x.cf] ||= []).push(x);
      for (const k of Object.keys(grupos).sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1]) || a.localeCompare(b))) {
        const [mod, cf] = k.split('|'); const ls = grupos[k]; const nat = natCredito(cf);
        const tot = c2(ls.reduce((t, x) => t + partes(x).rec, 0)); if (tot <= 0) continue;
        const cod = usaItem(E.cnpj, cf, 'E');
        cEst.push(L('C190', ['01', '1B', '04', '55'].includes(mod) ? mod : '55', ini, fim, cod, '', '', v2(tot)));
        const linhas = [];
        for (const x of ls.sort((a, b) => a.cnpj.localeCompare(b.cnpj))) {
          const p = partes(x); if (p.rec <= 0) continue;
          const c = (R.cred[nat] ||= { bc: 0 }); c.bc = c2(c.bc + p.bc);
          linhas.push([L('C191', x.cnpj, '50', cf, v2(p.rec), v2(p.exc), v2(p.bc), A.tp, '', '', v2(p.bc * A.pis), cta('compras')), L('C195', x.cnpj, '50', cf, v2(p.rec), v2(p.exc), v2(p.bc), A.tc, '', '', v2(p.bc * A.cof), cta('compras'))]);
        }
        for (const [a] of linhas) cEst.push(a); for (const [, b] of linhas) cEst.push(b);
      }
      if (cEst.length) { C.push(L('C010', E.cnpj, '1')); C.push(...cEst); }
      // fretes (CT-e de entrada): D100 com D101/D105
      if (G.fretes !== false && E.cte.length) {
        const dEst = [];
        for (const r of E.cte) {
          const pr = E.part[r[4]]; if (!pr || so(pr[5]).length !== 14) continue;
          const vs = num(r[18]) || num(r[15]); const bc = c2(vs - (icmsFora ? num(r[20]) : 0)); if (bc <= 0) continue;
          usaPart(E.cnpj, pr.slice(0, 14).join('|') + '|', pr[2]);
          const d = r.slice(0, 24); d[23] = d[23] || cta('fretes');
          dEst.push(d.join('|') + '|');
          dEst.push(L('D101', '2', v2(vs), '50', '03', v2(bc), A.tp, v2(bc * A.pis), cta('fretes')));
          dEst.push(L('D105', '2', v2(vs), '50', '03', v2(bc), A.tc, v2(bc * A.cof), cta('fretes')));
          const c = (R.cred['03'] ||= { bc: 0 }); c.bc = c2(c.bc + bc); R.fretes = c2(R.fretes + bc);
        }
        if (dEst.length) D.push(L('D010', E.cnpj), ...dEst);
      }
    } else {
      // Presumido: F550 por CFOP e CST
      const fEst = [];
      for (const x of sai) {
        const cst = cstS(x.cf); const p = partes(x); const trib = TRIB.has(cst);
        if (cst === '49') continue; // não é receita: fica fora do F550
        if (trib) { R.deb.rec = c2(R.deb.rec + p.rec); R.deb.bc = c2(R.deb.bc + p.bc); } else R.nao[cst] = c2((R.nao[cst] || 0) + p.rec);
        fEst.push(L('F550', v2(p.rec), cst, v2(trib ? p.exc : 0), trib ? v2(p.bc) : '0,00', trib ? A.tp : '0,0000', trib ? v2(p.bc * A.pis) : '0,00', cst, v2(trib ? p.exc : 0), trib ? v2(p.bc) : '0,00', trib ? A.tc : '0,0000', trib ? v2(p.bc * A.cof) : '0,00', x.mod === '65' ? '65' : x.mod === '55' ? '55' : '', x.cf, cta('vendas'), 'Gerado pelo apura. a partir do SPED Fiscal'));
      }
      if (fEst.length) F.push(L('F010', E.cnpj), ...fEst);
    }
  }
  // ---- bloco F: créditos sem nota (Real)
  const dRef = fim;
  if (real) {
    const fPor = {};
    const add = (est, l) => (fPor[est] ||= []).push(l);
    const f100 = (est, nat, valor, desc, conta, part = '') => { const bc = c2(valor); const c = (R.cred[nat] ||= { bc: 0 }); c.bc = c2(c.bc + bc); add(est, L('F100', '0', part, '', dRef, v2(valor), '50', v2(bc), A.tp, v2(bc * A.pis), '50', v2(bc), A.tc, v2(bc * A.cof), nat, '0', conta, '', desc)); };
    for (const E of estabs) {
      const q = G.porEstab?.[E.cnpj] || {};
      const en = c2(num(q.energia)); const al = c2(num(q.aluguel));
      if (en > 0) {
        const cn = so(q.energiaCnpj) || DISTRIB[E.uf]?.[0] || ''; const nm = q.energiaNome || DISTRIB[E.uf]?.[1] || 'DISTRIBUIDORA DE ENERGIA';
        if (cn.length === 14) f100(E.cnpj, '04', en, 'Energia eletrica consumida no estabelecimento', cta('energia'), usaPart(E.cnpj, L('0150', 'APU' + cn, nm.toUpperCase().slice(0, 100), '1058', cn, '', '', E.codMun || '', '', '', '', '', ''), 'APU' + cn));
        else R.semPart.push({ nat: '04', valor: en, desc: `Energia elétrica (${E.cnpj.slice(8, 12)})` });
      }
      if (al > 0) {
        const cn = so(q.locCnpj);
        if (cn.length === 14) f100(E.cnpj, '05', al, 'Aluguel de predio (pessoa juridica)', cta('aluguel'), usaPart(E.cnpj, L('0150', 'APU' + cn, (q.locNome || 'LOCADOR').toUpperCase().slice(0, 100), '1058', cn, '', '', E.codMun || '', '', '', '', '', ''), 'APU' + cn));
        else R.semPart.push({ nat: '05', valor: al, desc: `Aluguel de prédio sem CNPJ do locador (${E.cnpj.slice(8, 12)})` });
      }
    }
    const maq = c2(num(G.aluguelMaq)), serv = c2(num(G.servicos)), dep = c2(num(G.depreciacao));
    if (maq > 0) R.semPart.push({ nat: '06', valor: maq, desc: 'Aluguéis de máquinas e equipamentos' });
    if (serv > 0) R.semPart.push({ nat: '03', valor: serv, desc: 'Serviços tomados de PJ usados como insumo' });
    if (dep > 0) { const c = (R.cred['09'] ||= { bc: 0 }); c.bc = c2(c.bc + dep); add(m.cnpj, L('F120', '09', '03', '0', '1', v2(dep), '0,00', '50', v2(dep), A.tp, v2(dep * A.pis), '50', v2(dep), A.tc, v2(dep * A.cof), cta('depreciacao'), '', 'Depreciacao de maquinas e equipamentos')); }
    for (const est of [m.cnpj, ...Object.keys(fPor).filter((e) => e !== m.cnpj)]) if (fPor[est]) F.push(L('F010', est), ...fPor[est]);
  }
  // ---- 0140 de cada estabelecimento, com os seus participantes e itens
  for (const E of estabs) {
    out.push(L('0140', '', (E.nome || emp.razao || '').slice(0, 100), E.cnpj, E.uf || '', so(E.ie), E.codMun || '', so(E.im), ''));
    out.push(...Object.values(parts[E.cnpj] || {}));
    if (itens[E.cnpj]) { out.push(L('0190', 'UN', 'UNIDADE')); out.push(...Object.values(itens[E.cnpj]).sort()); }
  }
  // plano de contas usado (0500)
  const usadas = new Set(); const todasLinhas = [...C, ...D, ...F];
  for (const [k] of Object.entries(CONTAS_PADRAO)) if (cta(k) && todasLinhas.some((l) => l.endsWith('|' + cta(k) + '|') || l.includes('|' + cta(k) + '|'))) usadas.add(k);
  const vistas = new Set();
  for (const k of usadas) { const cod = cta(k); if (vistas.has(cod)) continue; vistas.add(cod); out.push(L('0500', `0101${fim.slice(4)}`, '04', 'A', '5', cod, (G.contas[k].nome || CONTAS_PADRAO[k][1]).toUpperCase().slice(0, 60), '', '')); }
  R.semConta = Object.keys(CONTAS_PADRAO).filter((k) => !cta(k));
  out.push(L('0990', '0'));
  // blocos A, C, D, F, I
  out.push(L('A001', '1'), L('A990', '2'));
  out.push(L('C001', C.length ? '0' : '1'), ...C, L('C990', '0'));
  out.push(L('D001', D.length ? '0' : '1'), ...D, L('D990', '0'));
  out.push(L('F001', F.length ? '0' : '1'), ...F, L('F990', '0'));
  out.push(L('I001', '1'), L('I990', '2'));
  // ---- bloco M
  const M = [];
  const descAj = (l) => l.map((x) => x.desc.split(' (')[0]).filter((x, i, a) => a.indexOf(x) === i).join('; ').slice(0, 180);
  const ap = {};
  const saldo = { pis: c2(num(G.saldoAnt?.pis)), cof: c2(num(G.saldoAnt?.cof)) };
  const lado = (t) => {
    const al = A[t]; const tx = t === 'pis' ? A.tp : A.tc; const r = { pis: ['M100', 'M105', 'M110', 'M200', 'M205', 'M210', 'M400', 'M410', '691201', '810902'], cof: ['M500', 'M505', 'M510', 'M600', 'M605', 'M610', 'M800', 'M810', '585601', '217201'] }[t];
    const deb = c2(R.deb.bc * al);
    if (real) {
      const bcCred = c2(Object.values(R.cred).reduce((s, x) => s + x.bc, 0));
      const vCred = c2(bcCred * al); const sp = c2(R.semPart.reduce((s, x) => s + c2(x.valor * al), 0)); const dv = c2(R.devCompra * al);
      const disp = c2(Math.max(0, vCred + sp - dv));
      const usaAnt = c2(Math.min(saldo[t], deb)); const usa = c2(Math.min(disp, deb - usaAnt)); const dev = c2(deb - usaAnt - usa);
      ap[t] = { deb, cred: vCred, ajAcr: sp, ajRed: dv, disp, usa, usaAnt, dev, sobra: c2(disp - usa), sobraAnt: c2(saldo[t] - usaAnt) };
      if (bcCred > 0 || sp > 0) {
        M.push(L(r[0], '101', '0', v2(bcCred), tx, '', '', v2(vCred), v2(sp), v2(Math.min(dv, vCred + sp)), '0,00', v2(disp), usa < disp ? '1' : '0', v2(usa), v2(disp - usa)));
        for (const [nat, x] of Object.entries(R.cred).sort()) if (x.bc > 0) M.push(L(r[1], nat, '50', v2(x.bc), '', v2(x.bc), v2(x.bc), '', '', ''));
        if (sp > 0) M.push(L(r[2], '1', v2(sp), '05', '', `Creditos sem documento informados no apura. (${descAj(R.semPart)})`, dRef));
        if (dv > 0) M.push(L(r[2], '0', v2(Math.min(dv, vCred + sp)), '05', '', 'Estorno do credito das devolucoes de compras do periodo', dRef));
      }
      M.push(L(r[3], v2(deb), v2(usa), v2(usaAnt), v2(dev), '0,00', '0,00', v2(dev), '0,00', '0,00', '0,00', '0,00', v2(dev)));
      if (dev > 0) M.push(L(r[4], '08', r[8], v2(dev)));
      if (R.deb.bc > 0) M.push(L(r[5], '01', v2(R.deb.rec), v2(R.deb.bc), '0,00', '0,00', v2(R.deb.bc), tx, '', '', v2(deb), '0,00', '0,00', '0,00', '0,00', v2(deb)));
    } else {
      ap[t] = { deb, cred: 0, disp: 0, usa: 0, usaAnt: 0, dev: deb, sobra: 0, sobraAnt: 0 };
      M.push(L(r[3], '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', '0,00', v2(deb), '0,00', '0,00', v2(deb), v2(deb)));
      if (deb > 0) M.push(L(r[4], '12', r[9], v2(deb)));
      if (R.deb.bc > 0) M.push(L(r[5], '51', v2(R.deb.rec), v2(R.deb.bc), '0,00', '0,00', v2(R.deb.bc), tx, '', '', v2(deb), '0,00', '0,00', '0,00', '0,00', v2(deb)));
    }
    for (const [cst, val] of Object.entries(R.nao).sort()) if (val > 0) { M.push(L(r[6], cst, v2(val), cta('vendas'), NOME_CST[cst])); M.push(L(r[7], '999', v2(val), cta('vendas'), NOME_CST[cst])); }
  };
  lado('pis'); const mPis = M.splice(0); lado('cof'); const mCof = M.splice(0);
  out.push(L('M001', '0'), ...mPis, ...mCof, L('M990', '0'));
  out.push(L('P001', '1'), L('P990', '2'));
  // ---- bloco 1: controle dos créditos (saldo do mês anterior e o que sobra deste mês)
  const um = [];
  const per = `${fim.slice(2, 4)}${fim.slice(4)}`;
  const l1100 = (reg, perApu, total, usado) => L(reg, perApu, '01', '', '101', v2(total), '0,00', v2(total), '0,00', '0,00', '0,00', v2(total), v2(usado), '0,00', '0,00', '0,00', '0,00', v2(total - usado));
  if (real) for (const [t, reg] of [['pis', '1100'], ['cof', '1500']]) {
    const a = ap[t];
    const perAnt = so(G.saldoAnt?.per);
    if (saldo[t] > 0) um.push(l1100(reg, perAnt.length === 6 ? perAnt : per, saldo[t], a.usaAnt));
    if (a.sobra > 0) um.push(l1100(reg, per, a.disp, a.usa));
  }
  const um1 = um.filter((l) => l.startsWith('|1100|')), um5 = um.filter((l) => l.startsWith('|1500|'));
  out.push(L('1001', um.length ? '0' : '1'), ...um1, ...um5, L('1990', '0'));
  const linhas = fechar(out);
  R.ap = ap; R.total = c2((ap.pis?.dev || 0) + (ap.cof?.dev || 0));
  R.credBc = c2(Object.values(R.cred).reduce((s, x) => s + x.bc, 0));
  if (!ct.nome || !so(ct.cpf)) R.avisos.push('Dados do contador (registro 0100) incompletos: preencha em “Preenchimento para geração de declarações”.');
  if (real && R.semConta.length) R.avisos.push('Contas contábeis sem código: o PVA pode exigir o código da conta nos registros do Lucro Real.');
  if (G.tipo === '1' && !so(G.recibo)) R.avisos.push('Retificadora sem o número do recibo da escrituração anterior.');
  return { texto: linhas.join('\r\n') + '\r\n', linhas, resumo: R };
}

// fecha os blocos (X990) e monta o bloco 9 com a contagem de cada registro
export function fechar(linhas) {
  const corpo = linhas.filter((l) => !/^\|9/.test(l));
  const nBloco = {}; for (const l of corpo) { const b = l[1]; nBloco[b] = (nBloco[b] || 0) + 1; }
  const out = corpo.map((l) => { const t = l.slice(1, 5); return /^[0A-Z1]990$/.test(t) ? L(t, String(nBloco[l[1]])) : l; });
  const cont = new Map(); for (const l of out) { const t = l.slice(1, 5); cont.set(t, (cont.get(t) || 0) + 1); }
  cont.set('9001', 1);
  const regs = [...cont.keys(), '9900', '9990', '9999'];
  const b9 = [L('9001', '0'), ...regs.map((t) => L('9900', t, String(t === '9900' ? regs.length : t === '9990' || t === '9999' ? 1 : cont.get(t))))];
  b9.push(L('9990', String(b9.length + 2)));
  const fim = [...out, ...b9]; fim.push(L('9999', String(fim.length + 1)));
  return fim;
}

// ------------------------------------------------------------------ conferência estrutural (o que o PVA recusa logo de cara)
const CAMPOS = { '0000': 13, '0001': 1, '0100': 13, '0110': 4, '0140': 8, '0150': 12, '0190': 2, '0200': 11, '0500': 8, '0990': 1, A001: 1, A990: 1, C001: 1, C010: 2, C180: 7, C181: 10, C185: 10, C190: 7, C191: 11, C195: 11, C990: 1, D001: 1, D010: 1, D100: 22, D101: 8, D105: 8, D990: 1, F001: 1, F010: 1, F100: 18, F120: 17, F550: 15, F990: 1, I001: 1, I990: 1, M001: 1, M100: 14, M105: 9, M110: 6, M200: 12, M205: 3, M210: 15, M400: 4, M410: 4, M500: 14, M505: 9, M510: 6, M600: 12, M605: 3, M610: 15, M800: 4, M810: 4, M990: 1, P001: 1, P990: 1, '1001': 1, '1100': 17, '1500': 17, '1990': 1, '9001': 1, '9900': 2, '9990': 1, '9999': 1 };
const PAI = { '0001': '0000', '0100': '0001', '0110': '0001', '0140': '0001', '0150': '0140', '0190': '0140', '0200': '0140', '0500': '0001', C010: 'C001', C180: 'C010', C181: 'C180', C185: 'C180', C190: 'C010', C191: 'C190', C195: 'C190', D010: 'D001', D100: 'D010', D101: 'D100', D105: 'D100', F010: 'F001', F100: 'F010', F120: 'F010', F550: 'F010', M100: 'M001', M105: 'M100', M110: 'M100', M200: 'M001', M205: 'M200', M210: 'M200', M400: 'M001', M410: 'M400', M500: 'M001', M505: 'M500', M510: 'M500', M600: 'M001', M605: 'M600', M610: 'M600', M800: 'M001', M810: 'M800', '1100': '1001', '1500': '1001' };
export function validarEstrutura(texto) {
  const ls = texto.split(/\r?\n/).filter(Boolean); const erros = []; const cont = {}; const bloco = {};
  const vistos = new Set();
  ls.forEach((l, i) => {
    if (!l.startsWith('|') || !l.endsWith('|')) { erros.push(`Linha ${i + 1}: fora do formato |…|`); return; }
    const r = l.split('|'); const t = r[1]; const n = r.length - 3;
    cont[t] = (cont[t] || 0) + 1; bloco[t[0]] = (bloco[t[0]] || 0) + 1;
    if (CAMPOS[t] === undefined) erros.push(`Linha ${i + 1}: registro ${t} não conferido`);
    else if (CAMPOS[t] !== n) erros.push(`Linha ${i + 1}: ${t} com ${n} campos (o leiaute pede ${CAMPOS[t]})`);
    if (PAI[t] && !vistos.has(PAI[t])) erros.push(`Linha ${i + 1}: ${t} sem o registro pai ${PAI[t]}`);
    vistos.add(t);
    if (/^[0A-Z1]990$/.test(t) && Number(r[2]) !== bloco[t[0]]) erros.push(`${t} diz ${r[2]} linhas, o bloco tem ${bloco[t[0]]}`);
    for (const x of r.slice(2, -1)) if (/^-?\d+,\d+$/.test(x) && x.startsWith('-')) erros.push(`Linha ${i + 1}: valor negativo em ${t}`);
  });
  for (const l of ls.filter((x) => x.startsWith('|9900|'))) { const r = l.split('|'); if ((cont[r[2]] || 0) !== Number(r[3])) erros.push(`9900 de ${r[2]} diz ${r[3]}, o arquivo tem ${cont[r[2]] || 0}`); }
  const r9999 = ls.at(-1).split('|'); if (Number(r9999[2]) !== ls.length) erros.push(`9999 diz ${r9999[2]} linhas, o arquivo tem ${ls.length}`);
  const ord = '0ACDFIMP19'; let ult = 0; for (const l of ls) { const o = ord.indexOf(l[1]); if (o < ult) { erros.push('Blocos fora de ordem'); break; } ult = o; }
  return erros;
}
