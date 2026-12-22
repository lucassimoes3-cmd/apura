// apura. — Dep. Pessoal: relatório da Auditoria de ponto (PDF ou Excel), para a empresa corrigir as marcações.
// Uma linha por erro: empresa, funcionário, dia, batidas do dia, erro, motivo, o que fazer e a resposta do gerente.
// Sai a qualquer momento (mesmo com pendência aberta). Várias empresas: cada uma no seu bloco; nada é somado entre empresas.
import { h, icon, toast, fmtCNPJ, compLonga, compBarra } from '../ui.js';
import { dataBr } from '../fiscal/ponto.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { abrirModal, imprimir } from './fronteira.js';

const FORA = new Set(['Classificar funcionária']); // controle interno do apura., não vai para a empresa
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaTxt = (d) => (d ? `${dataBr(d)} ${SEMANA[new Date(d + 'T12:00:00').getDay()]}` : '—');
const nomeEmp = (e) => e.razao + (e.estabelecimento && e.estabelecimento !== 'Matriz' ? ' · ' + e.estabelecimento : '');
const limpa = (s) => String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();

// linhas do relatório de uma empresa
export function linhasAuditoria(emp, oc, { tudo = false } = {}) {
  return (oc || [])
    .filter((o) => !FORA.has(o.tipo) && (tudo || o.status === 'pendente'))
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome)) || String(a.data).localeCompare(String(b.data)) || Number(b.impeditiva) - Number(a.impeditiva))
    .map((o) => ({ empresa: nomeEmp(emp), cnpj: emp.cnpj, func: o.nome || '—', cargo: o.cargo || '', dia: diaTxt(o.data), batidas: o.info || '', erro: o.tipo, motivo: o.desc || '', acao: o.acao || '', gerente: o.gerente ? 'Confirmar com o gerente' : '', grave: !!o.impeditiva,
      situacao: o.status === 'pendente' ? 'Em aberto' : o.status === 'justificada' ? 'Justificada' : o.status === 'liberado' ? 'Conferida' : 'Corrigida', just: o.just || '' }));
}

function excelAuditoria(blocos, comp, tudo) {
  const colunas = [{ titulo: 'Funcionário', largura: 30 }, { titulo: 'Cargo', largura: 20 }, { titulo: 'Dia', largura: 15 }, { titulo: 'Batidas do dia', largura: 26 }, { titulo: 'Erro', largura: 24 }, { titulo: 'Motivo', largura: 60 }, { titulo: 'O que fazer', largura: 36 },
    ...(tudo ? [{ titulo: 'Situação', largura: 13 }, { titulo: 'Justificativa', largura: 30 }] : []), { titulo: 'Resposta do gerente', largura: 34 }];
  const abas = blocos.map(({ emp, linhas }) => ({ nome: emp.razao.slice(0, 24) + (emp.estabelecimento && emp.estabelecimento !== 'Matriz' ? ' ' + emp.estabelecimento.slice(0, 6) : ''),
    titulo: `Auditoria de ponto · ${nomeEmp(emp)} · CNPJ ${fmtCNPJ(emp.cnpj)} · ${compLonga(comp)}`, colunas,
    linhas: linhas.length ? linhas.map((l) => [l.func, l.cargo, l.dia, l.batidas, l.erro, l.motivo, l.acao, ...(tudo ? [l.situacao, l.just] : []), l.gerente ? 'Responder' : '']) : [['Nenhum erro encontrado no ponto deste mês.']] }));
  return gerarXlsx(abas, 'Auditoria de ponto');
}

function pdfAuditoria(blocos, comp, escritorio) {
  const cab = (emp, linhas) => h('div', { class: 'pa-cab' },
    h('div', null, h('div', { class: 'pa-k' }, 'Auditoria de ponto'), h('h1', null, nomeEmp(emp)), h('div', { class: 'pa-sub' }, `CNPJ ${fmtCNPJ(emp.cnpj)} · ${compLonga(comp)}`)),
    h('div', { class: 'pa-res' }, h('b', null, String(linhas.length)), h('span', null, linhas.length === 1 ? 'ponto a corrigir' : 'pontos a corrigir'), h('small', null, `${new Set(linhas.map((l) => l.func)).size} funcionário(s)`)));
  const tabela = (linhas) => {
    if (!linhas.length) return h('p', { class: 'pa-ok' }, '✓ Nenhum erro encontrado no ponto deste mês.');
    const porFunc = new Map(); for (const l of linhas) { if (!porFunc.has(l.func)) porFunc.set(l.func, []); porFunc.get(l.func).push(l); }
    return h('table', { class: 'pa-tab' },
      h('thead', null, h('tr', null, ...['Dia', 'Batidas do dia', 'Erro e motivo', 'O que fazer', 'Resposta do gerente'].map((t) => h('th', null, t)))),
      h('tbody', null, ...[...porFunc].flatMap(([f, ls]) => [
        h('tr', { class: 'pa-func' }, h('td', { colspan: 5 }, h('b', null, f), ls[0].cargo ? h('span', null, ' · ' + ls[0].cargo) : null, h('span', { class: 'pa-n' }, ` · ${ls.length} ${ls.length === 1 ? 'ponto' : 'pontos'}`))),
        ...ls.map((l) => h('tr', { class: l.grave ? 'grave' : '' },
          h('td', { class: 'nw' }, l.dia), h('td', { class: 'mono' }, l.batidas),
          h('td', null, h('b', null, l.erro), h('div', null, l.motivo)),
          h('td', null, l.acao),
          h('td', { class: 'pa-resp' }, l.gerente ? h('small', null, 'Confirmar com o gerente') : null))),
      ])));
  };
  return h('div', { class: 'pa-doc' },
    ...blocos.map(({ emp, linhas }, i) => h('section', { class: 'pa-pag' + (i ? ' quebra' : '') }, cab(emp, linhas), tabela(linhas),
      h('div', { class: 'pa-rod' }, `${escritorio ? escritorio + ' · ' : ''}Gerado em ${new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`))));
}

