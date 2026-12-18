// apura. — Controladoria · Compras: Simulador de compra, Histórico de preços e Preço de venda (Custos e Resultado em construção)
import { h, icon, toast, fmtMoeda, fmtData } from '../ui.js';
import { custoReal, aliqInterestadual, impostosVenda, precoVenda, agruparPrecos, precosDeNotas, tomaCreditoIcms, naoCumulativo } from '../fiscal/compras.js';
import { lerArquivos } from '../fiscal/leitura.js';
import { segmento } from '../fiscal/biblioteca.js';
import { barras, contar } from './modulo.js';

const UFS = ['PB', 'PE', 'RN', 'CE', 'AL', 'BA', 'SE', 'PI', 'MA', 'SP', 'RJ', 'MG', 'ES', 'PR', 'SC', 'RS', 'GO', 'DF', 'MT', 'MS', 'PA', 'AM', 'TO', 'RO', 'AC', 'AP', 'RR'];
const SIM = {}; // simulação aberta por empresa (fica enquanto o sistema estiver aberto)
const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const campo = (rot, el) => h('label', { class: 'cpo' }, h('span', null, rot), el);
const inpNum = (val, on, ph = '0,00') => h('input', { class: 'input', inputmode: 'decimal', placeholder: ph, value: val ? String(val).replace('.', ',') : '', oninput: (e) => on(num(e.target.value)) });

