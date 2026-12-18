// apura. 1.24.0 — relatório de controle "Notas SPED × entradas" (menu do Fiscal) e a escolha de como emitir
// Mostra, na competência, as notas do SPED Fiscal que não tiveram entrada no Controle de entradas e as entradas que faltam no SPED.
import { h, toast, fmtMoeda, fmtCNPJ, fmtData, fmtDataHora, compBarra, compLonga } from '../ui.js';
import { lerSpedEfd, bytesParaTexto, diagnostico } from '../fiscal/sped.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { abrirModal, imprimir } from './fronteira.js';
import { carregarEntradas, notasDoSped, conferir, linhasRelatorio, TIPOS_RELATORIO, milhar } from '../fiscal/conferirEntradas.js';
import { estadoSpedEmUso } from './sped.js';

const nomeTipo = (t) => TIPOS_RELATORIO.find((x) => x[0] === t)?.[1] || '';

// popup: como o relatório deve sair (todas / só com entrada / só sem entrada) e em que formato
export function abrirEmissao({ emp, comp, res, periodo = new Set(), tipo = 'todas' }) {
  let esc = tipo;
  const conta = (t) => linhasRelatorio(res, t, periodo).length;
  const ops = h('div', { class: 'ops', id: 'emi-ops' }, ...TIPOS_RELATORIO.map(([v, rot, sub]) => h('label', { class: 'op' + (esc === v ? ' on' : ''), 'data-tipo': v },
    h('input', { type: 'radio', name: 'emi-tipo', value: v, checked: esc === v, onchange: (e) => { esc = v; e.target.closest('.ops').querySelectorAll('.op').forEach((o) => o.classList.toggle('on', o.contains(e.target))); } }),
    h('div', null, h('b', null, rot), h('small', null, sub)), h('span', { class: 'vv2' }, `${conta(v)} nota${conta(v) === 1 ? '' : 's'}`))));
  const fechar = abrirModal('Emitir relatório de controle', [
    h('p', { class: 'small muted', style: { margin: '0 0 4px' } }, `${emp.razao} · ${compLonga(comp)}. Escolha quais notas entram no relatório.`), ops],
  [['Baixar Excel', () => { excel(emp, comp, linhasRelatorio(res, esc, periodo), esc); fechar(); }],
    ['Imprimir ou salvar PDF', () => { fechar(); pdf(emp, comp, res, linhasRelatorio(res, esc, periodo), esc); }, 'primary']]);
  return fechar;
}

function excel(emp, comp, l, tipo) {
  if (!l.length) { toast('Nenhuma nota nesta escolha.'); return; }
  baixar(gerarXlsx([{ nome: 'Notas SPED x entradas', titulo: `Notas SPED × entradas · ${emp.razao} · ${compBarra(comp)} · ${nomeTipo(tipo)}`,
    colunas: [{ titulo: 'NF', largura: 10 }, { titulo: 'Série', largura: 6 }, { titulo: 'Fornecedor', largura: 34 }, { titulo: 'CNPJ', largura: 19 }, { titulo: 'Emissão', largura: 11 }, { titulo: 'Entrada no SPED', largura: 13 },
      { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'Entrada no apura.', largura: 17 }, { titulo: 'Quem deu entrada', largura: 22 }, { titulo: 'Situação', largura: 40 }, { titulo: 'Vai para', largura: 16 }],
    linhas: l.map((x) => [milhar(x.nf), x.serie || '', x.forn || '', x.cnpj ? fmtCNPJ(x.cnpj) : '', x.emissao ? fmtData(x.emissao) : '', x.noSped ? fmtData(x.noSped) : '', x.valor ?? '', x.entrada ? fmtDataHora(x.entrada) : '', x.quem || '', x.situacao, x.vai || '']) }], 'apura.'),
  `Notas SPED x entradas ${compBarra(comp).replace('/', '-')}.xlsx`);
}

