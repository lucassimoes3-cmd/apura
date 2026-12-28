// apura. — módulo NFS-e (padrão nacional): prestadas e tomadas, alertas, resumo para guias e base para a EFD-Reinf
import { botaoCapturadas, xmlsCapturados } from './captura.js';
import { h, toast, fmtMoeda, fmtCNPJ, fmtData, compBarra, compLonga, compSoma, confirmar } from '../ui.js';
import { textoDoPdf, lerZip } from '../fiscal/leitura.js';
import { lerXmlNfse, lerDanfse, alertas, resumoGuias, csrfDe, totalRet, normalizarRetencoes } from '../fiscal/nfse.js';
import { landingModulo, demonstrativo, excluirCompetencia } from './modulo.js';
import { abrirModal } from './fronteira.js';
import { perguntarRecorrente, marcarVinculadas } from '../recorrente.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { conferirEmpresa, guardarImportacao, retomarImportacao } from './conferencia.js';
import { varredura, linhasReinf, NATUREZAS, TABELA_SERVICOS } from '../fiscal/retencoes.js';
// descrição curta do serviço (a completa fica no título, ao passar o mouse)
const SERV_EXTRA = { '14.09': 'Alfaiataria e costura', '14.14': 'Guindaste e içamento', '14.05': 'Restauração e acabamento de objetos', '14.13': 'Carpintaria e serralheria', '7.03': 'Projetos de engenharia', '11.01': 'Guarda e estacionamento de veículos', '16.01': 'Transporte municipal', '25.01': 'Funerais' };
function servCurto(x) {
  const t = TABELA_SERVICOS[x.subitem]?.nome || SERV_EXTRA[x.subitem];
  if (t) return t;
  const base = String(x.servico || x.descricao || '').split(/[,;.(]/)[0].trim();
  return base.length > 48 ? base.slice(0, 46).trim() + '…' : base;
}

const ESTADOS = {};

export function linhasPdf(paginas) {
  const out = [];
  for (const its of paginas) {
    const rows = [];
    for (const it of [...its].sort((a, b) => b.y - a.y)) { const r = rows.find((q) => Math.abs(q.y - it.y) <= 2); if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] }); }
    for (const r of rows) out.push(r.its.sort((a, b) => a.x - b.x).map((i) => i.s).join(' | '));
  }
  return out;
}

