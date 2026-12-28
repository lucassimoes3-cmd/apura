// apura. — Simples Nacional: alíquota efetiva pelos Anexos I a V da LC 123/2006 (tabelas da LC 155/2016, em vigor desde 2018)
// Alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12. Serviços do Anexo V com Fator R de 28% ou mais vão para o Anexo III.
export const ANEXOS = {
  I: { nome: 'Anexo I · Comércio', faixas: [[180000, 4, 0], [360000, 7.3, 5940], [720000, 9.5, 13860], [1800000, 10.7, 22500], [3600000, 14.3, 87300], [4800000, 19, 378000]] },
  II: { nome: 'Anexo II · Indústria', faixas: [[180000, 4.5, 0], [360000, 7.8, 5940], [720000, 10, 13860], [1800000, 11.2, 22500], [3600000, 14.7, 85500], [4800000, 30, 720000]] },
  III: { nome: 'Anexo III · Serviços', faixas: [[180000, 6, 0], [360000, 11.2, 9360], [720000, 13.5, 17640], [1800000, 16, 35640], [3600000, 21, 125640], [4800000, 33, 648000]] },
  IV: { nome: 'Anexo IV · Serviços (limpeza, obras, advocacia…)', faixas: [[180000, 4.5, 0], [360000, 9, 8100], [720000, 10.2, 12420], [1800000, 14, 39780], [3600000, 22, 183780], [4800000, 33, 828000]] },
  V: { nome: 'Anexo V · Serviços (Fator R abaixo de 28%)', faixas: [[180000, 15.5, 0], [360000, 18, 4500], [720000, 19.5, 9900], [1800000, 20.5, 17100], [3600000, 23, 62100], [4800000, 30.5, 540000]] },
};
export const LIMITE = 4800000;
const r2 = (v) => Math.round(v * 100) / 100;

// rbt12: receita bruta dos 12 meses anteriores; receitaMes: receita do mês; folha12: folha dos 12 meses (para o Fator R)
export function simularSimples({ anexo = 'I', rbt12 = 0, receitaMes = 0, folha12 = null }) {
  rbt12 = Math.max(0, Number(rbt12) || 0); receitaMes = Math.max(0, Number(receitaMes) || 0);
  let usado = anexo; let fatorR = null;
  if (anexo === 'V' && folha12 != null && rbt12 > 0) { fatorR = Number(folha12) / rbt12; if (fatorR >= 0.28) usado = 'III'; }
  // empresa no primeiro ano: sem 12 meses de receita, a lei manda proporcionalizar (receita do mês × 12)
  const base = rbt12 > 0 ? rbt12 : receitaMes * 12;
  const fx = ANEXOS[usado].faixas; const k = Math.max(0, fx.findIndex(([teto]) => base <= teto));
  const [teto, nominal, deduzir] = base > LIMITE ? fx[fx.length - 1] : fx[k];
  const efetiva = base > 0 ? Math.max(0, (base * nominal / 100 - deduzir) / base) : nominal / 100;
  return {
    anexo: usado, anexoEscolhido: anexo, fatorR, faixa: base > LIMITE ? 6 : k + 1, teto, nominal, deduzir, base,
    efetiva: r2(efetiva * 10000) / 100, das: r2(receitaMes * efetiva), acimaLimite: base > LIMITE, sublimite: base > 3600000,
  };
}