function regimeTxt(emp) {
  const sg = segmento(emp.perfil_fiscal?.segmento);
  return [emp.regime, sg?.nome, tomaCreditoIcms(emp) ? 'toma crédito de ICMS' : 'sem crédito de ICMS', naoCumulativo(emp) ? 'PIS/COFINS não cumulativo' : null].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ Simulador de compra
export function viewSimulador({ S, cabecalho }) {
  const emp = S.empresa;
  const st = SIM[emp.id] ||= { produto: '', finalidade: 'revenda', st: false, mva: 0, monofasico: false, ofertas: [
    { nome: 'Fornecedor A', uf: emp.uf || 'PB', preco: 0, frete: 0, ipi: 0, simples: false, credSN: 0 },
    { nome: 'Fornecedor B', uf: 'SP', preco: 0, frete: 0, ipi: 0, simples: false, credSN: 0 },
    { nome: 'Fornecedor C', uf: 'PE', preco: 0, frete: 0, ipi: 0, simples: true, credSN: 2.56 }] };
  const res = h('div', { class: 'simres' });
  const calcular = () => {
    const rs = st.ofertas.map((o) => ({ o, r: custoReal({ ...o, st: st.st, mva: st.mva, finalidade: st.finalidade, monofasico: st.monofasico }, emp) }));
    const validos = rs.filter((x) => x.o.preco > 0); const melhor = validos.reduce((b, x) => (!b || x.r.total < b.r.total ? x : b), null);
    res.replaceChildren(...rs.map((x, i) => h('div', { class: 'simcard' + (x === melhor ? ' win' : ''), style: { animationDelay: (i * 60) + 'ms' } },
      x === melhor && validos.length > 1 ? h('span', { class: 'winb' }, 'Melhor compra') : null,
      h('div', { class: 'sh' }, h('span', { class: 'uf' }, x.o.uf), h('b', null, x.o.nome || 'Fornecedor ' + (i + 1)), x.o.simples ? h('span', { class: 'pill gray' }, 'Simples') : null),
      ...x.r.linhas.map(([t, v]) => h('div', { class: 'ln2' + (v < 0 ? ' cred' : '') }, h('span', null, t), h('b', null, (v < 0 ? '− ' : '') + fmtMoeda(Math.abs(v))))),
      h('div', { class: 'rs' }, h('small', null, 'Custo real por unidade'), h('strong', null, x.o.preco > 0 ? fmtMoeda(x.r.total) : '—'),
        melhor && x !== melhor && x.o.preco > 0 ? h('em', null, `+ ${fmtMoeda(x.r.total - melhor.r.total)} que a melhor`) : null))));
  };
  const linhaOferta = (o, i) => h('div', { class: 'oferta' },
    campo('Fornecedor', h('input', { class: 'input', value: o.nome, oninput: (e) => { o.nome = e.target.value; calcular(); } })),
    campo('UF', h('select', { class: 'input', onchange: (e) => { o.uf = e.target.value; calcular(); } }, ...UFS.map((u) => h('option', { value: u, selected: u === o.uf }, u)))),
    campo('Preço unitário', inpNum(o.preco, (v) => { o.preco = v; calcular(); })),
    campo('Frete por unidade', inpNum(o.frete, (v) => { o.frete = v; calcular(); })),
    campo('IPI %', inpNum(o.ipi, (v) => { o.ipi = v; calcular(); }, '0')),
    campo('Regime', h('select', { class: 'input', onchange: (e) => { o.simples = e.target.value === 's'; calcular(); } }, h('option', { value: 'n', selected: !o.simples }, 'Normal'), h('option', { value: 's', selected: o.simples }, 'Simples Nacional'))),
    o.simples ? campo('Crédito na nota %', inpNum(o.credSN, (v) => { o.credSN = v; calcular(); }, '0')) : h('div', { class: 'cpo muted small' }, `ICMS da nota: ${aliqInterestadual(o.uf, emp.uf || 'PB')}%`),
    st.ofertas.length > 1 ? h('button', { class: 'x', title: 'Tirar esta oferta', onclick: () => { st.ofertas.splice(i, 1); redesenha(); } }, '×') : null);
  const raiz = h('div');
  const redesenha = () => {
    const guardar = S.guardarSimulacao ? [h('button', { class: 'btn primary sm', id: 'sim-guardar', onclick: () => {
      const rs = st.ofertas.map((o) => ({ o, r: custoReal({ ...o, st: st.st, mva: st.mva, finalidade: st.finalidade, monofasico: st.monofasico }, emp) })).filter((x) => x.o.preco > 0);
      if (!rs.length) { toast('Informe o preço de ao menos uma oferta.'); return; }
      const melhor = rs.reduce((b, x) => (!b || x.r.total < b.r.total ? x : b), null);
      S.guardarSimulacao({ dados: JSON.parse(JSON.stringify(st)), demo: { titulo: 'Simulador de compra', kpis: [{ rotulo: 'Melhor compra', valor: `${melhor.o.nome} (${melhor.o.uf})`, tipo: 'txt', destaque: true }, { rotulo: 'Custo real por unidade', valor: Math.round(melhor.r.total * 100) }, { rotulo: 'Produto', valor: st.produto || '—', tipo: 'txt' }],
        grafico: { titulo: 'Custo real por unidade', itens: rs.map((x) => ({ rotulo: `${x.o.nome} (${x.o.uf})`, valor: Math.round(x.r.total * 100) })) },
        decisoes: [{ texto: `Finalidade: ${st.finalidade}${st.st ? ` · com ICMS-ST (MVA ${st.mva}%)` : ''}${st.monofasico ? ' · PIS/COFINS monofásico' : ''}`, base: regimeTxt(emp) }] } });
    } }, 'Guardar simulação')] : [];
    raiz.replaceChildren(h('div', { class: 'vin' }, cabecalho('Simulador de compra', regimeTxt(emp), guardar),
      h('div', { class: 'card simtop' },
        campo('Produto', h('input', { class: 'input', placeholder: 'Ex.: Óleo de soja 900 ml', value: st.produto, oninput: (e) => { st.produto = e.target.value; } })),
        campo('Finalidade', h('select', { class: 'input', onchange: (e) => { st.finalidade = e.target.value; calcular(); } }, ...[['revenda', 'Revenda'], ['insumo', 'Insumo / matéria-prima'], ['uso', 'Uso e consumo'], ['ativo', 'Ativo imobilizado']].map(([v, t]) => h('option', { value: v, selected: st.finalidade === v }, t)))),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: st.st, onchange: (e) => { st.st = e.target.checked; redesenha(); } }), 'Produto com ICMS-ST'),
        st.st ? campo('MVA %', inpNum(st.mva, (v) => { st.mva = v; calcular(); }, '0')) : null,
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: st.monofasico, onchange: (e) => { st.monofasico = e.target.checked; calcular(); } }), 'PIS/COFINS monofásico')),
      h('div', { class: 'ofertas' }, ...st.ofertas.map(linhaOferta), st.ofertas.length < 4 ? h('button', { class: 'btn ghost sm', onclick: () => { st.ofertas.push({ nome: 'Fornecedor ' + String.fromCharCode(65 + st.ofertas.length), uf: 'PB', preco: 0, frete: 0, ipi: 0, simples: false, credSN: 0 }); redesenha(); } }, '+ Outra oferta') : null),
      res,
      h('div', { class: 'small muted', style: { marginTop: '12px' } }, 'Estimativa para decidir a compra: considera a alíquota interna de 20% da PB, a interestadual (7%, 12% ou 4%), o Fronteira, a ST, a DIFAL e os créditos que a empresa pode tomar pelo regime e pelo segmento. Confira a NCM e os benefícios específicos antes de fechar.')));
    calcular();
  };
  redesenha();
  return raiz;
}

