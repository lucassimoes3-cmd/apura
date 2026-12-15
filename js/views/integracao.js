// apura. — integração entre os módulos (cruzamentos) e o pacote de fechamento do mês
import { h, icon, fmtMoeda, compLonga, compBarra, fmtCNPJ, toast } from '../ui.js';
import { imprimir, ehFronteira } from './fronteira.js';
import { demonstrativo } from './modulo.js';

const reais = (c) => fmtMoeda((c || 0) / 100);
const modDe = (a) => (ehFronteira(a) ? 'fronteira' : a.dados?.modulo || a.modulo);
function ultimoDe(aps, m) { const l = aps.filter((a) => modDe(a) === m && !a.resultado?.semMovimento); return l.find((a) => a.status === 'concluida') || l[0] || null; }

/** Confere se os números dos módulos batem entre si na competência. */
export function cruzar(aps) {
  const sped = ultimoDe(aps, 'sped')?.resultado?.sped, contrib = ultimoDe(aps, 'contrib')?.resultado?.contrib, nfse = ultimoDe(aps, 'nfse')?.resultado;
  const fr = aps.filter((a) => ehFronteira(a) && a.status === 'concluida');
  const out = [];
  const dif = (a, b, tol = 0.01) => Math.abs(a - b) <= Math.max(100, Math.abs(b) * tol);
  // 1) receita de mercadorias: SPED Fiscal × SPED Contribuições
  if (sped && contrib) out.push({ id: 'receita', titulo: 'Receita: SPED Fiscal × SPED Contribuições', a: ['SPED Fiscal (saídas)', sped.receitaSaidas], b: ['Contribuições (receita)', contrib.receita + (contrib.taxa || 0)], ok: dif(sped.receitaSaidas, contrib.receita + (contrib.taxa || 0)), mods: ['sped', 'contrib'] });
  else out.push({ id: 'receita', titulo: 'Receita: SPED Fiscal × SPED Contribuições', falta: !sped ? 'sped' : 'contrib', mods: ['sped', 'contrib'] });
  // 2) ICMS fora da base do PIS/COFINS não pode passar do ICMS das saídas
  if (sped && contrib) out.push({ id: 'icms', titulo: 'ICMS excluído da base × ICMS das saídas', a: ['Excluído no PIS/COFINS', contrib.icmsExcl], b: ['Débitos de ICMS (E110)', sped.debitos], ok: contrib.icmsExcl <= sped.debitos + 100, mods: ['contrib', 'sped'], dica: 'O ICMS excluído não pode ser maior que o destacado nas saídas.' });
  // 3) crédito do garantido: Fronteira × E111 do SPED Fiscal
  if (fr.length && sped) out.push({ id: 'garantido', titulo: 'Crédito do garantido: Fronteira × E111', a: ['Fronteira (revenda)', sped.garantidoDisponivel ?? 0], b: ['SPED Fiscal (E111 PB020012)', sped.garantido || 0], ok: dif(sped.garantidoDisponivel ?? 0, sped.garantido || 0) || sped.garantidoRecusado, mods: ['fronteira', 'sped'], dica: sped.garantidoRecusado ? 'Você escolheu não utilizar o crédito.' : '' });
  else if (fr.length) out.push({ id: 'garantido', titulo: 'Crédito do garantido: Fronteira × E111', falta: 'sped', mods: ['fronteira', 'sped'] });
  // 4) serviços: NFS-e prestadas × receita de serviços
  if (nfse && contrib && (nfse.valorPrestadas || 0) > 0) out.push({ id: 'servicos', titulo: 'Serviços: NFS-e × SPED Contribuições', a: ['NFS-e prestadas', Math.round((nfse.valorPrestadas || 0) * 100)], b: ['Receita de serviços (bloco A)', contrib.servicos || 0], ok: dif(Math.round((nfse.valorPrestadas || 0) * 100), contrib.servicos || 0), mods: ['nfse', 'contrib'] });
  return out;
}

export async function cardCruzamentos({ S, emp, comp, abrir }) {
  const aps = await S.store.apuracoes(emp.id, comp + '-01').catch(() => []);
  const l = cruzar(aps);
  const NM = { sped: 'SPED Fiscal', contrib: 'SPED Contribuições', fronteira: 'Fronteira', nfse: 'NFS-e' };
  const feitos = l.filter((x) => !x.falta); const ok = feitos.filter((x) => x.ok).length;
  return h('div', { class: 'card cruz' },
    h('div', { class: 'ch2' }, h('h3', null, icon('link', 16), ' Integração entre os módulos'), feitos.length ? h('span', { class: 'pill ' + (ok === feitos.length ? 'green' : 'amber') }, `${ok} de ${feitos.length} conferem`) : h('span', { class: 'pill gray' }, 'Aguardando os módulos')),
    ...l.map((x, i) => h('div', { class: 'cz ' + (x.falta ? 'falta' : x.ok ? 'ok' : 'dif'), style: { animationDelay: (i * 70) + 'ms' } },
      h('span', { class: 'czi' }, x.falta ? '…' : x.ok ? '✓' : '!'),
      h('div', { class: 'czt' }, h('b', null, x.titulo),
        x.falta ? h('small', null, `Falta concluir o ${NM[x.falta]} desta competência.`) : h('small', null, `${x.a[0]}: ${reais(x.a[1])} · ${x.b[0]}: ${reais(x.b[1])}${!x.ok ? ` · diferença de ${reais(Math.abs(x.a[1] - x.b[1]))}` : ''}${x.dica ? ' · ' + x.dica : ''}`)),
      x.falta ? h('a', { class: 'small', onclick: () => abrir(x.falta) }, 'Abrir ' + NM[x.falta]) : !x.ok ? h('a', { class: 'small', onclick: () => abrir(x.mods[0]) }, 'Conferir') : null)));
}

