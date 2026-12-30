// apura. — módulo Fronteira / ST (receitas 1154 e 1106)
// Fluxo: 1 Importar → 2 Classificar e analisar → 3 Resultado. Conferência (com o extrato da SEFAZ) ou Cálculo manual.
import { nomeLimpo } from '../fiscal/produto.js';
import { demonstrativo, contar, barras } from './modulo.js';
import { demoFronteira } from './integracao.js';
import { precosDeNotas } from '../fiscal/compras.js';
import { botaoCapturadas } from './captura.js';
import { h, icon, toast, fmtMoeda, fmtCNPJ, fmtData, diasAte, compBarra, compLonga, compSoma, confirmar, tabelaOrdenavel, ordemSalva, compararTexto } from '../ui.js';
import { lerArquivos } from '../fiscal/leitura.js';
import { CLASSES, PARAM_PADRAO, calcularNota, conferir, acharST, sugerirClasse, chavesProduto, chaveDesc, limparDescricao, regraNCM, regraForn, regrasDaNota, ehIndustria, ehSimples, ehAlimentos, classesDoTipo, familiasAprendidas, r2 } from '../fiscal/calculo.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { aPagarGuia } from '../painel.js';
import { perguntarRecorrente, marcarVinculadas } from '../recorrente.js';
import { conferirEmpresa, avisoSemIE, guardarImportacao, retomarImportacao } from './conferencia.js';
const qtdNotas = (n) => `${n} ${n === 1 ? 'nota' : 'notas'}`;

const RECEITAS = [
  { codigo: '1154', descricao: 'ICMS Normal Fronteira' },
  { codigo: '1106', descricao: 'ICMS ST por Entradas' },
  { codigo: '1108', descricao: 'ICMS Diferencial de Alíquota' },
  { codigo: '1124', descricao: 'ICMS Simples Nacional Fronteira' },
  { codigo: '1131', descricao: 'ICMS ST por Entradas – Bebida Quente' },
];
// motivos exatamente como aparecem na lista do pedido de revisão da SEFAZ-PB
export const MOTIVOS_SEFAZ = ['Mercadoria destinada a industrialização – insumo', 'Mercadoria destinada ao uso e consumo', 'Alteração de valor de cobrança', 'Não há incidência de ICMS',
  'Aplicação de regime especial e/ou TAR (Alíquota)', 'Aplicação de regime especial e/ou TAR (Deferimento)', 'Cobrança para o período subsequente', 'Não há cobrança para a nota no código de receita',
  'Alteração de código de receita', 'Pagamento realizado anteriormente', 'Nota Fiscal complementar', 'Nota Fiscal cancelada', 'Devolução de mercadoria parcial', 'Devolução de mercadoria total', 'Negativa de compras (Operação não realizada)'];
const MOTIVOS_ANTIGOS = ['Mercadoria destinada a industrialização – insumo', 'Mercadoria para uso e consumo', 'Ativo imobilizado', 'Erro no cálculo do imposto', 'Mercadoria não sujeita à antecipação'];
export const REV_PADRAO = {
  motivos: MOTIVOS_SEFAZ,
  modelos: [
    { id: 'A', nome: 'Insumo industrial (art. 106)', para: 'industria', texto: 'Solicitamos a exclusão da cobrança, pois as mercadorias adquiridas destinam-se à utilização como insumos no processo industrial da empresa, enquadrada no CNAE {cnae}, sujeita ao regime normal de apuração do ICMS, não se enquadrando na antecipação prevista no art. 106, inciso I, alínea g, do RICMS/PB.' },
    { id: 'B', nome: 'Ingredientes (Portaria 10/2017)', para: 'alimentos', texto: 'Solicitamos a exclusão da cobrança, pois as mercadorias são utilizadas como ingredientes na composição dos produtos comercializados, sem revenda individualizada, conforme art. 1º, II, e art. 3º do Anexo III da Portaria nº 00010/2017/GSER.' },
    { id: 'C', nome: 'Erro no cálculo', para: 'todas', texto: 'Solicitamos a revisão do valor cobrado, pois o cálculo correto do imposto, considerando a base de cálculo e as alíquotas aplicáveis à operação, resulta em ICMS de {devido}, conforme planilha anexa.' },
    { id: 'D', nome: 'Uso e consumo / imobilizado', para: 'todas', texto: 'Solicitamos a revisão do valor cobrado, pois as mercadorias destinam-se a uso e consumo ou ao ativo imobilizado do estabelecimento, e não à comercialização, resultando em ICMS de {devido}, conforme planilha anexa.' },
  ],
};
const ESTADOS = {}; // trabalho em andamento por empresa+competência (fica enquanto a página estiver aberta)
let CACHE = { tabela: null, P: null, receitas: null };

const chaveNota = (n) => n.chave || `${n.emit.cnpj}-${n.numero}`;
const descReceita = (c) => (CACHE.receitas || RECEITAS).find((r) => r.codigo === c)?.descricao || 'Receita ' + c;
// nome curto do produto, sem o código (ex.: "28 JOGO DE FACAS INOX 8PC" → "Jogo de facas inox")
export function resumirProduto(d, cod = '') {
  let pal = String(d || '').replace(/[|;]/g, ' ').split(/\s+/).filter(Boolean);
  const c = String(cod || '').trim().toUpperCase();
  if (c && pal.length > 1 && pal[0].toUpperCase() === c) pal.shift();          // código do fornecedor no começo
  while (pal.length > 1 && /^[\d.\-/]+$/.test(pal[0])) pal.shift();             // número solto no começo (código)
  // 1.8.0: descrição limpa (abreviações expandidas, medidas padronizadas, sem códigos)
  const limpo = nomeLimpo(pal.join(' ')); if (limpo) return limpo;
  const conec = /^(c\/|de|da|do|das|dos|com|p\/|para|e)$/i;
  pal = pal.filter((w) => !/\d{3,}|^\W+$|^[A-Z]{1,3}\d|\.\w+\./.test(w));
  const out = []; let n = 0;
  for (const w of pal) { if (n >= 3) break; if (conec.test(w)) { if (n) out.push(w); continue; } out.push(w); n++; }
  while (out.length && conec.test(out[out.length - 1])) out.pop();
  const t = out.join(' ').toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : String(d || '').slice(0, 30);
}

async function carregarTabelas(store) {
  if (CACHE.tabela) return;
  const [tab, par] = await Promise.all([store.tabelaST().catch(() => []), store.parametros().catch(() => [])]);
  CACHE.tabela = tab || [];
  const P = { ...PARAM_PADRAO };
  for (const p of par || []) if (p.chave in P || p.chave === 'receitas' || p.chave === 'revisao') P[p.chave] = p.valor;
  CACHE.P = P; CACHE.receitas = Array.isArray(P.receitas) && P.receitas.length ? P.receitas : RECEITAS;
}
// quanto do devido de uma receita vem de cada classe (revenda, uso, ativo…): rateia o devido de cada nota pelo ICMS dos itens
function porClasseCalc(receita, linhas) {
  const out = {};
  for (const l of linhas || []) {
    if (l.descons || !l.calc || !(l.devido > 0.004)) continue;
    const its = (l.calc.itens || []).map((it) => ({ cl: it.classe || 'outro', v: (['1106', '1131'].includes(receita) ? it.g1106 : it.g1154)?.icms || 0 })).filter((x) => x.v > 0);
    const tot = its.reduce((t, x) => t + x.v, 0);
    if (!tot) { out.outro = r2((out.outro || 0) + l.devido); continue; }
    for (const x of its) out[x.cl] = r2((out[x.cl] || 0) + l.devido * x.v / tot);
  }
  return out;
}
// faturas concluídas antes da 1.6.10: refaz a separação por classe a partir do que ficou salvo (sem abrir o Fronteira)
export async function separarClassesFatura(S, store, emp, a) {
  const d = a?.dados || {}; if (!d.notas?.length || !d.concluidos) return null;
  await carregarTabelas(store); const C = await contextoEmpresa(S, store, emp);
  const P = CACHE.P || PARAM_PADRAO; const tabela = CACHE.tabela || [];
  const cls = d.cls || {}; const st = d.st || {};
  const classes = (n) => Object.fromEntries(Object.entries(cls[chaveNota(n)] || {}).map(([k, v]) => [k, v.classe]));
  const conf = d.modo === 'conferencia' && d.guias?.length;
  const calc = (n, fr, rec) => calcularNota(n, { emp, classes: classes(n), freteCte: fr, receitaFrete: rec, receitaCobrada: conf ? rec : null, stConfirm: st[chaveNota(n)] || {}, tabela, P, regimes: C.regimes });
  const out = {};
  for (const rec of Object.keys(d.concluidos)) {
    let linhas;
    if (conf) {
      const g = d.guias.find((x) => x.receita === rec); if (!g) continue;
      const cf = conferir(g, d.notas, calc, P); const ds = new Set(d.descons?.[rec] || []);
      for (const l of cf.linhas) l.descons = l.status === 'cobrado_a_menos' && ds.has(`${l.numero}|${l.cnpj || ''}`);
      linhas = cf.linhas;
    } else {
      const k = ['1106', '1131'].includes(rec) ? 'n1106' : 'n1154';
      linhas = d.notas.map((n) => { const c = calc(n, 0, rec); return { devido: c[k].devido, calc: c }; }).filter((l) => l.devido > 0);
    }
    out[rec] = porClasseCalc(rec, linhas);
  }
  return out;
}
export function limparCacheFiscal() { CACHE = { tabela: null, P: null, receitas: null }; limparContexto(); }

