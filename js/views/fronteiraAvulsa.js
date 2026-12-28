// apura. — Ferramentas rápidas · Fronteira sem XML (uma ou mais notas): preenche os campos à mão e o apura. mostra quanto fica a 1154 ou a 1106.
// Usa o mesmo cálculo do módulo Fronteira (calcularNota), montando uma nota com um item a partir do que foi digitado.
import { h, icon, toast, fmtMoeda } from '../ui.js';
import { calcularNota, PARAM_PADRAO, SSE } from '../fiscal/calculo.js';

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
const DESTINOS = [['revenda', 'Revenda'], ['uso', 'Uso e consumo'], ['ativo', 'Ativo imobilizado'], ['insumo', 'Insumo / matéria-prima'], ['embalagem', 'Embalagem']];
const num = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const pct = (v) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';

export function aliqPadrao(uf, importado) { return importado ? 4 : (PARAM_PADRAO.aliquotas_interestaduais.ufs_7 || SSE).includes(uf) ? 7 : 12; }

/** Monta a nota de um item e calcula. Exportada para os testes. */
export function calcularAvulsa(d, P = PARAM_PADRAO) {
  const importado = d.origem === 'importado';
  const aliq = d.aliq ? num(d.aliq) : aliqPadrao(d.uf, importado);
  const vProd = num(d.vProd), vDesc = num(d.vDesc), vFrete = num(d.vFrete), vOutro = num(d.vOutro), vIPI = num(d.vIPI);
  const valor = vProd + vFrete + vOutro - vDesc;
  const remSN = d.remetente === 'simples';
  const vICMS = remSN ? 0 : d.vICMS !== '' && d.vICMS !== undefined ? num(d.vICMS) : r2(valor * aliq / 100);
  const it = { n: 1, cProd: '1', xProd: d.descricao || 'Item da nota', ncm: d.st ? '00000000' : (d.ncm || ''), cest: '', cfop: '6102', orig: importado ? '1' : '0',
    vProd, vFrete, vSeg: 0, vOutro, vDesc, vIPI, vICMS, pICMS: remSN ? 0 : aliq, cst: remSN ? '101' : '00', vICMSST: 0,
    ...(remSN ? { pCredSN: num(d.pCredSN), vCredICMSSN: r2(valor * num(d.pCredSN) / 100) } : {}) };
  const nota = { numero: d.numero || '', emissao: new Date().toISOString().slice(0, 10), emit: { uf: d.uf, cnpj: '', nome: d.fornecedor || 'Fornecedor', crt: remSN ? '1' : '3' },
    itens: [it], totais: { vICMS: it.vICMS, vFrete, vNF: valor + vIPI }, infCpl: '' };
  const emp = { regime: d.destino === 'simples' ? 'Simples Nacional' : 'Lucro Presumido', tipos: [d.atividade || 'comercio'], uf: 'PB' };
  const tabela = d.st ? [{ cest: '', ncm: ['00000000'], mva_original: num(d.mva), descricao: 'MVA informada' }] : [];
  const R = calcularNota(nota, { emp, classes: { 1: d.classe }, freteCte: num(d.freteCte), tabela, stConfirm: { 1: true }, receitaFrete: d.st ? '1106' : '1154', P });
  return { R, aliq, valor: r2(valor), vICMS: it.vICMS, linha: R.itens[0] };
}