function pdf(emp, comp, res, l, tipo) {
  if (!l.length) { toast('Nenhuma nota nesta escolha.'); return; }
  const k = (t, v, s, az) => h('div', { class: 'rpk' + (az ? ' az' : '') }, h('small', null, t), h('b', null, v), s ? h('span', null, s) : null);
  const doc = h('div', { class: 'rpdoc' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '20px', marginBottom: '18px' } },
      h('div', { class: 'rpct' }, h('small', null, 'Relatório de controle'), h('h1', { style: { fontSize: '20pt' } }, 'Notas SPED × entradas'), h('p', null, `Competência ${compLonga(comp)} · ${nomeTipo(tipo)}`)),
      h('div', { class: 'rplogo' }, 'apura', h('i', null, '.'))),
    h('div', { class: 'rpemp', style: { marginBottom: '16px' } }, h('b', null, emp.razao), h('span', null, `CNPJ ${fmtCNPJ(emp.cnpj)}`)),
    h('div', { class: 'rpres3' }, k('Batem', String(res.bate.length), 'no SPED e com entrada no mês'), k('No SPED sem entrada', String(res.semEntrada.length), 'faltam dar entrada', true), k('Com entrada e fora do SPED', String(res.foraSped.length), 'faltam no SPED')),
    h('table', { class: 'rpt' }, h('thead', null, h('tr', null, h('th', null, 'NF'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Entrada no apura.'), h('th', null, 'Situação'))),
      h('tbody', null, ...l.map((x) => h('tr', null, h('td', null, milhar(x.nf)), h('td', null, x.forn || '—'), h('td', null, x.emissao ? fmtData(x.emissao) : '—'), h('td', { class: 'r' }, x.valor == null ? '—' : fmtMoeda(x.valor)),
        h('td', null, x.entrada ? fmtDataHora(x.entrada) : '—', x.quem ? h('div', { style: { color: '#6B7280', fontSize: '8pt' } }, x.quem) : null), h('td', null, x.situacao, x.vai && x.cor !== 'green' ? h('div', { style: { color: '#6B7280', fontSize: '8pt' } }, x.vai) : null))))),
    h('div', { class: 'rpnota' }, `Emitido pelo apura. em ${new Date().toLocaleString('pt-BR')}. O casamento é pelo número da nota e, para confirmar, pelo fornecedor ou pela emissão.`));
  imprimir(doc, `Notas SPED x entradas ${emp.razao} ${compBarra(comp)}`);
}

// carrega o SPED da competência (o que está aberto na tela do SPED ou o último guardado) e as escolhas salvas
async function spedDaCompetencia(S, emp) {
  const vivo = estadoSpedEmUso(emp.id, S.comp);
  if (vivo) return vivo;
  const bytes = await S.store.lerArquivo(emp.id, 'sped', S.comp).catch(() => null);
  if (!bytes) return null;
  const sp = lerSpedEfd(bytesParaTexto(bytes)); const diag = diagnostico(sp);
  const reg = (await S.store.faturas(emp.id, S.comp + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'sped');
  const est = reg?.dados?.estado || {}; const resp = est.resp || { canceladas: true, avulsas: true };
  const removidas = new Set([...(resp.canceladas ? diag.canceladas : []), ...(resp.avulsas ? diag.avulsas : [])].map((d) => d.i));
  const periodo = new Set(est.periodo || []);
  // depois de gerado o TXT, as notas do período seguinte ficam guardadas para o mês seguinte
  const transf = (await S.store.transferidas(emp.id).catch(() => [])).filter((t) => t.modulo === 'sped' && String(t.competencia_origem).slice(0, 7) === S.comp);
  if (transf.length) { const chaves = new Set(transf.map((t) => t.chave).filter(Boolean)); for (const d of sp.entradas) if (chaves.has(d.r[9])) periodo.add(d.i); }
  return { sp, removidas, periodo, mesma: resp.mesma || {} };
}

export async function viewNotasSped({ S, cabecalho, abrir }) {
  const emp = S.empresa; const raiz = h('div');
  const titulo = 'Notas SPED × entradas';
  const sub = 'Notas do SPED Fiscal da competência comparadas com as entradas do Controle de entradas';
  const base = await spedDaCompetencia(S, emp);
  if (!base) {
    raiz.replaceChildren(cabecalho(titulo, sub), h('div', { class: 'card allok', id: 'ns-sem-sped' }, h('b', null, `Nenhum SPED Fiscal importado em ${compLonga(S.comp)}.`),
      h('div', { class: 'small muted', style: { margin: '6px 0 12px' } }, 'Importe o TXT no SPED Fiscal e este relatório mostra quais notas faltam dar entrada.'),
      h('button', { class: 'btn primary', id: 'ns-abrir-sped', onclick: () => abrir('sped') }, 'Abrir o SPED Fiscal')));
    return raiz;
  }
  const semAcesso = S.nivelDepto?.(emp.meuEscritorio, 'compras') === 'nenhum';
  const entradas = semAcesso ? [] : await carregarEntradas(S.store, emp.id, S.comp).catch(() => []);
  const res = conferir({ notas: notasDoSped(base.sp, base.removidas), entradas, comp: S.comp, mesma: base.mesma });
  let aba = 'todas';
  const ABAS = [['todas', 'Todas', null], ['sem', 'Faltam dar entrada', 1], ['fora', 'Faltam no SPED', 2], ['bate', 'Batem', 3]];
  const todas = linhasRelatorio(res, 'todas', base.periodo);
  const conta = { todas: todas.length, sem: res.semEntrada.length, fora: res.foraSped.length, bate: res.bate.length };
  const tb = h('tbody'); const abas = h('div', { class: 'seg', id: 'ns-abas' });
  const desenha = () => {
    abas.replaceChildren(...ABAS.map(([k, t]) => h('button', { class: aba === k ? 'on' : '', 'data-aba': k, onclick: () => { aba = k; desenha(); } }, `${t} (${conta[k]})`)));
    const ordem = ABAS.find((x) => x[0] === aba)[2];
    const l = ordem ? todas.filter((x) => x.ordem === ordem) : todas;
    tb.replaceChildren(...l.map((x) => h('tr', null,
      h('td', { class: 'num' }, h('b', null, milhar(x.nf))), h('td', null, h('div', { class: 'pcdesc' }, x.forn || '—'), x.cnpj ? h('small', { class: 'muted', style: { display: 'block' } }, fmtCNPJ(x.cnpj)) : null),
      h('td', { class: 'num' }, x.emissao ? fmtData(x.emissao) : '—'), h('td', { class: 'r num' }, x.valor == null ? '—' : fmtMoeda(x.valor)),
      h('td', { class: 'num' }, x.entrada ? fmtDataHora(x.entrada) : '—', x.quem ? h('small', { class: 'muted', style: { display: 'block' } }, x.quem) : null),
      h('td', null, h('span', { class: 'pill ' + x.cor }, x.situacao), x.vai && x.cor !== 'green' ? h('small', { class: 'muted', style: { display: 'block', marginTop: '3px' } }, x.vai) : null))));
    if (!l.length) tb.append(h('tr', null, h('td', { colspan: 6 }, h('div', { class: 'allok', style: { padding: '22px' } }, 'Nenhuma nota nesta aba.'))));
  };
  desenha();
  const kp = (t, v, s, cls, id) => h('div', { class: 'card kpi2 ' + cls, id }, h('small', null, t), h('strong', null, v), h('small', null, s));
  raiz.replaceChildren(...[
    cabecalho(titulo, sub, [h('button', { class: 'btn ghost', id: 'ns-sped', onclick: () => abrir('sped') }, 'Abrir o SPED Fiscal'),
      h('button', { class: 'btn primary', id: 'ns-emitir', onclick: () => abrirEmissao({ emp, comp: S.comp, res, periodo: base.periodo, tipo: aba === 'sem' ? 'sem' : aba === 'todas' ? 'todas' : 'com' }) }, 'Emitir relatório')]),
    semAcesso ? h('div', { class: 'msg warn slim', id: 'ns-sem-acesso', style: { marginBottom: '14px' } }, 'Você não tem acesso ao Controle de entradas deste escritório, então as entradas não aparecem aqui. Peça ao gestor acesso à Controladoria.') : null,
    !semAcesso && !entradas.length ? h('div', { class: 'msg info slim', id: 'ns-sem-entradas', style: { marginBottom: '14px' } }, `Ninguém deu entrada em notas desta empresa em ${compLonga(S.comp)} no Controle de entradas.`) : null,
    h('div', { class: 'arqkpis nskpis', id: 'ns-kpis' }, kp('Notas no SPED', String(res.bate.length + res.semEntrada.length), 'entradas de terceiros que ficam no TXT', 'big', 'ns-k-sped'),
      kp('Batem', String(res.bate.length), 'no SPED e com entrada no mês', '', 'ns-k-bate'),
      kp('Faltam dar entrada', String(res.semEntrada.length), 'estão no SPED, sem entrada no mês', res.semEntrada.length ? 'warn' : '', 'ns-k-sem'),
      kp('Faltam no SPED', String(res.foraSped.length), 'tiveram entrada e não estão no SPED', res.foraSped.length ? 'warn' : '', 'ns-k-fora')),
    h('div', { class: 'toolbar', style: { marginBottom: '12px' } }, abas),
    h('div', { class: 'tcard' }, h('table', { class: 'tbl arqtab', id: 'ns-lista' },
      h('thead', null, h('tr', null, h('th', null, 'NF-e'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Entrada no apura.'), h('th', null, 'Situação'))), tb))].filter(Boolean));
  return raiz;
}