// =====================================================================
export async function viewFronteira(ctx) {
  const { S } = ctx; const store = S.store; const emp = S.empresa;
  await carregarTabelas(store);
  const comp = S.comp + '-01';
  const ORD = classesDoTipo(emp);
  const travadaComp = (emp.travas || []).includes(S.comp);
  let travada = travadaComp;
  const C = await contextoEmpresa(S, store, emp);
  // outra pessoa com a fatura aberta há menos de 10 minutos: abre só para consulta
  const ocupada = (a) => a.editando_por && S.eu && a.editando_por !== S.eu && a.editando_em && (Date.now() - new Date(a.editando_em).getTime()) < 10 * 60 * 1000;
  let liberar = null;
  const pegar = (id) => { store.travarEdicao?.(id, S.perfil?.nome || '').catch?.(() => {}); liberar = id; };
  const soltar = () => { if (liberar) { store.liberarEdicao?.(liberar).catch?.(() => {}); liberar = null; } };
  const raiz = h('div', { class: 'fr' });
  let lista = (await store.faturas(emp.id, comp).catch(() => [])).filter((a) => ehFronteira(a) && !a.resultado?.semMovimento && !a.dados?.semMovimento);
  // resumos repetidos das versões antigas (cada "Concluir" gerava um): fica só o mais recente de cada receita + guia
  {
    const quando = (a) => String(a.atualizado_em || a.criado_em || '');
    const legado = lista.filter((a) => !a.dados?.notas?.length && a.status === 'concluida');
    const grupos = new Map();
    for (const a of legado) { const k = `${a.dados?.receita || a.receita || ''}|${a.dados?.guia?.numero || ''}`; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(a); }
    const apagar = [...grupos.values()].flatMap((g) => g.sort((x, y) => quando(y).localeCompare(quando(x))).slice(1));
    if (apagar.length) {
      for (const a of apagar) await store.excluirApuracao(a.id).catch(() => {});
      lista = lista.filter((a) => !apagar.includes(a));
    }
  }
  const alvo = S.abrirFatura; S.abrirFatura = null;
  if (alvo && alvo !== 'nova') { const a = lista.find((x) => x.id === alvo) || await store.apuracao(alvo).catch(() => null); if (a) abrirFatura(a); else telaLista(); }
  else if (alvo === 'nova' || (!lista.length && !travada)) abrirNova();
  else telaLista();
  const pendImp = retomarImportacao('fronteira', emp.id);
  if (pendImp) { if (!raiz.querySelector('.drop')) abrirNova(); setTimeout(() => ESTADOS[chaveNova()]?.processar?.(pendImp), 50); }
  return raiz;

  // ------------------------------------------------------------------ LISTA DE FATURAS
  function chaveNova() { return `nova|${emp.id}|${comp}`; }
  function telaLista() {
    soltar(); travada = travadaComp;
    const cab = h('div', { class: 'head' },
      h('div', null, h('h1', null, 'Fronteira · ' + compLonga(S.comp)), h('div', { class: 'sub' }, 'Faturas da SEFAZ e cálculos desta competência.')),
      travada ? null : h('button', { class: 'btn primary so-pc', id: 'fr-nova', onclick: abrirNova }, '+ Nova fatura'));
    const cards = lista.map((a) => cartaoFatura(a));
    // 1.8.0: resumo demonstrativo do mês (números grandes e cobrado × devido)
    const rs = lista.map((a) => resumoFatura(a));
    const somaV = (rot) => rs.reduce((t, r) => t + (r.valores.find(([x]) => x === rot)?.[1] || 0), 0);
    const cob = somaV('Cobrado'), dev = somaV('Devido'), cont = somaV('A contestar');
    const hero = lista.length ? h('div', { class: 'frhero' },
      ...[['Cobrado pela SEFAZ', cob, ''], ['Devido pelo cálculo', dev, ''], ['A contestar', cont, 'destaque']].map(([t, v, c], i) => { const st2 = h('strong'); contar(st2, Math.round(v * 100)); return h('div', { class: 'dk ' + c, style: { animationDelay: (i * 70) + 'ms' } }, h('small', null, t), st2); }),
      h('div', { class: 'dk graf' }, h('small', null, 'Cobrado × devido'), barras(rs.flatMap((r, i) => [{ rotulo: (r.titulo.split('·')[0] || 'Fatura ' + (i + 1)).trim().slice(0, 18) + ' · cobrado', valor: Math.round((r.valores.find(([x]) => x === 'Cobrado')?.[1] || 0) * 100), cor: '#B5C0D0' }, { rotulo: 'devido', valor: Math.round((r.valores.find(([x]) => x === 'Devido')?.[1] || 0) * 100) }]).slice(0, 8)))) : null;
    raiz.replaceChildren(...[cab, bannerTrava(), ...avisosEmpresa(), hero,
      cards.length ? h('div', { class: 'flist' }, ...cards) : h('div', { class: 'card allok' }, travada ? 'Competência fechada, sem faturas.' : 'Nenhuma fatura nesta competência.')].filter(Boolean));
  }
  function cartaoFatura(a) {
    const r = resumoFatura(a);
    const st = statusFatura(a);
    return h('div', { class: 'fcard', tabindex: '0', role: 'button', onclick: () => abrirFatura(a), onkeydown: (e) => { if (e.key === 'Enter') abrirFatura(a); } },
      h('div', { class: 'fc-ic ' + st.cor }, st.ic),
      h('div', { class: 'fc-tx' }, h('b', null, r.titulo), h('div', { class: 'small muted' }, r.sub)),
      h('div', { class: 'fc-v' }, ...r.valores.map(([t, v, cor]) => h('div', null, h('span', { class: 'small muted' }, t + ' '), h('b', { class: 'num', style: cor ? { color: cor } : null }, fmtMoeda(v))))),
      ocupada(a) ? h('span', { class: 'pill blue' }, `${a.editando_nome || 'Outra pessoa'} está editando`) : null,
      h('span', { class: 'pill ' + st.cor }, st.nome),
      st.aguardando && !travada ? h('button', { class: 'btn primary xs so-pc fr-resp', title: 'Registrar o resultado da revisão (nota a nota)', onclick: (e) => { e.stopPropagation(); abrirFatura(a, revisaoPendente(a)); } }, 'Registrar resposta') : null,
      a.status === 'concluida' && demoFronteira(a) ? h('button', { class: 'btn ghost xs so-pc', title: 'Demonstrativo desta fatura', onclick: (e) => { e.stopPropagation(); raiz.replaceChildren(demonstrativo({ emp, comp: S.comp, modulo: 'Fronteira', reg: { ...a, resultado: { ...a.resultado, demo: demoFronteira(a) } }, voltar: telaLista, continuar: () => abrirFatura(a) })); } }, 'Demonstrativo') : null,
      travada ? null : h('button', { class: 'x so-pc', title: 'Excluir fatura', onclick: async (e) => { e.stopPropagation(); await excluirFatura(a); } }, '×'));
  }
  async function excluirFatura(a) {
    const todas = await store.guias(emp.id).catch(() => []);
    const ligadas = todas.filter((g) => g.apuracao_id === a.id);
    // resumo de versão antiga: a guia não ficou ligada a ele; procura pela receita e número da guia
    const legado = !a.dados?.notas?.length;
    const rec = a.dados?.receita || a.receita || ''; const num = String(a.dados?.guia?.numero || '');
    const soltas = legado ? todas.filter((g) => !g.apuracao_id && g.modulo === 'fronteira' && String(g.competencia).slice(0, 7) === comp.slice(0, 7) && g.receita === rec && (!num || !g.numero || String(g.numero) === num)) : [];
    let apagar = ligadas;
    if (soltas.length) {
      const r = await new Promise((ok) => {
        const fechar = abrirModal('Excluir esta fatura?', [h('p', null, 'O resumo desta fatura será apagado. A memória de classificação continua.'),
          h('p', null, h('b', null, `E a guia ${rec}${num ? ' nº ' + num : ''}`), soltas[0].vencimento ? ` (prazo ${fmtData(soltas[0].vencimento)})?` : '?'),
          h('p', { class: 'small muted' }, 'Mantenha a guia se for importar a fatura de novo: ao concluir, ela é atualizada.')],
        [['Excluir também a guia', () => { fechar(); ok('tudo'); }, 'danger'], ['Manter a guia', () => { fechar(); ok('fatura'); }, 'primary']]);
        const obs = new MutationObserver(() => { if (!document.querySelector('.overlay')) { obs.disconnect(); ok(null); } }); obs.observe(document.body, { childList: true });
      });
      if (!r) return;
      if (r === 'tudo') apagar = [...ligadas, ...soltas];
    } else if (!(await confirmar({ titulo: 'Excluir esta fatura?', texto: 'As notas, a classificação e o resultado desta fatura serão apagados, junto com a guia dela. A memória de classificação continua.', ok: 'Excluir', perigo: true }))) return;
    try {
      for (const g of apagar) await store.excluirGuia(g.id);
      await store.excluirApuracao(a.id); delete ESTADOS[a.id];
      lista = lista.filter((x) => x.id !== a.id);
      await store.registrar(emp.id, 'fronteira', 'Fatura excluída', { texto: resumoFatura(a).titulo });
      toast('Fatura excluída.'); telaLista();
    } catch (e) { toast(e.message); }
  }
  function abrirNova() {
    if (travada) { toast('Competência fechada. Reabra-a no Resumo da empresa para incluir faturas.'); return; }
    soltar(); travada = travadaComp;
    const k = chaveNova();
    const F = ESTADOS[k] || (ESTADOS[k] = novoEstado());
    if (!F.receitaDefinida) { F.receita = ''; F.receitaDefinida = true; }   // cálculo manual: a receita é sempre informada pelo usuário
    editor(F, k);
  }
  function abrirFatura(a, pedirRevisao) {
    const k = a.id;
    if (!ESTADOS[k]) {
      const d = a.dados || {};
      if (!d.notas?.length) { telaLegado(a); return; }
      const F = novoEstado();
      Object.assign(F, { modo: d.modo || a.modo || 'conferencia', passo: Math.min(d.passo || 1, 3), receita: d.receita || (d.modo === 'manual' ? '' : '1154'), receitaDefinida: true, guias: d.guias || [], notas: d.notas, cls: d.cls || {}, filtro: d.filtro || 'pend',
        agrupar: d.agrupar || 'itens', st: d.st || {}, descartadas: d.descartadas || [], outroDest: d.outroDest || [], repetidas: d.repetidas || {}, rascunhoId: a.id, salvoEm: a.atualizado_em,
        concluidos: d.concluidos || {}, descons: d.descons || {}, feitasGuia: d.feitasGuia || {}, vencManual: d.vencManual || {}, expandido: {} });
      ESTADOS[k] = F;
    }
    const F = ESTADOS[k];
    F.ro = ocupada(a) ? { nome: a.editando_nome || 'Outra pessoa', min: Math.max(1, Math.round((Date.now() - new Date(a.editando_em).getTime()) / 60000)) } : null;
    travada = travadaComp || !!F.ro;
    if (!F.ro) pegar(a.id);
    F.pedirRevisao = pedirRevisao || null;
    editor(F, k);
  }
  // fatura concluída em versão anterior (só o resumo foi guardado)
  function telaLegado(a) {
    const r = a.resultado || {}; const rec = a.dados?.receita || a.receita || '';
    raiz.replaceChildren(...[h('div', { class: 'head' }, h('div', null, h('h1', null, `Receita ${rec} · ${compLonga(S.comp)}`), h('div', { class: 'sub' }, 'Concluída numa versão anterior do apura. (só o resumo foi guardado).')),
      h('button', { class: 'btn ghost', onclick: telaLista }, '← Faturas')),
    h('div', { class: 'kpis' }, kpiL('Cobrado', fmtMoeda(r.cobrado)), kpiL('Devido', fmtMoeda(r.devido)), kpiL('A contestar', fmtMoeda(r.contestavel), 'amber')),
    (r.notas || []).length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl res', 'data-ord': 'fr-res' }, h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', { class: 'r' }, 'Cobrado'), h('th', { class: 'r' }, 'Devido'), h('th', { class: 'r' }, 'Diferença'))),
      h('tbody', null, ...r.notas.map((n) => h('tr', null, h('td', { class: 'num' }, h('b', null, n.numero)), h('td', null, n.emit || ''), h('td', { class: 'r num' }, n.cobrado != null ? fmtMoeda(n.cobrado) : ''), h('td', { class: 'r num' }, fmtMoeda(n.devido)), h('td', { class: 'r num' }, n.dif != null ? fmtMoeda(n.dif) : '')))))) : null,
    h('div', { class: 'msg info slim', style: { marginTop: '14px' } }, 'Para ver os itens, emitir a relação ou a revisão, importe os arquivos de novo em “+ Nova fatura”. As classificações já ficaram na memória.')].filter(Boolean));
  }
  function bannerTrava(F) {
    if (F?.ro) return h('div', { class: 'msg warn slim' }, h('b', null, `${F.ro.nome} está editando esta fatura (há ${F.ro.min} min). `), 'A fatura abriu só para consulta, para ninguém perder trabalho. Volte em alguns minutos.');
    return travadaComp ? h('div', { class: 'msg info slim' }, h('b', null, 'Competência fechada. '), 'Para alterar, destrave no Resumo da empresa.') : null;
  }
  function avisosEmpresa() {
    const out = [];
    if (ehSimples(emp)) out.push(h('div', { class: 'msg warn slim' }, h('b', null, 'Simples Nacional: '), 'o cálculo usa a diferença entre a alíquota interna e a interestadual sobre o valor da operação (LC 123/2006, art. 13). Confira com o extrato.'));
    for (const r of C.regimes) {
      const dias = r.fim ? diasAte(r.fim) : null;
      out.push(h('div', { class: 'msg slim ' + (dias !== null && dias <= 30 ? 'warn' : 'info') }, h('b', null, `Regime especial ${r.tipo}${r.numero ? ' nº ' + r.numero : ''}: `),
        (r.efeitos || []).filter((e) => e.tipo !== 'outro').length ? 'os efeitos cadastrados entram no cálculo. ' : 'sem efeito cadastrado no cálculo (só observação). ',
        dias === null ? '' : dias < 0 ? `Venceu em ${fmtData(r.fim)}.` : dias <= 30 ? `Vence em ${fmtData(r.fim)} (faltam ${dias} dia(s)).` : `Vigente até ${fmtData(r.fim)}.`));
    }
    return out;
  }
  function kpiL(t, v, cor = '') { return h('div', { class: 'kpi ' + cor }, h('div', { class: 'small muted' }, t), h('div', { class: 'v num' }, v)); }

  // ------------------------------------------------------------------ FATURA (editor)
  function editor(F, chaveF) {
  F.processar = (r) => processar(r);
  let tRasc = null;
  const redesenha = () => { raiz.replaceChildren(...tela().filter(Boolean)); clearTimeout(tRasc); tRasc = setTimeout(salvarRascunho, 1500); };
  function dadosFatura() {
    return { modulo: 'fronteira', versao: 2, st: F.st, modo: F.modo, passo: F.passo, receita: F.receita, guias: F.guias, notas: F.notas, cls: F.cls, filtro: F.filtro, agrupar: F.agrupar,
      descartadas: F.descartadas.map((n) => ({ numero: n.numero })), outroDest: F.outroDest.map((n) => ({ numero: n.numero })), repetidas: F.repetidas || {}, concluidos: F.concluidos || {}, descons: F.descons || {}, feitasGuia: F.feitasGuia || {}, vencManual: F.vencManual || {} };
  }
  function receitasDaFatura() { return F.modo === 'conferencia' && F.guias.length ? [...new Set(F.guias.map((g) => g.receita))] : [F.receita]; }
  function statusAtual() { const rs = receitasDaFatura(); return rs.length && rs.every((r) => F.concluidos?.[r]) ? 'concluida' : 'rascunho'; }
  function resumoAtual() {
    const receitas = {};
    for (const [rec, c] of Object.entries(F.concluidos || {})) receitas[rec] = { cobrado: c.cobrado, devido: c.devido, contestavel: c.contestavel, n: c.n, guia: c.guia || null, revisao: c.revisao || null, notas: c.notas || [], porClasse: c.porClasse || null };
    const forn = [...new Set(F.notas.map((n) => n.emit.cnpj))];
    const idx = [...new Set([...F.notas.map((n) => `${n.emit.cnpj}|${n.numero}`), ...F.guias.flatMap((g) => g.notas.map((x) => `${x.cnpj || ''}|${x.numero}`))])];
    return { receitas, fornecedores: forn, notasIdx: idx, guias: F.guias.map((g) => ({ receita: g.receita, numero: g.numero, total: g.total, vencimento: g.vencimento })), modo: F.modo, receita: F.receita };
  }
  async function salvarRascunho(forcar = false) {
    if (!F.notas.length || F.salvandoRasc || F.ro) return;
    if (F.rascunhoId && (!F.pulso || Date.now() - F.pulso > 120000)) { F.pulso = Date.now(); pegar(F.rascunhoId); }
    const assin = assinatura();
    if (assin === F.assinRasc && !forcar) return;
    F.salvandoRasc = true;
    try {
      const r = await store.salvarApuracao({ id: F.rascunhoId, empresa_id: emp.id, competencia: comp, modo: F.modo, status: statusAtual(), dados: dadosFatura(), resultado: resumoAtual() });
      if (!F.rascunhoId) { F.rascunhoId = r.id; ESTADOS[r.id] = F; if (chaveF !== r.id) delete ESTADOS[chaveF]; chaveF = r.id; }
      F.assinRasc = assin; F.salvoEm = new Date().toISOString();
      const el = document.getElementById('fr-salvo'); if (el) el.textContent = 'Salvo às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch { /* tenta de novo na próxima alteração */ } finally { F.salvandoRasc = false; }
  }
  function assinatura() { return JSON.stringify([F.passo, F.cls, F.st, F.notas.length, F.guias.length, F.modo, F.receita, F.concluidos, F.descons]); }
  F.redesenha = redesenha;

  function tela() {
    const ind = ehIndustria(emp);
    const cab = h('div', { class: 'head' },
      h('div', null, h('h1', null, 'Fronteira · ' + compLonga(S.comp)),
        h('div', { class: 'sub' }, F.modo === 'conferencia' ? 'Confira a fatura da SEFAZ com as suas notas.' : 'Calcule as guias a partir das notas, sem fatura da SEFAZ.',
          h('span', { id: 'fr-salvo', class: 'small', style: { marginLeft: '10px', color: 'var(--mut2)' } }, F.salvoEm && F.notas.length ? 'Salvo às ' + new Date(F.salvoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''))),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        h('button', { class: 'btn ghost sm', id: 'fr-voltar', onclick: async () => { await salvarRascunho(); lista = (await store.faturas(emp.id, comp).catch(() => lista)).filter(ehFronteira); telaLista(); } }, '← Faturas'),
        h('div', { class: 'seg so-pc', role: 'tablist' },
          ...[['conferencia', 'Conferência'], ['manual', 'Cálculo manual']].map(([m, r]) => h('button', { class: F.modo === m ? 'on' : '', onclick: () => trocarModo(m) }, r)))));
    const avisoInd = ind && !ehSimples(emp) && F.modo === 'manual' ? h('div', { class: 'msg warn slim' }, h('b', null, 'Indústria: '), 'a SEFAZ não gera fatura de DIFAL. Confira se a receita correta é a 1108.') : null;
    const passos = h('div', { class: 'steps' }, ...['Importar', 'Classificar e analisar', 'Resultado'].map((t, i) =>
      h('button', { class: 'st' + (F.passo === i + 1 ? ' on' : '') + (F.passo > i + 1 ? ' done' : ''), disabled: !podeIr(i + 1), onclick: () => irPasso(i + 1) },
        h('span', { class: 'n' }, F.passo > i + 1 ? '✓' : String(i + 1)), t)),
      F.notas.length && !travada && !Object.keys(F.concluidos || {}).length ? h('button', { class: 'btn ghost sm recomecar', id: 'fr-recomecar', title: 'Descartar esta importação e começar de novo', onclick: recomecar }, '↺ Recomeçar') : null);
    const corpo = F.passo === 1 ? passoImportar() : F.passo === 2 ? passoAnalise() : passoResultado();
    return [cab, bannerTrava(F), ...avisosEmpresa(), avisoInd, passos, corpo];
  }
  const semReceita = () => F.modo === 'manual' && !/^\d{4,6}$/.test(F.receita || '');
  function podeIr(p) { if (p === 1) return true; if (semReceita()) return false; if (p === 2) return F.notas.length > 0; return F.notas.length > 0 && pendentes() === 0; }
  function irPasso(p) {
    if (!podeIr(p)) return; if (p === 3) calcular();
    if (p === 2 && F.passo === 1) { const t = linhasItens().filter((x) => x.fat); F.filtro = t.some((x) => !x.c.ok && !x.c.classe) ? 'pend' : t.some((x) => !x.c.ok) ? 'sug' : 'todos'; F.foco = 0; }
    F.passo = p; redesenha();
  }
  async function trocarModo(m) {
    if (m === F.modo) return;
    if (F.notas.length && !(await confirmar({ titulo: 'Trocar de modo?', texto: 'As notas importadas continuam. As guias da SEFAZ só são usadas na Conferência.', ok: 'Trocar' }))) return;
    F.modo = m; F.resultado = null; if (F.passo === 3) F.passo = 2; redesenha();
  }

  // ------------------------------------------------------------------ 1. IMPORTAR
  function passoImportar() {
    const inp = h('input', { type: 'file', multiple: true, accept: '.xml,.pdf,.txt,.zip', style: { display: 'none' }, onchange: () => importar(inp.files) });
    const drop = h('div', { class: 'drop so-pc', tabindex: '0', onclick: () => inp.click(), onkeydown: (e) => { if (e.key === 'Enter') inp.click(); },
      ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); importar(e.dataTransfer.files); } },
      icon('upload', 26), h('b', null, 'Arraste os arquivos aqui ou clique para escolher'),
      h('div', { class: 'small muted' }, F.modo === 'conferencia' ? 'Notas (XML, PDF, SPED ou ZIP) e o extrato da SEFAZ em PDF — tudo junto.' : 'Notas em XML, PDF (DANFE), SPED Fiscal (TXT) ou ZIP com XMLs.'),
      h('div', { class: 'small muted', style: { marginTop: '4px' } }, 'PDF escaneado (imagem) pode exigir conferência manual. O XML é sempre o mais preciso.'), inp);
    const receitaBox = campoReceita();
    const lista = resumoImportacao();
    const demo = store.demo && !F.notas.length ? h('button', { class: 'btn ghost sm', onclick: carregarExemplo }, 'Usar arquivos de exemplo (fictícios)') : null;
    return h('div', { class: 'gridimp' },
      h('div', null, travada ? h('div', { class: 'card allok' }, 'Competência fechada.') : drop, !travada && !store.demo ? botaoCapturadas({ S, emp, comp: S.comp, tipos: ['nfe'], receber: (fs) => importar(fs), rotulo: 'Usar NF-e capturadas' }) : null, h('div', { id: 'fr-prog', class: 'small muted', style: { marginTop: '8px', minHeight: '16px' } }), demo),
      h('div', { class: 'card' }, receitaBox, lista,
        h('div', { class: 'acts-end' },
          F.notas.length && !travada ? h('button', { class: 'btn ghost so-pc', onclick: limpar }, F.rascunhoId ? 'Excluir fatura' : 'Limpar') : null,
          h('button', { class: 'btn primary', id: 'fr-cont', disabled: !F.notas.length || semReceita(), title: semReceita() ? 'Informe a receita da guia' : '', onclick: () => irPasso(2) }, 'Continuar →'))));
  }
  function campoReceita() {
    if (F.modo === 'conferencia') {
      return h('div', null, h('div', { class: 'lbl' }, 'Guias da SEFAZ'),
        F.guias.length ? h('div', { class: 'glist' }, ...F.guias.map((g, i) => h('div', { class: 'gl' },
          h('div', null, h('b', null, `${g.receita} · ${descReceita(g.receita)}`), h('div', { class: 'small muted num' }, `Ref. ${g.referencia || compBarra(S.comp)} · venc. ${fmtData(g.vencimento)} · ${qtdNotas(g.notas.length)}`)),
          h('b', { class: 'num' }, fmtMoeda(g.total)),
          h('button', { class: 'x', title: 'Remover', onclick: () => { F.guias.splice(i, 1); F.resultado = null; redesenha(); } }, '×'))))
          : h('div', { class: 'small muted', style: { marginBottom: '14px' } }, 'Nenhum extrato ainda. Inclua o PDF do extrato junto com as notas.'));
    }
    const dl = h('datalist', { id: 'dl-rec' }, ...(CACHE.receitas || RECEITAS).map((r) => h('option', { value: r.codigo }, `${r.codigo} – ${r.descricao}`)));
    const txtDesc = () => (F.receita ? descReceita(F.receita) : 'Informe a receita da guia para continuar.');
    const inp = h('input', { class: 'input' + (F.receita ? '' : ' vazio'), list: 'dl-rec', value: F.receita || '', maxlength: '6', placeholder: 'Código da receita', onchange: (e) => trocarReceita(e.target.value.replace(/\D/g, '')), oninput: (e) => {
      F.receita = e.target.value.replace(/\D/g, ''); F.resultado = null; desc.textContent = txtDesc(); inp.classList.toggle('vazio', !F.receita);
      const b = document.getElementById('fr-cont'); if (b) { b.disabled = !F.notas.length || semReceita(); b.title = semReceita() ? 'Informe a receita da guia' : ''; }
      document.querySelectorAll('.chips .chip[data-rec]').forEach((c) => c.classList.toggle('on', c.dataset.rec === F.receita)); } });
    const desc = h('div', { class: 'small muted', style: { marginTop: '5px' } }, txtDesc());
    return h('div', { style: { marginBottom: '16px' } }, h('label', { class: 'lbl' }, 'Receita da guia'), inp, dl, desc,
      h('div', { class: 'chips' }, ...(CACHE.receitas || RECEITAS).slice(0, 5).map((r) => h('button', { class: 'chip' + (F.receita === r.codigo ? ' on' : ''), 'data-rec': r.codigo, title: r.descricao, onclick: async () => { if (await trocarReceita(r.codigo)) redesenha(); } }, r.codigo))));
  }
  function resumoImportacao() {
    const itens = F.notas.reduce((s, n) => s + n.itens.length, 0);
    const lin = [];
    if (F.notas.length) lin.push(h('div', { class: 'kv' }, h('span', null, 'Notas de outros estados'), h('b', null, `${qtdNotas(F.notas.length)} · ${itens} ${itens === 1 ? 'item' : 'itens'}`)));
    if (F.descartadas.length) lin.push(h('div', { class: 'kv muted' }, h('span', null, 'Notas internas (PB) descartadas'), h('span', null, String(F.descartadas.length))));
    if (F.outroDest.length) lin.push(h('div', { class: 'kv muted', title: F.outroDest.map((n) => n.numero).join(', ') }, h('span', null, 'De outro destinatário (fora)'), h('span', null, String(F.outroDest.length))));
    const duv = F.notas.filter((n) => n.leituraDuvidosa).length;
    if (duv) lin.push(h('div', { class: 'msg warn slim' }, `${duv} nota(s) em PDF com leitura a conferir (itens não somam o total). Se tiver, use o XML.`));
    for (const a of F.avisos.slice(-3)) lin.push(h('div', { class: 'small muted' }, a));
    if (F.erros.length) lin.push(h('details', { class: 'small' }, h('summary', { style: { color: 'var(--red)', cursor: 'pointer' } }, `${F.erros.length} arquivo(s) não lido(s)`), ...F.erros.map((e) => h('div', { class: 'muted' }, e))));
    return h('div', { class: 'imp' }, ...lin);
  }
  async function importar(files) {
    if (!files?.length) return;
    const prog = document.getElementById('fr-prog');
    const r = await lerArquivos(files, (i, t, nome) => { if (prog) prog.textContent = `Lendo ${i} de ${t}: ${nome}`; });
    if (prog) prog.textContent = '';
    store.salvarPrecos(precosDeNotas(r.notas, emp, String(comp).slice(0, 7), 'fronteira')).catch(() => {});
    await processar(r);
  }
  async function processar(r) {
    const porCnpj = new Map();
    for (const n of r.notas) if (n.emit.uf !== 'PB' && n.dest.cnpj && n.dest.cnpj.length === 14 && (n.origem !== 'pdf' || n.dest.confiavel)) porCnpj.set(n.dest.cnpj, (porCnpj.get(n.dest.cnpj) || 0) + 1);
    const itens = [...r.guias.map((g) => ({ tipo: 'ie', valor: g.ie, oque: `Extrato da SEFAZ (receita ${g.receita})` })),
      ...[...porCnpj.entries()].map(([c, q]) => ({ tipo: 'cnpj', valor: c, oque: `${q} nota(s) com este destinatário` }))];
    const esc = await conferirEmpresa({ S, emp, itens, abrir: (id) => ctx.abrir?.(id, 'fronteira') });
    if (esc === 'cancelar') { toast('Importação cancelada.'); return; }
    if (esc === 'trocou') { guardarImportacao('fronteira', r); return; }
    if (r.guias.length && avisoSemIE(emp)) r.avisos.push(avisoSemIE(emp));
    const rep = notasRepetidas(r);
    if (rep.length && !(await confirmar({ titulo: `${rep.length} nota(s) já estão em outra fatura`, texto: rep.slice(0, 8).map((x) => `NF ${x.numero} (${x.onde})`).join(' · ') + (rep.length > 8 ? ` e mais ${rep.length - 8}` : '') + '. Confira para não cobrar nem contestar a mesma nota duas vezes.', ok: 'Importar mesmo assim', cancelar: 'Cancelar' }))) { toast('Importação cancelada.'); return; }
    for (const x of rep) F.repetidas[x.k] = x.onde;
    adicionar(r, true); redesenha();
    toast(`${qtdNotas(r.notas.length)} e ${r.guias.length} ${r.guias.length === 1 ? 'extrato lido' : 'extratos lidos'}${r.erros.length ? ` · ${r.erros.length} com erro` : ''}.`);
  }
  // notas que já aparecem em outra fatura (mesma competência ou meses próximos)
  function notasRepetidas(r) {
    const onde = new Map();
    for (const a of C.hist) {
      if (a.id === F.rascunhoId) continue;
      const rot = `${compBarra(a.competencia.slice(0, 7))} · ${resumoFatura(a).receitas.join('+')}`;
      for (const k of a.resultado?.notasIdx || (a.resultado?.notas || []).map((n) => `${n.cnpj || ''}|${n.numero}`)) onde.set(k, rot);
    }
    if (!onde.size) return [];
    const porNum = new Map([...onde.entries()].map(([k, v]) => [k.split('|')[1], v]));
    const achar = (cnpj, numero) => onde.get(`${cnpj}|${numero}`) || (!cnpj || [...onde.keys()].some((k) => k.startsWith('|')) ? porNum.get(String(numero)) : null);
    const out = new Map();
    for (const n of r.notas) { const o = achar(n.emit.cnpj, n.numero); if (o) out.set(`${n.emit.cnpj}|${n.numero}`, { k: `${n.emit.cnpj}|${n.numero}`, numero: n.numero, onde: o }); }
    for (const g of r.guias) for (const x of g.notas) { const o = achar(x.cnpj || '', x.numero); if (o && !out.has(`${x.cnpj || ''}|${x.numero}`)) out.set(`${x.cnpj || ''}|${x.numero}`, { k: `${x.cnpj || ''}|${x.numero}`, numero: x.numero, onde: o }); }
    return [...out.values()];
  }
  function adicionar(r, conferido = false) {
    const cnpj = emp.cnpj;
    for (const n of r.notas) {
      if (F.notas.some((x) => chaveNota(x) === chaveNota(n))) continue;
      if (n.emit.uf === 'PB') { F.descartadas.push(n); continue; }
      if (!conferido && n.origem === 'xml' && n.dest.cnpj && n.dest.cnpj.length === 14 && n.dest.cnpj !== cnpj) { F.outroDest.push(n); continue; }
      F.notas.push(n);
    }
    for (const g of r.guias) { const i = F.guias.findIndex((x) => x.numero && x.numero === g.numero); if (i >= 0) F.guias[i] = g; else F.guias.push(g); }
    if (r.guias.length && F.modo !== 'conferencia') F.modo = 'conferencia';
    F.erros.push(...r.erros); F.avisos.push(...r.avisos); F.resultado = null;
    sugerirTudo();
  }
  // descarta a fatura em andamento (notas, guias importadas e classificação desta tela) e volta para Importar
  async function recomecar() {
    if (!await confirmar({ titulo: 'Recomeçar esta fatura?', texto: 'As notas e guias importadas e a classificação feita nesta fatura serão descartadas. O que o apura aprendeu de classificação dos produtos continua guardado.', ok: 'Recomeçar', cancelar: 'Cancelar' })) return;
    try {
      clearTimeout(timer);
      if (F.rascunhoId) { await store.excluirApuracao(F.rascunhoId); lista = lista.filter((x) => x.id !== F.rascunhoId); await store.registrar(emp.id, 'fronteira', 'Importação descartada (recomeçar)', { texto: F.receita ? 'Receita ' + F.receita : '' }); }
      Object.assign(F, novoEstado(), { modo: F.modo, receita: F.modo === 'manual' ? '' : F.receita, receitaDefinida: false });
      redesenha(); raiz.closest('.content')?.scrollTo({ top: 0, behavior: 'smooth' }); toast('Concluído. Importe os arquivos novamente.');
    } catch (e) { toast(e.message); }
  }
  async function limpar() {
    if (F.rascunhoId) { await excluirFatura({ id: F.rascunhoId, dados: dadosFatura(), resultado: resumoAtual() }); return; }
    Object.assign(F, novoEstado(), { modo: F.modo, receita: F.receita, receitaDefinida: true }); redesenha();
  }
  // ao reimportar, as sugestões usam a memória mais recente

  // ------------------------------------------------------------------ 2. CLASSIFICAR E ANALISAR
  function sugerirTudo() {
    for (const n of F.notas) {
      const kn = chaveNota(n); F.cls[kn] ||= {};
      for (const it of n.itens) {
        const c = F.cls[kn][it.n];
        if (c && c.ok) continue;
        const s = sugerirClasse(it, n, emp, C.aprendidos);
        F.cls[kn][it.n] = { classe: s.classe, por: s.por, ok: false };
      }
    }
  }
  // notas da fatura (na Conferência, só elas precisam de classificação)
  const cobradas = () => {
    if (F.modo !== 'conferencia' || !F.guias.length) return null;
    return new Set(F.guias.flatMap((g) => g.notas.map((x) => x.numero + '|' + (x.cnpj || ''))));
  };
  const naFatura = (n, set) => !set || set.has(n.numero + '|' + n.emit.cnpj) || set.has(n.numero + '|');
  const linhasItens = () => { const set = cobradas(); return F.notas.flatMap((n) => n.itens.map((it) => ({ n, it, c: F.cls[chaveNota(n)][it.n], fat: naFatura(n, set) }))); };
  // ordem escolhida no título da coluna (dentro de cada nota; as setas do teclado seguem a mesma ordem)
  const VAL_ITEM = { Produto: (x) => limparDescricao(x.it.xProd), NCM: (x) => x.it.ncm || '', CFOP: (x) => x.it.cfop || '', Valor: (x) => x.it.vProd || 0, Classe: (x) => (x.c?.classe ? CLASSES[x.c.classe].nome : '') };
  const ordenarItens = (l) => {
    const st = ordemSalva('fr-itens'); const f = st && VAL_ITEM[st.col]; if (!f) return l;
    const m = st.dir === 'asc' ? 1 : -1;
    const cmp = (va, vb) => (typeof va === 'number' ? va - vb : compararTexto(va, vb)) * m;
    // itens ordenados dentro de cada nota; as notas seguem a mesma ordem (valor: soma da nota; texto: o primeiro item)
    const notas = new Map(); l.forEach((x) => { if (!notas.has(x.n)) notas.set(x.n, []); notas.get(x.n).push(x); });
    const gs = [...notas.values()].map((its, k) => { const o = its.map((x, j) => ({ x, j })).sort((a, b) => cmp(f(a.x), f(b.x)) || a.j - b.j).map((y) => y.x);
      const v = typeof f(o[0]) === 'number' ? o.reduce((s, x) => s + f(x), 0) : f(o[0]); return { o, v, k }; });
    return gs.sort((a, b) => cmp(a.v, b.v) || a.k - b.k).flatMap((g) => g.o);
  };
  const pendentes = () => linhasItens().filter((x) => x.fat && !x.c?.ok).length;
  const passa = (x) => F.filtro === 'fora' ? !x.fat : x.fat && (F.filtro === 'todos' || (F.filtro === 'pend' && !x.c.ok && !x.c.classe) || (F.filtro === 'sug' && !x.c.ok && x.c.classe) || (F.filtro === 'ok' && x.c.ok));

  // memória: salva na hora (em lotes), com o código e com a descrição limpa
  let fila = [], timer = null;
  function lembrar(lista) {
    for (const x of lista) for (const ch of x.chaves) { C.aprendidos[ch] = x.classe; fila.push({ chave: ch, classe: x.classe, descricao: x.descricao || '', ncm: x.ncm || '' }); }
    clearTimeout(timer); timer = setTimeout(gravar, 250);
  }
  async function gravar() {
    if (!fila.length) return; const lote = [...new Map(fila.map((x) => [x.chave, x])).values()]; fila = [];
    try { await store.aprender(emp.id, lote); } catch (e) { toast('Não foi possível salvar a classificação: ' + e.message); }
  }
  const memoria = (x, classe) => ({ chaves: chavesProduto(x.it, x.n), classe, descricao: limparDescricao(x.it.xProd), ncm: x.it.ncm });

  // classificou um: os parecidos (mesmo produto, ou mesmo NCM do mesmo fornecedor) viram sugestão na hora
  function propagar(x, classe) {
    const dk = chaveDesc(x.it.xProd); let n = 0;
    for (const y of linhasItens()) {
      if (y.c.ok || y === x || (y.n === x.n && y.it === x.it)) continue;
      const igual = chaveDesc(y.it.xProd) === dk || (x.it.cProd && y.it.cProd === x.it.cProd && y.n.emit.cnpj === x.n.emit.cnpj);
      const parecido = y.n.emit.cnpj === x.n.emit.cnpj && y.it.ncm && y.it.ncm === x.it.ncm;
      if (igual || parecido) { y.c.classe = classe; y.c.por = igual ? 'mesmo produto' : 'semelhança (mesmo NCM e fornecedor)'; n++; }
    }
    return n;
  }

  function passoAnalise() {
    const todas = linhasItens(); const fat = todas.filter((x) => x.fat);
    const semSug = fat.filter((x) => !x.c.ok && !x.c.classe).length, sug = fat.filter((x) => !x.c.ok && x.c.classe).length, ok = fat.filter((x) => x.c.ok).length, fora = todas.length - fat.length;
    const filtros = [['pend', `A classificar (${semSug})`], ['sug', `Sugeridos (${sug})`], ['ok', `Confirmados (${ok})`], ['todos', 'Todos'], ...(fora ? [['fora', `Fora da fatura (${fora})`]] : [])];
    const visiveis = ordenarItens(todas.filter(passa));
    const modoVis = h('div', { class: 'seg' }, ...[['itens', 'Itens'], ['ncm', 'Por NCM'], ['forn', 'Por fornecedor']].map(([k, t]) => h('button', { class: F.agrupar === k ? 'on' : '', onclick: () => { F.agrupar = k; F.abertosG = new Set(); redesenha(); } }, t)));
    const barra = h('div', { class: 'toolbar' },
      h('div', { class: 'seg' }, ...filtros.map(([k, t]) => h('button', { class: F.filtro === k ? 'on' : '', onclick: () => { F.filtro = k; F.foco = 0; redesenha(); } }, t))),
      modoVis, h('div', { class: 'grow' }),
      sug ? h('button', { class: 'btn ghost sm', onclick: aceitarTodas }, `Aceitar as ${sug} sugestões`) : null,
      h('button', { class: 'btn primary sm', disabled: pendentes() > 0, title: pendentes() ? 'Classifique todos os itens da fatura' : '', onclick: () => irPasso(3) }, 'Calcular →'));
    const dica = F.filtro === 'fora' ? h('div', { class: 'msg info slim' }, 'Estas notas foram importadas, mas não estão na fatura da SEFAZ. Não precisam ser classificadas para calcular.') : null;
    const ajuda = F.agrupar === 'itens' ? h('div', { class: 'kbd small muted' }, h('kbd', null, '↑'), h('kbd', null, '↓'), ' navegar · ', h('kbd', null, 'A'), ' aceitar sugestão · ', h('kbd', null, 'N'), ' não entra · ',
      h('kbd', null, '1'), '–', h('kbd', null, String(ORD.length)), ' escolher a classe · os parecidos recebem a mesma sugestão na hora')
      : h('div', { class: 'small muted', style: { marginTop: '10px' } }, 'Escolha a classe do grupo inteiro. Marque “virar regra” para o sistema sugerir sempre assim.');
    if (!visiveis.length) return h('div', null, barra, dica, h('div', { class: 'card allok' }, F.filtro === 'pend' ? 'Nenhum item sem sugestão. Confira os sugeridos.' : 'Nada neste filtro.'), ajuda);
    if (F.agrupar !== 'itens') return h('div', null, barra, dica, tabelaGrupos(visiveis), ajuda);
    F.foco = Math.min(F.foco, visiveis.length - 1);
    const grupos = []; let atual = null;
    visiveis.forEach((x, i) => {
      if (!atual || atual.n !== x.n) { atual = { n: x.n, linhas: [] }; grupos.push(atual); }
      atual.linhas.push({ ...x, i });
    });
    const tabela = h('div', { class: 'tcard', id: 'fr-tab', tabindex: '0', onkeydown: teclado },
      tabelaOrdenavel(h('table', { class: 'tbl itens fixa' }, h('colgroup', null, h('col'), h('col', { style: { width: '96px' } }), h('col', { style: { width: '70px' } }), h('col', { style: { width: '120px' } }), h('col', { style: { width: '230px' } }), h('col', { style: { width: '44px' } })),
        h('thead', null, h('tr', null, h('th', null, 'Produto'), h('th', null, 'NCM'), h('th', null, 'CFOP'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Classe'), h('th', null, ''))),
        h('tbody', null, ...grupos.flatMap((g) => [
          h('tr', { class: 'grp' }, h('td', { colspan: '6' }, h('b', null, `NF ${g.n.numero}`), ` · ${g.n.emit.nome || fmtCNPJ(g.n.emit.cnpj)} · ${g.n.emit.uf}`,
            ...regrasDaNota(g.n).filter((r) => r.id !== 'ipi').map((r) => h('span', { class: 'rg' }, r.nome)),
            g.n.leituraDuvidosa ? h('span', { class: 'rg warn' }, 'leitura do PDF a conferir') : null)),
          ...g.linhas.map((x) => linhaItem(x))]))), 'fr-itens', { aoMudar: () => { F.foco = 0; redesenha(); } }));
    setTimeout(() => { const t = document.getElementById('fr-tab'); if (t && !document.querySelector('.overlay')) { t.focus({ preventScroll: true }); t.querySelector('tr.foco')?.scrollIntoView({ block: 'nearest' }); } }, 0);
    return h('div', null, barra, dica, tabela, ajuda);
  }

  // visão agrupada: uma decisão por NCM ou por fornecedor
  function tabelaGrupos(visiveis) {
    const porNCM = F.agrupar === 'ncm';
    const mapa = new Map();
    for (const x of visiveis) {
      const k = porNCM ? (x.it.ncm || '—') : x.n.emit.cnpj;
      if (!mapa.has(k)) mapa.set(k, { k, rot: porNCM ? (x.it.ncm || 'sem NCM') : (x.n.emit.nome || fmtCNPJ(x.n.emit.cnpj)), sub: porNCM ? '' : `${fmtCNPJ(x.n.emit.cnpj)} · ${x.n.emit.uf}`, itens: [] });
      mapa.get(k).itens.push(x);
    }
    const grupos = [...mapa.values()].sort((a, b) => b.itens.length - a.itens.length || b.itens.reduce((s, x) => s + x.it.vProd, 0) - a.itens.reduce((s, x) => s + x.it.vProd, 0));
    const linhas = grupos.flatMap((g) => {
      const classes = [...new Set(g.itens.map((x) => x.c.classe || ''))];
      const atual = classes.length === 1 ? classes[0] : '__mix';
      const valor = g.itens.reduce((s, x) => s + x.it.vProd, 0);
      const exemplos = [...new Set(g.itens.map((x) => resumirProduto(limparDescricao(x.it.xProd), x.it.cProd)))];
      const sel = h('select', { class: 'csel' + (g.itens.every((x) => x.c.ok) ? ' ok' : atual && atual !== '__mix' ? ' sug' : ' none'), onclick: (e) => e.stopPropagation(),
        onchange: (e) => aplicarGrupo(g, e.target.value, regra.checked) },
      h('option', { value: '' }, atual === '__mix' ? 'Classes misturadas…' : 'A classificar'), ...ORD.map((k, j) => h('option', { value: k }, `${j + 1} · ${CLASSES[k].nome}`)));
      sel.value = atual === '__mix' ? '' : atual;
      const regra = h('input', { type: 'checkbox', title: 'Virar regra', onchange: (e) => {
        if (!e.target.checked) return;
        const cl = sel.value; if (!cl) { e.target.checked = false; toast('Escolha a classe do grupo primeiro.'); return; }
        aplicarGrupo(g, cl, true);
      } });
      const aberto = F.abertosG.has(g.k);
      const tr = h('tr', { class: 'clic' + (aberto ? ' aberto' : ''), onclick: () => { aberto ? F.abertosG.delete(g.k) : F.abertosG.add(g.k); redesenha(); } },
        h('td', null, h('b', null, g.rot), h('div', { class: 'small muted pn' }, g.sub || exemplos.slice(0, 3).join(' · '))),
        h('td', { class: 'r num' }, String(g.itens.length)), h('td', { class: 'r num' }, fmtMoeda(valor)),
        h('td', { 'data-ord': atual === '__mix' ? 'misturadas' : atual ? CLASSES[atual]?.nome || atual : '' }, sel, !g.itens.every((x) => x.c.ok) && atual && atual !== '__mix' ? h('button', { class: 'btn ghost xs', style: { marginLeft: '6px' }, onclick: (e) => { e.stopPropagation(); aplicarGrupo(g, atual, false); } }, 'Confirmar') : null),
        h('td', null, h('label', { class: 'small muted', style: { display: 'flex', gap: '5px', alignItems: 'center', whiteSpace: 'nowrap' }, onclick: (e) => e.stopPropagation() }, regra, 'virar regra')));
      if (!aberto) return [tr];
      return [tr, h('tr', { class: 'det' }, h('td', { colspan: '5' }, h('table', { class: 'mini' }, h('tbody', null, ...g.itens.map((x) => h('tr', null,
        h('td', null, limparDescricao(x.it.xProd)), h('td', { class: 'small muted' }, `NF ${x.n.numero}`), h('td', { class: 'r num' }, fmtMoeda(x.it.vProd)),
        h('td', null, x.c.classe ? CLASSES[x.c.classe].curto + (x.c.ok ? ' ✓' : ' (sugestão)') : 'A classificar')))))))];
    });
    return h('div', { class: 'tcard' }, h('table', { class: 'tbl res', 'data-ord': 'fr-grupos' },
      h('thead', null, h('tr', null, h('th', null, porNCM ? 'NCM' : 'Fornecedor'), h('th', { class: 'r' }, 'Itens'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Classe do grupo'), h('th', null, ''))),
      h('tbody', null, ...linhas)));
  }
  function aplicarGrupo(g, classe, virarRegra) {
    if (!classe) return;
    const mem = [];
    for (const x of g.itens) { x.c.classe = classe; x.c.ok = true; x.c.por = 'você'; mem.push(memoria(x, classe)); }
    if (virarRegra) {
      const chave = F.agrupar === 'ncm' ? regraNCM(g.k) : regraForn(g.k);
      mem.push({ chaves: [chave], classe, descricao: F.agrupar === 'ncm' ? `Regra: NCM ${g.k}` : `Regra: fornecedor ${g.rot}`, ncm: F.agrupar === 'ncm' ? g.k : '' });
    }
    lembrar(mem); F.resultado = null; redesenha();
    toast(`${g.itens.length} item(ns) classificados como ${CLASSES[classe].curto}${virarRegra ? ' · regra salva' : ''}.`);
  }
  function linhaItem(x) {
    const { n, it, c, i } = x;
    const sel = h('select', { class: 'csel' + (c.ok ? ' ok' : c.classe ? ' sug' : ' none'), onchange: (e) => { marcar(x, e.target.value || null); } },
      h('option', { value: '' }, 'A classificar'), ...ORD.map((k, j) => h('option', { value: k, selected: c.classe === k }, `${j + 1} · ${CLASSES[k].nome}`)));
    sel.value = c.classe || '';
    return h('tr', { class: (i === F.foco ? 'foco ' : '') + (c.ok ? 'conf' : ''), onclick: () => { F.foco = i; document.querySelectorAll('#fr-tab tr.foco').forEach((t) => t.classList.remove('foco')); }, title: it.xProd },
      h('td', { class: 'prod' }, h('div', { class: 'pn' }, limparDescricao(it.xProd) || '(sem descrição)'), it.cest ? h('div', { class: 'small muted' }, 'CEST ' + it.cest) : null, etiquetaST(n, it)),
      h('td', { class: 'num' }, it.ncm), h('td', { class: 'num' }, it.cfop), h('td', { class: 'r num' }, fmtMoeda(it.vProd)),
      h('td', null, sel, !c.ok && c.classe ? h('div', { class: 'small muted' }, 'sugestão · ' + c.por) : null),
      h('td', { class: 'r' }, !c.ok && c.classe ? h('button', { class: 'btn ghost xs', onclick: (e) => { e.stopPropagation(); marcar(x, c.classe); } }, 'Aceitar') : c.ok ? h('span', { class: 'okc' }, '✓') : null));
  }
  function etiquetaST(n, it) {
    if (F.modo === 'conferencia' && F.guias.length) return null;
    if (!['revenda'].includes(F.cls[chaveNota(n)]?.[it.n]?.classe)) return null;
    const st = acharST(it, CACHE.tabela || []); if (!st || st.como !== 'NCM') return null;
    const kn = chaveNota(n); F.st[kn] ||= {};
    const memo = C.aprendidos[`st|${n.emit.cnpj}|d:${chaveDesc(it.xProd)}`];
    if (F.st[kn][it.n] === undefined && memo !== undefined) F.st[kn][it.n] = memo === 'sim';
    const v = F.st[kn][it.n];
    const set = (val) => { F.st[kn][it.n] = val; C.aprendidos[`st|${n.emit.cnpj}|d:${chaveDesc(it.xProd)}`] = val ? 'sim' : 'nao';
      store.aprender(emp.id, [{ chave: `st|${n.emit.cnpj}|d:${chaveDesc(it.xProd)}`, classe: val ? 'sim' : 'nao', descricao: 'ST confirmada (Anexo 05 pelo NCM)', ncm: it.ncm }]).catch(() => {}); F.resultado = null; redesenha(); };
    return h('div', { class: 'small', style: { marginTop: '3px', display: 'flex', gap: '6px', alignItems: 'center' }, onclick: (e) => e.stopPropagation() },
      h('span', { class: 'rg warn', style: { marginLeft: 0 } }, v === undefined ? 'ST? (Anexo 05 pelo NCM)' : v ? 'Com ST → 1106' : 'Sem ST → 1154'),
      h('a', { onclick: () => set(true) }, 'tem ST'), h('span', { class: 'muted' }, '·'), h('a', { onclick: () => set(false) }, 'não tem'));
  }
  function marcar(x, classe) {
    const c = x.c;
    c.classe = classe; c.ok = !!classe; if (classe) c.por = 'você';
    let prop = 0;
    if (classe) { lembrar([memoria(x, classe)]); prop = propagar(x, classe); }
    F.resultado = null; redesenha();
    if (prop) toast(`${prop} item(ns) parecido(s) receberam a mesma sugestão.`);
  }
  function aceitarTodas() {
    const mem = [];
    for (const x of linhasItens()) if (x.fat && !x.c.ok && x.c.classe) { x.c.ok = true; mem.push(memoria(x, x.c.classe)); }
    lembrar(mem); F.resultado = null; redesenha(); toast('Sugestões aceitas e lembradas. Você ainda pode mudar qualquer item.');
  }
  function teclado(e) {
    if (e.target.tagName === 'SELECT') return;
    const vis = ordenarItens(linhasItens().filter(passa));
    const x = vis[F.foco]; if (!x) return;
    const k = e.key.toLowerCase();
    if (k === 'arrowdown') { F.foco = Math.min(vis.length - 1, F.foco + 1); e.preventDefault(); redesenha(); }
    else if (k === 'arrowup') { F.foco = Math.max(0, F.foco - 1); e.preventDefault(); redesenha(); }
    else if (k === 'a' && x.c.classe) { e.preventDefault(); marcar(x, x.c.classe); }
    else if (k === 'n') { e.preventDefault(); marcar(x, 'fora'); }
    else if (/^[1-6]$/.test(k)) { e.preventDefault(); { const cl = ORD[Number(k) - 1]; if (cl) marcar(x, cl); } }
  }

  // ------------------------------------------------------------------ 3. RESULTADO
  function classesDa(n) { const c = F.cls[chaveNota(n)]; return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.classe])); }
  // nota cobrada a menor marcada como "desconsiderada": não se revisa (a SEFAZ não cobra a mais), então conta pelo valor cobrado
  const chaveDescons = (l) => `${l.numero}|${l.cnpj || ''}`;
  function ajustarDescons(receita, conf) {
    const ds = new Set(F.descons?.[receita] || []);
    for (const l of conf.linhas) l.descons = l.status === 'cobrado_a_menos' && ds.has(chaveDescons(l));
    conf.devido = r2(conf.linhas.reduce((t, l) => t + (l.descons ? l.cobrado : (l.devido || 0)), 0));
    conf.aposRevisao = r2(conf.cobrado - conf.contestavel);
    return conf;
  }
  function alternarDescons(receita, ls) {
    F.descons ||= {}; const ds = new Set(F.descons[receita] || []);
    const marcar = ls.some((l) => !ds.has(chaveDescons(l)));
    for (const l of ls) marcar ? ds.add(chaveDescons(l)) : ds.delete(chaveDescons(l));
    F.descons[receita] = [...ds]; F.resultado = null; redesenha(); clearTimeout(timer); timer = setTimeout(gravar, 250);
  }
  // quanto do devido de cada receita vem de cada classe (revenda, uso, ativo…): rateia o devido de cada nota pelo ICMS dos itens
  const porClasseDe = porClasseCalc;
  // faturas concluídas em versões anteriores: guarda a separação por classe na primeira vez que são abertas
  function completarPorClasse() {
    const R = F.resultado; if (!R || !F.concluidos || travada) return;
    let mudou = false;
    for (const [rec, c] of Object.entries(F.concluidos)) {
      if (c.porClasse) continue;
      const ls = R.modo === 'conferencia' ? R.guias.find((x) => x.guia.receita === rec)?.conf.linhas : (R.receita === rec ? R.linhas : null);
      if (!ls) continue;
      c.porClasse = porClasseDe(rec, ls); mudou = true;
    }
    if (mudou) setTimeout(() => salvarRascunho(true).catch(() => {}), 0);
  }
  function calcular() {
    clearTimeout(timer); gravar();
    const P = CACHE.P || PARAM_PADRAO; const tabela = CACHE.tabela || [];
    const calc = (n, fr, rec) => calcularNota(n, { emp, classes: classesDa(n), freteCte: fr, receitaFrete: rec, receitaCobrada: F.modo === 'conferencia' && F.guias.length ? rec : null, stConfirm: F.st[chaveNota(n)] || {}, tabela, P, regimes: C.regimes });
    if (F.modo === 'conferencia' && F.guias.length) {
      F.resultado = { modo: 'conferencia', guias: F.guias.map((g) => ({ guia: g, conf: ajustarDescons(g.receita, conferir(g, F.notas, calc, P)) })) };
    } else {
      const rec = ['1106', '1131'].includes(F.receita) ? 'n1106' : 'n1154';
      const linhas = F.notas.map((n) => { const c = calc(n, 0, F.receita); return { numero: n.numero, emit: n.emit.nome, uf: n.emit.uf, devido: c[rec].devido, calc: c, nota: n }; }).filter((l) => l.devido > 0);
      F.resultado = { modo: 'manual', receita: F.receita, linhas, devido: r2(linhas.reduce((s, l) => s + l.devido, 0)) };
    }
    if (F.aba >= (F.resultado.guias?.length || 1)) F.aba = 0;
    completarPorClasse();
  }
  function passoResultado() {
    if (!F.resultado) calcular();
    const R = F.resultado;
    if (R.modo === 'conferencia') {
      const abas = R.guias.length > 1 ? h('div', { class: 'seg', style: { marginBottom: '14px' } }, ...R.guias.map((x, i) => h('button', { class: F.aba === i ? 'on' : '', onclick: () => { F.aba = i; redesenha(); } }, `${x.guia.receita} · ${descReceita(x.guia.receita)}`))) : null;
      return h('div', null, abas, blocoConferencia(R.guias[F.aba]));
    }
    return blocoManual(R);
  }
  function blocoConferencia({ guia, conf }) {
    if (F.concluidos?.[guia.receita] && !F.expandido?.[guia.receita]) return cartaoConcluido(guia.receita);
    const dias = guia.vencimento ? diasAte(guia.vencimento) : null;
    const prazo = dias === null ? null : h('div', { class: 'prazo ' + (dias < 0 ? 'red' : dias <= 3 ? 'red' : dias <= 7 ? 'amber' : '') },
      dias < 0 ? `Vencida há ${-dias} dia(s)` : dias === 0 ? 'Vence hoje — conteste hoje' : `Conteste até ${fmtData(guia.vencimento)} · faltam ${dias} dia(s)`);
    const cards = h('div', { class: 'kpis' },
      kpi('Cobrado pela SEFAZ', fmtMoeda(conf.cobrado)), kpi('Devido (sua análise)', fmtMoeda(conf.devido)),
      kpi('Contestável', fmtMoeda(conf.contestavel), conf.contestavel > 0 ? 'amber' : 'green'), kpi('Após revisão', fmtMoeda(conf.aposRevisao)));
    const menores = conf.linhas.filter((l) => l.status === 'cobrado_a_menos'); const pend = menores.filter((l) => !l.descons);
    const linkMenor = menores.length ? h('div', { class: 'small', style: { margin: '-4px 0 8px', textAlign: 'right' } },
      h('a', { class: 'lnk', onclick: () => alternarDescons(guia.receita, pend.length ? pend : menores) }, pend.length ? `Desconsiderar todas as cobradas a menor (${pend.length})` : `Considerar de novo as cobradas a menor (${menores.length})`)) : null;
    const linhas = [...conf.linhas].sort((a, b) => (b.dif || 0) - (a.dif || 0));
    const tab = h('div', { class: 'tcard' }, h('table', { class: 'tbl res', 'data-ord': 'fr-res' },
      h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', { class: 'r' }, 'Cobrado'), h('th', { class: 'r' }, 'Devido'), h('th', { class: 'r' }, 'Diferença'), h('th', null, ''))),
      h('tbody', null, ...linhas.flatMap((l) => linhaRes(l)))));
    const extras = [];
    if (conf.naoCobradas.length) extras.push(h('details', { class: 'card slim' }, h('summary', null, `${conf.naoCobradas.length} nota(s) importada(s) que não estão nesta guia`),
      h('div', { class: 'small muted', style: { marginTop: '8px' } }, conf.naoCobradas.map((n) => `NF ${n.numero} · ${n.emit.nome}`).join(' · '))));
    return h('div', null, faixaConcluido(guia.receita),
      h('div', { class: 'rhead' }, h('div', null, h('b', null, `${compBarra(S.comp)} – Receita ${guia.receita} (${descReceita(guia.receita)})`), h('div', { class: 'small muted num' }, `Guia ${guia.numero || '—'}`)), prazo),
      guia.receita === '1108' ? h('div', { class: 'msg warn slim', style: { marginBottom: '10px' } }, h('b', null, 'DIFAL (1108): '), 'a conferência do cálculo ainda está em calibração (itens com ST, fornecedor do Simples e importados podem divergir). A relação de notas e produtos segue os valores do extrato e fecha com a guia.') : null,
      cards, comparacao(guia.receita, conf.cobrado, conf.devido), linkMenor, tab, ...extras,
      h('div', { class: 'acts-end sticky' },
        h('button', { class: 'btn ghost', onclick: () => { F.passo = 2; redesenha(); } }, '← Voltar à análise'),
        h('button', { class: 'btn ghost', onclick: () => exportarExcel(guia.receita, conf.linhas, guia) }, 'Excel'),
        conf.contestavel > 0 ? h('button', { class: 'btn ghost', onclick: () => sugestaoRevisao(guia, conf) }, 'Sugestão de revisão') : null,
        travada ? null : h('button', { class: 'btn primary so-pc', id: 'fr-concluir', disabled: !!F.salvando, onclick: () => concluir(guia.receita, conf.cobrado, conf.devido, conf.contestavel, guia, conf.linhas) }, F.salvando ? 'Salvando…' : F.concluidos?.[guia.receita] ? 'Concluir de novo' : 'Concluir')));
  }
  // vencimento da guia do cálculo manual: sugerido pelo dia usado da última vez nesta receita (no mês seguinte à competência)
  const VK = 'apura.u.venc.';
  const vencSugerido = (rec) => { let d = 0; try { d = Number(localStorage.getItem(VK + rec)) || 0; } catch { /* */ } if (!d) return ''; const c = compSoma(S.comp, 1); const ult = new Date(Number(c.slice(0, 4)), Number(c.slice(5, 7)), 0).getDate(); return `${c}-${String(Math.min(d, ult)).padStart(2, '0')}`; };
  const vencDe = (rec) => F.vencManual?.[rec] ?? vencSugerido(rec);
  async function gravarVenc(rec, v) {
    F.vencManual ||= {}; F.vencManual[rec] = v || '';
    if (v) try { localStorage.setItem(VK + rec, String(Number(v.slice(8, 10)))); } catch { /* */ }
    if (F.concluidos?.[rec]) {
      F.concluidos[rec].venc = v || null; await salvarRascunho(true);
      const g = (await store.guias(emp.id)).find((x) => x.modulo === 'fronteira' && x.competencia === comp && x.receita === rec && x.apuracao_id === F.rascunhoId);
      if (g) await store.salvarGuia({ id: g.id, vencimento: v || null });
      await store.registrar(emp.id, 'fronteira', 'Vencimento da guia alterado', { texto: `Receita ${rec} · ${v ? fmtData(v) : 'sem vencimento'}` });
      toast('Vencimento salvo.');
    } else { clearTimeout(timer); timer = setTimeout(gravar, 250); }
    redesenha();
  }
  function editarVenc(rec) {
    const inp = h('input', { class: 'input', type: 'date', value: vencDe(rec) || '' });
    const fechar = abrirModal('Vencimento da guia', [h('p', { class: 'small muted' }, `Receita ${rec} · ${compBarra(S.comp)}. Com a data, a guia entra na agenda e no painel.`), h('div', { class: 'field' }, inp)],
      [['Sem vencimento', () => { fechar(); gravarVenc(rec, ''); }], ['Salvar', () => { fechar(); gravarVenc(rec, inp.value); }, 'primary']]);
  }
  // troca a receita do cálculo manual; se já estava concluída, leva a conclusão e a guia junto (sem duplicar)
  let trocando = false; // evita abrir duas confirmações (input + change)
  async function trocarReceita(nova) {
    const velhas = Object.keys(F.concluidos || {}).filter((r) => r !== nova);
    if (F.modo !== 'manual' || !velhas.length || !/^\d{4,6}$/.test(nova)) { F.receita = nova; F.resultado = null; return true; }
    const velha = velhas[0];
    if (trocando) return false; trocando = true;
    const okk = await confirmar({ titulo: `Trocar a receita para ${nova}?`, texto: `Esta fatura foi concluída como ${velha} (${descReceita(velha)}). A conclusão e a guia passam para ${nova} (${descReceita(nova)}). Notas, classificação e valores continuam iguais.`, ok: `Trocar para ${nova}`, cancelar: `Manter ${velha}` });
    if (!okk) { trocando = false; F.receita = velha; redesenha(); return false; }
    try {
      F.receita = nova; F.resultado = null;
      F.concluidos[nova] = F.concluidos[velha]; delete F.concluidos[velha];
      for (const o of [F.expandido, F.vencManual, F.descons, F.feitasGuia]) if (o && velha in o) { o[nova] = o[velha]; delete o[velha]; }
      await salvarRascunho(true);
      const g = (await store.guias(emp.id)).find((x) => x.modulo === 'fronteira' && x.competencia === comp && x.receita === velha && x.apuracao_id === F.rascunhoId);
      if (g) await store.salvarGuia({ id: g.id, receita: nova, receita_descricao: descReceita(nova) });
      await store.registrar(emp.id, 'fronteira', 'Receita da fatura alterada', { texto: `${velha} → ${nova}` });
      toast(`Receita trocada para ${nova}.`);
    } catch (e) { toast(e.message); }
    trocando = false; redesenha(); return true;
  }
  function blocoManual(R) {
    if (F.concluidos?.[R.receita] && !F.expandido?.[R.receita]) return cartaoConcluido(R.receita);
    const tab = R.linhas.length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl res', 'data-ord': 'fr-res' },
      h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', { class: 'r' }, ''), h('th', { class: 'r' }, 'Devido'), h('th', { class: 'r' }, ''), h('th', null, ''))),
      h('tbody', null, ...R.linhas.flatMap((l) => linhaRes(l)))))
      : h('div', { class: 'card allok' }, 'Nenhum valor devido nesta receita com a sua análise.');
    return h('div', null, faixaConcluido(R.receita),
      h('div', { class: 'rhead' }, h('b', null, `${compBarra(S.comp)} – Receita ${R.receita} (${descReceita(R.receita)})`),
        h('label', { class: 'vencm' }, h('span', { class: 'small muted' }, 'Vencimento da guia'), h('input', { class: 'input sm', type: 'date', value: vencDe(R.receita) || '', disabled: travada, onchange: (e) => gravarVenc(R.receita, e.target.value) }))),
      h('div', { class: 'kpis' }, kpi('Total a recolher', fmtMoeda(R.devido), 'blue'), kpi('Notas com valor', String(R.linhas.length))),
      comparacao(R.receita, null, R.devido), tab,
      h('div', { class: 'acts-end sticky' },
        h('button', { class: 'btn ghost', onclick: () => { F.passo = 2; redesenha(); } }, '← Voltar à análise'),
        h('button', { class: 'btn ghost', onclick: () => exportarExcel(R.receita, R.linhas) }, 'Excel'),
        R.linhas.length ? h('button', { class: 'btn ghost', onclick: () => dadosGuia(R) }, 'Dados para a guia') : null,
        travada ? null : h('button', { class: 'btn primary so-pc', id: 'fr-concluir', disabled: !!F.salvando, onclick: () => concluir(R.receita, 0, R.devido, 0, null, R.linhas) }, F.salvando ? 'Salvando…' : F.concluidos?.[R.receita] ? 'Concluir de novo' : 'Concluir')));
  }
  const kpi = (t, v, cor = '') => h('div', { class: 'kpi ' + cor }, h('div', { class: 'small muted' }, t), h('div', { class: 'v num' }, v));
  // comparação com o mês anterior (mesma receita) e fornecedores novos
  function comparacao(receita, cobrado, devido) {
    const prev = compSoma(S.comp, -1) + '-01';
    const ant = C.hist.filter((a) => a.competencia === prev).map((a) => (a.resultado?.receitas ? a.resultado.receitas[receita] : (a.dados?.receita || a.receita) === receita ? a.resultado : null)).filter(Boolean);
    const novos = new Set(F.notas.map((n) => n.emit.cnpj).filter((c) => C.fornAnt.size && !C.fornAnt.has(c)));
    if (!ant.length && !novos.size) return null;
    const pc = (a, b) => (b ? ` (${a >= b ? '+' : ''}${Math.round((a - b) / b * 100)}%)` : '');
    const ca = ant.reduce((t, x) => t + (x.cobrado || 0), 0), da = ant.reduce((t, x) => t + (x.devido || 0), 0);
    return h('div', { class: 'cmpbar' },
      ant.length ? h('span', null, h('b', null, `Mês anterior (${compBarra(prev.slice(0, 7))}): `), cobrado !== null ? `cobrado ${fmtMoeda(ca)} → ${fmtMoeda(cobrado)}${pc(cobrado, ca)} · ` : '', `devido ${fmtMoeda(da)} → ${fmtMoeda(devido)}${pc(devido, da)}`) : null,
      novos.size ? h('span', { class: 'pill amber' }, `${novos.size} fornecedor(es) novo(s) nos últimos 3 meses`) : null);
  }
  function linhaRes(l) {
    const aberto = F.abertos.has(l.numero);
    const st = { ok: ['Confere', 'green'], cobrado_a_mais: ['Cobrado a mais', 'amber'], cobrado_a_menos: ['Cobrado a menos', 'blue'], sem_arquivo: ['Sem a nota', 'gray'] }[l.status] || null;
    const regras = l.calc ? l.calc.regras.filter((r) => r.id !== 'ipi') : [];
    const tr = h('tr', { class: 'clic' + (aberto ? ' aberto' : ''), onclick: () => { if (!l.calc) return; aberto ? F.abertos.delete(l.numero) : F.abertos.add(l.numero); redesenha(); } },
      h('td', { class: 'num' }, h('b', null, l.numero)),
      h('td', null, h('div', { class: 'pn' }, l.emit || fmtCNPJ(l.cnpj)), h('div', { class: 'small muted' }, l.uf, ...regras.map((r) => h('span', { class: 'rg' }, r.nome + (r.suspeita ? '?' : ''))),
        (() => { const cn = l.nota?.emit.cnpj || l.cnpj || ''; const rep = F.repetidas?.[`${cn}|${l.numero}`] || F.repetidas?.[`|${l.numero}`]; return rep ? h('span', { class: 'rg warn' }, 'já em ' + rep) : null; })(),
        C.fornAnt.size && (l.nota?.emit.cnpj || l.cnpj) && !C.fornAnt.has(l.nota?.emit.cnpj || l.cnpj) ? h('span', { class: 'rg warn' }, 'fornecedor novo') : null)),
      h('td', { class: 'r num' }, l.cobrado !== undefined ? fmtMoeda(l.cobrado) : ''),
      h('td', { class: 'r num' }, l.devido === null ? '—' : fmtMoeda(l.devido)),
      h('td', { class: 'r num' }, l.dif !== undefined && l.dif !== null ? h('b', { style: { color: l.dif > 0.05 ? 'var(--amber-t)' : l.dif < -0.05 ? 'var(--blue)' : 'var(--green)' } }, fmtMoeda(l.dif)) : ''),
      h('td', { class: 'r', 'data-ord': l.descons ? 'Desconsiderada' : st?.[0] || '' }, l.status === 'cobrado_a_menos' && F.resultado?.modo === 'conferencia'
        ? h('span', { class: 'descw' }, l.descons ? h('span', { class: 'pill gray' }, 'Desconsiderada') : h('span', { class: 'pill ' + st[1] }, st[0]),
          h('a', { class: 'lnk small', onclick: (e) => { e.stopPropagation(); alternarDescons(F.resultado.guias[F.aba].guia.receita, [l]); } }, l.descons ? 'desfazer' : 'Desconsiderar'))
        : st ? h('span', { class: 'pill ' + st[1] }, st[0]) : null));
    if (l.descons) tr.classList.add('descons');
    if (!aberto || !l.calc) return [tr];
    const c = l.calc; const rec = F.resultado.modo === 'conferencia' ? (F.resultado.guias[F.aba].guia.receita === '1106' ? '1106' : '1154') : (['1106', '1131'].includes(F.resultado.receita) ? '1106' : '1154');
    const det = h('tr', { class: 'det' }, h('td', { colspan: '6' },
      h('table', { class: 'mini' }, h('thead', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'Classe'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, rec === '1106' ? 'MVA' : 'Alíq. inter.'), h('th', { class: 'r' }, 'ICMS devido'))),
        h('tbody', null, ...c.itens.map((it) => {
          const g = rec === '1106' ? it.g1106 : it.g1154;
          return h('tr', null, h('td', null, resumirProduto(it.desc, it.cod)), h('td', null, it.classe ? CLASSES[it.classe].curto : '—'), h('td', { class: 'r num' }, fmtMoeda(it.valor)),
            h('td', { class: 'r num' }, g ? fmtMoeda(g.bc) : '—'), h('td', { class: 'r num' }, rec === '1106' ? (g ? g.mva + '%' : '—') : Math.round(it.a * 100) + '%'), h('td', { class: 'r num' }, g ? fmtMoeda(g.icms) : 'não entra'));
        }))),
      l.status === 'cobrado_a_mais' && l.metodoSefaz !== undefined ? h('div', { class: 'small muted', style: { marginTop: '8px' } }, `Pelo método da SEFAZ, esta nota daria ${fmtMoeda(l.metodoSefaz)}${l.replica ? ' (bate com a fatura)' : ''}.`) : null,
      c.motivos.length ? h('div', { class: 'motivos' }, ...c.motivos.map((m) => h('div', null, '• ', m.texto, h('span', { class: 'muted' }, ` — ${m.base}`)))) : null));
    return [tr, det];
  }

  // ------------------------------------------------------------------ revisão, Excel, relação, conclusão
  // ---- revisão no formato do pedido da SEFAZ: por nota, Nº · Valor · Motivo · Valor recolhido · Justificativa
  const semR = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const copiar = async (t) => { try { await navigator.clipboard.writeText(String(t)); } catch { const x = h('textarea'); x.value = t; document.body.appendChild(x); x.select(); document.execCommand('copy'); x.remove(); } toast('Copiado.'); };
  const btnCp = (t) => h('button', { class: 'cp', title: 'Copiar', onclick: (e) => { e.stopPropagation(); copiar(typeof t === 'function' ? t() : t); } }, 'copiar');
  const linhaCp = (rot, val, cp = val) => h('div', { class: 'lin' }, h('span', { class: 'k' }, rot), h('span', { class: 'v num' }, val), btnCp(cp));
  const aplica = (m) => { const p = m.para || 'todas'; return p === 'todas' || (p === 'industria' && ehIndustria(emp)) || (p === 'alimentos' && ehIndustria(emp) && ehAlimentos(emp)) || (p === 'comercio' && (emp.tipos || []).includes('comercio')); };
  const REV = () => { const r = (CACHE.P && CACHE.P.revisao) || {}; const todos = r.modelos?.length ? r.modelos : REV_PADRAO.modelos; const meus = todos.filter(aplica);
    const antigos = !r.motivos?.length || r.motivos.join('|') === MOTIVOS_ANTIGOS.join('|');
    return { motivos: antigos ? MOTIVOS_SEFAZ : r.motivos, modelos: meus.length ? meus : todos }; };
  const preencher = (txt, l) => String(txt).replace(/\{cnae\}/g, emp.cnae || '____-_/__').replace(/\{devido\}/g, fmtMoeda(l.devido || 0)).replace(/\{empresa\}/g, emp.razao);
  // motivo da SEFAZ para cada nota (o texto igual ao da lista do pedido de revisão)
  const motivoDe = (R, l) => {
    const ach = (re) => R.motivos.find((m) => re.test(m));
    if (l.devido > 0.05) return ach(/altera[çc][ãa]o de valor/i) || ach(/erro/i) || R.motivos[0];
    const cls = new Set((l.calc?.itens || []).map((i) => i.classe));
    if (cls.has('insumo') || cls.has('embalagem')) return ach(/industrializa|insumo/i) || R.motivos[0];
    if (cls.has('uso') || cls.has('ativo')) return ach(/uso e consumo/i) || R.motivos[0];
    return ach(/n[ãa]o h[áa] incid/i) || R.motivos[0];
  };
  const modeloDe = (R, l, motivo) => {
    const memo = C.aprendidos[`rev|forn:${l.nota?.emit.cnpj || l.cnpj}`];
    if (memo && R.modelos.some((m) => m.id === memo)) return memo;
    const ach = (re) => R.modelos.find((m) => re.test(m.nome))?.id;
    if (/altera|erro/i.test(motivo)) return ach(/erro/i) || R.modelos[0].id;
    if (/uso/i.test(motivo)) return ach(/uso/i) || R.modelos[0].id;
    return R.modelos[0].id;
  };
  // roteiro para preencher o pedido de revisão da SEFAZ: notas agrupadas por motivo, na ordem da lista "Disponíveis"
  function sugestaoRevisao(guia, conf) {
    const R = REV();
    const cnpjN = (l) => fmtCNPJ(l.nota?.emit.cnpj || l.cnpj || '');
    const lst = conf.linhas.filter((l) => l.dif > 0.05).sort((a, b) => compararTexto(a.numero, b.numero)).map((l) => {
      const motivo = motivoDe(R, l); return { l, on: true, motivo, modelo: modeloDe(R, l, motivo), editado: null };
    });
    const textoDe = (x) => x.editado ?? preencher(R.modelos.find((m) => m.id === x.modelo)?.texto || '', x.l);
    const corpo = h('div', { class: 'rot', style: { maxHeight: '62vh', overflow: 'auto', paddingRight: '4px' } });
    const pedidos = () => { const on = lst.filter((x) => x.on); const out = []; for (let k = 0; k < on.length; k += 50) out.push(on.slice(k, k + 50)); return out; };
    const grupos = (ps) => { const m = new Map(); for (const x of ps) { const k = x.motivo + '|' + x.modelo; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return [...m.values()]; };
    let editando = null;
    const desenha = () => {
      const on = lst.filter((x) => x.on); const ps = pedidos();
      const dv = guia.vencimento ? diasAte(guia.vencimento) : null;
      const aviso = dv === null ? null : h('div', { class: 'rot-prazo ' + (dv <= 1 ? 'red' : dv <= 7 ? 'amber' : '') },
        dv < 0 ? `O vencimento foi em ${fmtData(guia.vencimento)}: a SEFAZ só gera o documento com os valores revisados se o pedido sair até o vencimento.`
          : dv === 0 ? 'Formalize hoje: a fatura vence hoje.' : `Formalize até ${fmtData(guia.vencimento)} · falta${dv === 1 ? '' : 'm'} ${dv} dia${dv === 1 ? '' : 's'}`);
      const blocos = [aviso, h('div', { class: 'rot-top' }, `${on.length} nota${on.length === 1 ? '' : 's'} no pedido · retirar ${fmtMoeda(r2(on.reduce((s, x) => s + x.l.dif, 0)))} de ${fmtMoeda(r2(on.reduce((s, x) => s + x.l.cobrado, 0)))} cobrados`,
        ps.length > 1 ? h('span', { class: 'pill amber', style: { marginLeft: '8px' } }, `${ps.length} pedidos (máx. 50 notas cada)`) : null)];
      ps.forEach((p, pi) => {
        if (ps.length > 1) blocos.push(h('div', { class: 'rot-ped' }, `Pedido ${pi + 1} · ${p.length} notas`));
        for (const g of grupos(p)) {
          const parcial = g.filter((x) => x.l.devido > 0.05); const zera = parcial.length === 0;
          const porNota = /\{devido\}/.test(R.modelos.find((m) => m.id === g[0].modelo)?.texto || '') && g.length > 1 && !g.some((x) => x.editado !== null);
          const ta = h('textarea', { class: 'input', rows: '3', oninput: (e) => { for (const x of g) x.editado = e.target.value; } }); ta.value = textoDe(g[0]);
          const selMod = h('select', { class: 'lnksel', onchange: (e) => { for (const x of g) { x.modelo = e.target.value; x.editado = null; const ch = `rev|forn:${x.l.nota?.emit.cnpj || x.l.cnpj}`; C.aprendidos[ch] = x.modelo; store.aprender(emp.id, [{ chave: ch, classe: x.modelo, descricao: 'Modelo de justificativa da revisão' }]).catch(() => {}); } desenha(); } },
            ...R.modelos.map((m) => h('option', { value: m.id, selected: m.id === g[0].modelo }, 'Modelo: ' + m.nome)));
          const chip = (x) => {
            if (editando === x) {
              const sel = h('select', { class: 'input sm', onchange: (e) => { const v = e.target.value; editando = null; if (v === '__fora') x.on = false; else if (v) { x.motivo = v; x.modelo = modeloDe(R, x.l, v); x.editado = null; } desenha(); } },
                h('option', { value: '' }, `Nota ${x.l.numero}: escolha o motivo…`), ...MOTIVOS_SEFAZ.concat(R.motivos.filter((m) => !MOTIVOS_SEFAZ.includes(m))).map((m) => h('option', { value: m }, m)), h('option', { value: '__fora' }, '— tirar do pedido —'));
              setTimeout(() => sel.focus(), 0); return sel;
            }
            return h('span', { class: 'rchip', title: 'Clique para trocar o motivo', onclick: () => { editando = x; desenha(); } }, h('b', null, x.l.numero), ` – ${cnpjN(x.l)}`,
              x.l.devido > 0.05 ? h('span', { class: 'vp' }, ' · valor a pagar ', h('b', null, semR(x.l.devido)), btnCp(semR(x.l.devido))) : null);
          };
          blocos.push(h('div', { class: 'rgrp' },
            h('div', { class: 'rgh' }, h('b', null, g[0].motivo), btnCp(g[0].motivo), h('span', { class: 'small muted' }, ` ${g.length} nota${g.length === 1 ? '' : 's'}${zera ? ' · retirar 100%' : ''}`)),
            h('div', { class: 'rgn' }, ...g.map(chip), g.length > 1 ? h('span', { class: 'rcp' }, 'números ', btnCp(g.map((x) => x.l.numero).join(', '))) : null),
            porNota ? h('div', null, ...g.map((x) => h('div', { class: 'rjn' }, h('b', null, x.l.numero + ': '), textoDe(x), btnCp(textoDe(x)))))
              : h('div', { class: 'rjus' }, h('div', { class: 'rjh' }, h('span', { class: 'small muted' }, 'Justificativa'), btnCp(() => ta.value), R.modelos.length > 1 ? selMod : null), ta)));
        }
      });
      const fora = lst.filter((x) => !x.on);
      if (fora.length) blocos.push(h('div', { class: 'small muted', style: { marginTop: '10px' } }, 'Fora do pedido: ', ...fora.map((x) => h('a', { class: 'rchip off', onclick: () => { x.on = true; desenha(); } }, `${x.l.numero} +`))));
      if (!emp.cnae && lst.some((x) => /\{cnae\}/.test(R.modelos.find((m) => m.id === x.modelo)?.texto || ''))) blocos.splice(1, 0, h('div', { class: 'msg warn slim' }, 'Cadastre o CNAE em Cadastro › Perfil da empresa para ele entrar na justificativa.'));
      corpo.replaceChildren(...blocos.filter(Boolean));
    };
    desenha();
    const fecharRot = abrirModal(`Revisão · ${compBarra(S.comp)} – Receita ${guia.receita}`, [corpo],
    [['Pedido formalizado', () => {
      if (!F.concluidos?.[guia.receita]) { toast('Conclua a fatura primeiro. Depois marque o pedido aqui ou em “Marcar revisão enviada”.'); return; }
      if (F.concluidos[guia.receita].revisao) { toast('Esta revisão já está marcada como enviada.'); return; }
      fecharRot(); modalRevisao(guia.receita, r2(lst.filter((x) => x.on).reduce((t, x) => t + x.l.dif, 0)), lst.filter((x) => x.on).map((x) => ({ numero: x.l.numero, cnpj: x.l.nota?.emit.cnpj || x.l.cnpj || '', emit: x.l.emit, cobrado: x.l.cobrado ?? null, devido: x.l.devido, dif: x.l.dif })));
    }], ['Gerar PDF', () => {
      const ps = pedidos(); const on = ps.flat();
      imprimir(h('div', { class: 'doc' },
        h('div', { class: 'dhead' }, h('div', null, h('div', { class: 'dt' }, 'Pedido de revisão de fatura'), h('b', null, `${guia.referencia || compBarra(S.comp)} – Receita ${guia.receita} (${descReceita(guia.receita)})`), h('div', null, 'Nosso número: ' + (guia.numero || '—'))),
          h('div', { style: { textAlign: 'right' } }, h('b', null, emp.razao), emp.ie ? h('div', null, 'IE ' + emp.ie) : null, h('div', null, 'CNPJ ' + fmtCNPJ(emp.cnpj)))),
        ...ps.flatMap((p, pi) => [ps.length > 1 ? h('h3', { style: { margin: '14px 0 4px' } }, `Pedido ${pi + 1}`) : null, ...grupos(p).map((g) =>
          h('table', { class: 'dtab', style: { marginTop: '10px' } }, h('thead', null, h('tr', null, h('th', { colspan: '2' }, g[0].motivo))),
            h('tbody', null, h('tr', null, h('td', { style: { width: '42%' } }, ...g.map((x) => h('div', null, `${x.l.numero} – ${cnpjN(x.l)}`, x.l.devido > 0.05 ? ` · valor a pagar ${semR(x.l.devido)}` : ''))),
              h('td', { style: { fontSize: '9.5px' } }, ...[...new Set(g.map(textoDe))].map((t) => h('div', { style: { marginBottom: '4px' } }, t)))))))]).filter(Boolean),
        h('div', { class: 'rnota' }, `${on.length} nota(s) · retirar ${fmtMoeda(r2(on.reduce((s, x) => s + x.l.dif, 0)))} de ${fmtMoeda(r2(on.reduce((s, x) => s + x.l.cobrado, 0)))} cobrados.`)));
      store.registrar(emp.id, 'fronteira', 'Sugestão de revisão gerada', { texto: `Receita ${guia.receita} · ${on.length} nota(s) · a revisar ${fmtMoeda(r2(on.reduce((s, x) => s + x.l.dif, 0)))}` });
    }, 'primary']], true);
  }
  // ---- Cálculo manual: dados para emitir a guia na SEFAZ (Nº, chave e valor de cada nota)
  function dadosGuia(R) {
    const lst = R.linhas.filter((l) => l.devido > 0);
    const total = r2(lst.reduce((s, l) => s + l.devido, 0));
    // "feito" opcional em cada nota, só para não se perder ao lançar no portal (fica salvo na fatura)
    F.feitasGuia ||= {}; const fk = R.receita || '-'; const feitas = new Set(F.feitasGuia[fk] || []);
    const kN = (l) => `${l.numero}|${l.nota?.emit.cnpj || ''}`;
    const cont = h('span', { class: 'small muted' });
    const conta = () => { const n = lst.filter((l) => feitas.has(kN(l))).length; cont.textContent = n ? `${n} de ${lst.length} feita${n === 1 ? '' : 's'}` : 'Marque as notas já lançadas (opcional)'; };
    const marca = (l, card, ck) => { feitas.has(kN(l)) ? feitas.delete(kN(l)) : feitas.add(kN(l)); const on = feitas.has(kN(l)); card.classList.toggle('feito', on); ck.checked = on;
      F.feitasGuia[fk] = [...feitas]; conta(); clearTimeout(timer); timer = setTimeout(gravar, 400); };
    conta();
    abrirModal(`Dados para a guia · ${compBarra(S.comp)} – Receita ${R.receita}`, [
      h('div', { class: 'kpis', style: { marginBottom: '10px' } }, kpi('Notas', String(lst.length)), kpi('Total da guia', fmtMoeda(total), 'blue')),
      h('div', { style: { margin: '-2px 0 8px' } }, cont),
      h('div', { style: { maxHeight: '60vh', overflow: 'auto', paddingRight: '4px' } }, ...lst.map((l, i) => { const ck = h('input', { type: 'checkbox', class: 'fk', title: 'Marcar como feita', checked: feitas.has(kN(l)) }); const card = h('div', { class: 'rev' + (feitas.has(kN(l)) ? ' feito' : '') },
        h('div', { class: 'lin', style: { fontSize: '12.5px' } }, ck, h('b', null, `${i + 1}. Nota ${l.numero}`), btnCp(l.numero), h('span', { class: 'small muted pn', style: { flex: 1 } }, l.emit || '')),
        l.nota?.chave ? linhaCp('Chave', l.nota.chave.replace(/(\d{4})(?=\d)/g, '$1 '), l.nota.chave) : h('div', { class: 'lin small muted' }, 'Chave não encontrada (importe o XML ou o PDF da nota)'),
        linhaCp('Valor', fmtMoeda(l.devido), semR(l.devido))); ck.addEventListener('change', () => marca(l, card, ck)); return card; })),
      h('div', { class: 'lin', style: { marginTop: '8px', fontSize: '13px' } }, h('b', { style: { flex: 1 } }, `Total: ${fmtMoeda(total)}`), btnCp(semR(total)))], [], true);
  }
  function exportarExcel(receita, linhas, guia) {
    const rec = ['1106', '1131'].includes(receita) ? '1106' : '1154';
    const P = CACHE.P || PARAM_PADRAO; const interna = (P.aliquota_interna?.PB ?? 20) / 100;
    const INT = "'Parâmetros'!$B$2";
    linhas = linhas.filter((l) => !l.descons);
    const comCalc = linhas.filter((l) => l.calc);
    // ---- aba Itens (fórmulas na base e no ICMS devido)
    let colItens, linhasItens;
    if (rec === '1154') {
      colItens = [{ titulo: 'Nota', largura: 10 }, { titulo: 'Produto', largura: 38 }, { titulo: 'NCM', largura: 10 }, { titulo: 'CFOP', largura: 7 }, { titulo: 'Classe', largura: 13 },
        { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'IPI', tipo: 'moeda' }, { titulo: 'Valor da base (com frete/IPI)', tipo: 'moeda', largura: 16 }, { titulo: 'Crédito (ICMS NF + frete)', tipo: 'moeda', largura: 16 },
        { titulo: 'Alíq. inter.', tipo: 'pctd', largura: 9 }, { titulo: 'Base "por dentro"', tipo: 'moeda', largura: 15 }, { titulo: 'ICMS devido', tipo: 'moeda' }, { titulo: 'Observação', largura: 24 }];
      linhasItens = comCalc.flatMap((l) => l.calc.itens.map((it) => {
        const g = it.g1154; const esp = l.calc.regras.some((r) => r.id === 'c5291');
        const base = [l.numero, it.desc, it.ncm, it.cfop, it.classe ? CLASSES[it.classe].curto : '', it.valor, it.ipi];
        if (!g) return [...base, 0, 0, it.a, 0, 0, it.classe === 'fora' ? 'Não entra' : 'Fora do cálculo'];
        const total = r2(g.bc * (1 - interna) + g.cred);
        if (esp) return [...base, total, g.cred, it.a, g.bc, g.icms, 'Conv. 52/91 (valor calculado)'];
        return [...base, total, g.cred, it.a, { f: `ROUND((H{L}-I{L})/(1-${INT}),2)`, v: g.bc }, { f: `ROUND(K{L}*(${INT}-J{L}),2)`, v: g.icms }, ''];
      }));
    } else {
      colItens = [{ titulo: 'Nota', largura: 10 }, { titulo: 'Produto', largura: 38 }, { titulo: 'NCM', largura: 10 }, { titulo: 'CFOP', largura: 7 }, { titulo: 'Classe', largura: 13 },
        { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'IPI', tipo: 'moeda' }, { titulo: 'Frete', tipo: 'moeda' }, { titulo: 'MVA', tipo: 'pctd', largura: 9 }, { titulo: 'Base ST', tipo: 'moeda' },
        { titulo: 'Alíq. inter.', tipo: 'pctd', largura: 9 }, { titulo: 'ST retido na NF', tipo: 'moeda' }, { titulo: 'ICMS devido', tipo: 'moeda' }, { titulo: 'Observação', largura: 24 }];
      linhasItens = comCalc.flatMap((l) => l.calc.itens.map((it) => {
        const g = it.g1106;
        const base = [l.numero, it.desc, it.ncm, it.cfop, it.classe ? CLASSES[it.classe].curto : '', it.valor, it.ipi, it.fr];
        if (!g) return [...base, 0, 0, it.a, it.stRet, 0, it.classe === 'fora' ? 'Não entra' : 'Sem ST nesta guia'];
        return [...base, r2(g.mva / 100), { f: `ROUND((F{L}+G{L}+H{L})*(1+I{L}),2)`, v: g.bc }, it.a, it.stRet,
          { f: `MAX(0,ROUND(J{L}*${INT}-K{L}*(F{L}+H{L})-L{L},2))`, v: g.icms }, `CEST ${g.cest || ''}`];
      }));
    }
    const colDev = rec === '1154' ? 'L' : 'M';
    const nIt = linhasItens.length; const iniIt = 2;
    if (nIt) linhasItens.push(['Total', '', '', '', '', { f: `SUM(F${iniIt}:F${iniIt + nIt - 1})`, s: 'total' }, { f: `SUM(G${iniIt}:G${iniIt + nIt - 1})`, s: 'total' }, ...Array(colItens.length - 7).fill('')]
      .map((v, i) => (i === colItens.findIndex((c) => c.titulo === 'ICMS devido') ? { f: `SUM(${colDev}${iniIt}:${colDev}${iniIt + nIt - 1})`, s: 'total' } : v)));
    // ---- aba Notas (devido = soma dos itens; diferença = cobrado - devido)
    const ini = 4; const n = linhas.length;
    const notasLin = linhas.map((l) => {
      const nt = l.nota;
      const dev = l.calc ? { f: `SUMIF(Itens!$A:$A,A{L},Itens!$${colDev}:$${colDev})`, v: l.devido } : null;
      return [l.numero, nt ? fmtData(nt.emissao) : '', l.emit || '', fmtCNPJ(nt?.emit.cnpj || l.cnpj), l.uf, nt ? nt.totais.vNF : null,
        ...(guia ? [l.cobrado] : []), dev, ...(guia ? [l.calc ? { f: guia ? 'G{L}-H{L}' : '', v: l.dif } : null, { ok: 'Confere', cobrado_a_mais: 'Cobrado a mais', cobrado_a_menos: 'Cobrado a menos', sem_arquivo: 'Sem a nota' }[l.status]] : []),
        (l.calc?.regras || []).map((r) => r.nome).join(', ')];
    });
    const colsN = [{ titulo: 'Nota', largura: 10 }, { titulo: 'Emissão', largura: 11 }, { titulo: 'Fornecedor', largura: 36 }, { titulo: 'CNPJ', largura: 19 }, { titulo: 'UF', largura: 5 },
      { titulo: 'Valor da nota', tipo: 'moeda' }, ...(guia ? [{ titulo: 'Cobrado', tipo: 'moeda' }] : []), { titulo: 'Devido', tipo: 'moeda' }, ...(guia ? [{ titulo: 'Diferença', tipo: 'moeda' }, { titulo: 'Situação', largura: 16 }] : []), { titulo: 'Regras', largura: 28 }];
    if (n) {
      const somas = guia ? ['F', 'G', 'H', 'I'] : ['F', 'G'];
      notasLin.push(colsN.map((c, i) => (i === 0 ? 'Total' : somas.includes(String.fromCharCode(65 + i)) ? { f: `SUM(${String.fromCharCode(65 + i)}${ini}:${String.fromCharCode(65 + i)}${ini + n - 1})`, s: 'total' } : '')));
    }
    const notasAba = { nome: 'Notas', titulo: `${compBarra(S.comp)} – Receita ${receita} (${descReceita(receita)}) · ${emp.razao}`, colunas: colsN, linhas: notasLin };
    const itensAba = { nome: 'Itens', colunas: colItens, linhas: linhasItens };
    const parAba = { nome: 'Parâmetros', colunas: [{ titulo: 'Parâmetro', largura: 28 }, { titulo: 'Valor', tipo: 'pctd', largura: 10 }],
      linhas: [['Alíquota interna (PB)', interna], ['Altere aqui e as fórmulas recalculam', '']] };
    baixar(gerarXlsx([notasAba, itensAba, parAba], 'apura.'), `Fronteira ${receita} ${compBarra(S.comp).replace('/', '-')} ${emp.razao.slice(0, 30)}.xlsx`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
  }
  // Relação de Notas Fiscais e Produtos: só as notas com ICMS a pagar, na ordem do extrato
  function relacao(receita, linhas, guia) {
    // DIFAL (1108) com extrato: a relação segue o que a SEFAZ cobrou, para fechar com a guia
    const pelaGuia = receita === '1108' && guia && linhas.some((l) => l.cobrado !== undefined);
    if (pelaGuia) linhas = linhas.map((l) => ({ ...l, devido: l.cobrado }));
    const lst = linhas.filter((l) => l.calc && l.devido > 0.004 && !l.descons);
    const total = r2(lst.reduce((s, l) => s + l.devido, 0));
    const nomeDest = { uso: 'Uso e consumo', ativo: 'Ativo imobilizado', revenda: 'Revenda', insumo: 'Insumo', embalagem: 'Embalagem' };
    const g = (it) => (['1106', '1131'].includes(receita) ? it.g1106 : it.g1154);
    const dest = [...new Set(lst.flatMap((l) => l.calc.itens.filter((it) => g(it)?.icms > 0).map((it) => nomeDest[it.classe]).filter(Boolean)))];
    const produto = (l) => {
      const its0 = l.calc.itens.filter((it) => g(it)?.icms > 0).sort((a, b) => g(b).icms - g(a).icms);
      const its = its0.length ? its0 : [...l.calc.itens].sort((a, b) => (b.valor || 0) - (a.valor || 0));
      return [...new Set(its.map((it) => resumirProduto(limparDescricao(it.desc), it.cod)))].slice(0, 2).join('; ');
    };
    const titulo = `${({ 1154: 'ICMS - NORMAL FRONTEIRA', 1106: 'ICMS - SUBSTITUIÇÃO POR ENTRADAS', 1108: 'ICMS - DIFERENCIAL DE ALÍQUOTA' })[receita] || descReceita(receita).toUpperCase()} (${receita})`;
    const fmtIE = (ie) => { const d = String(ie || '').replace(/\D/g, ''); return d.length === 9 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d)/, '$1.$2.$3-$4') : d; };
    const semR = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const hoje = new Date().toLocaleDateString('pt-BR');
    imprimir(h('div', { class: 'doc rel' },
      h('div', { class: 'rtit' }, 'RELAÇÃO DE NOTAS FISCAIS E PRODUTOS', h('br'), titulo),
      h('div', { class: 'rbox' },
        h('div', null, h('b', null, 'Razão social: '), `${emp.razao}${emp.estabelecimento ? ' - ' + emp.estabelecimento.toUpperCase() : ''}`),
        h('div', null, h('b', null, 'CNPJ: '), fmtCNPJ(emp.cnpj), emp.ie ? [h('b', { style: { marginLeft: '14px' } }, 'IE: '), fmtIE(emp.ie)] : null),
        h('div', null, h('b', null, 'Referência: '), guia?.referencia || compBarra(S.comp), guia?.numero ? [h('b', { style: { marginLeft: '14px' } }, 'DAR: '), guia.numero] : null, h('b', { style: { marginLeft: '14px' } }, 'Emissão: '), hoje),
        dest.length ? h('div', null, h('b', null, 'Destinação: '), dest.join(', ')) : null),
      h('table', { class: 'rtab' }, h('thead', null, h('tr', null, h('th', { style: { width: '22%' } }, 'Número da NF-e'), h('th', { class: 'l' }, 'Produto'), h('th', { class: 'r', style: { width: '24%' } }, 'Valor ICMS (R$)'))),
        h('tbody', null, ...lst.map((l) => h('tr', null, h('td', { class: 'c' }, l.numero), h('td', null, produto(l)), h('td', { class: 'r' }, semR(l.devido))))),
        h('tfoot', null, h('tr', null, h('td'), h('td', { class: 'r' }, 'Total'), h('td', { class: 'r' }, semR(total))))),
      h('div', { class: 'rnota' }, `${lst.length} documento${lst.length === 1 ? '' : 's'}. ${guia ? 'Ordem e valores conforme extrato do DAR; ' : ''}descrições resumidas conforme planilha de apuração. Documento auxiliar, sem validação fiscal adicional.`)),
    `Relação ${receita} ${compBarra(S.comp).replace('/', '-')} ${emp.estabelecimento || emp.razao}`);
  }
  // Relação de Notas Fiscais e Produtos RETIRADOS da cobrança (o contrário da relação acima): notas do pedido de revisão
  function relacaoRetirados(receita, linhas, guia, revisao) {
    const lst = linhas.filter((l) => l.dif > 0.05);
    const g = (it) => (['1106', '1131'].includes(receita) ? it.g1106 : it.g1154);
    const zerados = (l) => (l.calc?.itens || []).filter((it) => l.devido <= 0.05 || !(g(it)?.icms > 0));
    const retirados = (l) => { const its = zerados(l); return its.length ? its : (l.calc?.itens || []); };
    const produto = (l) => [...new Set(retirados(l).sort((a, b) => (b.valor || 0) - (a.valor || 0)).map((it) => resumirProduto(limparDescricao(it.desc), it.cod)))].slice(0, 2).join('; ') || '—';
    const MOT = { insumo: 'Insumo', embalagem: 'Insumo', uso: 'Uso e consumo', ativo: 'Imobilizado', fora: 'Não incide', revenda: 'Revenda' };
    const motivo = (l) => { const m = [...new Set(zerados(l).map((it) => MOT[it.classe]).filter(Boolean))]; return l.devido > 0.05 ? (m.length ? m.join(', ') + ' · valor reduzido' : 'Valor reduzido') : (m.join(', ') || 'Não incide'); };
    const total = r2(lst.reduce((s, l) => s + l.dif, 0));
    const titulo = `${({ 1154: 'ICMS - NORMAL FRONTEIRA', 1106: 'ICMS - SUBSTITUIÇÃO POR ENTRADAS', 1108: 'ICMS - DIFERENCIAL DE ALÍQUOTA' })[receita] || descReceita(receita).toUpperCase()} (${receita})`;
    const fmtIE = (ie) => { const d = String(ie || '').replace(/\D/g, ''); return d.length === 9 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d)/, '$1.$2.$3-$4') : d; };
    const situacao = !revisao || revisao.status === 'enviada' ? 'Ainda falta deferimento do Fiscal.'
      : revisao.status === 'deferida' ? `Deferido pelo Fiscal${revisao.respondida_em ? ' em ' + fmtData(revisao.respondida_em) : ''}.`
      : revisao.status === 'parcial' ? `Deferido em parte pelo Fiscal: R$ ${semR(revisao.valor_final)}${revisao.respondida_em ? ' (' + fmtData(revisao.respondida_em) + ')' : ''}.`
      : `Indeferido pelo Fiscal${revisao.respondida_em ? ' em ' + fmtData(revisao.respondida_em) : ''}.`;
    const hoje = new Date().toLocaleDateString('pt-BR');
    imprimir(h('div', { class: 'doc rel' },
      h('div', { class: 'rtit' }, 'RELAÇÃO DE NOTAS FISCAIS E PRODUTOS RETIRADOS DA COBRANÇA', h('br'), titulo),
      h('div', { class: 'rbox' },
        h('div', null, h('b', null, 'Razão social: '), `${emp.razao}${emp.estabelecimento ? ' - ' + emp.estabelecimento.toUpperCase() : ''}`),
        h('div', null, h('b', null, 'CNPJ: '), fmtCNPJ(emp.cnpj), emp.ie ? [h('b', { style: { marginLeft: '14px' } }, 'IE: '), fmtIE(emp.ie)] : null),
        h('div', null, h('b', null, 'Referência: '), guia?.referencia || compBarra(S.comp), guia?.numero ? [h('b', { style: { marginLeft: '14px' } }, 'DAR: '), guia.numero] : null, h('b', { style: { marginLeft: '14px' } }, 'Emissão: '), hoje)),
      h('table', { class: 'rtab' }, h('thead', null, h('tr', null, h('th', { style: { width: '16%' } }, 'Número da NF-e'), h('th', { class: 'l' }, 'Produtos retirados'), h('th', { class: 'l', style: { width: '20%' } }, 'Motivo'), h('th', { class: 'r', style: { width: '22%' } }, 'Valor retirado (R$)'))),
        h('tbody', null, ...lst.map((l) => h('tr', null, h('td', { class: 'c' }, l.numero), h('td', null, produto(l)), h('td', null, motivo(l)),
          h('td', { class: 'r' }, l.devido <= 0.05 ? `Retirada 100% (${semR(l.dif)})` : semR(l.dif))))),
        h('tfoot', null, h('tr', null, h('td'), h('td', { class: 'r', colspan: '2' }, 'Total retirado da guia por revisão'), h('td', { class: 'r' }, semR(total))))),
      h('div', { class: 'rsit' }, h('b', null, 'Situação: '), situacao),
      h('div', { class: 'rnota' }, `${lst.length} documento${lst.length === 1 ? '' : 's'}. Cobrado ${semR(lst.reduce((s, l) => s + l.cobrado, 0))}; mantido ${semR(lst.reduce((s, l) => s + l.devido, 0))}. Descrições resumidas conforme planilha de apuração. Documento auxiliar, sem validação fiscal adicional.`)),
    `Retirados ${receita} ${compBarra(S.comp).replace('/', '-')} ${emp.estabelecimento || emp.razao}`);
  }
  // linhas do resultado de uma receita (recalculadas a partir das notas e da classificação salvas)
  function linhasDe(receita) {
    if (!F.resultado) calcular();
    const R = F.resultado;
    if (R.modo === 'conferencia') return R.guias.find((x) => x.guia.receita === receita)?.conf.linhas || [];
    return R.receita === receita ? R.linhas : [];
  }
  function confDe(receita) { if (!F.resultado) calcular(); return F.resultado.modo === 'conferencia' ? F.resultado.guias.find((x) => x.guia.receita === receita)?.conf : null; }
  async function concluir(receita, cobrado, devido, contestavel, guia, linhas) {
    if (F.salvando || travada) return;
    F.salvando = true; redesenha();
    try {
      lembrar(linhasItens().filter((x) => x.c.ok && x.c.classe).map((x) => memoria(x, x.c.classe))); clearTimeout(timer); await gravar();
      const ant = F.concluidos?.[receita];
      F.concluidos ||= {};
      F.concluidos[receita] = { quando: new Date().toISOString(), cobrado, devido, contestavel, n: linhas.filter((l) => l.devido > 0.004).length,
        guia: guia ? { numero: guia.numero, vencimento: guia.vencimento, total: guia.total, referencia: guia.referencia } : null, revisao: ant?.revisao || null, venc: guia ? null : (vencDe(receita) || null), porClasse: porClasseDe(receita, linhas),
        notas: linhas.map((l) => ({ numero: l.numero, cnpj: l.nota?.emit.cnpj || l.cnpj || '', uf: l.uf, emit: l.emit, cobrado: l.cobrado ?? null, devido: l.devido, dif: l.dif ?? null, status: l.status || null, descons: !!l.descons })) };
      await salvarRascunho(true);
      if (!F.rascunhoId) throw new Error('Não foi possível salvar a fatura.');
      // a mesma guia (receita + número na competência) é atualizada, nunca duplicada
      const existentes = (await store.guias(emp.id)).filter((x) => x.modulo === 'fronteira' && x.competencia === comp && x.receita === receita && (x.numero || '') === (guia?.numero || '') && (!x.apuracao_id || x.apuracao_id === F.rascunhoId));
      for (const x of existentes.slice(1)) await store.excluirGuia(x.id);
      const rv = F.concluidos[receita].revisao;
      await store.salvarGuia({ id: existentes[0]?.id, empresa_id: emp.id, modulo: 'fronteira', receita, receita_descricao: descReceita(receita), competencia: comp, numero: guia?.numero || '',
        vencimento: guia?.vencimento || vencDe(receita) || null, valor_cobrado: cobrado, valor_calculado: devido, valor_contestavel: contestavel, apuracao_id: F.rascunhoId, dados: rv ? { revisao: rv } : {},
        status: rv ? (rv.status === 'enviada' ? 'contestada' : 'concluida') : contestavel > 0.05 ? 'aberta' : 'concluida' });
      await store.registrar(emp.id, 'fronteira', 'Cálculo concluído', { texto: `Receita ${receita} · devido ${fmtMoeda(devido)}${guia ? ` · contestável ${fmtMoeda(contestavel)}` : ''}` });
    } catch (e) {
      F.salvando = false; redesenha();
      abrirModal('Não foi possível concluir', [h('div', { class: 'msg err' }, e.message), h('p', { class: 'small muted' }, 'Nada foi perdido: a fatura continua salva como em andamento. Confira a internet e tente de novo.')]);
      return;
    }
    F.salvando = false;
    F.expandido ||= {}; F.expandido[receita] = false;
    redesenha(); raiz.closest('.content')?.scrollTo({ top: 0, behavior: 'smooth' });
    if (await confirmar({ titulo: 'Deseja emitir a Relação de Notas Fiscais e Produtos?', texto: `${compBarra(S.comp)} – Receita ${receita} (${descReceita(receita)}). Só as notas com ICMS a pagar. Abre pronta para salvar em PDF.`, ok: 'Emitir relação', cancelar: 'Não emitir relação' })) relacao(receita, linhas, guia);
    // atividade ligada a esta guia: marca feita no mês; se ainda não existe, pergunta se cadastra como recorrente
    const recItem = { receita, titulo: `Guia ${receita} – ${descReceita(receita)}`, venc: guia?.vencimento || vencDe(receita) || null };
    await marcarVinculadas({ store, S, emp, modulo: 'fronteira', receitas: [receita] });
    await perguntarRecorrente({ store, S, emp, modulo: 'fronteira', itens: [recItem] });
  }
  function botaoLembrar(receita) {
    const c = F.concluidos[receita];
    const b = h('button', { class: 'btn ghost sm hide', onclick: () => perguntarRecorrente({ store, S, emp, modulo: 'fronteira', forcar: true,
      itens: [{ receita, titulo: `Guia ${receita} – ${descReceita(receita)}`, venc: c?.guia?.vencimento || c?.venc || vencDe(receita) || null }] }).then(() => b.remove()) }, 'Lembrar todo mês');
    // só aparece se ainda não existe atividade para esta guia nesta empresa
    store.atividades().then((atvs) => {
      const tem = atvs.some((a) => a.ativo !== false && ((a.alcance?.vinculo?.modulo === 'fronteira' && String(a.alcance.vinculo.receita) === receita) || new RegExp(`\\b${receita}\\b`).test(a.titulo || ''))
        && ((a.alcance?.empresas || []).includes(emp.id) || ['todas', 'regime'].includes(a.alcance?.tipo)));
      if (!tem) b.classList.remove('hide');
    }).catch(() => {});
    return b;
  }
  // ---- acompanhamento da revisão enviada à SEFAZ
  const ROT_REV = { enviada: ['Aguardando resposta da SEFAZ', 'blue'], deferida: ['Revisão deferida', 'green'], parcial: ['Deferida em parte', 'amber'], indeferida: ['Revisão indeferida', 'red'] };
  function pillRevisao(rv) { if (!rv) return null; const [t, c] = ROT_REV[rv.status] || ['Revisão', 'gray']; return h('span', { class: 'pill ' + c }, t + (rv.status !== 'enviada' && rv.valor_final != null ? ' · ' + fmtMoeda(rv.valor_final) : '')); }
  async function gravarRevisao(receita, rv) {
    F.concluidos[receita].revisao = rv;
    await salvarRascunho(true);
    const g = (await store.guias(emp.id)).find((x) => x.modulo === 'fronteira' && x.competencia === comp && x.receita === receita && (x.numero || '') === (F.concluidos[receita].guia?.numero || ''));
    if (g) await store.salvarGuia({ id: g.id, status: rv.status === 'enviada' ? 'contestada' : 'concluida', dados: { ...(g.dados || {}), revisao: rv } });
    await store.registrar(emp.id, 'fronteira', rv.status === 'enviada' ? 'Revisão enviada à SEFAZ' : 'Resposta da revisão registrada', { texto: `Receita ${receita} · ${ROT_REV[rv.status][0]}${rv.valor_final != null ? ' · ' + fmtMoeda(rv.valor_final) : ` · pedido ${fmtMoeda(rv.valor)}`}` });
    redesenha(); toast('Acompanhamento salvo.');
  }
  function modalRevisao(receita, valorPedido, notasPedido) {
    const c = F.concluidos[receita]; const rv = c.revisao;
    const hoje = new Date().toISOString().slice(0, 10);
    if (!rv) {
      const data = h('input', { class: 'input', type: 'date', value: hoje }); const val = h('input', { class: 'input num', value: semR(valorPedido ?? c.contestavel) }); const prot = h('input', { class: 'input', placeholder: 'opcional' });
      const fechar = abrirModal('Marcar revisão como enviada', [h('p', { class: 'small muted' }, 'Registre o pedido enviado à SEFAZ. Depois, quando sair a resposta, registre o resultado aqui.'),
        h('div', { class: 'grid3' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Enviada em'), data), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Valor pedido'), val), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Protocolo'), prot))],
      [['Salvar', async () => { fechar(); await gravarRevisao(receita, { status: 'enviada', enviada_em: data.value, valor: numBR(val.value), protocolo: prot.value.trim(), notas: notasPedido || null }); }, 'primary']]);
      return;
    }
    const notasRev = (rv.notas || (c.notas || []).filter((n) => (n.dif || 0) > 0.05));
    if (notasRev.length) { respostaPorNota(receita, c, rv, notasRev); return; }
    let st = 'deferida';
    const val = h('input', { class: 'input num', value: semR(rv.valor) }); const data = h('input', { class: 'input', type: 'date', value: hoje });
    const seg = h('div', { class: 'seg' }); const campoVal = h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Valor reconhecido pela SEFAZ'), val);
    const des = () => { seg.replaceChildren(...[['deferida', 'Deferida'], ['parcial', 'Em parte'], ['indeferida', 'Indeferida']].map(([k, t]) => h('button', { class: st === k ? 'on' : '', onclick: () => { st = k; if (k === 'deferida') val.value = semR(rv.valor); if (k === 'indeferida') val.value = '0,00'; des(); } }, t))); };
    des();
    const fechar = abrirModal('Resposta da revisão', [h('p', { class: 'small muted' }, `Enviada em ${fmtData(rv.enviada_em)} · pedido de ${fmtMoeda(rv.valor)}${rv.protocolo ? ' · protocolo ' + rv.protocolo : ''}.`),
      h('div', { class: 'field' }, seg), h('div', { class: 'grid2' }, campoVal, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Data da resposta'), data))],
    [['Desfazer envio', async () => { fechar(); await gravarRevisao(receita, null); }], ['Salvar resposta', async () => { fechar(); await gravarRevisao(receita, { ...rv, status: st, respondida_em: data.value, valor_final: numBR(val.value) }); }, 'primary']]);
  }
  // resposta da revisão nota a nota: todas começam deferidas; marcar só as que não passaram
  function respostaPorNota(receita, c, rv, notasRev) {
    const ant = new Map((rv.porNota || []).map((x) => [String(x.numero) + '|' + (x.cnpj || ''), x]));
    const L = notasRev.map((n) => { const a = ant.get(String(n.numero) + '|' + (n.cnpj || '')); return { ...n, pedido: r2(n.dif || 0), resultado: a?.resultado || 'deferida', valorAuditor: a?.valorAuditor ?? null }; });
    const cobradoN = (x) => r2(x.cobrado ?? ((x.devido || 0) + x.pedido));
    // valor alterado: o reconhecido é o cobrado menos o que o auditor manteve; se ele manteve MAIS que o cobrado, a diferença entra na nova guia
    const reconhecido = (x) => (x.resultado === 'deferida' ? x.pedido : x.resultado === 'indeferida' ? 0 : x.valorAuditor == null || isNaN(x.valorAuditor) ? 0 : r2(cobradoN(x) - x.valorAuditor));
    const efeito = (x) => { if (x.resultado !== 'alterado' || x.valorAuditor == null || isNaN(x.valorAuditor)) return null; const rec = reconhecido(x);
      return rec < 0 ? ['red', `Auditor aumentou a cobrança em ${fmtMoeda(-rec)} · entra na nova guia`] : rec < x.pedido ? ['amber', `Reconhecido ${fmtMoeda(rec)} de ${fmtMoeda(x.pedido)} pedidos · ${fmtMoeda(r2(x.pedido - rec))} voltam para a guia`] : ['green', `Reconhecido ${fmtMoeda(rec)}`]; };
    const data = h('input', { class: 'input', type: 'date', value: (rv.respondida_em || new Date().toISOString().slice(0, 10)) });
    let parecer = null; const arq = h('input', { type: 'file', accept: '.pdf', class: 'input', onchange: async () => { const f = arq.files[0]; if (f) parecer = { nome: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; } });
    const peso = (x) => (x.resultado === 'deferida' ? 1 : 0); L.sort((a, b) => peso(a) - peso(b));
    const tot = h('div', { class: 'rvtot' }); const corpo = h('div', { class: 'rvlista' }); let busca = '';
    const campoBusca = h('input', { class: 'input', id: 'rv-busca', placeholder: 'Buscar NF ou fornecedor…', oninput: (ev) => { busca = ev.target.value.trim().toLowerCase(); desenhaL(); } });
    const situacao = () => (L.every((x) => x.resultado === 'deferida') ? 'deferida' : L.every((x) => x.resultado === 'indeferida') ? 'indeferida' : 'parcial');
    const atualiza = () => {
      const ped = r2(L.reduce((t, x) => t + x.pedido, 0)); const rec = r2(L.reduce((t, x) => t + reconhecido(x), 0)); const st = situacao();
      const aum = r2(L.reduce((t, x) => t + Math.max(0, -reconhecido(x)), 0)); tot.title = aum ? `Inclui ${fmtMoeda(aum)} de aumento feito pelo auditor` : '';
      tot.replaceChildren(h('div', null, h('small', null, 'Pedido'), h('b', null, fmtMoeda(ped))), h('div', null, h('small', null, 'Reconhecido'), h('b', null, fmtMoeda(rec))),
        h('div', null, h('small', null, 'Nova guia a pagar'), h('b', null, fmtMoeda(r2((c.cobrado || 0) - rec)))), h('div', null, h('small', null, 'Situação'), h('span', { class: 'pill ' + ROT_REV[st][1] }, ROT_REV[st][0])));
    };
    const desenhaL = () => corpo.replaceChildren(...L.map((x, i) => [x, i]).filter(([x]) => !busca || String(x.numero).includes(busca) || (x.emit || '').toLowerCase().includes(busca)).map(([x, i]) => {
      const linhaEf = h('div', { class: 'rvef' });
      const mostraEf = () => { const e = efeito(x); linhaEf.replaceChildren(...(e ? [h('span', { class: 'pill ' + e[0] }, e[1])] : [])); };
      const aplicar = () => { x.valorAuditor = numBR(inp.value); x.aplicado = true; mostraEf(); atualiza(); ok.classList.add('on'); toast(`NF ${x.numero}: valor do auditor aplicado.`); };
      const inp = h('input', { class: 'input num', placeholder: 'ICMS devido', value: x.valorAuditor != null ? semR(x.valorAuditor) : '', oninput: (ev) => { x.valorAuditor = numBR(ev.target.value); ok.classList.remove('on'); mostraEf(); atualiza(); }, onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); aplicar(); } } });
      const ok = h('button', { type: 'button', class: 'btn sm rvok' + (x.valorAuditor != null ? ' on' : ''), id: 'rv-aplicar-' + i, onclick: aplicar }, h('span', { class: 'ck' }, '✓ '), 'Aplicar valor');
      mostraEf();
      return h('div', { class: 'rvn ' + x.resultado, id: 'rvn-' + i },
        h('div', { class: 'rvi' }, h('b', null, 'NF ' + x.numero), h('small', null, `${x.emit || ''} · pedido ${fmtMoeda(x.pedido)}`)),
        h('div', { class: 'seg' }, ...[['deferida', 'Deferida'], ['indeferida', 'Indeferida integralmente'], ['alterado', 'Valor alterado']].map(([k, t]) => h('button', { type: 'button', class: x.resultado === k ? 'on' : '', onclick: () => { x.resultado = k; desenhaL(); atualiza(); } }, t))),
        x.resultado === 'alterado' ? h('div', { class: 'rvv' }, h('small', null, `ICMS que o auditor manteve (cobrado ${fmtMoeda(cobradoN(x))})`), h('div', { class: 'rvvl' }, inp, ok), linhaEf) : h('span', { class: 'rvr num' }, fmtMoeda(reconhecido(x))));
    }));
    desenhaL(); atualiza();
    const fechar = abrirModal('Resultado da revisão', [
      h('p', { class: 'small muted' }, `Enviada em ${fmtData(rv.enviada_em)}${rv.protocolo ? ' · protocolo ' + rv.protocolo : ''}. Todas as notas começam como deferidas: marque apenas as que não passaram.`),
      tot, L.length > 6 ? h('div', { class: 'rvbusca' }, campoBusca, h('span', { class: 'small muted' }, `${qtdNotas(L.length)} · indeferidas e alteradas aparecem primeiro`)) : null, corpo, h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Data da resposta'), data), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Parecer do auditor (PDF, opcional)'), arq))],
    [['Desfazer envio', async () => { fechar(); await gravarRevisao(receita, null); }], ['Salvar resultado', async () => {
      if (L.some((x) => x.resultado === 'alterado' && (x.valorAuditor == null || isNaN(x.valorAuditor)))) { toast('Informe o ICMS devido nas notas com valor alterado.'); return; }
      fechar();
      if (parecer) await store.guardarArquivo(emp.id, 'fronteira_parecer_' + receita, S.comp, parecer.bytes).catch((e) => toast(e.message));
      const porNota = L.map((x) => ({ numero: x.numero, cnpj: x.cnpj, emit: x.emit, pedido: x.pedido, resultado: x.resultado, valorAuditor: x.resultado === 'alterado' ? x.valorAuditor : null, reconhecido: reconhecido(x) }));
      await gravarRevisao(receita, { ...rv, notas: notasRev, status: situacao(), respondida_em: data.value, valor_final: r2(porNota.reduce((t, x) => t + x.reconhecido, 0)), porNota, parecer: parecer?.nome || rv.parecer || null });
    }, 'primary']], { largo: true });
  }
  // detalhe da revisão por nota (no cartão da fatura)
  function detalheRevisao(receita, rv) {
    if (!rv?.porNota?.length) return null;
    const exc = rv.porNota.filter((x) => x.resultado !== 'deferida');
    return h('details', { class: 'rvdet' }, h('summary', null, `Revisão: ${rv.porNota.length - exc.length} deferida(s)${exc.length ? ` · ${exc.filter((x) => x.resultado === 'indeferida').length} indeferida(s) · ${exc.filter((x) => x.resultado === 'alterado').length} com valor alterado` : ''} · reconhecido ${fmtMoeda(rv.valor_final || 0)}`),
      h('table', { class: 'tbl mini' }, h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Emitente'), h('th', { class: 'r' }, 'Pedido'), h('th', null, 'Resultado'), h('th', { class: 'r' }, 'Reconhecido'))),
        h('tbody', null, ...rv.porNota.map((x) => h('tr', null, h('td', null, x.numero), h('td', null, x.emit || ''), h('td', { class: 'r num' }, fmtMoeda(x.pedido)),
          h('td', null, h('span', { class: 'pill ' + (x.resultado === 'deferida' ? 'green' : x.resultado === 'indeferida' ? 'red' : 'amber') }, x.resultado === 'deferida' ? 'Deferida' : x.resultado === 'indeferida' ? 'Indeferida' : `Alterada · devido ${fmtMoeda(x.valorAuditor || 0)}`)),
          h('td', { class: 'r num' }, fmtMoeda(x.reconhecido)))))),
      rv.parecer ? h('button', { class: 'btn ghost sm', onclick: async () => { const b = await store.lerArquivo(emp.id, 'fronteira_parecer_' + receita, S.comp); if (b) baixar(new Blob([b], { type: 'application/pdf' }), rv.parecer); else toast('O parecer desta competência não está mais disponível.'); } }, 'Parecer do auditor (PDF)') : null);
  }
  // fatura concluída, recolhida em um cartão (clicar abre o resultado de novo)
  function quandoTxt(q) { return new Date(q).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às'); }
  function cartaoConcluido(receita) {
    const c = F.concluidos[receita];
    return h('div', null,
      h('div', { class: 'cartao-concl', tabindex: '0', role: 'button', title: 'Abrir o resultado', onclick: () => { F.expandido[receita] = true; redesenha(); }, onkeydown: (e) => { if (e.key === 'Enter') { F.expandido[receita] = true; redesenha(); } } },
        h('div', { class: 'ic' }, '✓'),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, `${compBarra(S.comp)} – Receita ${receita} (${descReceita(receita)})`),
          h('div', { class: 'small muted' }, `Concluída em ${quandoTxt(c.quando)}${c.guia ? ` · Guia ${c.guia.numero || '—'} · prazo ${fmtData(c.guia.vencimento)}` : c.venc ? ` · vence ${fmtData(c.venc)}` : ' · sem vencimento'}`), pillRevisao(c.revisao)),
        h('div', { class: 'cc-v' }, c.guia ? [h('div', null, h('span', { class: 'small muted' }, 'Cobrado '), h('b', { class: 'num' }, fmtMoeda(c.cobrado))), h('div', null, h('span', { class: 'small muted' }, 'Devido '), h('b', { class: 'num' }, fmtMoeda(c.devido))),
          h('div', null, h('span', { class: 'small muted' }, 'A contestar '), h('b', { class: 'num', style: { color: 'var(--amber-t)' } }, fmtMoeda(c.contestavel))),
          h('div', null, h('span', { class: 'small muted' }, 'A pagar '), h('b', { class: 'num' }, fmtMoeda(aPagarGuia({ modulo: 'fronteira', valor_cobrado: c.cobrado, valor_contestavel: c.contestavel, valor_calculado: c.devido, dados: { revisao: c.revisao } }))))]
          : h('div', null, h('span', { class: 'small muted' }, 'A recolher '), h('b', { class: 'num' }, fmtMoeda(c.devido)))),
        h('span', { class: 'cc-abrir' }, 'Abrir →')),
      detalheRevisao(receita, c.revisao),
      h('div', { class: 'acts-end', style: { marginTop: '12px' } },
        h('button', { class: 'btn ghost sm', onclick: () => relacao(receita, linhasDe(receita), c.guia) }, 'Emitir relação'),
        c.guia && c.contestavel > 0.05 ? h('button', { class: 'btn ghost sm', onclick: () => relacaoRetirados(receita, linhasDe(receita), c.guia, c.revisao) }, 'Relação de retirados') : null,
        c.guia && c.contestavel > 0.05 ? h('button', { class: 'btn ghost sm', onclick: () => sugestaoRevisao({ ...c.guia, receita }, confDe(receita)) }, 'Sugestão de revisão') : null,
        c.guia && c.contestavel > 0.05 && !travada ? h('button', { class: 'btn sm ' + (c.revisao?.status === 'enviada' ? 'primary' : 'ghost'), id: 'fr-rev', onclick: () => modalRevisao(receita) }, c.revisao ? (c.revisao.status === 'enviada' ? 'Registrar resposta' : 'Alterar resposta') : 'Marcar revisão enviada') : null,
        !c.guia && !travada ? h('button', { class: 'btn ghost sm', onclick: () => editarVenc(receita) }, c.venc ? 'Editar vencimento' : 'Informar vencimento') : null,
        botaoLembrar(receita),
        h('button', { class: 'btn ghost sm', onclick: () => ctx.abrir?.(emp.id, 'resumo') }, 'Ver resumo da empresa'),
        travada ? null : h('button', { class: 'btn ghost sm', onclick: () => { S.abrirFatura = 'nova'; delete ESTADOS[chaveNova()]; abrirNova(); } }, 'Nova fatura')));
  }
  // faixa de "concluído" no topo do resultado aberto
  function faixaConcluido(receita) {
    const c = F.concluidos?.[receita]; if (!c) return null;
    return h('div', { class: 'concl' },
      h('div', { class: 'ic' }, '✓'),
      h('div', { style: { flex: 1 } }, h('b', null, `Receita ${receita} concluída em ${quandoTxt(c.quando)}`), ' ', pillRevisao(c.revisao),
        h('div', { class: 'small' }, c.guia ? `Devido ${fmtMoeda(c.devido)} · a contestar ${fmtMoeda(c.contestavel)} · prazo no Resumo da empresa até ${fmtData(c.guia.vencimento)}` : `Total a recolher ${fmtMoeda(c.devido)} · ${c.n} nota(s)`)),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn ghost sm', onclick: () => relacao(receita, linhasDe(receita), c.guia) }, 'Emitir relação'),
        c.guia && c.contestavel > 0.05 ? h('button', { class: 'btn ghost sm', onclick: () => relacaoRetirados(receita, linhasDe(receita), c.guia, c.revisao) }, 'Relação de retirados') : null,
        c.guia && c.contestavel > 0.05 && !travada ? h('button', { class: 'btn sm ' + (c.revisao?.status === 'enviada' ? 'primary' : 'ghost'), id: 'fr-rev2', onclick: () => modalRevisao(receita) }, c.revisao ? (c.revisao.status === 'enviada' ? 'Registrar resposta' : 'Alterar resposta') : 'Marcar revisão enviada') : null,
        h('button', { class: 'btn ghost sm', onclick: () => { F.expandido[receita] = false; redesenha(); } }, 'Recolher')));
  }
  const numBR = (t) => Number(String(t || '0').replace(/\./g, '').replace(',', '.')) || 0;

  // ------------------------------------------------------------------ exemplo fictício (modo demonstração)
  function carregarExemplo() { adicionar(exemploFicticio(emp, S.comp), true); redesenha(); toast('Arquivos de exemplo carregados (dados fictícios).'); }

  redesenha();
  if (F.pedirRevisao && F.concluidos?.[F.pedirRevisao]) { const rec = F.pedirRevisao; F.pedirRevisao = null; setTimeout(() => modalRevisao(rec), 60); }
  }
}

