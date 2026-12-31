// apura. — Ferramentas rápidas: usar os módulos sem cadastrar a empresa.
// Cada uso vira um registro "avulso" (tabela avulsos), com os arquivos e o demonstrativo, para conferir depois.
import { h, icon, toast, fmtCNPJ, fmtDataHora, compLonga, confirmar } from '../ui.js';
import { SEGMENTOS } from '../fiscal/biblioteca.js';
import { viewConsertar, demoAvulso } from './consertar.js';
import { viewAuditoria } from './auditoria.js';
import { viewNfse } from './nfse.js';
import { viewSimulador } from './compras.js';
import { demonstrativo } from './modulo.js';

export const FERRAMENTAS = {
  conserto_fiscal: { nome: 'Consertar SPED Fiscal', ic: 'fix', cor: 'blue' },
  conserto_contrib: { nome: 'Consertar SPED Contribuições', ic: 'fix', cor: 'blue' },
  nfse: { nome: 'Verificar retenções de NFS-e', ic: 'nfse', cor: 'violet' },
  auditoria: { nome: 'Auditar SPED', ic: 'audit', cor: 'amber' },
  simulador: { nome: 'Simulador de compra', ic: 'cart', cor: 'green' },
  fronteira: { nome: 'Fronteira sem XML', ic: 'front', cor: 'blue' },
};
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

// store que não grava nada na empresa: o que o módulo salvar vira o registro avulso
function storeAvulso(store, ctx) {
  let id = null;
  const salvar = async (resultado, extra = {}) => {
    const reg = { ferramenta: ctx.ferramenta, titulo: FERRAMENTAS[ctx.ferramenta].nome, razao: ctx.emp.razao, cnpj: ctx.emp.cnpj || '', competencia: ctx.comp + '-01', resultado: { ...resultado, ...extra } };
    const r = await store.salvarAvulso(id ? { id, ...reg } : reg); id = r.id; return { id: r.id };
  };
  const nada = async () => [];
  const especiais = {
    salvarApuracao: async (a) => salvar({ demo: a.resultado?.demo || null, resumo: a.resultado || {}, status: a.status }),
    salvarAuditoria: async (a) => salvar({ demo: demoDeAuditoria(a), resumo: a.resumo || {}, fontes: a.fontes || [] }),
    registrar: async () => {}, salvarGuia: async (g) => ({ ...g, id: 'g-av' }), excluirGuia: async () => {}, salvarPrecos: async () => {}, aprender: async () => {}, guardarArquivo: async () => '', salvarEmpresa: async (e) => Object.assign(ctx.emp, e),
    lerArquivo: async () => null, rascunho: async () => null, apuracao: async () => null,
    auditorias: nada, apuracoes: nada, faturas: nada, resumos: nada, modulosFeitos: nada, guias: nada, transferidas: nada, aprendidos: nada, regimes: nada, precos: nada, arquivosGuardados: nada, historico: nada,
  };
  ctx.salvarDireto = salvar;
  return new Proxy(store, { get: (t, p) => (p in especiais ? especiais[p] : (typeof t[p] === 'function' ? t[p].bind(t) : t[p])) });
}
function demoDeAuditoria(a) {
  const r = a.resumo || {};
  return { titulo: 'Auditoria', kpis: [{ rotulo: 'Nota de saúde', valor: `${r.saude ?? '—'} / 100`, tipo: 'txt', destaque: true }, { rotulo: 'Erros', valor: r.erro || 0, tipo: 'num' }, { rotulo: 'Atenção', valor: r.atencao || 0, tipo: 'num' }, { rotulo: 'Impacto estimado', valor: Math.round((r.impacto || 0) * 100) }],
    decisoes: (a.achados || []).slice(0, 12).map((x) => ({ texto: x.titulo || x.problema || '', base: x.base || '' })).filter((x) => x.texto) };
}

