// apura. — ICMS · Guias do ICMS: todas as guias de ICMS do mês num lugar só (SPED Fiscal e Fronteira), por estabelecimento e no total do grupo
import { h, icon, compLonga } from '../ui.js';
import { valoresDoMes, gruposDeEmpresas } from './impostos.js';

const brl = (v) => 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const NOMES = { 1101: 'ICMS normal (SPED Fiscal)', 1154: 'ICMS Normal Fronteira', 1106: 'ICMS ST por entradas', 1100: 'ICMS ST', 1104: 'ICMS ST (saídas)', 1155: 'ICMS Garantido', 1156: 'DIFAL' };
const ehIcms = (cod, x) => x.fonte === 'sped' || x.fonte === 'fronteira' || /^1\d{3}$/.test(cod);

export async function viewGuiasIcms({ S, cabecalho, abrirEmpresa }) {
  const emp = S.empresa; const D = S.D || {};
  const todas = S.todasEmpresas || S.empresas || [emp];
  const grupo = (gruposDeEmpresas(todas).find((g) => g.ests.some((e) => e.id === emp.id))?.ests || [emp]);
  const val = valoresDoMes(D, S.comp);
  const linhas = [];
  for (const e of grupo) {
    const m = val.get(e.id) || {};
    for (const [cod, x] of Object.entries(m)) if (ehIcms(cod, x)) linhas.push({ e, cod, ...x });
  }
  linhas.sort((a, b) => (a.e.id === emp.id ? -1 : 0) - (b.e.id === emp.id ? -1 : 0) || String(a.venc || '').localeCompare(String(b.venc || '')));
  const tot = linhas.reduce((t, l) => t + l.valor, 0), pagas = linhas.filter((l) => l.paga).reduce((t, l) => t + l.valor, 0);
  const porCod = {}; for (const l of linhas) porCod[l.cod] = (porCod[l.cod] || 0) + l.valor;
  const nomeE = (e) => (e.estabelecimento ? e.estabelecimento : e.id === emp.id ? 'Este estabelecimento' : e.razao);
  return h('div', { class: 'vin' }, cabecalho('Guias do ICMS', `${compLonga(S.comp)} · SPED Fiscal e Fronteira · ${grupo.length > 1 ? `grupo com ${grupo.length} estabelecimentos` : 'este estabelecimento'}`),
    h('div', { class: 'pckpis' },
      h('div', { class: 'card kpi2 big' }, h('small', null, 'ICMS do mês'), h('strong', { class: 'num' }, brl(tot))),
      h('div', { class: 'card kpi2' }, h('small', null, 'Pendente'), h('strong', { class: 'num' }, brl(tot - pagas))),
      h('div', { class: 'card kpi2' }, h('small', null, 'Pago'), h('strong', { class: 'num' }, brl(pagas))),
      h('div', { class: 'card kpi2' }, h('small', null, 'Guias'), h('strong', null, String(linhas.length)), h('span', { class: 'small muted' }, Object.keys(porCod).map((c) => `${c}: ${brl(porCod[c])}`).join(' · ')))),
    linhas.length ? h('div', { class: 'card pcbloco' }, h('div', { class: 'tcard' }, h('table', { class: 'tbl pctab' },
      h('colgroup', null, h('col', { style: { width: '26%' } }), h('col', { style: { width: '90px' } }), h('col'), h('col', { style: { width: '120px' } }), h('col', { style: { width: '130px' } }), h('col', { style: { width: '120px' } }), h('col', { style: { width: '90px' } })),
      h('thead', null, h('tr', null, h('th', null, 'Estabelecimento'), h('th', null, 'Receita'), h('th', null, 'Descrição'), h('th', null, 'Vencimento'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Situação'), h('th', null, ''))),
      h('tbody', null, ...linhas.map((l) => h('tr', null,
        h('td', null, h('b', null, nomeE(l.e)), h('small', { class: 'muted', style: { display: 'block' } }, String(l.e.cnpj).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'))),
        h('td', { class: 'num' }, h('b', null, l.cod)), h('td', null, l.desc || NOMES[l.cod] || 'ICMS', h('small', { class: 'muted', style: { display: 'block' } }, l.fonte === 'sped' ? 'SPED Fiscal (E116)' : 'Fronteira')),
        h('td', null, dataBR(l.venc)), h('td', { class: 'r num' }, h('b', null, brl(l.valor))),
        h('td', null, h('span', { class: 'pill ' + (l.paga ? 'green' : 'amber') }, l.paga ? 'Paga' : 'A pagar')),
        h('td', null, h('button', { class: 'lnk', onclick: () => abrirEmpresa(l.e.id, l.fonte === 'sped' ? 'sped' : 'fronteira') }, 'abrir'))))),
      h('tfoot', null, h('tr', { class: 'tot' }, h('td', null, 'Total do grupo'), h('td'), h('td'), h('td'), h('td', { class: 'r num' }, brl(tot)), h('td'), h('td'))))))
      : h('div', { class: 'vazio2' }, icon('doc', 28), h('b', null, 'Nenhuma guia de ICMS nesta competência.'), h('p', null, 'As guias aparecem aqui quando a Fronteira ou o SPED Fiscal da competência são concluídos.')));
}