// ======================================================================================================
// 1.28.2 — Apuração mensal do Simples Nacional (DAS): segregação das receitas e partilha por tributo.
// Partilha 2026: LC 123/2006, Anexos I a V (redação da LC 155/2016).
// Partilha 2027 e 2028: LC 214/2025, Anexos XVIII a XXII (a CBS e uma parcela do IBS entram no lugar do PIS e da COFINS).
// ======================================================================================================
const P26 = {
  I: [[5.5, 3.5, 12.74, 2.76, 41.5, 34], [5.5, 3.5, 12.74, 2.76, 41.5, 34], [5.5, 3.5, 12.74, 2.76, 42, 33.5], [5.5, 3.5, 12.74, 2.76, 42, 33.5], [5.5, 3.5, 12.74, 2.76, 42, 33.5], [13.5, 10, 28.27, 6.13, 42.1, 0]],
  II: [[5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32], [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32], [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32], [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32], [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32], [8.5, 7.5, 20.96, 4.54, 23.5, 35, 0]],
  III: [[4, 3.5, 12.82, 2.78, 43.4, 33.5], [4, 3.5, 14.05, 3.05, 43.4, 32], [4, 3.5, 13.64, 2.96, 43.4, 32.5], [4, 3.5, 13.64, 2.96, 43.4, 32.5], [4, 3.5, 12.82, 2.78, 43.4, 33.5], [35, 15, 16.03, 3.47, 30.5, 0]],
  IV: [[18.8, 15.2, 17.67, 3.83, 44.5], [19.8, 15.2, 20.55, 4.45, 40], [20.8, 15.2, 19.73, 4.27, 40], [17.8, 19.2, 18.9, 4.1, 40], [18.8, 19.2, 18.08, 3.92, 40], [53.5, 21.5, 20.55, 4.45, 0]],
  V: [[25, 15, 14.1, 3.05, 28.85, 14], [23, 15, 14.1, 3.05, 27.85, 17], [24, 15, 14.92, 3.23, 23.85, 19], [21, 15, 15.74, 3.41, 23.85, 21], [23, 12.5, 14.1, 3.05, 23.85, 23.5], [35, 15.5, 16.44, 3.56, 29.5, 0]],
};
const C26 = { I: ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ICMS'], II: ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'IPI', 'ICMS'], III: ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ISS'], IV: ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'ISS'], V: ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ISS'] };
const P27 = {
  I: [[5.5, 3.5, 15.33, 41.5, 34, 0.17], [5.5, 3.5, 15.33, 41.5, 34, 0.17], [5.5, 3.5, 15.33, 42, 33.5, 0.17], [5.5, 3.5, 15.33, 42, 33.5, 0.17], [5.5, 3.5, 15.33, 42, 33.5, 0.17], [13.58, 10.06, 34.02, 42.34, 0, 0]],
  II: [[5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15], [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15], [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15], [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15], [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15], [8.53, 7.53, 25.22, 23.59, 35.13, 0, 0]],
  III: [[4, 3.5, 15.43, 43.4, 33.5, 0.17], [4, 3.5, 16.91, 43.4, 32, 0.19], [4, 3.5, 16.42, 43.4, 32.5, 0.19], [4, 3.5, 16.42, 43.4, 32.5, 0.19], [4, 3.5, 15.43, 43.4, 33.5, 0.17], [35.09, 15.04, 19.29, 30.58, 0, 0]],
  IV: [[18.8, 15.2, 21.26, 44.5, 0.24], [19.8, 15.2, 24.73, 40, 0.27], [20.8, 15.2, 23.74, 40, 0.26], [17.8, 19.2, 22.75, 40, 0.25], [18.8, 19.2, 21.76, 40, 0.24], [53.71, 21.59, 24.7, 0, 0]],
  V: [[25, 15, 16.96, 28.85, 14, 0.19], [23, 15, 16.96, 27.85, 17, 0.19], [24, 15, 17.95, 23.85, 19, 0.2], [21, 15, 18.94, 23.85, 21, 0.21], [23, 12.5, 16.96, 23.85, 23.5, 0.19], [35.1, 15.54, 19.78, 29.58, 0, 0]],
};
const C27 = { I: ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ICMS', 'IBS'], II: ['IRPJ', 'CSLL', 'CBS', 'CPP', 'IPI', 'ICMS', 'IBS'], III: ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ISS', 'IBS'], IV: ['IRPJ', 'CSLL', 'CBS', 'ISS', 'IBS'], V: ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ISS', 'IBS'] };
// 6ª faixa em 2027 e 2028: a alíquota nominal cai 0,1 ponto (a parcela a deduzir não muda)
const NOMINAL6_2027 = { I: 18.9, II: 29.9, III: 32.9, IV: 32.9, V: 30.4 };
export const TRIBUTOS_ORDEM = ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CBS', 'IBS', 'CPP', 'IPI', 'ICMS', 'ISS'];
export const SUBLIMITE_PB = 3600000;