export async function viewNfse({ S, abrir: abrirEmp, cabecalho }) {
  const store = S.store; const emp = S.empresa;
  const k = `${emp.id}|${S.comp}`;
  const F = ESTADOS[k] || (ESTADOS[k] = { aba: 'tomada', notas: [], erros: [], filtro: 'todas' });
  const travada = (emp.travas || []).includes(S.comp);
  // o resumo salvo guarda as notas: ao voltar, elas aparecem de novo
  if (!F.carregado) {
    F.carregado = true;
    const salvo = (await store.faturas(emp.id, S.comp + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'nfse' && !a.resultado?.semMovimento);
    if (salvo) { F.apId = salvo.id; F.salvoEm = salvo.atualizado_em; F.concluida = salvo.status === 'concluida'; F.alterada = !!salvo.dados?.alterado; if (!F.notas.length && salvo.dados.notas?.length) { F.notas = salvo.dados.notas.map(normalizarRetencoes); F.aba = F.notas.some((x) => x.tipo === 'tomada') ? 'tomada' : 'prestada'; } }
  }
  const raiz = h('div');
  // entrada: lista das competências feitas (com demonstrativo); o trabalho abre ao escolher a competência
  const avulso = !!emp.avulso;
  if (avulso || S.nfseAuto === emp.id || S.nfseTrabalho || F.notas.length || F.tela === 'trabalho') F.tela = 'trabalho'; else F.tela = F.tela || 'lista';
  S.nfseTrabalho = false;
  const redesenha = () => { if (F.tela !== 'trabalho') return; raiz.replaceChildren(...tela().filter(Boolean)); };
  async function entrada() {
    F.tela = 'lista';
    const el = await landingModulo({ S, modulo: 'nfse', titulo: 'NFS-e', sub: 'Notas de serviço do padrão nacional: ISS, retenções federais e EFD-Reinf. Cada competência concluída fica aqui com o demonstrativo.', cabecalho: cabecalho || ((t, sb, ac) => h('div', { class: 'phead' }, h('div', null, h('h1', null, t), h('div', { class: 'sub' }, sb)), h('div', { class: 'pacts' }, ...(ac || [])))),
      novo: () => { F.tela = 'trabalho'; redesenha(); }, abrir: (reg) => abrirDemo(reg), vazio: 'Nenhuma competência de NFS-e concluída nesta empresa.' });
    raiz.replaceChildren(el);
  }
  function abrirDemo(reg) {
    F.tela = 'demo';
    const comp = String(reg.competencia).slice(0, 7);
    const continuar = () => { if (comp === S.comp) { F.tela = 'trabalho'; redesenha(); } else { S.comp = comp; S.nfseTrabalho = true; abrirEmp?.(emp.id, 'nfse'); } };
    raiz.replaceChildren(h('div', { class: 'vin' }, demonstrativo({ emp, comp, modulo: 'NFS-e', reg, voltar: entrada, continuar, excluir: () => excluirCompetencia({ S, emp, comp, chave: 'nfse', nome: 'NFS-e', limpar: () => { const kk = emp.id + '|' + comp; if (ESTADOS[kk]) delete ESTADOS[kk]; }, depois: () => (abrirEmp ? abrirEmp(emp.id, 'nfse') : entrada()) }) })));
  }
  const tipoDe = (x) => (x.prest.cnpj === emp.cnpj ? 'prestada' : x.toma.cnpj === emp.cnpj ? 'tomada' : (x.prest.cnpj.slice(0, 8) === emp.cnpj.slice(0, 8) ? 'prestada' : 'tomada'));
  const daAba = () => F.notas.filter((x) => x.tipo === F.aba);

  function tela() {
    const nT = F.notas.filter((x) => x.tipo === 'tomada').length, nP = F.notas.filter((x) => x.tipo === 'prestada').length;
    const nV = varredura(F.notas).length;
    const aba = (k2, t) => h('button', { class: F.aba === k2 ? 'on' : '', id: 'nf-' + k2, onclick: () => { F.aba = k2; redesenha(); } }, t);
    const cab = h('div', { class: 'head' }, h('div', null, avulso ? null : h('button', { class: 'btn ghost sm nfvolta', onclick: entrada }, '← Competências'), h('h1', null, 'NFS-e · ' + compLonga(S.comp)), h('div', { class: 'sub' }, 'Notas de serviço do padrão nacional: ISS, retenções federais e IBS/CBS.',
      F.salvoEm ? h('span', { class: 'small', id: 'nf-salvo', style: { marginLeft: '10px', color: 'var(--mut2)' } }, (F.alterada ? 'Notas alteradas e salvas em ' : 'Salvo em ') + new Date(F.salvoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) : null)),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        F.notas.length && !travada ? h('button', { class: 'btn ghost sm', id: 'nf-recomecar', title: 'Descartar as notas importadas e começar de novo', onclick: recomecar }, '↺ Recomeçar') : null,
        h('div', { class: 'seg' }, aba('tomada', `Tomadas (${nT})`), aba('prestada', `Prestadas (${nP})`), aba('varredura', nV ? `Retenções a conferir (${nV})` : 'Retenções a conferir'), aba('reinf', 'EFD-Reinf'))));
    if (F.aba === 'varredura' || F.aba === 'reinf') return [cab, painel(), F.aba === 'varredura' ? telaVarredura() : telaReinf()];
    const inp = h('input', { type: 'file', multiple: true, accept: '.xml,.pdf,.zip', style: { display: 'none' }, onchange: () => importar(inp.files) });
    const drop = travada ? h('div', { class: 'msg info slim' }, h('b', null, 'Competência fechada. '), 'Para importar notas, destrave no Resumo da empresa.') : h('div', { class: 'drop slim2 so-pc', tabindex: '0', onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); importar(e.dataTransfer.files); } },
    ...(F.prog ? [h('b', null, `Lendo ${F.prog.i} de ${F.prog.n} arquivo(s)…`), h('div', { class: 'nfprog' }, h('i', { style: { width: Math.round((F.prog.i / Math.max(1, F.prog.n)) * 100) + '%' } })), h('div', { class: 'small muted' }, F.prog.nome || '')]
      : [h('b', null, 'Arraste os XMLs (ou PDFs da DANFSe) das notas de serviço'), h('div', { class: 'small muted' }, 'Prestadas e tomadas juntas: o sistema separa pelo CNPJ. ZIP também vale.')]), inp);
    if (F.prog) drop.classList.add('lendo');
    const lst = daAba();
    const ult = F.ultimaImp ? h('div', { class: 'msg ' + (F.ultimaImp.lidas ? 'ok' : 'warn') + ' slim', id: 'nf-resumo-imp' }, h('b', null, F.ultimaImp.lidas ? `${F.ultimaImp.arquivos} arquivo(s) lido(s): ` : F.ultimaImp.repetidas && !F.ultimaImp.erros ? 'Nenhuma nota nova' : 'Nenhuma nota desta empresa nos arquivos enviados. '),
      F.ultimaImp.lidas ? `${F.ultimaImp.tom} tomada(s) e ${F.ultimaImp.pre} prestada(s) adicionadas` : F.ultimaImp.repetidas && !F.ultimaImp.erros ? '' : 'Confira os arquivos e o motivo abaixo.', F.ultimaImp.repetidas ? ` · ${F.ultimaImp.repetidas} já estavam importadas` : '', F.ultimaImp.erros ? ` · ${F.ultimaImp.erros} não reconhecido(s)` : '', F.ultimaImp.salvo ? ' · salvo automaticamente' : '') : null;
    const erros = F.erros.length ? h('details', { class: 'small', style: { margin: '8px 0' } }, h('summary', { style: { color: 'var(--red)', cursor: 'pointer' } }, `${F.erros.length} arquivo(s) não reconhecido(s) — ver o motivo`), ...F.erros.map((e) => h('div', { class: 'muted' }, e))) : null;
    const usar = !travada ? botaoCapturadas({ S, emp, comp: S.comp, tipos: ['nfse_prest', 'nfse_tom'], receber: (fs) => importar(fs), rotulo: 'Usar NFS-e capturadas' }) : null;
    if (!lst.length) return [cab, F.notas.length ? painel() : null, drop, ult, usar, erros, h('div', { class: 'card allok', style: { marginTop: '14px' } }, F.notas.length ? `Nenhuma nota ${F.aba} importada.` : 'Importe as notas para ver ISS, retenções e alertas.')];
    return [cab, painel(), drop, ult, usar, erros, tabela(lst), resumo(lst),
      h('div', { class: 'acts-end sticky' }, h('button', { class: 'btn ghost', onclick: excel }, 'Excel (notas e guias)'),
        F.concluida && F.notas.some((x) => x.tipo === 'tomada') ? h('button', { class: 'btn ghost so-pc', id: 'nf-lembrar', title: 'Cadastrar as guias deste mês como atividades recorrentes', onclick: lembrarTodoMes }, 'Lembrar todo mês') : null,
        travada ? null : h('button', { class: 'btn primary so-pc', id: 'nf-salvar', disabled: !!F.salvando, onclick: salvarResumo }, F.salvando ? 'Salvando…' : F.concluida ? 'Atualizar e ver o demonstrativo' : 'Concluir competência'))];
  }

  async function importar(files) {
    if (F.importando) return; F.importando = true; // a mesma importação não roda duas vezes ao mesmo tempo
    try { await importarJa(files); } catch (e) { toast('Erro na importação: ' + e.message); } finally { F.importando = false; F.prog = null; redesenha(); }
  }
  async function importarJa(files) {
    const fila = Array.from(files).map((f) => ({ nome: f.name, obter: () => f.arrayBuffer().then((b) => new Uint8Array(b)) }));
    let lidas = 0; const novas = []; let repetidas = 0; const errosAntes = F.erros.length; let feitos = 0;
    F.prog = { i: 0, n: fila.length }; F.ultimaImp = null; redesenha();
    const passo = () => new Promise((ok) => setTimeout(ok, 0));
    while (fila.length) {
      const f = fila.shift();
      feitos++; F.prog = { i: feitos, n: feitos + fila.length, nome: f.nome };
      if (feitos === 1 || feitos % 3 === 0 || !fila.length) { redesenha(); await passo(); }
      try {
        const bytes = await f.obter(); const ext = f.nome.toLowerCase().split('.').pop();
        let x;
        if (ext === 'zip') { (await lerZip(bytes)).forEach((z) => fila.push({ nome: z.nome, obter: async () => z.bytes })); continue; }
        if (ext === 'xml') x = lerXmlNfse(new TextDecoder('utf-8').decode(bytes), f.nome);
        else if (ext === 'pdf') x = lerDanfse(linhasPdf(await textoDoPdf(bytes)), f.nome);
        else throw new Error('Formato não suportado');
        if (F.notas.some((y) => y.chave === x.chave) || novas.some((y) => y.chave === x.chave)) { repetidas++; continue; }
        novas.push(x);
      } catch (e) { F.erros.push(`${f.nome}: ${e.message}`); }
    }
    F.prog = null;
    // conferência pelo CNPJ: a empresa precisa ser a prestadora ou a tomadora
    const fora = new Map();
    for (const x of novas) if (x.prest.cnpj !== emp.cnpj && x.toma.cnpj !== emp.cnpj) { const c = x.toma.cnpj || x.prest.cnpj; fora.set(c, (fora.get(c) || 0) + 1); }
    const esc = await conferirEmpresa({ S, emp, itens: [...fora.entries()].map(([c, q]) => ({ tipo: 'cnpj', valor: c, oque: `${q} nota(s) com este tomador` })), abrir: (id) => abrirEmp?.(id, 'nfse') });
    if (esc === 'cancelar') { toast('Importação cancelada.'); redesenha(); return; }
    if (esc === 'trocou') { guardarImportacao('nfse', files); return; }
    let nt = 0;
    for (const x of novas) { x.tipo = tipoDe(x); F.notas.push(x); lidas++; if (x.tipo === 'tomada') nt++; }
    const t = F.notas.filter((x) => x.tipo === 'tomada').length, p = F.notas.length - t;
    if (lidas) F.aba = t || !p ? 'tomada' : 'prestada';
    const salvo = lidas ? await salvarRascunho() : false;
    F.ultimaImp = { arquivos: feitos, lidas, tom: nt, pre: lidas - nt, repetidas, erros: F.erros.length - errosAntes, salvo };
    redesenha(); toast(lidas ? `${lidas} nota(s) importada(s)${salvo ? ' e salvas' : ''}.` : repetidas ? 'As notas enviadas já estavam importadas.' : 'Nenhuma nota reconhecida nos arquivos enviados.');
  }

  const alertasDe = (x) => alertas(x, { tipo: x.tipo, comp: S.comp });
  function bolinha(x) {
    const A = alertasDe(x); const at = A.filter((a) => a.nivel === 'atencao');
    const cor = at.length ? 'amber' : 'green';
    const resumoTxt = [`NFS-e ${x.numero} · ${fmtMoeda(x.vServ)}`, `ISS ${fmtMoeda(x.vISS)}${x.issRetido ? ' (retido)' : ''} · incidência: ${x.locIncid.nome || '—'}`,
      `Retenções federais: ${fmtMoeda(csrfDe(x) + x.irrf + x.inss)}`, ...(at.length ? at.map((a) => '⚠ ' + a.titulo) : ['Sem alertas'])].join('\n');
    return h('span', { class: 'dot ' + cor, title: resumoTxt });
  }
  // painel do mês (padrão do Fronteira): o que entrou, o que foi retido e o que falta reter
  function painel() {
    const tom = F.notas.filter((x) => x.tipo === 'tomada'), pre = F.notas.filter((x) => x.tipo !== 'tomada');
    const soma = (l, f) => r2(l.reduce((t, x) => t + (f(x) || 0), 0));
    const issRet = soma(tom, (x) => (x.issRetido ? x.vISS : 0));
    const fed = soma(tom, (x) => csrfDe(x) + x.irrf + x.inss);
    const vr = varredura(F.notas); const falta = r2(vr.reduce((t, r) => t + r.falta.reduce((a, f) => a + f.valor, 0), 0));
    const card = (cls, rot, val, sub, onclick) => h('div', { class: 'nfk ' + cls + (onclick ? ' clic' : ''), onclick }, h('small', null, rot), h('b', null, val), h('em', null, sub));
    return h('div', { class: 'nfks' },
      card('', 'Notas tomadas', fmtMoeda(soma(tom, (x) => x.vServ)), `${tom.length} nota${tom.length === 1 ? '' : 's'}`, () => { F.aba = 'tomada'; redesenha(); }),
      card('', 'Notas prestadas', fmtMoeda(soma(pre, (x) => x.vServ)), `${pre.length} nota${pre.length === 1 ? '' : 's'}`, () => { F.aba = 'prestada'; redesenha(); }),
      card('', 'ISS retido a recolher', fmtMoeda(issRet), 'guia do município'),
      card('', 'Federais retidos', fmtMoeda(fed), 'DARF 5952 · 1708 · INSS na Reinf', () => { F.aba = 'reinf'; redesenha(); }),
      card(vr.length ? 'alerta' : 'ok', 'Retenções a conferir', vr.length ? fmtMoeda(falta) : 'Nenhuma', vr.length ? `${vr.length} nota${vr.length === 1 ? '' : 's'} sem retenção na nota` : 'tudo conferido', () => { F.aba = 'varredura'; redesenha(); }));
  }
  function tabela(lst) {
    const outro = F.aba === 'tomada' ? 'prest' : 'toma';
    return h('div', { class: 'tcard nftab', style: { marginTop: '14px' } }, h('table', { class: 'tbl res', 'data-ord': 'nfse-notas' },
      h('colgroup', null, h('col', { style: { width: '22px' } }), h('col', { style: { width: '96px' } }), h('col'), h('col', { style: { width: '24%' } }), h('col', { style: { width: '112px' } }), h('col', { style: { width: '100px' } }), h('col', { style: { width: '108px' } }), h('col', { style: { width: '112px' } })),
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Nº'), h('th', null, F.aba === 'tomada' ? 'Prestador' : 'Tomador'), h('th', null, 'Serviço'),
        h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, 'ISS'), h('th', { class: 'r' }, 'Retido (fed.)'), h('th', { class: 'r' }, 'Líquido'))),
      h('tbody', null, ...lst.sort((a, b) => (a.competencia || '').localeCompare(b.competencia || '') || Number(a.numero) - Number(b.numero)).map((x) => h('tr', { class: 'clic', onclick: () => detalhe(x) },
        h('td', null, bolinha(x)), h('td', { class: 'num nfn' }, h('b', null, x.numero), h('small', null, fmtData(x.emissao || x.competencia))),
        h('td', null, h('div', { class: 'pn' }, x[outro].nome || fmtCNPJ(x[outro].cnpj)), h('div', { class: 'small muted pn' }, F.aba === 'tomada' ? [x.prest.mun, x.prest.sn].filter(Boolean).join(' · ') : fmtCNPJ(x.toma.cnpj))),
        h('td', null, h('div', { class: 'pn', title: x.servico || x.descricao || '' }, `${x.subitem} · ${servCurto(x)}`)),
        h('td', { class: 'r num' }, fmtMoeda(x.vServ)), h('td', { class: 'r num' }, fmtMoeda(x.vISS), x.issRetido ? h('div', { class: 'small', style: { color: 'var(--blue)' } }, 'retido') : null),
        h('td', { class: 'r num' }, fmtMoeda(r2(csrfDe(x) + x.irrf + x.inss))), h('td', { class: 'r num' }, h('b', null, fmtMoeda(x.vLiq || x.vServ - totalRet(x)))))))));
  }
  const RET_PC = { 0: 'PIS/COFINS/CSLL não retidos', 1: 'PIS/COFINS retidos', 2: 'PIS/COFINS não retidos', 3: 'PIS/COFINS/CSLL retidos', 4: 'PIS/COFINS retidos, CSLL não retida', 5: 'PIS retido, COFINS/CSLL não retidos', 6: 'COFINS retida, PIS/CSLL não retidos', 7: 'COFINS/CSLL retidos, PIS não retido', 8: 'CSLL retida, PIS/COFINS não retidos', 9: 'PIS/CSLL retidos, COFINS não retida' };
  function detalhe(x) {
    const A = alertasDe(x);
    const tomada = x.tipo === 'tomada';
    const lin = (k2, v, forte) => { const din = /^R\$/.test(String(v)) ? ' din' : ''; return h('div', { class: 'nfl' }, h('span', null, k2), forte ? h('b', { class: din.trim() }, v) : h('span', { class: 'v' + din }, v)); };
    const bloco = (titulo, ...linhas) => h('div', { class: 'nfb' }, h('h4', null, titulo), ...linhas.filter(Boolean));
    const retFed = r2(csrfDe(x) + x.irrf + x.inss);
    const corpo = [
      h('div', { class: 'nfhero' },
        h('div', null, h('small', null, `NFS-e ${tomada ? 'tomada' : 'prestada'} · competência ${x.competencia ? x.competencia.slice(5, 7) + '/' + x.competencia.slice(0, 4) : '—'}`), h('h3', null, `Nº ${x.numero}`), h('div', { class: 'nfquem' }, tomada ? x.prest.nome : x.toma.nome)),
        h('div', { class: 'nfval' }, h('small', null, 'Valor do serviço'), h('b', null, fmtMoeda(x.vServ)), h('small', null, `Líquido ${fmtMoeda(x.vLiq || x.vServ - totalRet(x))}`))),
      h('div', { class: 'nfgrid' },
        bloco('Identificação', lin('Prestador', `${x.prest.nome} · ${fmtCNPJ(x.prest.cnpj)}`), lin('Município do prestador', x.prest.mun || '—'), lin('Simples Nacional', x.prest.sn || '—'), lin('Tomador', `${x.toma.nome} · ${fmtCNPJ(x.toma.cnpj)}`), lin('Emissão', fmtData(x.emissao))),
        bloco('Serviço', lin('Código', `${x.cTribNac || x.subitem}`), h('div', { class: 'nftxt' }, x.servico || servCurto(x)), lin('Local da prestação', x.locPrest.nome || '—'), lin('Incidência do ISS', `${x.locIncid.nome || '—'}${x.tribISS ? ' · ' + x.tribISS : ''}`)),
        bloco('Valores', lin('Valor do serviço', fmtMoeda(x.vServ)), x.vDesc ? lin('Desconto', fmtMoeda(x.vDesc)) : null, lin('Base de cálculo do ISS', fmtMoeda(x.vBC)), lin('ISS', `${fmtMoeda(x.vISS)} · ${x.aliq || 0}% · ${x.issRetido ? 'retido pelo tomador' : 'não retido'}`), lin('Valor líquido', fmtMoeda(x.vLiq || x.vServ - totalRet(x)), true)),
        bloco('Retenções (tributação federal)', lin('IRRF', fmtMoeda(x.irrf)), lin('Contribuição previdenciária retida', fmtMoeda(x.inss)), lin('Contribuições sociais retidas', fmtMoeda(csrfDe(x))),
          x.tpRetPisCofins !== undefined && x.tpRetPisCofins !== '' ? h('div', { class: 'small muted' }, RET_PC[x.tpRetPisCofins] || '') : null, lin('Total retido (federal)', fmtMoeda(retFed), true)),
        x.pisProprio || x.cofinsProprio || x.ibscbs ? bloco('Informativos (não são retenção)', x.pisProprio ? lin('PIS – débito da apuração própria', fmtMoeda(x.pisProprio)) : null, x.cofinsProprio ? lin('COFINS – débito da apuração própria', fmtMoeda(x.cofinsProprio)) : null,
          x.ibscbs ? lin('IBS / CBS destacados', `${fmtMoeda(x.ibscbs.ibs)} / ${fmtMoeda(x.ibscbs.cbs)}`) : null, x.ibscbs ? h('div', { class: 'small muted' }, 'Em 2026 os valores de IBS e CBS são informativos (fase de teste).') : null) : null),
      ...(A.length ? [h('div', { class: 'nfal' }, h('h4', null, 'Pontos de atenção'), ...A.map((a) => h('div', { class: 'msg slim ' + (a.nivel === 'atencao' ? 'warn' : 'info') }, h('b', null, a.titulo + ': '), a.texto, h('div', { class: 'small', style: { marginTop: '3px', opacity: '.8' } }, a.base))))] : []),
      x.descricao ? h('div', { class: 'nfdesc' }, h('h4', null, 'Descrição na nota'), h('p', null, x.descricao)) : null,
      h('div', { class: 'small muted nfch' }, 'Chave de acesso: ' + x.chave)];
    abrirModal(`NFS-e nº ${x.numero}`, corpo.filter(Boolean), [], true);
  }
  function resumo(lst) {
    const R = resumoGuias(lst, F.aba);
    const venc = (() => { const [a, m] = compSoma(S.comp, 1).split('-'); return `20/${m}/${a}`; })();
    const cp = (v) => h('button', { class: 'cp', onclick: async () => { try { await navigator.clipboard.writeText(v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })); toast('Copiado.'); } catch { toast('Não foi possível copiar.'); } } }, 'copiar');
    const lin = (t, v, sub) => h('div', { class: 'kv' }, h('span', null, t, sub ? h('span', { class: 'small muted' }, ' · ' + sub) : null), h('span', null, h('b', { class: 'num' }, fmtMoeda(v)), ' ', v ? cp(v) : null));
    return h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, F.aba === 'tomada' ? 'Resumo para as guias (retenções que você fez)' : 'Resumo para as guias (ISS próprio)'),
      h('div', { class: 'pgrid' },
        h('div', null, h('div', { class: 'lbl' }, F.aba === 'tomada' ? 'ISS retido, por município' : 'ISS a recolher, por município'),
          ...(R.iss.length ? R.iss.map((i) => lin(i.mun || '—', i.v)) : [h('div', { class: 'small muted' }, 'Nenhum.')])),
        F.aba === 'tomada' ? h('div', null, h('div', { class: 'lbl' }, 'Federais'),
          lin('DARF 5952 · PIS/COFINS/CSLL', R.csrf, 'vence ' + venc), lin('DARF 1708 · IRRF', R.irrf, 'vence ' + venc), lin('INSS retido', R.inss, 'pela DCTFWeb (EFD-Reinf R-2010)'),
          h('div', { class: 'small muted', style: { marginTop: '4px' } }, emp.iss_dia ? `ISS retido vence no dia ${emp.iss_dia} do mês seguinte (Cadastro › Perfil da empresa).` : 'Informe o dia de vencimento do ISS retido no Perfil da empresa.'),
          h('div', { class: 'small muted', style: { marginTop: '6px' } }, 'Retenções de até R$ 10,00 ficam fora do DARF (dispensadas).'))
          : h('div', null, h('div', { class: 'lbl' }, 'Retenções sofridas (para compensar)'), lin('PIS/COFINS/CSLL', R.csrf), lin('IRRF', R.irrf), lin('INSS', R.inss))));
  }
  function excel() {
    const cols = [{ titulo: 'Tipo', largura: 9 }, { titulo: 'Nº', largura: 8 }, { titulo: 'Competência', largura: 11 }, { titulo: 'Prestador', largura: 30 }, { titulo: 'CNPJ prestador', largura: 19 }, { titulo: 'Tomador', largura: 30 },
      { titulo: 'Subitem', largura: 8 }, { titulo: 'Incidência ISS', largura: 16 }, { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'ISS', tipo: 'moeda' }, { titulo: 'ISS retido?', largura: 9 },
      { titulo: 'IRRF', tipo: 'moeda' }, { titulo: 'INSS', tipo: 'moeda' }, { titulo: 'PIS/COFINS/CSLL', tipo: 'moeda' }, { titulo: 'Total retido', tipo: 'moeda' }, { titulo: 'Líquido', tipo: 'moeda' }, { titulo: 'Alertas', largura: 40 }];
    const linhas = F.notas.map((x) => [x.tipo === 'tomada' ? 'Tomada' : 'Prestada', x.numero, fmtData(x.competencia), x.prest.nome, fmtCNPJ(x.prest.cnpj), x.toma.nome, x.subitem, x.locIncid.nome, x.vServ, x.vISS, x.issRetido ? 'Sim' : 'Não',
      x.irrf, x.inss, csrfDe(x), { f: 'IF(K{L}="Sim",J{L},0)+L{L}+M{L}+N{L}', v: totalRet(x) }, x.vLiq, alertasDe(x).filter((a) => a.nivel === 'atencao').map((a) => a.titulo).join('; ')]);
    const n = linhas.length; if (n) linhas.push(['Total', '', '', '', '', '', '', '', ...['I', 'J'].map((c) => ({ f: `SUM(${c}4:${c}${3 + n})`, s: 'total' })), '', ...['L', 'M', 'N', 'O', 'P'].map((c) => ({ f: `SUM(${c}4:${c}${3 + n})`, s: 'total' })), '']);
    baixar(gerarXlsx([
      { nome: 'Notas', titulo: `NFS-e ${compBarra(S.comp)} · ${emp.razao}`, colunas: cols, linhas },
    ], 'apura.'), `NFS-e ${compBarra(S.comp).replace('/', '-')} ${emp.razao.slice(0, 30)}.xlsx`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
  }
  // ---------------------------------------------------------------- varredura: deveria ter retido
  function telaVarredura() {
    const lst = varredura(F.notas);
    const tom = F.notas.filter((x) => x.tipo === 'tomada').length;
    if (!tom) return h('div', { class: 'card allok' }, 'Importe as notas tomadas para conferir as retenções.');
    if (!lst.length) return h('div', null, h('div', { class: 'card allok' }, h('div', { class: 'big' }, '✓'), h('b', { style: { color: 'var(--txt)' } }, `Nenhuma retenção a conferir nas ${tom} notas tomadas`),
      h('div', { class: 'small', style: { marginTop: '6px' } }, 'O apura. compara o código do serviço (LC 116) e o regime do prestador com as regras de retenção.')));
    const tot = (t) => r2(lst.reduce((s2, r) => s2 + r.falta.filter((f) => f.trib === t).reduce((a, f) => a + f.valor, 0), 0));
    return h('div', null,
      h('div', { class: 'msg warn slim' }, h('b', null, `${lst.length} nota(s) vieram SEM retenção, mas o tipo de serviço costuma ter. `), 'Estas sugestões não entram nas guias nem no painel. Confira o contrato e o regime do prestador: se a retenção era devida, o tomador responde por ela.'),
      h('div', { class: 'kpis' }, ...['IRRF', 'PIS/COFINS/CSLL', 'INSS', 'ISS'].map((t) => h('div', { class: 'kpi ' + (tot(t) ? 'amber' : '') }, h('div', { class: 'small muted' }, 'Possível ' + t + ' não retido'), h('div', { class: 'v num' }, fmtMoeda(tot(t)))))),
      h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res rcf', 'data-ord': 'nfse-ret' },
        h('colgroup', null, h('col', { style: { width: '92px' } }), h('col', { style: { width: '27%' } }), h('col'), h('col', { style: { width: '118px' } }), h('col', { style: { width: '170px' } }), h('col', { style: { width: '170px' } })),
        h('thead', null, h('tr', null, h('th', null, 'Nº'), h('th', null, 'Prestador'), h('th', null, 'Serviço'), h('th', { class: 'r' }, 'Valor da nota'), h('th', null, 'Possível retenção'), h('th', { class: 'r' }, 'Valor esperado'))),
        h('tbody', null, ...lst.flatMap(({ x, falta }) => [
          ...falta.map((f, i) => h('tr', { class: 'rcl' + (i ? ' cont' : '') },
            h('td', { class: 'num' }, i ? '' : h('b', null, x.numero)),
            h('td', null, i ? '' : h('div', { class: 'rcn' }, x.prest.nome), i ? null : h('div', { class: 'small muted' }, x.prest.sn || '')),
            h('td', null, i ? '' : h('div', { class: 'rcs' }, `${x.subitem} · ${TABELA_SERVICOS[x.subitem]?.nome || x.servico}`)),
            h('td', { class: 'r num' }, i ? '' : fmtMoeda(x.vServ)),
            h('td', null, h('span', { class: 'pill amber' }, f.trib), f.aliq ? h('span', { class: 'small muted' }, ` ${String(f.aliq).replace('.', ',')}%`) : null),
            h('td', { class: 'r num' }, h('b', null, fmtMoeda(f.valor)), ' ', btnCp(f.valor)))),
          h('tr', { class: 'rcf-base' }, h('td'), h('td', { colspan: 5 }, h('span', { class: 'small muted' }, 'Fundamento: ', falta.map((f) => `${f.trib} — ${f.base}`).join(' · ')))),
        ])))));
  }
  // ---------------------------------------------------------------- EFD-Reinf (sem Excel: copiar campo a campo)
  function telaReinf() {
    const { r2010, r4020 } = linhasReinf(F.notas);
    const [a, m] = compSoma(S.comp, 1).split('-');
    const bloco = (titulo, sub, linhas, vazio) => h('div', { class: 'card', style: { marginBottom: '14px' } }, h('h3', null, titulo), h('div', { class: 'small muted', style: { margin: '-8px 0 12px' } }, sub),
      linhas.length ? h('div', null, ...linhas) : h('div', { class: 'small muted' }, vazio));
    const lin = (k2, v, cp = v) => h('div', { class: 'lin' }, h('span', { class: 'k' }, k2), h('span', { class: 'v num' }, v), cp !== null ? btnCp(cp) : h('span'));
    return h('div', null,
      h('div', { class: 'msg info slim' }, h('b', null, 'Prazo: '), `transmita a EFD-Reinf até 15/${m}/${a} (dia 15 do mês seguinte). Os DARFs 5952 e 1708 vencem no último dia útil do 2º decêndio (por volta de 20/${m}/${a}). No R-4020, o período é o mês do pagamento ao prestador.`),
      bloco('R-2010 · Serviços tomados com cessão de mão de obra (INSS retido)', 'Um evento por prestador (CNPJ) no período.', r2010.map((r) => h('div', { class: 'rev' },
        h('div', { class: 'lin', style: { fontSize: '12.5px' } }, h('b', null, r.nome), h('span', { class: 'small muted', style: { flex: 1 } }, ` · NFS-e ${r.numero}`)),
        lin('CNPJ do prestador', fmtCNPJ(r.cnpj), r.cnpj), lin('Nº / emissão', `${r.numero} · ${fmtData(r.emissao)}`, r.numero), lin('Valor bruto', fmtMoeda(r.bruto), semR(r.bruto)), lin('Base de cálculo', fmtMoeda(r.base), semR(r.base)), lin('INSS retido (11%)', fmtMoeda(r.inss), semR(r.inss)))),
      'Nenhuma nota tomada com INSS retido.'),
      bloco('R-4020 · Pagamentos a pessoa jurídica (IRRF e PIS/COFINS/CSLL)', 'Natureza do rendimento sugerida pelo código do serviço (Tabela 01 da EFD-Reinf). Confira antes de informar.', r4020.map((r) => h('div', { class: 'rev' },
        h('div', { class: 'lin', style: { fontSize: '12.5px' } }, h('b', null, r.nome), h('span', { class: 'small muted', style: { flex: 1 } }, ` · NFS-e ${r.numero} · serviço ${r.subitem}`)),
        lin('CNPJ do beneficiário', fmtCNPJ(r.cnpj), r.cnpj), lin('Natureza do rendimento', r.nat ? `${r.nat} · ${r.natNome}` : 'confira na Tabela 01', r.nat || null), lin('Valor do rendimento', fmtMoeda(r.rendimento), semR(r.rendimento)),
        r.irrf ? lin('IRRF · DARF 1708 (Reinf 170806)', fmtMoeda(r.irrf), semR(r.irrf)) : null, r.csrf ? lin('PIS/COFINS/CSLL · DARF 5952 (Reinf 595207)', fmtMoeda(r.csrf), semR(r.csrf)) : null)),
      'Nenhuma nota tomada com IRRF ou PIS/COFINS/CSLL retidos.'));
  }
  const semR = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const btnCp = (v) => h('button', { class: 'cp', title: 'Copiar', onclick: async (e) => { e.stopPropagation(); const t = typeof v === 'number' ? semR(v) : String(v); try { await navigator.clipboard.writeText(t); toast('Copiado.'); } catch { toast('Não foi possível copiar.'); } } }, 'copiar');
  // ---------------------------------------------------------------- salvar o resumo do mês (entra nas Pendências e no fechamento)
  function vencDarf() { const [a, m] = compSoma(S.comp, 1).split('-').map(Number); const d = new Date(a, m - 1, 20); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); }
  function vencIss() { if (!emp.iss_dia) return null; const [a, m] = compSoma(S.comp, 1).split('-').map(Number); const ult = new Date(a, m, 0).getDate(); return `${a}-${String(m).padStart(2, '0')}-${String(Math.min(emp.iss_dia, ult)).padStart(2, '0')}`; }
  // descarta as notas importadas nesta tela (o resumo já salvo e as guias continuam até você salvar de novo)
  async function recomecar() {
    if (!await confirmar({ titulo: `Recomeçar a NFS-e de ${compLonga(S.comp)}?`, texto: F.apId ? 'As notas importadas nesta tela serão descartadas. O resumo já salvo e as guias continuam como estão até você salvar um resumo novo.' : 'As notas importadas nesta tela serão descartadas.', ok: 'Recomeçar', cancelar: 'Cancelar' })) return;
    F.notas = []; F.erros = []; F.aba = 'tomada'; F.ultimaImp = null; if (F.apId && !F.concluida) await salvarRascunho(); redesenha(); toast('Concluído. Importe as notas novamente.');
  }
  // salvamento automático: as notas ficam guardadas como "Em andamento" até concluir a competência
  async function salvarRascunho() {
    if (travada) return false;
    try {
      const atual = F.apId ? (await store.faturas(emp.id, S.comp + '-01').catch(() => [])).find((a) => a.id === F.apId) : null;
      const concluida = atual?.status === 'concluida';
      const ap = await store.salvarApuracao({ id: F.apId, empresa_id: emp.id, competencia: S.comp + '-01', modo: 'manual', status: concluida ? 'concluida' : 'rascunho',
        dados: { ...(atual?.dados || {}), modulo: 'nfse', notas: F.notas, alterado: concluida ? true : undefined },
        resultado: atual?.resultado || { demo: { titulo: 'NFS-e', kpis: [{ rotulo: 'Notas importadas', valor: F.notas.length, tipo: 'num', destaque: true, sub: 'competência em andamento' }] } } });
      F.apId = ap.id; F.salvoEm = new Date().toISOString(); F.alterada = concluida;
      return true;
    } catch (e) { toast('Não foi possível salvar as notas: ' + e.message); return false; }
  }
  async function salvarResumo() {
    if (F.salvando) return; F.salvando = true; redesenha();
    try {
      const tom = F.notas.filter((x) => x.tipo === 'tomada'); const R = resumoGuias(tom, 'tomada');
      const issRet = r2(R.iss.reduce((t, i) => t + i.v, 0));
      const prest = F.notas.filter((x) => x.tipo !== 'tomada');
      const resultado = { valorPrestadas: r2(prest.reduce((t, x) => t + (x.vServ || 0), 0)), valorTomadas: r2(tom.reduce((t, x) => t + (x.vServ || 0), 0)), tomadas: tom.length, prestadas: F.notas.length - tom.length, issRetido: issRet, csrf: R.csrf, irrf: R.irrf, inss: R.inss, varredura: varredura(F.notas).length };
      resultado.demo = { titulo: 'NFS-e', kpis: [{ rotulo: 'Serviços tomados', valor: Math.round(resultado.valorTomadas * 100), destaque: true, sub: `${tom.length} nota(s)` }, { rotulo: 'Serviços prestados', valor: Math.round(resultado.valorPrestadas * 100), sub: `${prest.length} nota(s)` }, { rotulo: 'ISS retido a recolher', valor: Math.round(issRet * 100) }, { rotulo: 'Federais retidos', valor: Math.round(r2(R.csrf + R.irrf + R.inss) * 100), sub: 'DARF 5952 · 1708 · INSS' }, { rotulo: 'Retenção faltando', valor: varredura(F.notas).length, tipo: 'num', sub: 'notas para conferir' }], decisoes: guiasDoMes(R).map((q) => ({ texto: `${q.receita_descricao}: ${fmtMoeda(q.valor)}`, base: q.venc ? 'vence ' + fmtData(q.venc) : '' })), grafico: { titulo: 'Retenções do mês', itens: [{ rotulo: 'ISS retido', valor: Math.round(issRet * 100) }, { rotulo: 'PIS/COFINS/CSLL', valor: Math.round((R.csrf || 0) * 100) }, { rotulo: 'IRRF', valor: Math.round((R.irrf || 0) * 100) }, { rotulo: 'INSS', valor: Math.round((R.inss || 0) * 100) }] }, eventos: [{ texto: `${F.notas.length} nota(s) conferida(s); ${varredura(F.notas).length} alerta(s) de retenção`, quando: new Date().toISOString() }] };
      const ap = await store.salvarApuracao({ id: F.apId, empresa_id: emp.id, competencia: S.comp + '-01', modo: 'manual', status: 'concluida', dados: { modulo: 'nfse', notas: F.notas }, resultado });
      F.apId = ap.id; F.salvoEm = new Date().toISOString(); F.concluida = true; F.alterada = false;
      // guias a pagar (DARF 5952, DARF 1708 e ISS retido por município): uma por código na competência
      const quero = guiasDoMes(R);
      const atuais = (await store.guias(emp.id)).filter((g) => g.modulo === 'nfse' && g.competencia === S.comp + '-01');
      for (const g of atuais) if (!quero.some((q) => q.receita === g.receita) && g.status !== 'concluida') await store.excluirGuia(g.id);
      for (const q of quero) { const g = atuais.find((x) => x.receita === q.receita);
        await store.salvarGuia({ id: g?.id, empresa_id: emp.id, modulo: 'nfse', receita: q.receita, receita_descricao: q.receita_descricao, competencia: S.comp + '-01', numero: '', vencimento: q.venc, valor_cobrado: 0, valor_calculado: q.valor, valor_contestavel: 0, status: g?.status === 'concluida' && Math.abs(Number(g.valor_calculado) - q.valor) < 0.01 ? 'concluida' : 'aberta', apuracao_id: ap.id }); }
      await store.registrar(emp.id, 'nfse', 'Resumo da NFS-e salvo', { texto: `${tom.length} tomada(s) · ISS retido ${fmtMoeda(issRet)} · federais ${fmtMoeda(r2(R.csrf + R.irrf))}` });
      toast(quero.length ? `Competência concluída · ${quero.length} guia(s) nas Pendências.` : 'Competência concluída.');
      F.salvando = false; redesenha();
      abrirDemo({ ...ap, competencia: S.comp + '-01', status: 'concluida', resultado, atualizado_em: new Date().toISOString() });
      // atividades ligadas a estas guias: marcam feitas no mês; as que ainda não existem, pergunta se cadastra como recorrentes
      if (quero.length) {
        await marcarVinculadas({ store, S, emp, modulo: 'nfse', receitas: quero.map((q) => q.receita) });
        await perguntarRecorrente({ store, S, emp, modulo: 'nfse', itens: quero.map(itemRec) });
      }
    } catch (e) { toast('Não foi possível salvar: ' + e.message); } finally { F.salvando = false; redesenha(); }
  }
  function guiasDoMes(R) {
    const quero = [];
    if (R.csrf > 0) quero.push({ receita: '5952', receita_descricao: 'DARF 5952 · PIS/COFINS/CSLL retidos', valor: R.csrf, venc: vencDarf() });
    if (R.irrf > 0) quero.push({ receita: '1708', receita_descricao: 'DARF 1708 · IRRF retido', valor: R.irrf, venc: vencDarf() });
    for (const i of R.iss) if (i.v > 0) quero.push({ receita: 'ISS ' + (i.mun || '').slice(0, 40), receita_descricao: `ISS retido · ${i.mun || 'município'}`, valor: i.v, venc: vencIss() });
    return quero;
  }
  const itemRec = (q) => ({ receita: q.receita, titulo: q.receita_descricao.replace(' · ', ' – '), venc: q.venc, dia: /^ISS /.test(q.receita) ? emp.iss_dia || null : 20 }); // DARF: dia 20, antecipa se cair no fim de semana
  function lembrarTodoMes() {
    const quero = guiasDoMes(resumoGuias(F.notas.filter((x) => x.tipo === 'tomada'), 'tomada'));
    if (!quero.length) { toast('Nenhuma guia de imposto retido neste mês.'); return; }
    perguntarRecorrente({ store, S, emp, modulo: 'nfse', itens: quero.map(itemRec), forcar: true });
  }
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  redesenha();
  const pend = retomarImportacao('nfse', emp.id); if (pend) setTimeout(() => importar(pend), 50);
  // veio da Captura de notas ("Importar para o módulo NFS-e"): carrega as capturadas e abre a verificação de retenções
  if (S.nfseAuto === emp.id && !travada) {
    S.nfseAuto = null;
    setTimeout(async () => {
      const fs = await xmlsCapturados(store, emp.id, S.comp, ['nfse_prest', 'nfse_tom']);
      if (!fs.length) { toast('Nenhuma NFS-e completa capturada nesta competência.'); return; }
      await importar(fs);
      if (varredura(F.notas).length) { F.aba = 'varredura'; redesenha(); toast('Notas importadas. Veja as “Retenções a conferir”.'); }
    }, 50);
  } else if (S.nfseAuto === emp.id) { S.nfseAuto = null; toast('Competência fechada: destrave no Resumo da empresa para importar.'); }
  if (F.tela === 'lista') await entrada();
  return raiz;
}
