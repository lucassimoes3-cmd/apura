// apura. — módulo SPED Fiscal (EFD ICMS/IPI): diagnóstico, perguntas, classificação das entradas e TXT editado
// O arquivo é lido e editado no navegador. 1.8.0: o TXT original fica guardado (últimas 3 competências) e o trabalho é salvo sozinho.
import { h, toast, fmtMoeda, fmtCNPJ, fmtData, compBarra, compLonga, compSoma, confirmar } from '../ui.js';
import { subUso, lerSpedEfd, bytesParaTexto, textoParaBytes, diagnostico, itensDaNota, infoNota, editar, validar, TIPOS, ORDEM_TIPOS } from '../fiscal/sped.js';
import { sugerirClasse, limparDescricao, chaveDesc, ehIndustria, r2 } from '../fiscal/calculo.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { nomeLimpo, chaveProduto } from '../fiscal/produto.js';
import { dicaEntrada, apuracaoEsperada, segmento } from '../fiscal/biblioteca.js';
import { landingModulo, demonstrativo, evento, cardConsertar, excluirCompetencia } from './modulo.js';
import { viewConsertar, conferenciaPva } from './consertar.js';
import { conferirEmpresa, guardarImportacao, retomarImportacao } from './conferencia.js';
import { ehFronteira, separarClassesFatura } from './fronteira.js';
import { carregarEntradas, notasDoSped, conferir, milhar } from '../fiscal/conferirEntradas.js';
import { abrirEmissao } from './notasSped.js';

const ESTADOS = {};
// 1.24.0: o relatório "Notas SPED × entradas" usa o SPED que está aberto nesta tela, com as escolhas ainda não salvas
export function estadoSpedEmUso(empId, comp) {
  const F = ESTADOS[`${empId}|${comp}`]; if (!F?.sp || !F.diag) return null;
  const removidas = new Set([...(F.resp.canceladas ? F.diag.canceladas : []), ...(F.resp.avulsas ? F.diag.avulsas : [])].map((d) => d.i));
  return { sp: F.sp, removidas, periodo: new Set(F.periodo || []), mesma: F.resp.mesma || {} };
}
const SSE = ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'];
const MAP_FR = { insumo: 'insumo', embalagem: 'insumo', revenda: 'revenda', uso: 'uso', ativo: 'imob_prod', fora: null };

