// apura. — Faturamento no app do cliente (e o mesmo resumo no escritório): mês, 12 meses, régua do Simples ou do MEI,
// alertas de troca de faixa e as notas emitidas antes do apura. (histórico) com PDF e XML.
import { h, icon, toast } from '../ui.js';
import { resumoFaturamento, nomeMes, brl, pct, gunzipB64 } from '../fiscal/faturamento.js';
import { danfseOficial } from '../fiscal/danfseOficial.js';
import { imprimirSozinho } from './clienteServicos.js';

const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const FONTE = { apurado: 'apurado pelo escritório', notas: 'pelas notas emitidas', informado: 'informado pelo escritório', vazio: 'sem notas' };

// régua: uma barra com o ponto de hoje
function regua(pctV, de, ate, rotuloFim) {
  const p = Math.max(0, Math.min(1, pctV));
  return h('div', { class: 'fat-regua' },
    h('div', { class: 'fat-barra' }, h('i', { style: { width: (p * 100).toFixed(1) + '%' }, class: p >= 0.9 ? 'alto' : p >= 0.75 ? 'medio' : '' })),
    h('div', { class: 'fat-rr' }, h('small', null, de), h('small', null, ate + (rotuloFim ? ' · ' + rotuloFim : ''))));
}

/** cartões do faturamento (app do cliente e página da empresa no escritório) */
export function cartoesFaturamento(dados, { escritorio = false } = {}) {
  const R = resumoFaturamento(dados);
  const maior = Math.max(1, ...R.meses.map((m) => m.valor));
  const cards = [];
  cards.push(h('div', { class: 'ca-card fat-mes', id: 'fat-mes' },
    h('small', null, `Faturamento de ${nomeMes(R.comp)}`), h('strong', null, brl(R.mes.valor)),
    h('span', { class: 'fat-fonte' }, R.mes.notas ? `${R.mes.notas} nota${R.mes.notas > 1 ? 's' : ''} · ${FONTE[R.mes.fonte]}` : FONTE[R.mes.fonte])));
  for (const a of R.alertas) cards.push(h('div', { class: 'fat-alerta ' + a.nivel }, icon('alerta', 16), h('span', null, a.texto)));
  if (R.mei && R.reguaMei) {
    const g = R.reguaMei;
    cards.push(h('div', { class: 'ca-card fat-card', id: 'fat-mei' }, h('b', null, 'Limite do MEI neste ano'),
      h('div', { class: 'fat-lin' }, h('span', null, 'Faturado no ano'), h('b', null, brl(g.usado))),
      regua(g.usado / g.limite, 'R$ 0', brl(g.limite)),
      h('p', { class: 'fat-txt' }, g.falta > 0 ? `Faltam ${brl(g.falta)} para o limite do MEI.` : `O limite do MEI foi passado em ${brl(g.usado - g.limite)}.`),
      h('p', { class: 'fat-mut' }, `Até ${brl(g.excesso20)} (20% acima), a empresa sai do MEI só em janeiro do ano que vem. Acima disso, o desenquadramento volta a janeiro deste ano.`)));
  } else if (R.simples) {
    const s = R.simples;
    cards.push(h('div', { class: 'ca-card fat-card', id: 'fat-simples' }, h('b', null, 'Simples Nacional'),
      h('div', { class: 'fat-lin' }, h('span', null, 'Últimos 12 meses (com este mês)'), h('b', null, brl(s.prox12))),
      regua(s.pct, brl(s.inicioFaixa), brl(s.teto), `${s.faixa}ª faixa`),
      h('div', { class: 'fat-lin' }, h('span', null, 'Alíquota efetiva aproximada hoje'), h('b', null, pct(s.efetiva))),
      s.faixaProx !== s.faixa ? h('div', { class: 'fat-lin' }, h('span', null, 'No mês que vem'), h('b', { class: 'fat-sobe' }, pct(s.efetivaProx))) : null,
      h('p', { class: 'fat-txt' }, s.faixaProx > s.faixa ? `A empresa entra na ${s.faixaProx}ª faixa no mês que vem.` : `Faltam ${brl(s.falta)} para a próxima faixa.`),
      h('p', { class: 'fat-mut' }, `${s.nomeAnexo}${s.proporcional ? ' · empresa com menos de 12 meses: valor proporcional' : ''}. Estimativa pelo faturamento; o valor oficial é o do DAS${escritorio ? '' : ' que o escritório envia'}.`)));
  }
  cards.push(h('div', { class: 'ca-card fat-card', id: 'fat-meses' }, h('b', null, 'Mês a mês'),
    h('div', { class: 'fat-meses' }, ...R.meses.slice().reverse().map((m) => h('div', { class: 'fat-m' + (m.comp === R.comp ? ' atual' : '') },
      h('span', null, nomeMes(m.comp, true)), h('span', { class: 'fat-mb' }, h('i', { style: { width: (m.valor / maior * 100).toFixed(1) + '%' } })), h('b', null, m.valor ? brl(m.valor) : '—'))))));
  return { R, cards };
}

