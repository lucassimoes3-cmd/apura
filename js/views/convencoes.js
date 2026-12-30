// apura. — DP · Convenção coletiva: sindicatos da empresa, consulta diária no Mediador (Ministério do Trabalho),
// convenções guardadas (PDF) e comparação com a anterior.
import { h, toast, fmtCNPJ, cnpjValido, soDigitos, fmtData, fmtDataHora, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { lerConvencao, compararConvencoes, situacaoVigencia, pisosDaConvencao } from '../dp/convencao.js';

const STATUS = {
  novo: ['Ainda não consultado', 'gray'], ok: ['Em dia', 'green'], nova: ['Convenção nova', 'blue'], vencida: ['Vencida', 'red'],
  vence: ['Vence em breve', 'amber'], sem_registro: ['Sem registro', 'gray'], fora_do_ar: ['Mediador fora do ar', 'amber'],
};
const VIG = { ok: ['Vigente', 'green'], vence: ['Vence em breve', 'amber'], vencida: ['Vencida', 'red'], sem: ['Sem vigência', 'gray'] };
const pill = ([t, c]) => h('span', { class: 'pill ' + c }, t);
const dd = (d) => (d ? fmtData(d) : '—');

export async function viewConvencoes({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa;
  const raiz = h('div', { class: 'vin' });
  let sinds = []; let convs = []; let erro = '';
  async function carregar() {
    try { [sinds, convs] = await Promise.all([store.sindicatos(emp.id), store.convencoes(emp.id)]); erro = ''; } catch (e) { sinds = []; convs = []; erro = e.message; }
  }
  const conhecidos = (cnpj) => new Set(convs.filter((c) => c.sindicato_cnpj === cnpj && c.registro).map((c) => c.registro));
  const nomeSind = (cnpj) => sinds.find((s) => s.cnpj === cnpj)?.nome || fmtCNPJ(cnpj);

  function desenha() {
    const inpPdf = h('input', { type: 'file', accept: '.pdf,application/pdf', style: { display: 'none' }, onchange: () => { const f = inpPdf.files[0]; inpPdf.value = ''; if (f) lerPdf(f); } });
    const acoes = [
      h('button', { class: 'btn ghost', id: 'cv-consultar', disabled: !sinds.length, onclick: () => consultar(null) }, 'Consultar agora'),
      h('button', { class: 'btn ghost', id: 'cv-pdf', onclick: () => inpPdf.click() }, 'Guardar convenção (PDF)'),
      sinds.length ? h('button', { class: 'btn primary', id: 'cv-novo', onclick: () => editarSind(null) }, '+ Sindicato') : null, inpPdf].filter(Boolean);
    const corpo = [cabecalho('Convenção coletiva', 'Sindicatos da empresa, consulta automática no Mediador e comparação das convenções', acoes)];
    if (erro) { corpo.push(h('div', { class: 'msg err' }, erro)); raiz.replaceChildren(...corpo); return; }
    corpo.push(h('div', { class: 'msg info slim', id: 'cv-explica' }, 'Toda manhã o apura. consulta o Mediador, do Ministério do Trabalho, pelo CNPJ de cada sindicato: avisa quando sai convenção nova registrada e quando a atual está para vencer. Se o site do governo não responder, a situação fica “Mediador fora do ar”, nada do que já estava gravado se perde e a consulta é feita de novo na manhã seguinte. Você também pode usar “Consultar agora” a qualquer hora. Guarde o PDF da convenção para comparar as cláusulas com a anterior.'));
    corpo.push(telaSindicatos(), telaConvencoes());
    raiz.replaceChildren(...corpo);
  }

  function telaSindicatos() {
    if (!sinds.length) return h('div', { class: 'card', id: 'cv-vazio' }, h('h3', null, 'Nenhum sindicato cadastrado'), h('div', { class: 'small muted', style: { marginBottom: '12px' } }, 'Cadastre o CNPJ do sindicato dos empregados (e o patronal, se quiser acompanhar também). O apura. passa a consultar todo dia.'), h('button', { class: 'btn primary', id: 'cv-novo', onclick: () => editarSind(null) }, '+ Cadastrar sindicato'));
    return h('div', { class: 'tcard nftab', style: { marginBottom: '16px' } }, h('table', { class: 'tbl res', id: 'cv-sinds' },
      h('thead', null, h('tr', null, h('th', null, 'Sindicato'), h('th', null, 'Situação'), h('th', null, 'O que o Mediador mostrou'), h('th', null, 'Consulta'), h('th', null, 'Todo dia'), h('th'))),
      h('tbody', null, ...sinds.map((s) => {
        const conh = conhecidos(s.cnpj);
        const novos = (s.achados || []).filter((a) => !conh.has(a.registro));
        const tr = h('tr', { id: 'cv-s-' + s.id },
          h('td', null, h('b', null, s.nome || 'Sindicato'), h('div', { class: 'small muted' }, [fmtCNPJ(s.cnpj), s.uf].filter(Boolean).join(' · '))),
          h('td', null, pill(STATUS[s.status] || STATUS.novo)),
          h('td', { class: 'small', style: { maxWidth: '360px' } }, s.status_texto || (s.status === 'novo' ? 'A primeira consulta roda amanhã cedo, ou agora em "Consultar".' : '—'),
            novos.length ? h('div', { style: { marginTop: '6px' } }, h('a', { class: 'small', id: 'cv-achados-' + s.id, onclick: () => verAchados(s) }, `Ver ${novos.length} registro(s) não guardado(s) ›`)) : null),
          h('td', { class: 'small num' }, s.status === 'fora_do_ar' ? 'tenta de novo mais tarde' : s.ultima_consulta ? fmtDataHora(s.ultima_consulta) : '—'),
          h('td', null, h('button', { type: 'button', class: 'toggle' + (s.monitorar ? ' on' : ''), 'aria-pressed': String(!!s.monitorar), title: 'Consultar todo dia', onclick: () => monitorar(s) })),
          h('td', { class: 'r', style: { whiteSpace: 'nowrap' } },
            h('button', { class: 'btn ghost sm', onclick: () => consultar(s) }, 'Consultar'), ' ',
            h('button', { class: 'btn ghost sm', onclick: () => editarSind(s) }, 'Editar'), ' ',
            h('button', { class: 'btn ghost sm', onclick: () => excluirSind(s) }, 'Excluir')));
        return tr;
      }))));
  }

  // pisos salariais da convenção: o apura. sugere pelo PDF e você confere (são usados no aviso dos Funcionários)
  function editarPisos(c) {
    let linhas = (c.resumo?.pisos || []).length ? c.resumo.pisos.map((p) => ({ ...p })) : pisosDaConvencao(c.clausulas || []);
    const sugeridos = !(c.resumo?.pisos || []).length && linhas.length;
    const caixa = h('div', { class: 'cvpisos', id: 'cv-pisos' });
    const desenhaL = () => caixa.replaceChildren(...linhas.map((p, i) => h('div', { class: 'cvpl' },
      h('input', { class: 'input', placeholder: 'Cargo ou função (em branco = todos)', value: p.cargo || '', oninput: (e) => { p.cargo = e.target.value; } }),
      h('input', { class: 'input num', placeholder: '0,00', inputmode: 'decimal', value: p.valor ? String(p.valor).replace('.', ',') : '', oninput: (e) => { p.valor = Number(String(e.target.value).replace(/\./g, '').replace(',', '.')) || 0; } }),
      h('button', { class: 'lnk', onclick: () => { linhas.splice(i, 1); desenhaL(); } }, 'tirar'))),
      h('button', { class: 'btn ghost sm', id: 'cv-piso-add', onclick: () => { linhas.push({ cargo: '', valor: 0 }); desenhaL(); } }, '+ Piso'));
    desenhaL();
    const fechar = abrirModal('Pisos salariais', [
      h('p', { class: 'small muted', style: { margin: '-4px 0 10px' } }, `${c.tipo || 'Convenção coletiva'} ${c.registro || ''} · vigência ${c.vigencia_ini ? `${dd(c.vigencia_ini)} a ${dd(c.vigencia_fim)}` : '—'}. O apura. avisa nos Funcionários quem ganha menos que o piso do cargo.`),
      sugeridos ? h('div', { class: 'msg info slim' }, 'Encontrados no texto da convenção. Confira os cargos e os valores antes de salvar.') : null, caixa],
    [['Salvar', async () => {
      try { await store.salvarConvencao({ id: c.id, resumo: { ...(c.resumo || {}), pisos: linhas.filter((p) => Number(p.valor) > 0) } }); fechar(); toast('Pisos salvos.'); await carregar(); desenha(); } catch (e) { toast(e.message); }
    }, 'primary']], true);
  }
  function telaConvencoes() {
    const caixa = h('div', { class: 'card', id: 'cv-guardadas' }, h('h3', null, 'Convenções guardadas'));
    if (!convs.length) { caixa.append(h('div', { class: 'small muted' }, 'Nenhuma ainda. Use "Guardar convenção (PDF)" com o PDF do Mediador, ou marque como conferida uma convenção que a consulta encontrou.')); return caixa; }
    const porSind = new Map(); for (const c of convs) { if (!porSind.has(c.sindicato_cnpj)) porSind.set(c.sindicato_cnpj, []); porSind.get(c.sindicato_cnpj).push(c); }
    for (const [cnpj, l] of porSind) {
      l.sort((a, b) => String(b.vigencia_ini || b.criado_em || '').localeCompare(String(a.vigencia_ini || a.criado_em || '')));
      caixa.append(h('div', { class: 'small muted', style: { margin: '10px 0 6px', fontWeight: 600 } }, cnpj ? nomeSind(cnpj) : 'Sem sindicato informado'),
        h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Instrumento'), h('th', null, 'Vigência'), h('th', null, 'Situação'), h('th', null, 'Cláusulas'), h('th', null, 'Pisos'), h('th'))),
          h('tbody', null, ...l.map((c, i) => {
            const v = situacaoVigencia(c); const anterior = l.slice(i + 1).find((x) => (x.clausulas || []).length);
            return h('tr', null,
              h('td', null, h('b', null, c.tipo || 'Convenção coletiva'), h('div', { class: 'small muted' }, [c.registro || 'sem registro', c.origem === 'mediador' ? 'pela consulta no Mediador' : 'PDF guardado'].join(' · '))),
              h('td', { class: 'num' }, c.vigencia_ini ? `${dd(c.vigencia_ini)} a ${dd(c.vigencia_fim)}` : '—'),
              h('td', null, pill(VIG[v.status]), v.status === 'vence' ? h('div', { class: 'small', style: { color: v.faixa === 30 ? 'var(--red)' : 'var(--amber, #B7791F)' } }, v.texto) : null),
              h('td', { class: 'num' }, (c.clausulas || []).length ? String(c.clausulas.length) : '—'),
              h('td', null, h('button', { class: 'btn ghost sm', id: 'cv-pisos-' + c.id, onclick: () => editarPisos(c) }, (c.resumo?.pisos || []).length ? `${c.resumo.pisos.length} piso(s)` : 'Informar pisos')),
              h('td', { class: 'r', style: { whiteSpace: 'nowrap' } },
                (c.clausulas || []).length ? h('button', { class: 'btn ghost sm', onclick: () => verClausulas(c) }, 'Cláusulas') : null, ' ',
                (c.clausulas || []).length && anterior ? h('button', { class: 'btn primary sm', id: 'cv-cmp-' + c.id, onclick: () => comparar(anterior, c) }, 'Comparar com a anterior') : null, ' ',
                c.arquivo ? h('button', { class: 'btn ghost sm', onclick: () => abrirPdf(c) }, 'PDF') : null, ' ',
                h('button', { class: 'btn ghost sm', onclick: () => excluirConv(c) }, 'Excluir')));
          }))));
    }
    return caixa;
  }

  // ------------------------------------------------------------------ sindicatos
  function campo(rot, el, dica) { return h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot), el, dica ? h('small', { class: 'muted' }, dica) : null); }
  function editarSind(s, pre = {}) {
    const v = s || { cnpj: pre.cnpj || '', nome: pre.nome || '', uf: emp.uf || '' };
    const cnpj = h('input', { class: 'input', id: 'cv-cnpj', value: v.cnpj ? fmtCNPJ(v.cnpj) : '', placeholder: '00.000.000/0000-00', disabled: !!s });
    const nome = h('input', { class: 'input', id: 'cv-nome', value: v.nome || '', placeholder: 'Ex.: Sindicato dos Empregados no Comércio de João Pessoa' });
    const uf = h('input', { class: 'input', id: 'cv-uf', value: v.uf || '', maxlength: 2, style: { textTransform: 'uppercase' } });
    const fechar = abrirModal(s ? 'Editar sindicato' : 'Cadastrar sindicato', [h('div', { class: 'fgrid2' },
      campo('CNPJ do sindicato', cnpj, s ? 'Para trocar o CNPJ, exclua e cadastre de novo.' : 'O CNPJ aparece na convenção, logo no começo.'), campo('UF', uf), campo('Nome', nome))],
    [['Salvar', async () => {
      const d = soDigitos(cnpj.value);
      if (!s && !cnpjValido(d)) { toast('CNPJ inválido. Confira os números.'); return; }
      try {
        await store.salvarSindicato({ ...(s ? { id: s.id } : { empresa_id: emp.id, cnpj: d }), nome: nome.value.trim(), uf: uf.value.trim().toUpperCase() });
        fechar(); toast(s ? 'Sindicato atualizado.' : 'Sindicato cadastrado. A consulta roda toda manhã.'); await carregar(); desenha();
        if (!s) consultar(sinds.find((x) => x.cnpj === d), true);
      } catch (e) { toast(e.message); }
    }, 'primary']]);
    setTimeout(() => (s ? nome : cnpj).focus(), 30);
  }
  async function monitorar(s) {
    try { await store.salvarSindicato({ id: s.id, monitorar: !s.monitorar }); await carregar(); desenha(); toast(s.monitorar ? 'Consulta diária desligada para este sindicato.' : 'Consulta diária ligada.'); } catch (e) { toast(e.message); }
  }
  async function excluirSind(s) {
    if (!(await confirmar({ titulo: 'Excluir sindicato?', texto: `${s.nome || fmtCNPJ(s.cnpj)} sai da consulta diária. As convenções guardadas continuam.`, ok: 'Excluir', perigo: true }))) return;
    try { await store.excluirSindicato(s.id); await carregar(); desenha(); toast('Sindicato excluído.'); } catch (e) { toast(e.message); }
  }
  let consultando = false;
  async function consultar(s, silencioso = false) {
    if (consultando) return; consultando = true;
    const b = document.getElementById('cv-consultar'); if (b) { b.disabled = true; b.textContent = 'Consultando…'; }
    try {
      const r = await store.consultarConvencoes(emp.id, s?.id || null);
      const l = r?.resultado || [];
      const fora = l.filter((x) => x.status === 'fora_do_ar').length; const pul = l.filter((x) => x.pulado).length;
      if (!silencioso || fora) toast(fora ? 'O site do Mediador não respondeu. O apura. tenta de novo mais tarde.' : pul ? `Consultei ${l.length - pul}. Clique de novo para consultar o resto.` : 'Consulta feita.');
    } catch (e) { toast(e.message); }
    consultando = false; await carregar(); desenha();
  }

  // ------------------------------------------------------------------ achados da consulta
  function verAchados(s) {
    const conh = conhecidos(s.cnpj);
    const l = (s.achados || []).slice().sort((a, b) => String(b.vigencia_ini || '').localeCompare(String(a.vigencia_ini || '')));
    const fechar = abrirModal(`Registros no Mediador · ${s.nome || fmtCNPJ(s.cnpj)}`, [
      h('div', { class: 'small muted', style: { marginBottom: '10px' } }, 'Depois de ler a convenção, marque como conferida. Para comparar as cláusulas com a anterior, guarde também o PDF (no Mediador, em "Consultar Instrumentos Coletivos", baixe pelo número do registro).'),
      h('table', { class: 'tbl res', id: 'cv-achados' }, h('thead', null, h('tr', null, h('th', null, 'Registro'), h('th', null, 'Tipo'), h('th', null, 'Vigência'), h('th'))),
        h('tbody', null, ...l.map((a) => h('tr', null, h('td', { class: 'num' }, h('b', null, a.registro), a.solicitacao ? h('div', { class: 'small muted' }, a.solicitacao) : null), h('td', { class: 'small' }, a.tipo || '—'),
          h('td', { class: 'num' }, a.vigencia_ini ? `${dd(a.vigencia_ini)} a ${dd(a.vigencia_fim)}` : '—'),
          h('td', { class: 'r' }, conh.has(a.registro) ? h('span', { class: 'pill green' }, 'Guardada') : h('button', { class: 'btn ghost sm', onclick: async () => {
            try { await store.salvarConvencao({ empresa_id: emp.id, sindicato_cnpj: s.cnpj, registro: a.registro, tipo: a.tipo || 'Convenção coletiva', vigencia_ini: a.vigencia_ini, vigencia_fim: a.vigencia_fim, data_registro: a.data_registro, origem: 'mediador' });
              fechar(); toast('Marcada como conferida.'); await carregar(); desenha(); } catch (e) { toast(e.message); }
          } }, 'Marcar como conferida'))))))], [], true);
  }

  // ------------------------------------------------------------------ PDF
  async function lerPdf(arq) {
    if (arq.size > 20 * 1024 * 1024) { toast('O PDF passa de 20 MB.'); return; }
    toast('Lendo o PDF…');
    let lido; let bytes;
    try {
      bytes = new Uint8Array(await arq.arrayBuffer());
      const { textoDoPdf } = await import('../fiscal/leitura.js');
      lido = lerConvencao(await textoDoPdf(bytes.slice()));
    } catch { toast('Não consegui ler este PDF. Se for uma imagem escaneada, use o PDF do Mediador.'); return; }
    if (!lido.clausulas.length) toast('Não achei as cláusulas no PDF. Confira os dados e guarde mesmo assim.');
    const daEmpresa = lido.sindicatos.find((x) => sinds.some((s) => s.cnpj === x.cnpj));
    const sel = h('select', { class: 'input', id: 'cv-pdf-sind' }, h('option', { value: '' }, 'Sem sindicato'),
      ...sinds.map((s) => h('option', { value: s.cnpj, selected: s.cnpj === (daEmpresa?.cnpj || (sinds.length === 1 ? sinds[0].cnpj : '')) }, `${s.nome || 'Sindicato'} · ${fmtCNPJ(s.cnpj)}`)),
      ...lido.sindicatos.filter((x) => !sinds.some((s) => s.cnpj === x.cnpj)).map((x) => h('option', { value: 'novo:' + x.cnpj }, `${x.nome} · ${fmtCNPJ(x.cnpj)} (cadastrar)`)));
    const I = (v, extra = {}) => h('input', { class: 'input', value: v || '', ...extra });
    const reg = I(lido.registro, { id: 'cv-pdf-reg', placeholder: 'UF000000/AAAA' }); const tipo = h('select', { class: 'input' }, ...['Convenção coletiva', 'Acordo coletivo', 'Termo aditivo'].map((t) => h('option', { selected: t === lido.tipo }, t)));
    const ini = I(lido.vigencia_ini, { type: 'date', id: 'cv-pdf-ini' }); const fim = I(lido.vigencia_fim, { type: 'date', id: 'cv-pdf-fim' });
    const fechar = abrirModal('Guardar convenção', [
      h('div', { class: 'small muted', style: { marginBottom: '10px' } }, `${arq.name} · ${lido.clausulas.length} cláusula(s) encontrada(s)${lido.data_base ? ' · data-base ' + lido.data_base : ''}. Confira os dados antes de guardar.`),
      h('div', { class: 'fgrid2' }, campo('Sindicato', sel), campo('Tipo', tipo), campo('Nº de registro no MTE', reg), h('div'), campo('Vigência: início', ini), campo('Vigência: fim', fim))],
    [['Guardar', async () => {
      try {
        let cnpj = sel.value;
        if (cnpj.startsWith('novo:')) { cnpj = cnpj.slice(5); const x = lido.sindicatos.find((y) => y.cnpj === cnpj); await store.salvarSindicato({ empresa_id: emp.id, cnpj, nome: x?.nome || '', uf: emp.uf || '' }); }
        const arquivo = await store.guardarConvencaoPdf(emp.id, bytes, arq.name).catch((e) => { toast('O PDF não foi guardado: ' + e.message); return ''; });
        await store.salvarConvencao({ empresa_id: emp.id, sindicato_cnpj: cnpj, registro: reg.value.trim().toUpperCase(), tipo: tipo.value, vigencia_ini: ini.value || null, vigencia_fim: fim.value || null, data_registro: lido.data_registro, origem: 'pdf', clausulas: lido.clausulas, resumo: { data_base: lido.data_base, solicitacao: lido.solicitacao, sindicatos: lido.sindicatos }, arquivo: arquivo || '' });
        fechar(); toast('Convenção guardada.'); await carregar(); desenha();
      } catch (e) { toast(e.message); }
    }, 'primary']]);
  }
  async function abrirPdf(c) { try { window.open(await store.linkConvencaoPdf(c.arquivo), '_blank', 'noopener'); } catch (e) { toast(e.message); } }
  async function excluirConv(c) {
    if (!(await confirmar({ titulo: 'Excluir convenção?', texto: `${c.tipo || 'Convenção'} ${c.registro || ''} sai do apura.${c.arquivo ? ' O PDF guardado também.' : ''}`, ok: 'Excluir', perigo: true }))) return;
    try { await store.excluirConvencao(c); await carregar(); desenha(); toast('Convenção excluída.'); } catch (e) { toast(e.message); }
  }

  // ------------------------------------------------------------------ cláusulas e comparação
  function verClausulas(c) {
    abrirModal(`${c.tipo || 'Convenção'} ${c.registro || ''}`, [h('div', { class: 'cvcl' }, ...(c.clausulas || []).map((x) => h('details', null, h('summary', null, h('b', null, `${x.numero} · ${x.titulo}`), (x.valores || []).length ? h('span', { class: 'small muted' }, '  ' + x.valores.map((v) => v.txt).join(' · ')) : null), h('p', { class: 'small' }, x.texto))))], [], true);
  }
  function comparar(a, b) {
    const dif = compararConvencoes(a, b);
    const SIT = { valores: ['Valor mudou', 'amber'], nova: ['Cláusula nova', 'blue'], removida: ['Saiu', 'red'], texto: ['Texto mudou', 'gray'], igual: ['Igual', 'green'] };
    const conta = (k) => dif.filter((d) => d.situacao === k).length;
    const vals = (l) => (l || []).map((v) => v.txt).join(' · ') || '—';
    let mostrarIguais = false;
    const corpo = h('tbody');
    const pinta = () => corpo.replaceChildren(...dif.filter((d) => mostrarIguais || d.situacao !== 'igual').map((d) => h('tr', null,
      h('td', null, h('b', null, d.titulo), h('div', { class: 'small muted' }, 'Cláusula ' + String(d.numero || '').toLowerCase())), h('td', null, pill(SIT[d.situacao])),
      h('td', { class: 'small num' }, d.situacao === 'nova' ? '—' : vals(d.antes)), h('td', { class: 'small num' }, d.situacao === 'removida' ? '—' : h('b', null, vals(d.depois))))));
    pinta();
    abrirModal(`Comparação · ${b.registro || 'nova'} com ${a.registro || 'anterior'}`, [
      h('div', { class: 'msg info slim', id: 'cv-cmp-resumo' }, `${conta('valores')} cláusula(s) com valor diferente, ${conta('nova')} nova(s), ${conta('removida')} que saíram e ${conta('texto')} com texto alterado. Os valores são os números escritos na cláusula (pisos, percentuais, dias): confira o texto antes de aplicar na folha.`),
      h('label', { class: 'small', style: { display: 'block', marginBottom: '8px' } }, h('input', { type: 'checkbox', onchange: (e) => { mostrarIguais = e.target.checked; pinta(); } }), ` Mostrar as ${conta('igual')} iguais`),
      h('table', { class: 'tbl res', id: 'cv-cmp' }, h('thead', null, h('tr', null, h('th', null, 'Cláusula'), h('th', null, 'O que mudou'), h('th', null, `Antes (${a.registro || 'anterior'})`), h('th', null, `Agora (${b.registro || 'nova'})`))), corpo)], [], true);
  }

  await carregar(); desenha();
  return raiz;
}
