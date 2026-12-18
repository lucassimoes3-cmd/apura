// apura. — 1.21.0: “Gerar contribuições” na página PIS e COFINS.
// Importa o SPED Fiscal da matriz e das filiais, pergunta o que falta e gera a EFD-Contribuições do mês para validar no PVA.
import { h, icon, toast, compLonga } from '../ui.js';
import { lerZip } from '../fiscal/leitura.js';
import { baixar } from '../fiscal/xlsx.js';
import { codificar } from '../fiscal/contrib.js';
import { lerFiscalParaContrib, juntarEstabs, resumoCfops, gerarContribDoFiscal, validarEstrutura, cstSaidaPadrao, creditoPadrao, natCredito, NOME_CST, NOME_NAT, CONTAS_PADRAO, DISTRIB } from '../fiscal/gerarcontrib.js';

const fmtCNPJ = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const brl = (v) => 'R$ ' + (Math.round((v || 0) * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const so = (x) => String(x || '').replace(/\D/g, '');
const valor = (s) => { const t = String(s ?? '').trim(); if (!t) return 0; return Number(t.replace(/\./g, '').replace(',', '.')) || 0; };
const fmtValor = (n) => (n ? (Math.round(n * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const regimeDe = (emp) => (/real/i.test(emp.regime || '') ? 'real' : /presumido/i.test(emp.regime || '') ? 'presumido' : '');

// lê .txt e .zip (com zip dentro de zip) e devolve um estabelecimento por arquivo de SPED Fiscal
async function lerArquivos(files, prog) {
  const fila = [...files].map((f) => ({ nome: f.name, ler: async () => new Uint8Array(await f.arrayBuffer()) }));
  const lidos = [], ignorados = [];
  let n = 0;
  while (fila.length) {
    const e = fila.shift(); n++; prog(n, n + fila.length, e.nome.split(' › ').pop());
    try {
      const b = await e.ler();
      if (/\.zip$/i.test(e.nome)) { for (const z of await lerZip(b)) if (/\.(txt|zip)$/i.test(z.nome)) fila.push({ nome: e.nome + ' › ' + z.nome, ler: async () => z.bytes }); continue; }
      if (!/\.txt$/i.test(e.nome)) { ignorados.push(e.nome); continue; }
      lidos.push(lerFiscalParaContrib(b, e.nome.split(' › ').pop()));
    } catch (err) { ignorados.push(`${e.nome.split(' › ').pop()}: ${err.message}`); }
    await new Promise((ok) => setTimeout(ok, 0));
  }
  return { lidos, ignorados };
}

export async function telaGerarContrib({ S, cabecalho, voltar }) {
  const emp = S.empresa; const raiz = h('div', { class: 'vin', id: 'gc' });
  const perfil = emp.perfil_fiscal || {}; const guard = perfil.contrib || {};
  const W = { estabs: [], arquivos: [], regime: regimeDe(emp), tipo: '0', recibo: '', excluirIcms: guard.excluirIcms !== false, fretes: guard.fretes !== false, cst: { ...(guard.cst || {}) }, credito: { ...(guard.credito || {}) }, porEstab: {}, aluguelMaq: '', servicos: '', depreciacao: guard.depreciacao || '', saldoAnt: { pis: '', cof: '', per: '' }, contas: {}, semMov: false };
  for (const [k, [cod, nome]] of Object.entries(CONTAS_PADRAO)) W.contas[k] = { cod: guard.contas?.[k]?.cod ?? cod, nome: guard.contas?.[k]?.nome ?? nome };
  const corpo = h('div');
  const desenha = () => corpo.replaceChildren(...(W.estabs.length ? passos() : [importar()]).filter(Boolean));

  // ---------------------------------------------------------------- 1. arquivos
  function importar() {
    const st = h('div', { class: 'small muted', style: { marginTop: '8px' } });
    const inp = h('input', { type: 'file', accept: '.txt,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
    async function receber(files) {
      if (!files?.length) return;
      st.replaceChildren(h('div', { class: 'prog' }, h('i', { style: { width: '5%' } })), h('span', null, 'Lendo os arquivos…'));
      const bar = st.querySelector('.prog i');
      const { lidos, ignorados } = await lerArquivos(files, (a, t, nm) => { bar.style.width = Math.round(100 * a / t) + '%'; st.lastChild.textContent = `Lendo ${a} de ${t} · ${nm}`; });
      const todos = [...W.arquivos, ...lidos];
      if (!todos.length) { st.textContent = 'Nenhum SPED Fiscal reconhecido. ' + (ignorados.length ? 'Não lidos: ' + ignorados.slice(0, 3).join('; ') : ''); return; }
      const J = juntarEstabs(todos);
      if (J.erros.length) { st.textContent = J.erros.join(' '); return; }
      const raizEmp = so(emp.cnpj).slice(0, 8);
      if (raizEmp && J.raiz !== raizEmp) { st.textContent = `Os arquivos são de outra empresa (CNPJ ${J.raiz}…). Abra a empresa certa e importe de novo.`; return; }
      W.arquivos = todos; W.estabs = J.estabs; W.comp = J.comp; W.ignorados = ignorados; W.repetidos = J.repetidos;
      await preencher();
      desenha();
      if (ignorados.length) toast(`${ignorados.length} arquivo(s) não lido(s): ${ignorados.slice(0, 2).join('; ')}`);
    }
    W.receber = receber;
    const drop = h('div', { class: 'drop', id: 'gc-drop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); receber(e.dataTransfer.files); } },
      icon('upload', 28), h('b', null, 'Solte aqui o SPED Fiscal do mês'), h('span', null, 'Da matriz e de cada filial: .txt ou .zip, vários de uma vez. O apura. separa por estabelecimento e usa o último arquivo de cada um.'), inp);
    return h('div', null, drop, st,
      h('div', { class: 'card', style: { marginTop: '16px', padding: '18px 22px' } }, h('b', null, 'Como funciona'),
        h('ol', { class: 'small', style: { margin: '10px 0 0 18px', lineHeight: '1.9' } },
          h('li', null, 'Você importa o SPED Fiscal da matriz e das filiais. Se faltar alguma filial do cadastro, o apura. pergunta.'),
          h('li', null, 'O regime vem do cadastro da empresa. No Lucro Real, o apura. pergunta os créditos sem nota: energia, aluguéis, serviços, depreciação e saldo do mês anterior.'),
          h('li', null, 'Você confere o CST de cada CFOP de saída e quais entradas dão crédito.'),
          h('li', null, 'O apura. gera o TXT da EFD-Contribuições para você validar no PVA antes de transmitir.'))));
  }

  // valores do mês: planilha do PIS e COFINS (se já apurada) e o que foi respondido no mês anterior
  async function preencher() {
    let P = null;
    try { const l = (await S.store.modulosFeitos(emp.id, 'piscofins')).filter((r) => String(r.competencia).slice(0, 7) === W.comp); P = (l.find((r) => r.status === 'concluida') || l[0])?.dados?.P || null; } catch { /* sem planilha */ }
    W.daPlanilha = !!P;
    const porSuf = Object.fromEntries((P?.filiais || []).map((f) => [f.suf, f]));
    for (const E of W.estabs) {
      const g = guard.porEstab?.[E.cnpj] || {}; const f = porSuf[E.cnpj.slice(8)];
      const alug = (P?.alugueis || []).find((a) => f && a.filial && a.filial === f.rot && so(a.cnpj).length === 14);
      W.porEstab[E.cnpj] = {
        energia: fmtValor(E.matriz ? (P?.compCred?.energia?.G || 0) : (f?.S || 0)),
        aluguel: fmtValor(f?.O || 0),
        locCnpj: alug ? so(alug.cnpj) : g.locCnpj || '', locNome: alug ? alug.titular || '' : g.locNome || '',
        energiaCnpj: g.energiaCnpj || DISTRIB[E.uf]?.[0] || '', energiaNome: g.energiaNome || DISTRIB[E.uf]?.[1] || '',
      };
    }
    if (P) { W.aluguelMaq = fmtValor(P.compCred?.aluguel_maq?.G || 0); W.servicos = fmtValor(P.compCred?.servicos_pj?.G || 0); W.depreciacao = fmtValor(P.compCred?.depreciacao?.G || 0) || W.depreciacao; }
  }

  // ---------------------------------------------------------------- 2. perguntas, conferência e geração
  function passos() {
    const R = resumoCfops(W.estabs);
    const raizEmp = W.estabs[0].cnpj.slice(0, 8);
    const doCadastro = (S.todasEmpresas || S.empresas || []).filter((e) => so(e.cnpj).slice(0, 8) === raizEmp);
    const faltam = doCadastro.filter((e) => !W.estabs.some((x) => x.cnpj === so(e.cnpj)));
    const semMatriz = !W.estabs.some((e) => e.matriz);
    const inpMais = h('input', { type: 'file', accept: '.txt,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => W.receber(e.target.files) });
    const secao = (n, titulo, sub, ...filhos) => h('div', { class: 'card gcsec' }, h('div', { class: 'gch' }, h('span', { class: 'gcn' }, n), h('div', null, h('b', null, titulo), sub ? h('small', null, sub) : null)), ...filhos);
    const campoValor = (obj, k, ph = '0,00', id) => h('input', { class: 'input num', id, inputmode: 'decimal', placeholder: ph, value: obj[k] || '', oninput: (e) => { obj[k] = e.target.value; } });

    // estabelecimentos
    const est = secao('1', `Estabelecimentos · ${compLonga(W.comp)}`, `${W.estabs.length} SPED Fiscal lido(s)${W.repetidos ? `, ${W.repetidos} repetido(s): vale o último` : ''}`,
      h('table', { class: 'tbl gctab', id: 'gc-estabs' }, h('thead', null, h('tr', null, h('th', null, 'Estabelecimento'), h('th', null, 'CNPJ'), h('th', { class: 'r' }, 'Notas de saída'), h('th', { class: 'r' }, 'Notas de entrada'), h('th', { class: 'r' }, 'CT-e'))),
        h('tbody', null, ...W.estabs.map((E) => h('tr', null, h('td', null, h('b', null, E.matriz ? 'Matriz' : `Filial ${E.cnpj.slice(8, 12)}`), h('small', { class: 'muted', style: { display: 'block' } }, `${E.uf} · ${E.arq}`)), h('td', null, fmtCNPJ(E.cnpj)), h('td', { class: 'r' }, String(E.docs.sai)), h('td', { class: 'r' }, String(E.docs.ent)), h('td', { class: 'r' }, String(E.docs.cte)))))),
      semMatriz ? h('div', { class: 'msg warn slim', id: 'gc-sem-matriz' }, 'O SPED Fiscal da matriz não veio. A escrituração é da empresa toda e sai no CNPJ da matriz: anexe o arquivo dela.') : null,
      faltam.length ? h('div', { class: 'msg warn slim', id: 'gc-faltam' }, h('div', null, h('b', null, `${faltam.length} filial(is) do cadastro sem arquivo: `), faltam.slice(0, 8).map((e) => e.estabelecimento || fmtCNPJ(e.cnpj)).join(', '), faltam.length > 8 ? ` e mais ${faltam.length - 8}` : '', '. Elas tiveram movimento no mês?'),
        h('div', { class: 'gcrow' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => inpMais.click() }, 'Anexar os arquivos delas'),
          h('label', { class: 'gcchk' }, h('input', { type: 'checkbox', id: 'gc-semmov', checked: W.semMov, onchange: (e) => { W.semMov = e.target.checked; } }), 'Não tiveram movimento'))) : null,
      h('div', { class: 'gcrow' }, inpMais, h('button', { class: 'btn ghost sm', id: 'gc-mais', type: 'button', onclick: () => inpMais.click() }, '+ Anexar mais arquivos'),
        h('button', { class: 'lnk', type: 'button', onclick: () => { W.estabs = []; W.arquivos = []; desenha(); } }, 'Começar de novo')));

    // escrituração
    const radio = (nome, val, rot, sub) => h('label', { class: 'pcop' + (W[nome] === val ? ' on' : '') }, h('input', { type: 'radio', name: 'gc-' + nome, value: val, checked: W[nome] === val, onchange: () => { W[nome] = val; desenha(); } }), h('div', null, h('b', null, rot), sub ? h('small', null, sub) : null));
    const escr = secao('2', 'Escrituração', null,
      h('div', { class: 'gcops' }, radio('tipo', '0', 'Original', 'Primeira entrega do mês'), radio('tipo', '1', 'Retificadora', 'Substitui uma já transmitida')),
      W.tipo === '1' ? h('label', { class: 'gcval' }, h('span', null, 'Recibo da escrituração anterior'), h('input', { class: 'input', id: 'gc-recibo', value: W.recibo, oninput: (e) => { W.recibo = e.target.value; } })) : null,
      h('div', { class: 'gcops', style: { marginTop: '10px' } }, radio('regime', 'real', 'Lucro Real', 'Não cumulativo: 1,65% e 7,6%, com créditos'), radio('regime', 'presumido', 'Lucro Presumido', 'Cumulativo: 0,65% e 3%, sem créditos')),
      !W.regime ? h('div', { class: 'msg warn slim', id: 'gc-regime' }, `O cadastro da empresa está como ${emp.regime || 'sem regime'}. Escolha o regime acima${/simples/i.test(emp.regime || '') ? ': o Simples Nacional não entrega a EFD-Contribuições' : ''}.`)
        : regimeDe(emp) && W.regime !== regimeDe(emp) ? h('div', { class: 'msg warn slim' }, `O cadastro diz ${emp.regime}. Confira antes de gerar.`) : h('div', { class: 'small muted', style: { marginTop: '6px' } }, `Regime puxado do cadastro: ${emp.regime}.`),
      h('label', { class: 'gcchk', style: { marginTop: '10px' } }, h('input', { type: 'checkbox', id: 'gc-icms', checked: W.excluirIcms, onchange: (e) => { W.excluirIcms = e.target.checked; } }), 'Tirar o ICMS destacado da base (STF, Tema 69), nos débitos e nos créditos'));

    // créditos (Lucro Real)
    const temCte = W.estabs.some((E) => E.cte.length);
    const cred = W.regime === 'real' ? secao('3', 'Créditos sem nota', W.daPlanilha ? 'Valores puxados da planilha do PIS e COFINS do mês. Confira.' : 'Informe os valores do mês. Deixe em branco o que não tiver.',
      h('table', { class: 'tbl gctab', id: 'gc-cred' }, h('thead', null, h('tr', null, h('th', null, 'Estabelecimento'), h('th', null, 'Energia elétrica'), h('th', null, 'Aluguel de prédio (PJ)'), h('th', null, 'CNPJ do locador'), h('th', null, 'Nome do locador'))),
        h('tbody', null, ...W.estabs.map((E) => { const q = W.porEstab[E.cnpj] ||= {}; return h('tr', null, h('td', null, E.matriz ? 'Matriz' : `Filial ${E.cnpj.slice(8, 12)}`), h('td', null, campoValor(q, 'energia', '0,00', `gc-en-${E.cnpj}`)), h('td', null, campoValor(q, 'aluguel', '0,00', `gc-al-${E.cnpj}`)), h('td', null, h('input', { class: 'input', placeholder: 'só números', value: q.locCnpj || '', oninput: (e) => { q.locCnpj = e.target.value; } })), h('td', null, h('input', { class: 'input', value: q.locNome || '', oninput: (e) => { q.locNome = e.target.value; } }))); }))),
      h('div', { class: 'small muted' }, 'A energia vai em nome da distribuidora do estado (Energisa na PB, Neoenergia Pernambuco na PE). Aluguel sem CNPJ do locador entra como ajuste de crédito.'),
      h('div', { class: 'gcgrid' },
        h('label', { class: 'gcval' }, h('span', null, 'Aluguéis de máquinas e equipamentos'), campoValor(W, 'aluguelMaq', '0,00', 'gc-maq')),
        h('label', { class: 'gcval' }, h('span', null, 'Serviços de PJ usados como insumo'), campoValor(W, 'servicos', '0,00', 'gc-serv')),
        h('label', { class: 'gcval' }, h('span', null, 'Depreciação de máquinas (encargo do mês)'), campoValor(W, 'depreciacao', '0,00', 'gc-dep'))),
      temCte ? h('label', { class: 'gcchk' }, h('input', { type: 'checkbox', id: 'gc-fretes', checked: W.fretes, onchange: (e) => { W.fretes = e.target.checked; } }), `Crédito dos fretes nos CT-e de entrada (${W.estabs.reduce((t, E) => t + E.cte.length, 0)} no mês)`) : null,
      h('div', { class: 'gcsub' }, h('b', null, 'Saldo credor do mês anterior'), h('small', null, 'O que sobrou de crédito no mês anterior (registros 1100 e 1500 da última EFD-Contribuições).')),
      h('div', { class: 'gcgrid' },
        h('label', { class: 'gcval' }, h('span', null, 'PIS'), campoValor(W.saldoAnt, 'pis', '0,00', 'gc-sdpis')),
        h('label', { class: 'gcval' }, h('span', null, 'COFINS'), campoValor(W.saldoAnt, 'cof', '0,00', 'gc-sdcof')),
        h('label', { class: 'gcval' }, h('span', null, 'Mês de origem (MM/AAAA)'), h('input', { class: 'input', id: 'gc-sdper', placeholder: 'MM/AAAA', value: W.saldoAnt.per, oninput: (e) => { W.saldoAnt.per = e.target.value; } })))) : null;

    // CFOPs
    const selCst = (cf) => h('select', { class: 'input', 'data-cf': cf, onchange: (e) => { W.cst[cf] = e.target.value; } }, ...Object.entries(NOME_CST).filter(([k]) => k !== '02' && k !== '05').sort((a, b) => a[0].localeCompare(b[0])).map(([k, nm]) => h('option', { value: k, selected: (W.cst[cf] || cstSaidaPadrao(cf)) === k }, `${k} · ${nm}`)));
    const tabSai = h('table', { class: 'tbl gctab', id: 'gc-saidas' }, h('thead', null, h('tr', null, h('th', null, 'CFOP'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, 'ICMS'), h('th', null, 'CST do PIS/COFINS'))),
      h('tbody', null, ...R.saidas.map((x) => h('tr', null, h('td', null, x.cf), h('td', { class: 'r' }, brl(x.opr)), h('td', { class: 'r' }, brl(x.icms)), h('td', null, selCst(x.cf))))));
    const tabEnt = W.regime === 'real' ? h('table', { class: 'tbl gctab', id: 'gc-entradas' }, h('thead', null, h('tr', null, h('th', null, 'CFOP'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, 'Base do crédito'), h('th', null, 'Gera crédito?'))),
      h('tbody', null, ...R.entradas.map((x) => { const on = x.cf in W.credito ? W.credito[x.cf] : creditoPadrao(x.cf); return h('tr', null, h('td', null, x.cf), h('td', { class: 'r' }, brl(x.opr)), h('td', { class: 'r' }, brl(W.excluirIcms ? x.base : x.base + x.icms)), h('td', null, h('label', { class: 'gcchk' }, h('input', { type: 'checkbox', 'data-cf': x.cf, checked: on, onchange: (e) => { W.credito[x.cf] = e.target.checked; } }), on ? NOME_NAT[natCredito(x.cf)] : 'Sem crédito'))); }))) : null;
    const pf = W.estabs.reduce((t, E) => t + E.entPf, 0);
    const cfops = secao(W.regime === 'real' ? '4' : '3', 'Conferência dos CFOPs', 'O apura. já marcou o padrão. Mude só o que for diferente na sua empresa (ex.: produto monofásico).',
      h('div', { class: 'gcsub' }, h('b', null, 'Saídas')), tabSai,
      tabEnt ? h('div', { class: 'gcsub' }, h('b', null, 'Entradas'), h('small', null, 'Só as entradas com crédito vão para o arquivo. Compras de pessoa física não dão crédito.' + (pf ? ` Ficaram de fora ${brl(pf)} de pessoa física.` : ''))) : null, tabEnt);

    // contas contábeis
    const contas = h('details', { class: 'card gcsec', id: 'gc-contas' }, h('summary', null, h('b', null, 'Contas contábeis'), h('small', { class: 'muted' }, ' · o PVA pede no Lucro Real. Use os códigos do plano de contas da empresa.')),
      ...Object.keys(CONTAS_PADRAO).filter((k) => W.regime === 'real' || k === 'vendas').map((k) => h('div', { class: 'pccta' }, h('span', null, { vendas: 'Receita de vendas', compras: 'Compras (mercadorias e insumos)', fretes: 'Fretes sobre compras', energia: 'Energia elétrica', aluguel: 'Aluguéis de prédios', aluguel_maq: 'Aluguéis de máquinas', servicos: 'Serviços de PJ (insumo)', depreciacao: 'Depreciação' }[k]),
        h('input', { class: 'input', placeholder: 'código', value: W.contas[k].cod, oninput: (e) => { W.contas[k].cod = e.target.value.trim(); } }), h('input', { class: 'input', placeholder: 'nome da conta', value: W.contas[k].nome, oninput: (e) => { W.contas[k].nome = e.target.value; } }))));

    const res = h('div', { id: 'gc-res' });
    const btn = h('button', { class: 'btn primary', id: 'gc-gerar', onclick: () => gerar(res) }, 'Gerar SPED Contribuições');
    return [est, escr, cred, cfops, contas, h('div', { class: 'card gcsec gcpe' }, h('div', { class: 'small muted' }, 'O TXT sai pronto para o PVA. Valide nele antes de transmitir.'), btn), res];
  }

  async function gerar(res) {
    if (!W.regime) { toast('Escolha o regime (Lucro Real ou Presumido).'); return; }
    if (!W.estabs.some((e) => e.matriz)) { toast('Anexe o SPED Fiscal da matriz.'); return; }
    const raizEmp = W.estabs[0].cnpj.slice(0, 8);
    const faltam = (S.todasEmpresas || S.empresas || []).filter((e) => so(e.cnpj).slice(0, 8) === raizEmp && !W.estabs.some((x) => x.cnpj === so(e.cnpj)));
    if (faltam.length && !W.semMov) { toast('Algumas filiais do cadastro estão sem arquivo: anexe os arquivos delas ou marque que não tiveram movimento.'); document.getElementById('gc-faltam')?.scrollIntoView({ block: 'center' }); return; }
    if (W.tipo === '1' && !W.recibo.trim()) { toast('Informe o recibo da escrituração anterior (retificadora).'); return; }
    const sp = W.saldoAnt; const per = so(sp.per);
    if ((valor(sp.pis) || valor(sp.cof)) && per.length !== 6) { toast('Informe o mês de origem do saldo credor (MM/AAAA).'); return; }
    const contador = await S.store.preench('contador').catch(() => null);
    const porEstab = Object.fromEntries(Object.entries(W.porEstab).map(([k, q]) => [k, { ...q, energia: valor(q.energia), aluguel: valor(q.aluguel) }]));
    const g = gerarContribDoFiscal({ estabs: W.estabs, emp, contador, regime: W.regime, tipo: W.tipo, recibo: W.recibo, cst: W.cst, credito: W.credito, excluirIcms: W.excluirIcms, fretes: W.fretes, porEstab,
      aluguelMaq: valor(W.aluguelMaq), servicos: valor(W.servicos), depreciacao: valor(W.depreciacao), saldoAnt: { pis: valor(sp.pis), cof: valor(sp.cof), per }, contas: W.contas });
    const erros = validarEstrutura(g.texto);
    const r = g.resumo; const a = r.ap;
    const nome = `EFD-Contribuicoes-${W.comp.split('-').reverse().join('-')}${W.tipo === '1' ? '-retificadora' : ''}.txt`;
    const baixarTxt = () => baixar(new Blob([codificar(g.texto, 'latin1')], { type: 'text/plain' }), nome);
    // guarda as respostas que se repetem para o próximo mês
    const contrib = { excluirIcms: W.excluirIcms, fretes: W.fretes, cst: W.cst, credito: W.credito, depreciacao: W.depreciacao, contas: W.contas,
      porEstab: Object.fromEntries(Object.entries(W.porEstab).map(([k, q]) => [k, { locCnpj: so(q.locCnpj), locNome: q.locNome || '', energiaCnpj: so(q.energiaCnpj), energiaNome: q.energiaNome || '' }])) };
    S.store.salvarEmpresa({ id: emp.id, perfil_fiscal: { ...(emp.perfil_fiscal || {}), contrib } }).then(() => { emp.perfil_fiscal = { ...(emp.perfil_fiscal || {}), contrib }; }).catch(() => {});
    S.store.registrar(emp.id, 'piscofins', 'EFD-Contribuições gerada do SPED Fiscal', { texto: `${compLonga(W.comp)} · ${W.estabs.length} ${W.estabs.length === 1 ? 'estabelecimento' : 'estabelecimentos'} · PIS ${brl(a.pis.dev)} · COFINS ${brl(a.cof.dev)}` }).catch(() => {});
    const linha = (rot, v, cl) => h('tr', { class: cl || '' }, h('td', null, rot), h('td', { class: 'r' }, brl(v)));
    res.replaceChildren(h('div', { class: 'card gcsec', id: 'gc-pronto' },
      h('div', { class: 'gch' }, h('span', { class: 'gcn ok' }, '✓'), h('div', null, h('b', null, 'EFD-Contribuições pronta'), h('small', null, `${compLonga(W.comp)} · ${r.estabs} ${r.estabs === 1 ? 'estabelecimento' : 'estabelecimentos'} · ${W.regime === 'real' ? 'não cumulativo' : 'cumulativo'}`))),
      h('div', { class: 'pckpis' },
        h('div', { class: 'card kpi2 big' }, h('small', null, `PIS a recolher · ${W.regime === 'real' ? '6912' : '8109'}`), h('strong', { class: 'num', id: 'gc-pis' }, brl(a.pis.dev))),
        h('div', { class: 'card kpi2 big' }, h('small', null, `COFINS a recolher · ${W.regime === 'real' ? '5856' : '2172'}`), h('strong', { class: 'num', id: 'gc-cof' }, brl(a.cof.dev)))),
      h('table', { class: 'tbl gctab' }, h('tbody', null,
        linha('Receita tributada', r.deb.rec), linha('Base de cálculo (sem o ICMS)', r.deb.bc),
        W.regime === 'real' ? linha('Base dos créditos', r.credBc + r.semPart.reduce((t, x) => t + x.valor, 0)) : null,
        W.regime === 'real' ? linha('Crédito de PIS usado', a.pis.usa + a.pis.usaAnt) : null,
        W.regime === 'real' ? linha('Crédito de COFINS usado', a.cof.usa + a.cof.usaAnt) : null,
        W.regime === 'real' && (a.pis.sobra || a.cof.sobra) ? linha('Crédito que sobra para o próximo mês (PIS + COFINS)', a.pis.sobra + a.cof.sobra + a.pis.sobraAnt + a.cof.sobraAnt, 'gcsobra') : null)),
      ...r.avisos.map((t) => h('div', { class: 'msg warn slim' }, t)),
      erros.length ? h('div', { class: 'msg warn slim', id: 'gc-erros' }, h('b', null, 'A conferência do leiaute achou problemas: '), erros.slice(0, 5).join('; '), '. Peça ajuda ao suporte antes de transmitir.') : h('div', { class: 'msg slim info', id: 'gc-estrutura-ok' }, 'Leiaute conferido: registros, campos e totais do bloco 9 batem.'),
      h('div', { class: 'gcrow' }, h('button', { class: 'btn primary', id: 'gc-baixar', onclick: baixarTxt }, icon('baixar', 14), 'Baixar TXT'), h('span', { class: 'small muted' }, 'Abra no PVA, valide e só então transmita.'))));
    res.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  raiz.append(cabecalho('Gerar contribuições', `${compLonga(S.comp)} · EFD-Contribuições a partir do SPED Fiscal da matriz e das filiais`, [h('button', { class: 'btn ghost sm', onclick: voltar }, '← PIS e COFINS')]), corpo);
  desenha();
  return raiz;
}