// abre a escolha: esta empresa ou várias, só o que está em aberto ou tudo, PDF ou Excel
export async function relatorioAuditoria({ S, store, emp, atual }) {
  const comp = S.comp;
  const lst = (S.empresas || []).slice().sort((a, b) => a.razao.localeCompare(b.razao) || String(a.cnpj).localeCompare(String(b.cnpj)));
  const st = { varias: false, tudo: false, sel: new Set([emp.id]) };
  const info = new Map([[emp.id, { oc: atual.oc || [] }]]);
  const corpo = h('div', { class: 'ptgr' });
  const lista = h('div');
  const desenhaLista = () => {
    if (!st.varias) { lista.replaceChildren(); return; }
    lista.replaceChildren(
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', margin: '10px 0 8px' } },
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { lst.filter((e) => info.get(e.id)).forEach((e) => st.sel.add(e.id)); desenhaLista(); } }, 'Marcar todas'),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { lst.filter((e) => String(e.cnpj).slice(0, 8) === String(emp.cnpj).slice(0, 8) && info.get(e.id)).forEach((e) => st.sel.add(e.id)); desenhaLista(); } }, 'Marcar matriz e filiais'),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { st.sel.clear(); desenhaLista(); } }, 'Limpar')),
      ...lst.map((e) => { const i = info.get(e.id); const n = i ? linhasAuditoria(e, i.oc, st).length : 0;
        return h('label', { class: 'ptgl' + (i ? '' : ' off') }, h('input', { type: 'checkbox', checked: !!i && st.sel.has(e.id), disabled: !i, onchange: (ev) => { if (ev.target.checked) st.sel.add(e.id); else st.sel.delete(e.id); } }),
          h('div', null, h('b', null, nomeEmp(e)), h('small', { class: 'muted' }, `CNPJ ${fmtCNPJ(e.cnpj)}`)),
          h('span', { class: 'pill ' + (!i ? 'gray' : n ? 'amber' : 'green') }, !i ? 'Sem ponto no mês' : n ? `${n} ponto(s)` : 'Sem erros')); }));
  };
  const op = (grupo, val, t, sub) => h('label', { class: 'pa-op' }, h('input', { type: 'radio', name: 'pa-' + grupo, checked: st[grupo] === val, onchange: () => { st[grupo] = val; desenhaLista(); } }), h('span', null, h('b', null, t), h('small', { class: 'muted' }, sub)));
  corpo.replaceChildren(
    h('div', { class: 'pa-ops' }, op('varias', false, 'Só esta empresa', nomeEmp(emp)), op('varias', true, 'Várias empresas', 'cada uma no seu bloco')),
    h('div', { class: 'pa-ops' }, op('tudo', false, 'Só o que está em aberto', 'o que a empresa precisa corrigir'), op('tudo', true, 'Tudo do mês', 'inclui o que já foi justificado')),
    lista);
  const blocos = () => lst.filter((e) => (st.varias ? st.sel.has(e.id) : e.id === emp.id) && info.get(e.id)).map((e) => ({ emp: e, linhas: linhasAuditoria(e, info.get(e.id).oc, st) }));
  const nomeArq = (ext) => limpa(`Auditoria de ponto ${compBarra(comp).replace('/', '-')} ${st.varias ? blocos().length + ' empresas' : emp.razao.slice(0, 30)}`) + '.' + ext;
  const escritorio = (S.escritorios || []).find((x) => x.id === (emp.meuEscritorio || S.escritorio))?.nome || '';
  abrirModal(`Relatório da auditoria · ${compLonga(comp)}`, [h('p', { class: 'small muted' }, 'Uma linha por erro: funcionário, dia, batidas do dia, erro, motivo e o que fazer. Sai mesmo com pendências abertas, para a empresa corrigir. Quando for 2 batidas no dia, o relatório pede a resposta do gerente.'), corpo],
    [['Baixar Excel', () => { const b = blocos(); if (!b.length) { toast('Marque pelo menos uma empresa com ponto no mês.'); return; } baixar(excelAuditoria(b, comp, st.tudo), nomeArq('xlsx')); }],
      ['Gerar PDF', () => { const b = blocos(); if (!b.length) { toast('Marque pelo menos uma empresa com ponto no mês.'); return; } imprimir(pdfAuditoria(b, comp, escritorio), nomeArq('pdf').replace(/\.pdf$/, '')); }, 'primary']], true);
  // as outras empresas: ponto do mês salvo (qualquer situação)
  for (const e of lst) {
    if (e.id === emp.id) continue;
    const reg = (await store.faturas(e.id, comp + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'ponto');
    if (reg?.dados?.oc) info.set(e.id, { oc: reg.dados.oc });
  }
  desenhaLista();
  void icon;
}