function novoEstado() {
  return { modo: 'conferencia', passo: 1, receita: '1154', guias: [], notas: [], descartadas: [], outroDest: [], erros: [], avisos: [], cls: {}, filtro: 'pend', foco: 0, resultado: null, aba: 0, abertos: new Set(), abertosG: new Set(), agrupar: 'itens', st: {}, concluidos: {}, expandido: {}, repetidas: {} };
}

// ---------------------------------------------------------------------- faturas salvas
export const ehFronteira = (a) => a?.dados?.modulo === 'fronteira' || a?.modulo === 'fronteira' || (!a?.dados?.modulo && !a?.modulo && !!(a?.dados?.receita || a?.receita || a?.resultado?.notas));
export function resumoFatura(a) {
  const d = a.dados || {}; const r = a.resultado || {};
  const atual = a.atualizado_em || a.criado_em;
  const quando = atual ? new Date(atual).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '';
  if (!r.receitas && !d.notas?.length) {   // versão anterior: só o resumo
    const rec = d.receita || a.receita || '';
    return { titulo: `Receita ${rec} · ${descReceita(rec)}`, sub: `Concluída · ${quando}`, valores: r.cobrado ? [['Cobrado', r.cobrado], ['Devido', r.devido], ['A contestar', r.contestavel, 'var(--amber-t)']] : [['A recolher', r.devido || 0]], receitas: [rec] };
  }
  const guias = r.guias || d.guias || [];
  const recs = guias.length ? [...new Set(guias.map((g) => g.receita))] : [r.receita || d.receita || '1154'];
  const titulo = guias.length ? `Fatura ${recs.join(' + ')}${guias[0]?.numero ? ' · Guia ' + guias.map((g) => g.numero).filter(Boolean).join(', ') : ''}` : `Cálculo manual · Receita ${recs[0]} (${descReceita(recs[0])})`;
  const conc = Object.values(r.receitas || {});
  const soma = (k) => conc.reduce((t, x) => t + (x[k] || 0), 0);
  const valores = guias.length
    ? [['Cobrado', conc.length ? soma('cobrado') : guias.reduce((t, g) => t + (g.total || 0), 0)], ...(conc.length ? [['Devido', soma('devido')], ['A contestar', soma('contestavel'), 'var(--amber-t)']] : []),
      ...(conc.some((x) => x.revisao && x.revisao.status !== 'enviada' && x.revisao.valor_final != null) ? [['A pagar', conc.reduce((t, x) => t + (x.revisao && x.revisao.status !== 'enviada' && x.revisao.valor_final != null ? (x.cobrado || 0) - x.revisao.valor_final : (x.cobrado || 0) - (x.contestavel || 0)), 0), 'var(--b-d)']] : [])]
    : conc.length ? [['A recolher', soma('devido')]] : [];
  const nNotas = d.notas?.length;
  return { titulo, sub: `${nNotas ? qtdNotas(nNotas) + ' · ' : ''}${a.status === 'concluida' ? 'concluída' : 'em andamento'} · ${quando}`, valores, receitas: recs };
}
function revisaoPendente(a) { return Object.entries(a.resultado?.receitas || {}).find(([, x]) => x.revisao?.status === 'enviada')?.[0] || null; }
export function statusFatura(a) {
  const r = a.resultado || {};
  if (!r.receitas && !a.dados?.notas?.length && a.status === 'concluida') return { nome: 'Concluída', cor: 'green', ic: '✓' };
  const rvs = Object.values(r.receitas || {}).map((x) => x.revisao).filter(Boolean);
  if (rvs.some((x) => x.status === 'enviada')) return { nome: 'Aguardando resposta da SEFAZ', cor: 'blue', ic: '↗', aguardando: true };
  if (rvs.length) { const k = rvs.some((x) => x.status === 'parcial') ? ['Deferida em parte', 'amber'] : rvs.every((x) => x.status === 'indeferida') ? ['Revisão indeferida', 'red'] : ['Revisão deferida', 'green']; return { nome: k[0], cor: k[1], ic: '✓' }; }
  if (a.status === 'concluida') return { nome: 'Concluída', cor: 'green', ic: '✓' };
  return { nome: 'Em andamento', cor: 'amber', ic: '…' };
}
// contexto da empresa: memória (grupo da raiz do CNPJ), famílias de NCM aprendidas, regimes e histórico recente
const CTXE = {};
export function limparContexto(id) { if (id) delete CTXE[id]; else for (const k in CTXE) delete CTXE[k]; }
async function contextoEmpresa(S, store, emp) {
  let c = CTXE[emp.id];
  if (!c) {
    const grupo = (S.todasEmpresas || S.empresas || []).filter((e) => e.cnpj.slice(0, 8) === emp.cnpj.slice(0, 8)).map((e) => e.id);
    const ap = await store.aprendidos(grupo.length ? grupo : [emp.id]).catch(() => []);
    ap.sort((a, b) => (a.empresa_id === emp.id) - (b.empresa_id === emp.id));   // a própria empresa prevalece
    const aprendidos = { ...familiasAprendidas(ap), ...Object.fromEntries(ap.map((a) => [a.chave, a.classificacao])) };
    const regimes = await store.regimes([emp.id]).catch(() => []);
    c = CTXE[emp.id] = { aprendidos, regimes };
  }
  // histórico recente (3 meses antes até o mês seguinte): comparação, fornecedor novo e nota repetida
  c.hist = (await store.resumos([emp.id], compSoma(S.comp, -3) + '-01', compSoma(S.comp, 1) + '-01').catch(() => [])).filter(ehFronteira);
  const ant = c.hist.filter((a) => a.competencia < S.comp + '-01');
  c.fornAnt = new Set(ant.flatMap((a) => a.resultado?.fornecedores || (a.resultado?.notas || []).map((n) => n.cnpj).filter(Boolean)));
  return c;
}

