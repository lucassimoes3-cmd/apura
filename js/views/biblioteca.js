// apura. — Biblioteca fiscal: os manuais por segmento, as regras (base legal, vigência, nível) e os prazos do calendário.
// O Mestre aprova regras condicionais para virarem automáticas.
import { h, icon, toast, fmtData } from '../ui.js';
import { SEGMENTOS, GRUPOS_SEG, REGIME_ESPECIAL, REGRAS, NIVEIS, TRIBUTOS, PRAZOS, perguntasDe, nivelEfetivo } from '../fiscal/biblioteca.js';

let SEL = 'restaurante'; let TRIB = ''; let ABA = 'regras';
export async function viewBiblioteca({ S, cabecalho }) {
  const raiz = h('div');
  const par = await S.store.parametros().catch(() => []);
  let aprovadas = par.find((p) => p.chave === 'biblioteca_aprovadas')?.valor || [];
  const todos = [...SEGMENTOS, REGIME_ESPECIAL];
  const aprovar = async (r) => {
    const l = new Set(aprovadas); if (l.has(r.id)) l.delete(r.id); else l.add(r.id);
    try { await S.store.adminSalvarParametro('biblioteca_aprovadas', [...l]); aprovadas = [...l]; toast(l.has(r.id) ? 'Regra aprovada: agora é automática.' : 'Aprovação retirada: volta a ser sugestão.'); desenha(); }
    catch (e) { toast(e.message); }
  };
  function desenha() {
    const sg = todos.find((x) => x.id === SEL) || todos[0];
    const cadeia = sg.id === 'fain_tare' ? ['fain_tare'] : sg.base ? [sg.base, sg.id] : [sg.id];
    const regras = REGRAS.filter((r) => cadeia.includes(r.seg) && (!TRIB || r.tributo === TRIB));
    const lado = h('div', { class: 'blado' }, ...GRUPOS_SEG.map((g) => h('div', null, h('div', { class: 'navsec' }, g), ...todos.filter((x) => x.grupo === g).map((x) => h('button', { type: 'button', class: 'bseg' + (x.id === sg.id ? ' on' : ''), onclick: () => { SEL = x.id; desenha(); } }, h('i', { style: { background: x.cor } }), x.nome)))),
      h('div', { class: 'navsec' }, 'Regimes especiais'), h('button', { type: 'button', class: 'bseg' + (sg.id === 'fain_tare' ? ' on' : ''), onclick: () => { SEL = 'fain_tare'; desenha(); } }, h('i', { style: { background: REGIME_ESPECIAL.cor } }), REGIME_ESPECIAL.nome));
    const linhaRegra = (r, i) => {
      const nv = nivelEfetivo(r, aprovadas);
      return h('div', { class: 'brg', style: { animationDelay: Math.min(i, 14) * 30 + 'ms' } },
        h('span', { class: 'trib' }, r.tributo),
        h('div', { class: 'bt' }, h('b', null, r.titulo), h('p', null, r.texto), h('small', null, 'Base legal: ' + r.base + (r.vigencia ? ` · vigência ${r.vigencia.ini ? 'de ' + fmtData(r.vigencia.ini) : ''}${r.vigencia.fim ? ' até ' + fmtData(r.vigencia.fim) : ''}` : '') + (r.seg !== sg.id && r.seg !== 'fain_tare' ? ` · do manual geral` : ''))),
        h('div', { class: 'bn' }, h('span', { class: 'lv l' + nv }, NIVEIS[nv]), r.nivel === 'cond' && S.admin ? h('button', { class: 'btn ghost xs', title: 'Só o Mestre aprova', onclick: () => aprovar(r) }, aprovadas.includes(r.id) ? 'Desaprovar' : 'Aprovar') : null));
    };
    const corpo = ABA === 'regras'
      ? [h('div', { class: 'seg', style: { margin: '6px 0 12px' } }, ...['', ...TRIBUTOS].map((t) => h('button', { class: TRIB === t ? 'on' : '', onclick: () => { TRIB = t; desenha(); } }, t || 'Todos'))), ...(regras.length ? regras.map(linhaRegra) : [h('div', { class: 'small muted' }, 'Nenhuma regra deste tributo no manual.')])]
      : ABA === 'cadastro'
        ? [h('p', { class: 'small muted' }, 'Perguntas que aparecem no cadastro da empresa deste segmento:'), ...perguntasDe(sg.id).map((p) => h('div', { class: 'brg' }, h('span', { class: 'trib' }, '?'), h('div', { class: 'bt' }, h('b', null, p.texto), p.ajuda ? h('small', null, p.ajuda) : null)))]
        : [h('p', { class: 'small muted' }, 'Prazos que alimentam o calendário de cada empresa, pelo regime e pelo tipo. Os marcados "a confirmar" precisam da sua validação (a legislação estadual e municipal muda).'),
          h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Obrigação', 'Regimes', 'Vencimento', 'Base', 'Situação'].map((t) => h('th', null, t)))),
            h('tbody', null, ...PRAZOS.map((p) => h('tr', null, h('td', null, h('b', null, p.nome)), h('td', null, p.regimes.join(', ')), h('td', null, p.anual ? `anual, mês ${p.anual.mes}` : `${p.dia === 'ultimo_util' ? 'último dia útil' : String(p.dia).startsWith('util:') ? p.dia.slice(5) + 'º dia útil' : 'dia ' + p.dia} do ${p.mesAdd}º mês seguinte${p.trimestral ? ' (trimestral)' : ''}`), h('td', { class: 'small' }, p.base), h('td', null, h('span', { class: 'pill ' + (p.confirmado ? 'green' : 'amber') }, p.confirmado ? 'Confirmado' : 'A confirmar'))))))];
    raiz.replaceChildren(h('div', { class: 'vin' }, cabecalho('Biblioteca fiscal', 'Os manuais por segmento viram regras: com base legal, vigência e nível (automático, condicional ou bloqueio)'),
      h('div', { class: 'bwrap' }, lado,
        h('div', { class: 'bmain' },
          h('div', { class: 'bhero', style: { '--c': sg.cor } }, h('div', null, h('small', null, sg.grupo || 'Regime especial'), h('h2', null, sg.nome)),
            sg.manual ? h('a', { class: 'btn ghost sm', href: '/assets/manuais/' + sg.manual, target: '_blank', rel: 'noopener' }, icon('doc', 14), 'Abrir o manual (PDF)') : h('span', { class: 'pill' }, sg.base ? 'Segue o segmento geral' : 'Sem manual próprio')),
          h('ul', { class: 'bres' }, ...sg.resumo.map((t) => h('li', null, t))),
          h('div', { class: 'tabs2' }, ...[['regras', `Regras (${REGRAS.filter((r) => cadeia.includes(r.seg)).length})`], ['cadastro', 'Perguntas do cadastro'], ['prazos', 'Prazos do calendário']].map(([k, t]) => h('button', { class: ABA === k ? 'on' : '', onclick: () => { ABA = k; desenha(); } }, t))),
          ...corpo,
          h('div', { class: 'small muted', style: { marginTop: '16px' } }, 'As regras condicionais entram como sugestão e o apura pergunta antes de aplicar. Só viram automáticas depois de aprovadas pelo Mestre. Regras em bloqueio não são aplicadas: faltam norma, vigência ou prova.')))));
  }
  desenha();
  return raiz;
}
