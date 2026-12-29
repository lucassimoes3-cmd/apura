// apura. — Gerar relatório: período, empresas e seções escolhidas; uma página por empresa, pronto para salvar em PDF
import { h, toast, fmtMoeda, fmtCNPJ, fmtData, fmtDataHora, compBarra, compSoma, compLabel } from '../ui.js';
import { abrirModal, imprimir, ehFronteira } from './fronteira.js';

const SECOES = [['fronteira', 'Fronteira'], ['sped', 'SPED Fiscal'], ['nfse', 'NFS-e'], ['pendencias', 'Pendências em aberto'], ['comparacao', 'Comparação mês a mês'], ['historico', 'Histórico de decisões']];

export function abrirRelatorio({ S }) {
  const store = S.store;
  if (!S.empresas?.length) { toast('Cadastre uma empresa primeiro.'); return; }
  const cfg = { de: compSoma(S.comp, -2), ate: S.comp, ids: new Set(S.empresa ? [S.empresa.id] : S.empresas.map((e) => e.id)), secoes: new Set(['fronteira', 'sped', 'nfse', 'pendencias', 'comparacao']) };
  const de = h('input', { class: 'input', type: 'month', value: cfg.de, onchange: (e) => { cfg.de = e.target.value; } });
  const ate = h('input', { class: 'input', type: 'month', value: cfg.ate, onchange: (e) => { cfg.ate = e.target.value; } });
  const atalhos = h('div', { class: 'chips' }, ...[['Este mês', 0], ['Últimos 3 meses', -2], ['Últimos 6 meses', -5], ['Últimos 12 meses', -11]].map(([t, n]) => h('button', { type: 'button', class: 'chip', onclick: () => { cfg.ate = S.comp; cfg.de = compSoma(S.comp, n); de.value = cfg.de; ate.value = cfg.ate; } }, t)));
  const empBox = h('div', { class: 'rchk' });
  const grupos = new Map(); for (const e of S.empresas) { const k = e.cnpj.slice(0, 8); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e); }
  const desEmp = () => empBox.replaceChildren(
    h('div', { class: 'chips', style: { marginTop: 0, marginBottom: '8px' } },
      h('button', { type: 'button', class: 'chip', onclick: () => { cfg.ids = new Set(S.empresas.map((e) => e.id)); desEmp(); } }, 'Todas'),
      S.empresa ? h('button', { type: 'button', class: 'chip', onclick: () => { cfg.ids = new Set(S.empresas.filter((e) => e.cnpj.slice(0, 8) === S.empresa.cnpj.slice(0, 8)).map((e) => e.id)); desEmp(); } }, 'Grupo desta empresa') : null,
      h('button', { type: 'button', class: 'chip', onclick: () => { cfg.ids = new Set(); desEmp(); } }, 'Nenhuma')),
    ...[...grupos.values()].flat().map((e) => h('label', { class: 'chk' + (cfg.ids.has(e.id) ? ' on' : '') }, h('input', { type: 'checkbox', checked: cfg.ids.has(e.id), onchange: (ev) => { ev.target.checked ? cfg.ids.add(e.id) : cfg.ids.delete(e.id); desEmp(); } }),
      `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`)));
  desEmp();
  const secBox = h('div', { class: 'rchk' }, ...SECOES.map(([k, t]) => h('label', { class: 'chk' + (cfg.secoes.has(k) ? ' on' : '') }, h('input', { type: 'checkbox', checked: cfg.secoes.has(k), onchange: (ev) => { ev.target.checked ? cfg.secoes.add(k) : cfg.secoes.delete(k); ev.target.parentElement.classList.toggle('on', ev.target.checked); } }), t)));
  const fechar = abrirModal('Gerar relatório', [
    h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'De'), de), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Até'), ate)), atalhos,
    h('div', { class: 'lbl', style: { marginTop: '14px' } }, 'Empresas'), empBox,
    h('div', { class: 'lbl', style: { marginTop: '14px' } }, 'O que entra'), secBox,
    h('div', { class: 'small muted', style: { marginTop: '10px' } }, 'Uma página por empresa. Abre pronto para salvar em PDF.')],
  [['Gerar PDF', async () => {
    if (!cfg.ids.size) { toast('Escolha pelo menos uma empresa.'); return; }
    if (cfg.de > cfg.ate) { toast('O início do período é depois do fim.'); return; }
    try { const doc = await montar(S, store, cfg); fechar(); imprimir(doc, `Relatorio apura ${compBarra(cfg.de).replace('/', '-')} a ${compBarra(cfg.ate).replace('/', '-')}`); }
    catch (e) { toast('Não foi possível gerar: ' + e.message); }
  }, 'primary']], true);
}