/** folha "Faturamento" do app do cliente */
export function telaFaturamento(ctx, { simulador } = {}) {
  const box = h('div', { class: 'ca-form fat' }, h('small', { class: 'ca-mut' }, 'Carregando…'));
  ctx.api?.faturamento?.().then((dados) => {
    const { cards } = cartoesFaturamento(dados);
    box.replaceChildren(...cards, simulador ? h('button', { type: 'button', class: 'ca-bt', id: 'fat-simular', onclick: simulador }, icon('chart', 15), ' Simular outro valor') : null);
  }).catch((e) => box.replaceChildren(h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, e.message))));
  if (!ctx.api?.faturamento) box.replaceChildren(h('div', { class: 'ca-vazio' }, icon('chart', 22), h('p', null, 'Na prévia o faturamento aparece com os dados do cliente.')));
  return box;
}

// XML de uma nota do histórico (guardado comprimido no banco ou como arquivo)
export async function xmlDaNota(r, baixarArquivo) {
  if (r?.xml_gz) return gunzipB64(r.xml_gz);
  if (r?.xml_path && baixarArquivo) return baixarArquivo(r.xml_path);
  throw new Error('O XML desta nota não está guardado.');
}

/** notas emitidas antes do apura. (captura e importadas): lista com PDF e XML, abaixo das notas do app */
export function historicoNotas(ctx) {
  const box = h('div', { class: 'ca-nhist', id: 'ca-nhist' });
  if (!ctx.api?.faturamento) return box;
  ctx.api.faturamento().then((dados) => {
    const l = (dados.notas || []).filter((n) => !n.item_id);
    if (!l.length) return;
    box.closest('.ca-fcorpo')?.querySelector(':scope > div > .ca-vazio, :scope > .ca-vazio')?.remove();
    const pdf = async (n, b) => { b.disabled = true; try { const x = await ctx.api.nfseXml(n.chave); imprimirSozinho(await danfseOficial(x), `NFS-e ${n.numero || ''}`); } catch (e) { toast(e.message); } b.disabled = false; };
    const xml = async (n, b) => { b.disabled = true; try { const x = await ctx.api.nfseXml(n.chave); const a = h('a', { href: URL.createObjectURL(new Blob([x], { type: 'application/xml' })), download: `NFSe ${n.numero || n.chave}.xml` }); document.body.appendChild(a); a.click(); a.remove(); } catch (e) { toast(e.message); } b.disabled = false; };
    box.replaceChildren(h('div', { class: 'ca-sec' }, `Notas emitidas antes (${l.length})`),
      ...l.map((n) => h('div', { class: 'ca-card ca-nota ca-nota-h' },
        h('div', { class: 'ca-notab' }, h('span', { class: 'ca-notat' }, h('b', null, `Nº ${n.numero || '—'}`), n.situacao === 'cancelada' ? h('span', { class: 'ca-pill venc' }, 'Cancelada') : null),
          h('span', { class: 'ca-notaq' }, n.tomador_nome || (n.tomador_doc ? `Tomador ${n.tomador_doc}` : 'Tomador')),
          h('span', { class: 'ca-notav' }, h('b', null, brl(n.valor)), h('small', { class: 'ca-mut' }, dmy(n.emissao)))),
        n.tem_xml ? h('div', { class: 'ca-bts' }, h('button', { type: 'button', class: 'ca-bt', onclick: (e) => pdf(n, e.currentTarget) }, icon('nfse', 14), ' PDF'), h('button', { type: 'button', class: 'ca-bt', onclick: (e) => xml(n, e.currentTarget) }, icon('baixar', 14), ' XML')) : null)));
  }).catch(() => {});
  return box;
}