// ---------------------------------------------------------------------- utilitários de tela
export function abrirModal(titulo, corpo, botoes = [], largo = false) {
  const fechar = () => { ov.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') fechar(); };
  const ov = h('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) fechar(); } },
    h('div', { class: 'modal' + (largo ? ' lg' : ''), role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'mh' }, h('h3', null, titulo), h('button', { class: 'x', 'aria-label': 'Fechar', onclick: fechar }, '×')),
      ...corpo, h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: fechar }, 'Fechar'), ...botoes.map(([t, fn, cls]) => h('button', { class: 'btn ' + (cls || 'ghost'), onclick: fn }, t)))));
  document.addEventListener('keydown', esc); document.body.appendChild(ov);
  return fechar;
}
// ---------------------------------------------------------------------- impressão dos relatórios
// Todo relatório pergunta se sai com a logo do apura. (a última escolha fica guardada). Com "Não", sai a logo do
// escritório (ou o nome, se não houver logo). O "by apura." no fim do relatório sai sempre.
let marcaEscritorio = async () => null; // main.js informa { nome, logo } do escritório da tela atual
export function definirMarcaEscritorio(fn) { marcaEscritorio = fn; }
const LOGOS_APURA = 'img[src$="/assets/logo.svg"], .pk-logo, .rplogo';
const cacheLogo = new Map();
// corta a sobra branca/transparente em volta da logo (é ela que vira o "contorno branco" no papel)
export function logoAparada(src) {
  if (!src) return Promise.resolve('');
  if (cacheLogo.has(src)) return cacheLogo.get(src);
  const pr = new Promise((ok) => {
    const im = new Image();
    im.onload = () => {
      try {
        const W = im.naturalWidth, H = im.naturalHeight; if (!W || !H) return ok(src);
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0);
        const d = cx.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i + 3] > 24 && (d[i] < 236 || d[i + 1] < 236 || d[i + 2] < 236)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        if (x1 < 0) return ok(src);
        const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02); x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
        if (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1) return ok(src);
        const c2 = document.createElement('canvas'); c2.width = x1 - x0 + 1; c2.height = y1 - y0 + 1; c2.getContext('2d').drawImage(cv, x0, y0, c2.width, c2.height, 0, 0, c2.width, c2.height);
        ok(c2.toDataURL('image/png'));
      } catch { ok(src); }
    };
    im.onerror = () => ok(''); im.src = src;
  });
  cacheLogo.set(src, pr); return pr;
}
// cabeçalho: à esquerda a logo do escritório com o nome e o CNPJ ao lado; à direita, discreta, a logo do apura. (se escolhida)
async function cabecalhoRelatorio(comApura) {
  const m = await marcaEscritorio().catch(() => null);
  const logo = await logoAparada(m?.logo || '');
  const cn = String(m?.cnpj || '').replace(/\D/g, '');
  const esq = m?.nome || logo ? h('div', { class: 'rel-esc' }, logo ? h('img', { class: 'rel-logo esc', src: logo, alt: m?.nome || 'Logo do escritório' }) : null,
    m?.nome ? h('div', { class: 'rel-esc-txt' }, h('b', null, m.nome), cn.length === 14 ? h('small', null, `CNPJ ${fmtCNPJ(cn)}`) : null) : null) : h('div');
  if (!comApura && !m?.nome && !logo) return null;
  return h('div', { class: 'rel-cab' }, esq, comApura ? h('img', { class: 'rel-logo apura', src: '/assets/logo.svg', alt: 'apura.' }) : null);
}
function lerEscolha() { try { return localStorage.getItem('apura.rel.logo') !== 'nao'; } catch { return true; } }
function guardarEscolha(v) { try { localStorage.setItem('apura.rel.logo', v ? 'sim' : 'nao'); } catch { /* */ } }
async function montarMarca(doc, comApura) {
  doc.querySelectorAll('.rel-cab, .rel-by, p.by').forEach((x) => x.remove());
  // sem a logo do apura.: as logos do apura. que o relatório já tinha (capa, rodapé das páginas) saem
  if (!comApura) doc.querySelectorAll(LOGOS_APURA).forEach((el) => el.remove());
  const cab = await cabecalhoRelatorio(comApura); if (cab) doc.prepend(cab);
  doc.append(h('div', { class: 'rel-by' }, 'by ', h('b', null, 'apura'), h('i', null, '.')));
}
function mandarImprimir(doc, titulo) {
  document.querySelector('.printarea')?.remove();
  const tituloAntes = document.title; if (titulo) document.title = titulo;
  const area = h('div', { class: 'printarea' }, doc);
  document.body.appendChild(area); document.body.classList.add('imprimindo');
  const fim = () => { document.body.classList.remove('imprimindo'); area.remove(); document.title = tituloAntes; removeEventListener('afterprint', fim); };
  addEventListener('afterprint', fim);
  const imgs = [...area.querySelectorAll('img')].filter((i) => !i.complete);
  Promise.race([Promise.all(imgs.map((i) => new Promise((r) => { i.onload = r; i.onerror = r; }))), new Promise((r) => setTimeout(r, 1500))]).then(() => setTimeout(() => window.print(), 50));
}
// opcoes.semMarca: documento que não é relatório do apura. (ex.: DANFE da nota)
export function imprimir(doc, titulo, opcoes = {}) {
  if (opcoes.semMarca) { mandarImprimir(doc, titulo); return; }
  let sim = lerEscolha();
  const op = (v, t, sub) => h('label', { class: 'rel-op' + (sim === v ? ' on' : ''), 'data-logo': v ? 'sim' : 'nao' },
    h('input', { type: 'radio', name: 'rel-logo', checked: sim === v, onchange: () => { sim = v; caixa.querySelectorAll('.rel-op').forEach((x) => x.classList.toggle('on', x.dataset.logo === (sim ? 'sim' : 'nao'))); } }),
    h('div', null, h('b', null, t), h('small', null, sub)));
  const caixa = h('div', { class: 'rel-ops' },
    op(true, 'Sim', 'A marca do escritório à esquerda e a logo do apura., discreta, à direita.'),
    op(false, 'Não', 'Só a marca do escritório, à esquerda.'));
  const fechar = abrirModal('Emitir relatório', [h('p', { class: 'small muted', style: { margin: '-4px 0 12px' } }, 'Emitir com a logo do apura.?'), caixa,
    h('p', { class: 'small muted', style: { marginTop: '12px' } }, 'O “by apura.” discreto no fim do relatório sai sempre.')],
  [['Emitir', async () => { guardarEscolha(sim); fechar(); await montarMarca(doc, sim); mandarImprimir(doc, titulo); }, 'primary']]);
}

