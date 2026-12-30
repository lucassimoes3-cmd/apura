// apura. — entrada dos módulos (cartões por competência) e Demonstrativo do que foi feito.
// Cada módulo grava em apuracoes.resultado.demo:
//   { titulo, kpis:[{rotulo, valor (centavos|número|texto), tipo:'moeda'|'num'|'txt', destaque}], antesDepois:[{rotulo, antes, depois, tipo}],
//     grafico:{titulo, itens:[{rotulo, valor}]}, eventos:[{quando, quem, texto}], decisoes:[{texto, base}], achados:{erro, atencao, ok} }
import { h, icon, fmtMoeda, fmtDataHora, compLonga, compLabel, compBarra, toast, confirmar } from '../ui.js';
import { imprimir, abrirModal } from './fronteira.js';

const fmt = (x, tipo = 'moeda') => (x === null || x === undefined || x === '' ? '—' : typeof x === 'string' ? x : tipo === 'moeda' ? fmtMoeda(x / 100) : tipo === 'num' ? Number(x).toLocaleString('pt-BR') : String(x));
// número que sobe contando (respeita quem prefere sem movimento)
export function contar(el, alvo, tipo = 'moeda', ms = 900) {
  if (typeof alvo !== 'number' || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(alvo, tipo); return el; }
  const t0 = performance.now(); const passo = (t) => { const p = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(tipo === 'num' ? Math.round(alvo * e) : Math.round(alvo * e), tipo); if (p < 1) requestAnimationFrame(passo); };
  requestAnimationFrame(passo); return el;
}
function mini(valores, cor = 'var(--blue)') { // mini-gráfico de linha (últimos meses)
  const vs = valores.filter((x) => typeof x === 'number'); if (vs.length < 2) return h('span');
  const max = Math.max(...vs), min = Math.min(...vs), w = 96, hh = 28;
  const pts = vs.map((x, i) => `${(i / (vs.length - 1)) * w},${hh - ((x - min) / (max - min || 1)) * (hh - 4) - 2}`).join(' ');
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${hh}`); s.setAttribute('class', 'spark');
  s.innerHTML = `<polyline points="${pts}" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`; return s;
}
export function barras(itens, { tipo = 'moeda', abrir = null } = {}) {
  const max = Math.max(1, ...itens.map((x) => Math.abs(x.valor || 0)));
  return h('div', { class: 'dbar' }, ...itens.map((x, i) => h('div', { class: 'dbl' + (abrir?.(x) ? ' clic' : ''), ...(abrir?.(x) ? { role: 'button', tabindex: 0, title: 'Ver as notas e os itens', onclick: () => abrir(x)(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(x)(); } } } : {}) }, h('span', { class: 'dbr' }, x.rotulo),
    h('span', { class: 'dbt' }, h('i', { style: { width: (Math.abs(x.valor || 0) / max * 100).toFixed(1) + '%', animationDelay: (i * 60) + 'ms', background: x.cor || '' } })), h('b', null, fmt(x.valor, tipo)))));
}

/** Entrada do módulo: cartões por competência (o que já foi feito) + começar uma nova. */
export async function landingModulo({ alerta, S, modulo, titulo, sub, cabecalho, novo, abrir, vazio, acoesExtra = [], sempreNovo = false, rotuloNovo, cardsExtra = [], excluir = null }) {
  const emp = S.empresa;
  const regs = await S.store.modulosFeitos(emp.id, modulo).catch(() => []);
  // uma por competência: a concluída ganha do rascunho
  const porComp = new Map();
  for (const r of regs) { const c = String(r.competencia).slice(0, 7); const at = porComp.get(c); if (!at || (r.status === 'concluida' && at.status !== 'concluida')) porComp.set(c, r); }
  const lista = [...porComp.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const serie = lista.slice(0, 6).reverse().map(([, r]) => r.resultado?.demo?.kpis?.find((k) => k.destaque)?.valor);
  const atual = porComp.get(S.comp);
  // um botão só para cada coisa: sem competência começada, quem começa é o cartão "Começar" (o topo não repete)
  const acoes = [sempreNovo ? h('button', { class: 'btn primary sm', onclick: novo }, rotuloNovo || '+ Novo') : atual ? h('button', { class: 'btn primary sm', onclick: () => abrir(atual, { continuar: true }) }, atual.status === 'concluida' ? 'Abrir ' + compLabel(S.comp) : 'Continuar ' + compLabel(S.comp)) : null, ...acoesExtra];
  const cards = lista.map(([c, r], i) => {
    const d = r.resultado?.demo || {}; const k = (d.kpis || []).slice(0, 2);
    const ok = r.status === 'concluida';
    return h('button', { class: 'mcard', type: 'button', style: { animationDelay: (i * 50) + 'ms' }, onclick: () => abrir(r) },
      h('div', { class: 'mch' }, h('b', null, compLonga(c)), ((al) => h('span', { class: 'pill ' + (al ? 'red' : ok ? 'green' : 'amber') }, al || (ok ? 'Concluído' : 'Em andamento')))(alerta?.(r))),
      ...k.map((x) => h('div', { class: 'mck' }, h('small', null, x.rotulo), h('strong', null, fmt(x.valor, x.tipo)))),
      h('div', { class: 'mcf' }, h('small', null, r.atualizado_em ? 'Atualizado ' + fmtDataHora(r.atualizado_em) : ''), i === 0 ? mini(serie) : null),
      excluir ? h('span', { class: 'mcx', role: 'button', tabindex: '0', id: 'mcx-' + c, title: `Excluir ${compLonga(c)}`, 'aria-label': `Excluir ${compLonga(c)}`, onclick: (e) => { e.stopPropagation(); excluir(c); }, onkeydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); excluir(c); } } }, icon('lixo', 14), h('span', null, 'Excluir')) : null);
  });
  const novoCard = atual && !sempreNovo ? null : h('button', { class: 'mcard novo', type: 'button', onclick: novo }, h('span', { class: 'mplus' }, '+'), h('b', null, rotuloNovo || ('Começar ' + compLonga(S.comp))), h('small', null, 'Nova competência'));
  return h('div', { class: 'vin' }, cabecalho(titulo, sub, acoes),
    lista.length || novoCard || cardsExtra.length ? h('div', { class: 'mgrid' }, ...(novoCard ? [novoCard] : []), ...cardsExtra, ...cards) : null,
    !lista.length ? h('div', { class: 'vazio2' }, icon('doc', 28), h('b', null, vazio || 'Nada feito ainda neste módulo.'), h('p', null, 'Quando você terminar uma competência, ela aparece aqui como um demonstrativo.')) : null);
}

/** Demonstrativo: a página do que foi feito na competência. */
export function demonstrativo({ emp, comp, modulo, reg, voltar, continuar, refazer, arquivos = [], extra = [], alerta, antes = [], pdf = null, excluir = null }) {
  const d = reg?.resultado?.demo || {}; const ok = reg?.status === 'concluida' && !alerta;
  const kp = (d.kpis || []).map((k, i) => { const s = h('strong'); contar(s, k.valor, k.tipo || 'moeda'); return h('div', { class: 'dk' + (k.destaque ? ' destaque' : ''), style: { animationDelay: (i * 70) + 'ms' } }, h('small', null, k.rotulo), s, k.sub ? h('em', null, k.sub) : null); });
  const ad = (d.antesDepois || []).length ? h('div', { class: 'dcard' }, h('h4', null, 'Antes × depois'), h('table', { class: 'dad' }, h('tbody', null, ...d.antesDepois.map((x) => h('tr', null, h('td', null, x.rotulo), h('td', { class: 'ant' }, fmt(x.antes, x.tipo || 'moeda')), h('td', { class: 'seta' }, '→'), h('td', { class: 'dep' }, fmt(x.depois, x.tipo || 'moeda'))))))) : null;
  const det = d.grafico?.detalhes || null;
  const gr = d.grafico?.itens?.length ? h('div', { class: 'dcard' }, h('h4', null, d.grafico.titulo || 'Composição', det ? h('small', { class: 'muted dclic' }, ' · clique para ver as notas') : null),
    barras(d.grafico.itens, { tipo: d.grafico.tipo || 'moeda', abrir: det ? (x) => (det[x.rotulo] ? () => detalheClasse(x.rotulo, x.valor, det[x.rotulo]) : null) : null })) : null;
  const detPdf = det ? detalheParaPdf(d.grafico.itens, det) : null;
  const ev = (d.eventos || []).length ? h('div', { class: 'dcard' }, h('h4', null, 'Linha do tempo'), h('ol', { class: 'dtl' }, ...d.eventos.map((e, i) => h('li', { style: { animationDelay: (i * 80) + 'ms' } }, h('i'), h('span', null, e.texto), h('small', null, [e.quem, e.quando ? (/^\d{4}-\d{2}-\d{2}$/.test(e.quando) ? e.quando.split('-').reverse().join('/') : fmtDataHora(e.quando)) : ''].filter(Boolean).join(' · ')))))) : null;
  const de = (d.decisoes || []).length ? h('div', { class: 'dcard' }, h('h4', null, d.decisoesTitulo || 'Decisões tomadas'), h('ul', { class: 'ddec' }, ...d.decisoes.map((x) => h('li', null, h('span', null, x.texto), x.base ? h('small', null, x.base) : null)))) : null;
  const arq = arquivos.length ? h('div', { class: 'dcard' }, h('h4', null, 'Arquivos'), h('div', { class: 'dfiles' }, ...arquivos.map(([nome, fn]) => h('button', { class: 'btn ghost sm', onclick: fn }, icon('doc', 14), nome)))) : null;
  const pagina = h('div', { class: 'demo-pg' },
    alerta ? h('div', { class: 'msg warn', id: 'demo-alerta', style: { display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'space-between' } }, h('div', null, h('b', null, alerta.titulo + '. '), alerta.texto), alerta.acao ? h('button', { class: 'btn primary sm', onclick: alerta.acao[1] }, alerta.acao[0]) : null) : null,
    h('div', { class: 'dhero' + (ok ? ' ok' : '') },
      h('div', null, h('small', null, `${d.titulo || modulo} · ${compLonga(comp)}`), h('h2', null, emp.razao), h('span', { class: 'pill ' + (alerta ? 'red' : ok ? 'green' : 'amber') }, alerta ? alerta.titulo : ok ? `Concluído${(reg?.dados?.validacao?.quando || reg?.atualizado_em) ? ' em ' + new Date(reg.dados?.validacao?.quando || reg.atualizado_em).toLocaleDateString('pt-BR') : ''}` : 'Em andamento')),
      h('div', { class: 'dacts' }, continuar ? h('button', { class: 'btn primary sm', onclick: continuar }, ok ? 'Abrir de novo' : 'Continuar') : null, refazer ? h('button', { class: 'btn ghost sm', onclick: refazer }, 'Refazer') : null,
        h('button', { class: 'btn ghost sm', onclick: () => (pdf ? pdf() : imprimir(pagina.cloneNode(true), `Demonstrativo ${d.titulo || modulo} ${compBarra(comp)} - ${emp.razao}`)) }, icon('doc', 14), 'Demonstrativo em PDF'),
        voltar ? h('button', { class: 'btn ghost sm', onclick: voltar }, '← Competências') : null,
        excluir ? h('button', { class: 'btn ghost sm dexcl', id: 'btn-excluir-comp', onclick: excluir }, 'Excluir competência') : null)),
    kp.length ? h('div', { class: 'dkpis' }, ...kp) : null,
    ...antes,
    h('div', { class: 'dgrid2' }, ad, gr, de, ev, arq, ...extra), detPdf);
  return pagina;
}
// evento padrão para a linha do tempo
export const evento = (texto, quem) => ({ texto, quem: quem || '', quando: new Date().toISOString() });
export function avisoSalvo() { toast('Salvo automaticamente.'); }
// cartão "Consertar erros" (SPED Fiscal e Contribuições)
export const cardConsertar = (abrir) => h('button', { class: 'mcard conserto', type: 'button', id: 'card-consertar', onclick: abrir }, h('span', { class: 'mplus' }, icon('fix', 18)), h('b', null, 'Consertar erros'), h('small', null, 'Importe o TXT e o relatório de erros do PVA. Revise as correções propostas e gere o TXT corrigido.'));

// excluir a competência inteira de um módulo (para refazer do zero): apurações (rascunho e concluída) e guias lançadas
export async function excluirCompetencia({ S, emp, comp, chave, nome, limpar, depois }) {
  const regs = (await S.store.modulosFeitos(emp.id, chave).catch(() => [])).filter((r) => String(r.competencia).slice(0, 7) === comp);
  const guias = (await S.store.guias(emp.id).catch(() => [])).filter((g) => g.modulo === chave && String(g.competencia).slice(0, 7) === comp);
  const pagas = guias.filter((g) => g.status === 'concluida').length;
  if (!(await confirmar({ titulo: `Excluir ${compLonga(comp).toUpperCase()}?`, perigo: true, ok: `Excluir ${compLonga(comp)}`,
    texto: `Vai apagar tudo desta competência no ${nome}: a apuração, o demonstrativo, as escolhas feitas e ${guias.length ? `as ${guias.length} guia(s) lançada(s)${pagas ? ` (${pagas} marcada(s) como paga)` : ''}` : 'as guias lançadas'}. Para refazer, você começa do zero. Não dá para desfazer.` }))) return false;
  try {
    for (const g of guias) await S.store.excluirGuia(g.id);
    for (const r of regs) await S.store.excluirApuracao(r.id);
    await S.store.registrar?.(emp.id, chave, 'Competência excluída', { texto: `${nome} · ${compLonga(comp)} · ${regs.length} apuração(ões) e ${guias.length} guia(s)` });
    limpar?.();
    toast(`${nome} de ${compLonga(comp)} excluído. Pode recomeçar.`);
    await depois?.();
    return true;
  } catch (e) { toast('Não foi possível excluir: ' + e.message); return false; }
}

// ---------------------------------------------------------------- detalhe de uma classificação (notas e itens)
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const nomeNota = (n) => `${n.n}${n.s && n.s !== '0' && n.s !== '1' ? '-' + n.s : ''}`;
function detalheClasse(rotulo, total, D) {
  let sub = ''; let q = ''; const abertas = new Set();
  const corpo = h('div', { class: 'dcls' });
  const desenha = () => {
    const ql = q.toLowerCase();
    const notas = D.notas.map((n) => { const it = n.it.filter((x) => (!sub || x[4] === sub)); return { ...n, it, v: sub ? it.reduce((t, x) => t + x[3], 0) : n.v }; })
      .filter((n) => n.it.length && (!ql || `${n.n} ${n.f} ${n.c || ''} ${n.it.map((x) => x[0]).join(' ')}`.toLowerCase().includes(ql)));
    const tot = notas.reduce((t, n) => t + n.v, 0);
    corpo.replaceChildren(
      D.subs.length ? h('div', { class: 'dsubs' }, ...[['', total], ...D.subs].map(([k, v]) => h('button', { type: 'button', class: 'dsub' + (sub === k ? ' on' : ''), onclick: () => { sub = k; desenha(); } }, h('small', null, k || 'Todos'), h('b', null, fmt(v))))) : null,
      h('input', { class: 'input', id: 'dcls-busca', placeholder: 'Buscar nota, fornecedor ou produto', value: q, oninput: (e) => { q = e.target.value; const p = e.target.selectionStart; desenha(); const i2 = document.getElementById('dcls-busca'); i2.focus(); i2.setSelectionRange(p, p); } }),
      h('div', { class: 'dcltab' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor da nota'), h('th', { class: 'r' }, sub || rotulo))),
        h('tbody', null, ...notas.flatMap((n) => {
          const k = n.n + '|' + n.c; const ab = abertas.has(k);
          return [h('tr', { class: 'clic' + (ab ? ' ab' : ''), onclick: () => { ab ? abertas.delete(k) : abertas.add(k); desenha(); } },
            h('td', null, h('b', null, (ab ? '▾ ' : '▸ ') + nomeNota(n))), h('td', null, n.f), h('td', null, dmy(n.dt)), h('td', { class: 'r' }, fmt(n.tot)), h('td', { class: 'r' }, h('b', null, fmt(n.v)))),
          ...(ab ? n.it.map((x) => h('tr', { class: 'dit' }, h('td', null), h('td', { colspan: 2 }, x[0], x[4] && !sub ? h('span', { class: 'pill gray' }, x[4]) : null), h('td', { class: 'r muted' }, x[1] ? `${Number(x[1]).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${x[2]}` : ''), h('td', { class: 'r' }, fmt(x[3])))) : [])];
        })),
        h('tfoot', null, h('tr', null, h('td', { colspan: 4 }, `${notas.length} nota${notas.length === 1 ? '' : 's'}`), h('td', { class: 'r' }, h('b', null, fmt(tot))))))));
  };
  desenha();
  abrirModal(`${rotulo} · ${fmt(total)}`, [corpo], [], true);
}
// no PDF: totais por tipo e a lista das notas de cada classificação
function detalheParaPdf(itens, det) {
  const blocos = itens.filter((x) => det[x.rotulo]).map((x) => { const D = det[x.rotulo];
    return h('div', { class: 'dpdfb' }, h('h4', null, `${x.rotulo} · ${fmt(x.valor)}`),
      D.subs.length ? h('table', { class: 'dpdft' }, h('tbody', null, ...D.subs.map(([k, v]) => h('tr', null, h('td', null, k), h('td', { class: 'r' }, fmt(v)))))) : null,
      h('table', { class: 'dpdft' }, h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), ...(D.subs.length ? [h('th', null, 'Tipo')] : []), h('th', { class: 'r' }, 'Valor da nota'), h('th', { class: 'r' }, 'Nesta classificação'))),
        h('tbody', null, ...D.notas.map((n) => h('tr', null, h('td', null, nomeNota(n)), h('td', null, n.f), h('td', null, dmy(n.dt)), ...(D.subs.length ? [h('td', null, [...new Set(n.it.map((y) => y[4]))].join(', '))] : []), h('td', { class: 'r' }, fmt(n.tot)), h('td', { class: 'r' }, fmt(n.v))))))); });
  return h('div', { class: 'so-print dpdf' }, h('h3', null, 'Detalhe das entradas por classificação'), ...blocos);
}