/** Percentual de repartição de cada tributo para o anexo, a faixa (1 a 6) e o ano. */
export function partilhaDe(anexo, faixa, ano) {
  const novo = ano >= 2027; const T = (novo ? P27 : P26)[anexo][faixa - 1]; const C = (novo ? C27 : C26)[anexo];
  return Object.fromEntries(C.map((c, i) => [c, T[i]]).filter(([, v]) => v > 0));
}
/** Faixa e alíquota efetiva pelo RBT12 (com a 6ª faixa de 2027). */
export function aliquotaDe(anexo, rbt12, ano) {
  const fx = ANEXOS[anexo].faixas; const base = Math.max(0, rbt12);
  let k = fx.findIndex(([teto]) => base <= teto); if (k < 0) k = fx.length - 1;
  let [teto, nominal, deduzir] = fx[k];
  if (k === 5 && ano >= 2027) nominal = NOMINAL6_2027[anexo];
  const efetiva = base > 0 ? Math.max(0, (base * nominal / 100 - deduzir) / base) : nominal / 100;
  return { faixa: k + 1, teto, nominal, deduzir, efetiva };
}
/** RBT12 do mês: soma dos 12 meses anteriores. Empresa com menos de 12 meses: média dos meses × 12 (1º mês: receita do mês × 12). */
export function rbt12De(comp, historico = {}, { inicio = '', receitaMes = 0 } = {}) {
  const [a, m] = comp.split('-').map(Number); const meses = []; const faltam = [];
  for (let i = 12; i >= 1; i--) { const d = new Date(a, m - 1 - i, 1); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; meses.push(k); }
  const ini = String(inicio || '').slice(0, 7);
  const validos = ini ? meses.filter((k) => k >= ini) : meses;
  for (const k of validos) if (historico[k] === undefined || historico[k] === null || historico[k] === '') faltam.push(k);
  const soma = validos.reduce((s, k) => s + (Number(historico[k]) || 0), 0);
  if (ini && validos.length < 12) {
    if (!validos.length) return { rbt12: r2(receitaMes * 12), proporcional: true, primeiroMes: true, meses: validos, faltam: [], soma: 0 };
    return { rbt12: r2(soma / validos.length * 12), proporcional: true, meses: validos, faltam, soma: r2(soma) };
  }
  return { rbt12: r2(soma), proporcional: false, meses: validos, faltam, soma: r2(soma) };
}

/**
 * Apura o DAS do mês.
 * receitas: [{ anexo: 'I'|'II'|'III'|'IV'|'V'|'V*' (sujeito ao Fator R), valor, st, mono, issRet, exporta, rotulo }]
 * Devolve os grupos (com a alíquota e o valor de cada tributo), os totais por tributo e o DAS.
 */