export function viewFronteiraAvulsa({ S, cabecalho, voltar }) {
  const nova = (base = {}) => ({ fornecedor: '', numero: '', uf: 'SP', origem: 'nacional', remetente: 'normal', pCredSN: '', destino: 'normal', atividade: 'comercio', classe: 'revenda',
    vProd: '', vDesc: '', vFrete: '', vOutro: '', vIPI: '', vICMS: '', aliq: '', freteCte: '', st: false, mva: '', descricao: '', ...base });
  const notas = [nova()]; let atual = 0;
  let d = notas[0];
  const res = h('div', { class: 'fa-res', id: 'fa-res' });
  const abas = h('div', { class: 'fa-abas', id: 'fa-abas' });
  const campo = (rot, el, ajuda) => h('label', { class: 'cpo' }, h('span', null, rot), el, ajuda ? h('small', { class: 'muted' }, ajuda) : null);
  const inp = (k, ph, extra = {}) => h('input', { class: 'input num', id: 'fa-' + k, inputmode: 'decimal', placeholder: ph, value: d[k], oninput: (e) => { d[k] = e.target.value; calcular(); }, ...extra });
  const sel = (k, ops) => h('select', { class: 'input', id: 'fa-' + k, onchange: (e) => { d[k] = e.target.value; desenha(); } }, ...ops.map(([v, t]) => h('option', { value: v, selected: d[k] === v }, t)));
  const seg = (k, ops) => h('div', { class: 'seg', id: 'fa-' + k }, ...ops.map(([v, t]) => h('button', { type: 'button', class: d[k] === v ? 'on' : '', onclick: () => { d[k] = v; desenha(); } }, t)));
  const form = h('div', { class: 'fa-form' });
  const calc = (n) => { if (!num(n.vProd)) return null; try { const c = calcularAvulsa(n); const L = c.linha || {}; const st = L.g1106; const g = L.g1154; return { c, L, rec: st ? '1106' : g ? '1154' : null, v: st ? st.icms : g ? g.icms : 0 }; } catch { return null; } };
  const nomeNota = (n, i) => n.numero ? `NF ${n.numero}` : `Nota ${i + 1}`;

  function desenhaAbas() {
    abas.replaceChildren(...notas.map((n, i) => h('button', { type: 'button', class: 'fa-aba' + (i === atual ? ' on' : ''), id: 'fa-aba-' + i, onclick: () => { atual = i; d = notas[i]; desenha(); } }, nomeNota(n, i), (() => { const x = calc(n); return x ? h('small', null, fmtMoeda(x.v)) : null; })())),
      h('button', { type: 'button', class: 'fa-aba mais', id: 'fa-add', title: 'Adicionar nota', onclick: () => { notas.push(nova({ fornecedor: d.fornecedor, uf: d.uf, origem: d.origem, remetente: d.remetente, pCredSN: d.pCredSN, destino: d.destino, atividade: d.atividade, classe: d.classe })); atual = notas.length - 1; d = notas[atual]; desenha(); setTimeout(() => document.getElementById('fa-numero')?.focus(), 30); } }, '+ Adicionar nota'));
  }
  function calcular() {
    desenhaAbas();
    const xs = notas.map(calc); const ok = xs.filter(Boolean);
    const t1154 = r2(ok.filter((x) => x.rec === '1154').reduce((a, x) => a + x.v, 0)); const t1106 = r2(ok.filter((x) => x.rec === '1106').reduce((a, x) => a + x.v, 0));
    const x = xs[atual];
    const linha = (t, val, forte) => h('div', { class: 'fa-l' + (forte ? ' forte' : '') }, h('span', null, t), h('b', { class: 'num' }, val));
    const totais = h('div', { class: 'fa-total', id: 'fa-total' }, h('small', null, notas.length > 1 ? `Total de ${notas.length} notas` : 'ICMS Fronteira'),
      h('div', { class: 'fa-tots' }, h('div', null, h('span', null, '1154'), h('strong', { class: 'num', id: 'fa-t1154' }, fmtMoeda(t1154))), h('div', null, h('span', null, '1106'), h('strong', { class: 'num', id: 'fa-t1106' }, fmtMoeda(t1106)))));
    const lista = notas.length > 1 ? h('div', { class: 'fa-lista', id: 'fa-lista' }, ...notas.map((n, i) => { const y = xs[i]; return h('button', { type: 'button', class: 'fa-li' + (i === atual ? ' on' : ''), onclick: () => { atual = i; d = notas[i]; desenha(); } },
      h('span', null, nomeNota(n, i), h('small', null, [n.fornecedor, n.uf, DESTINOS.find((z) => z[0] === n.classe)?.[1]].filter(Boolean).join(' · '))), h('b', { class: 'num' }, y ? `${y.rec || '—'} · ${fmtMoeda(y.v)}` : 'preencher')); })) : null;
    let det;
    if (!x) det = h('div', { class: 'fa-vazio' }, icon('front', 26), h('b', null, 'Preencha o valor dos produtos'), h('p', null, 'O resultado aparece aqui na hora, a cada campo preenchido.'));
    else {
      const { c, L } = x; const g = L.g1154 || null; const st = L.g1106 || null;
      det = h('div', null,
        h('div', { class: 'fa-nota', id: 'fa-nota-res' }, h('small', null, `${nomeNota(d, atual)} · ${x.rec ? 'receita ' + x.rec : 'sem ICMS na entrada'}`), h('strong', { class: 'num' }, fmtMoeda(x.v)),
          h('span', null, x.rec ? (x.rec === '1106' ? 'ICMS-ST por entradas (Anexo 05)' : d.classe === 'revenda' ? 'Antecipação (garantido)' : 'Diferencial de alíquotas') : d.atividade === 'industria' && ['insumo', 'embalagem'].includes(d.classe) ? 'Insumo ou embalagem de indústria: fora da antecipação' : 'Nada a recolher na entrada')),
        h('div', { class: 'fa-det' },
          linha('Valor da operação (sem IPI)', fmtMoeda(c.valor)),
          linha('Alíquota interestadual', pct(L.a || c.aliq / 100)),
          d.remetente === 'simples' ? linha('Crédito do Simples (informado na nota)', fmtMoeda(r2(c.valor * num(d.pCredSN) / 100))) : linha('ICMS destacado na nota', fmtMoeda(c.vICMS)),
          g ? linha('Base de cálculo', fmtMoeda(g.bc)) : null, g && g.cred !== undefined ? linha('Crédito considerado', fmtMoeda(g.cred)) : null,
          st ? linha('Base da ST (com MVA ' + String(st.mva ?? '').replace('.', ',') + '%)', fmtMoeda(st.bc)) : null,
          linha('Alíquota interna (PB)', pct((PARAM_PADRAO.aliquota_interna.PB || 20) / 100)),
          linha('ICMS desta nota', fmtMoeda(x.v), true)),
        c.R.motivos?.length ? h('ul', { class: 'fa-mot' }, ...c.R.motivos.map((m) => h('li', null, m.texto, m.base ? h('small', null, m.base) : null))) : null);
    }
    res.replaceChildren(totais, lista, det, h('p', { class: 'small muted', style: { marginTop: '10px' } }, 'Cálculo pelas regras do módulo Fronteira (RICMS-PB). Confira com a guia da SEFAZ antes de pagar.'));
  }
  function desenha() {
    form.replaceChildren(
      h('div', { class: 'fa-notabar' }, h('b', null, nomeNota(d, atual)),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'fa-dup', onclick: () => { notas.splice(atual + 1, 0, nova({ ...d, numero: '' })); atual++; d = notas[atual]; desenha(); } }, 'Duplicar'),
        notas.length > 1 ? h('button', { type: 'button', class: 'btn ghost sm', id: 'fa-del', onclick: () => { notas.splice(atual, 1); atual = Math.max(0, atual - 1); d = notas[atual]; desenha(); } }, 'Tirar esta nota') : null),
      h('div', { class: 'card fa-card' }, h('h3', null, 'Quem vendeu'),
        h('div', { class: 'avgrid' }, campo('Fornecedor (opcional)', h('input', { class: 'input', id: 'fa-fornecedor', value: d.fornecedor, placeholder: 'Ex.: Distribuidora Exemplo', oninput: (e) => { d.fornecedor = e.target.value; calcular(); } })),
          campo('Número da NF-e (opcional)', h('input', { class: 'input num', id: 'fa-numero', value: d.numero, placeholder: 'Ex.: 1234', oninput: (e) => { d.numero = e.target.value; calcular(); } })),
          campo('UF de origem', sel('uf', UFS.map((u) => [u, u]))), campo('Origem do produto', sel('origem', [['nacional', 'Nacional'], ['importado', 'Importado (4%)']]))),
        campo('O fornecedor é do Simples Nacional?', seg('remetente', [['normal', 'Não'], ['simples', 'Sim']])),
        d.remetente === 'simples' ? campo('% de crédito informado na nota', inp('pCredSN', 'Ex.: 1,25'), 'Está nas informações complementares da nota') : null),
      h('div', { class: 'card fa-card' }, h('h3', null, 'Quem comprou (empresa da PB)'),
        h('div', { class: 'avgrid' }, campo('Regime', seg('destino', [['normal', 'Regime normal'], ['simples', 'Simples Nacional']])), campo('Atividade', seg('atividade', [['comercio', 'Comércio'], ['industria', 'Indústria']]))),
        campo('Destinação da mercadoria', seg('classe', DESTINOS))),
      h('div', { class: 'card fa-card' }, h('h3', null, 'Valores da nota'),
        h('div', { class: 'avgrid' }, campo('Valor dos produtos', inp('vProd', '0,00')), campo('Desconto', inp('vDesc', '0,00')), campo('Frete na nota', inp('vFrete', '0,00')), campo('Outras despesas', inp('vOutro', '0,00')),
          campo('IPI', inp('vIPI', '0,00')),
          d.remetente === 'simples' ? null : campo('ICMS destacado', inp('vICMS', 'automático'), 'Em branco: valor × alíquota interestadual'),
          d.remetente === 'simples' ? null : campo('Alíquota da nota (%)', inp('aliq', String(aliqPadrao(d.uf, d.origem === 'importado')))),
          campo('Frete do CT-e (fora da nota)', inp('freteCte', '0,00'), 'Frete FOB cobrado à parte'))),
      h('div', { class: 'card fa-card' }, h('h3', null, 'Substituição tributária'),
        campo('Produto do Anexo 05 sem ST retida na nota?', seg('st', [[false, 'Não'], [true, 'Sim']])),
        d.st ? h('div', { class: 'avgrid' }, campo('MVA (%)', inp('mva', 'Ex.: 40'), 'MVA do Anexo 05 do RICMS-PB'), campo('Descrição (opcional)', h('input', { class: 'input', id: 'fa-descricao', value: d.descricao, oninput: (e) => { d.descricao = e.target.value; } }))) : null));
    form.querySelectorAll('#fa-st button').forEach((b, i) => { b.className = (d.st === (i === 1)) ? 'on' : ''; b.onclick = () => { d.st = i === 1; desenha(); }; });
    calcular();
  }
  async function guardar() {
    const xs = notas.map(calc); if (!xs.some(Boolean)) { toast('Preencha o valor dos produtos.'); return; }
    const t1154 = r2(xs.filter((x) => x?.rec === '1154').reduce((a, x) => a + x.v, 0)); const t1106 = r2(xs.filter((x) => x?.rec === '1106').reduce((a, x) => a + x.v, 0));
    const forn = [...new Set(notas.map((n) => n.fornecedor).filter(Boolean))];
    try {
      await S.store.salvarAvulso({ ferramenta: 'fronteira', titulo: 'Fronteira sem XML', razao: forn.length === 1 ? forn[0] : forn.length ? `${forn.length} fornecedores` : 'Notas avulsas', cnpj: '', competencia: S.comp + '-01',
        resultado: { entrada: notas.map((n) => ({ ...n })), demo: { titulo: 'Fronteira sem XML', kpis: [{ rotulo: 'ICMS 1154', valor: Math.round(t1154 * 100), tipo: 'moeda', destaque: true }, { rotulo: 'ICMS-ST 1106', valor: Math.round(t1106 * 100) }, { rotulo: 'Notas', valor: notas.length, tipo: 'num' }],
          decisoes: notas.map((n, i) => { const x = xs[i]; return { texto: `${nomeNota(n, i)}${n.fornecedor ? ' · ' + n.fornecedor : ''} · ${n.uf} · ${DESTINOS.find((z) => z[0] === n.classe)[1]}: ${x ? (x.rec || 'sem ICMS') + ' ' + fmtMoeda(x.v) : 'não calculada'}` }; }) } } });
      toast('Cálculo guardado em Feitos sem cadastro.');
    } catch (e) { toast(e.message); }
  }
  desenha();
  return h('div', { class: 'vin', id: 'fa' },
    cabecalho('Fronteira sem XML', 'Ferramenta rápida · preencha os campos de uma ou mais notas e veja quanto fica o ICMS da entrada', [h('button', { class: 'btn ghost', id: 'fa-guardar', onclick: guardar }, 'Guardar cálculo'), h('button', { class: 'btn ghost sm', onclick: voltar }, '← Ferramentas rápidas')]),
    abas, h('div', { class: 'fa-grid' }, form, h('div', { class: 'fa-side' }, res)));
}
