// apura. — Monitoramento · Controle de entradas: as notas de compra que chegam e quem deu entrada.
// Dar entrada é rápido (número, fornecedor e emissão; a data e a hora entram sozinhas).
// A competência é o mês da entrada no apura. (o mês lá de cima).
import { h, icon, toast, fmtData, fmtDataHora, confirmar, compLonga } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { AVISO_EXCLUIR_NOTA } from '../store.js';
import { abrirFornecedores, lembrarEmpresaEntradas } from './monitoramento.js';

const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const numN = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const milhar = (s) => { const d = numN(s); return d ? Number(d).toLocaleString('pt-BR') : String(s || ''); };
const mesDe = (iso) => String(iso || '').slice(0, 7);
const rotMes = (ym) => { const [a, m] = ym.split('-'); return ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][Number(m) - 1] + '/' + a; };
const mesLongo = (ym) => { const t = compLonga(ym); return t.charAt(0).toUpperCase() + t.slice(1); };

export async function viewArquivoNotas({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa;
  lembrarEmpresaEntradas(emp.id);
  // estabelecimentos do grupo (matriz + filiais vinculadas): ver e dar entrada em cada um, ou em todos
  const todas = S.todasEmpresas || [];
  const ehFil = (e) => (e?.perfil_fiscal?.estab ? e.perfil_fiscal.estab === 'filial' : !!e?.cnpj && String(e.cnpj).slice(8, 12) !== '0001');
  const matriz = ehFil(emp) && emp.perfil_fiscal?.matriz_id ? (todas.find((x) => x.id === emp.perfil_fiscal.matriz_id) || emp) : emp;
  const grupo = [matriz, ...todas.filter((x) => x.id !== matriz.id && x.perfil_fiscal?.matriz_id === matriz.id).sort((a, b) => String(a.cnpj).localeCompare(String(b.cnpj)))];
  const rotEst = (e) => { const c = String(e.cnpj || '').replace(/\D/g, ''); const suf = c.length === 14 ? `${c.slice(8, 12)}-${c.slice(12)}` : ''; return `${e.id === matriz.id ? 'Matriz' : 'Filial'}${suf ? ' ' + suf : ''}${e.estabelecimento && !/^(matriz|filial)$/i.test(e.estabelecimento) ? ' · ' + e.estabelecimento : ''}`; };
  const estDe = (id) => grupo.find((x) => x.id === id);
  let alvo = (() => { try { const v = sessionStorage.getItem('apura.arq.est.' + matriz.id); if (v === 'todas' || grupo.some((x) => x.id === v)) return v; } catch { /* */ } return emp.id; })();
  const idsAlvo = () => (alvo === 'todas' ? grupo.map((x) => x.id) : [alvo]);
  const empAlvo = () => (alvo === 'todas' ? null : estDe(alvo) || emp);
  const quem = () => S.perfil?.chamar || String(S.perfil?.nome || '').split(' ')[0] || 'Usuário';
  const [y, m] = S.comp.split('-').map(Number);
  const ini = new Date(y, m - 1, 1).toISOString(), fim = new Date(y, m, 1).toISOString();
  const raiz = h('div', { class: 'vin', id: 'arq' });
  const dh = new Date(); const ymHoje = `${dh.getFullYear()}-${String(dh.getMonth() + 1).padStart(2, '0')}`;
  let lista = [], forn = [], erro = '';
  let busca = '', mesEmissao = '', todosMeses = null; // todosMeses: resultado da busca em todos os meses
  async function carregar() {
    // sugestão de fornecedor: os nomes do grupo inteiro (matriz e filiais), em qualquer estabelecimento
    try { [lista, forn] = await Promise.all([store.notasArquivo(idsAlvo(), { ini, fim }), store.fornecedoresArquivo(grupo.map((x) => x.id))]); erro = ''; } catch (e) { lista = []; forn = []; erro = e.message; }
  }
  // ordem e filtros das colunas
  let ord = { col: 'entrada', dir: -1 }; const filtro = { fornecedor: '', quem: '', est: '' };
  const valCol = { entrada: (n) => n.entrada_em || '', numero: (n) => Number(numN(n.numero)) || 0, est: (n) => (estDe(n.empresa_id) ? rotEst(estDe(n.empresa_id)) : ''), fornecedor: (n) => sem(n.fornecedor), emissao: (n) => n.emissao || '', quem: (n) => sem(n.criado_nome) };
  const passaFiltro = (n) => (!filtro.fornecedor || n.fornecedor === filtro.fornecedor) && (!filtro.quem || (n.criado_nome || '—') === filtro.quem) && (!filtro.est || n.empresa_id === filtro.est);
  const ordena = (l) => [...l].sort((a, b) => { const x = valCol[ord.col](a), y = valCol[ord.col](b); return (x < y ? -1 : x > y ? 1 : 0) * ord.dir || String(b.entrada_em).localeCompare(String(a.entrada_em)); });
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
    const base = todosMeses || lista; const l = ordena((todosMeses ? todosMeses : base.filter(casa)).filter(passaFiltro));
    aviso.replaceChildren();
    const ativos = [['fornecedor', 'Fornecedor', filtro.fornecedor], ['quem', 'Quem deu entrada', filtro.quem], ['est', 'Estabelecimento', filtro.est && estDe(filtro.est) ? rotEst(estDe(filtro.est)) : '']].filter((x) => x[2]);
    if (ativos.length) aviso.append(h('div', { class: 'arqfil', id: 'arq-filtros' }, h('span', { class: 'small muted' }, 'Filtrando:'), ...ativos.map(([k, r, v]) => h('button', { class: 'chip on', title: 'Tirar este filtro', onclick: () => { filtro[k] = ''; desenhaLista(); desenhaCabTab(); } }, `${r}: ${v} ×`)),
      h('button', { class: 'lnk', onclick: () => { filtro.fornecedor = ''; filtro.quem = ''; filtro.est = ''; desenhaLista(); desenhaCabTab(); } }, 'limpar filtros')));
    if (todosMeses) aviso.append(h('div', { class: 'msg info slim', id: 'arq-todos', style: { marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px' } },
      h('span', { style: { flex: 1 } }, `Resultado em todos os meses para “${busca}”: ${l.length} nota${l.length === 1 ? '' : 's'}.`), h('button', { class: 'btn ghost sm', onclick: () => { todosMeses = null; desenhaLista(); } }, `Voltar a ${mesLongo(S.comp)}`)));
    tb.replaceChildren(...l.map((n) => h('tr', { 'data-id': n.id },
      h('td', { class: 'num' }, fmtDataHora(n.entrada_em)),
      h('td', { class: 'num' }, h('b', null, milhar(n.numero))),
      alvo === 'todas' ? h('td', { class: 'arq-est' }, estDe(n.empresa_id) ? rotEst(estDe(n.empresa_id)) : '—') : null,
      h('td', null, h('div', { class: 'pcdesc' }, n.fornecedor)),
      h('td', { class: 'num' }, n.emissao ? fmtData(n.emissao) : '—'),
      h('td', null, n.criado_nome || '—', n.alterado_nome ? h('small', { class: 'muted', style: { display: 'block' } }, `alterada por ${n.alterado_nome}${n.alterado_em ? ' em ' + fmtDataHora(n.alterado_em) : ''}`) : null),
      h('td', { class: 'r' }, h('button', { class: 'arqmais', title: 'Editar ou excluir', 'aria-label': 'Editar ou excluir', onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, n); } }, '⋯')))));
    if (!l.length) {
      const temBusca = busca.trim() || mesEmissao;
      tb.append(h('tr', null, h('td', { colspan: alvo === 'todas' ? 7 : 6, 'data-vazio': '1' }, h('div', { class: 'allok', id: 'arq-vazio', style: { padding: '26px' } },
        todosMeses ? 'Nenhuma nota encontrada em nenhum mês.' : temBusca ? 'Nenhuma nota encontrada neste mês.' : `Nenhuma nota com entrada em ${mesLongo(S.comp)}. Use “+ Dar entrada” quando a nota chegar.`,
        !todosMeses && busca.trim() ? h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn ghost sm', id: 'arq-procurar-todos', onclick: procurarTodos }, 'Procurar em todos os meses?')) : null))));
    }
    rodape.textContent = todosMeses ? '' : `Mostrando ${l.length} de ${lista.length} entrada${lista.length === 1 ? '' : 's'} de ${mesLongo(S.comp)} · clique no título da coluna para ordenar`;
  }
  async function procurarTodos() {
    try { const r = await store.notasArquivo(idsAlvo(), { busca: busca.trim() }); todosMeses = r.filter(casa); desenhaLista(); } catch (e) { toast(e.message); }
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
    let estDaNota = nota ? nota.empresa_id : alvo === 'todas' ? '' : alvo;
    const msg = h('div', { class: 'msg slim hide', id: 'arq-msg' });
    const iNum = h('input', { class: 'input num', id: 'arq-num', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Ex.: 4518', value: nota ? nota.numero : '' });
    const iForn = h('input', { class: 'input', id: 'arq-forn', autocomplete: 'off', placeholder: 'Comece a digitar o nome', value: nota ? nota.fornecedor : '' });
    const iEm = h('input', { class: 'input num', id: 'arq-emissao', type: 'date', style: { maxWidth: '200px' }, value: nota?.emissao || '' });
    const sug = h('div', { class: 'arqsug', id: 'arq-sug' }); let opc = [], at = -1;
    const fecharSug = () => { sug.replaceChildren(); opc = []; at = -1; };
    const marcaSug = () => [...sug.children].forEach((c, i) => c.classList.toggle('on', i === at));
    function mostraSug() {
      const q = sem(iForn.value).trim(); if (q.length < 3) { fecharSug(); return; }  // só a partir da 3ª letra
      opc = forn.filter((f) => sem(f.nome).includes(q) && sem(f.nome) !== q).slice(0, 6); at = opc.length ? 0 : -1;
      sug.replaceChildren(...opc.map((f, i) => h('div', { class: 'arqsugi' + (i === at ? ' on' : ''), onmousedown: (e) => { e.preventDefault(); escolhe(f); } }, h('span', null, f.nome), h('small', null, `${f.n} nota${f.n === 1 ? '' : 's'} já registrada${f.n === 1 ? '' : 's'}${grupo.length > 1 ? ' no grupo' : ''}`))));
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
      // os três campos são obrigatórios: sem eles não salva, nem pelo Enter
      const falta = (el, t) => { [iNum, iForn, iEm].forEach((x) => x.classList.toggle('arqerr', x === el)); erroMsg(t); el.focus(); };
      if (!numN(numero)) { falta(iNum, 'Falta o número da NF-e.'); return; }
      if (!fornecedor) { falta(iForn, 'Falta o fornecedor.'); return; }
      if (!emissao || !/^(19|20)\d\d-\d\d-\d\d$/.test(emissao)) { falta(iEm, 'Falta a data de emissão completa (dia, mês e ano).'); return; }
      if (emissao > new Date().toISOString().slice(0, 10)) { falta(iEm, 'A data de emissão está no futuro. Confira.'); return; }
      [iNum, iForn, iEm].forEach((x) => x.classList.remove('arqerr'));
      // mesma nota (número + fornecedor) já registrada? avisa uma vez; Enter de novo salva mesmo assim
      const chave = numN(numero) + '|' + sem(fornecedor);
      if (dupOk !== chave) {
        if (!estDaNota) { erroMsg('Escolha o estabelecimento que recebeu a nota.'); iEst?.focus(); return; }
        const ja = (await store.notasArquivo(estDaNota, { busca: numN(numero) }).catch(() => [])).filter((x) => x.id !== nota?.id && numN(x.numero) === numN(numero) && sem(x.fornecedor) === sem(fornecedor));
        if (ja.length) { dupOk = chave; erroMsg([h('b', null, `A NF-e ${milhar(numero)} de ${ja[0].fornecedor} já teve entrada em ${fmtDataHora(ja[0].entrada_em)}`), ja[0].criado_nome ? ` (por ${ja[0].criado_nome})` : '', '. Para salvar mesmo assim, clique em salvar de novo.'], 'warn'); return; }
      }
      try {
        if (ed) await store.salvarNotaArquivo({ id: nota.id, empresa_id: estDaNota, numero, fornecedor, emissao, alterado_nome: quem() });
        else await store.salvarNotaArquivo({ empresa_id: estDaNota, numero, fornecedor, emissao, criado_nome: quem() });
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
      // Tab aceita o fornecedor sugerido e vai para a data de emissão
      if (e.key === 'Tab' && !e.shiftKey && e.target === iForn && opc.length && at >= 0) { e.preventDefault(); escolhe(opc[at]); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.target === iForn && opc.length && at >= 0) { escolhe(opc[at]); return; }
      salvar(true);
    };
    for (const i of [iNum, iForn, iEm]) i.addEventListener('keydown', enter);
    for (const i of [iNum, iForn, iEm]) i.addEventListener('input', () => { i.classList.remove('arqerr'); if (msg.classList.contains('err') || msg.classList.contains('warn')) msg.className = 'msg slim hide'; });
    const campo = (rot, el, extra = null) => h('label', { class: 'arqcampo' }, h('span', null, rot), el, extra);
    const iEst = grupo.length > 1 ? h('select', { class: 'input', id: 'arq-est-nota', onchange: (e) => { estDaNota = e.target.value; } },
      h('option', { value: '' }, 'Escolha o estabelecimento'), ...grupo.map((x) => h('option', { value: x.id, selected: x.id === estDaNota }, rotEst(x)))) : null;
    const fechar = abrirModal(ed ? 'Editar nota' : 'Dar entrada em nota', [
      h('p', { class: 'small muted', style: { margin: '-4px 0 14px' } }, ed ? 'Corrija o que precisar. A data e a hora da entrada ficam como estão.' : 'Número, fornecedor e data de emissão, depois Enter. A data e a hora da entrada vêm sozinhas.'),
      iEst ? campo('Estabelecimento que recebeu', iEst) : null,
      campo('Número da NF-e', iNum), h('div', { class: 'arqfornw' }, campo('Fornecedor', iForn, h('small', { class: 'arqdica' }, 'Tab aceita a sugestão')), sug), campo('Data de emissão', iEm), info, msg,
    ], ed ? [['Salvar alteração', () => salvar(false), 'primary']] : [['Salvar e fechar', () => salvar(false), 'ghost'], ['Salvar e dar outra (Enter)', () => salvar(true), 'primary']]);
    setTimeout(() => (iEst && !estDaNota ? iEst : iNum).focus(), 50);
  }

  // ---------------------------------------------------------------- exportar
  function exportar() {
    const l = todosMeses || lista.filter(casa);
    if (!l.length) { toast('Nada para exportar.'); return; }
    baixar(gerarXlsx([{ nome: 'Controle de entradas', titulo: `Controle de entradas · ${emp.razao}${grupo.length > 1 ? ' · ' + (alvo === 'todas' ? 'todos os estabelecimentos' : rotEst(empAlvo())) : ''} · entradas de ${mesLongo(S.comp)}${busca.trim() ? ` · busca “${busca.trim()}”` : ''}`,
      colunas: [{ titulo: 'Entrada no apura.', largura: 18 }, { titulo: 'Estabelecimento', largura: 22 }, { titulo: 'NF-e', largura: 12 }, { titulo: 'Fornecedor', largura: 42 }, { titulo: 'Emissão', largura: 12 }, { titulo: 'Quem deu entrada', largura: 18 }, { titulo: 'Alterada por', largura: 18 }],
      linhas: l.map((n) => [fmtDataHora(n.entrada_em), estDe(n.empresa_id) ? rotEst(estDe(n.empresa_id)) : '', n.numero, n.fornecedor, n.emissao ? fmtData(n.emissao) : '', n.criado_nome || '', n.alterado_nome || '']) }], 'apura.'), `Controle de entradas ${S.comp.split('-').reverse().join('-')}.xlsx`);
  }

  await carregar();
  if (erro) { raiz.replaceChildren(cabecalho('Controle de entradas', 'Notas de compra que chegaram, com quem deu entrada e quando'), h('div', { class: 'msg err', id: 'arq-erro' }, erro)); return raiz; }
  desenhaKpis(); selMes(); desenhaLista();
  const selEst = grupo.length > 1 ? h('label', { class: 'arqest' }, h('span', { class: 'small muted' }, 'Estabelecimento'),
    h('select', { class: 'input', id: 'arq-est', onchange: async (e) => { alvo = e.target.value; filtro.est = ''; try { sessionStorage.setItem('apura.arq.est.' + matriz.id, alvo); } catch { /* */ } todosMeses = null; await recarregar(); desenhaCabTab(); } },
      h('option', { value: 'todas', selected: alvo === 'todas' }, `Todas (grupo · ${grupo.length})`), ...grupo.map((x) => h('option', { value: x.id, selected: x.id === alvo }, rotEst(x))))) : null;
  const trCab = h('tr');
  // título da coluna: clique ordena; ▾ abre o filtro (fornecedor, quem deu entrada, estabelecimento)
  function menuFiltro(btn, k) {
    document.querySelector('.arqmenu')?.remove();
    const base = (todosMeses || lista.filter(casa));
    const cont = new Map(); for (const n of base) { const v = k === 'est' ? n.empresa_id : k === 'quem' ? (n.criado_nome || '—') : n.fornecedor; cont.set(v, (cont.get(v) || 0) + 1); }
    const rot = (v) => (k === 'est' ? (estDe(v) ? rotEst(estDe(v)) : '—') : v);
    const r = btn.getBoundingClientRect();
    const box = h('div', { class: 'arqmenu arqfmenu', id: 'arq-fmenu', style: { top: (r.bottom + window.scrollY + 4) + 'px', left: Math.max(8, r.left + window.scrollX - 8) + 'px' } },
      h('button', { class: !filtro[k] ? 'on' : '', onclick: () => { filtro[k] = ''; box.remove(); desenhaLista(); desenhaCabTab(); } }, 'Todos'),
      ...[...cont.entries()].sort((a, b) => String(rot(a[0])).localeCompare(String(rot(b[0])))).map(([v, q]) => h('button', { class: filtro[k] === v ? 'on' : '', onclick: () => { filtro[k] = v; box.remove(); desenhaLista(); desenhaCabTab(); } }, h('span', null, rot(v)), h('small', null, String(q)))));
    document.body.appendChild(box);
    setTimeout(() => document.addEventListener('click', function f(ev) { if (!box.contains(ev.target)) { box.remove(); document.removeEventListener('click', f); } }), 0);
  }
  const th = (k, t, filtra) => h('th', { class: 'arqth' + (ord.col === k ? ' on' : '') + (filtra && filtro[filtra] ? ' fil' : '') },
    h('button', { type: 'button', class: 'arqord', id: 'arq-ord-' + k, title: 'Ordenar', onclick: () => { ord = { col: k, dir: ord.col === k ? -ord.dir : (k === 'entrada' || k === 'emissao' ? -1 : 1) }; desenhaLista(); desenhaCabTab(); } }, t, h('i', null, ord.col === k ? (ord.dir > 0 ? '▲' : '▼') : '')),
    filtra ? h('button', { type: 'button', class: 'arqfil-b', id: 'arq-fil-' + filtra, title: 'Filtrar', onclick: (e) => { e.stopPropagation(); menuFiltro(e.currentTarget, filtra); } }, '▾') : null);
  const desenhaCabTab = () => trCab.replaceChildren(th('entrada', 'Entrada no apura.'), th('numero', 'NF-e'), alvo === 'todas' ? th('est', 'Estabelecimento', 'est') : null, th('fornecedor', 'Fornecedor', 'fornecedor'), th('emissao', 'Emissão'), th('quem', 'Quem deu entrada', 'quem'), h('th'));
  desenhaCabTab();
  raiz.replaceChildren(
    cabecalho('Controle de entradas', 'Notas de compra que chegaram, com quem deu entrada e quando · competência pela data de entrada',
      [selEst, h('button', { class: 'btn ghost', id: 'arq-cadforn', title: 'Nome e CNPJ dos fornecedores (para cruzar com o SPED e a Captura)', onclick: () => abrirFornecedores({ S, emp, ids: grupo.map((x) => x.id) }) }, icon('users', 14), ' Cadastrar fornecedor'), h('button', { class: 'btn ghost', id: 'arq-exportar', onclick: exportar }, icon('baixar', 14), ' Exportar lista'), h('button', { class: 'btn primary', id: 'arq-dar', onclick: () => darEntrada() }, '+ Dar entrada')]),
    ymHoje !== S.comp ? h('div', { class: 'msg info slim', id: 'arq-outro-mes', style: { marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
      h('span', { style: { flex: 1 } }, `Você está vendo as entradas de ${mesLongo(S.comp)}. As notas que você der entrada hoje vão para ${mesLongo(ymHoje)}.`),
      S.trocarComp ? h('button', { class: 'btn ghost sm', id: 'arq-ir-hoje', onclick: () => S.trocarComp(ymHoje) }, `Ver ${mesLongo(ymHoje)}`) : null) : null,
    kpis,
    h('div', { class: 'card arqfiltro' }, h('div', { class: 'arqbusca' }, icon('search', 16), inpBusca), h('label', { class: 'small muted arqmesl' }, 'Mês de emissão', sel), h('span', { class: 'small muted' }, `Entrada em ${mesLongo(S.comp)} (o mês lá de cima)`)),
    aviso,
    h('div', { class: 'tcard' }, h('table', { class: 'tbl arqtab', id: 'arq-lista' },
      h('thead', null, trCab), tb)),
    rodape);
  return raiz;
}