export function apurarSimples({ comp, rbt12, folha12 = null, receitas = [], sublimite = SUBLIMITE_PB }) {
  const ano = Number(comp.slice(0, 4));
  const fatorR = folha12 != null && rbt12 > 0 ? Number(folha12) / rbt12 : null;
  const avisos = [];
  if (rbt12 > LIMITE) avisos.push('RBT12 acima de R$ 4,8 milhões: a empresa ultrapassou o limite do Simples Nacional. Confira o desenquadramento.');
  const acimaSub = rbt12 > sublimite;
  if (acimaSub) avisos.push('RBT12 acima do sublimite de R$ 3,6 milhões: o ICMS e o ISS saem do DAS e são recolhidos à parte, pelas regras normais.');
  if (ano >= 2029) avisos.push('A partir de 2029 o IBS cresce na partilha: confira a tabela do ano no PGDAS-D.');
  const grupos = []; const tot = {};
  for (const rc of receitas) {
    const valor = r2(Number(rc.valor) || 0); if (!valor) continue;
    let anexo = rc.anexo;
    if (anexo === 'V*') anexo = fatorR != null && fatorR >= 0.28 ? 'III' : 'V';
    const al = aliquotaDe(anexo, rbt12, ano); const part = partilhaDe(anexo, al.faixa, ano);
    const pct = {}; for (const [t, p] of Object.entries(part)) pct[t] = al.efetiva * p / 100;
    // ISS efetivo limitado a 5%: o excesso vai para os demais tributos, na proporção da faixa
    if (pct.ISS > 0.05) {
      const exc = pct.ISS - 0.05; pct.ISS = 0.05;
      const outros = Object.keys(pct).filter((t) => t !== 'ISS' && t !== 'ICMS'); const somaP = outros.reduce((s, t) => s + part[t], 0);
      for (const t of outros) pct[t] += exc * part[t] / somaP;
    }
    const tira = new Set();
    if (rc.st) tira.add('ICMS');
    if (rc.mono && ano < 2027) { tira.add('PIS'); tira.add('COFINS'); }
    if (rc.issRet) tira.add('ISS');
    if (rc.exporta) ['ICMS', 'ISS', 'PIS', 'COFINS', 'CBS', 'IBS', 'IPI'].forEach((t) => tira.add(t));
    if (acimaSub) { tira.add('ICMS'); tira.add('ISS'); }
    const valores = {}; let das = 0;
    for (const t of Object.keys(pct)) { const v = tira.has(t) ? 0 : r2(valor * pct[t]); valores[t] = v; das += v; tot[t] = r2((tot[t] || 0) + v); }
    const aliqGrupo = valor ? r2(das) / valor : 0;
    grupos.push({ rotulo: rc.rotulo || ANEXOS[anexo].nome, anexo, anexoInformado: rc.anexo, valor, faixa: al.faixa, nominal: al.nominal, deduzir: al.deduzir, efetiva: al.efetiva,
      aliquotaAplicada: aliqGrupo, partilha: part, pct, valores, das: r2(das), st: !!rc.st, mono: !!rc.mono, issRet: !!rc.issRet, exporta: !!rc.exporta, tirados: [...tira] });
  }
  const receita = r2(grupos.reduce((s, g) => s + g.valor, 0));
  const das = r2(grupos.reduce((s, g) => s + g.das, 0));
  return { comp, ano, rbt12: r2(rbt12), fatorR, receita, das, aliquotaMedia: receita ? das / receita : 0, grupos, totais: tot, avisos, acimaSublimite: acimaSub, reforma: ano >= 2027 };
}

// ------------------------------------------------------------ leitura das notas do mês
const CF_IND = new Set(['101', '103', '105', '109', '111', '113', '116', '118', '122', '124', '125', '401', '402', '651', '652', '654']);
const CF_REV = new Set(['102', '104', '106', '110', '112', '114', '115', '117', '119', '120', '123', '403', '405', '653', '655', '656', '667']);
const CF_SERV = new Set(['933', '301', '302', '303', '304', '305', '306', '307', '351', '352', '353', '354', '355', '356', '357', '358', '359', '360']);
const CF_DEV_VENDA = new Set(['201', '202', '410', '411', '660', '661', '662']); // entradas: devolução de venda
const raiz = (c) => String(c || '').replace(/\D/g, '').slice(0, 8);
const ehST = (cst) => /^(10|30|60|70|201|202|203|500)$/.test(String(cst || ''));
const ehMono = (cstPis) => /^(0?4|0?6)$/.test(String(cstPis || ''));

/**
 * Classifica as notas (NF-e/NFC-e lidas pelo leitor do apura. e NFS-e) em receitas do Simples, devoluções e compras (só informativo).
 * emp: { cnpj, tipos }; anexoServico: 'III' | 'IV' | 'V*'
 */