/** PDF único do mês: capa, resumo e o demonstrativo de cada módulo concluído. */
export async function pacoteFechamento({ S, emp, comp, itens = [] }) {
  const aps = await S.store.apuracoes(emp.id, comp + '-01').catch(() => []);
  const ordem = ['fronteira', 'sped', 'contrib', 'auditoria', 'nfse'];
  const NM = { sped: 'SPED Fiscal', contrib: 'SPED Contribuições', fronteira: 'Fronteira', nfse: 'NFS-e', auditoria: 'Auditoria' };
  const secs = [];
  for (const m of ordem) {
    const lista = aps.filter((a) => modDe(a) === m && a.status === 'concluida' && !a.resultado?.semMovimento);
    for (const a of (m === 'fronteira' ? lista : lista.slice(0, 1))) {
      const reg = a.resultado?.demo ? a : { ...a, resultado: { ...a.resultado, demo: demoFronteira(a) } };
      if (!reg.resultado.demo) continue;
      secs.push(h('section', { class: 'pk-sec' }, demonstrativo({ emp, comp, modulo: NM[m], reg })));
    }
  }
  // auditorias da competência
  const auds = await S.store.auditorias(emp.id).catch(() => []);
  const au = auds.find((x) => String(x.competencia).slice(0, 7) === comp);
  if (au) secs.push(h('section', { class: 'pk-sec' }, demonstrativo({ emp, comp, modulo: 'Auditoria', reg: { status: 'concluida', atualizado_em: au.criado_em, resultado: { demo: { titulo: 'Auditoria', kpis: [{ rotulo: 'Nota de saúde', valor: au.resumo?.nota ?? 0, tipo: 'num', destaque: true }, { rotulo: 'Erros', valor: au.resumo?.erros ?? 0, tipo: 'num' }, { rotulo: 'Atenção', valor: au.resumo?.atencao ?? 0, tipo: 'num' }, { rotulo: 'Impacto estimado', valor: Math.round((au.resumo?.impacto || 0) * 100) }] } } } })));
  const cruz = cruzar(aps).filter((x) => !x.falta);
  const capa = h('section', { class: 'pk-capa' },
    h('div', { class: 'pk-logo', html: document.querySelector('.logo-vivo')?.outerHTML || '<b>apura.</b>' }),
    h('h1', null, 'Pacote de fechamento'), h('h2', null, compLonga(comp)),
    h('p', null, emp.razao), h('p', { class: 'muted' }, `CNPJ ${fmtCNPJ(emp.cnpj)} · ${emp.regime || ''}`),
    h('div', { class: 'pk-res' }, ...itens.map((x) => h('div', null, h('span', null, x.ok ? '✓' : '○'), ' ', x.nome, x.semMov ? ' · sem movimento' : x.ok ? ' · concluído' : ' · pendente'))),
    cruz.length ? h('div', { class: 'pk-cruz' }, h('b', null, 'Integração entre os módulos'), ...cruz.map((x) => h('div', null, (x.ok ? '✓ ' : '! ') + x.titulo))) : null,
    h('small', null, 'Gerado pelo apura. em ' + new Date().toLocaleString('pt-BR')));
  if (!secs.length) toast('Nenhum módulo concluído nesta competência: o pacote será gerado apenas com a capa.');
  imprimir(h('div', { class: 'pacote' }, capa, ...secs), `Pacote de fechamento ${compBarra(comp)} - ${emp.razao}`);
}

// faturas do Fronteira concluídas antes da 1.8.0 não têm "demo": monta a partir do resultado
export function demoFronteira(a) {
  const r = a.resultado || {}; const rec = r.receitas || {};
  const tot = (k) => Object.values(rec).reduce((t, x) => t + (Number(x[k]) || 0), 0);
  const cob = Math.round(tot('cobrado') * 100), dev = Math.round(tot('devido') * 100);
  const cont = Math.round(Object.values(rec).reduce((t, x) => t + (x.contestavel != null ? Number(x.contestavel) || 0 : Math.max(0, (Number(x.cobrado) || 0) - (Number(x.devido) || 0))), 0) * 100);
  if (!cob && !dev) return null;
  return { titulo: 'Fronteira', kpis: [{ rotulo: 'A contestar', valor: cont, destaque: true }, { rotulo: 'Cobrado pela SEFAZ', valor: cob }, { rotulo: 'Devido pelo cálculo', valor: dev }, { rotulo: 'Notas', valor: r.notas || a.dados?.notas?.length || 0, tipo: 'num' }],
    grafico: { titulo: 'Cobrado × devido por receita', itens: Object.entries(rec).flatMap(([k, x]) => [{ rotulo: k + ' cobrado', valor: Math.round((x.cobrado || 0) * 100), cor: '#B5C0D0' }, { rotulo: k + ' devido', valor: Math.round((x.devido || 0) * 100) }]) } };
}