/** Ferramenta avulsa que reaproveita um módulo da empresa (NFS-e, Auditoria, Simulador). */
export function viewFerramenta({ S, cabecalho, ferramenta, irEsc }) {
  const f = FERRAMENTAS[ferramenta];
  const raiz = h('div', { class: 'vin' });
  const voltar = () => irEsc('avulsos');
  const dados = { razao: '', cnpj: '', uf: 'PB', regime: 'Lucro Presumido', tipos: ferramenta === 'nfse' ? ['servicos'] : ['comercio'], segmento: '' };
  const campo = (rot, el) => h('label', { class: 'cpo' }, h('span', null, rot), el);
  const inp = (k, ph) => h('input', { class: 'input', placeholder: ph, value: dados[k], oninput: (e) => { dados[k] = e.target.value; } });
  const tipos = h('div', { class: 'pergs' });
  const desenhaTipos = () => tipos.replaceChildren(...[['comercio', 'Comércio'], ['industria', 'Indústria'], ['servicos', 'Serviços']].map(([k, r]) => h('button', { type: 'button', class: 'chip' + (dados.tipos.includes(k) ? ' on' : ''), onclick: () => { dados.tipos = dados.tipos.includes(k) ? dados.tipos.filter((x) => x !== k) : [...dados.tipos, k]; desenhaTipos(); } }, r)));
  desenhaTipos();
  const comecar = () => {
    const emp = { id: 'avulso-' + Date.now(), avulso: true, razao: dados.razao.trim() || 'Cliente avulso', estabelecimento: '', cnpj: dados.cnpj.replace(/\D/g, ''), ie: '', uf: dados.uf, regime: dados.regime, tipos: dados.tipos.length ? dados.tipos : ['comercio'],
      perfil_fiscal: { segmento: dados.segmento || '' }, travas: [], departamentos: [] };
    const ctx = { ferramenta, emp, comp: S.comp };
    const S2 = { ...S, empresa: emp, store: storeAvulso(S.store, ctx) };
    const abrir = (_id, v) => { if (v === 'sped') irEsc('av_sped'); else if (v === 'contrib') irEsc('av_contrib'); else toast('As ferramentas rápidas não usam o perfil da empresa. Cadastre a empresa para utilizar este recurso.'); };
    const cab = (t, sub, acoes = []) => cabecalho(t + ' · avulso', `${emp.razao}${emp.cnpj ? ' · ' + fmtCNPJ(emp.cnpj) : ''} · ${sub || ''}`, [...acoes, h('button', { class: 'btn ghost sm', onclick: voltar }, '← Ferramentas rápidas')]);
    if (ferramenta === 'simulador') {
      S2.guardarSimulacao = async (resumo) => { try { await ctx.salvarDireto({ demo: resumo.demo, simulacao: resumo.dados }); toast('Simulação guardada em Feitos sem cadastro.'); } catch (e) { toast(e.message); } };
      raiz.replaceChildren(viewSimulador({ S: S2, cabecalho: cab }));
    } else if (ferramenta === 'auditoria') viewAuditoria({ S: S2, abrir, cabecalho: cab }).then((el) => raiz.replaceChildren(el));
    else if (ferramenta === 'nfse') viewNfse({ S: S2, abrir }).then((el) => raiz.replaceChildren(cab(f.nome, 'importe os XMLs ou PDFs das notas'), el));
  };
  raiz.append(cabecalho(f.nome, 'Ferramenta rápida · sem cadastro da empresa', [h('button', { class: 'btn ghost sm', onclick: voltar }, '← Ferramentas rápidas')]),
    h('div', { class: 'card avform' }, h('h3', null, 'Identificação'), h('p', { class: 'small muted' }, 'Nenhum cadastro é criado. Estes dados servem apenas para o cálculo e para identificar o trabalho em "Feitos sem cadastro".'),
      h('div', { class: 'avgrid' }, campo('Nome do cliente (opcional)', inp('razao', 'Ex.: Mercadinho Exemplo')), campo('CNPJ (opcional)', inp('cnpj', '00.000.000/0000-00')),
        campo('UF', h('select', { class: 'input', onchange: (e) => { dados.uf = e.target.value; } }, ...UFS.map((u) => h('option', { value: u, selected: u === dados.uf }, u)))),
        campo('Regime', h('select', { class: 'input', onchange: (e) => { dados.regime = e.target.value; } }, ...['Lucro Real', 'Lucro Presumido', 'Simples Nacional'].map((r) => h('option', { value: r, selected: r === dados.regime }, r)))),
        ferramenta === 'auditoria' ? campo('Segmento (manual fiscal)', h('select', { class: 'input', onchange: (e) => { dados.segmento = e.target.value; } }, h('option', { value: '' }, 'Não informar'), ...SEGMENTOS.filter((s) => s.manual).map((s) => h('option', { value: s.id }, s.nome)))) : null),
      campo('Atividade', tipos),
      h('div', { class: 'czbar' }, h('button', { class: 'btn primary', id: 'av-comecar', onclick: comecar }, 'Começar'))));
  return raiz;
}

