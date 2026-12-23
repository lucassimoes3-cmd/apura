// apura. — PIS e COFINS: painel do demonstrativo (caixas com resumo e detalhe) e o Demonstrativo em PDF com opções
import { h, icon, compLonga } from '../ui.js';
import { calcular, c2, brl, explicaPerdcomp } from '../fiscal/piscofins.js';
import { abrirModal, imprimir } from './fronteira.js';

const ALQ = { pis: 0.0165, cof: 0.076 };
const fmtCNPJ = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const pct = (x) => (isFinite(x) ? (x * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%' : '—');
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const soma = (l, k) => l.reduce((t, x) => t + (Number(x[k]) || 0), 0);

// ------------------------------------------------------------------ dados do mês, a partir da planilha guardada
// destaques: filiais que funcionam como uma matriz (ex.: Galpão), [{ suf: '006106', nome: 'Galpão' }] — bloco próprio nos relatórios
export function dadosPC(P, seguir = true, destaques = []) {
  if (!P) return null;
  const K = calcular(P, { seguirPlanilha: seguir });
  const info = (suf) => P.cnpjs.find((c) => c.cnpj.slice(8) === suf) || {};
  const filiais0 = K.fil.map((f) => {
    const i = info(f.suf);
    return { suf: f.suf, rot: f.rot, fl: i.rot || '', uf: i.uf || '', vendas: f.B, icms: f.C, base: f.D, pis: f.E, cof: f.F, compras: f.H, ipi: f.I, icmsC: f.J, baseC: f.K, credPis: f.L + f.P + f.T, credCof: f.M + f.Q + f.U,
      aluguel: f.O, energia: f.S, deb: f.E + f.F, cred: f.L + f.P + f.T + f.M + f.Q + f.U, semMov: f.semMov };
  }).map((x) => ({ ...x, saldo: x.deb - x.cred }));
  const nomeDest = Object.fromEntries((destaques || []).map((d) => [d.suf, d.nome]));
  for (const x of filiais0) if (nomeDest[x.suf]) { x.dest = nomeDest[x.suf]; x.rotDest = `${x.dest} (${x.rot})`; }
  const filiais = filiais0.filter((x) => !x.dest);
  const dest = filiais0.filter((x) => x.dest);
  const rotul = (x) => x.rotDest || x.rot;
  const energiaMatriz = P.compCred.energia?.G || 0;
  const energia = [...(energiaMatriz ? [{ rot: 'Matriz', fl: 'Matriz', uf: info(P.cnpj.slice(8)).uf || '', valor: energiaMatriz }] : []), ...filiais0.filter((x) => x.energia > 0).map((x) => ({ rot: rotul(x), fl: x.fl, uf: x.uf, valor: x.energia }))]
    .map((x) => ({ ...x, pis: x.valor * ALQ.pis, cof: x.valor * ALQ.cof })).sort((a, b) => b.valor - a.valor);
  const alugueis = (P.alugueis || []).map((a) => ({ ...a, rot: (P.cnpjs.find((c) => c.rot === a.filial)?.cnpj || '').slice(8).replace(/^(\d{4})(\d{2})$/, '$1-$2'), pis: a.valor * ALQ.pis, cof: a.valor * ALQ.cof })).sort((a, b) => b.valor - a.valor);
  const vendasMatriz = K.deb.filter((l) => ['5101', '5401', '6101', '6401', '5102', '5403', '5405', '6102', '6403'].includes(l.cfop));
  const tot = {
    vendasFil: soma(filiais0, 'vendas'), icmsFil: soma(filiais0, 'icms'), baseFil: soma(filiais0, 'base'),
    vendasDem: soma(filiais, 'vendas'), icmsDem: soma(filiais, 'icms'), baseDem: soma(filiais, 'base'),
    vendasMat: soma(vendasMatriz, 'H'), icmsMat: soma(vendasMatriz, 'J'), baseMat: soma(vendasMatriz, 'K'),
    energia: soma(energia, 'valor'), aluguel: soma(alugueis, 'valor') || soma(filiais0, 'aluguel'), compras: soma(K.cred, 'H') + soma(filiais0, 'compras'),
  };
  // resultado por bloco: matriz, cada filial em destaque e as demais filiais (o total continua o mesmo)
  const blk = (x) => ({ deb: { pis: x.pis, cof: x.cof }, cred: { pis: x.credPis, cof: x.credCof } });
  const dem = { deb: { pis: K.filiais.deb.pis - soma(dest, 'pis'), cof: K.filiais.deb.cof - soma(dest, 'cof') }, cred: { pis: K.filiais.cred.pis - soma(dest, 'credPis'), cof: K.filiais.cred.cof - soma(dest, 'credCof') } };
  const blocos = [['Matriz e indústrias', K.matriz], ...dest.map((x) => [`${x.dest} · filial ${x.rot}`, blk(x)]), [dest.length ? `Demais filiais (${filiais.length})` : `Filiais (${filiais.length})`, dem]];
  return { P, K, filiais, todas: filiais0, dest, blocos, energia, alugueis, vendasMatriz, tot, seguir };
}

// ------------------------------------------------------------------ tabela com busca, filtro e ordenação (para o detalhe das caixas)
function tabela({ cols, linhas, busca = true, filtro = null, totais = true, ordem = null }) {
  let q = '', fv = '', ord = ordem || null, dir = -1;
  const tb = h('tbody'); const tf = h('tfoot'); const th = h('tr');
  const desenha = () => {
    let l = linhas.filter((x) => (!q || cols.some((c) => c.tipo !== 'moeda' && String(x[c.k] ?? '').toLowerCase().includes(q))) && (!fv || String(x[filtro.k]) === fv));
    if (ord) l = [...l].sort((a, b) => (typeof a[ord] === 'number' ? (a[ord] - b[ord]) * dir : String(a[ord] ?? '').localeCompare(String(b[ord] ?? '')) * dir));
    tb.replaceChildren(...l.map((x) => h('tr', null, ...cols.map((c) => h('td', { class: c.tipo === 'moeda' || c.tipo === 'pct' ? 'r num' : '' }, c.tipo === 'moeda' ? brl(x[c.k] || 0) : c.tipo === 'pct' ? pct(x[c.k]) : String(x[c.k] ?? ''))))));
    tf.replaceChildren(totais ? h('tr', { class: 'tot' }, ...cols.map((c, i) => h('td', { class: c.tipo === 'moeda' ? 'r num' : '' }, i === 0 ? `Total (${l.length})` : c.tipo === 'moeda' && c.soma !== false ? brl(soma(l, c.k)) : ''))) : '');
    th.replaceChildren(...cols.map((c) => h('th', { class: (c.tipo === 'moeda' || c.tipo === 'pct' ? 'r ' : '') + 'ord' + (ord === c.k ? ' on' : ''), onclick: () => { if (ord === c.k) dir = -dir; else { ord = c.k; dir = c.tipo === 'moeda' ? -1 : 1; } desenha(); } }, c.t, ord === c.k ? (dir < 0 ? ' ↓' : ' ↑') : '')));
  };
  desenha();
  const ufs = filtro ? [...new Set(linhas.map((x) => x[filtro.k]).filter(Boolean))].sort() : [];
  return h('div', null,
    busca || filtro ? h('div', { class: 'pctbar' }, busca ? h('input', { class: 'input', placeholder: 'Buscar…', oninput: (e) => { q = e.target.value.trim().toLowerCase(); desenha(); } }) : null,
      filtro ? h('select', { class: 'input', onchange: (e) => { fv = e.target.value; desenha(); } }, h('option', { value: '' }, filtro.t), ...ufs.map((u) => h('option', { value: u }, u))) : null) : null,
    h('div', { class: 'pctscroll' }, h('table', { class: 'tbl pctab pcdet' }, h('thead', null, th), tb, tf)));
}

// ------------------------------------------------------------------ caixas do painel
export function caixasPC({ D, Dant, guias = [], comp }) {
  if (!D) return [];
  const { K, filiais, energia, alugueis, tot, P } = D;
  const dest = D.dest || [], todas = D.todas || filiais;
  const recTot = K.cons.deb.pis + K.cons.deb.cof - K.cons.cred.pis - K.cons.cred.cof;
  const varia = (a, b) => (b ? (a - b) / b : NaN);
  const caixa = (id, ic, titulo, valor, linhas, detalhe) => h('button', { type: 'button', class: 'pccx', id: 'pccx-' + id, onclick: () => abrirModal(titulo, [detalhe()], [], true) },
    h('div', { class: 'pccxh' }, h('span', { class: 'pccxi' }, icon(ic, 16)), h('b', null, titulo)),
    h('strong', { class: 'num' }, valor), ...linhas.filter(Boolean).map((l) => h('small', null, l)), h('span', { class: 'pccxv' }, 'ver detalhes →'));
  const ant = Dant ? { energia: Dant.tot.energia, aluguel: Dant.tot.aluguel, vendas: Dant.tot.vendasFil + Dant.tot.vendasMat } : null;
  const vendas = tot.vendasFil + tot.vendasMat;
  const maiorE = energia[0], menorE = energia.filter((x) => x.valor > 0).at(-1);
  const top = [...filiais].sort((a, b) => b.saldo - a.saldo);
  const al = K.alertas;
  const credSem = [['energia', 'Energia elétrica (matriz)'], ['aluguel_maq', 'Aluguel de máquinas'], ['servicos_pj', 'Serviços de PJ (insumo)'], ['depreciacao', 'Depreciação'], ['estoque', 'Estoque de abertura']].map(([k, rot]) => ({ rot, base: P.compCred[k]?.G || 0, pis: K.comp[k]?.H || 0, cof: K.comp[k]?.I || 0 })).filter((x) => x.base);
  return [h('div', { class: 'pccxgrid' },
    caixa('receitas', 'chart', 'Receitas', brl(vendas), [[`Matriz ${brl(tot.vendasMat)}`, ...dest.map((x) => `${x.dest} ${brl(x.vendas)}`), `${dest.length ? 'demais filiais' : 'filiais'} ${brl(dest.length ? tot.vendasDem : tot.vendasFil)}`].join(' · '), `ICMS excluído ${brl(tot.icmsFil + tot.icmsMat)}`, ant ? `${pct(varia(vendas, ant.vendas))} sobre o mês anterior` : null], () => h('div', null,
      h('h4', { class: 'pcdh' }, 'Matriz e indústrias · débitos por CFOP'), tabela({ cols: [{ k: 'cfop', t: 'CFOP' }, { k: 'nome', t: 'Descrição' }, { k: 'H', t: 'Valor', tipo: 'moeda' }, { k: 'J', t: 'ICMS', tipo: 'moeda' }, { k: 'K', t: 'Base', tipo: 'moeda' }, { k: 'M', t: 'PIS', tipo: 'moeda' }, { k: 'O', t: 'COFINS', tipo: 'moeda' }], linhas: K.deb.filter((l) => l.H), busca: false }),
      ...dest.flatMap((x) => [h('h4', { class: 'pcdh' }, `${x.dest} · filial ${x.rot}`), tabela({ cols: [{ k: 'rot', t: 'Filial' }, { k: 'uf', t: 'UF' }, { k: 'vendas', t: 'Vendas', tipo: 'moeda' }, { k: 'icms', t: 'ICMS', tipo: 'moeda' }, { k: 'base', t: 'Base', tipo: 'moeda' }, { k: 'pis', t: 'PIS', tipo: 'moeda' }, { k: 'cof', t: 'COFINS', tipo: 'moeda' }], linhas: [x], busca: false, totais: false })]),
      h('h4', { class: 'pcdh' }, dest.length ? 'Demais filiais' : 'Filiais'), tabela({ cols: [{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'vendas', t: 'Vendas', tipo: 'moeda' }, { k: 'icms', t: 'ICMS', tipo: 'moeda' }, { k: 'base', t: 'Base', tipo: 'moeda' }, { k: 'pis', t: 'PIS', tipo: 'moeda' }, { k: 'cof', t: 'COFINS', tipo: 'moeda' }], linhas: filiais, filtro: { k: 'uf', t: 'Todas as UF' }, ordem: 'vendas' }))),
    ...dest.map((x) => caixa('dest-' + x.suf, 'conf', x.dest, brl(x.saldo), [`Filial ${x.rot}${x.uf ? ' · ' + x.uf : ''} · em destaque`, `Vendas ${brl(x.vendas)}`, `Débitos ${brl(x.deb)} · Créditos ${brl(x.cred)}`, x.saldo < 0 ? `Créditos reduzem ${brl(-x.saldo)} do imposto do grupo` : recTot > 0 ? `${pct(x.saldo / recTot)} do PIS + COFINS do grupo` : null], () => h('div', null,
      h('p', { class: 'small muted' }, `${x.dest} (filial ${x.rot}) em bloco próprio, como a matriz. A guia continua uma só, pela matriz.`),
      tabela({ cols: [{ k: 'r', t: 'Item' }, { k: 'v', t: 'Valor', tipo: 'moeda', soma: false }], linhas: [['Vendas', x.vendas], ['ICMS excluído', x.icms], ['Base do PIS e da COFINS', x.base], ['Débito de PIS', x.pis], ['Débito de COFINS', x.cof], ['Compras', x.compras], ['Crédito de PIS', x.credPis], ['Crédito de COFINS', x.credCof], ['Energia', x.energia], ['Aluguel', x.aluguel], ['PIS + COFINS do estabelecimento', x.saldo]].map(([r, v]) => ({ r, v })), busca: false, totais: false })))),
    caixa('energia', 'raio', 'Energia', brl(tot.energia), [`${energia.length} contas · média ${brl(energia.length ? tot.energia / energia.length : 0)}`, maiorE ? `Maior: ${maiorE.rot} ${brl(maiorE.valor)}` : null, menorE ? `Menor: ${menorE.rot} ${brl(menorE.valor)}` : null, ant ? `${pct(varia(tot.energia, ant.energia))} sobre o mês anterior` : null], () => h('div', null,
      h('p', { class: 'small muted' }, 'Ordenado da conta mais cara para a mais barata. Clique no título da coluna para reordenar.'),
      tabela({ cols: [{ k: 'rot', t: 'Estabelecimento' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'valor', t: 'Energia', tipo: 'moeda' }, { k: 'pis', t: 'Crédito PIS', tipo: 'moeda' }, { k: 'cof', t: 'Crédito COFINS', tipo: 'moeda' }], linhas: energia, filtro: { k: 'uf', t: 'Todas as UF' }, ordem: 'valor' }))),
    caixa('aluguel', 'conf', 'Aluguel', brl(tot.aluguel), [`${alugueis.length} contratos com pessoa jurídica`, alugueis[0] ? `Maior: ${alugueis[0].filial} ${brl(alugueis[0].valor)}` : null, ant ? `${pct(varia(tot.aluguel, ant.aluguel))} sobre o mês anterior` : null], () => {
      const antV = Object.fromEntries((Dant?.alugueis || []).map((a) => [a.filial + '|' + a.cnpj, a.valor]));
      const l = alugueis.map((a) => ({ ...a, anterior: antV[a.filial + '|' + a.cnpj] ?? null, dif: antV[a.filial + '|' + a.cnpj] != null ? a.valor - antV[a.filial + '|' + a.cnpj] : 0 }));
      return tabela({ cols: [{ k: 'filial', t: 'Loja' }, { k: 'rot', t: 'Filial' }, { k: 'uf', t: 'UF' }, { k: 'loja', t: 'Endereço' }, { k: 'titular', t: 'Locador' }, { k: 'cnpj', t: 'CNPJ' }, { k: 'valor', t: 'Valor', tipo: 'moeda' }, ...(Dant ? [{ k: 'dif', t: 'Mudou', tipo: 'moeda' }] : []), { k: 'pis', t: 'Créd. PIS', tipo: 'moeda' }, { k: 'cof', t: 'Créd. COFINS', tipo: 'moeda' }], linhas: l, filtro: { k: 'uf', t: 'Todas as UF' }, ordem: 'valor' });
    }),
    caixa('compras', 'cart', 'Compras e créditos', brl(K.cons.cred.pis + K.cons.cred.cof), [`Compras ${brl(tot.compras)}`, `Crédito PIS ${brl(K.cons.cred.pis)} · COFINS ${brl(K.cons.cred.cof)}`], () => h('div', null,
      h('h4', { class: 'pcdh' }, 'Matriz e indústrias · por CFOP'), tabela({ cols: [{ k: 'cfop', t: 'CFOP' }, { k: 'nome', t: 'Descrição' }, { k: 'H', t: 'Valor', tipo: 'moeda' }, { k: 'I', t: 'IPI', tipo: 'moeda' }, { k: 'J', t: 'ICMS', tipo: 'moeda' }, { k: 'K', t: 'Base', tipo: 'moeda' }, { k: 'M', t: 'PIS', tipo: 'moeda' }, { k: 'O', t: 'COFINS', tipo: 'moeda' }], linhas: K.cred.filter((l) => l.H), busca: false }),
      h('h4', { class: 'pcdh' }, 'Filiais com compras'), tabela({ cols: [{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'compras', t: 'Compras', tipo: 'moeda' }, { k: 'ipi', t: 'IPI', tipo: 'moeda' }, { k: 'icmsC', t: 'ICMS', tipo: 'moeda' }, { k: 'baseC', t: 'Base', tipo: 'moeda' }], linhas: todas.filter((x) => x.compras).map((x) => ({ ...x, rot: x.rotDest || x.rot })), busca: false }))),
    caixa('semnota', 'doc', 'Créditos sem nota', brl(soma(credSem, 'pis') + soma(credSem, 'cof')), credSem.slice(0, 3).map((x) => `${x.rot}: ${brl(x.base)}`), () => tabela({ cols: [{ k: 'rot', t: 'Crédito' }, { k: 'base', t: 'Base', tipo: 'moeda' }, { k: 'pis', t: 'PIS', tipo: 'moeda' }, { k: 'cof', t: 'COFINS', tipo: 'moeda' }], linhas: credSem, busca: false })),
    caixa('filiais', 'users', dest.length ? 'Demais filiais' : 'Filiais', `${filiais.length} lojas`, [top[0] ? `Mais imposto: ${top[0].rot} ${brl(top[0].saldo)}` : null, `Débitos ${brl(soma(filiais, 'deb'))}`, `Créditos ${brl(soma(filiais, 'cred'))}`], () => tabela({ cols: [{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'vendas', t: 'Vendas', tipo: 'moeda' }, { k: 'deb', t: 'Débitos', tipo: 'moeda' }, { k: 'cred', t: 'Créditos', tipo: 'moeda' }, { k: 'saldo', t: 'PIS + COFINS', tipo: 'moeda' }], linhas: filiais, filtro: { k: 'uf', t: 'Todas as UF' }, ordem: 'saldo' })),
    caixa('conf', 'alerta', 'Conferências', `${al.length} ponto(s)`, [al.filter((a) => a.tipo === 'filial').length ? `${al.filter((a) => a.tipo === 'filial').length} filiais com fórmula diferente` : 'Nenhuma filial com fórmula diferente', D.seguir ? 'Valores seguem a planilha' : 'Fórmulas corrigidas'], () => h('div', null, ...al.map((a) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, a.onde), a.celula ? h('span', { class: 'small muted' }, ' · ' + a.celula) : null, h('div', { class: 'small' }, a.texto || (a.formula ? `fórmula “=${a.formula}”` : ''))), a.planilha !== undefined ? h('div', { class: 'pcvals' }, h('div', { class: 'small' }, `planilha ${brl(a.planilha)}`), h('div', { class: 'small' }, `cálculo ${brl(a.correto)}`)) : null)))),
    caixa('guias', 'pend', 'Guias', brl(soma(guias, 'valor')), guias.map((g) => `${g.receita}-01 · ${brl(g.valor)} · vence ${dataBR(g.venc)}`), () => tabela({ cols: [{ k: 'cod', t: 'Código' }, { k: 'nome', t: 'Receita' }, { k: 'pa', t: 'Período' }, { k: 'v', t: 'Vencimento' }, { k: 'valor', t: 'Valor', tipo: 'moeda' }], linhas: guias.map((g) => ({ ...g, cod: g.receita + '-01', pa: comp.split('-').reverse().join('/'), v: dataBR(g.venc) })), busca: false })),
  )];
}

