// apura. — integração entre os módulos (cruzamentos) e o pacote de fechamento do mês
import { h, icon, fmtMoeda, compLonga, compBarra, fmtCNPJ, toast } from '../ui.js';
import { imprimir, ehFronteira } from './fronteira.js';
import { demonstrativo } from './modulo.js';

const reais = (c) => fmtMoeda((c || 0) / 100);
const modDe = (a) => (ehFronteira(a) ? 'fronteira' : a.dados?.modulo || a.modulo);
function ultimoDe(aps, m) { const l = aps.filter((a) => modDe(a) === m && !a.resultado?.semMovimento); return l.find((a) => a.status === 'concluida') || l[0] || null; }

/** Confere se os números dos módulos batem entre si na competência. */
export function cruzar(aps, { filial = false } = {}) {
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
  // filial: o EFD-Contribuições é da matriz (vale para o CNPJ inteiro); aqui não se cruza com ele
  return filial ? out.filter((x) => !(x.mods || []).includes('contrib') && !['receita', 'icms', 'servicos'].includes(x.id)) : out;
}

export async function cardCruzamentos({ S, emp, comp, abrir }) {
  const aps = await S.store.apuracoes(emp.id, comp + '-01').catch(() => []);
  const filial = emp.perfil_fiscal?.estab ? emp.perfil_fiscal.estab === 'filial' : String(emp.cnpj || '').slice(8, 12) !== '0001';
  const l = cruzar(aps, { filial });
  if (!l.length) return h('div', { class: 'hide' });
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
      const reg = m === 'fronteira' ? { ...a, resultado: { ...a.resultado, demo: demoFronteira(a) || a.resultado?.demo } } : a.resultado?.demo ? a : { ...a, resultado: { ...a.resultado, demo: demoFronteira(a) } };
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

// demonstrativo da Fronteira: cobrado, devido (pedido), resultado da revisão e valor final a pagar
export function demoFronteira(a) {
  const r = a.resultado || {}; const rec = r.receitas || {};
  const L = Object.entries(rec);
  const c2 = (v) => Math.round((Number(v) || 0) * 100);
  const contDe = (x) => (x.contestavel != null ? Number(x.contestavel) || 0 : Math.max(0, (Number(x.cobrado) || 0) - (Number(x.devido) || 0)));
  const respondida = (x) => x.revisao && x.revisao.status !== 'enviada' && x.revisao.valor_final != null;
  const finalDe = (x) => (respondida(x) ? (Number(x.cobrado) || 0) - Number(x.revisao.valor_final) : x.guia || x.cobrado ? (Number(x.cobrado) || 0) - contDe(x) : Number(x.devido) || 0);
  const tot = (f) => L.reduce((t, [, x]) => t + f(x), 0);
  const cob = c2(tot((x) => x.cobrado)), dev = c2(tot((x) => x.devido)), cont = c2(tot(contDe));
  if (!cob && !dev) return null;
  const algumaResp = L.some(([, x]) => respondida(x)); const aguardando = L.some(([, x]) => x.revisao?.status === 'enviada');
  const fin = c2(tot(finalDe)), reconh = c2(tot((x) => (respondida(x) ? Number(x.revisao.valor_final) : 0)));
  const nNotas = r.notas || a.dados?.notas?.length || 0;
  const ROT = { deferida: 'Deferida', parcial: 'Deferida em parte', indeferida: 'Indeferida' };
  const kpis = algumaResp
    ? [{ rotulo: 'Cobrado pela SEFAZ', valor: cob, sub: 'valor inicial da fatura' }, { rotulo: 'Devido pelo cálculo', valor: dev, sub: 'valor pedido na revisão' },
      { rotulo: 'Reconhecido na revisão', valor: reconh, sub: `de ${(cont / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} contestados` }, { rotulo: 'A pagar (final)', valor: fin, destaque: true, sub: L.map(([k, x]) => respondida(x) ? `${k}: ${ROT[x.revisao.status] || ''}` : '').filter(Boolean).join(' · ') }]
    : [{ rotulo: 'Cobrado pela SEFAZ', valor: cob, sub: 'valor inicial da fatura' }, { rotulo: 'Devido pelo cálculo', valor: dev, sub: aguardando ? 'valor pedido na revisão' : '' },
      { rotulo: 'A contestar', valor: cont, destaque: !aguardando, sub: aguardando ? 'aguardando resposta da SEFAZ' : '' }, aguardando ? { rotulo: 'A pagar (se deferida)', valor: c2(tot((x) => (Number(x.cobrado) || 0) - contDe(x))), destaque: true, sub: 'até a resposta da SEFAZ' } : { rotulo: 'Notas', valor: nNotas, tipo: 'num' }];
  const graf = L.flatMap(([k, x]) => [{ rotulo: k + ' cobrado', valor: c2(x.cobrado), cor: '#B5C0D0' }, { rotulo: k + ' devido (pedido)', valor: c2(x.devido) },
    ...(respondida(x) ? [{ rotulo: k + ' final a pagar', valor: c2(finalDe(x)), cor: '#E0A12B' }] : [])]);
  const quando = a.atualizado_em || a.criado_em;
  const eventos = [{ texto: `Fatura conferida e concluída${nNotas ? ` (${nNotas} notas)` : ''}`, quando: L.map(([k, x]) => x.quando || a.dados?.concluidos?.[k]?.quando).filter(Boolean).sort()[0] || quando }];
  const fm = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const decisoes = [];
  for (const [k, x] of L) {
    const rv = x.revisao; if (!rv) continue;
    eventos.push({ texto: `Revisão da receita ${k} enviada à SEFAZ${rv.protocolo ? ' · protocolo ' + rv.protocolo : ''} · pedido ${fm(rv.valor ?? contDe(x))}`, quando: rv.enviada_em || null });
    if (respondida(x)) eventos.push({ texto: `Resposta da SEFAZ: ${ROT[rv.status] || rv.status} · reconhecido ${fm(rv.valor_final)} · a pagar ${fm(finalDe(x))}`, quando: rv.respondida_em || null });
    const pn = rv.porNota || [];
    for (const n of pn.filter((n) => n.resultado === 'indeferida')) decisoes.push({ texto: `NF ${n.numero} · ${n.emit || ''} — indeferida`, base: `pedido ${fm(n.pedido)} não reconhecido (volta para a guia)` });
    for (const n of pn.filter((n) => n.resultado === 'alterado')) {
      const dif = Math.round(((n.pedido || 0) - (n.reconhecido || 0)) * 100) / 100;
      decisoes.push({ texto: `NF ${n.numero} · ${n.emit || ''} — valor alterado pelo auditor para ${fm(n.valorAuditor)}`, base: (n.reconhecido || 0) < 0 ? `auditor aumentou a cobrança em ${fm(-n.reconhecido)}; pedido de ${fm(n.pedido)} não reconhecido` : `reconhecido ${fm(n.reconhecido)} de ${fm(n.pedido)} pedidos (${fm(dif)} voltam para a guia)` });
    }
    const def = pn.filter((n) => n.resultado === 'deferida');
    if (def.length) decisoes.push({ texto: `${def.length} nota(s) deferida(s)`, base: `reconhecido ${fm(def.reduce((t, n) => t + (n.pedido || 0), 0))}` });
  }
  return { titulo: 'Fronteira', kpis, grafico: { titulo: algumaResp ? 'Cobrado × pedido × final por receita' : 'Cobrado × devido por receita', itens: graf }, eventos: eventos.filter((e) => e.quando), decisoes, decisoesTitulo: 'Resultado da revisão' };
}