export async function viewSped({ S, abrir: abrirEmp, cabecalho }) {
  const store = S.store; const emp = S.empresa;
  const k = `${emp.id}|${S.comp}`;
  const F = ESTADOS[k] || (ESTADOS[k] = { passo: 1, sp: null, diag: null, resp: {}, cls: {}, periodo: new Set(), filtro: 'pend', agrupar: 'itens', res: null, mem: null, transf: null });
  if (!F.mem) {
    const grupo = (S.todasEmpresas || S.empresas || []).filter((e) => e.cnpj.slice(0, 8) === emp.cnpj.slice(0, 8)).map((e) => e.id);
    const ap = await store.aprendidos(grupo.length ? grupo : [emp.id]).catch(() => []);
    ap.sort((a, b) => (a.empresa_id === emp.id) - (b.empresa_id === emp.id));
    F.mem = Object.fromEntries(ap.map((a) => [a.chave, a.classificacao]));
  }
  if (!F.transf) F.transf = (await store.transferidas(emp.id).catch(() => [])).filter((t) => t.modulo === 'sped' && t.competencia_destino?.slice(0, 7) === S.comp);
  F.fronteira = (await store.resumos([emp.id], S.comp + '-01', S.comp + '-01').catch(() => [])).filter((a) => ehFronteira(a) && !a.resultado?.semMovimento);
  // faturas concluídas antes da separação por classe: refaz a partir do que ficou salvo e guarda (uma vez só)
  const antigas = F.fronteira.filter((a) => Object.values(a.resultado?.receitas || {}).some((x) => !x.porClasse));
  if (antigas.length) {
    const completas = await store.faturas(emp.id, S.comp + '-01').catch(() => []);
    for (const a of antigas) {
      try {
        const cheia = completas.find((x) => x.id === a.id); const pc = await separarClassesFatura(S, store, emp, cheia); if (!pc) continue;
        for (const [rec, x] of Object.entries(a.resultado.receitas)) if (!x.porClasse && pc[rec]) x.porClasse = pc[rec];
        const dados = cheia.dados; for (const [rec, c] of Object.entries(dados.concluidos || {})) if (!c.porClasse && pc[rec]) c.porClasse = pc[rec];
        await store.salvarApuracao({ id: a.id, resultado: { ...cheia.resultado, receitas: a.resultado.receitas }, dados }).catch(() => {});
      } catch { /* fica sem separação; a sugestão avisa */ }
    }
  }
  const travada = (emp.travas || []).includes(S.comp);
  const seg = emp.perfil_fiscal?.segmento || 'comercio';
  const raiz = h('div');
  const redesenha = () => { raiz.replaceChildren(...tela().filter(Boolean)); agendarSalvar(); };
  // ---------- 1.8.0: salvamento automático (escolhas no banco; TXT original guardado à parte)
  const estado = () => ({ v: 2, passo: F.passo, resp: F.resp, periodo: [...(F.periodo || [])], garSel: F.garSel ? [...F.garSel] : null, filtro: F.filtro, cls: Object.fromEntries(Object.entries(F.cls || {}).filter(([, c]) => c && (c.tipo || c.ok)).map(([kk, c]) => [kk, { tipo: c.tipo, ok: !!c.ok, por: c.por || '' }])) });
  let tSalvar = null;
  function agendarSalvar() { if (!F.sp) return; clearTimeout(tSalvar); tSalvar = setTimeout(salvarEstado, 800); }
  async function salvarEstado(status) {
    if (!F.sp) return;
    try {
      const r = await store.salvarApuracao({ id: F.apId, empresa_id: emp.id, competencia: S.comp + '-01', modo: 'manual', status: status || F.status || 'rascunho',
        dados: { modulo: 'sped', arquivo: F.nomeArq || '', estado: estado() }, resultado: { ...(F.resultado || {}), demo: demoSped() } });
      F.apId = r.id;
    } catch { /* sem conexão: tenta de novo na próxima mudança */ }
  }
  function demoSped() {
    const d = F.diag || {}; const R = F.res; const e = R?.e110;
    const kpis = [{ rotulo: e ? (e.depois.recolher ? 'ICMS a recolher' : 'Saldo credor') : 'Crédito das entradas', valor: e ? (e.depois.recolher || e.depois.transportar) : Math.round((d.creditoC || 0) * 100), destaque: true },
      { rotulo: 'Crédito das entradas', valor: Math.round((R ? R.creditoDepois : d.creditoC || 0) * 100) }, { rotulo: 'Notas de entrada', valor: d.notas || 0, tipo: 'num' },
      R?.garantido?.lancado ? { rotulo: 'Crédito do garantido (E111)', valor: R.garantido.valor } : { rotulo: 'Itens alterados', valor: R ? R.mudancas.filter((m) => m.tipo === 'item').length : 0, tipo: 'num' }];
    const ad = R ? [{ rotulo: 'Crédito das entradas', antes: Math.round(R.creditoAntes * 100), depois: Math.round(R.creditoDepois * 100) }, ...(e ? [{ rotulo: e.depois.recolher ? 'ICMS a recolher' : 'Saldo credor', antes: e.antes.recolher || e.antes.transportar, depois: e.depois.recolher || e.depois.transportar }] : [])] : [];
    const porTipo = {}; for (const y of (F.sp ? linhas() : [])) if (!y.per && y.c.tipo) { const g = TIPOS[y.c.tipo]?.grupo === 'uso' ? 'Uso e consumo' : (TIPOS[y.c.tipo]?.nome || y.c.tipo).split(' (')[0]; porTipo[g] = (porTipo[g] || 0) + Math.round(((y.x.vItem || 0) - (y.x.vDesc || 0)) * 100); }
    const decisoes = [];
    if (F.resp.transf !== undefined) decisoes.push({ texto: F.resp.transf ? 'A empresa destaca ICMS nas transferências' : 'A empresa não destaca ICMS nas transferências' });
    if (R?.garantido?.lancado) decisoes.push({ texto: `Crédito do garantido (revenda) lançado no E111 PB020012: ${fmtMoeda(R.garantido.valor / 100)}`, base: 'Só revenda; uso e consumo e ativo sem crédito (LC 87/96, art. 33, I)' });
    if (F.periodo?.size) decisoes.push({ texto: `${F.periodo.size} nota(s) para apurar no período seguinte` });
    return { titulo: 'SPED Fiscal', kpis, antesDepois: ad, grafico: { titulo: 'Entradas por classificação', itens: Object.entries(porTipo).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([rotulo, valor]) => ({ rotulo, valor })) }, eventos: F.eventos || [], decisoes };
  }
  // receita das saídas e débitos (para a integração com o SPED Contribuições)
  function numerosSped() {
    let receita = 0, refeicoes = 0;
    for (const dd of F.sp.docs) { if (dd.r[2] !== '1' || ['02', '03', '04', '05'].includes(dd.r[6])) continue; for (const i of dd.c190) { const r = F.sp.L[i]; const vo = Math.round(num2(r[5]) * 100); receita += vo; if (!/^[56]40[35]$/.test(r[3])) refeicoes += vo; } }
    const e = F.res?.e110; const ex = F.sp.L.find((r) => r[1] === 'E110');
    return { receitaSaidas: receita, receitaElegivel: refeicoes, debitos: Math.round(num2(ex?.[2]) * 100), recolher: e ? e.depois.recolher : Math.round(num2(ex?.[13]) * 100), garantido: F.res?.garantido?.lancado ? F.res.garantido.valor : 0,
      garantidoDisponivel: Math.round(garantidosDoMes().reduce((t, g) => t + (g.credito || 0), 0) * 100), garantidoRecusado: F.resp.garantido === false };
  }

  function tela() {
    const cab = h('div', { class: 'head' }, h('div', null, h('h1', null, 'SPED Fiscal · ' + compLonga(S.comp)),
      h('div', { class: 'sub' }, 'Ajuste das entradas da EFD ICMS/IPI. Saídas e demais registros não são alterados.')),
      cabecalho ? h('div', { class: 'acts' }, h('button', { class: 'btn ghost sm', id: 'sp-competencias', onclick: () => { F.novo = false; entrada(); } }, '← Competências')) : null);
    const aviso = F.sp ? h('div', { class: 'msg ok slim' }, '✓ Salvo automaticamente: o TXT original fica guardado (últimas 3 competências) e cada escolha é salva. É possível sair e continuar depois.') : null;
    const passos = h('div', { class: 'steps' }, ...['Importar', 'Diagnóstico', 'Conferir entradas', 'Classificar entradas', 'Gerar TXT'].map((t, i) =>
      h('button', { class: 'st' + (F.passo === i + 1 ? ' on' : '') + (F.passo > i + 1 ? ' done' : ''), disabled: !pode(i + 1), onclick: () => ir(i + 1) },
        h('span', { class: 'n' }, F.passo > i + 1 ? '✓' : String(i + 1)), t)),
      F.sp ? h('button', { class: 'btn ghost sm recomecar', id: 'sp-recomecar', title: 'Descartar o arquivo importado e começar de novo', onclick: recomecar }, '↺ Recomeçar') : null);
    const corpo = [passo1, passo2, passoConferir, passo3, passo4][F.passo - 1]();
    return [cab, aviso, transfAviso(), passos, corpo];
  }
  // descarta o SPED importado e as escolhas desta tela; o que foi aprendido de classificação continua guardado
  async function recomecar() {
    if (!await confirmar({ titulo: `Recomeçar o SPED de ${compLonga(S.comp)}?`, texto: 'O arquivo importado e as classificações feitas nesta tela serão descartados. O que o apura aprendeu de classificação dos produtos continua guardado.', ok: 'Recomeçar', cancelar: 'Cancelar' })) return;
    const fica = { mem: F.mem, transf: F.transf, fronteira: F.fronteira };
    for (const k of Object.keys(F)) delete F[k];
    Object.assign(F, { passo: 1, sp: null, diag: null, resp: {}, cls: {}, periodo: new Set(), filtro: 'pend', agrupar: 'itens', res: null }, fica);
    redesenha(); raiz.closest('.content')?.scrollTo({ top: 0, behavior: 'smooth' }); toast('Concluído. Importe o SPED novamente.');
  }
  const pode = (p) => p === 1 || (F.sp && (p <= 4 || pendentes() === 0));
  function ir(p) { if (!pode(p)) return; if (p === 3) F.conf = null; if (p === 5) gerar(); F.passo = p; redesenha(); }

  function transfAviso() {
    if (!F.transf.length) return null;
    return h('div', { class: 'card slim', style: { marginBottom: '14px' } }, h('b', null, `${F.transf.length} nota(s) guardada(s) para apurar nesta competência`),
      h('div', { class: 'small muted', style: { margin: '4px 0 8px' } }, 'Inclua estas notas no Domínio antes de exportar o SPED e marque como incluídas.'),
      ...F.transf.map((t) => h('div', { class: 'kv' }, h('span', null, `NF ${t.numero} · ${t.emitente} · ${fmtMoeda(t.valor)}`),
        h('button', { class: 'btn ghost xs', onclick: async () => { await store.marcarTransferida(t.id, 'incluida'); F.transf = F.transf.filter((x) => x !== t); toast('Marcada como incluída.'); redesenha(); } }, 'Incluída'))));
  }

  // ------------------------------------------------------------ 1. importar
  function passo1() {
    const inp = h('input', { type: 'file', accept: '.txt', style: { display: 'none' }, onchange: () => abrir(inp.files[0]) });
    const drop = h('div', { class: 'drop so-pc', tabindex: '0', onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); abrir(e.dataTransfer.files[0]); } },
    h('b', null, 'Arraste o TXT do SPED exportado do Domínio (sem edição)'), h('div', { class: 'small muted' }, 'EFD ICMS/IPI da competência. O arquivo é lido aqui no navegador.'), inp);
    const info = F.sp ? h('div', { class: 'card' }, h('div', { class: 'kv' }, h('span', null, 'Contribuinte'), h('b', null, F.sp.nome)),
      h('div', { class: 'kv' }, h('span', null, 'CNPJ do arquivo'), h('b', { style: F.sp.cnpj !== emp.cnpj ? { color: 'var(--red)' } : null }, fmtCNPJ(F.sp.cnpj))),
      h('div', { class: 'kv' }, h('span', null, 'Período'), h('b', null, `${fmtData(F.sp.ini)} a ${fmtData(F.sp.fim)}`)),
      h('div', { class: 'kv' }, h('span', null, 'Notas de entrada'), h('b', null, String(F.diag.notas))),
      F.sp.cnpj !== emp.cnpj ? h('div', { class: 'msg err slim', style: { marginTop: '10px' } }, 'O CNPJ do arquivo não é o desta empresa. Confira o estabelecimento.') : null,
      F.sp.ini.slice(0, 7) !== S.comp ? h('div', { class: 'msg warn slim', style: { marginTop: '10px' } }, `O arquivo é de ${compBarra(F.sp.ini.slice(0, 7))}; a competência selecionada é ${compBarra(S.comp)}.`) : null,
      h('div', { class: 'acts-end' }, h('button', { class: 'btn primary', onclick: () => ir(2) }, 'Ver diagnóstico →'))) : null;
    return h('div', { class: 'gridimp' }, travada ? h('div', { class: 'card allok' }, 'Competência fechada. Para editar o SPED, destrave no Resumo da empresa.') : drop, info || h('div'));
  }
  async function abrir(f) {
    if (!f) return;
    try {
      const sp = lerSpedEfd(bytesParaTexto(new Uint8Array(await f.arrayBuffer())));
      const esc = await conferirEmpresa({ S, emp, itens: [{ tipo: 'cnpj', valor: sp.cnpj, oque: 'Arquivo SPED' }, { tipo: 'ie', valor: sp.ie, oque: 'Arquivo SPED' }], abrir: (id) => abrirEmp?.(id, 'sped') });
      if (esc === 'cancelar') { toast('Importação cancelada.'); return; }
      if (esc === 'trocou') { guardarImportacao('sped', f); return; }
      const bytes0 = new Uint8Array(await f.arrayBuffer());
      Object.assign(F, { sp, nomeArq: f.name, diag: diagnostico(sp), resp: {}, cls: {}, periodo: new Set(), res: null, eventos: [evento(`SPED importado (${diagnostico(sp).notas} notas de entrada)`, S.perfil?.nome)] });
      store.guardarArquivo(emp.id, 'sped', S.comp, bytes0).catch((e2) => toast(e2.message));
      guardarPrecos(sp);
      if (F.estadoPend) { const est = F.estadoPend; F.estadoPend = null; restaurar(sp, f.name, est, { id: F.apId }); return; }
      F.resp.canceladas = true; F.resp.avulsas = true; F.resp.limitar = F.diag.acimaInter.length > 0;
      F.resp.ciap = emp.credito_imobilizado === 'ciap';
      sugerir(); redesenha(); toast('SPED lido.');
    } catch (e) { toast(e.message); }
  }

  // ------------------------------------------------------------ 2. diagnóstico e perguntas
  function passo2() {
    const d = F.diag; const sp = F.sp;
    const soma = (lst) => lst.reduce((s, x) => s + num2(x.r[12]), 0);
    const anteriores = d.validas.filter((x) => infoNota(sp, x).emissao < sp.ini);
    const proprias = d.validas.filter((x) => x.r[3] === '0');
    const kpis = h('div', { class: 'kpis' }, kpi('Notas de entrada', String(d.notas)), kpi('Crédito de ICMS (antes)', fmtMoeda(d.creditoC)),
      d.e110 ? kpi(d.e110.recolher ? 'ICMS a recolher (antes)' : 'Saldo credor (antes)', fmtMoeda(d.e110.recolher || d.e110.transportar)) : null);
    const pergs = [];
    let n = 0;
    const perg = (titulo, valor, txt, chave, opcoes) => { n++; pergs.push(h('div', { class: 'perg' },
      h('div', { class: 'pn2' }, String(n)), h('div', { style: { flex: 1 } }, h('b', null, titulo), valor ? h('span', { class: 'valor' }, valor) : null, h('div', { class: 'small muted' }, txt),
        opcoes ? h('div', { class: 'seg', style: { marginTop: '8px' } }, ...opcoes.map(([v, t]) => h('button', { class: F.resp[chave] === v ? 'on' : '', onclick: () => { F.resp[chave] = v; F.res = null; redesenha(); } }, t))) : null))); };
    if (d.canceladas.length) perg(`${d.canceladas.length} nota(s) cancelada(s)`, fmtMoeda(soma(d.canceladas)), 'Notas com situação 02 a 05 no SPED.', 'canceladas', [[true, 'Remover do TXT'], [false, 'Manter']]);
    if (d.avulsas.length) perg(`${d.avulsas.length} nota(s) avulsa(s)`, fmtMoeda(soma(d.avulsas)), 'Série 890 a 899: o Domínio rejeita pelo SPED. Remova do TXT e lance pelo XML.', 'avulsas', [[true, 'Remover do TXT'], [false, 'Manter']]);
    if (d.acimaInter.length) perg(`${d.acimaInter.length} nota(s) com crédito acima da alíquota interestadual`, null, 'O crédito destacado passa de alíquota interestadual × valor da operação. Na fatura 1154 a SEFAZ reconhece só o limite (ex.: base de cálculo maior que o valor da nota).', 'limitar', [[true, 'Limitar o crédito'], [false, 'Manter o destacado']]);
    const transfs = F.sp.entradas.filter((d) => itensDaNota(F.sp, d).some((x) => /^[12]15[12]$/.test(x.cfop)));
    if (F.resp.transf === undefined && emp.perfil_fiscal?.destaca_transf) F.resp.transf = emp.perfil_fiscal.destaca_transf === 'sim';
    { n++; const resp = F.resp.transf; pergs.push(h('div', { class: 'perg', id: 'perg-transf' }, h('div', { class: 'pn2' }, String(n)), h('div', { style: { flex: 1 } },
      h('b', null, 'Esta empresa destaca ICMS nas transferências?'), transfs.length ? h('span', { class: 'valor' }, `${transfs.length} nota(s) de transferência`) : null,
      h('div', { class: 'small muted' }, 'Com destaque, as transferências recebidas entram com o crédito do ICMS; sem destaque, entram sem crédito. A resposta fica guardada no Perfil fiscal da empresa.'),
      h('div', { class: 'seg', style: { marginTop: '8px' } }, ...[[true, 'Sim, destaca'], [false, 'Não destaca']].map(([v, t]) => h('button', { class: resp === v ? 'on' : '', onclick: async () => {
        F.resp.transf = v; F.res = null;
        for (const y of (F.sp ? linhas() : [])) if (!y.c.ok && /^transf_(ind|rev)/.test(y.c.tipo || '')) y.c.tipo = null;   // refaz a sugestão
        try { const pf = { ...(emp.perfil_fiscal || {}), destaca_transf: v ? 'sim' : 'nao' }; await store.salvarEmpresa({ id: emp.id, perfil_fiscal: pf }); emp.perfil_fiscal = pf; } catch { /* fica só nesta tela */ }
        redesenha(); } }, t)))))); }
    perg('Imobilizado ligado à produção', null, 'Decisão da empresa: crédito integral na entrada. A LC 87/96, art. 20, §5º, prevê 1/48 pelo CIAP (bloco G).', 'ciap', [[false, 'Crédito integral'], [true, 'CIAP 1/48 (sem crédito na nota)']]);
    if (d.csosn.length) perg(`${d.csosn.length} nota(s) com CSOSN no campo CST`, null, 'Fornecedor do Simples: o CST vira origem + 90 automaticamente.');
    if (d.cst60.length) perg(`${d.cst60.length} nota(s) com CST 060 e ICMS destacado`, null, 'Com crédito, o CST vira origem + 00 automaticamente (CST 60 não admite crédito).');
    if (d.ipiDesc.length) perg(`${d.ipiDesc.length} nota(s) com IPI igual ao desconto`, null, 'Possível desconto lançado como IPI pelo Domínio. Confira: ' + d.ipiDesc.slice(0, 6).map((x) => 'NF ' + Number(x.r[8])).join(', '));
    if (anteriores.length) perg(`${anteriores.length} nota(s) emitida(s) no mês anterior`, fmtMoeda(soma(anteriores)), 'Confira se não foram escrituradas na competência anterior: ' + anteriores.slice(0, 8).map((x) => 'NF ' + Number(x.r[8])).join(', '));
    if (proprias.length) perg(`${proprias.length} nota(s) própria(s) de entrada`, null, 'Emitidas pelo próprio estabelecimento. Confira se são devoluções de clientes.');
    if (d.semItens.length) perg(`${d.semItens.length} nota(s) sem itens (só C190)`, null, 'Serão classificadas pelo grupo C190.');
    return h('div', null, kpis, ponteFronteira(), h('div', { class: 'card' }, h('h3', null, 'Perguntas'), ...pergs),
      h('div', { class: 'acts-end' }, F.resp.transf === undefined ? h('span', { class: 'small muted', style: { marginRight: '10px' } }, 'Responda se a empresa destaca ICMS nas transferências.') : null, h('button', { class: 'btn primary', disabled: F.resp.transf === undefined, onclick: () => ir(3) }, 'Conferir entradas →')));
  }

  // Crédito do Fronteira: só o garantido (mercadoria para revenda) gera crédito; o diferencial de uso e consumo e de ativo não gera.
  // "Utilizar crédito" lança no SPED um E111 PB020012 (Garantido recolhido) com um E112 por DAR e soma no E110 (campo 08).
  const r2c = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  function garantidosDoMes() {
    const out = [];
    for (const a of (F.fronteira || [])) for (const [k, x] of Object.entries(a.resultado?.receitas || {})) {
      if (!['1154', '1124'].includes(k)) continue;
      const rv = x.revisao; const base = x.cobrado > 0 ? (rv?.valor_final != null && rv.status !== 'enviada' ? rv.valor_final : x.cobrado) : (x.devido || 0);
      const pc = x.porClasse; const tot = pc ? Object.values(pc).reduce((t, v) => t + v, 0) : 0;
      const comp = String(a.competencia).slice(0, 7);
      out.push({ id: a.id + '|' + k, rec: k, dar: x.guia?.numero || '', ref: `${comp.slice(5, 7)}/${comp.slice(0, 4)}`, credito: pc && tot > 0 ? r2c(base * (pc.revenda || 0) / tot) : 0, semClasse: !(pc && tot > 0), base });
    }
    return out;
  }
  function ponteFronteira() {
    const fr = (F.fronteira || []);
    const porRec = {};
    const soma = (o, k, v) => { o[k] = (o[k] || 0) + (v || 0); };
    for (const a of fr) {
      const rec = a.resultado?.receitas;
      if (rec) for (const [k, x] of Object.entries(rec)) {
        const r = porRec[k] ||= { devido: 0, cobrado: 0, base: 0, classes: {}, semClasse: 0 };
        r.devido += x.devido || 0; r.cobrado += x.cobrado || 0;
        const rv = x.revisao; const base = x.cobrado > 0 ? (rv?.valor_final != null && rv.status !== 'enviada' ? rv.valor_final : x.cobrado) : (x.devido || 0);
        r.base += base;
        const pc = x.porClasse; const totPc = pc ? Object.values(pc).reduce((t, v) => t + v, 0) : 0;
        if (pc && totPc > 0) for (const [cl, v] of Object.entries(pc)) soma(r.classes, cl, base * v / totPc);
        else r.semClasse += base;
      }
    }
    const recs = Object.entries(porRec).filter(([, v]) => v.devido > 0 || v.cobrado > 0);
    if (!recs.length) return null;
    const NOME = { uso: 'Diferencial · uso e consumo', ativo: 'Diferencial · ativo imobilizado', insumo: 'Insumo', embalagem: 'Embalagem', outro: 'Sem classe' };
    const linhaRec = ([k, v]) => {
      const antecip = k === '1154' || k === '1124';
      const topo = h('div', { class: 'kv' }, h('span', null, h('b', null, `Receita ${k}`), k === '1106' ? h('span', { class: 'small muted' }, ' · ST por entradas') : null),
        h('span', null, v.cobrado ? h('span', { class: 'small muted' }, `cobrado ${fmtMoeda(v.cobrado)} · `) : null, h('span', { class: 'num' }, `devido ${fmtMoeda(v.devido)}`)));
      if (!antecip) return [topo];
      const fora = Object.entries(v.classes).filter(([cl, x]) => cl !== 'revenda' && x > 0.004).reduce((t, [, x]) => t + x, 0);
      return [topo,
        h('div', { class: 'kv sub' }, h('span', null, '• Garantido (revenda) — ', h('b', null, 'pode creditar')), h('b', { class: 'num', style: { color: 'var(--green)' } }, fmtMoeda(r2c(v.classes.revenda || 0)))),
        fora > 0.004 ? h('div', { class: 'kv sub' }, h('span', { class: 'muted' }, '• Uso e consumo, ativo e demais — fora do crédito'), h('span', { class: 'num muted' }, fmtMoeda(r2c(fora)))) : null,
        v.semClasse > 0.004 ? h('div', { class: 'msg warn slim', style: { marginTop: '6px' } }, `${fmtMoeda(r2c(v.semClasse))} sem separação por item: abra essa fatura no Fronteira uma vez para o apura separar o garantido.`) : null];
    };
    const gars = garantidosDoMes().filter((g) => g.credito > 0.004);
    if (!F.garSel) F.garSel = new Set(gars.map((g) => g.id));
    const total = r2c(gars.filter((g) => F.garSel.has(g.id)).reduce((t, g) => t + g.credito, 0));
    const acao = gars.length ? h('div', { class: 'garbox' },
      h('div', { class: 'seg' },
        h('button', { class: F.resp.garantido === true ? 'on' : '', id: 'gar-usar', onclick: () => { F.resp.garantido = true; F.res = null; redesenha(); } }, 'Utilizar crédito'),
        h('button', { class: F.resp.garantido === false ? 'on' : '', id: 'gar-nao', onclick: () => { F.resp.garantido = false; F.res = null; redesenha(); } }, 'Não utilizar crédito')),
      F.resp.garantido === true ? h('div', { class: 'garlist' },
        ...gars.map((g) => h('label', { class: 'garit' }, h('input', { type: 'checkbox', checked: F.garSel.has(g.id), onchange: (e) => { e.target.checked ? F.garSel.add(g.id) : F.garSel.delete(g.id); F.res = null; redesenha(); } }),
          h('span', null, `Receita ${g.rec} · ${g.ref}`, g.dar ? h('span', { class: 'muted' }, ` · DAR ${g.dar}`) : h('span', { class: 'muted' }, ' · sem número de DAR (sem E112)')), h('b', { class: 'num' }, fmtMoeda(g.credito)))),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, `Entra no TXT: E111 com o código PB020012 (Garantido recolhido) de ${fmtMoeda(total)}, um E112 por DAR e o E110 recalculado. Lance no SPED do mês em que a guia foi paga.`)) : null) : null;
    return h('div', { class: 'card ponte' }, h('h3', null, 'Crédito do Fronteira'),
      ...recs.flatMap(linhaRec).filter(Boolean), acao,
      h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'Só o ICMS garantido (mercadoria para revenda) gera crédito. Uso e consumo e ativo imobilizado ficam de fora.'));
  }
  function opcaoGarantido() {
    if (F.resp.garantido !== true) return null;
    const gs = garantidosDoMes().filter((g) => g.credito > 0.004 && F.garSel?.has(g.id));
    if (!gs.length) return null;
    return { valor: Math.round(gs.reduce((t, g) => t + g.credito, 0) * 100), dars: gs.map((g) => g.dar).filter(Boolean), ref: [...new Set(gs.map((g) => g.ref))].join(', '), faturas: gs };
  }
  // ------------------------------------------------------------ 3. classificação
  const removidas = () => new Set([...(F.resp.canceladas ? F.diag.canceladas : []), ...(F.resp.avulsas ? F.diag.avulsas : [])].map((d) => d.i));
  function linhas() {
    const rem = removidas(); const out = [];
    for (const d of F.sp.entradas) {
      if (rem.has(d.i)) continue;
      const info = infoNota(F.sp, d);
      for (const x of itensDaNota(F.sp, d)) out.push({ d, info, x, c: F.cls[x.i] || (F.cls[x.i] = { tipo: null, por: '', ok: false }), per: F.periodo.has(d.i) });
    }
    return out;
  }
  const pendentes = () => (F.sp ? linhas().filter((y) => !y.per && !y.c.ok).length : 1);
  const chaveSped = (x, info) => `sped|${info.emit.cnpj}|d:${chaveDesc(x.desc)}`;
  function sugerir() {
    const ind = ehIndustria(emp);
    for (const y of linhas()) {
      if (y.c.ok) continue;
      const { x, info } = y;
      let s = null;
      const m = F.mem[chaveSped(x, info)]; if (m) s = { tipo: m, por: 'já classificado antes' };
      if (!s) {
        const c3 = x.cfop.slice(1);
        const porCfop = { '151': 'transf_ind', '152': 'transf_rev', '552': 'transf_ativo', '557': 'transf_ativo', '602': 'saldo_credor', '910': 'bonif_insumo', '911': 'bonif_insumo', '922': 'fat_futura',
          '116': 'rem_futura', '117': 'rem_futura', '923': 'venda_ordem', '551': 'imob_prod', '406': 'imob_prod', '556': 'uso', '407': 'uso', '653': 'combustivel', '101': 'insumo', '401': 'insumo', '201': 'devolucao', '410': 'devolucao' }[c3];
        if (porCfop && !(porCfop === 'devolucao' && info.ind_emit !== '0')) s = { tipo: porCfop, por: `CFOP ${x.cfop}` };
        else if (/^2710|^2711/.test(x.ncm)) s = { tipo: 'combustivel', por: 'NCM de combustível' };
        else {
          const fr = sugerirClasse({ xProd: x.desc, ncm: x.ncm, cfop: x.cfop, cProd: '' }, { emit: { cnpj: info.emit.cnpj } }, emp, F.mem);
          if (fr.classe && MAP_FR[fr.classe]) s = { tipo: MAP_FR[fr.classe], por: fr.por };
          else { const dc = dicaEntrada(seg, x.desc); if (dc) s = { tipo: dc.tipo, por: `manual ${segmento(dc.seg)?.nome || ''}: ${dc.motivo}` }; else if (!ind && /^[12]102$/.test(x.cfop)) s = { tipo: 'revenda', por: 'empresa comercial' }; }
        }
      }
      if (s?.tipo === 'uso' && s.por !== 'já classificado antes') { const su = subUso(x.desc, x.ncm); if (su !== 'uso') s = { tipo: su, por: s.por + ' · pela descrição' }; }
      if (s && (s.tipo === 'transf_ind' || s.tipo === 'transf_rev') && F.resp.transf === false) s = { tipo: s.tipo + '_sem', por: s.por + ' · empresa não destaca ICMS' };
      y.c.tipo = s?.tipo || null; y.c.por = s?.por || '';
      if (s && s.por === 'já classificado antes') y.c.ok = true;   // o que você confirmou antes volta confirmado
    }
  }
  // ------------------------------------------------------------ 3. conferir entradas (1.24.0): SPED × Controle de entradas
  async function carregarConf() {
    const semAcesso = S.nivelDepto?.(emp.meuEscritorio, 'compras') === 'nenhum';
    F.conf = { carregando: true, semAcesso };
    try { F.conf = { semAcesso, entradas: semAcesso ? [] : await carregarEntradas(store, emp.id, S.comp) }; } catch (e) { F.conf = { semAcesso, entradas: [], erro: e.message }; }
    if (F.passo === 3) redesenha();
  }
  const resConf = () => conferir({ notas: notasDoSped(F.sp, removidas()), entradas: F.conf?.entradas || [], comp: S.comp, mesma: F.resp.mesma || {} });
  function passoConferir() {
    const seguir = h('button', { class: 'btn primary', id: 'cf-seguir', onclick: () => { F.filtro = 'pend'; sugerir(); ir(4); } }, 'Classificar entradas →');
    const voltar = h('button', { class: 'btn ghost', onclick: () => ir(2) }, '← Diagnóstico');
    if (!F.conf || F.conf.carregando) { if (!F.conf) carregarConf(); return h('div', { class: 'card allok', id: 'cf-carregando' }, 'Buscando as notas que tiveram entrada no Controle de entradas…'); }
    const mes = compLonga(S.comp).toLowerCase();
    if (F.conf.semAcesso || F.conf.erro) return h('div', null, h('div', { class: 'msg warn', id: 'cf-sem-acesso' }, F.conf.semAcesso ? 'Você não tem acesso ao Controle de entradas deste escritório, então não dá para conferir as notas com as entradas. Peça ao gestor acesso à Controladoria, ou siga para a classificação.' : 'Não foi possível buscar as entradas agora: ' + F.conf.erro),
      h('div', { class: 'acts-end' }, voltar, seguir));
    if (!F.conf.entradas.length) return h('div', null, h('div', { class: 'msg info', id: 'cf-sem-entradas' }, `Ninguém deu entrada em notas desta empresa no Controle de entradas de ${mes} até o mês seguinte. Quando houver entradas, este passo mostra quais notas do SPED ficaram sem entrada.`),
      h('div', { class: 'acts-end' }, voltar, seguir));
    const R = resConf();
    const mudar = (d, per) => { per ? F.periodo.add(d.i) : F.periodo.delete(d.i); F.res = null; redesenha(); };
    const marcar = (d, v) => { (F.resp.mesma ||= {})[d.i] = v; F.res = null; redesenha(); };
    const kp = h('div', { class: 'kpis', id: 'cf-kpis' }, kpi('Batem', `${R.bate.length} nota${R.bate.length === 1 ? '' : 's'}`, 'green'),
      kpi('No SPED sem entrada', `${R.semEntrada.length} nota${R.semEntrada.length === 1 ? '' : 's'}`, R.semEntrada.length ? 'amber' : ''),
      kpi('Com entrada e fora do SPED', `${R.foraSped.length} nota${R.foraSped.length === 1 ? '' : 's'}`, R.foraSped.length ? 'amber' : ''));
    const intro = h('div', { class: 'msg info slim', style: { margin: '0 0 14px' } }, `Notas de terceiros do SPED comparadas com as entradas de ${mes} no Controle de entradas. Toda nota sem entrada fica no SPED, a não ser que você escolha “Período seguinte”.`);
    let lista;
    if (!R.semEntrada.length) lista = h('div', { class: 'card allok', id: 'cf-tudo-bate' }, 'Todas as notas do SPED tiveram entrada no mês.');
    else {
      const per = R.semEntrada.filter((x) => F.periodo.has(x.d.i)).length;
      lista = h('div', null,
        h('div', { class: 'toolbar', style: { marginBottom: '10px' } }, h('b', null, `${R.semEntrada.length} nota${R.semEntrada.length === 1 ? '' : 's'} no SPED sem entrada em ${mes}`), h('div', { class: 'grow' }),
          h('button', { class: 'btn ghost sm', id: 'cf-todas-ficam', disabled: !per, onclick: () => { for (const x of R.semEntrada) F.periodo.delete(x.d.i); F.res = null; redesenha(); } }, 'Todas ficam no SPED'),
          h('button', { class: 'btn ghost sm', id: 'cf-todas-seguinte', disabled: per === R.semEntrada.length, onclick: () => { for (const x of R.semEntrada) F.periodo.add(x.d.i); F.res = null; redesenha(); } }, 'Todas para o período seguinte')),
        h('div', { class: 'tcard' }, h('table', { class: 'tbl cfent', id: 'cf-lista' },
          h('thead', null, h('tr', null, h('th', null, 'NF'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'No Controle de entradas'), h('th', null, 'Esta nota'))),
          h('tbody', null, ...R.semEntrada.map((x) => {
            const { d, info } = x; const vai = F.periodo.has(d.i);
            const achado = x.outroMes ? h('div', null, h('span', { class: 'pill blue' }, 'Entrada em outro mês'), h('small', { class: 'muted', style: { display: 'block', marginTop: '3px' } }, `em ${new Date(x.outroMes.entrada_em).toLocaleDateString('pt-BR')}${x.outroMes.criado_nome ? ' por ' + x.outroMes.criado_nome : ''}`))
              : x.parecida ? h('div', null, h('span', { class: 'pill amber' }, 'Parecida'), h('small', { class: 'muted', style: { display: 'block', margin: '3px 0 5px' } }, `NF ${milhar(x.parecida.numero)} · ${x.parecida.fornecedor}`),
                h('button', { class: 'btn ghost xs', 'data-mesma': 'sim', onclick: () => marcar(d, x.parecida.id) }, 'É a mesma nota'), ' ', h('button', { class: 'btn ghost xs', 'data-mesma': 'nao', onclick: () => marcar(d, 'nao') }, 'Não é'))
                : h('span', { class: 'pill gray' }, 'Sem entrada');
            return h('tr', { 'data-nf': info.numero }, h('td', { class: 'num' }, h('b', null, milhar(info.numero))), h('td', null, h('div', { class: 'pcdesc' }, info.emit.nome), h('small', { class: 'muted' }, fmtCNPJ(info.emit.cnpj))),
              h('td', { class: 'num' }, fmtData(info.emissao)), h('td', { class: 'r num' }, fmtMoeda(info.vDoc)), h('td', null, achado),
              h('td', null, h('div', { class: 'seg' }, h('button', { class: vai ? '' : 'on', 'data-vai': 'sped', onclick: () => mudar(d, false) }, 'Fica no SPED'), h('button', { class: vai ? 'on' : '', 'data-vai': 'seguinte', onclick: () => mudar(d, true) }, 'Período seguinte'))));
          })))));
    }
    const fora = R.foraSped.length ? h('div', { class: 'card cffora', id: 'cf-fora' }, h('b', null, `${R.foraSped.length} nota${R.foraSped.length === 1 ? '' : 's'} com entrada em ${mes} que não ${R.foraSped.length === 1 ? 'está' : 'estão'} no SPED`),
      h('div', { class: 'small muted', style: { margin: '4px 0 8px' } }, 'Confira se faltou escriturar no Domínio antes de exportar o SPED.'),
      ...R.foraSped.slice(0, 12).map((n) => h('div', { class: 'kv' }, h('span', null, `NF ${milhar(n.numero)} · ${n.fornecedor}`), h('span', { class: 'small muted' }, `entrada em ${new Date(n.entrada_em).toLocaleDateString('pt-BR')}${n.criado_nome ? ' por ' + n.criado_nome : ''}`))),
      R.foraSped.length > 12 ? h('div', { class: 'small muted', style: { marginTop: '6px' } }, `E mais ${R.foraSped.length - 12}. Todas estão no relatório de controle.`) : null) : null;
    return h('div', null, kp, intro, lista, fora,
      h('div', { class: 'acts-end' }, voltar, h('button', { class: 'btn ghost', id: 'cf-relatorio', onclick: () => abrirEmissao({ emp, comp: S.comp, res: R, periodo: F.periodo }) }, 'Ver relatório de controle'), seguir));
  }

  function passo3() {
    const todas = linhas(); const vivas = todas.filter((y) => !y.per);
    const cont = { pend: vivas.filter((y) => !y.c.ok && !y.c.tipo).length, sug: vivas.filter((y) => !y.c.ok && y.c.tipo).length, ok: vivas.filter((y) => y.c.ok).length, per: new Set(todas.filter((y) => y.per).map((y) => y.d.i)).size };
    const passa = (y) => F.filtro === 'per' ? y.per : !y.per && (F.filtro === 'todos' || (F.filtro === 'pend' && !y.c.ok && !y.c.tipo) || (F.filtro === 'sug' && !y.c.ok && y.c.tipo) || (F.filtro === 'ok' && y.c.ok));
    const vis = todas.filter(passa);
    const barra = h('div', { class: 'toolbar' },
      h('div', { class: 'seg' }, ...[['pend', `A classificar (${cont.pend})`], ['sug', `Sugeridos (${cont.sug})`], ['ok', `Confirmados (${cont.ok})`], ['todos', 'Todos'], ['per', `Período seguinte (${cont.per})`]]
        .map(([k2, t]) => h('button', { class: F.filtro === k2 ? 'on' : '', onclick: () => { F.filtro = k2; redesenha(); } }, t))),
      h('div', { class: 'seg' }, ...[['itens', 'Itens'], ['forn', 'Por fornecedor'], ['ncm', 'Por NCM']].map(([k2, t]) => h('button', { class: F.agrupar === k2 ? 'on' : '', onclick: () => { F.agrupar = k2; redesenha(); } }, t))),
      h('div', { class: 'grow' }),
      cont.sug ? h('button', { class: 'btn ghost sm', onclick: () => { const mem = []; for (const y of vivas) if (!y.c.ok && y.c.tipo) { y.c.ok = true; mem.push(y); } lembrar(mem); F.res = null; redesenha(); } }, `Aceitar as ${cont.sug} sugestões`) : null,
      h('button', { class: 'btn primary sm', disabled: cont.pend + cont.sug > 0, title: cont.pend + cont.sug ? 'Confirme todos os itens' : '', onclick: () => ir(5) }, 'Gerar →'));
    if (!vis.length) return h('div', null, barra, h('div', { class: 'card allok' }, 'Nada neste filtro.'));
    const opts = (atual, vazio) => [h('option', { value: '' }, vazio), ...ORDEM_TIPOS.map((t) => h('option', { value: t, selected: atual === t }, TIPOS[t].nome))];
    if (F.agrupar !== 'itens') {
      const mapa = new Map();
      for (const y of vis) { const kk = F.agrupar === 'ncm' ? (y.x.ncm || 'sem NCM') : y.info.emit.cnpj + '|' + y.info.emit.nome; if (!mapa.has(kk)) mapa.set(kk, []); mapa.get(kk).push(y); }
      const gr = [...mapa.entries()].sort((a, b) => b[1].length - a[1].length);
      return h('div', null, barra, h('div', { class: 'tcard' }, h('table', { class: 'tbl res', 'data-ord': 'sped-grupos' },
        h('thead', null, h('tr', null, h('th', null, F.agrupar === 'ncm' ? 'NCM' : 'Fornecedor'), h('th', { class: 'r' }, 'Itens'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Tipo do grupo'))),
        h('tbody', null, ...gr.map(([kk, ys]) => {
          const tipos = [...new Set(ys.map((y) => y.c.tipo || ''))]; const atual = tipos.length === 1 ? tipos[0] : '';
          const sel = h('select', { class: 'csel' + (ys.every((y) => y.c.ok) ? ' ok' : atual ? ' sug' : ' none'), style: { maxWidth: '280px' }, onchange: (e) => { if (!e.target.value) return; for (const y of ys) { y.c.tipo = e.target.value; y.c.ok = true; y.c.por = 'você'; } lembrar(ys); F.res = null; redesenha(); } }, ...opts(atual, tipos.length > 1 ? 'Tipos misturados…' : 'A classificar'));
          sel.value = atual;
          return h('tr', null, h('td', null, h('b', null, F.agrupar === 'ncm' ? kk : kk.split('|')[1]), h('div', { class: 'small muted pn' }, [...new Set(ys.map((y) => nomeLimpo(y.x.desc)))].slice(0, 3).join(' · '))),
            h('td', { class: 'r num' }, String(ys.length)), h('td', { class: 'r num' }, fmtMoeda(ys.reduce((s, y) => s + y.x.vItem, 0))),
            h('td', { 'data-ord': atual || '' }, sel, !ys.every((y) => y.c.ok) && atual ? h('button', { class: 'btn ghost xs', style: { marginLeft: '6px' }, onclick: () => { for (const y of ys) { y.c.ok = true; } lembrar(ys); redesenha(); } }, 'Confirmar') : null));
        })))));
    }
    const porNota = new Map(); for (const y of vis.slice(0, 600)) { if (!porNota.has(y.d.i)) porNota.set(y.d.i, []); porNota.get(y.d.i).push(y); }
    return h('div', null, barra, h('div', { class: 'tcard', style: { maxHeight: 'calc(100vh - 330px)', overflow: 'auto' } }, h('table', { class: 'tbl itens', 'data-ord': 'sped-itens' },
      h('thead', null, h('tr', null, h('th', null, 'Produto'), h('th', null, 'NCM'), h('th', null, 'CFOP'), h('th', null, 'CST'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, 'ICMS'), h('th', null, 'Tipo'))),
      h('tbody', null, ...[...porNota.values()].flatMap((ys) => {
        const { d, info } = ys[0]; const per = F.periodo.has(d.i);
        return [h('tr', { class: 'grp' }, h('td', { colspan: '7' }, h('b', null, `NF ${info.numero}`), ` · ${info.emit.nome} · ${info.emit.uf || ''} · ${fmtData(info.emissao)} · ${fmtMoeda(info.vDoc)}`,
          h('button', { class: 'btn ghost xs', style: { marginLeft: '10px' }, onclick: () => { per ? F.periodo.delete(d.i) : F.periodo.add(d.i); F.res = null; redesenha(); toast(per ? 'Nota volta para esta competência.' : 'Nota marcada para apurar no período seguinte.'); } }, per ? 'Trazer de volta' : 'Apurar no período seguinte'))),
        ...ys.map((y) => {
          const sel = h('select', { class: 'csel' + (y.c.ok ? ' ok' : y.c.tipo ? ' sug' : ' none'), style: { maxWidth: '240px' }, onchange: (e) => { y.c.tipo = e.target.value || null; y.c.ok = !!y.c.tipo; y.c.por = 'você'; if (y.c.ok) { lembrar([y]); propagar(y); } F.res = null; redesenha(); } }, ...opts(y.c.tipo, 'A classificar'));
          sel.value = y.c.tipo || '';
          return h('tr', { class: y.c.ok ? 'conf' : '', title: y.x.desc }, h('td', { class: 'prod' }, h('div', { class: 'pn' }, nomeLimpo(y.x.desc))),
            h('td', { class: 'num' }, y.x.ncm), h('td', { class: 'num' }, y.x.cfop), h('td', { class: 'num' }, y.x.cst), h('td', { class: 'r num' }, fmtMoeda(y.x.vItem)), h('td', { class: 'r num' }, fmtMoeda(y.x.icms)),
            h('td', { 'data-ord': y.c.tipo || '' }, sel, !y.c.ok && y.c.tipo ? h('div', { class: 'small muted' }, 'sugestão · ' + y.c.por, ' ', h('a', { onclick: () => { y.c.ok = true; lembrar([y]); propagar(y); redesenha(); } }, 'aceitar')) : null));
        })];
      }))), vis.length > 600 ? h('div', { class: 'small muted', style: { padding: '10px' } }, `Mostrando 600 de ${vis.length} itens. Use “Por fornecedor” ou “Por NCM” para classificar em grupo.`) : null));
  }
  function propagar(y) {
    const dk = chaveDesc(y.x.desc); let n = 0;
    for (const z of linhas()) if (!z.c.ok && z !== y && (chaveDesc(z.x.desc) === dk || (z.info.emit.cnpj === y.info.emit.cnpj && z.x.ncm && z.x.ncm === y.x.ncm))) { z.c.tipo = y.c.tipo; z.c.por = 'semelhança'; n++; }
    if (n) toast(`${n} item(ns) parecido(s) receberam a mesma sugestão.`);
  }
  let fila = [], timer = null;
  function lembrar(ys) {
    for (const y of ys) if (y.c.tipo) { const ch = chaveSped(y.x, y.info); F.mem[ch] = y.c.tipo; fila.push({ chave: ch, classe: y.c.tipo, descricao: limparDescricao(y.x.desc), ncm: y.x.ncm }); }
    clearTimeout(timer); timer = setTimeout(async () => { const lote = [...new Map(fila.map((x) => [x.chave, x])).values()]; fila = []; if (lote.length) await store.aprender(emp.id, lote).catch(() => {}); }, 300);
  }

  // ------------------------------------------------------------ 4. gerar
  function gerar() {
    const dec = {};
    for (const y of linhas()) {
      if (y.per || !y.c.tipo) continue;
      const dd = { tipo: y.c.tipo };
      if (F.resp.limitar && TIPOS[y.c.tipo]?.cred && y.info.emit.uf && y.info.emit.uf !== F.sp.uf) {
        const a = y.x.aliq <= 12 && y.x.aliq > 0 ? (y.x.aliq > 7 ? (SSE.includes(y.info.emit.uf) ? 7 : 12) : y.x.aliq) : (SSE.includes(y.info.emit.uf) ? 7 : 12);
        dd.limite = Math.round(a * (y.x.vItem - y.x.vDesc));
      }
      dec[y.x.i] = dd;
    }
    const remover = removidas(); for (const i of F.periodo) remover.add(i);
    F.res = editar(F.sp, dec, { remover, imobCIAP: !!F.resp.ciap, garantido: opcaoGarantido() });
    F.val = validar(F.sp, F.res);
  }
  // apuração esperada pelo manual do segmento × o que está no E110
  function cardApuracao() {
    const ex = F.sp.L.find((r) => r[1] === 'E110'); if (!ex) return null;
    const n = numerosSped(); const resp = emp.perfil_fiscal?.respostas || {};
    const ap = apuracaoEsperada(seg, resp, { debitos: n.debitos, creditos: Math.round(num2(ex[6]) * 100) }, { receitaRefeicoes: n.receitaElegivel });
    const sg = segmento(seg);
    if (ap.bloqueio) return h('div', { class: 'card apx' }, h('b', null, 'Apuração esperada · ' + ap.titulo), h('div', { class: 'small muted' }, ap.texto));
    if (ap.regra === 'comercio.normal') return h('div', { class: 'card apx' }, h('b', null, 'Apuração esperada'), h('div', { class: 'small muted' }, `${sg ? sg.nome + ' · ' : ''}apuração normal (débitos − créditos ± ajustes). Confira o E110 nas validações acima.`));
    const recolher = n.recolher; const ok = Math.abs(recolher - ap.esperado) <= Math.max(100, ap.esperado * 0.01);
    return h('div', { class: 'card apx ' + (ok ? 'ok' : 'dif') }, h('div', { class: 'apxh' }, h('b', null, 'Apuração esperada · ' + ap.titulo), h('span', { class: 'pill ' + (ok ? 'green' : 'amber') }, ok ? 'Confere com o E110' : 'Diferente do E110')),
      h('div', { class: 'kv' }, h('span', null, ap.texto), h('b', null, fmtMoeda(ap.esperado / 100))), h('div', { class: 'kv' }, h('span', null, 'ICMS a recolher no SPED'), h('b', null, fmtMoeda(recolher / 100))),
      !ok ? h('div', { class: 'small muted', style: { marginTop: '6px' } }, `Ajustes esperados: ${ap.codigos.join(' e ')}. Débito escriturado normal e estornado até a carga de 2,4%. Bebidas com ST ficam fora.`) : null);
  }
  function passo4() {
    if (!F.res) gerar();
    const R = F.res; const e = R.e110;
    const kp = h('div', { class: 'kpis' }, kpi('Crédito das entradas', `${fmtMoeda(R.creditoAntes)} → ${fmtMoeda(R.creditoDepois)}`, 'blue'),
      e ? kpi(e.depois.recolher ? 'ICMS a recolher' : 'Saldo credor a transportar', `${fmtMoeda((e.antes.recolher || e.antes.transportar) / 100)} → ${fmtMoeda((e.depois.recolher || e.depois.transportar) / 100)}`, e.depois.recolher ? 'amber' : 'green') : null,
      kpi('Alterações', `${R.mudancas.filter((m) => m.tipo === 'item').length} itens · ${R.mudancas.filter((m) => m.tipo === 'removida').length} notas fora`),
      R.garantido?.lancado ? kpi('Crédito do garantido (E111 PB020012)', fmtMoeda(R.garantido.valor / 100), 'green') : null);
    const avGar = R.garantido?.jaExistia ? h('div', { class: 'msg warn', style: { marginBottom: '10px' } }, 'O SPED já tem um E111 PB020012 (garantido): o crédito não foi lançado de novo. Confira o valor no TXT.') : null;
    const val = h('div', { class: 'card' }, avGar, h('h3', null, 'Validações'), ...F.val.ok.map((t) => h('div', { class: 'small', style: { color: 'var(--green)' } }, '✓ ', t)), ...F.val.erros.map((t) => h('div', { class: 'small', style: { color: 'var(--red)' } }, '✗ ', t)),
      e?.e116 && !e.e116.manual ? h('div', { class: 'small', style: { color: 'var(--green)' } }, '✓ ', e.e116.removido ? 'E116 removido (não há ICMS a recolher)' : `E116 (ICMS próprio) ajustado: ${fmtMoeda(e.e116.antes / 100)} → ${fmtMoeda(e.e116.depois / 100)}`) : null,
      e?.e116?.manual ? h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'O valor a recolher mudou e o SPED tem mais de uma obrigação no E116: ajuste o E116 no Domínio/PVA.') : null);
    const nomeTxt = `SPED ${compBarra(S.comp).replace('/', '-')} ${emp.razao.slice(0, 30)} EDITADO.txt`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    return h('div', null, kp, val,
      cardApuracao(), h('div', { class: 'msg warn', style: { marginTop: '14px' } }, h('b', null, 'Próximos passos. '), 'Depois: apague as entradas (XML) no Domínio, importe este TXT, atribua os acumuladores e valide no PVA.'),
      h('div', { class: 'acts-end' },
        h('button', { class: 'btn ghost', onclick: () => { F.passo = 4; redesenha(); } }, '← Voltar'),
        h('button', { class: 'btn ghost', onclick: relatorio }, 'Relatório antes/depois (Excel)'),
        h('button', { class: 'btn primary', id: 'sped-baixar', disabled: F.val.erros.length > 0, onclick: async () => {
          // 1.9.0: conferência do PVA antes de concluir
          const dec = await conferenciaPva({ texto: R.texto, tipo: 'fiscal', emp });
          if (dec === 'cancelar') return;
          if (dec === 'consertar') {
            await concluir();
            raiz.replaceChildren(await viewConsertar({ S, cabecalho, tipo: 'fiscal', voltar: entrada, inicial: { bytes: textoParaBytes(R.texto), nome: nomeTxt, aviso: 'Este é o TXT gerado agora no SPED Fiscal. Se tiver o relatório de erros do PVA, anexe-o e clique em Analisar erros.' } }));
            return;
          }
          baixar(new Blob([textoParaBytes(R.texto)], { type: 'text/plain' }), nomeTxt);
          await concluir();
        } }, 'Baixar TXT editado')));
  }
  async function concluir() {
    try {
      for (const i of F.periodo) {
        const d = F.sp.entradas.find((x) => x.i === i); const info = infoNota(F.sp, d);
        await store.salvarTransferida({ empresa_id: emp.id, modulo: 'sped', chave: info.chave, numero: info.numero, emitente: info.emit.nome, valor: info.vDoc,
          competencia_origem: S.comp + '-01', competencia_destino: compSoma(S.comp, 1) + '-01', dados: { emissao: info.emissao, cnpj: info.emit.cnpj } });
      }
      const e = F.res.e110; (F.eventos ||= []).push(evento('TXT editado gerado', S.perfil?.nome)); F.status = 'concluida';
      await store.salvarApuracao({ id: F.apId, empresa_id: emp.id, competencia: S.comp + '-01', modo: 'manual', status: 'concluida', dados: { modulo: 'sped', arquivo: F.nomeArq || '', estado: estado() },
        resultado: { sped: numerosSped(), demo: demoSped(), creditoAntes: F.res.creditoAntes, creditoDepois: F.res.creditoDepois, recolherAntes: e ? e.antes.recolher / 100 : null, recolherDepois: e ? e.depois.recolher / 100 : null,
          itens: F.res.mudancas.filter((m) => m.tipo === 'item').length, foraDoTxt: F.res.mudancas.filter((m) => m.tipo === 'removida').length } }).then((r) => { F.apId = r.id; }).catch(() => {});
      await store.registrar(emp.id, 'sped', 'SPED editado gerado', { texto: `Crédito ${fmtMoeda(F.res.creditoAntes)} → ${fmtMoeda(F.res.creditoDepois)}${F.periodo.size ? ` · ${F.periodo.size} nota(s) para o período seguinte` : ''}` });
      if (F.periodo.size) toast(`${F.periodo.size} nota(s) guardada(s) para ${compBarra(compSoma(S.comp, 1))}.`);
      F.periodo = new Set();
    } catch (e) { toast('TXT baixado, mas não foi possível registrar: ' + e.message); }
  }
  function relatorio() {
    const R = F.res;
    const linhasR = R.mudancas.filter((m) => m.tipo === 'item').map((m) => [m.nota.numero, m.nota.emit.nome, limparDescricao(m.item.desc), TIPOS[m.classe]?.nome || m.classe,
      m.antes.cfop, m.depois.cfop, m.antes.cst, m.depois.cst, m.antes.icms, m.depois.icms, r2(m.depois.icms - m.antes.icms)]);
    const rem = R.mudancas.filter((m) => m.tipo === 'removida').map((m) => [m.nota.numero, m.nota.emit.nome, fmtData(m.nota.emissao), m.nota.vDoc, ['02', '03', '04', '05'].includes(m.nota.cod_sit) ? 'Cancelada' : (m.nota.cod_sit === '08' || (Number(m.nota.serie) >= 890 && Number(m.nota.serie) <= 899)) ? 'Avulsa (lançar pelo XML)' : 'Período seguinte']);
    baixar(gerarXlsx([
      { nome: 'Itens alterados', titulo: `SPED ${compBarra(S.comp)} · ${emp.razao} · antes e depois`, colunas: [{ titulo: 'NF', largura: 10 }, { titulo: 'Fornecedor', largura: 30 }, { titulo: 'Produto', largura: 36 }, { titulo: 'Tipo', largura: 28 },
        { titulo: 'CFOP antes', largura: 9 }, { titulo: 'CFOP depois', largura: 9 }, { titulo: 'CST antes', largura: 8 }, { titulo: 'CST depois', largura: 8 }, { titulo: 'ICMS antes', tipo: 'moeda' }, { titulo: 'ICMS depois', tipo: 'moeda' }, { titulo: 'Diferença', tipo: 'moeda' }], linhas: linhasR },
      { nome: 'Uso e consumo por acumulador', titulo: 'Uso e consumo separado como os acumuladores do Domínio', colunas: [{ titulo: 'Acumulador', largura: 34 }, { titulo: 'Itens', largura: 8 }, { titulo: 'Valor', tipo: 'moeda' }],
        linhas: ['uso_epi', 'uso_manut', 'uso_escrit', 'uso'].map((t) => { const ys = linhas().filter((y) => !y.per && y.c.tipo === t); return [TIPOS[t].nome, ys.length, r2(ys.reduce((s2, y) => s2 + (y.x.vItem || 0), 0))]; }) },
      ...(R.garantido?.lancado ? [{ nome: 'Crédito do garantido', titulo: `Crédito do garantido lançado no SPED · E111 PB020012 · ${fmtMoeda(R.garantido.valor / 100)}`, colunas: [{ titulo: 'Receita', largura: 10 }, { titulo: 'Referência', largura: 12 }, { titulo: 'DAR', largura: 16 }, { titulo: 'Crédito (revenda)', tipo: 'moeda' }],
        linhas: R.garantido.faturas.map((g) => [g.rec, g.ref, g.dar || '—', g.credito]) }] : []),
      { nome: 'Notas fora do TXT', colunas: [{ titulo: 'NF', largura: 10 }, { titulo: 'Fornecedor', largura: 34 }, { titulo: 'Emissão', largura: 11 }, { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'Motivo', largura: 18 }], linhas: rem },
    ], 'apura.'), `Relatorio SPED ${compBarra(S.comp).replace('/', '-')}.xlsx`);
  }

  const kpi = (t, v, cor = '') => h('div', { class: 'kpi ' + cor }, h('div', { class: 'small muted' }, t), h('div', { class: 'v num', style: { fontSize: '15px' } }, v));
  const num2 = (s) => Number(String(s || '0').replace(',', '.')) || 0;
  // ---------- 1.8.0: histórico de preços (alimenta Compras)
  function guardarPrecos(sp) {
    const lista = [];
    for (const d of sp.entradas) {
      if (['02', '03', '04', '05'].includes(d.r[6])) continue;
      const info = infoNota(sp, d);
      for (const x of itensDaNota(sp, d)) {
        if (x.tipoLinha !== 'C170') continue; const r = sp.L[x.i]; const q = num2(r[5]); if (!(q > 0)) continue;
        lista.push({ empresa_id: emp.id, competencia: S.comp + '-01', data: info.emissao || null, chave_prod: chaveProduto({ ncm: x.ncm, descricao: x.desc }), descricao: nomeLimpo(x.desc), original: x.desc, ncm: x.ncm || '', unidade: r[6] || '',
          fornecedor: info.emit.nome || '', fornecedor_cnpj: info.emit.cnpj || '', uf: info.emit.uf || '', quantidade: q, valor_unit: Math.round(((x.vItem - x.vDesc) / q) * 10000) / 10000, origem: 'sped', chave_nota: info.chave || `${info.emit.cnpj}-${info.numero}` });
      }
    }
    store.salvarPrecos(lista).catch(() => {});
  }
  // ---------- 1.8.0: entrada do módulo (competências feitas) e retomada
  async function abrirReg(reg, { continuar } = {}) {
    const comp = String(reg.competencia).slice(0, 7);
    if (reg.status === 'concluida' && !continuar) {
      raiz.replaceChildren(demonstrativo({ emp, comp, modulo: 'SPED Fiscal', reg, voltar: entrada, continuar: () => abrirReg(reg, { continuar: true }), excluir: () => excluirCompetencia({ S, emp, comp, chave: 'sped', nome: 'SPED Fiscal', depois: entrada }),
        arquivos: [['TXT original', async () => { const b = await store.lerArquivo(emp.id, 'sped', comp); if (b) baixar(new Blob([b]), reg.dados?.arquivo || 'sped.txt'); else toast('O arquivo desta competência não está mais disponível (são mantidas as 3 últimas).'); }]] }));
      return;
    }
    const est = reg.dados?.estado || {};
    const bytes = await store.lerArquivo(emp.id, 'sped', comp).catch(() => null);
    if (!bytes) { F.novo = true; F.apId = reg.id; F.estadoPend = est; toast('O TXT desta competência não está disponível. Importe-o novamente; as escolhas serão reaplicadas.'); redesenha(); return; }
    restaurar(lerSpedEfd(bytesParaTexto(bytes)), reg.dados?.arquivo || 'sped.txt', est, reg);
  }
  function restaurar(sp, nome, est, reg) {
    Object.assign(F, { sp, nomeArq: nome, diag: diagnostico(sp), resp: est.resp || {}, cls: {}, periodo: new Set(est.periodo || []), res: null, apId: reg?.id || F.apId, status: reg?.status, eventos: reg?.resultado?.demo?.eventos || F.eventos || [] });
    if (est.garSel) F.garSel = new Set(est.garSel);
    for (const [kk, c] of Object.entries(est.cls || {})) F.cls[kk] = { tipo: c.tipo, ok: !!c.ok, por: c.por || 'salvo' };
    sugerir(); F.passo = Math.min(!est.v && est.passo >= 3 ? est.passo + 1 : (est.passo || 2), 4); F.filtro = est.filtro || F.filtro; F.novo = true;
    redesenha(); toast('Trabalho retomado de onde parou.');
  }
  async function entrada() {
    raiz.replaceChildren(await landingModulo({ S, modulo: 'sped', titulo: 'SPED Fiscal', sub: 'Ajuste das entradas da EFD ICMS/IPI', cabecalho,
      novo: () => { F.novo = true; redesenha(); }, abrir: (reg, o) => abrirReg(reg, o), vazio: 'Nenhum SPED ajustado ainda.',
      cardsExtra: [cardConsertar(async () => raiz.replaceChildren(await viewConsertar({ S, cabecalho, tipo: 'fiscal', voltar: entrada })))] }));
  }
  const pend = retomarImportacao('sped', emp.id);
  if (pend) { F.novo = true; redesenha(); setTimeout(() => abrir(pend), 50); return raiz; }
  if (F.sp || F.novo || !cabecalho) { redesenha(); return raiz; }
  await entrada();
  return raiz;
}