// ------------------------------------------------------------------ Demonstrativo em PDF, com opções
const SECOES = [
  ['consolidacao', 'Resultado (matriz, filiais e consolidação)', false],
  ['destaques', 'Filiais em destaque (ex.: Galpão)', false],
  ['receitas', 'Receitas', true], ['compras', 'Compras e créditos', true], ['semnota', 'Créditos sem nota', false],
  ['energia', 'Energia', true], ['aluguel', 'Aluguel', true], ['filiais', 'Filiais', true],
  ['comparativo', 'Comparativo com o mês anterior', false], ['guias', 'Guias a pagar', false], ['conferencias', 'Conferências da planilha', false],
];
export function opcoesRelatorioPC({ emp, comp, D, Dant, guias, quem }) {
  const op = Object.fromEntries(SECOES.map(([k]) => [k, { on: k !== 'conferencias', det: true }]));
  const lista = h('div', { class: 'rpops' });
  const desenha = () => lista.replaceChildren(...SECOES.map(([k, rot, temDet]) => h('div', { class: 'rpop' + (op[k].on ? ' on' : '') },
    h('label', null, h('input', { type: 'checkbox', checked: op[k].on, onchange: (e) => { op[k].on = e.target.checked; desenha(); } }), h('span', null, rot)),
    temDet ? h('div', { class: 'seg sm' }, ...[[true, 'Detalhado'], [false, 'Resumido']].map(([v, t]) => h('button', { type: 'button', class: op[k].det === v ? 'on' : '', disabled: !op[k].on, onclick: () => { op[k].det = v; desenha(); } }, t))) : h('span', { class: 'small muted' }, k === 'conferencias' ? 'uso interno' : ''))));
  const preset = (det) => { for (const [k] of SECOES) { op[k].on = k !== 'conferencias'; op[k].det = det; } desenha(); };
  desenha();
  const titulo = `Demonstrativo PIS e COFINS ${comp.split('-').reverse().join('-')} - ${emp.razao}`;
  const gerar = () => imprimirRel(relatorioPC({ emp, comp, D, Dant, guias, op, quem }), titulo, emp, comp);
  const previa = () => abrirModal('Prévia do demonstrativo', [h('div', { class: 'rpprev' }, relatorioPC({ emp, comp, D, Dant, guias, op, quem }))], [['Gerar PDF', gerar, 'primary']], true);
  abrirModal('Demonstrativo de Apuração do PIS e da COFINS', [
    h('div', { class: 'rpatal' }, h('span', { class: 'small muted' }, 'Atalhos'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => preset(true) }, 'Completo'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => preset(false) }, 'Resumido')),
    h('div', { class: 'small muted', style: { margin: '2px 0 10px' } }, 'Capa e resumo sempre entram. Marque o que mais entra e escolha detalhado ou resumido.'), lista,
  ], [['Prévia', previa], ['Gerar PDF', gerar, 'primary']], true);
}
function imprimirRel(doc, titulo, emp, comp) {
  document.getElementById('rp-page')?.remove();
  const st = document.createElement('style'); st.id = 'rp-page';
  const q = (t) => JSON.stringify(t).replace(/</g, '');
  st.textContent = `@media print { @page { size: A4 portrait; margin: 14mm 13mm 16mm; @bottom-left { content: ${q(`${emp.razao} · PIS e COFINS ${comp.split('-').reverse().join('/')}`)}; font: 7.5pt Inter, Arial, sans-serif; color: #6B7280; width: 70%; white-space: nowrap; } @bottom-right { content: "apura.  ·  Página " counter(page) " de " counter(pages); font: 7.5pt Inter, Arial, sans-serif; color: #6B7280; width: 30%; white-space: nowrap; } } @page :first { @bottom-left { content: none; } @bottom-right { content: none; } } }`;
  document.head.appendChild(st);
  imprimir(doc, titulo);
}
export function relatorioPC({ emp, comp, D, Dant, guias = [], op, quem }) {
  const { K, filiais, energia, alugueis, tot, P } = D;
  const dest = D.dest || [], todas = D.todas || filiais;
  op = { destaques: { on: true, det: true }, ...op };
  const per = comp.split('-').reverse().join('/');
  const T = (cols, linhas, { total = true, cls = '' } = {}) => h('table', { class: 'rpt ' + cls },
    h('thead', null, h('tr', null, ...cols.map((c) => h('th', { class: c.m ? 'r' : '' }, c.t)))),
    h('tbody', null, ...linhas.map((x) => h('tr', null, ...cols.map((c) => h('td', { class: c.m ? 'r' : '' }, c.m ? brl(x[c.k] || 0) : String(x[c.k] ?? '')))))),
    total ? h('tfoot', null, h('tr', null, ...cols.map((c, i) => h('td', { class: c.m ? 'r' : '' }, i === 0 ? 'Total' : c.m && c.s !== false ? brl(soma(linhas, c.k)) : '')))) : null);
  // o título da seção fica sempre junto do primeiro bloco (não sobra título sozinho no fim da página)
  const S = (num, titulo, sub, ...corpo) => { const c = corpo.filter(Boolean); return h('section', { class: 'rps' }, h('div', { class: 'rpjunto' }, h('div', { class: 'rpsh' }, h('span', { class: 'rpn' }, String(num).padStart(2, '0')), h('div', null, h('h2', null, titulo), sub ? h('p', null, sub) : null)), c[0] || null), ...c.slice(1)); };
  const KPI = (rot, v, sub, cls) => h('div', { class: 'rpk ' + (cls || '') }, h('small', null, rot), h('b', null, v), sub ? h('span', null, sub) : null);
  const venc = guias[0]?.venc;
  let n = 0; const sec = [];
  // capa
  const capa = h('section', { class: 'rpcapa' },
    h('div', { class: 'rplogo' }, 'apura', h('i', null, '.')),
    h('div', { class: 'rpct' }, h('small', null, 'Demonstrativo de Apuração'), h('h1', null, 'PIS e COFINS'), h('p', null, `Competência ${compLonga(comp)} · regime não cumulativo`)),
    h('div', { class: 'rpemp' }, h('b', null, emp.razao), h('span', null, `CNPJ ${fmtCNPJ(emp.cnpj)}`), h('span', null, dest.length ? `Matriz, ${dest.map((x) => x.dest).join(', ')} e ${filiais.length} filiais` : `Matriz e ${filiais.length} filiais`)),
    h('div', { class: 'rpres' },
      KPI('PIS a recolher', brl(K.cons.rec.pis), 'Código 6912-01', 'az'), KPI('COFINS a recolher', brl(K.cons.rec.cof), 'Código 5856-01', 'az'),
      KPI('Total do mês', brl(Math.max(K.cons.rec.pis, 0) + Math.max(K.cons.rec.cof, 0)), venc ? `Vencimento ${dataBR(venc)}` : ''), KPI('Receita do mês', brl(tot.vendasFil + tot.vendasMat), `Base ${brl(tot.baseFil + tot.baseMat)}`)),
    h('div', { class: 'rpbars' }, ...[['Débitos', K.cons.deb.pis + K.cons.deb.cof, '#1F4E8C'], ['Créditos', K.cons.cred.pis + K.cons.cred.cof, '#1E8A55'], ['A recolher', K.cons.rec.pis + K.cons.rec.cof, '#0F2A4F']].map(([r, v, c], _i, arr) => h('div', { class: 'rpbar' }, h('span', null, r), h('div', null, h('i', { style: { width: `${Math.max(2, (v / Math.max(...arr.map((x) => x[1]))) * 100)}%`, background: c } })), h('b', null, brl(v))))),
    h('div', { class: 'rpemis' }, `Emitido em ${new Date().toLocaleDateString('pt-BR')}${quem ? ' por ' + quem : ''} · ${D.seguir ? 'valores conforme a planilha de apuração' : 'fórmulas da planilha corrigidas'}`));
  if (op.consolidacao.on) sec.push(S(++n, 'Resultado', 'Débitos, créditos e valor a recolher', T([{ k: 'r', t: '' }, { k: 'dp', t: 'Débito PIS', m: 1 }, { k: 'cp', t: 'Crédito PIS', m: 1 }, { k: 'rp', t: 'Saldo PIS', m: 1 }, { k: 'dc', t: 'Débito COFINS', m: 1 }, { k: 'cc', t: 'Crédito COFINS', m: 1 }, { k: 'rc', t: 'Saldo COFINS', m: 1 }],
    (D.blocos || [['Matriz e indústrias', K.matriz], ['Filiais', K.filiais]]).map(([r, x]) => ({ r, dp: x.deb.pis, cp: x.cred.pis, rp: x.deb.pis - x.cred.pis, dc: x.deb.cof, cc: x.cred.cof, rc: x.deb.cof - x.cred.cof })), { total: true }),
    h('div', { class: 'rpfim' }, h('span', null, K.perdcomp?.itens.length ? 'Valor a recolher no mês (depois das compensações)' : 'Valor a recolher no mês'), h('b', null, `PIS ${brl(K.cons.rec.pis)} · COFINS ${brl(K.cons.rec.cof)}`))));
  // compensações por PER/DCOMP: sempre entram quando houver (explicam o valor a recolher)
  const X = K.perdcomp;
  if (X?.itens.length) sec.push(S(++n, 'Compensações (PER/DCOMP)', 'Débitos do mês extintos por compensação declarada em PER/DCOMP',
    h('div', { class: 'rpres3' }, KPI('Total compensado', brl(X.total), `${X.itens.length} lançamento${X.itens.length > 1 ? 's' : ''}`), KPI('PIS quitado', brl(X.quita.pis), `a recolher ${brl(K.cons.rec.pis)}`), KPI('COFINS quitada', brl(X.quita.cof), `a recolher ${brl(K.cons.rec.cof)}`)),
    T([{ k: 'n', t: '#' }, { k: 'num', t: 'Nº do PER/DCOMP' }, { k: 'trib', t: 'Lançado em' }, { k: 'valor', t: 'Valor', m: 1 }], X.itens.map((i, k) => ({ n: String(k + 1), num: i.num || 'não informado', trib: i.trib === 'pis' ? 'PIS 6912' : 'COFINS 5856', valor: i.valor }))),
    T([{ k: 'r', t: '' }, { k: 'p', t: 'PIS', m: 1 }, { k: 'c', t: 'COFINS', m: 1 }], [{ r: 'Débito do mês (débitos − créditos)', p: Math.max(X.saldo.pis, 0), c: Math.max(X.saldo.cof, 0) }, { r: 'Quitado por PER/DCOMP', p: X.quita.pis, c: X.quita.cof }, { r: 'A recolher', p: Math.max(K.cons.rec.pis, 0), c: Math.max(K.cons.rec.cof, 0) }], { total: false }),
    h('div', { class: 'rpexp' }, ...explicaPerdcomp(K).map((t) => h('p', null, t)))));
  if (op.destaques.on) {
    const recTot = K.cons.deb.pis + K.cons.deb.cof - K.cons.cred.pis - K.cons.cred.cof;
    for (const x of dest) sec.push(S(++n, x.dest, `Filial ${x.rot}${x.uf ? ' · ' + x.uf : ''} · em bloco próprio, como a matriz (a guia é uma só, pela matriz)`,
      h('div', { class: 'rpres3' }, KPI('Vendas', brl(x.vendas), `Base ${brl(x.base)}`), KPI('PIS + COFINS', brl(x.saldo), `Débitos ${brl(x.deb)} · créditos ${brl(x.cred)}`), x.saldo < 0 ? KPI('Efeito no grupo', brl(x.saldo), 'os créditos reduzem o imposto do mês') : KPI('Peso no grupo', recTot > 0 ? pct(x.saldo / recTot) : '—', 'do PIS + COFINS do mês')),
      T([{ k: 'r', t: '' }, { k: 'p', t: 'PIS', m: 1 }, { k: 'c', t: 'COFINS', m: 1 }], [{ r: 'Débitos (vendas sem o ICMS)', p: x.pis, c: x.cof }, { r: 'Créditos (compras, energia e aluguel)', p: x.credPis, c: x.credCof }, { r: 'Saldo do estabelecimento', p: x.pis - x.credPis, c: x.cof - x.credCof }], { total: false }),
      T([{ k: 'r', t: 'Item' }, { k: 'v', t: 'Valor', m: 1 }], [['Vendas', x.vendas], ['ICMS excluído', x.icms], ['Compras', x.compras], ['Energia', x.energia], ['Aluguel', x.aluguel]].map(([r, v]) => ({ r, v })), { total: false })));
  }
  if (op.receitas.on) sec.push(S(++n, 'Receitas', 'Vendas do mês, com o ICMS excluído da base (STF, Tema 69)',
    h('div', { class: 'rpres3' }, KPI('Vendas', brl(tot.vendasFil + tot.vendasMat)), KPI('ICMS excluído', brl(tot.icmsFil + tot.icmsMat)), KPI('Base do PIS e da COFINS', brl(tot.baseFil + tot.baseMat))),
    T([{ k: 'r', t: '' }, { k: 'v', t: 'Vendas', m: 1 }, { k: 'i', t: 'ICMS', m: 1 }, { k: 'b', t: 'Base', m: 1 }], [{ r: 'Matriz e indústrias', v: tot.vendasMat, i: tot.icmsMat, b: tot.baseMat }, ...dest.map((x) => ({ r: `${x.dest} · filial ${x.rot}`, v: x.vendas, i: x.icms, b: x.base })), { r: `${dest.length ? 'Demais filiais' : 'Filiais'} (${filiais.length})`, v: dest.length ? tot.vendasDem : tot.vendasFil, i: dest.length ? tot.icmsDem : tot.icmsFil, b: dest.length ? tot.baseDem : tot.baseFil }]),
    op.receitas.det ? h('div', null, h('h3', null, 'Matriz e indústrias · débitos por CFOP'), T([{ k: 'cfop', t: 'CFOP' }, { k: 'nome', t: 'Descrição' }, { k: 'H', t: 'Valor', m: 1 }, { k: 'J', t: 'ICMS', m: 1 }, { k: 'K', t: 'Base', m: 1 }, { k: 'M', t: 'PIS', m: 1 }, { k: 'O', t: 'COFINS', m: 1 }], K.deb.filter((l) => l.H)),
      h('h3', null, dest.length ? 'Demais filiais' : 'Filiais'), T([{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'vendas', t: 'Vendas', m: 1 }, { k: 'icms', t: 'ICMS', m: 1 }, { k: 'base', t: 'Base', m: 1 }, { k: 'pis', t: 'PIS', m: 1 }, { k: 'cof', t: 'COFINS', m: 1 }], filiais.filter((x) => x.vendas), { cls: 'mini' })) : null));
  const credSem = [['energia', 'Energia elétrica (matriz)'], ['aluguel_maq', 'Aluguel de máquinas e equipamentos'], ['servicos_pj', 'Serviços de pessoa jurídica (insumo)'], ['depreciacao', 'Depreciação do ativo imobilizado'], ['estoque', 'Estoque de abertura (0,65% e 3%)']].map(([k, r]) => ({ r, b: P.compCred[k]?.G || 0, p: K.comp[k]?.H || 0, c: K.comp[k]?.I || 0 })).filter((x) => x.b);
  if (op.compras.on) {
    const ordem = ['industrializacao', 'comercializacao', 'insumos', 'fretes', 'dev_ind', 'dev_com'];
    const lin = ordem.filter((k) => K.comp[k]?.G).map((k) => ({ r: P.compCred[k]?.rotulo || k, b: K.comp[k].G, p: K.comp[k].H, c: K.comp[k].I }));
    sec.push(S(++n, 'Compras e créditos', 'Créditos sobre compras, sem IPI e ICMS', T([{ k: 'r', t: 'Composição' }, { k: 'b', t: 'Base', m: 1 }, { k: 'p', t: 'Crédito PIS', m: 1 }, { k: 'c', t: 'Crédito COFINS', m: 1 }], lin),
      op.compras.det ? h('div', null, h('h3', null, 'Matriz e indústrias · por CFOP'), T([{ k: 'cfop', t: 'CFOP' }, { k: 'nome', t: 'Descrição' }, { k: 'H', t: 'Valor', m: 1 }, { k: 'I', t: 'IPI', m: 1 }, { k: 'J', t: 'ICMS', m: 1 }, { k: 'K', t: 'Base', m: 1 }, { k: 'M', t: 'PIS', m: 1 }, { k: 'O', t: 'COFINS', m: 1 }], K.cred.filter((l) => l.H), { cls: 'mini' }),
        todas.some((x) => x.compras) ? h('div', null, h('h3', null, 'Filiais com compras'), T([{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'compras', t: 'Compras', m: 1 }, { k: 'ipi', t: 'IPI', m: 1 }, { k: 'icmsC', t: 'ICMS', m: 1 }, { k: 'baseC', t: 'Base', m: 1 }], todas.filter((x) => x.compras).map((x) => ({ ...x, rot: x.rotDest || x.rot })))) : null) : null));
  }
  if (op.semnota.on && credSem.length) sec.push(S(++n, 'Créditos sem nota', 'Créditos permitidos pela Lei 10.833/2003 que não vêm de nota fiscal de compra', T([{ k: 'r', t: 'Crédito' }, { k: 'b', t: 'Base', m: 1 }, { k: 'p', t: 'PIS', m: 1 }, { k: 'c', t: 'COFINS', m: 1 }], credSem)));
  if (op.energia.on && energia.length) {
    const media = tot.energia / energia.length;
    sec.push(S(++n, 'Energia elétrica', 'Contas de energia do mês e o crédito gerado (1,65% e 7,6%)',
      h('div', { class: 'rpres3' }, KPI('Total de energia', brl(tot.energia), `${energia.length} contas`), KPI('Maior conta', brl(energia[0].valor), `${energia[0].rot}${energia[0].fl && energia[0].fl !== energia[0].rot ? ' · ' + energia[0].fl : ''}`), KPI('Média por conta', brl(media))),
      h('h3', null, op.energia.det ? 'Todas as contas, da mais cara para a mais barata' : 'As 10 contas mais caras'),
      T([{ k: 'rot', t: 'Estabelecimento' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'valor', t: 'Energia', m: 1 }, { k: 'pis', t: 'Crédito PIS', m: 1 }, { k: 'cof', t: 'Crédito COFINS', m: 1 }], op.energia.det ? energia : energia.slice(0, 10), { cls: op.energia.det ? 'mini' : '', total: op.energia.det })));
  }
  if (op.aluguel.on && (alugueis.length || tot.aluguel)) {
    const antV = Object.fromEntries((Dant?.alugueis || []).map((a) => [a.filial + '|' + a.cnpj, a.valor]));
    const l = alugueis.map((a) => ({ ...a, mud: antV[a.filial + '|' + a.cnpj] != null && antV[a.filial + '|' + a.cnpj] !== a.valor ? `${a.valor > antV[a.filial + '|' + a.cnpj] ? '+' : '−'}${brl(Math.abs(a.valor - antV[a.filial + '|' + a.cnpj]))}` : '' }));
    sec.push(S(++n, 'Aluguel', 'Aluguéis pagos a pessoa jurídica (crédito de 1,65% e 7,6%)',
      h('div', { class: 'rpres3' }, KPI('Total de aluguel', brl(tot.aluguel), `${alugueis.length} contratos`), KPI('Maior aluguel', alugueis[0] ? brl(alugueis[0].valor) : '—', alugueis[0]?.filial || ''), KPI('Crédito gerado', brl(tot.aluguel * (ALQ.pis + ALQ.cof)), 'PIS + COFINS')),
      op.aluguel.det ? T([{ k: 'filial', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'loja', t: 'Endereço' }, { k: 'titular', t: 'Locador' }, { k: 'cnpj', t: 'CNPJ' }, { k: 'valor', t: 'Valor', m: 1 }, ...(Dant ? [{ k: 'mud', t: 'Mudou' }] : [])], l)
        : T([{ k: 'filial', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'valor', t: 'Valor', m: 1 }], l)));
  }
  if (op.filiais.on) {
    const top = [...filiais].sort((a, b) => b.saldo - a.saldo);
    sec.push(S(++n, dest.length ? 'Demais filiais' : 'Filiais', op.filiais.det ? 'Débitos, créditos e o PIS + COFINS de cada loja' : 'As 15 filiais com mais PIS + COFINS',
      T([{ k: 'rot', t: 'Filial' }, { k: 'fl', t: 'Loja' }, { k: 'uf', t: 'UF' }, { k: 'vendas', t: 'Vendas', m: 1 }, { k: 'deb', t: 'Débitos', m: 1 }, { k: 'cred', t: 'Créditos', m: 1 }, { k: 'saldo', t: 'PIS + COFINS', m: 1 }], op.filiais.det ? top : top.slice(0, 15), { cls: 'mini', total: op.filiais.det })));
  }
  if (op.comparativo.on && Dant) {
    const linha = (r, a, b) => ({ r, a, b, v: a ? pct((b - a) / a) : '—' });
    const recA = Dant.K.cons.rec, recB = K.cons.rec;
    sec.push(S(++n, 'Comparativo com o mês anterior', `${compLonga(Dant.P.comp)} × ${compLonga(comp)}`,
      T([{ k: 'r', t: '' }, { k: 'a', t: compLonga(Dant.P.comp), m: 1 }, { k: 'b', t: compLonga(comp), m: 1 }, { k: 'v', t: 'Variação' }], [
        linha('Receita (vendas)', Dant.tot.vendasFil + Dant.tot.vendasMat, tot.vendasFil + tot.vendasMat), linha('Compras', Dant.tot.compras, tot.compras), linha('Energia', Dant.tot.energia, tot.energia), linha('Aluguel', Dant.tot.aluguel, tot.aluguel),
        linha('PIS a recolher', recA.pis, recB.pis), linha('COFINS a recolher', recA.cof, recB.cof)], { total: false })));
  }
  if (op.guias.on && guias.length) sec.push(S(++n, 'Guias a pagar', 'DARF do PIS e da COFINS do período',
    T([{ k: 'cod', t: 'Código' }, { k: 'nome', t: 'Receita' }, { k: 'pa', t: 'Período de apuração' }, { k: 'v', t: 'Vencimento' }, { k: 'valor', t: 'Valor', m: 1 }], guias.map((g) => ({ ...g, cod: g.receita + '-01', pa: per, v: dataBR(g.venc) }))),
    h('ol', { class: 'rppassos' }, h('li', null, 'Informar no MIT (DCTFWeb) o PIS/Pasep não cumulativo (6912-01) e a COFINS não cumulativa (5856-01) do período.'), h('li', null, 'Transmitir a DCTFWeb do mês.'), h('li', null, `Emitir o DARF pela DCTFWeb e pagar até ${dataBR(venc)}.`))));
  if (op.conferencias.on && K.alertas.length) sec.push(S(++n, 'Conferências da planilha', 'Pontos em que a planilha de apuração calculou diferente das regras',
    T([{ k: 'onde', t: 'Onde' }, { k: 'txt', t: 'O que foi visto' }, { k: 'planilha', t: 'Planilha', m: 1, s: false }, { k: 'correto', t: 'Cálculo', m: 1, s: false }], K.alertas.map((a) => ({ ...a, txt: a.texto || (a.formula ? `fórmula “=${a.formula}”` : '') })), { total: false, cls: 'mini' })));
  return h('div', { class: 'rpdoc' }, capa, ...sec,
    h('div', { class: 'rpnota' }, 'Demonstrativo preparado com base na planilha de apuração do PIS e da COFINS e nos arquivos fiscais do período (Lei 10.637/2002 e Lei 10.833/2003). Valores em reais.'));
}
