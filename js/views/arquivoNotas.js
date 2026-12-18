// apura. — Controladoria · Controle de entradas: as notas de compra que chegam e quem deu entrada.
// Dar entrada é rápido (número, fornecedor e emissão; a data e a hora entram sozinhas).
// A competência é o mês da entrada no apura. (o mês lá de cima).
import { h, icon, toast, fmtData, fmtDataHora, confirmar, compLonga } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { AVISO_EXCLUIR_NOTA } from '../store.js';

const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const numN = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const milhar = (s) => { const d = numN(s); return d ? Number(d).toLocaleString('pt-BR') : String(s || ''); };
const mesDe = (iso) => String(iso || '').slice(0, 7);
const rotMes = (ym) => { const [a, m] = ym.split('-'); return ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][Number(m) - 1] + '/' + a; };
const mesLongo = (ym) => { const t = compLonga(ym); return t.charAt(0).toUpperCase() + t.slice(1); };

export async function viewArquivoNotas({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa;
  const quem = () => S.perfil?.chamar || String(S.perfil?.nome || '').split(' ')[0] || 'Usuário';
  const [y, m] = S.comp.split('-').map(Number);
  const ini = new Date(y, m - 1, 1).toISOString(), fim = new Date(y, m, 1).toISOString();
  const raiz = h('div', { class: 'vin', id: 'arq' });
  const dh = new Date(); const ymHoje = `${dh.getFullYear()}-${String(dh.getMonth() + 1).padStart(2, '0')}`;
  let lista = [], forn = [], erro = '';
  let busca = '', mesEmissao = '', todosMeses = null; // todosMeses: resultado da busca em todos os meses
  async function carregar() {
    try { [lista, forn] = await Promise.all([store.notasArquivo(emp.id, { ini, fim }), store.fornecedoresArquivo(emp.id)]); erro = ''; } catch (e) { lista = []; forn = []; erro = e.message; }
  }
  const casa = (n) => {
    if (mesEmissao && mesDe(n.emissao) !== mesEmissao) return false;
    const b = busca.trim(); if (!b) return true;
    return /^\d[\d.\s-]*$/.test(b) ? numN(n.numero).includes(numN(b)) : sem(n.fornecedor).includes(sem(b));
  };

  // ---------------------------------------------------------------- tela
  const tb = h('tbody'); const rodape = h('div', { class: 'small muted', id: 'arq-rodape', style: { marginTop: '12px' } }); const aviso = h('div');
  const kpis = h('div', { class: 'arqkpis' });
  function desenhaKpis() {
    const hoje = new Date().toDateString();
    const nHoje = lista.filter((n) => new Date(n.entrada_em).toDateString() === hoje).length;
    const nForn = new Set(lista.map((n) => sem(n.fornecedor))).size;
    const k = (id, v, t) => h('div', { class: 'card kpi2', id }, h('strong', { class: 'num' }, String(v)), h('small', null, t));
    kpis.replaceChildren(k('arq-k-mes', lista.length, `entradas em ${mesLongo(S.comp)}`), k('arq-k-hoje', nHoje, 'entradas hoje'), k('arq-k-forn', nForn, 'fornecedores no mês'));
  }
  function desenhaLista() {
    const base = todosMeses || lista; const l = todosMeses ? todosMeses : base.filter(casa);
    aviso.replaceChildren();
    if (todosMeses) aviso.append(h('div', { class: 'msg info slim', id: 'arq-todos', style: { marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px' } },
      h('span', { style: { flex: 1 } }, `Resultado em todos os meses para “${busca}”: ${l.length} nota${l.length === 1 ? '' : 's'}.`), h('button', { class: 'btn ghost sm', onclick: () => { todosMeses = null; desenhaLista(); } }, `Voltar a ${mesLongo(S.comp)}`)));
    tb.replaceChildren(...l.map((n) => h('tr', { 'data-id': n.id },
      h('td', { class: 'num' }, fmtDataHora(n.entrada_em)),
      h('td', { class: 'num' }, h('b', null, milhar(n.numero))),
      h('td', null, h('div', { class: 'pcdesc' }, n.fornecedor)),
      h('td', { class: 'num' }, n.emissao ? fmtData(n.emissao) : '—'),
      h('td', null, n.criado_nome || '—', n.alterado_nome ? h('small', { class: 'muted', style: { display: 'block' } }, `alterada por ${n.alterado_nome}${n.alterado_em ? ' em ' + fmtDataHora(n.alterado_em) : ''}`) : null),
      h('td', { class: 'r' }, h('button', { class: 'arqmais', title: 'Editar ou excluir', 'aria-label': 'Editar ou excluir', onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, n); } }, '⋯')))));
    if (!l.length) {
      const temBusca = busca.trim() || mesEmissao;
      tb.append(h('tr', null, h('td', { colspan: 6 }, h('div', { class: 'allok', id: 'arq-vazio', style: { padding: '26px' } },
        todosMeses ? 'Nenhuma nota encontrada em nenhum mês.' : temBusca ? 'Nenhuma nota encontrada neste mês.' : `Nenhuma nota com entrada em ${mesLongo(S.comp)}. Use “+ Dar entrada” quando a nota chegar.`,
        !todosMeses && busca.trim() ? h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn ghost sm', id: 'arq-procurar-todos', onclick: procurarTodos }, 'Procurar em todos os meses?')) : null))));
    }
    rodape.textContent = todosMeses ? '' : `Mostrando ${l.length} de ${lista.length} entrada${lista.length === 1 ? '' : 's'} de ${mesLongo(S.comp)} · as mais recentes primeiro`;
  }
  async function procurarTodos() {
    try { const r = await store.notasArquivo(emp.id, { busca: busca.trim() }); todosMeses = r.filter(casa); desenhaLista(); } catch (e) { toast(e.message); }
  }
  async function recarregar() { await carregar(); if (todosMeses && busca.trim()) await procurarTodos(); desenhaKpis(); desenhaLista(); selMes(); }
  const sel = h('select', { class: 'input', id: 'arq-mes-emissao', style: { width: '150px' }, onchange: (e) => { mesEmissao = e.target.value; todosMeses = null; desenhaLista(); } });
  function selMes() {
    const meses = [...new Set(lista.map((n) => mesDe(n.emissao)).filter(Boolean))].sort().reverse();
    if (mesEmissao && !meses.includes(mesEmissao)) meses.unshift(mesEmissao);
    sel.replaceChildren(h('option', { value: '' }, 'Todos'), ...meses.map((k) => h('option', { value: k, selected: k === mesEmissao }, rotMes(k))));
  }
  let tBusca = null;
  const inpBusca = h('input', { class: 'input', id: 'arq-busca', placeholder: 'Buscar por número da NF-e ou fornecedor', oninput: (e) => { busca = e.target.value; todosMeses = null; clearTimeout(tBusca); tBusca = setTimeout(desenhaLista, 120); },
    onkeydown: (e) => { if (e.key === 'Enter' && busca.trim() && !lista.some(casa)) procurarTodos(); } });

  // ---------------------------------------------------------------- menu ⋯ (editar / excluir)
  function menu(btn, n) {
    document.querySelector('.arqmenu')?.remove();
    const r = btn.getBoundingClientRect();
    const box = h('div', { class: 'arqmenu', style: { top: (r.bottom + window.scrollY + 4) + 'px', left: Math.max(8, r.right + window.scrollX - 170) + 'px' } },
      h('button', { id: 'arq-editar', onclick: () => { box.remove(); darEntrada(n); } }, 'Editar'),
      h('button', { id: 'arq-excluir', class: 'perigo', onclick: async () => {
        box.remove();
        let pode = true; try { pode = await store.podeExcluirNotaArquivo(n.id); } catch { pode = true; }
        if (!pode) { avisoNaoPode(n); return; }
        if (!(await confirmar({ titulo: 'Excluir esta entrada?', texto: `NF-e ${milhar(n.numero)} de ${n.fornecedor}. Fica registrado que ${quem()} excluiu.`, ok: 'Excluir', perigo: true }))) return;
        try { await store.excluirNotaArquivo(n.id, quem()); toast('Entrada excluída.'); await recarregar(); } catch (e) { if (e.message === AVISO_EXCLUIR_NOTA) avisoNaoPode(n); else toast(e.message); }
      } }, 'Excluir'));
    document.body.appendChild(box);
    setTimeout(() => document.addEventListener('click', function f(ev) { if (!box.contains(ev.target)) { box.remove(); document.removeEventListener('click', f); } }), 0);
  }

  function avisoNaoPode(n) {
    abrirModal('Não dá para excluir', [h('div', { id: 'arq-nao-pode' },
      h('div', { class: 'msg warn slim' }, AVISO_EXCLUIR_NOTA),
      h('p', { class: 'small muted', style: { marginTop: '10px' } }, `NF-e ${milhar(n.numero)} de ${n.fornecedor} · entrada de ${n.criado_nome || '—'} em ${fmtDataHora(n.entrada_em)}.`))]);
  }

  // ---------------------------------------------------------------- Dar entrada (e editar)
  function darEntrada(nota = null) {
    const ed = !!nota; let feitas = 0; let dupOk = '';
    const msg = h('div', { class: 'msg slim hide', id: 'arq-msg' });
    const iNum = h('input', { class: 'input num', id: 'arq-num', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Ex.: 4518', value: nota ? nota.numero : '' });
    const iForn = h('input', { class: 'input', id: 'arq-forn', autocomplete: 'off', placeholder: 'Comece a digitar o nome', value: nota ? nota.fornecedor : '' });
    const iEm = h('input', { class: 'input num', id: 'arq-emissao', type: 'date', style: { maxWidth: '200px' }, value: nota?.emissao || '' });
    const sug = h('div', { class: 'arqsug', id: 'arq-sug' }); let opc = [], at = -1;
    const fecharSug = () => { sug.replaceChildren(); opc = []; at = -1; };
    const marcaSug = () => [...sug.children].forEach((c, i) => c.classList.toggle('on', i === at));
    function mostraSug() {
      const q = sem(iForn.value); if (!q) { fecharSug(); return; }
      opc = forn.filter((f) => sem(f.nome).includes(q) && sem(f.nome) !== q).slice(0, 6); at = opc.length ? 0 : -1;
      sug.replaceChildren(...opc.map((f, i) => h('div', { class: 'arqsugi' + (i === at ? ' on' : ''), onmousedown: (e) => { e.preventDefault(); escolhe(f); } }, h('span', null, f.nome), h('small', null, `${f.n} nota${f.n === 1 ? '' : 's'} já registrada${f.n === 1 ? '' : 's'}`))));
    }
    const escolhe = (f) => { iForn.value = f.nome; fecharSug(); iEm.focus(); };
    iForn.addEventListener('input', mostraSug); iForn.addEventListener('blur', () => setTimeout(fecharSug, 120));
    const agora = () => new Date();
    const ymAgora = () => { const d = agora(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
    const info = h('div', { class: 'arqinfo', id: 'arq-info' });
    const desenhaInfo = () => {
      if (ed) { info.replaceChildren(h('b', null, `Entrada: ${fmtDataHora(nota.entrada_em)}`), h('small', null, `por ${nota.criado_nome || '—'} · a data de entrada não muda · fica registrado que ${quem()} alterou`)); return; }
      const d = agora(); const ym = ymAgora();
      info.replaceChildren(h('b', null, `Entrada: ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (agora)`), h('small', null, `Vai para a competência ${mesLongo(ym)} · por ${quem()}${feitas ? ` · ${feitas} entrada${feitas === 1 ? '' : 's'} agora` : ''}`));
    };
    desenhaInfo(); const relogio = setInterval(() => { if (!document.body.contains(info)) clearInterval(relogio); else desenhaInfo(); }, 30000);
    const erroMsg = (t, cls = 'err') => { msg.className = `msg ${cls} slim`; msg.replaceChildren(...[].concat(t)); };
    async function salvar(continuar) {
      const numero = iNum.value.trim(); const fornecedor = iForn.value.trim().replace(/\s+/g, ' '); const emissao = iEm.value || null;
      if (!numN(numero)) { erroMsg('Informe o número da NF-e.'); iNum.focus(); return; }
      if (!fornecedor) { erroMsg('Informe o fornecedor.'); iForn.focus(); return; }
      if (emissao && emissao > new Date().toISOString().slice(0, 10)) { erroMsg('A data de emissão está no futuro. Confira.'); iEm.focus(); return; }
      // mesma nota (número + fornecedor) já registrada? avisa uma vez; Enter de novo salva mesmo assim
      const chave = numN(numero) + '|' + sem(fornecedor);
      if (dupOk !== chave) {
        const ja = (await store.notasArquivo(emp.id, { busca: numN(numero) }).catch(() => [])).filter((x) => x.id !== nota?.id && numN(x.numero) === numN(numero) && sem(x.fornecedor) === sem(fornecedor));
        if (ja.length) { dupOk = chave; erroMsg([h('b', null, `A NF-e ${milhar(numero)} de ${ja[0].fornecedor} já teve entrada em ${fmtDataHora(ja[0].entrada_em)}`), ja[0].criado_nome ? ` (por ${ja[0].criado_nome})` : '', '. Para salvar mesmo assim, clique em salvar de novo.'], 'warn'); return; }
      }
      try {
        if (ed) await store.salvarNotaArquivo({ id: nota.id, empresa_id: emp.id, numero, fornecedor, emissao, alterado_nome: quem() });
        else await store.salvarNotaArquivo({ empresa_id: emp.id, numero, fornecedor, emissao, criado_nome: quem() });
      } catch (e) { erroMsg(e.message); return; }
      dupOk = ''; feitas++;
      const fNome = forn.find((f) => sem(f.nome) === sem(fornecedor)); if (fNome) fNome.n++; else if (!ed) forn.push({ nome: fornecedor, n: 1 });
      if (!ed && ymAgora() !== S.comp) toast(`NF-e ${milhar(numero)} registrada em ${mesLongo(ymAgora())}, o mês da entrada.`);
      else toast(ed ? 'Nota alterada.' : `NF-e ${milhar(numero)} registrada.`);
      recarregar();
      if (continuar && !ed) { erroMsg(`✓ NF-e ${milhar(numero)} de ${fornecedor} registrada${ymAgora() !== S.comp ? ` em ${mesLongo(ymAgora())}` : ''}. Pode dar a próxima.`, 'ok'); iNum.value = ''; iForn.value = ''; iEm.value = ''; desenhaInfo(); iNum.focus(); return; }
      fechar();
    }
    const enter = (e) => {
      if (e.key === 'ArrowDown' && opc.length) { e.preventDefault(); at = (at + 1) % opc.length; marcaSug(); return; }
      if (e.key === 'ArrowUp' && opc.length) { e.preventDefault(); at = (at - 1 + opc.length) % opc.length; marcaSug(); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.target === iForn && opc.length && at >= 0) { escolhe(opc[at]); return; }
      salvar(true);
    };
    for (const i of [iNum, iForn, iEm]) i.addEventListener('keydown', enter);
    for (const i of [iNum, iForn]) i.addEventListener('input', () => { if (msg.classList.contains('err') || msg.classList.contains('warn')) msg.className = 'msg slim hide'; });
    const campo = (rot, el, extra = null) => h('label', { class: 'arqcampo' }, h('span', null, rot), el, extra);
    const fechar = abrirModal(ed ? 'Editar nota' : 'Dar entrada em nota', [
      h('p', { class: 'small muted', style: { margin: '-4px 0 14px' } }, ed ? 'Corrija o que precisar. A data e a hora da entrada ficam como estão.' : 'Três campos e Enter. A data e a hora entram sozinhas.'),
      campo('Número da NF-e', iNum), h('div', { class: 'arqfornw' }, campo('Fornecedor', iForn), sug), campo('Data de emissão', iEm), info, msg,
    ], ed ? [['Salvar alteração', () => salvar(false), 'primary']] : [['Salvar e fechar', () => salvar(false), 'ghost'], ['Salvar e dar outra (Enter)', () => salvar(true), 'primary']]);
    setTimeout(() => iNum.focus(), 50);
  }

  // ---------------------------------------------------------------- exportar
  function exportar() {
    const l = todosMeses || lista.filter(casa);
    if (!l.length) { toast('Nada para exportar.'); return; }
    baixar(gerarXlsx([{ nome: 'Controle de entradas', titulo: `Controle de entradas · ${emp.razao} · entradas de ${mesLongo(S.comp)}${busca.trim() ? ` · busca “${busca.trim()}”` : ''}`,
      colunas: [{ titulo: 'Entrada no apura.', largura: 18 }, { titulo: 'NF-e', largura: 12 }, { titulo: 'Fornecedor', largura: 42 }, { titulo: 'Emissão', largura: 12 }, { titulo: 'Quem deu entrada', largura: 18 }, { titulo: 'Alterada por', largura: 18 }],
      linhas: l.map((n) => [fmtDataHora(n.entrada_em), n.numero, n.fornecedor, n.emissao ? fmtData(n.emissao) : '', n.criado_nome || '', n.alterado_nome || '']) }], 'apura.'), `Controle de entradas ${S.comp.split('-').reverse().join('-')}.xlsx`);
  }

  await carregar();
  if (erro) { raiz.replaceChildren(cabecalho('Controle de entradas', 'Notas de compra que chegaram, com quem deu entrada e quando'), h('div', { class: 'msg err', id: 'arq-erro' }, erro)); return raiz; }
  desenhaKpis(); selMes(); desenhaLista();
  raiz.replaceChildren(
    cabecalho('Controle de entradas', 'Notas de compra que chegaram, com quem deu entrada e quando · competência pela data de entrada',
      [h('button', { class: 'btn ghost', id: 'arq-exportar', onclick: exportar }, icon('baixar', 14), ' Exportar lista'), h('button', { class: 'btn primary', id: 'arq-dar', onclick: () => darEntrada() }, '+ Dar entrada')]),
    ymHoje !== S.comp ? h('div', { class: 'msg info slim', id: 'arq-outro-mes', style: { marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
      h('span', { style: { flex: 1 } }, `Você está vendo as entradas de ${mesLongo(S.comp)}. As notas que você der entrada hoje vão para ${mesLongo(ymHoje)}.`),
      S.trocarComp ? h('button', { class: 'btn ghost sm', id: 'arq-ir-hoje', onclick: () => S.trocarComp(ymHoje) }, `Ver ${mesLongo(ymHoje)}`) : null) : null,
    kpis,
    h('div', { class: 'card arqfiltro' }, h('div', { class: 'arqbusca' }, icon('search', 16), inpBusca), h('label', { class: 'small muted arqmesl' }, 'Mês de emissão', sel), h('span', { class: 'small muted' }, `Entrada em ${mesLongo(S.comp)} (o mês lá de cima)`)),
    aviso,
    h('div', { class: 'tcard' }, h('table', { class: 'tbl arqtab', id: 'arq-lista' },
      h('thead', null, h('tr', null, h('th', null, 'Entrada no apura.'), h('th', null, 'NF-e'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', null, 'Quem deu entrada'), h('th'))), tb)),
    rodape);
  return raiz;
}
