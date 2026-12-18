// apura. — guia que vira atividade recorrente (Fronteira e NFS-e)
// Depois de concluir, pergunta se cadastra a guia como atividade todo mês: só nesta empresa, em todas ou agora não.
// A atividade fica ligada à guia (alcance.vinculo) e se marca como feita sozinha quando aquele imposto é concluído no mês.
import { h, toast, fmtData } from './ui.js';
import { empresasDaAtividade } from './painel.js';

const LS = 'apura.u.recorrente.nao';
const chaveNao = (modulo, receita) => `${modulo}:${String(receita).toLowerCase()}`;
const soServ = (e) => { const t = e.tipos || []; return t.length === 1 && t[0] === 'servicos'; };

async function lerNao(store) {
  let lista = [];
  try { lista = JSON.parse(localStorage.getItem(LS) || '[]'); } catch { /* */ }
  try { const d = await store.preench('pref:recorrente'); if (d?.nao) lista = [...new Set([...lista, ...d.nao])]; } catch { /* tabela da v7 ainda não criada */ }
  return lista;
}
async function gravarNao(store, novas) {
  const lista = [...new Set([...(await lerNao(store)), ...novas])];
  try { localStorage.setItem(LS, JSON.stringify(lista)); } catch { /* */ }
  try { await store.salvarPreench('pref:recorrente', null, { nao: lista }); } catch { /* fica só neste navegador */ }
}

// atividade que já cobre esta guia nesta empresa: ligada a ela ou cadastrada à mão com o código/nome no título
function jaCoberta(atvs, empresas, emp, modulo, it) {
  const rec = String(it.receita);
  const pareceIgual = (a) => {
    const v = a.alcance?.vinculo; if (v) return v.modulo === modulo && String(v.receita) === rec;
    const t = (a.titulo || '').toUpperCase();
    if (/^ISS /i.test(rec)) return /\bISS\b/.test(t);
    return new RegExp(`\\b${rec}\\b`).test(t);
  };
  return atvs.filter((a) => a.ativo !== false && pareceIgual(a)).some((a) => empresasDaAtividade(a, empresas).some((e) => e?.id === emp.id));
}

// dia e mês do vencimento em relação à competência (ex.: competência 11/2026, vence 20/12 → dia 20, mês seguinte)
function prazoDe(comp, venc) {
  if (!venc) return { dia: 20, mes_offset: 1 };
  const off = (Number(venc.slice(0, 4)) - Number(comp.slice(0, 4))) * 12 + Number(venc.slice(5, 7)) - Number(comp.slice(5, 7));
  return { dia: Number(venc.slice(8, 10)), mes_offset: Math.max(0, Math.min(3, off)) };
}

/**
 * Pergunta se as guias viram atividades recorrentes.
 * itens: [{ receita, titulo, venc, dia? }] · dia: dia legal do vencimento (quando o venc da guia já foi antecipado pelo fim de semana) · forcar: true quando o usuário pediu pelo botão "Lembrar todo mês"
 */
