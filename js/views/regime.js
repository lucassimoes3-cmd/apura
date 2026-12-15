// apura. — Regime especial (TARE, FAIN e outros): dossiê por empresa, com importação do termo em PDF ou preenchimento manual
import { h, icon, toast, fmtData, fmtCNPJ, diasAte, confirmar } from '../ui.js';
import { textoDoPdf } from '../fiscal/leitura.js';
import { lerTermo } from '../fiscal/documentos.js';
import { EFEITO_NOME, CLASSES } from '../fiscal/calculo.js';
import { abrirModal, limparContexto } from './fronteira.js';

const TIPOS_EF = ['credito_presumido', 'reducao_base', 'carga_efetiva', 'dispensa', 'diferimento', 'outro'];
const AJUDA_EF = {
  credito_presumido: 'ICMS devido menos % do valor da operação',
  reducao_base: 'Base e ICMS reduzidos em %',
  carga_efetiva: 'ICMS = % do valor da operação',
  dispensa: 'Não cobra nos itens alcançados',
  diferimento: 'Imposto adiado: não cobra na entrada',
  outro: 'Só observação, sem efeito no cálculo',
};

export async function viewRegime({ S }) {
  const store = S.store; const emp = S.empresa;
  let lista = await store.regimes([emp.id]).catch(() => []);
  const raiz = h('div');
  const desenha = () => raiz.replaceChildren(
    h('div', { class: 'head' }, h('div', null, h('h1', null, 'Regime especial'), h('div', { class: 'sub' }, 'Termos de acordo e benefícios desta empresa. O que tiver efeito cadastrado entra no cálculo do Fronteira.')),
      h('div', { class: 'so-pc', style: { display: 'flex', gap: '8px' } },
        h('button', { class: 'btn ghost', id: 'rg-manual', onclick: () => editar(null) }, 'Preencher manualmente'),
        h('button', { class: 'btn primary', id: 'rg-importar', onclick: importar }, 'Importar termo (PDF)'))),
    lista.length ? h('div', null, ...lista.map(cartao)) : h('div', { class: 'card allok' }, h('div', { class: 'big' }, '§'), h('b', { style: { color: 'var(--txt)' } }, 'Nenhum regime especial cadastrado'),
      h('div', { class: 'small', style: { marginTop: '6px' } }, 'Importe o PDF do termo (TARE, FAIN…) para o sistema montar o dossiê, ou preencha manualmente.')));

  function situacao(r) {
    const dIni = r.inicio ? diasAte(r.inicio) : null; const dFim = r.fim ? diasAte(r.fim) : null;
    if (dIni !== null && dIni > 0) return ['Começa em ' + fmtData(r.inicio), 'blue'];
    if (dFim === null) return ['Vigente', 'green'];
    if (dFim < 0) return ['Vencido em ' + fmtData(r.fim), 'red'];
    if (dFim <= 30) return [`Vence em ${dFim} dia(s)`, 'amber'];
    return ['Vigente até ' + fmtData(r.fim), 'green'];
  }
  function cartao(r) {
    const [st, cor] = situacao(r);
    return h('div', { class: 'card dossie' },
      h('div', { class: 'dh' }, h('div', { class: 'dic' }, icon('termo', 20)),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, `${r.tipo}${r.numero ? ' nº ' + r.numero : ''}`),
          h('div', { class: 'small muted' }, [r.inicio ? 'de ' + fmtData(r.inicio) : '', r.fim ? 'até ' + fmtData(r.fim) : 'sem data de fim'].filter(Boolean).join(' ')),
        ), h('span', { class: 'pill ' + cor }, st)),
      r.resumo ? h('p', { class: 'dres' }, r.resumo) : null,
      h('div', { class: 'lbl', style: { marginTop: '10px' } }, 'Efeitos no cálculo'),
      (r.efeitos || []).length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Efeito'), h('th', null, '%'), h('th', null, 'Receitas'), h('th', null, 'Alcança'), h('th', null, 'Descrição'))),
        h('tbody', null, ...r.efeitos.map((e) => h('tr', null, h('td', null, h('b', null, EFEITO_NOME[e.tipo] || e.tipo)), h('td', { class: 'num' }, e.pct != null && e.pct !== '' ? String(e.pct).replace('.', ',') + '%' + (e.tipo === 'credito_presumido' ? (e.sobre === 'imposto' ? ' do ICMS' : ' da operação') : '') : '—'),
          h('td', null, (e.receitas || []).join(', ') || 'todas'), h('td', null, [(e.classes || []).map((c) => CLASSES[c]?.curto || c).join(', '), e.ncm ? 'NCM ' + e.ncm : ''].filter(Boolean).join(' · ') || 'todos os itens'),
          h('td', { class: 'small muted' }, e.descricao || '')))))) : h('div', { class: 'small muted' }, 'Nenhum efeito cadastrado: o regime aparece só como observação.'),
      r.fundamento ? h('div', { class: 'small', style: { marginTop: '10px' } }, h('b', null, 'Fundamento: '), r.fundamento) : null,
      r.observacoes ? h('div', { class: 'small', style: { marginTop: '6px' } }, h('b', null, 'Observações: '), r.observacoes) : null,
      h('div', { class: 'acts-end' },
        h('button', { class: 'btn ghost sm ia', title: 'Em breve', onclick: () => abrirModal('Analisar com IA', [h('div', { class: 'allok', style: { padding: '24px' } }, h('div', { class: 'big', style: { background: 'var(--graf)', color: '#fff' } }, icon('lock', 20, '#fff')), h('b', { style: { color: 'var(--txt)' } }, 'Em breve'),
          h('div', { class: 'small', style: { marginTop: '6px' } }, 'A IA vai ler o termo, explicar como ele funciona e conversar com você sobre ele.'))]) }, icon('lock', 13), 'Analisar com IA'),
        r.arquivo ? h('button', { class: 'btn ghost sm', onclick: async () => { try { const u = await store.linkTermo(r.arquivo); if (u) window.open(u, '_blank', 'noopener'); } catch (e) { toast(e.message); } } }, 'Abrir PDF') : null,
        h('button', { class: 'btn ghost sm so-pc', onclick: () => editar(r) }, 'Editar'),
        h('button', { class: 'btn ghost sm so-pc', onclick: () => excluir(r) }, 'Excluir')));
  }
  async function excluir(r) {
    if (!(await confirmar({ titulo: 'Excluir este regime?', texto: `${r.tipo}${r.numero ? ' nº ' + r.numero : ''}: o dossiê e o PDF anexado serão apagados e o cálculo deixa de aplicar os efeitos.`, ok: 'Excluir', perigo: true }))) return;
    try { await store.apagarTermo(r.arquivo).catch(() => {}); await store.excluirRegime(r.id); await store.registrar(emp.id, 'geral', 'Regime especial excluído', { texto: `${r.tipo} ${r.numero || ''}` });
      lista = lista.filter((x) => x.id !== r.id); limparContexto(emp.id); desenha(); toast('Regime excluído.'); } catch (e) { toast(e.message); }
  }
  function importar() {
    const inp = h('input', { type: 'file', accept: '.pdf', style: { display: 'none' } });
    inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return;
      toast('Lendo o termo…');
      try {
        const pags = await textoDoPdf(new Uint8Array(await f.arrayBuffer()));
        const lido = lerTermo(pags, emp);
        editar(null, { arquivo: f, lido });
      } catch (e) { abrirModal('Não consegui ler o termo', [h('div', { class: 'msg warn' }, e.message), h('p', { class: 'small muted' }, 'Você pode preencher o dossiê manualmente e anexar o PDF.')], [['Preencher manualmente', () => { document.querySelector('.overlay')?.remove(); editar(null, { arquivo: f }); }, 'primary']]); }
    });
    document.body.appendChild(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
  }

  // --------------------------------------------------------------- formulário (manual ou a partir do termo lido)
  function editar(r, imp = {}) {
    const a = imp.lido?.achado || {};
    const fim = a.fim?.valor || (a.prazoAnos && a.inicio?.valor ? `${Number(a.inicio.valor.slice(0, 4)) + a.prazoAnos.valor}${a.inicio.valor.slice(4)}` : '');
    const R = r ? JSON.parse(JSON.stringify(r)) : { empresa_id: emp.id, tipo: a.tipo?.valor || 'TARE', numero: a.numero?.valor || '', inicio: a.inicio?.valor || null, fim: fim || null, resumo: a.resumo?.valor || '', fundamento: a.fundamento?.valor || '',
      efeitos: (imp.lido?.efeitos || []).map(({ p, ...e }) => ({ ...e, _p: p })), observacoes: '', arquivo: '', arquivo_nome: '' };
    let arquivoNovo = imp.arquivo || null;
    const dica = (k) => (a[k]?.p ? h('span', { class: 'achou', title: a[k].trecho || '' }, `encontrado na pág. ${a[k].p}`) : null);
    const campo = (rot, el, k) => h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot, ' ', k ? dica(k) : null), el);
    const inp = (k, extra = {}) => h('input', { class: 'input', value: R[k] ?? '', oninput: (e) => { R[k] = e.target.value || (extra.type === 'date' ? null : ''); }, ...extra });
    const tipoSel = h('select', { class: 'input', onchange: (e) => { R.tipo = e.target.value; } }, ...['TARE', 'FAIN', 'Outro'].map((t) => h('option', { value: t, selected: R.tipo === t }, t)));
    const ta = (k, rows, ph) => { const t = h('textarea', { class: 'input', rows, placeholder: ph || '', oninput: (e) => { R[k] = e.target.value; } }); t.value = R[k] || ''; return t; };
    const efBox = h('div');
    const desenhaEf = () => efBox.replaceChildren(...R.efeitos.map((e, i) => {
      const sel = h('select', { class: 'input', onchange: (ev) => { e.tipo = ev.target.value; desenhaEf(); } }, ...TIPOS_EF.map((t) => h('option', { value: t, selected: e.tipo === t }, EFEITO_NOME[t])));
      const pct = h('input', { class: 'input num', placeholder: '%', value: e.pct ?? '', disabled: ['dispensa', 'diferimento', 'outro'].includes(e.tipo), oninput: (ev) => { e.pct = ev.target.value === '' ? null : Number(ev.target.value.replace(',', '.')); } });
      const sobre = e.tipo === 'credito_presumido' ? (() => { const x = h('select', { class: 'input', style: { width: '190px' }, onchange: (ev) => { e.sobre = ev.target.value; } }, h('option', { value: 'operacao' }, 'sobre o valor da operação'), h('option', { value: 'imposto' }, 'sobre o ICMS devido')); x.value = e.sobre || 'operacao'; return x; })() : null;
      const chips = (lista0, campoK, rot) => h('div', { class: 'chips', style: { marginTop: 0 } }, ...lista0.map(([v, t]) => h('button', { type: 'button', class: 'chip' + ((e[campoK] || []).includes(v) ? ' on' : ''), onclick: () => { e[campoK] = (e[campoK] || []).includes(v) ? e[campoK].filter((x) => x !== v) : [...(e[campoK] || []), v]; desenhaEf(); } }, t)), h('span', { class: 'small muted' }, rot));
      return h('div', { class: 'efed' },
        h('div', { class: 'efl' }, h('div', { style: { width: '200px' } }, sel), h('div', { style: { width: '90px' } }, pct), sobre, h('span', { class: 'small muted', style: { flex: 1, minWidth: '160px' } }, e.tipo === 'credito_presumido' && e.sobre === 'imposto' ? 'ICMS devido menos % do próprio ICMS' : AJUDA_EF[e.tipo]),
          e._p ? h('span', { class: 'achou' }, `pág. ${e._p}`) : null, h('button', { class: 'x', title: 'Remover', onclick: () => { R.efeitos.splice(i, 1); desenhaEf(); } }, '×')),
        e.tipo === 'outro' ? null : h('div', { class: 'efl' }, chips([['1154', '1154'], ['1106', '1106']], 'receitas', 'vazio = todas'), h('span', { style: { width: '14px' } }),
          chips(Object.keys(CLASSES).filter((c) => c !== 'fora').map((c) => [c, CLASSES[c].curto]), 'classes', 'vazio = todas')),
        e.tipo === 'outro' ? null : h('div', { class: 'efl' }, h('input', { class: 'input', placeholder: 'NCMs alcançados (opcional, separados por vírgula)', value: e.ncm || '', oninput: (ev) => { e.ncm = ev.target.value; } })),
        h('div', { class: 'efl' }, h('input', { class: 'input', placeholder: 'Descrição (o que diz o termo)', value: e.descricao || '', oninput: (ev) => { e.descricao = ev.target.value; } })));
    }), h('button', { type: 'button', class: 'btn ghost xs', onclick: () => { R.efeitos.push({ tipo: 'credito_presumido', pct: null, receitas: ['1154'], classes: [], ncm: '', descricao: '' }); desenhaEf(); } }, '+ Efeito'));
    desenhaEf();
    const avisos = [];
    if (imp.lido) {
      avisos.push(h('div', { class: 'msg info slim' }, `Li ${imp.lido.paginas} página(s). Os campos abaixo são sugestões: confira cada um com o termo antes de salvar.`));
      if (a.cnpj && !a.cnpj.confere) avisos.push(h('div', { class: 'msg warn slim' }, `O termo cita o CNPJ ${fmtCNPJ(a.cnpj.valor)}, que não é desta empresa${a.cnpj.mesmoGrupo ? ' (é de outro estabelecimento do grupo)' : ''}.`));
      if (a.ie && !a.ie.confere) avisos.push(h('div', { class: 'msg warn slim' }, `A inscrição estadual do termo (${a.ie.valor}) não confere com a do cadastro.`));
      if (!imp.lido.efeitos.length) avisos.push(h('div', { class: 'msg warn slim' }, 'Não identifiquei efeitos no cálculo (crédito presumido, redução de base, carga efetiva, dispensa ou diferimento). Inclua manualmente, se houver.'));
    }
    const arqTxt = h('span', { class: 'small muted' }, arquivoNovo ? arquivoNovo.name : (R.arquivo_nome || 'nenhum'));
    const arqInp = h('input', { type: 'file', accept: '.pdf', style: { display: 'none' }, onchange: (e) => { arquivoNovo = e.target.files[0] || arquivoNovo; arqTxt.textContent = arquivoNovo?.name || 'nenhum'; } });
    const fechar = abrirModal(r ? 'Editar regime especial' : imp.lido ? 'Dossiê do termo importado' : 'Novo regime especial', [
      ...avisos,
      h('div', { style: { maxHeight: '62vh', overflow: 'auto', paddingRight: '6px' } },
        h('div', { class: 'grid4' }, campo('Tipo', tipoSel, 'tipo'), campo('Número do termo', inp('numero', { placeholder: 'ex.: 0001/2026' }), 'numero'),
          campo('Início da vigência', inp('inicio', { type: 'date' }), 'inicio'), campo('Fim da vigência', inp('fim', { type: 'date' }), 'fim')),
        campo('Resumo (o que o termo concede)', ta('resumo', 3, 'Em poucas linhas: o benefício, as operações alcançadas e as condições.'), 'resumo'),
        campo('Fundamento legal', inp('fundamento', { placeholder: 'artigos, decreto, lei' }), 'fundamento'),
        h('div', { class: 'lbl' }, 'Efeitos no cálculo do Fronteira'), efBox,
        h('div', { class: 'field', style: { marginTop: '14px' } }, h('label', { class: 'lbl' }, 'Observações e condições'), ta('observacoes', 2, 'ex.: exige regularidade fiscal; vedado acumular com outro benefício')),
        h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'PDF do termo'), h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => arqInp.click() }, 'Escolher PDF'), arqTxt, arqInp)))],
    [[r ? 'Salvar alterações' : 'Salvar dossiê', async () => {
      try {
        if (R.inicio && R.fim && R.inicio > R.fim) { toast('O início da vigência é depois do fim.'); return; }
        if (arquivoNovo) { const c = await store.enviarTermo(emp.id, arquivoNovo); if (R.arquivo) await store.apagarTermo(R.arquivo).catch(() => {}); R.arquivo = c; R.arquivo_nome = arquivoNovo.name; }
        R.efeitos = R.efeitos.map(({ _p, ...e }) => ({ ...e, pct: e.pct === '' ? null : e.pct }));
        const salvo = await store.salvarRegime({ ...R, inicio: R.inicio || null, fim: R.fim || null });
        await store.registrar(emp.id, 'geral', r ? 'Regime especial alterado' : 'Regime especial cadastrado', { texto: `${salvo.tipo} ${salvo.numero || ''} · ${(salvo.efeitos || []).length} efeito(s)` });
        lista = r ? lista.map((x) => (x.id === salvo.id ? salvo : x)) : [...lista, salvo];
        limparContexto(emp.id); fechar(); desenha(); toast('Regime especial salvo.');
      } catch (e) { toast(e.message); }
    }, 'primary']], true);
  }
  desenha();
  return raiz;
}