// ------------------------------------------------------------------ Histórico de preços
export async function viewPrecos({ S, cabecalho }) {
  const emp = S.empresa; const raiz = h('div', { class: 'vin' });
  let busca = ''; let aberto = null;
  const carregar = async () => agruparPrecos(await S.store.precos(emp.id).catch(() => []));
  let grupos = await carregar();
  const importar = () => { const i = h('input', { type: 'file', multiple: true, accept: '.xml,.zip', onchange: async () => {
    toast('Lendo as notas…'); const r = await lerArquivos([...i.files]); const l = precosDeNotas(r.notas, emp, S.comp, 'compras');
    await S.store.salvarPrecos(l); grupos = await carregar(); montar(); toast(`${l.length} item(ns) de compra registrados.`);
  } }); i.click(); };
  const MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const brl = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // gráfico com eixos: valores à esquerda, meses embaixo e o preço da última compra em destaque
  function grafico(g) {
    const cs = g.compras.slice(-12); const pts = cs.map((x) => Number(x.valor_unit));
    const w = 620, hh = 220, L = 52, R = 70, T = 14, B = 30;
    let max = Math.max(...pts), min = Math.min(...pts); if (max === min) { max += max * 0.05 || 1; min -= min * 0.05 || 1; }
    const folga = (max - min) * 0.1; max += folga; min = Math.max(0, min - folga);
    const X = (i) => (cs.length === 1 ? L + (w - L - R) / 2 : L + (i / (cs.length - 1)) * (w - L - R));
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (hh - T - B);
    const linhas = [0, 1, 2, 3, 4].map((k) => min + ((max - min) * k) / 4);
    const xy = pts.map((v, i) => [X(i), Y(v)]);
    const rotX = cs.map((x, i) => { const d = String(x.data); const m = MES[Number(d.slice(5, 7)) - 1] || ''; return [i, cs.length > 6 ? d.slice(8, 10) + '/' + d.slice(5, 7) : d.slice(8, 10) + ' ' + m.toLowerCase()]; })
      .filter(([i]) => cs.length <= 6 || i % Math.ceil(cs.length / 6) === 0 || i === cs.length - 1);
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${hh}`); s.setAttribute('class', 'hgraf');
    const [ux, uy] = xy[xy.length - 1];
    s.innerHTML = linhas.map((v) => `<path d="M${L} ${Y(v)}H${w - R + 12}" class="hgl"/><text x="${L - 8}" y="${Y(v) + 4}" class="hgy">${brl(v)}</text>`).join('')
      + rotX.map(([i, t]) => `<text x="${X(i)}" y="${hh - 8}" class="hgx">${esc(t)}</text>`).join('')
      + (xy.length > 1 ? `<polyline class="hl" points="${xy.map((p) => p.join(',')).join(' ')}" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : '')
      + xy.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" class="hpt"><title>${esc(fmtData(cs[i].data))} · ${esc(cs[i].fornecedor)} · ${esc(fmtMoeda(pts[i]))}</title></circle>`).join('')
      + `<g class="hult"><rect x="${Math.min(ux - 34, w - 80)}" y="${uy - 32}" width="76" height="22" rx="6"/><text x="${Math.min(ux - 34, w - 80) + 38}" y="${uy - 17}">${esc(fmtMoeda(pts[pts.length - 1]))}</text></g>`;
    return s;
  }
  function detalhe(g) {
    const ult = g.compras.slice().reverse().slice(0, 6);
    const media = g.compras.reduce((t, x) => t + Number(x.valor_unit), 0) / g.compras.length;
    return h('div', { class: 'pdin' },
      h('div', { class: 'pdgraf' }, h('b', null, 'Preço por unidade nas últimas compras'), grafico(g)),
      h('div', { class: 'pdult' }, h('b', null, 'Últimas compras'),
        h('table', { class: 'tbl pdtab' }, h('tbody', null, ...ult.map((x) => h('tr', null, h('td', { class: 'muted' }, fmtData(x.data).slice(0, 5)), h('td', null, x.fornecedor, x.uf ? h('span', { class: 'muted' }, ' · ' + x.uf) : null), h('td', { class: 'num muted' }, String(x.quantidade).replace('.', ',') + (g.unidade ? ' ' + g.unidade.toLowerCase() : '')), h('td', { class: 'num' }, h('b', null, fmtMoeda(Number(x.valor_unit)))))))),
        h('div', { class: 'pdres' }, `Média: ${fmtMoeda(media)} · menor: ${fmtMoeda(Number(g.melhor.valor_unit))} com ${g.melhor.fornecedor} em ${fmtData(g.melhor.data)}`)));
  }
  const linhas = new Map(); // chave -> elemento da linha (a lista é montada uma vez; abrir e buscar não redesenham)
  function alternar(chave) {
    const ant = aberto ? linhas.get(aberto) : null;
    if (ant) { ant.classList.remove('on'); ant.querySelector('.prow').setAttribute('aria-expanded', 'false'); }
    if (aberto === chave) { aberto = null; return; }
    aberto = chave; const el = linhas.get(chave); const g = grupos.find((x) => x.chave === chave);
    const caixa = el.querySelector('.pdet2 > div'); if (!caixa.firstChild) caixa.append(detalhe(g));
    void el.offsetWidth; el.classList.add('on'); el.querySelector('.prow').setAttribute('aria-expanded', 'true');
    // a linha fica onde está: só desce a tela se o detalhe ficar escondido embaixo
    setTimeout(() => { const r = el.getBoundingClientRect(); if (r.bottom > innerHeight) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 280);
  }
  function linha(g) {
    const corV = g.varia === null ? 'gray' : g.alerta ? 'amber' : g.varia > 0.05 ? 'red-t' : g.varia < -0.05 ? 'green-t' : 'gray';
    const el = h('div', { class: 'pitem' },
      h('button', { type: 'button', class: 'prow', 'aria-expanded': 'false', onclick: () => alternar(g.chave) },
        h('span', { class: 'pseta' }, icon('chev', 12)),
        h('div', { class: 'pn' }, h('b', { title: g.compras[g.compras.length - 1].original }, g.nome), h('small', null, `${g.compras.length} compra${g.compras.length === 1 ? '' : 's'} · ${g.fornecedores.length} fornecedor${g.fornecedores.length === 1 ? '' : 'es'}${g.ncm ? ' · NCM ' + g.ncm : ''}`)),
        h('div', { class: 'pv' }, h('b', null, fmtMoeda(g.ultimo)), h('small', null, g.unidade ? 'por ' + g.unidade.toLowerCase() : '')),
        g.varia !== null ? h('span', { class: g.alerta ? 'pill amber' : 'pvar ' + corV }, (g.varia > 0 ? '+' : '') + g.varia.toFixed(1).replace('.', ',') + '%') : h('span', { class: 'pvar gray' }, '—'),
        h('span', { class: 'pforn' }, g.melhor.fornecedor)),
      h('div', { class: 'pdet2' }, h('div')));
    el.dataset.busca = (g.nome + ' ' + g.fornecedores.join(' ') + ' ' + (g.ncm || '')).toLowerCase();
    linhas.set(g.chave, el); return el;
  }
  const lista = h('div', { class: 'plist plist2' });
  const vazioBusca = h('div', { class: 'small muted', style: { padding: '14px 18px', display: 'none' } }, 'Nenhum produto encontrado.');
  const filtrar = () => {
    const q = busca.trim().toLowerCase(); let n = 0;
    for (const el of linhas.values()) { const ok = !q || el.dataset.busca.includes(q); el.hidden = !ok; if (ok) n++; }
    vazioBusca.style.display = n ? 'none' : '';
  };
  function montar() {
    aberto = null; linhas.clear();
    const alertas = grupos.filter((g) => g.alerta).length;
    lista.replaceChildren(h('div', { class: 'phd' }, h('span'), h('span', null, 'Produto'), h('span', { class: 'r' }, 'Último preço'), h('span', { class: 'r' }, 'Variação'), h('span', null, 'Mais barato')),
      ...grupos.slice(0, 300).map(linha), vazioBusca);
    raiz.replaceChildren(cabecalho('Histórico de preços', grupos.length ? `${grupos.length} produto${grupos.length === 1 ? '' : 's'} · ${alertas} com aumento acima de 10%` : 'Preço de cada produto comprado, compra a compra', [h('button', { class: 'btn ghost sm', onclick: importar }, icon('upload', 14), 'Importar XMLs de compra')]),
      grupos.length ? h('div', { class: 'toolbar' }, h('input', { class: 'input', type: 'search', placeholder: 'Buscar produto, fornecedor ou NCM', value: busca, oninput: (e) => { busca = e.target.value; clearTimeout(filtrar.t); filtrar.t = setTimeout(filtrar, 120); } })) : null,
      grupos.length ? h('div', { class: 'card pcard' }, lista) : h('div', { class: 'card' }, h('div', { class: 'vazio2' }, icon('chart', 28), h('b', null, 'Nenhuma compra registrada ainda.'), h('p', null, 'As compras entram sozinhas quando você importa notas no Fronteira ou no SPED Fiscal. Você também pode importar os XMLs de compra aqui.'), h('button', { class: 'btn primary sm', onclick: importar }, 'Importar XMLs de compra'))));
    filtrar();
  }
  montar();
  return raiz;
}