// ---------------------------------------------------------------------- dados fictícios para a demonstração
function exemploFicticio(emp, comp) {
  const [a, m] = comp.split('-'); const dia = (d) => `${a}-${m}-${String(d).padStart(2, '0')}`;
  const venc = new Date(); venc.setDate(venc.getDate() + 6); const vencISO = venc.toISOString().slice(0, 10);
  const item = (n, xProd, ncm, cfop, vProd, vICMS, extra = {}) => ({ n, cProd: 'P' + n, xProd, ncm, cest: '', cfop, uCom: 'UN', qCom: 1, vProd, vDesc: 0, vFrete: 0, vSeg: 0, vOutro: 0, orig: '0', cst: '00', vBC: vProd, pICMS: 0, vICMS, pRedBC: 0, vBCST: 0, vICMSST: 0, vIPI: 0, pCredSN: 0, vCredICMSSN: 0, ...extra });
  const nota = (numero, nome, cnpj, uf, emissao, itens, t = {}) => {
    const vProd = itens.reduce((s, i) => s + i.vProd, 0), vIPI = itens.reduce((s, i) => s + i.vIPI, 0), vICMS = itens.reduce((s, i) => s + i.vICMS, 0), vFrete = itens.reduce((s, i) => s + i.vFrete, 0);
    return { origem: 'xml', arquivo: `exemplo-${numero}.xml`, chave: '', numero, serie: '1', emissao, tpNF: '1', emit: { cnpj, nome, uf, crt: t.crt || '3' }, dest: { cnpj: emp.cnpj, nome: emp.razao, uf: 'PB' },
      modFrete: vFrete ? '0' : '1', infCpl: t.infCpl || '', totais: { vProd, vFrete, vSeg: 0, vDesc: 0, vOutro: 0, vIPI, vICMS, vST: 0, vNF: vProd + vIPI + vFrete }, itens };
  };
  const notas = [
    nota('1001', 'Laticínios Alfa Ltda', '33333333000191', 'SP', dia(3), [item(1, 'LEITE EM PO INTEGRAL SACO 25KG Lote: 4471 - Validade: 10/05/2027', '04022110', '6101', 18000, 1260),
      item(2, 'COMPOSTO LACTEO ML 300 Lote: 4480 - Validade: 12/05/2027', '04049000', '6101', 7000, 490), item(3, 'COMPOSTO LACTEO ML 300 Lote: 4481 - Validade: 14/05/2027', '04049000', '6101', 5000, 350)]),
    nota('2050', 'Embalagens Beta S.A.', '44444444000191', 'SP', dia(5), [item(1, 'POTE PLASTICO 2L C/ TAMPA', '39239090', '6101', 8000, 560, { vIPI: 800 }), item(2, 'ROTULO ADESIVO BOBINA', '48211000', '6101', 2000, 140, { vIPI: 200 })]),
    nota('3302', 'Máquinas Gama Ltda', '55555555000191', 'MG', dia(9), [item(1, 'FREEZER HORIZONTAL 400L', '84185090', '6102', 6000, 420, { vFrete: 300 })]),
    nota('418', 'Papelaria Delta ME', '66666666000191', 'CE', dia(12), [item(1, 'PAPEL A4 RESMA', '48025610', '6102', 1500, 0, { cst: '101' })], { crt: '1', infCpl: 'Permite o aproveitamento do crédito de ICMS no valor de R$ 45,00, alíquota de 3,00%' }),
    nota('7781', 'Tintas Épsilon Ltda', '77777777000191', 'RJ', dia(14), [item(1, 'TINTA ACRILICA 18L BRANCA', '32091010', '6102', 2400, 168)]),
    nota('9120', 'Distribuidora Zeta Ltda', '88888888000191', 'BA', dia(20), [item(1, 'COPO DESCARTAVEL 200ML', '39241000', '6102', 900, 108)]),
  ];
  const guias = [
    { arquivo: 'exemplo-extrato-1154.pdf', receita: '1154', descricao: 'ICMS - NORMAL FRONTEIRA', numero: '9999000101', referencia: `${m}/${a}`, vencimento: vencISO,
      notas: [{ numero: '1001', cnpj: '33333333000191', uf: 'SP', icms: 4875, bc: 0, frete: 0 }, { numero: '2050', cnpj: '44444444000191', uf: 'SP', icms: 1830, bc: 0, frete: 0 },
        { numero: '3302', cnpj: '55555555000191', uf: 'MG', icms: 1048.13, bc: 0, frete: 0 }, { numero: '418', cnpj: '66666666000191', uf: 'CE', icms: 168.75, bc: 0, frete: 0 }] },
    { arquivo: 'exemplo-extrato-1106.pdf', receita: '1106', descricao: 'ICMS - SUBSTITUICAO POR ENTRADAS', numero: '9999000102', referencia: `${m}/${a}`, vencimento: vencISO,
      notas: [{ numero: '7781', cnpj: '77777777000191', uf: 'RJ', icms: 444.94, bc: 0, frete: 0 }] },
  ];
  guias.forEach((g) => { g.total = r2(g.notas.reduce((s, n) => s + n.icms, 0)); });
  return { notas, guias, erros: [], avisos: [`Exemplo: ${notas.length} notas fictícias e ${guias.length} extratos fictícios (uma nota fica fora da fatura).`] };
}