/** Lista de tudo o que foi feito nas Ferramentas rápidas. */
export async function viewAvulsos({ S, cabecalho, irEsc }) {
  const raiz = h('div', { class: 'vin' });
  const atalhos = Object.entries(FERRAMENTAS).filter(([k]) => (S.depto === 'compras' ? k === 'simulador' : k !== 'simulador')).map(([k, f], i) =>
    h('button', { class: 'mcard avf', type: 'button', id: 'avf-' + k, style: { animationDelay: (i * 50) + 'ms' }, onclick: () => irEsc('av_' + ({ conserto_fiscal: 'sped', conserto_contrib: 'contrib' }[k] || k)) },
      h('span', { class: 'mplus' }, icon(f.ic, 18)), h('b', null, f.nome), h('small', null, 'sem cadastro da empresa')));
  const lista = h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Carregando…'));
  const abrir = (a) => {
    const voltar = () => viewAvulsos({ S, cabecalho, irEsc }).then((el) => raiz.replaceWith(el));
    const el = /^conserto_/.test(a.ferramenta) ? demoAvulso({ S, a, voltar }) : h('div', { class: 'vin' }, demonstrativo({ emp: { razao: (a.razao || 'Sem nome') + (a.cnpj ? ' · ' + fmtCNPJ(a.cnpj) : '') }, comp: a.competencia ? String(a.competencia).slice(0, 7) : S.comp, modulo: a.titulo, reg: { status: 'concluida', resultado: { demo: a.resultado?.demo || { titulo: a.titulo, kpis: [] } }, atualizado_em: a.criado_em }, voltar }));
    raiz.replaceChildren(el); window.scrollTo({ top: 0 });
  };
  const carregar = async () => {
    let l = []; try { l = await S.store.avulsos(); } catch (e) { lista.replaceChildren(h('div', { class: 'msg warn slim' }, e.message)); return; }
    if (S.depto === 'compras') l = l.filter((a) => a.ferramenta === 'simulador');
    lista.replaceChildren(h('h3', null, 'Feitos sem cadastro', h('small', { class: 'muted', style: { fontWeight: 400, marginLeft: '8px' } }, 'Ficam guardados aqui para conferência e demonstração.')),
      !l.length ? h('div', { class: 'vazio2' }, icon('raio', 28), h('b', null, 'Nenhum trabalho realizado ainda.'), h('p', null, 'Utilize uma das ferramentas acima. O resultado aparecerá aqui, com os arquivos e o demonstrativo.'))
        : h('div', { class: 'avl' }, ...l.map((a, i) => { const f = FERRAMENTAS[a.ferramenta] || { nome: a.titulo, ic: 'doc' }; const k = a.resultado?.demo?.kpis?.find((x) => x.destaque);
          return h('div', { class: 'avr', style: { animationDelay: Math.min(i, 12) * 30 + 'ms' }, onclick: () => abrir(a) }, h('span', { class: 'htic' }, icon(f.ic, 15)),
            h('div', { class: 'htt' }, h('b', null, `${f.nome} · ${a.razao || 'Sem nome'}`), h('small', null, [a.cnpj ? fmtCNPJ(a.cnpj) : '', a.competencia ? compLonga(String(a.competencia).slice(0, 7)) : '', fmtDataHora(a.criado_em)].filter(Boolean).join(' · '))),
            k ? h('span', { class: 'pill green' }, `${k.rotulo}: ${typeof k.valor === 'number' && k.tipo !== 'num' ? (k.valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : k.valor}`) : null,
            h('button', { class: 'x', title: 'Excluir', onclick: async (e) => { e.stopPropagation(); if (!(await confirmar({ titulo: 'Excluir este trabalho avulso?', texto: 'O registro e os arquivos guardados serão apagados. Esta ação não pode ser desfeita.', ok: 'Excluir' }))) return; await S.store.excluirAvulso(a.id); carregar(); } }, '×')); })));
  };
  raiz.append(cabecalho(S.depto === 'compras' ? 'Ferramentas rápidas' : 'Ferramentas rápidas', 'Utilize os módulos sem cadastrar a empresa. Os trabalhos ficam guardados para conferência e demonstração.'), h('div', { class: 'mgrid' }, ...atalhos), lista);
  carregar();
  return raiz;
}

export { viewConsertar };