export async function perguntarRecorrente({ store, S, emp, modulo, itens, forcar = false }) {
  if (!itens?.length) return;
  let atvs = []; try { atvs = await store.atividades(); } catch { return; }
  const empresas = S.todasEmpresas || S.empresas || [emp];
  const nao = forcar ? [] : await lerNao(store);
  const pend = itens.filter((it) => !jaCoberta(atvs, empresas, emp, modulo, it) && !nao.includes(chaveNao(modulo, it.receita)));
  if (!pend.length) { if (forcar) toast('Esta guia já está cadastrada como atividade nesta empresa.'); return; }

  // "todas": empresas do mesmo escritório; no Fronteira, sem as que são só de serviços
  const esc = emp.meuEscritorio || null;
  const todas = empresas.filter((e) => (e.meuEscritorio || null) === esc && (modulo !== 'fronteira' || !soServ(e)));
  const nomeEmp = emp.estabelecimento && !/matriz/i.test(emp.estabelecimento) ? emp.estabelecimento : emp.razao;

  return new Promise((resolve) => {
    let escolha = 'uma'; const marcadas = new Set(pend.map((it) => it.receita));
    const prazos = Object.fromEntries(pend.map((it) => { const p = prazoDe(S.comp, it.venc); if (it.dia) p.dia = it.dia; return [it.receita, p]; }));
    const naoMais = h('input', { type: 'checkbox' });
    const ops = [['uma', 'Só nesta empresa', nomeEmp], ['todas', 'Em todas as empresas', `${todas.length} empresa${todas.length === 1 ? '' : 's'}${esc ? ' deste escritório' : ''}${modulo === 'fronteira' ? ' (sem as só de serviços)' : ''}`]];
    const opBox = h('div', { class: 'rcops' });
    const desOps = () => opBox.replaceChildren(...ops.map(([k, t, s]) => h('label', { class: 'rcop' + (escolha === k ? ' on' : '') },
      h('input', { type: 'radio', name: 'rc', checked: escolha === k, onchange: () => { escolha = k; desOps(); } }),
      h('span', null, h('b', null, t), s ? h('small', null, s) : null))));
    desOps();
    const linhas = pend.map((it) => {
      const p = prazos[it.receita];
      const dia = h('input', { class: 'input num sm', type: 'number', min: '1', max: '31', value: p.dia, oninput: (e) => { const v = parseInt(e.target.value, 10); if (v >= 1 && v <= 31) p.dia = v; } });
      return h('div', { class: 'rcit' },
        pend.length > 1 ? h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) marcadas.add(it.receita); else marcadas.delete(it.receita); } }) : null,
        h('div', { class: 'rct' }, h('b', null, it.titulo), h('small', null, it.venc ? `Esta vence em ${fmtData(it.venc)}` : 'Sem vencimento informado')),
        h('label', { class: 'rcd' }, 'vence dia', dia, h('span', null, p.mes_offset === 0 ? 'do mesmo mês' : p.mes_offset === 1 ? 'do mês seguinte' : `+${p.mes_offset} meses`)));
    });
    const fechar = (v) => { ov.remove(); document.removeEventListener('keydown', esc_); resolve(v); };
    const esc_ = (e) => { if (e.key === 'Escape') fechar(null); };
    const btOk = h('button', { class: 'btn primary', onclick: async () => {
      try {
        if (naoMais.checked) await gravarNao(store, pend.filter((it) => marcadas.has(it.receita)).map((it) => chaveNao(modulo, it.receita)));
        const alvo = escolha === 'todas' ? todas.map((e) => e.id) : [emp.id];
        let n = 0;
        for (const it of pend.filter((x) => marcadas.has(x.receita))) {
          const p = prazos[it.receita];
          await store.salvarAtividade({ escritorio_id: esc, titulo: it.titulo, repete: 'mensal', dia: p.dia, mes_offset: p.mes_offset, antecedencia: 3,
            dia_util: 'antecipar', observacao: `Criada ao concluir no ${({ nfse: 'NFS-e', contrib: 'SPED Contribuições', piscofins: 'PIS e COFINS' })[modulo] || 'Fronteira'}. É concluída automaticamente quando a guia é concluída no apura.`, ativo: true,
            alcance: { tipo: alvo.length === 1 ? 'uma' : 'varias', empresas: alvo, regimes: [], depto: 'fiscal', vinculo: { modulo, receita: it.receita } } });
          n++;
        }
        fechar(n);
        if (n) { toast(n === 1 ? 'Atividade cadastrada: aparece todo mês em Atividades.' : `${n} atividades cadastradas.`); await marcarVinculadas({ store, S, emp, modulo, receitas: pend.map((x) => x.receita) }); }
      } catch (e) { toast('Não foi possível cadastrar: ' + e.message); }
    } }, 'Cadastrar');
    const ov = h('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) fechar(null); } }, h('div', { class: 'modal lg rcmod', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'mh' }, h('h3', null, pend.length > 1 ? 'Lembrar destas guias todo mês?' : 'Lembrar desta guia todo mês?'), h('button', { class: 'x', 'aria-label': 'Fechar', onclick: () => fechar(null) }, '×')),
      h('p', { class: 'small muted' }, 'Cadastra como atividade recorrente: aparece nas Pendências e no calendário, com aviso 3 dias antes, e é concluída automaticamente quando a guia for concluída no apura.'),
      h('div', { class: 'rclist' }, ...linhas), opBox,
      h('label', { class: 'rcnao' }, naoMais, pend.length > 1 ? 'Não perguntar de novo para estas guias' : `Não perguntar de novo para ${/^ISS /i.test(pend[0].receita) ? 'este ISS' : 'a receita ' + pend[0].receita}`),
      h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: async () => { if (naoMais.checked) await gravarNao(store, pend.map((it) => chaveNao(modulo, it.receita))); fechar(null); } }, 'Agora não'), btOk)));
    document.addEventListener('keydown', esc_); document.body.appendChild(ov);
  });
}

// marca como feita, na competência, a atividade ligada à guia (quando o imposto é concluído no apura)
export async function marcarVinculadas({ store, S, emp, modulo, receitas }) {
  try {
    const atvs = (await store.atividades()).filter((a) => a.ativo !== false && a.alcance?.vinculo?.modulo === modulo && receitas.map(String).includes(String(a.alcance.vinculo.receita)));
    if (!atvs.length) return 0;
    const empresas = S.todasEmpresas || S.empresas || [emp];
    const comp = S.comp + '-01';
    const feitas = await store.feitas(comp, comp);
    let n = 0;
    for (const a of atvs) {
      if (!empresasDaAtividade(a, empresas).some((e) => e?.id === emp.id)) continue;
      if (feitas.some((f) => f.atividade_id === a.id && (f.empresa_id || null) === emp.id)) continue;
      await store.marcarFeita({ atividade_id: a.id, empresa_id: emp.id, competencia: comp, status: 'feita', comentario: `Concluída no ${({ nfse: 'NFS-e', contrib: 'SPED Contribuições', piscofins: 'PIS e COFINS' })[modulo] || 'Fronteira'}`, feito_nome: S.perfil?.nome || '' });
      n++;
    }
    return n;
  } catch { return 0; }
}
export const _teste = { prazoDe, jaCoberta };
