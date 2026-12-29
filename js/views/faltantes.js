// apura. — Relatório de notas faltantes de entrada (Fiscal › SPED Fiscal)
// Ao importar o SPED: as notas de compra do período (SPED e notas capturadas) que não tiveram
// entrada no Controle de entradas do Monitoramento. O usuário escolhe as colunas; sai em Excel ou PDF.
import { h, toast, fmtData, fmtCNPJ, fmtMoeda, compLonga, confirmar } from '../ui.js';
import { abrirModal, imprimir } from './fronteira.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { montarFaltantes, COLUNAS_FALTANTES } from '../fiscal/faltantes.js';
import { escopoFornecedores } from './monitoramento.js';

const COLS_K = 'apura.faltantes.cols';

/** pergunta depois de importar o SPED */
export async function perguntarFaltantes({ S, emp, sp }) {
  const ok = await confirmar({ titulo: 'Relatório de notas faltantes de entrada', texto: 'Deseja emitir o relatório de notas faltantes de entrada? São as notas de compra do SPED e da Captura que não tiveram entrada no Controle de entradas.', ok: 'Emitir relatório', cancelar: 'Agora não' });
  if (ok) await relatorioFaltantes({ S, emp, sp });
}

export async function relatorioFaltantes({ S, emp, sp }) {
  const comp = (sp?.ini || '').slice(0, 7) || S.comp;
  toast('Cruzando as notas com o Controle de entradas…');
  const [y, m] = comp.split('-').map(Number);
  const ini = new Date(y, m - 2, 1).toISOString(), fim = new Date(y, m + 2, 1).toISOString();
  let entradas = [], forn = [], caps = [];
  try {
    [entradas, forn, caps] = await Promise.all([S.store.notasArquivo([emp.id], { ini, fim }), S.store.fornecedores(escopoFornecedores(S, emp)).catch(() => []), S.store.capturadas([emp.id], { competencia: comp }).catch(() => [])]);
  } catch (e) { toast(e.message); return; }
  let lista = montarFaltantes({ sp, caps: caps.filter((c) => c.tipo === 'nfe'), entradas, fornecedores: forn });
  // produtos das notas que vieram só da Captura: lê o XML guardado
  const soCap = lista.filter((n) => n.origem === 'Captura' && !n.itens.length);
  if (soCap.length) {
    const L = await import('../fiscal/leitura.js');
    for (const n of soCap) {
      const c = caps.find((x) => x.chave === n.chave); if (!c) continue;
      const xml = await S.store.xmlCapturado(c.id).catch(() => null); if (!xml) continue;
      try { const nf = L.lerXmlNFe(xml); n.itens = nf.itens.map((i) => ({ desc: i.xProd, qtd: i.qCom, un: i.uCom, vUnit: i.qCom ? i.vProd / i.qCom : null, vTotal: i.vProd })); } catch { /* fica sem itens */ }
    }
  }
  lista = lista.map((n) => ({ ...n, itens: n.itens.length ? n.itens : [{ desc: n.origem === 'Captura' ? 'Itens não disponíveis (nota só com resumo)' : '—', qtd: null, un: '', vUnit: null, vTotal: null }] }));
  janela({ S, emp, comp, lista, temSped: !!sp, nEntradas: entradas.length, temForn: forn.length > 0 });
}