// ------------------------------------------------------------------ Preço de venda
const PV = {};
export function viewPrecoVenda({ S, cabecalho }) {
  const emp = S.empresa;
  const st = PV[emp.id] ||= { custo: 0, margem: 20, despesas: 10, st: false, impostos: impostosVenda(emp) };
  const raiz = h('div'); const out = h('div');
  const calc = () => {
    const r = precoVenda(st.custo, st.margem, st.despesas, st.impostos);
    if (r.erro) { out.replaceChildren(h('div', { class: 'msg err slim' }, r.erro)); return; }
    const big = h('strong'); contar(big, Math.round(r.preco * 100), 'moeda', 600);
    out.replaceChildren(h('div', { class: 'pvres' }, h('div', { class: 'pvbig' }, h('small', null, 'Preço de venda sugerido'), big, h('em', null, `Markup de ${st.custo ? ((r.preco / st.custo - 1) * 100).toFixed(1).replace('.', ',') : '0'}% sobre o custo`)),
      h('div', { class: 'card' }, h('b', null, 'Para onde vai cada real do preço'), barras(r.partes.map(([t, v], i) => ({ rotulo: t, valor: Math.round(v * 100), cor: i === 0 ? '#B5C0D0' : t === 'Margem' ? 'var(--green)' : '' }))))));
  };
  const redesenha = () => raiz.replaceChildren(h('div', { class: 'vin' }, cabecalho('Preço de venda', regimeTxt(emp)),
    h('div', { class: 'pvgrid' },
      h('div', { class: 'card' },
        campo('Custo real da mercadoria (R$)', inpNum(st.custo, (v) => { st.custo = v; calc(); })),
        campo('Margem desejada (% do preço)', inpNum(st.margem, (v) => { st.margem = v; calc(); }, '0')),
        campo('Despesas fixas e variáveis (% do preço)', inpNum(st.despesas, (v) => { st.despesas = v; calc(); }, '0')),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: st.st, onchange: (e) => { st.st = e.target.checked; st.impostos = impostosVenda(emp, { st: st.st }); redesenha(); } }), 'Produto com ICMS-ST (ICMS já pago na compra)'),
        h('div', { class: 'pvsep' }, h('b', null, 'Impostos na venda'), h('small', null, 'Pelo regime e segmento da empresa. Pode ajustar.')),
        ...st.impostos.map((x) => campo(x[0], h('div', { class: 'insuf' }, inpNum(x[1], (v) => { x[1] = v; calc(); }, '0'), h('span', null, '%')))),
        h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'Dica: use o custo real do Simulador de compra, que já desconta os créditos.')),
      out)));
  redesenha(); calc();
  return raiz;
}

