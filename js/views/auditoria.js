// apura. — Auditoria: notas fiscais (XML/PDF), SPED Fiscal e SPED Contribuições. Só aponta; o TXT corrigido sai só com o que você marcar.
import { botaoCapturadas } from './captura.js';
import { h, icon, toast, fmtMoeda, fmtCNPJ, fmtData, compBarra, compLonga, confirmar } from '../ui.js';
import { lerArquivos } from '../fiscal/leitura.js';
import { lerSpedEfd, bytesParaTexto, textoParaBytes } from '../fiscal/sped.js';
import { auditarNotas, auditarSped, corrigirSped, GRAV } from '../fiscal/auditoria.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { imprimir, abrirModal } from './fronteira.js';
import { MODO, CONF, prazoRetificacao } from '../fiscal/auditoriaPB.js';
import { decodificar, lerContrib, base as baseContrib, baseDeXmls, analisar as analisarContrib } from '../fiscal/contrib.js';
import { REGRAS, segmento } from '../fiscal/biblioteca.js';

const ESTADOS = {};
const COR = { erro: 'red', atencao: 'amber', sugestao: 'blue' };

export async function viewAuditoria({ S, abrir, cabecalho }) {
  const emp = S.empresa; const store = S.store;
  const k = emp.id + '|' + S.comp;
  const F = ESTADOS[k] || (ESTADOS[k] = { modo: null, aba: 'entrada', notas: { entrada: [], saida: [] }, resN: null, sp: null, xmls: [], resS: null, marcados: new Set(), filtro: 'todos', grupo: '', busca: '', hist: null });
  const raiz = h('div');
  const pf = emp.perfil_fiscal || {};
  const semPerfil = !pf.segmento;

  const redesenha = () => {
    const corpo = !F.modo ? inicio() : F.modo === 'notas' ? telaNotas() : F.modo === 'contrib' ? telaContrib() : telaSped();
    const sg = segmento(pf.segmento);
    raiz.replaceChildren(...[
      cabecalho('Auditoria', `Aponta os erros das notas e dos SPEDs conforme o segmento${sg ? ' (' + sg.nome + ')' : ''} e o regime da empresa, sem alterar nada.`,
        F.modo ? [h('button', { class: 'btn ghost', onclick: () => { F.modo = null; redesenha(); } }, '← Análises')] : []),
      semPerfil ? h('div', { class: 'msg warn slim', style: { marginBottom: '14px' } }, 'Informe o segmento da empresa (Cadastro › Perfil da empresa › Segmento e manual fiscal) para a Auditoria usar as regras do manual certo. ',
        h('a', { onclick: () => abrir(emp.id, 'config') }, 'Abrir Perfil da empresa')) : null,
      corpo].filter(Boolean));
  };

  // ---------------------------------------------------------------- início: três análises + histórico
  function inicio() {
    const card = (id, ic, t, sub, on, lock) => h('button', { class: 'audcard' + (lock ? ' lock' : ''), id, type: 'button', disabled: !!lock, onclick: on }, h('span', { class: 'aic' }, ic), h('b', null, t), h('small', null, sub), lock ? h('span', { class: 'pill gray' }, 'Em construção') : h('span', { class: 'go' }, 'Analisar →'));
    const hist = h('div', { class: 'card' }, h('h3', null, 'Histórico de auditorias'), h('div', { class: 'small muted' }, 'Carregando…'));
    store.auditorias(emp.id).then((l) => {
      hist.replaceChildren(h('h3', null, 'Histórico de auditorias'), !l.length ? h('div', { class: 'small muted' }, 'Nenhuma auditoria salva ainda.') : h('table', { class: 'tbl', 'data-ord': 'aud-hist' },
        h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Competência'), h('th', null, 'Análise'), h('th', { class: 'r' }, 'Nota de saúde'), h('th', { class: 'r' }, 'Erros'), h('th', { class: 'r' }, 'Atenção'), h('th', { class: 'r' }, 'Impacto'))),
        h('tbody', null, ...l.map((a) => h('tr', null, h('td', null, fmtData(String(a.criado_em).slice(0, 10))), h('td', null, compBarra(String(a.competencia).slice(0, 7))), h('td', null, (a.fontes || []).join(' + '), a.resumo?.aplicadas != null ? h('div', { class: 'small muted' }, `${a.resumo.aplicadas} correção(ões) · por ${a.resumo.por || '—'}${a.resumo.antes && a.resumo.depois ? ` · a recolher ${fmtMoeda(a.resumo.antes.recolher)} → ${fmtMoeda(a.resumo.depois.recolher)}` : ''}`) : null),
          h('td', { class: 'r' }, a.resumo?.aplicadas != null ? '' : h('span', { class: 'pill ' + corSaude(a.resumo?.saude) }, String(a.resumo?.saude ?? '—'))), h('td', { class: 'r num' }, a.resumo?.aplicadas != null ? '' : String(a.resumo?.erro ?? 0)), h('td', { class: 'r num' }, a.resumo?.aplicadas != null ? '' : String(a.resumo?.atencao ?? 0)), h('td', { class: 'r num' }, fmtMoeda(a.resumo?.impacto || 0)))))));
    }).catch((e) => hist.replaceChildren(h('h3', null, 'Histórico de auditorias'), h('div', { class: 'small muted' }, e.message)));
    return h('div', null, h('div', { class: 'audgrid' },
      card('aud-notas', icon('nfse', 20), 'Notas fiscais', 'XML ou PDF de entradas e saídas: tributação, CST, CFOP, valores', () => { F.modo = 'notas'; redesenha(); }),
      card('aud-sped', icon('sped', 20), 'SPED Fiscal', 'TXT da EFD ICMS/IPI: entradas, saídas, apuração e estrutura, com correção', () => { F.modo = 'sped'; redesenha(); }),
      card('aud-contrib', icon('contrib', 20), 'SPED Contribuições', 'PIS/COFINS da EFD-Contribuições: CST, base, COFINS, monofásicos e taxa de serviço', () => { F.modo = 'contrib'; redesenha(); })), hist);
  }
  const corSaude = (v) => (v == null ? 'gray' : v >= 90 ? 'green' : v >= 70 ? 'amber' : 'red');

  // ---------------------------------------------------------------- notas fiscais
  const zona = (id, texto, accept, aoEscolher) => {
    const inp = h('input', { type: 'file', multiple: true, accept, style: { display: 'none' }, onchange: () => { if (inp.files.length) aoEscolher([...inp.files]); inp.value = ''; } });
    const z = h('div', { class: 'drop', id, tabindex: '0', onclick: () => inp.click(),
      ondragover: (e) => { e.preventDefault(); z.classList.add('over'); }, ondragleave: () => z.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); z.classList.remove('over'); if (e.dataTransfer.files.length) aoEscolher([...e.dataTransfer.files]); } },
    h('b', null, texto), h('span', null, 'Arraste aqui ou clique para escolher'), inp);
    return z;
  };
  async function importarNotas(arqs) {
    toast('Lendo arquivos…');
    const r = await lerArquivos(arqs);
    if (r.erros.length) toast(r.erros.slice(0, 2).join(' · '));
    const cnpj = String(emp.cnpj).replace(/\D/g, '');
    let mov = 0;
    for (const n of r.notas) {
      const saida = n.emit.cnpj === cnpj && n.tpNF !== '0'; const dir = saida ? 'saida' : 'entrada';
      if (dir !== F.aba) mov++;
      const lista = F.notas[dir]; const ch = n.chave || n.emit.cnpj + '-' + n.numero;
      if (!lista.some((x) => (x.chave || x.emit.cnpj + '-' + x.numero) === ch)) lista.push(n);
    }
    if (mov) toast(`${mov} nota(s) foram para a aba ${F.aba === 'entrada' ? 'Saídas' : 'Entradas'} (o apura. separa pelo emitente).`);
    analisarNotas(true);
  }
  function analisarNotas(salvar) {
    const todas = [...F.notas.entrada, ...F.notas.saida];
    F.resN = todas.length ? auditarNotas(todas, emp, { comp: S.comp }) : null;
    F.marcados = new Set();
    if (salvar && F.resN) salvarHist(['Notas fiscais'], F.resN);
    redesenha();
  }
  async function salvarHist(fontes, R) {
    try { await store.salvarAuditoria({ empresa_id: emp.id, competencia: S.comp + '-01', fontes, resumo: { saude: R.saude, ...R.contagem, impacto: R.impacto, total: R.total }, achados: R.achados.slice(0, 400).map(({ fix, ...a }) => a) }); }
    catch (e) { if (!/schema_v7/.test(e.message)) toast('Histórico não salvo: ' + e.message); }
  }
  function telaNotas() {
    const n = { entrada: F.notas.entrada.length, saida: F.notas.saida.length };
    const abas = h('div', { class: 'seg', style: { marginBottom: '12px' } }, ...[['entrada', `Entradas (${n.entrada})`], ['saida', `Saídas (${n.saida})`]].map(([kk, t]) => h('button', { class: F.aba === kk ? 'on' : '', onclick: () => { F.aba = kk; redesenha(); } }, t)));
    const z = zona('aud-drop-' + F.aba, F.aba === 'entrada' ? 'Notas de entrada (XML, PDF ou ZIP)' : 'Notas de saída (XML, PDF ou ZIP)', '.xml,.pdf,.zip', importarNotas);
    const usarCap = !emp.avulso ? botaoCapturadas({ S, emp, comp: S.comp, tipos: F.aba === 'entrada' ? ['nfe'] : ['saida'], receber: (fs) => importarNotas(fs), rotulo: F.aba === 'entrada' ? 'Usar NF-e capturadas' : 'Usar saídas anexadas' }) : null;
    const acoes = n.entrada + n.saida ? h('div', { class: 'acts-end', style: { marginTop: '10px' } },
      h('button', { class: 'btn ghost sm', id: 'aud-limpar', onclick: async () => { if (await confirmar({ titulo: 'Recomeçar a análise das notas?', texto: 'As notas importadas nesta tela serão descartadas.', ok: 'Recomeçar', cancelar: 'Cancelar' })) { F.notas = { entrada: [], saida: [] }; F.resN = null; redesenha(); } } }, '↺ Recomeçar')) : null;
    const R = F.resN; const daAba = R ? { ...R, achados: R.achados.filter((a) => a.nota?.dir === F.aba) } : null;
    return h('div', null, abas, z, usarCap, acoes, daAba ? resultado(daAba, 'notas') : null);
  }

  // ---------------------------------------------------------------- SPED Fiscal
  async function importarSped(arqs) {
    const txt = arqs.find((f) => /\.txt$/i.test(f.name)); const outros = arqs.filter((f) => !/\.txt$/i.test(f.name));
    try {
      if (txt) { F.sp = lerSpedEfd(bytesParaTexto(new Uint8Array(await txt.arrayBuffer()))); F.nomeArq = txt.name; }
      if (outros.length) { const r = await lerArquivos(outros); F.xmls.push(...r.notas.filter((x) => x.origem === 'xml')); }
      if (!F.sp) { toast('Importe o TXT do SPED Fiscal.'); redesenha(); return; }
      espera(`Analisando ${F.sp.docs.length.toLocaleString('pt-BR')} documentos…`); await new Promise((r) => setTimeout(r, 30));
      if (!F.regimes) F.regimes = await store.regimes([emp.id]).catch(() => []);
      analisarSped(true);
    } catch (e) { toast(e.message); }
  }
  function analisarSped(salvar) {
    F.resS = auditarSped(F.sp, emp, { xmls: F.xmls, garantido: F.garantido || 0, regimes: F.regimes || [] });
    F.marcados = new Set(F.resS.achados.filter((a) => a.modo === 'auto' && a.sev === 'erro').map((a) => a.id));   // só os erros com correção automática; “você aprova” e sugestões ficam desmarcadas
    if (salvar) salvarHist(['SPED Fiscal', ...(F.xmls.length ? ['XMLs'] : [])], F.resS);
    redesenha();
  }
  function telaSped() {
    if (!F.sp) return h('div', null, zona('aud-drop-sped', 'TXT do SPED Fiscal (EFD ICMS/IPI)', '.txt,.xml,.zip', importarSped),
      h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'Opcional: junto com o TXT, solte os XMLs do mês para cruzar nota por nota (valor, situação e notas não escrituradas).'));
    return h('div', null,
      h('div', { class: 'card slim audinfo' }, h('span', null, h('b', null, F.nomeArq || 'SPED'), ` · ${F.sp.nome} · ${fmtData(F.sp.ini)} a ${fmtData(F.sp.fim)} · ${F.sp.docs.length} documentos`, F.xmls.length ? ` · cruzado com ${F.xmls.length} XML(s)` : '', ` · retificação sem autorização até ${fmtData(prazoRetificacao(F.sp.ini))}`),
        h('span', { style: { display: 'flex', gap: '8px' } },
          h('button', { class: 'btn ghost sm', onclick: () => { const i = h('input', { type: 'file', multiple: true, accept: '.xml,.zip', onchange: async () => { const r = await lerArquivos([...i.files]); F.xmls.push(...r.notas.filter((x) => x.origem === 'xml')); analisarSped(false); } }); i.click(); } }, '+ XMLs para cruzar'),
          h('button', { class: 'btn ghost sm', id: 'aud-sp-recomecar', onclick: async () => { if (await confirmar({ titulo: 'Recomeçar a análise do SPED?', texto: 'O TXT e os XMLs importados nesta tela serão descartados.', ok: 'Recomeçar', cancelar: 'Cancelar' })) { F.sp = null; F.xmls = []; F.resS = null; redesenha(); } } }, '↺ Recomeçar'))),
      resultado(F.resS, 'sped'));
  }
  // aviso de trabalho em andamento (arquivos grandes)
  function espera(t) { raiz.querySelector('.audwait')?.remove(); raiz.append(h('div', { class: 'audwait' }, h('div', { class: 'spin' }), h('span', null, t))); }
  // ---------------------------------------------------------------- SPED Contribuições
  async function importarContrib(arqs) {
    const txt = arqs.find((f) => /\.txt$/i.test(f.name)); const outros = arqs.filter((f) => !/\.txt$/i.test(f.name));
    try {
      if (txt) { const { texto } = decodificar(new Uint8Array(await txt.arrayBuffer())); F.spc = lerContrib(texto); F.nomeArqC = txt.name; }
      if (outros.length) { espera('Lendo os XMLs…'); const r = await lerArquivos(outros); F.xmlsC = [...(F.xmlsC || []), ...r.notas.filter((x) => x.origem === 'xml')]; }
      if (!F.spc) { toast('Importe o TXT da EFD-Contribuições.'); redesenha(); return; }
      espera(`Analisando ${F.spc.docs.length.toLocaleString('pt-BR')} documentos…`); await new Promise((r) => setTimeout(r, 30));
      analisarC(true);
    } catch (e) { toast(e.message); redesenha(); }
  }
  function analisarC(salvar) {
    const seg = pf.segmento || 'comercio';
    const b = baseContrib(F.spc, { xml: F.xmlsC?.length ? baseDeXmls(F.xmlsC, seg) : null });
    const an = analisarContrib(F.spc, b, emp, seg);
    const SEV = { erro: 'erro', atencao: 'atencao', sugestao: 'sugestao' };
    const achados = an.achados.map((a, i) => { const r = REGRAS.find((x) => x.id === a.regra); return { id: 'c' + i, sev: SEV[a.grav] || 'atencao', grupo: 'PIS/COFINS', titulo: a.titulo, atual: a.detalhe, certo: r ? r.texto : '', base: r ? r.base : '', impacto: Math.abs(a.impacto || 0) / 100, corrige: a.corrige ? 'sozinho' : 'origem', reg: 'Bloco M' }; });
    const erros = achados.filter((a) => a.sev === 'erro').length, at = achados.filter((a) => a.sev === 'atencao').length;
    const saude = Math.max(0, Math.round(100 - erros * 18 - at * 6));
    F.resC = { achados, total: b.docs, saude, impacto: Math.round(Math.max(0, an.depois - an.antes)) / 100, contagem: { erro: erros, atencao: at, sugestao: achados.length - erros - at }, antes: an.antes, depois: an.depois };
    if (salvar) salvarHist(['SPED Contribuições', ...(F.xmlsC?.length ? ['XMLs'] : [])], F.resC);
    redesenha();
  }
  function telaContrib() {
    if (!F.spc) return h('div', null, zona('aud-drop-contrib', 'TXT da EFD-Contribuições', '.txt,.xml,.zip', importarContrib),
      h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'Opcional: junto com o TXT, solte os XMLs das notas de saída para separar bebidas frias, monofásicos, alimentos e a taxa de serviço.'));
    return h('div', null,
      h('div', { class: 'card slim audinfo' }, h('span', null, h('b', null, F.nomeArqC || 'EFD-Contribuições'), ` · ${F.spc.nome} · ${F.spc.cumulativo ? 'cumulativo' : 'não cumulativo'} · ${F.spc.docs.length} documentos`),
        h('span', { style: { display: 'flex', gap: '8px' } }, h('button', { class: 'btn primary sm', onclick: () => abrir(emp.id, 'contrib') }, 'Corrigir no SPED Contribuições →'),
          h('button', { class: 'btn ghost sm', onclick: () => { F.spc = null; F.resC = null; F.xmlsC = []; redesenha(); } }, '↺ Recomeçar'))),
      resultado(F.resC, 'contrib'));
  }
  async function gerarCorrigido() {
    const sel = F.resS.achados.filter((a) => a.fix && F.marcados.has(a.id));
    if (!sel.length) { toast('Marque pelo menos uma correção.'); return; }
    const R = corrigirSped(F.sp, sel);
    const n = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
    const e0 = F.sp.L.find((r) => r[1] === 'E110'); const antes = e0 ? { recolher: n(e0[13]), credor: n(e0[14]) } : null; const depois = R.e110;
    const nome = `SPED ${compBarra(S.comp).replace('/', '-')} ${emp.razao.slice(0, 30)} AUDITADO.txt`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    const quem = S.perfil?.chamar || String(S.perfil?.nome || '').split(' ')[0] || 'Usuário';
    const lin = (t, a, d) => h('tr', null, h('td', null, t), h('td', { class: 'r num' }, fmtMoeda(a)), h('td', { class: 'r num' }, fmtMoeda(d)), h('td', { class: 'r num ' + (d - a > 0.004 ? 'neg' : d - a < -0.004 ? 'pos' : '') }, d - a ? fmtMoeda(d - a) : '—'));
    const corpo = h('div', { id: 'aud-simula' },
      h('p', { class: 'small muted', style: { margin: '0 0 10px' } }, 'Confira o efeito antes de baixar. O arquivo original não muda; o corrigido é um arquivo novo, para importar no PVA, assinar e transmitir.'),
      antes && depois ? h('table', { class: 'tbl', style: { marginBottom: '12px' } }, h('thead', null, h('tr', null, h('th', null, 'Apuração (E110)'), h('th', { class: 'r' }, 'Antes'), h('th', { class: 'r' }, 'Depois'), h('th', { class: 'r' }, 'Diferença'))),
        h('tbody', null, lin('ICMS a recolher', antes.recolher, depois.recolher), lin('Saldo credor a transportar', antes.credor, depois.credor))) : null,
      h('div', { class: 'small', style: { fontWeight: '700', margin: '4px 0 6px' } }, `${sel.length} correção(ões)`),
      h('div', { class: 'audsimlista' }, ...sel.slice(0, 60).map((a) => h('div', null, h('span', { class: 'audcod' }, a.cod), ` ${a.titulo}`, a.nota ? h('span', { class: 'muted' }, ` · NF ${a.nota.numero}`) : null, a.atual || a.certo ? h('div', { class: 'small muted' }, `${a.atual || '—'} → ${a.certo || '—'}`) : null)),
        sel.length > 60 ? h('div', { class: 'small muted' }, `e mais ${sel.length - 60}`) : null),
      h('p', { class: 'small muted', style: { marginTop: '10px' } }, `Fica registrado no histórico: ${quem}, data e hora, regra, valores de antes e depois.`));
    const fechar = abrirModal('Antes e depois da correção', [corpo], [['Baixar TXT corrigido', async () => {
      fechar(); baixar(new Blob([textoParaBytes(R.texto)], { type: 'text/plain' }), nome);
      const dif = antes && depois ? Math.round((depois.recolher - antes.recolher) * 100) / 100 : 0;
      try {
        await store.salvarAuditoria({ empresa_id: emp.id, competencia: S.comp + '-01', fontes: ['Correção do SPED Fiscal'],
          resumo: { aplicadas: sel.length, por: quem, arquivo: F.nomeArq || '', antes, depois, impacto: dif },
          achados: sel.map(({ fix, ...a }) => ({ ...a, aplicado_em: new Date().toISOString(), por: quem })) });
      } catch (e) { if (!/schema_v7/.test(e.message)) toast('Histórico não salvo: ' + e.message); }
      store.registrar(emp.id, 'auditoria', 'SPED corrigido pela Auditoria', { texto: `${sel.length} correção(ões) aplicada(s) por ${quem}` }).catch(() => {});
      toast(`TXT corrigido baixado: ${sel.length} correção(ões).`);
    }, 'primary']]);
  }

  // ---------------------------------------------------------------- resultado (comum)
  function resultado(R, tipo) {
    if (!R) return null;
    const grupos = [...new Set(R.achados.map((a) => a.grupo))].sort();
    const passa = (a) => (F.filtro === 'todos' || a.sev === F.filtro) && (!F.grupo || a.grupo === F.grupo) &&
      (!F.busca || `${a.titulo} ${a.nota?.numero || ''} ${a.nota?.part || ''} ${a.item?.desc || ''}`.toLowerCase().includes(F.busca.toLowerCase()));
    const vis = R.achados.filter(passa);
    F.abertos ||= new Set();
    const cont = { erro: R.achados.filter((a) => a.sev === 'erro').length, atencao: R.achados.filter((a) => a.sev === 'atencao').length, sugestao: R.achados.filter((a) => a.sev === 'sugestao').length };
    const kp = h('div', { class: 'kpis' },
      kpi('Nota de saúde', h('span', { class: 'pill ' + corSaude(R.saude) }, `${R.saude} / 100`)),
      kpi(tipo === 'sped' ? 'Documentos' : 'Notas analisadas', String(R.total)),
      kpi('Erros', String(cont.erro), cont.erro ? 'red' : 'green'), kpi('Atenção', String(cont.atencao), cont.atencao ? 'amber' : ''),
      kpi('Impacto estimado', fmtMoeda(R.impacto), R.impacto ? 'red' : ''));
    const barra = h('div', { class: 'toolbar' },
      h('div', { class: 'seg' }, ...[['todos', `Todos (${R.achados.length})`], ['erro', `Erros (${cont.erro})`], ['atencao', `Atenção (${cont.atencao})`], ['sugestao', `Sugestões (${cont.sugestao})`]].map(([kk, t]) => h('button', { class: F.filtro === kk ? 'on' : '', onclick: () => { F.filtro = kk; redesenha(); } }, t))),
      h('select', { class: 'input sm', style: { width: '170px' }, onchange: (e) => { F.grupo = e.target.value; redesenha(); } }, h('option', { value: '' }, 'Todos os tipos'), ...grupos.map((g) => h('option', { value: g, selected: F.grupo === g }, g))),
      h('input', { class: 'input sm', placeholder: 'Buscar nota, fornecedor, produto', style: { width: '220px' }, value: F.busca, onchange: (e) => { F.busca = e.target.value; redesenha(); } }),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn ghost sm', id: 'aud-pdf', onclick: () => relatorioPdf(R, tipo) }, 'Relatório PDF'),
      h('button', { class: 'btn ghost sm', id: 'aud-xlsx', onclick: () => relatorioXlsx(R, tipo) }, 'Excel'));
    const fixaveis = tipo === 'sped' ? R.achados.filter((a) => a.fix) : [];
    const corr = tipo === 'sped' && fixaveis.length ? h('div', { class: 'card audcorr' },
      h('div', null, h('b', null, `${F.marcados.size} de ${fixaveis.length} correção(ões) marcada(s)`), h('div', { class: 'small muted' }, 'Erros com correção automática (contagens, agrupamentos) já vêm marcados. As de “Você aprova” mudam crédito ou débito: marque uma a uma. O resto se corrige na origem.')),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn ghost sm', id: 'aud-marcar-auto', onclick: () => { F.marcados = new Set(fixaveis.filter((a) => a.modo === 'auto' && a.sev === 'erro').map((a) => a.id)); redesenha(); } }, 'Só as automáticas'),
        h('button', { class: 'btn ghost sm', onclick: () => { F.marcados = new Set(fixaveis.map((a) => a.id)); redesenha(); } }, 'Marcar todas'),
        h('button', { class: 'btn ghost sm', onclick: () => { F.marcados = new Set(); redesenha(); } }, 'Desmarcar'),
        h('button', { class: 'btn ghost sm', onclick: () => abrir(emp.id, 'sped') }, 'Abrir no SPED Fiscal'),
        h('button', { class: 'btn primary sm', id: 'aud-gerar', onclick: gerarCorrigido }, 'Gerar TXT corrigido'))) : null;
    if (!R.achados.length) return h('div', null, kp, h('div', { class: 'card allok' }, 'Nenhum problema encontrado. ✓'));
    const linha = (a) => h('tr', { class: 'sev-' + a.sev },
      tipo === 'sped' ? h('td', null, a.fix ? h('input', { type: 'checkbox', checked: F.marcados.has(a.id), onchange: (e) => { e.target.checked ? F.marcados.add(a.id) : F.marcados.delete(a.id); redesenha(); } }) : null) : null,
      h('td', null, h('span', { class: 'pill ' + COR[a.sev] }, GRAV[a.sev])),
      h('td', null, a.cod ? h('span', { class: 'audcod' }, a.cod) : null, h('b', null, a.titulo), h('div', { class: 'small muted' }, a.grupo, a.reg ? ` · ${a.reg}` : '', a.base ? ` · ${a.base}` : '', a.conf ? ` · confiança ${CONF[a.conf].toLowerCase()}` : '')),
      h('td', null, a.nota ? h('div', null, h('b', null, `NF ${a.nota.numero}`), h('div', { class: 'small muted pn' }, a.nota.part || '')) : h('span', { class: 'muted' }, '—'),
        a.item ? h('div', { class: 'small muted pn', title: a.item.desc }, /C190/.test(a.item.desc) ? 'Resumo da nota (C190)' : `item ${a.item.n} · ${a.item.desc}`) : null),
      h('td', { class: 'small' }, a.atual), h('td', { class: 'small' }, a.certo),
      h('td', { class: 'r num' }, a.impacto ? fmtMoeda(a.impacto) : ''),
      h('td', null, tagModo(a)));
    return h('div', null, kp, tipo === 'sped' ? cartaoMultas(R.penalidades) : null, corr, barra, h('div', { class: 'tcard', style: { maxHeight: 'calc(100vh - 340px)', overflow: 'auto' } }, h('table', { class: 'tbl audtab', 'data-ord': 'aud-' + tipo },
      h('thead', null, h('tr', null, tipo === 'sped' ? h('th', null, '') : null, h('th', null, 'Gravidade'), h('th', null, 'Problema'), h('th', null, 'Nota / item'), h('th', null, 'Como está'), h('th', null, 'Correto'), h('th', { class: 'r' }, 'Impacto'), h('th', null, 'Correção'))),
      h('tbody', null, ...agrupar(vis).slice(0, 500).flatMap((g) => (g.lista.length < 3 ? g.lista.map(linha) : [linhaGrupo(g), ...(F.abertos.has(g.chave) ? g.lista.slice(0, 200).map((a) => { const tr = linha(a); tr.classList.add('filho'); return tr; }) : [])]))))),
      vis.length > 500 ? h('div', { class: 'small muted', style: { padding: '8px' } }, `Mostrando os 500 primeiros. Use os filtros.`) : null);
    // erros iguais viram uma linha só ("Saída tributada sem ICMS · 320 notas"); clique abre a lista
    function agrupar(l) { const m = new Map(); for (const a of l) { const ch = a.sev + '|' + a.titulo; if (!m.has(ch)) m.set(ch, { chave: ch, lista: [] }); m.get(ch).lista.push(a); } return [...m.values()]; }
    function linhaGrupo(g) {
      const a = g.lista[0]; const ab = F.abertos.has(g.chave); const imp = g.lista.reduce((t, x) => t + (x.impacto || 0), 0);
      const notas = [...new Set(g.lista.map((x) => x.nota?.numero).filter(Boolean))];
      return h('tr', { class: 'grupo sev-' + a.sev + (ab ? ' aberto' : ''), onclick: () => { ab ? F.abertos.delete(g.chave) : F.abertos.add(g.chave); redesenha(); } },
        tipo === 'sped' ? h('td', null, g.lista.some((x) => x.fix) ? h('input', { type: 'checkbox', checked: g.lista.filter((x) => x.fix).every((x) => F.marcados.has(x.id)), onclick: (e) => e.stopPropagation(), onchange: (e) => { for (const x of g.lista.filter((y) => y.fix)) e.target.checked ? F.marcados.add(x.id) : F.marcados.delete(x.id); redesenha(); } }) : null) : null,
        h('td', null, h('span', { class: 'pill ' + COR[a.sev] }, GRAV[a.sev])),
        h('td', null, a.cod ? h('span', { class: 'audcod' }, a.cod) : null, h('b', null, `${a.titulo} · ${g.lista.length} ${notas.length ? 'notas' : 'ocorrências'}`), h('div', { class: 'small muted' }, a.grupo, a.base ? ` · ${a.base}` : '', a.conf ? ` · confiança ${CONF[a.conf].toLowerCase()}` : '')),
        h('td', null, h('div', { class: 'small muted pn' }, notas.length ? `NF ${notas.slice(0, 4).join(', ')}${notas.length > 4 ? ` e mais ${notas.length - 4}` : ''}` : '—'), h('a', { class: 'small' }, ab ? 'Fechar a lista ▴' : 'Ver a lista ▾')),
        h('td', { class: 'small' }, a.atual), h('td', { class: 'small' }, a.certo),
        h('td', { class: 'r num' }, imp ? fmtMoeda(imp) : ''),
        h('td', null, tagModo(a)));
    }
  }
  function cartaoMultas(P) {
    if (!P || !P.linhas.length) return null;
    return h('div', { class: 'card slim audmulta', id: 'aud-multas' },
      h('div', { class: 'audmh' }, h('b', null, 'Exposição estimada a multas (PB)'), h('span', { class: 'pill amber' }, fmtMoeda(P.total))),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Hipótese'), h('th', { class: 'r' }, 'Docs'), h('th', null, 'Cálculo'), h('th', { class: 'r' }, 'Estimativa'))),
        h('tbody', null, ...P.linhas.map((l) => h('tr', null, h('td', null, h('b', null, l.hip), h('div', { class: 'small muted' }, l.base)), h('td', { class: 'r num' }, String(l.qtd)), h('td', { class: 'small' }, l.calculo, l.teto ? h('div', { class: 'small muted' }, `limitado a 400 UFR-PB (${fmtMoeda(P.teto)}); sem teto daria ${fmtMoeda(l.bruto)}`) : null), h('td', { class: 'r num' }, fmtMoeda(l.valor)))))),
      h('div', { class: 'small muted', style: { marginTop: '6px' } }, `UFR-PB ${fmtMoeda(P.ufr.valor)}${P.ufr.exato ? '' : ` (valor de ${compBarra(P.ufr.mes)}, o último conhecido)`}. `, P.avisos.join(' ')));
  }
  const tagModo = (a) => { const m = a.modo || (a.corrige === 'sozinho' ? 'auto' : 'bloqueado'); return h('span', { class: 'tagc ' + m }, MODO[m]); };
  const kpi = (t, v, cor = '') => h('div', { class: 'kpi ' + cor }, h('div', { class: 'small muted' }, t), h('div', { class: 'v num', style: { fontSize: '15px' } }, v));

  function relatorioXlsx(R, tipo) {
    baixar(gerarXlsx([{ nome: 'Auditoria', titulo: `Auditoria ${tipo === 'sped' ? 'do SPED Fiscal' : 'das notas'} · ${emp.razao} · ${compBarra(S.comp)} · nota ${R.saude}/100`,
      colunas: [{ titulo: 'Gravidade', largura: 10 }, { titulo: 'Regra', largura: 9 }, { titulo: 'Confiança', largura: 10 }, { titulo: 'Tipo', largura: 12 }, { titulo: 'Problema', largura: 42 }, { titulo: 'NF', largura: 10 }, { titulo: 'Participante', largura: 30 }, { titulo: 'Item', largura: 30 },
        { titulo: 'Como está', largura: 28 }, { titulo: 'Correto', largura: 34 }, { titulo: 'Base legal', largura: 30 }, { titulo: 'Impacto', tipo: 'moeda' }, { titulo: 'Correção', largura: 16 }],
      linhas: R.achados.map((a) => [GRAV[a.sev], a.cod || '', a.conf ? CONF[a.conf] : '', a.grupo, a.titulo, a.nota?.numero || '', a.nota?.part || '', a.item ? `${a.item.n} · ${a.item.desc}` : '', a.atual, a.certo, a.base, a.impacto || 0, MODO[a.modo || (a.corrige === 'sozinho' ? 'auto' : 'bloqueado')]]) }], 'apura.'),
    `Auditoria ${tipo === 'sped' ? 'SPED' : 'notas'} ${compBarra(S.comp).replace('/', '-')}.xlsx`);
  }
  function relatorioPdf(R, tipo) {
    const por = (sev) => R.achados.filter((a) => a.sev === sev);
    const bloco = (sev) => por(sev).length ? [h('h3', { style: { margin: '14px 0 6px' } }, `${GRAV[sev]} (${por(sev).length})`), h('table', { class: 'dtab' },
      h('thead', null, h('tr', null, h('th', null, 'Problema'), h('th', null, 'Nota'), h('th', null, 'Como está'), h('th', null, 'Correto'), h('th', { class: 'r' }, 'Impacto'))),
      h('tbody', null, ...por(sev).map((a) => h('tr', null, h('td', null, h('b', null, (a.cod ? a.cod + ' · ' : '') + a.titulo), a.item ? h('div', null, `item ${a.item.n} · ${a.item.desc}`) : null, a.base ? h('div', { style: { color: '#555' } }, a.base) : null),
        h('td', null, a.nota ? `NF ${a.nota.numero}${a.nota.part ? ' · ' + a.nota.part : ''}` : a.reg || '—'), h('td', null, a.atual), h('td', null, a.certo), h('td', { class: 'r' }, a.impacto ? fmtMoeda(a.impacto) : '')))))] : [];
    const doc = h('div', { class: 'doc' },
      h('div', { class: 'dhead' }, h('div', null, h('div', { class: 'dt' }, `Relatório de auditoria ${tipo === 'sped' ? 'do SPED Fiscal' : 'das notas fiscais'}`),
        h('div', null, `${emp.razao}${emp.estabelecimento ? ' · ' + emp.estabelecimento : ''} · CNPJ ${fmtCNPJ(emp.cnpj)}`), h('div', null, `Competência ${compLonga(S.comp)} · ${R.total} ${tipo === 'sped' ? 'documentos' : 'notas'} analisados`)),
        h('div', { style: { textAlign: 'right' } }, h('div', { class: 'dt' }, `${R.saude}/100`), h('div', null, 'nota de saúde'))),
      h('p', null, `Erros: ${por('erro').length} · Atenção: ${por('atencao').length} · Sugestões: ${por('sugestao').length} · Impacto estimado: ${fmtMoeda(R.impacto)}`),
      ...bloco('erro'), ...bloco('atencao'), ...bloco('sugestao'),
      h('p', { style: { marginTop: '16px', color: '#555' } }, 'Relatório gerado pelo apura. Alerta não é multa constituída; aceitação no PVA não garante ausência de autuação. Os itens "corrigir na origem" dependem de correção no emissor da nota ou no cadastro do sistema contábil.'));
    imprimir(doc, `Auditoria ${emp.razao} ${compBarra(S.comp)}`);
  }

  // crédito do garantido sugerido pelo Fronteira (para avisar se não foi lançado no SPED)
  try {
    const fr = (await store.resumos([emp.id], S.comp + '-01', S.comp + '-01').catch(() => [])).filter((a) => a.receita || a.resultado?.receitas);
    let g = 0; for (const a of fr) for (const [kk, x] of Object.entries(a.resultado?.receitas || {})) if (['1154', '1124'].includes(kk) && x.porClasse) { const t = Object.values(x.porClasse).reduce((s, v) => s + v, 0); if (t > 0) g += (x.cobrado || x.devido || 0) * (x.porClasse.revenda || 0) / t; }
    F.garantido = Math.round(g * 100) / 100;
  } catch { F.garantido = 0; }
  redesenha();
  return raiz;
}