function janela({ S, emp, comp, lista, temSped, nEntradas, temForn }) {
  let marcadas; try { marcadas = new Set(JSON.parse(localStorage.getItem(COLS_K) || 'null') || COLUNAS_FALTANTES.filter((c) => c[2]).map((c) => c[0])); } catch { marcadas = new Set(COLUNAS_FALTANTES.filter((c) => c[2]).map((c) => c[0])); }
  const guardar = () => { try { localStorage.setItem(COLS_K, JSON.stringify([...marcadas])); } catch { /* */ } };
  const conferir = lista.filter((n) => n.st === 'conferir').length;
  const total = lista.reduce((t, n) => t + Number(n.valor || 0), 0);
  const chips = h('div', { class: 'flcols', id: 'fl-cols' }, ...COLUNAS_FALTANTES.map(([k, t]) => h('label', { class: 'flcol' + (marcadas.has(k) ? ' on' : '') },
    h('input', { type: 'checkbox', checked: marcadas.has(k), onchange: (ev) => { if (ev.target.checked) marcadas.add(k); else marcadas.delete(k); ev.target.parentNode.classList.toggle('on', ev.target.checked); guardar(); } }), t)));
  const prev = h('div', { class: 'tcard flprev' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Onde'))),
    h('tbody', null, ...lista.slice(0, 40).map((n) => h('tr', null, h('td', null, n.numero), h('td', null, n.nome || '—', n.obs ? h('small', { class: 'muted', style: { display: 'block' } }, n.obs) : null), h('td', null, fmtData(n.emissao)), h('td', { class: 'r num' }, fmtMoeda(n.valor)), h('td', null, h('span', { class: 'pill ' + (n.st === 'conferir' ? 'amber' : 'gray') }, n.origem)))))));
  const fechar = abrirModal('Notas faltantes de entrada', [
    h('p', { class: 'small muted' }, `${emp.razao} · ${compLonga(comp)} · cruzamento ${temSped ? 'do SPED e ' : ''}das notas capturadas com ${nEntradas} entrada(s) do Controle de entradas.`),
    h('div', { class: 'flk' }, h('div', null, h('small', null, 'Notas sem entrada'), h('b', null, String(lista.length))), h('div', null, h('small', null, 'Valor total'), h('b', null, fmtMoeda(total))), h('div', null, h('small', null, 'Para conferir'), h('b', null, String(conferir)))),
    !temForn ? h('div', { class: 'msg info slim' }, 'Dica: cadastre o CNPJ dos fornecedores no Controle de entradas (botão “Cadastrar fornecedor”) para o cruzamento ficar mais preciso.') : null,
    lista.length ? h('div', null, h('b', { class: 'small' }, 'Colunas do relatório'), chips, prev, lista.length > 40 ? h('small', { class: 'muted' }, `+ ${lista.length - 40} nota(s) no relatório`) : null)
      : h('div', { class: 'allok', style: { padding: '24px' } }, h('div', { class: 'big' }, '✓'), 'Todas as notas de compra tiveram entrada.')],
  lista.length ? [['PDF', () => { if (!marcadas.size) return toast('Escolha ao menos uma coluna.'); pdf({ S, emp, comp, lista, cols: cols(marcadas) }); }], ['Excel', () => { if (!marcadas.size) return toast('Escolha ao menos uma coluna.'); excel({ emp, comp, lista, cols: cols(marcadas) }); fechar(); }, 'primary']] : [], true);
}
const cols = (marcadas) => COLUNAS_FALTANTES.filter(([k]) => marcadas.has(k));
const PROD = new Set(['produto', 'qtd', 'vunit', 'vtotal']);
const valor = (k, n, it) => ({ numero: n.numero, fornecedor: n.nome || '', valor: n.valor, produto: it?.desc || '', qtd: it?.qtd ?? '', vunit: it?.vUnit != null ? Math.round(it.vUnit * 10000) / 10000 : '', vtotal: it?.vTotal ?? '', emissao: n.emissao ? fmtData(n.emissao) : '', cnpj: n.cnpj ? fmtCNPJ(n.cnpj) : '', origem: n.origem, obs: n.obs || '' }[k]);
function linhasDe(lista, cs) {
  const porProduto = cs.some(([k]) => PROD.has(k));
  const out = [];
  for (const n of lista) { if (porProduto) n.itens.forEach((it) => out.push(cs.map(([k]) => valor(k, n, it)))); else out.push(cs.map(([k]) => valor(k, n, null))); }
  return out;
}
const LARG = { numero: 12, fornecedor: 36, valor: 16, produto: 44, qtd: 11, vunit: 14, vtotal: 16, emissao: 12, cnpj: 20, origem: 16, obs: 40 };
function excel({ emp, comp, lista, cols: cs }) {
  baixar(gerarXlsx([{ nome: 'Faltantes', titulo: `Notas faltantes de entrada · ${emp.razao} · ${compLonga(comp)}`, colunas: cs.map(([k, t]) => ({ titulo: t, largura: LARG[k] || 14 })), linhas: linhasDe(lista, cs) }], 'apura.'),
    `Notas faltantes de entrada ${comp.split('-').reverse().join('-')}.xlsx`);
  toast('Excel gerado.');
}
function pdf({ S, emp, comp, lista, cols: cs }) {
  const marca = S.marca?.nome || '';
  const num = new Set(['valor', 'qtd', 'vunit', 'vtotal']);
  const fmt = (k, v) => (v === '' || v == null ? '' : ['valor', 'vtotal'].includes(k) ? fmtMoeda(v) : k === 'vunit' ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : k === 'qtd' ? Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : String(v));
  const doc = h('div', { class: 'fldoc' },
    h('div', { class: 'fldoch' }, h('div', null, h('h2', null, 'Notas faltantes de entrada'), h('div', null, `${emp.razao} · CNPJ ${fmtCNPJ(emp.cnpj)}`), h('div', null, `Competência ${compLonga(comp)} · ${lista.length} nota(s) · ${fmtMoeda(lista.reduce((t, n) => t + Number(n.valor || 0), 0))}`)), marca ? h('b', null, marca) : null),
    h('table', { class: 'fldoct' }, h('thead', null, h('tr', null, ...cs.map(([k, t]) => h('th', { class: num.has(k) ? 'r' : '' }, t)))),
      h('tbody', null, ...linhasDe(lista, cs).map((l) => h('tr', null, ...l.map((v, i) => h('td', { class: num.has(cs[i][0]) ? 'r' : '' }, fmt(cs[i][0], v))))))),
    h('p', { class: 'fldocp' }, 'Notas de compra do período (SPED e notas capturadas) sem entrada no Controle de entradas, comparadas pelo número da nota e pelo fornecedor. Relatório do apura.'));
  imprimir(doc, `Notas faltantes de entrada ${comp.split('-').reverse().join('-')} ${emp.razao}`);
}