// ------------------------------------------------------------------ Resumo da empresa em Compras
export async function viewResumoCompras({ S, cabecalho, irPara }) {
  const emp = S.empresa;
  const grupos = agruparPrecos(await S.store.precos(emp.id).catch(() => []));
  const al = grupos.filter((g) => g.alerta).slice(0, 6);
  const card = (ic, t, sub, k) => h('button', { type: 'button', class: 'card clic mcard2', onclick: () => irPara(k) }, h('span', { class: 'mic' }, icon(ic, 20)), h('b', null, t), h('small', null, sub));
  return h('div', { class: 'vin' }, cabecalho(emp.razao, regimeTxt(emp)),
    h('div', { class: 'mgrid' }, card('cart', 'Simulador de compra', 'Compare fornecedores pelo custo real, com os impostos e créditos', 'simulador'), card('chart', 'Histórico de preços', `${grupos.length} ${grupos.length === 1 ? 'produto acompanhado' : 'produtos acompanhados'}`, 'precos'), card('tag', 'Preço de venda', 'Margem e impostos do regime para chegar ao preço', 'precovenda'), card('doc', 'Controle de entradas', 'Notas de compra que chegaram, com quem deu entrada e quando', 'arquivo')),
    h('div', { class: 'card' }, h('div', { class: 'ch2' }, h('h3', null, 'Aumentos de preço'), h('a', { onclick: () => irPara('precos') }, 'Ver todos')),
      ...(al.length ? al.map((g) => h('div', { class: 'kv' }, h('span', null, `${g.nome} · ${g.fornecedor}`), h('b', { class: 'amber-t' }, `+${g.varia.toFixed(1).replace('.', ',')}% · ${fmtMoeda(g.ultimo)}`))) : [h('div', { class: 'small muted', style: { padding: '8px 0' } }, 'Nenhum aumento acima de 10% nas últimas compras.')])));
}