async function montar(S, store, cfg) {
  const emps = S.empresas.filter((e) => cfg.ids.has(e.id));
  const ids = emps.map((e) => e.id);
  const [res, guias] = await Promise.all([store.resumos(ids, cfg.de + '-01', cfg.ate + '-01'), store.guiasDe(ids).catch(() => [])]);
  const hist = cfg.secoes.has('historico') ? await Promise.all(emps.map((e) => store.historico(e.id).catch(() => []))) : [];
  const meses = []; for (let c = cfg.de; c <= cfg.ate; c = compSoma(c, 1)) meses.push(c);
  const periodo = cfg.de === cfg.ate ? compLabel(cfg.de) : `${compLabel(cfg.de)} a ${compLabel(cfg.ate)}`;
  const hoje = new Date().toLocaleDateString('pt-BR');
  const paginas = emps.map((e, i) => {
    const rs = res.filter((r) => r.empresa_id === e.id);
    const secs = [];
    // ---- Fronteira
    const fr = rs.filter((r) => ehFronteira(r) && !r.resultado?.semMovimento);
    const linhasFr = [];
    for (const r of fr) {
      const rec = r.resultado?.receitas;
      if (rec) for (const [k, x] of Object.entries(rec)) linhasFr.push({ comp: r.competencia.slice(0, 7), receita: k, cobrado: x.cobrado || 0, devido: x.devido || 0, contest: x.contestavel || 0, rv: x.revisao });
      else if (r.status === 'concluida' && r.resultado) linhasFr.push({ comp: r.competencia.slice(0, 7), receita: r.receita || r.dados?.receita || '', cobrado: r.resultado.cobrado || 0, devido: r.resultado.devido || 0, contest: r.resultado.contestavel || 0 });
    }
    linhasFr.sort((a, b) => a.comp.localeCompare(b.comp) || a.receita.localeCompare(b.receita));
    const rvTxt = (rv) => (!rv ? '—' : rv.status === 'enviada' ? 'enviada' : `${{ deferida: 'deferida', parcial: 'em parte', indeferida: 'indeferida' }[rv.status]}${rv.valor_final != null ? ' · ' + fmtMoeda(rv.valor_final) : ''}`);
    if (cfg.secoes.has('fronteira')) secs.push(sec('Fronteira', linhasFr.length ? tab(['Competência', 'Receita', 'Cobrado', 'Devido', 'A contestar', 'Revisão'], linhasFr.map((l) => [compBarra(l.comp), l.receita, fmtMoeda(l.cobrado), fmtMoeda(l.devido), fmtMoeda(l.contest), rvTxt(l.rv)]),
      ['Total', '', fmtMoeda(soma(linhasFr, 'cobrado')), fmtMoeda(soma(linhasFr, 'devido')), fmtMoeda(soma(linhasFr, 'contest')), ''], [2, 3, 4]) : vazio(rs, 'fronteira')));
    // ---- SPED
    if (cfg.secoes.has('sped')) {
      const sp = rs.filter((r) => (r.modulo || r.dados?.modulo) === 'sped' && r.status === 'concluida' && !r.resultado?.semMovimento);
      secs.push(sec('SPED Fiscal', sp.length ? tab(['Competência', 'Crédito das entradas (antes → depois)', 'ICMS a recolher (antes → depois)', 'Itens alterados'], sp.map((r) => [compBarra(r.competencia.slice(0, 7)),
        `${fmtMoeda(r.resultado?.creditoAntes)} → ${fmtMoeda(r.resultado?.creditoDepois)}`, `${fmtMoeda(r.resultado?.recolherAntes)} → ${fmtMoeda(r.resultado?.recolherDepois)}`, String(r.resultado?.itens ?? '—')]), null, [1, 2, 3]) : vazio(rs, 'sped')));
    }
    // ---- NFS-e
    if (cfg.secoes.has('nfse')) {
      const nf = rs.filter((r) => (r.modulo || r.dados?.modulo) === 'nfse' && !r.resultado?.semMovimento);
      secs.push(sec('NFS-e', nf.length ? tab(['Competência', 'Notas', 'ISS retido', 'PIS/COFINS/CSLL', 'IRRF', 'INSS', 'Sem retenção (varredura)'], nf.map((r) => { const x = r.resultado || {};
        return [compBarra(r.competencia.slice(0, 7)), `${x.tomadas || 0} tomadas · ${x.prestadas || 0} prestadas`, fmtMoeda(x.issRetido), fmtMoeda(x.csrf), fmtMoeda(x.irrf), fmtMoeda(x.inss), String(x.varredura || 0)]; }), null, [2, 3, 4, 5]) : vazio(rs, 'nfse')));
    }
    // ---- pendências
    if (cfg.secoes.has('pendencias')) {
      const ab = guias.filter((g) => g.empresa_id === e.id && (g.status === 'aberta' || g.status === 'contestada') && g.competencia >= cfg.de + '-01' && g.competencia <= cfg.ate + '-01');
      secs.push(sec('Pendências em aberto', ab.length ? tab(['Competência', 'Módulo', 'Guia / receita', 'Valor', 'Situação', 'Vencimento'], ab.map((g) => [compBarra(g.competencia.slice(0, 7)), { fronteira: 'Fronteira', nfse: 'NFS-e', sped: 'SPED' }[g.modulo] || g.modulo,
        g.receita_descricao || g.receita, fmtMoeda(g.modulo === 'nfse' ? g.valor_calculado : g.valor_contestavel || g.valor_cobrado), g.status === 'contestada' ? 'revisão enviada' : g.modulo === 'nfse' ? 'a pagar' : g.valor_contestavel > 0 ? 'a contestar' : 'a pagar', fmtData(g.vencimento)]), null, [3]) : h('div', { class: 'rvazio' }, 'Nenhuma pendência em aberto no período.')));
    }
    // ---- comparação mês a mês (Fronteira: cobrado × devido)
    if (cfg.secoes.has('comparacao') && meses.length > 1) {
      const porMes = meses.map((m) => ({ m, c: soma(linhasFr.filter((l) => l.comp === m), 'cobrado'), d: soma(linhasFr.filter((l) => l.comp === m), 'devido') }));
      const max = Math.max(1, ...porMes.map((x) => Math.max(x.c, x.d)));
      secs.push(sec('Comparação mês a mês · Fronteira', h('div', { class: 'rbars' }, ...porMes.map((x) => h('div', { class: 'rbar' }, h('span', { class: 'rbm' }, compLabel(x.m)),
        h('div', { class: 'rbt' }, h('i', { class: 'c', style: { width: (x.c / max * 100).toFixed(1) + '%' } }), h('i', { class: 'd', style: { width: (x.d / max * 100).toFixed(1) + '%' } })),
        h('span', { class: 'rbv' }, `${fmtMoeda(x.c)} · ${fmtMoeda(x.d)}`))), h('div', { class: 'rleg' }, h('i', { class: 'c' }), 'cobrado pela SEFAZ', h('i', { class: 'd' }), 'devido pela análise'))));
    }
    // ---- histórico
    if (cfg.secoes.has('historico')) {
      const hs = (hist[i] || []).filter((x) => x.criado_em.slice(0, 7) >= cfg.de && x.criado_em.slice(0, 7) <= cfg.ate).slice(0, 14);
      secs.push(sec('Histórico de decisões', hs.length ? tab(['Data', 'Ação', 'Detalhe'], hs.map((x) => [fmtDataHora(x.criado_em), x.acao, x.detalhe?.texto || ''])) : h('div', { class: 'rvazio' }, 'Nenhum registro no período.')));
    }
    return h('div', { class: 'rpage' },
      h('div', { class: 'rph' }, h('div', null, h('div', { class: 'rpt' }, 'Relatório fiscal'), h('div', { class: 'rps' }, periodo)),
        h('div', { style: { textAlign: 'right' } }, h('b', null, e.razao), h('div', null, [e.estabelecimento, 'CNPJ ' + fmtCNPJ(e.cnpj)].filter(Boolean).join(' · ')), h('div', null, [e.ie ? 'IE ' + e.ie : '', e.regime, e.uf].filter(Boolean).join(' · ')))),
      ...secs,
      h('div', { class: 'rpf' }, h('img', { src: '/assets/logo.svg', alt: 'apura.' }), h('span', null, `Gerado em ${hoje} · página ${i + 1} de ${emps.length}`)));
  });
  return h('div', { class: 'doc relat' }, ...paginas);
}
const soma = (l, k) => Math.round(l.reduce((t, x) => t + (x[k] || 0), 0) * 100) / 100;
const sec = (t, corpo) => h('div', { class: 'rsec' }, h('div', { class: 'rst' }, t), corpo);
function vazio(rs, m) { return h('div', { class: 'rvazio' }, rs.some((r) => (r.modulo || r.dados?.modulo) === m && r.resultado?.semMovimento) ? 'Sem movimento no período.' : 'Nada concluído no período.'); }
function tab(cab, linhas, total, dir = []) {
  return h('table', { class: 'dtab' }, h('thead', null, h('tr', null, ...cab.map((c, i) => h('th', { class: dir.includes(i) ? 'r' : '' }, c)))),
    h('tbody', null, ...linhas.map((l) => h('tr', null, ...l.map((v, i) => h('td', { class: dir.includes(i) ? 'r' : '' }, v))))),
    total ? h('tfoot', null, h('tr', null, ...total.map((v, i) => h('td', { class: dir.includes(i) ? 'r' : '' }, v)))) : null);
}