export function classificarNotas({ nfe = [], nfse = [], emp, anexoServico = 'III', excluidas = new Set() }) {
  const R = raiz(emp.cnpj); const grupos = new Map(); const devol = []; const compras = []; const ignoradas = []; const notasReceita = [];
  const soma = (k, dados, v) => { const g = grupos.get(k) || { ...dados, valor: 0, notas: 0 }; g.valor = r2(g.valor + v); grupos.set(k, g); };
  for (const n of nfe) {
    const id = n.chave || `${n.emit?.cnpj}-${n.numero}`; if (excluidas.has(id)) continue;
    const emitida = raiz(n.emit?.cnpj) === R; const recebida = raiz(n.dest?.cnpj) === R;
    if (emitida && n.tpNF === '1') {
      let usou = 0;
      for (const it of n.itens || []) {
        const cf = String(it.cfop || ''); const fim = cf.slice(1); const exp = cf[0] === '7';
        const v = (it.vProd || 0) - (it.vDesc || 0) + (it.vFrete || 0) + (it.vSeg || 0) + (it.vOutro || 0);
        let anexo = null;
        if (CF_IND.has(fim)) anexo = 'II'; else if (CF_REV.has(fim)) anexo = 'I'; else if (CF_SERV.has(fim)) anexo = anexoServico;
        if (!anexo) continue;
        const st = ehST(it.cst); const mono = ehMono(it.cstPis);
        const k = [anexo, st, mono, exp].join('|');
        soma(k, { anexo, st, mono, exporta: exp, issRet: false }, v); usou += v;
      }
      if (usou > 0) notasReceita.push({ id, tipo: n.mod === '65' ? 'NFC-e' : 'NF-e', numero: n.numero, emissao: n.emissao, quem: n.dest?.nome || 'Consumidor', valor: r2(usou) });
      else ignoradas.push({ id, numero: n.numero, motivo: 'Sem CFOP de venda (remessa, transferência ou outra saída)' });
    } else if (emitida && n.tpNF === '0') {
      const v = (n.itens || []).filter((it) => CF_DEV_VENDA.has(String(it.cfop).slice(1))).reduce((s, it) => s + (it.vProd || 0) - (it.vDesc || 0) + (it.vFrete || 0) + (it.vOutro || 0), 0);
      if (v > 0) devol.push({ id, numero: n.numero, emissao: n.emissao, quem: n.dest?.nome || '', valor: r2(v), anexo: (n.itens || []).some((it) => CF_IND.has(String(it.cfop).slice(1).replace(/^20/, '10'))) ? 'II' : 'I' });
      else ignoradas.push({ id, numero: n.numero, motivo: 'Nota de entrada emitida pela empresa (não é devolução de venda)' });
    } else if (recebida && n.tpNF === '1') {
      const dev = (n.itens || []).filter((it) => /^(202|411|201|410)$/.test(String(it.cfop).slice(1)));
      if (dev.length) { const v = dev.reduce((s, it) => s + (it.vProd || 0) - (it.vDesc || 0) + (it.vFrete || 0) + (it.vOutro || 0), 0); devol.push({ id, numero: n.numero, emissao: n.emissao, quem: n.emit?.nome || '', valor: r2(v), anexo: 'I', doCliente: true }); }
      else compras.push({ id, tipo: 'NF-e', numero: n.numero, emissao: n.emissao, quem: n.emit?.nome || '', cnpj: n.emit?.cnpj || '', valor: r2(n.totais?.vNF || (n.itens || []).reduce((s, it) => s + (it.vProd || 0), 0)) });
    } else ignoradas.push({ id, numero: n.numero, motivo: 'A nota não é desta empresa (CNPJ diferente)' });
  }
  for (const x of nfse) {
    const id = x.chave || `${x.prest?.cnpj}-${x.numero}`; if (excluidas.has(id)) continue;
    if (raiz(x.prest?.cnpj) === R) {
      const v = r2((x.vServ || 0) - (x.vDesc || 0)); if (!v) continue;
      const exp = /export/i.test(x.tribISS || '');
      soma([anexoServico, 'serv', x.issRetido, exp].join('|'), { anexo: anexoServico, st: false, mono: false, issRet: !!x.issRetido, exporta: exp }, v);
      notasReceita.push({ id, tipo: 'NFS-e', numero: x.numero, emissao: x.emissao, quem: x.toma?.nome || '', valor: v, issRet: !!x.issRetido });
    } else if (raiz(x.toma?.cnpj) === R) compras.push({ id, tipo: 'NFS-e tomada', numero: x.numero, emissao: x.emissao, quem: x.prest?.nome || '', cnpj: x.prest?.cnpj || '', valor: r2(x.vServ || 0) });
    else ignoradas.push({ id, numero: x.numero, motivo: 'A NFS-e não é desta empresa (CNPJ diferente)' });
  }
  // devoluções de venda saem da receita do anexo de origem (comércio ou indústria)
  for (const d of devol) {
    const alvo = [...grupos.entries()].filter(([, g]) => g.anexo === d.anexo && !g.exporta).sort((a, b) => b[1].valor - a[1].valor)[0];
    if (alvo) alvo[1].valor = r2(Math.max(0, alvo[1].valor - d.valor)); else d.semGrupo = true;
  }
  const NOME = { I: 'Revenda de mercadorias', II: 'Venda de produção própria', III: 'Serviços', IV: 'Serviços (Anexo IV)', V: 'Serviços (Anexo V)', 'V*': 'Serviços (Fator R)' };
  const receitas = [...grupos.values()].filter((g) => g.valor > 0).map((g) => ({ ...g, rotulo: [NOME[g.anexo] || g.anexo, g.st ? 'com ICMS-ST' : '', g.mono ? 'monofásico' : '', g.issRet ? 'ISS retido' : '', g.exporta ? 'exportação' : ''].filter(Boolean).join(' · ') }));
  return { receitas, devolucoes: devol, compras, ignoradas, notasReceita };
}

// ------------------------------------------------------------ extrato do PGDAS-D (PDF): receitas dos meses anteriores
/** Lê o texto das páginas do extrato e devolve { pa, rbt12, meses: { 'AAAA-MM': valor } }. */
export function lerExtratoPgdas(paginas) {
  const linhas = paginas.map((p) => (Array.isArray(p) ? p.map((i) => (typeof i === 'string' ? i : i.s)).join(' ') : String(p))).join('\n');
  const t = linhas.replace(/\s+/g, ' ');
  const val = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
  const pa = (t.match(/Per[ií]odo de Apura[cç][aã]o(?:\s*\(PA\))?\s*:?\s*(\d{2})\/(\d{4})/i) || []).slice(1);
  const rbtM = t.match(/\(RBT12\)\s*:?\s*([\d.]+,\d{2})/i) || t.match(/RBT12[^\d]{0,60}([\d.]+,\d{2})/i);
  const meses = {};
  // trecho "Receitas Brutas Anteriores": períodos (MM/AAAA) e valores, na ordem em que aparecem
  const ini = t.search(/Receitas? Brutas? Anteriores/i);
  if (ini >= 0) {
    let trecho = t.slice(ini);
    const fim = trecho.search(/2\.3\)|Folha de Sal[aá]rios|Fator r|3\)\s*Resumo|Resumo da Declara/i); if (fim > 0) trecho = trecho.slice(0, fim);
    const partes = trecho.split(/Mercado Externo/i);
    partes.forEach((p, ix) => {
      const fila = [];
      for (const m of p.matchAll(/(\d{2})\/(\d{4})|(\d{1,3}(?:\.\d{3})*,\d{2})/g)) {
        if (m[1]) fila.push(`${m[2]}-${m[1]}`);
        else if (fila.length) { const k = fila.shift(); meses[k] = Math.round(((meses[k] || 0) + (ix > 0 ? val(m[3]) : val(m[3]))) * 100) / 100; }
      }
    });
  }
  return { pa: pa.length ? `${pa[1]}-${pa[0]}` : '', rbt12: rbtM ? val(rbtM[1]) : null, meses };
}
