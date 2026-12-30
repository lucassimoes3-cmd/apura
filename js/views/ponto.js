// apura. — DP · Auditoria de ponto (Secullum RH). Importa os cartões, audita (batidas, folgas, domingos, feriados,
// linha TOTAIS), mostra as pendências com status e histórico, e só libera o Excel quando as impeditivas estão resolvidas.
import { h, icon, toast, fmtMoeda, fmtCNPJ, compLonga, compBarra, confirmar } from '../ui.js';
import { textoDoPdf } from '../fiscal/leitura.js';
import { lerSecullum, auditar, caudaDe, chaveFunc, fmtHora, paraMin, dataBr, filaDe, FILAS, justValida, MOTIVOS, SIGN_OCORR, chaveOcorr } from '../fiscal/ponto.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { landingModulo, demonstrativo } from './modulo.js';
import { sugerirSexo } from '../dp/nomes.js';
import { integrarPonto, integrarVarias, carregarConfigFolha, nomeSistema } from './integracao_folha.js';
import { abrirModal } from './fronteira.js';
import { relatorioAuditoria } from './pontoAuditoria.js';
import { regrasNoDia } from '../dp/regras.js';
import { feriadosDoAno } from '../feriados.js';

const ESTADOS = {};
const STATUS = { pendente: ['Pendente', 'amber'], corrigido: ['Corrigido', 'green'], justificado: ['Justificado', 'blue'], liberado: ['Liberado', 'green'] };
const compDoFim = (fim) => (fim ? fim.slice(0, 7) : '');
const resolvida = (o) => o.status !== 'pendente';
const CLASSIFICAR = 'Classificar funcionária';
const VERSAO_REGRAS = 4; // 4: regras da empresa (domingos de homens e mulheres, gerente sem HE, monitoramento, intermitentes), três filas, faltas e DSR · 3: // 3: falta de batida com a batida provável, sem intervalo (2 batidas: gerente), batidas trocadas e intervalos fora do padrão · 2: impeditivas só batidas ímpares, folgas a mais e classificação; gerentes sem auditoria de batidas
// fechamentos salvos antes da 1.14.2: "Classificar funcionária" justificada não marcava a pessoa — a pergunta volta
const faltaClassificar = (dados) => (dados?.oc || []).some((o) => o.tipo === CLASSIFICAR);
const reabrirClassificacao = (oc) => { let n = 0; for (const o of oc || []) if (o.tipo === CLASSIFICAR && o.status !== 'pendente') { o.status = 'pendente'; o.just = ''; o.hist = [...(o.hist || []), { quando: new Date().toISOString(), quem: 'apura.', status: 'pendente', just: 'reaberta: marque Mulher ou Homem para calcular os domingos' }]; n++; } return n; };
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// indenizações em dois blocos (feriados e domingos), cada um com subtotal
function blocosIndenizacao(ind, remover) {
  const bloco = (titulo, tipo, vazio) => {
    const l = ind.filter((x) => (tipo === 'fer' ? x.tipo === 'Feriado trabalhado' : x.tipo !== 'Feriado trabalhado')).sort((a, b) => a.nome.localeCompare(b.nome) || a.data.localeCompare(b.data));
    const tot = l.reduce((s, x) => s + x.valor, 0);
    return h('div', { class: 'ptbloco', id: 'pt-b-' + tipo }, h('div', { class: 'ptbh' }, h('h3', null, titulo), h('b', null, fmtMoeda(tot))),
      !l.length ? h('div', { class: 'small muted', style: { padding: '6px 0 4px' } }, vazio) : h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Data'), h('th', null, 'Detalhe'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Status'))),
        h('tbody', null, ...l.map((x) => h('tr', null, h('td', null, h('b', null, x.nome)), h('td', { class: 'num' }, dataBr(x.data)), h('td', { class: 'small' }, x.ajuste ? h('span', { class: 'pill blue' }, 'ajuste') : null, ' ', x.detalhe, x.regra ? h('div', { class: 'small muted' }, 'Regra: ' + x.regra) : null, x.ajuste && remover ? h('a', { style: { marginLeft: '6px' }, onclick: () => remover(x.id) }, 'remover') : null), h('td', { class: 'r num' }, fmtMoeda(x.valor)), h('td', null, h('span', { class: 'pill ' + (x.status === 'liberado' ? 'green' : 'amber') }, x.status === 'liberado' ? 'Liberado' : 'A validar'))))),
        h('tfoot', null, h('tr', null, h('td', { colspan: 3 }, h('b', null, `Subtotal · ${l.reduce((n, x) => n + (x.ajuste ? Math.sign(x.valor) : 1), 0)} ${tipo === 'fer' ? 'feriado(s)' : 'par(es)'}`)), h('td', { class: 'r num' }, h('b', null, fmtMoeda(tot))), h('td'))))));
  };
  return [bloco('Feriados trabalhados', 'fer', 'Nenhum feriado trabalhado no fechamento.'), bloco('Domingos consecutivos', 'dom', 'Nenhum par de domingos seguidos (ou ninguém marcado como funcionária).')];
}

// detalhe do demonstrativo: funcionários (ficha clicável), feriados, domingos e pendências tratadas
function detalheDemo(dados, funcionarias = {}) {
  const cartoes = dados.cartoes || []; const ind = dados.ind || []; const oc = dados.oc || [];
  const cons = consolidar(cartoes, ind, dados.resumos, funcionarias, oc);
  let aba = 'func';
  const corpo = h('div');
  const seg = h('div', { class: 'seg' });
  const abas = [['func', `Funcionários (${cons.length})`], ['fer', 'Feriados'], ['dom', 'Domingos'], ['pend', `Pendências tratadas (${oc.filter((o) => o.status !== 'pendente').length})`]];
  const hh = (m) => (m ? fmtHora(m) : '—');
  const regra = (fk) => { const v = funcionarias[fk]; return h('span', { class: 'pill ' + (v === true ? 'green' : v === false ? 'gray' : 'amber') }, v === true ? 'Recebe domingos' : v === false ? 'Não recebe domingos' : 'A marcar'); };
  const ficha = (x) => {
    const cs = cartoes.filter((c) => chaveFunc(c) === x.fk); const c0 = cs[0] || {};
    const dias = cs.flatMap((c) => c.dias).sort((a, b) => a.data.localeCompare(b.data));
    const meus = ind.filter((i) => i.func === x.fk); const ocs = oc.filter((o) => o.func === x.fk);
    const lin = (r, v) => h('div', { class: 'nfl' }, h('span', null, r), h('b', null, v || '—'));
    abrirModal(x.nome, [
      h('div', { class: 'nfgrid' },
        h('div', { class: 'nfb' }, h('h4', null, 'Identificação'), lin('Cargo', c0.funcao), lin('Departamento', c0.depto), lin('CPF', c0.cpf), lin('Nº folha', c0.folha), lin('Admissão', c0.admissao ? dataBr(c0.admissao) : ''), h('div', { class: 'nfl' }, h('span', null, 'Regra dos domingos'), regra(x.fk))),
        h('div', { class: 'nfb' }, h('h4', null, 'Totais do cartão'), lin('HE 100%', hh(x.ex100)), lin('Saldo positivo', hh(x.saldo)), lin('Adicional noturno', hh(x.not)), lin('Feriados trabalhados', `${x.feriados} · ${fmtMoeda(x.indFer)}`), lin('Domingos consecutivos', `${x.domPares} par(es) · ${fmtMoeda(x.indDom)}`))),
      ((o) => (o && Object.keys(o).length ? h('div', { class: 'nfb', id: 'pt-origens' }, h('h4', null, 'Regras aplicadas (de onde veio cada uma)'), ...Object.values(o).map((t) => h('div', { class: 'small' }, t))) : null))(dados.resumos?.[x.fk]?.origens),
      h('div', { class: 'nfb' }, h('h4', null, 'Indenizações'), ...(meus.length ? meus.map((i) => lin(`${i.tipo} · ${dataBr(i.data)}`, `${fmtMoeda(i.valor)} — ${i.detalhe}`)) : [h('div', { class: 'small muted' }, 'Nenhuma indenização.')])),
      h('div', { class: 'nfb' }, h('h4', null, 'Pendências e decisões'), ...(ocs.length ? ocs.map((o) => h('div', { class: 'ptdec' }, h('div', null, h('b', null, `${o.data ? dataBr(o.data) + ' · ' : ''}${o.tipo}`), h('small', { class: 'muted' }, o.desc), o.just ? h('small', null, '“' + o.just + '”') : null, ...(o.hist || []).slice(-1).map((hi) => h('small', { class: 'muted' }, `${hi.quem} · ${new Date(hi.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`))), h('span', { class: 'pill ' + STATUS[o.status][1] }, STATUS[o.status][0]))) : [h('div', { class: 'small muted' }, 'Nenhuma pendência.')])),
      h('div', { class: 'nfb' }, h('h4', null, 'Cartão do período'), h('div', { class: 'tcard' }, h('table', { class: 'tbl res ptcart' },
        h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Dia'), h('th', null, 'Batidas'), h('th', null, 'Ocorrência'))),
        h('tbody', null, ...dias.map((d) => { const dw = new Date(d.data + 'T12:00:00').getDay();
          return h('tr', { class: d.fer ? 'fer' : dw === 0 ? 'dom' : /^FOLGA/.test(d.ocorr) ? 'folga' : '' }, h('td', { class: 'num' }, dataBr(d.data)), h('td', null, d.fer ? 'Feriado' : DIAS[dw]),
            h('td', { class: 'num' }, ...d.marcas.map((m) => h('span', { class: 'ptm' + (m.manual ? ' man' : '') }, m.h + (m.manual ? '*' : '')))), h('td', { class: 'small' }, d.ocorr || '', d.editado ? h('span', { class: 'pill blue', style: { marginLeft: '6px' } }, 'editado') : null)); })))),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, '* batida lançada manualmente · fundo azul: feriado · fundo cinza: domingo · fundo verde: folga'))], [], true);
  };
  const desenha = () => {
    seg.replaceChildren(...abas.map(([k, t]) => h('button', { type: 'button', class: aba === k ? 'on' : '', onclick: () => { aba = k; desenha(); } }, t)));
    if (aba === 'fer' || aba === 'dom') { corpo.replaceChildren(blocosIndenizacao(ind)[aba === 'fer' ? 0 : 1]); return; }
    if (aba === 'pend') {
      const l = oc.filter((o) => o.status !== 'pendente');
      corpo.replaceChildren(!l.length ? h('div', { class: 'small muted', style: { padding: '8px 0' } }, 'Nenhuma pendência tratada.') : h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Data'), h('th', null, 'Ocorrência'), h('th', null, 'Decisão'), h('th', null, 'Quem tratou'))),
        h('tbody', null, ...l.map((o) => { const hi = (o.hist || []).slice(-1)[0]; return h('tr', null, h('td', null, h('b', null, o.nome)), h('td', { class: 'num' }, o.data ? dataBr(o.data) : '—'), h('td', null, h('div', { class: 'small' }, o.tipo), h('div', { class: 'small muted' }, o.desc)),
          h('td', null, h('span', { class: 'pill ' + STATUS[o.status][1] }, STATUS[o.status][0]), o.just ? h('div', { class: 'small' }, '“' + o.just + '”') : null), h('td', { class: 'small' }, hi ? `${hi.quem} · ${new Date(hi.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '—')); })))));
      return;
    }
    corpo.replaceChildren(h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Cargo'), h('th', null, 'Regra dos domingos'), h('th', { class: 'r' }, 'HE 100%'), h('th', { class: 'r' }, 'Saldo'), h('th', { class: 'r' }, 'Noturno'), h('th', { class: 'r' }, 'Feriados'), h('th', { class: 'r' }, 'Domingos'), h('th'))),
      h('tbody', null, ...cons.map((x) => h('tr', { class: 'clic', onclick: () => ficha(x) }, h('td', null, h('b', null, x.nome)), h('td', { class: 'small' }, x.cargo), h('td', null, regra(x.fk)), h('td', { class: 'r num' }, hh(x.ex100)), h('td', { class: 'r num' }, hh(x.saldo)), h('td', { class: 'r num' }, hh(x.not)),
        h('td', { class: 'r num' }, x.indFer ? fmtMoeda(x.indFer) : '—'), h('td', { class: 'r num' }, x.indDom ? fmtMoeda(x.indDom) : '—'), h('td', { class: 'r' }, h('span', { class: 'small', style: { color: 'var(--b-d)' } }, 'Ver ficha ›'))))))));
  };
  const el = h('div', { class: 'dcard ptdet', id: 'pt-detalhe' }, h('div', { class: 'ptbh' }, h('h4', null, 'O que foi feito'), seg), corpo);
  desenha();
  return { el, ir: (k) => { aba = k; desenha(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
}

export async function viewPonto({ S, cabecalho, abrir: abrirEmp }) {
  const store = S.store; const emp = S.empresa;
  const k = `${emp.id}|${S.comp}`;
  const F = ESTADOS[k] || (ESTADOS[k] = { tela: 'lista', aba: 'pend', filtro: 'abertas', cartoes: [], oc: [], ind: [], outros: [], erros: [] });
  const quem = S.perfil?.nome || 'Usuário';
  const raiz = h('div', { class: 'vin' });
  // cadastro permanente da empresa: quem é funcionária (regra dos domingos)
  let cad = null;
  async function carregarCadastro() {
    if (cad) return cad;
    const r = (await store.modulosFeitos(emp.id, 'ponto_cadastro').catch(() => []))[0];
    cad = { id: r?.id, raw: r?.dados || {}, funcionarias: r?.dados?.funcionarias || {}, regras: r?.dados?.regras || {}, regrasNivel: r?.dados?.regrasNivel || null, regrasHist: r?.dados?.regrasHist || [],
      ocorrencias: r?.dados?.ocorrencias || {}, feriadosConf: r?.dados?.feriadosConf || [], feriadosNao: r?.dados?.feriadosNao || [], func: [] };
    // cadastro de funcionários (1.15): a marcação feita lá vale aqui
    cad.func = await store.funcionarios?.(emp.id).catch(() => []) || [];
    for (const f of cad.func) if (f.funcionaria != null && f.cpf) cad.funcionarias['cpf:' + f.cpf] = f.funcionaria;
    return cad;
  }
  async function marca(fk, v) { if (!aberto()) return; await carregarCadastro(); cad.funcionarias[fk] = v; await salvarCadastro();
    const fc = cad.func.find((f) => f.cpf && 'cpf:' + f.cpf === fk); if (fc) { fc.funcionaria = v; await store.salvarFuncionario(fc).catch(() => {}); } await reprocessar(true); toast(v ? 'Marcada: recebe a regra dos domingos.' : 'Marcado: não recebe a regra dos domingos.'); }
  async function salvarCadastro() {
    const ap = await store.salvarApuracao({ id: cad.id, empresa_id: emp.id, competencia: '2000-01-01', modo: 'manual', status: 'concluida', dados: { ...(cad.raw || {}), modulo: 'ponto_cadastro', funcionarias: cad.funcionarias, regras: cad.regras || {}, ...(Array.isArray(cad.regrasNivel) ? { regrasNivel: cad.regrasNivel, regrasHist: cad.regrasHist || [] } : {}), ocorrencias: cad.ocorrencias || {}, feriadosConf: cad.feriadosConf || [], feriadosNao: cad.feriadosNao || [] }, resultado: {} });
    cad.id = ap.id;
  }
  // competência salva
  if (!F.carregado) {
    F.carregado = true;
    const salvo = (await store.faturas(emp.id, S.comp + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'ponto');
    if (salvo) Object.assign(F, { apId: salvo.id, status: salvo.status, cartoes: salvo.dados.cartoes || [], oc: salvo.dados.oc || [], ind: salvo.dados.ind || [], resumos: salvo.dados.resumos || null, ajustes: salvo.dados.ajustes || [], integracoes: salvo.dados.integracoes || [], validacao: salvo.dados.validacao || null, importadoEm: salvo.dados.importadoEm || null, salvoEm: salvo.atualizado_em, resultado: salvo.resultado });
    if (salvo) F.versoes = salvo.dados.versoes || [];
    for (const o of F.oc) { o.fila = filaDe(o); o.impeditiva = o.fila === 'pagamento'; }
    if (salvo && (salvo.dados.versaoRegras || 1) < VERSAO_REGRAS && F.cartoes.length) F.regrasNovas = true;
    if (salvo && reabrirClassificacao(F.oc)) { F.reaberta = true; if (F.status === 'concluida') F.status = 'rascunho'; }
  }
  F.sisFolha = nomeSistema(await carregarConfigFolha(store, emp.id).catch(() => null));
  if (S.pontoTrabalho) { F.tela = 'trabalho'; S.pontoTrabalho = false; }
  if (S.pontoAba) { F.aba = S.pontoAba; F.filtro = 'abertas'; S.pontoAba = null; }

  // ---------------------------------------------------------------- lista de competências
  async function entrada() {
    F.tela = 'lista';
    const el = await landingModulo({ alerta: (r) => (faltaClassificar(r.dados) ? 'Falta marcar funcionária' : null), S, modulo: 'ponto', titulo: 'Auditoria de ponto', sub: 'Importe os cartões do Secullum: o apura. confere batidas, folgas, domingos e feriados, lê a linha TOTAIS e gera o Excel para a folha. Fechamento de 21 a 20.',
      cabecalho, novo: () => { F.tela = 'trabalho'; desenha(); }, abrir: (reg) => abrirDemo(reg), vazio: 'Nenhum fechamento de ponto nesta empresa.' });
    raiz.replaceChildren(el);
  }
  async function abrirDemo(reg) {
    F.tela = 'demo';
    const comp = String(reg.competencia).slice(0, 7);
    await carregarCadastro();
    const dados = reg.dados || (comp === S.comp ? dadosAtuais() : {});
    const continuar = () => { if (comp === S.comp) { F.tela = 'trabalho'; desenha(); } else { S.comp = comp; S.pontoTrabalho = true; abrirEmp?.(emp.id, 'ponto'); } };
    const det = detalheDemo(dados, cad.funcionarias);
    const pagina = demonstrativo({ emp, comp, modulo: 'Auditoria de ponto', reg, voltar: entrada, continuar,
      arquivos: reg.status === 'concluida' ? [['Excel desta empresa', () => { if (comp === S.comp) excel(); else toast('Abra a competência para baixar o Excel.'); }], ['Excel de várias empresas', () => { if (comp === S.comp) excelGrupo(); else toast('Abra a competência para gerar o Excel.'); }], [`Integrar ao ${F.sisFolha}`, () => { if (comp === S.comp) integrar(); else toast('Abra a competência para integrar.'); }]] : [],
      extra: [det.el], alerta: faltaClassificar(dados) ? { titulo: 'Falta marcar funcionária', texto: 'Há funcionário sem a marcação Mulher/Homem; os domingos não foram calculados para ele. Marque e valide de novo antes de usar a planilha.', acao: ['Marcar agora', () => { F.aba = 'pend'; F.filtro = 'abertas'; S.pontoAba = 'pend'; continuar(); }] } : null });
    // cards do topo clicáveis: abrem o detalhe correspondente
    const destino = ['fer', 'dom', 'func', 'pend', 'func', 'func', 'func'];
    pagina.querySelectorAll('.dk').forEach((el, i) => { el.classList.add('clic'); el.title = 'Ver o detalhe'; el.onclick = () => det.ir(destino[i] || 'func'); });
    raiz.replaceChildren(pagina);
  }

  // ---------------------------------------------------------------- importar e auditar
  async function importar(files) {
    if (!aberto()) return;
    F.erros = []; F.outros = [];
    const novos = [];
    for (const f of [...files]) {
      try {
        if (!/\.pdf$/i.test(f.name)) { F.erros.push(`${f.name}: envie o PDF do cartão ponto exportado do Secullum.`); continue; }
        const r = lerSecullum(await textoDoPdf(new Uint8Array(await f.arrayBuffer())), f.name);
        F.erros.push(...r.erros); novos.push(...r.cartoes);
      } catch (e) { F.erros.push(`${f.name}: ${e.message}`); }
    }
    if (!novos.length) { desenha(); toast(F.erros.length ? 'Nenhum cartão lido.' : 'Nenhum cartão encontrado.'); return; }
    // empresa: só entra o que for deste CNPJ
    const daqui = novos.filter((c) => c.cnpj === emp.cnpj);
    const fora = novos.filter((c) => c.cnpj !== emp.cnpj);
    const porCnpj = new Map(); for (const c of fora) { const kk = c.cnpj || '?'; if (!porCnpj.has(kk)) porCnpj.set(kk, { cnpj: c.cnpj, empresa: c.empresa, n: 0 }); porCnpj.get(kk).n++; }
    F.outros = [...porCnpj.values()].map((o) => ({ ...o, cad: (S.todasEmpresas || []).find((e) => e.cnpj === o.cnpj) }));
    // competência: o fechamento (21 a 20) pertence ao mês do dia 20
    const comps = [...new Set(daqui.map((c) => compDoFim(c.fim)).filter(Boolean))];
    const certos = daqui.filter((c) => compDoFim(c.fim) === S.comp);
    if (daqui.length && !certos.length) { F.compErrada = comps[0]; desenha(); return; }
    F.compErrada = comps.find((c) => c !== S.comp) || null;
    // junta aos já importados (mesmo funcionário e mesmo arquivo/página substitui)
    // reimportação: mostra o que mudou em cada cartão; as decisões que continuam valendo ficam (pela pessoa, data e tipo)
    const txtDia = (z) => (z ? `${z.marcas.map((m) => m.h + (m.manual ? '*' : '')).join(' ')}${z.ocorr ? ' ' + z.ocorr : ''}${z.fer ? ' Fer' : ''}`.trim() || 'sem marcação' : '—');
    const mud = [];
    for (const c of certos) {
      const velho = F.cartoes.find((x) => chaveFunc(x) === chaveFunc(c) && x.ini === c.ini && x.fim === c.fim);
      if (velho) {
        const dias = c.dias.map((d) => ({ data: d.data, antes: txtDia(velho.dias.find((y) => y.data === d.data)), depois: txtDia(d) })).filter((x) => x.antes !== x.depois);
        const tot = JSON.stringify(velho.totais || {}) !== JSON.stringify(c.totais || {});
        if (dias.length || tot) mud.push({ nome: c.nome, dias, tot, editado: (velho.edicoes || []).length > 0 });
      }
      F.cartoes = F.cartoes.filter((x) => !(chaveFunc(x) === chaveFunc(c) && x.ini === c.ini && x.fim === c.fim)); F.cartoes.push(c);
    }
    F.mudancas = mud;
    F.importadoEm = new Date().toISOString();
    await reprocessar(true);
    toast(`${certos.length} cartão(ões) lido(s)${fora.length ? ` · ${fora.length} de outra empresa` : ''}.`);
  }
  async function reprocessar(silencioso) {
    await carregarCadastro();
    const ant = (await store.faturas(emp.id, prevComp(S.comp) + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'ponto');
    const carryAnt = ant?.resultado?.carry || {}; const caudaAnt = ant?.resultado?.caudas || {};
    // nomes antigos das pendências continuam valendo (o que já foi tratado não volta)
    const NOVO_NOME = { 'Batidas ímpares': 'Falta uma batida' };
    const velhasO = new Map(F.oc.map((o) => [`${o.func}|${o.data}|${NOVO_NOME[o.tipo] || o.tipo}`, o]));
    const velhasI = new Map(F.ind.map((o) => [`${o.func}|${o.data}|${o.tipo}${o.ajuste ? '|aj' : ''}`, o]));
    const oc = []; const ind = []; F.resumos = {};
    const cal = calendarioDe(); const demissaoDe = (c) => { const f = (cad.func || []).find((x) => x.cpf && String(x.cpf).replace(/\D/g, '') === String(c.cpf || '').replace(/\D/g, '')); return f?.demissao || ''; };
    for (const c of F.cartoes) {
      const fk = chaveFunc(c);
      const pes = { fk, funcao: c.funcao || '', depto: c.depto || '', sexo: cad.funcionarias[fk] === true ? 'F' : cad.funcionarias[fk] === false ? 'M' : '' };
      const regrasDia = Array.isArray(cad.regrasNivel) ? (d) => regrasNoDia(cad.regrasNivel, pes, d) : null;
      const a = auditar(c, { funcionaria: cad.funcionarias[fk], carry: carryAnt[fk] || 0, cauda: caudaAnt[fk] || [], regras: cad.regras, regrasDia, feriados: cal, ocorrencias: cad.ocorrencias, demissao: demissaoDe(c) });
      for (const o of a.ocorrencias) { const v = o.tipo === CLASSIFICAR ? null : velhasO.get(`${o.func}|${o.data}|${o.tipo}`); oc.push(v ? { ...o, id: v.id, status: v.status, just: v.just, hist: v.hist, ...(v.somar !== undefined ? { somar: v.somar } : {}) } : o); }
      for (const o of a.indenizacoes) { const v = velhasI.get(`${o.func}|${o.data}|${o.tipo}`); ind.push(v ? { ...o, id: v.id, status: v.status } : o); }
      F.resumos[fk] = a.resumo;
    }
    for (const a of F.ajustes || []) if (F.cartoes.some((c) => chaveFunc(c) === a.func)) ind.push({ ...a, ajuste: true, qtd: a.valor < 0 ? -1 : 1, detalhe: `Ajuste manual (${a.valor < 0 ? 'retirado' : 'incluído'}): ${a.just} · ${a.quem}`, status: velhasI.get(`${a.func}|${a.data}|${a.tipo}|aj`)?.status || 'pendente' });
    F.oc = oc; F.ind = ind;
    await salvar(F.status === 'concluida' ? 'concluida' : 'rascunho');
    if (!silencioso) toast('Análise refeita.');
    desenha();
  }
  // calendário de feriados: nacionais, estaduais e municipais da cidade da empresa + os confirmados aqui (por loja ou empresa toda)
  function calendarioDe() {
    const anos = [...new Set(F.cartoes.flatMap((c) => [c.ini, c.fim]).filter(Boolean).map((d) => Number(d.slice(0, 4))))];
    const base = anos.flatMap((a) => feriadosDoAno(a, emp.uf || 'PB', emp.perfil_fiscal?.cidade || '')).filter((f) => f.tipo !== 'facultativo');
    const naLoja = (x, depto) => !x.lojas || String(x.lojas).split('|').includes(String(depto || '').trim());
    return {
      eh: (data, depto) => base.find((f) => f.data === data) || (cad.feriadosConf || []).find((x) => x.data === data && naLoja(x, depto)) || null,
      negado: (data, depto) => (cad.feriadosNao || []).some((x) => x.data === data && naLoja(x, depto)),
    };
  }
  const prevComp = (c) => { const [a, m] = c.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- consolidação por funcionário
  const consolidado = () => consolidar(F.cartoes, F.ind, F.resumos, cad?.funcionarias, F.oc);
  const impeditivasAbertas = () => F.oc.filter((o) => filaDe(o) === 'pagamento' && !resolvida(o));
  const abertasDe = (fila) => F.oc.filter((o) => filaDe(o) === fila && !resolvida(o));

  // ---------------------------------------------------------------- salvar
  async function salvar(status) {
    // liberada, mas apareceu pendência impeditiva ou indenização nova (reimportação/reprocessamento): volta para auditoria
    if (status === 'concluida' && F.status !== 'concluida' && (impeditivasAbertas().length || F.ind.some((x) => x.status !== 'liberado'))) status = 'rascunho';
    const lst = consolidado();
    const carry = Object.fromEntries(lst.map((x) => [x.fk, x.carry]));
    const caudas = Object.fromEntries(F.cartoes.map((c) => [chaveFunc(c), caudaDe(c)]));
    const totInd = F.ind.reduce((s, x) => s + x.valor, 0);
    const fer = F.ind.filter((x) => x.tipo === 'Feriado trabalhado'); const dom = F.ind.filter((x) => x.tipo !== 'Feriado trabalhado');
    const vFer = fer.reduce((s, x) => s + x.valor, 0); const vDom = dom.reduce((s, x) => s + x.valor, 0);
    const tratadas = F.oc.filter((o) => o.status !== 'pendente');
    const hhT = (k) => fmtHora(lst.reduce((s, x) => s + x[k], 0)) || '00:00';
    const eventos = [{ texto: `${F.cartoes.length} cartão(ões) importado(s) e auditado(s)`, quem: '', quando: F.importadoEm || new Date().toISOString() },
      ...(tratadas.length ? [{ texto: `${tratadas.length} pendência(s) tratada(s)`, quem: '', quando: tratadas.flatMap((o) => o.hist || []).map((x) => x.quando).sort().pop() || new Date().toISOString() }] : []),
      ...(F.validacao ? [{ texto: 'Planilha validada e liberada', quem: F.validacao.quem, quando: F.validacao.quando }] : []),
      ...(F.integracoes || []).map((x) => ({ texto: `Integrado ao ${x.sistema} · ${x.preenchidos} funcionário(s)`, quem: x.quem, quando: x.quando }))];
    const resultado = { caudas, funcionarios: lst.length, impeditivas: impeditivasAbertas().length, conferencias: F.oc.filter((o) => filaDe(o) !== 'pagamento' && !resolvida(o)).length, risco: abertasDe('risco').length, indenizacoes: totInd, feriados: vFer, domingos: vDom, carry,
      demo: { titulo: 'Auditoria de ponto', kpis: [{ rotulo: 'Feriados trabalhados', valor: Math.round(vFer * 100), destaque: true, sub: `${fer.length} feriado(s)` }, { rotulo: 'Domingos consecutivos', valor: Math.round(vDom * 100), destaque: true, sub: `${dom.length} par(es)` },
        { rotulo: 'Funcionários', valor: lst.length, tipo: 'num', sub: `${F.cartoes.length} cartão(ões)` }, { rotulo: 'Pendências tratadas', valor: tratadas.length, tipo: 'num', sub: `de ${F.oc.length}` },
        { rotulo: 'HE 100%', valor: hhT('ex100'), tipo: 'txt' }, { rotulo: 'Saldo positivo', valor: hhT('saldo'), tipo: 'txt' }, { rotulo: 'Adicional noturno', valor: hhT('not'), tipo: 'txt' }],
        grafico: { titulo: 'Indenizações', itens: [{ rotulo: 'Feriados trabalhados', valor: Math.round(vFer * 100) }, { rotulo: 'Domingos consecutivos', valor: Math.round(vDom * 100) }] },
        eventos } };
    const ap = await store.salvarApuracao({ id: F.apId, empresa_id: emp.id, competencia: S.comp + '-01', modo: 'manual', status, dados: dadosAtuais(), resultado });
    F.apId = ap.id; F.status = status; F.resultado = resultado; F.salvoEm = new Date().toISOString();
    return { ...ap, competencia: S.comp + '-01', status, dados: dadosAtuais(), resultado, atualizado_em: F.salvoEm };
  }
  function dadosAtuais() {
    return { modulo: 'ponto', versaoRegras: VERSAO_REGRAS, versoes: F.versoes || [], regras: cad?.regras || {}, cartoes: F.cartoes, oc: F.oc, ind: F.ind, ajustes: F.ajustes || [], integracoes: F.integracoes || [], resumos: F.resumos || null, validacao: F.validacao || null, importadoEm: F.importadoEm || null };
  }

  // ---------------------------------------------------------------- tela de trabalho
  async function desenha() {
    if (F.tela !== 'trabalho') return;
    await carregarCadastro();
    const per = F.cartoes[0] ? `${dataBr(F.cartoes[0].ini)} a ${dataBr(F.cartoes[0].fim)}` : '21 a 20';
    const inp = h('input', { type: 'file', multiple: true, accept: '.pdf', style: { display: 'none' }, onchange: () => importar(inp.files) });
    const drop = h('div', { class: 'drop slim2', id: 'pt-drop', tabindex: '0', onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); importar(e.dataTransfer.files); } },
      h('b', null, 'Arraste os PDFs dos cartões ponto'), h('div', { class: 'small muted' }, 'Um ou vários arquivos, com um ou vários funcionários. Modelo: Secullum RH.'), inp);
    const imp = impeditivasAbertas().length; const conf = F.oc.filter((o) => filaDe(o) !== 'pagamento' && !resolvida(o)).length; const nRisco = abertasDe('risco').length; const nInfo = abertasDe('info').length;
    const congelado = F.status === 'concluida';
    const lst = consolidado(); const totInd = F.ind.reduce((s, x) => s + x.valor, 0);
    const k2 = (cls, rot, val, sub, onclick) => h('div', { class: 'nfk ' + cls + (onclick ? ' clic' : ''), onclick }, h('small', null, rot), h('b', null, val), h('em', null, sub));
    const painel = F.cartoes.length ? h('div', { class: 'nfks seis' },
      k2('', 'Funcionários', String(lst.length), `${F.cartoes.length} cartão(ões)`, () => { F.aba = 'func'; desenha(); }),
      k2(imp ? 'alerta' : 'ok', 'Muda o pagamento', imp ? String(imp) : 'Nenhuma', imp ? 'bloqueiam o fechamento' : 'nada bloqueia', () => { F.aba = 'pend'; F.filtro = 'abertas'; F.filaPend = 'pagamento'; desenha(); }),
      k2(nRisco ? 'alerta' : '', 'Risco trabalhista', String(nRisco), `exigem motivo · ${nInfo} informativo(s)`, () => { F.aba = 'pend'; F.filtro = 'abertas'; F.filaPend = 'risco'; desenha(); }),
      k2('', 'Feriados trabalhados', fmtMoeda(F.ind.filter((x) => x.tipo === 'Feriado trabalhado').reduce((a, x) => a + x.valor, 0)), `${F.ind.filter((x) => x.tipo === 'Feriado trabalhado').length} feriado(s)`, () => { F.aba = 'ind'; desenha(); }),
      k2('', 'Domingos consecutivos', fmtMoeda(F.ind.filter((x) => x.tipo !== 'Feriado trabalhado').reduce((a, x) => a + x.valor, 0)), `${F.ind.filter((x) => x.tipo !== 'Feriado trabalhado').length} par(es)`, () => { F.aba = 'ind'; desenha(); }),
      k2('', 'HE 100% · Saldo · Noturno', `${fmtHora(lst.reduce((s, x) => s + x.ex100, 0)) || '00:00'}`, `saldo ${fmtHora(lst.reduce((s, x) => s + x.saldo, 0)) || '00:00'} · noturno ${fmtHora(lst.reduce((s, x) => s + x.not, 0)) || '00:00'}`)) : null;
    const avisos = [
      ...(congelado ? [h('div', { class: 'msg ok slim', id: 'pt-congelado' }, h('b', null, `Fechamento concluído${F.validacao ? ` em ${new Date(F.validacao.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} por ${F.validacao.quem}` : ''}. `), 'Valores, regras e decisões estão congelados. Para mudar qualquer coisa, reabra com o motivo: a versão atual fica guardada.', ' ', h('button', { class: 'btn ghost sm', id: 'pt-reabrir', onclick: () => aberto() }, 'Reabrir fechamento'))] : []),
      ...(F.regrasNovas && congelado ? [h('div', { class: 'msg info slim', id: 'pt-regrasnovas' }, h('b', null, 'Regras do ponto atualizadas. '), 'Este fechamento foi concluído com as regras antigas e continua igual. Para aplicar as novas (domingos, gerentes, monitoramento, faltas e DSR), reabra e reprocesse.')] : []),
      ...((F.versoes || []).length ? [h('details', { class: 'small', id: 'pt-versoes', style: { margin: '6px 0' } }, h('summary', { style: { cursor: 'pointer' } }, `${F.versoes.length} versão(ões) anterior(es) deste fechamento`), ...F.versoes.map((v, i) => h('div', { class: 'muted' }, `Versão ${i + 1}: concluída em ${v.validacao ? new Date(v.validacao.quando).toLocaleString('pt-BR') + ' por ' + v.validacao.quem : '—'} · reaberta em ${new Date(v.quando).toLocaleString('pt-BR')} por ${v.quem}: “${v.motivo}”`)))] : []),
      ...(F.reaberta && impeditivasAbertas().some((o) => o.tipo === CLASSIFICAR) ? [h('div', { class: 'msg warn slim', id: 'pt-reaberta' }, h('b', null, 'Falta marcar quem é funcionária. '), 'Este fechamento foi salvo numa versão anterior, em que justificar não gravava a marcação, e os domingos ficaram de fora. Em Pendências, clique em “Tratar” e escolha Mulher ou Homem — ou use a aba Funcionárias. Depois valide e gere o Excel de novo.')] : []),
      ...(F.mudancas?.length ? [h('details', { class: 'msg info slim', id: 'pt-mudancas', open: true }, h('summary', { style: { cursor: 'pointer' } }, h('b', null, `Reimportação: ${F.mudancas.length} cartão(ões) mudaram. `), 'As decisões que continuam valendo foram mantidas.'),
        ...F.mudancas.map((m) => h('div', { style: { marginTop: '6px' } }, h('b', null, m.nome), m.editado ? h('span', { class: 'small', style: { color: 'var(--amber, #B7791F)' } }, ' · tinha edição feita no apura.: confira') : null, m.tot ? h('span', { class: 'small' }, ' · totais mudaram') : null,
          ...m.dias.slice(0, 8).map((d) => h('div', { class: 'small' }, `${dataBr(d.data)}: ${d.antes} → `, h('b', null, d.depois))), m.dias.length > 8 ? h('div', { class: 'small muted' }, `e mais ${m.dias.length - 8} dia(s)`) : null)))] : []),
      ...(F.compErrada ? [h('div', { class: 'msg warn slim' }, h('b', null, 'Competência diferente. '), `Os cartões são do fechamento de ${compLonga(F.compErrada)} (21 a 20); a tela está em ${compLonga(S.comp)}. `, h('a', { onclick: () => { S.comp = F.compErrada; S.pontoTrabalho = true; abrirEmp?.(emp.id, 'ponto'); } }, `Ir para ${compLonga(F.compErrada)}`))] : []),
      ...(F.outros.length ? [h('div', { class: 'msg info slim', id: 'pt-outros' }, h('b', null, 'Cartões de outras empresas não foram importados aqui. '), 'Cada empresa é apurada no próprio cadastro: ', ...F.outros.flatMap((o, i) => [i ? ' · ' : '', `${o.empresa || 'empresa sem nome'} (${o.cnpj ? fmtCNPJ(o.cnpj) : 'sem CNPJ'}): ${o.n} cartão(ões) `, o.cad ? h('a', { onclick: () => abrirEmp?.(o.cad.id, 'ponto') }, 'abrir') : h('span', { class: 'muted' }, '(cadastre a empresa)')]))] : []),
      ...(F.erros.length ? [h('details', { class: 'small', style: { margin: '8px 0' } }, h('summary', { style: { color: 'var(--red)', cursor: 'pointer' } }, `${F.erros.length} aviso(s) de leitura`), ...F.erros.map((e) => h('div', { class: 'muted' }, e)))] : [])];
    const aba = (id, t) => h('button', { class: F.aba === id ? 'on' : '', id: 'pt-' + id, onclick: () => { F.aba = id; desenha(); } }, t);
    const seg = h('div', { class: 'seg' }, aba('pend', `Pendências (${imp + conf})`), aba('ind', 'Indenizações'), aba('func', `Funcionários (${lst.length})`), aba('pessoa', 'Por funcionário'), aba('mulheres', 'Funcionárias'));
    const corpo = !F.cartoes.length ? h('div', { class: 'card allok', style: { marginTop: '14px' } }, 'Importe os cartões do fechamento para começar a auditoria.')
      : F.aba === 'ind' ? telaInd() : F.aba === 'func' ? telaFunc(lst) : F.aba === 'pessoa' ? telaPessoa(lst) : F.aba === 'mulheres' ? telaMulheres() : telaPend();
    const liberada = F.status === 'concluida';
    const barra = F.cartoes.length ? h('div', { class: 'acts-end sticky' },
      h('button', { class: 'btn ghost', id: 'pt-reproc', onclick: () => { if (aberto()) { F.regrasNovas = false; reprocessar(false); } } }, '↻ Reprocessar análise'),
      ...(liberada ? [h('button', { class: 'btn ghost', id: 'pt-integrar', onclick: integrar }, `Integrar ao ${F.sisFolha}`)] : []),
      h('button', { class: 'btn ghost', id: 'pt-auditoria', title: 'Relatório dos erros do ponto (PDF ou Excel) para a empresa corrigir', onclick: () => relatorioAuditoria({ S, store, emp, atual: { oc: F.oc } }) }, icon('baixar', 14), ' Relatório da auditoria'),
      h('button', { class: 'btn ghost', id: 'pt-grupo', onclick: excelGrupo }, icon('baixar', 14), ' Excel de várias empresas'),
      h('button', { class: 'btn ghost', id: 'pt-excel', title: imp ? 'Resolva as pendências impeditivas para gerar o Excel' : '', onclick: () => (imp ? toast(`Resolva ou justifique as ${imp} pendência(s) impeditiva(s) para gerar o Excel.`) : excel()) }, icon('baixar', 14), ' Excel desta empresa'),
      h('button', { class: 'btn primary', id: 'pt-liberar', onclick: liberar }, liberada ? 'Atualizar e ver o demonstrativo' : 'Validar e liberar planilha')) : null;
    raiz.replaceChildren(
      h('div', { class: 'head' }, h('div', null, h('button', { class: 'btn ghost sm nfvolta', onclick: entrada }, '← Competências'), h('h1', null, 'Auditoria de ponto · ' + compLonga(S.comp)),
        h('div', { class: 'sub' }, `Fechamento ${per} · modelo Secullum RH`, F.salvoEm ? h('span', { class: 'small', style: { marginLeft: '10px', color: 'var(--mut2)' } }, 'Salvo em ' + new Date(F.salvoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) : null)),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, F.cartoes.length ? seg : null, h('button', { class: 'btn ghost sm', id: 'pt-regras', onclick: () => abrirEmp?.(emp.id, 'regrasdp') }, 'Regras de DP'), F.apId ? h('button', { class: 'btn ghost sm', id: 'pt-excluir', onclick: excluirFechamento }, 'Excluir fechamento') : null)),
      ...(painel ? [painel] : []), drop, ...avisos, corpo, ...(barra ? [barra] : []));
  }

  // ---------------------------------------------------------------- pendências
  function telaPend() {
    const ORDF = { pagamento: 0, risco: 1, info: 2 };
    const naFila = (o) => !F.filaPend || filaDe(o) === F.filaPend;
    const tipos = [...new Set(F.oc.filter((o) => (F.filtro === 'abertas' ? !resolvida(o) : true) && naFila(o)).map((o) => o.tipo))].sort();
    if (F.tipoPend && !tipos.includes(F.tipoPend)) F.tipoPend = '';
    const lst = F.oc.filter((o) => (F.filtro === 'abertas' ? !resolvida(o) : true) && naFila(o) && (!F.tipoPend || o.tipo === F.tipoPend))
      .sort((a, b) => ORDF[filaDe(a)] - ORDF[filaDe(b)] || a.nome.localeCompare(b.nome) || String(a.data).localeCompare(String(b.data)));
    const nF = (k3) => F.oc.filter((o) => filaDe(o) === k3 && (F.filtro === 'abertas' ? !resolvida(o) : true)).length;
    const filtro = h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', margin: '12px 0 8px' } },
      h('div', { class: 'tabs' }, ...[['abertas', 'Em aberto'], ['todas', 'Todas']].map(([k3, t]) => h('button', { class: F.filtro === k3 ? 'on' : '', onclick: () => { F.filtro = k3; desenha(); } }, t))),
      h('div', { class: 'tabs', id: 'pt-filas' }, ...[['', 'Todas as filas'], ...Object.entries(FILAS).map(([k3, [t]]) => [k3, t])].map(([k3, t]) => h('button', { class: (F.filaPend || '') === k3 ? 'on' : '', onclick: () => { F.filaPend = k3; desenha(); } }, k3 ? `${t} (${nF(k3)})` : t))),
      h('select', { class: 'input', id: 'pt-pend-tipo', style: { maxWidth: '280px' }, onchange: (e) => { F.tipoPend = e.target.value; desenha(); } },
        h('option', { value: '' }, 'Todos os tipos'), ...tipos.map((t) => h('option', { value: t, selected: F.tipoPend === t }, `${t} (${F.oc.filter((o) => o.tipo === t && (F.filtro === 'abertas' ? !resolvida(o) : true)).length})`))));
    if (!lst.length) return h('div', null, filtro, h('div', { class: 'card allok' }, h('div', { class: 'big' }, '✓'), h('b', { style: { color: 'var(--txt)' } }, F.oc.length ? 'Todas as pendências foram tratadas.' : 'Nenhuma pendência encontrada nos cartões.')));
    // agrupadas por funcionário: "Aprovar todas de <pessoa>" (a marcação Mulher/Homem é feita na aba Funcionárias)
    const grupos = []; for (const o of lst) { const g = grupos.find((x) => x.func === o.func); if (g) g.l.push(o); else grupos.push({ func: o.func, nome: o.nome, cargo: o.cargo, l: [o] }); }
    const linha = (o) => h('tr', null,
      h('td', { class: 'num' }, o.data ? dataBr(o.data) : '—'),
      h('td', null, h('span', { class: 'pill ' + FILAS[filaDe(o)][1] }, FILAS[filaDe(o)][0]), h('div', { class: 'small', style: { marginTop: '4px' } }, o.tipo)),
      h('td', null, h('div', { class: 'small' }, o.desc), h('div', { class: 'small muted' }, o.acao), o.just ? h('div', { class: 'small', style: { color: 'var(--b-d)', marginTop: '3px' } }, '“' + o.just + '”') : null),
      h('td', { class: 'small num' }, o.info || ''),
      h('td', null, h('span', { class: 'pill ' + STATUS[o.status][1] }, STATUS[o.status][0]), h('div', null, h('button', { class: 'btn ghost sm', onclick: () => tratar(o) }, o.status === 'pendente' ? 'Tratar' : 'Alterar'))));
    return h('div', null, filtro, ...grupos.map((g) => {
      const aprovaveis = g.l.filter((o) => o.tipo !== CLASSIFICAR && o.status === 'pendente');
      const imp = g.l.filter((o) => filaDe(o) === 'pagamento' && o.status === 'pendente').length;
      return h('div', { class: 'tcard nftab ptgrupo' },
        h('div', { class: 'ptgh' }, h('div', null, h('b', null, g.nome), h('small', { class: 'muted' }, ` · ${g.cargo || ''} · ${g.l.length} pendência(s)${imp ? ` · ${imp} mudam o pagamento` : ''}`)),
          aprovaveis.length > 1 ? h('button', { class: 'btn ghost sm', onclick: () => tratarLote(aprovaveis, g.nome) }, `Aprovar todas de ${g.nome.split(' ')[0]} (${aprovaveis.length})`) : null),
        h('table', { class: 'tbl res' },
          h('colgroup', null, h('col', { style: { width: '92px' } }), h('col', { style: { width: '17%' } }), h('col'), h('col', { style: { width: '160px' } }), h('col', { style: { width: '150px' } })),
          h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Ocorrência'), h('th', null, 'Descrição e ação'), h('th', null, 'No cartão'), h('th', null, 'Status'))),
          h('tbody', null, ...g.l.map(linha))));
    }));
  }
  // motivo padronizado + complemento; justificativa sem conteúdo ("a", "ok") não é aceita
  function campoMotivo(inicial = '') {
    const sel = h('select', { class: 'input' }, h('option', { value: '' }, '— escolha o motivo —'), ...MOTIVOS.map((m) => h('option', { value: m, selected: inicial.startsWith(m) }, m)), h('option', { value: '_outro' }, 'Outro (escrever)'));
    const txt = h('textarea', { class: 'input', rows: 2, placeholder: 'Complemento (opcional com motivo escolhido; obrigatório em “Outro”)', value: MOTIVOS.some((m) => inicial.startsWith(m)) ? inicial.replace(/^[^·]*·?\s*/, '') : inicial });
    return { el: h('div', { class: 'ptmot' }, sel, txt), valor: () => { const m = sel.value && sel.value !== '_outro' ? sel.value : ''; const t = txt.value.trim(); return [m, t].filter(Boolean).join(' · '); },
      ok: () => (sel.value && sel.value !== '_outro' ? true : justValida(txt.value)) };
  }
  function tratarLote(l, nomePessoa = '') {
    if (!aberto()) return;
    if (!l.length) { toast('Selecione pelo menos uma pendência.'); return; }
    const imp = l.filter((o) => filaDe(o) === 'pagamento').length; const risco = l.filter((o) => filaDe(o) === 'risco').length;
    let st = imp || risco ? 'justificado' : 'liberado';
    const mot = campoMotivo();
    const ops = h('div', { class: 'seg', style: { margin: '6px 0 10px' } });
    const desenhaOps = () => ops.replaceChildren(...['corrigido', 'justificado', 'liberado', 'pendente'].map((s2) => h('button', { type: 'button', class: st === s2 ? 'on' : '', onclick: () => { st = s2; desenhaOps(); } }, STATUS[s2][0])));
    desenhaOps();
    const porTipo = {}; for (const o of l) porTipo[o.tipo] = (porTipo[o.tipo] || 0) + 1;
    const fechar = abrirModal(nomePessoa ? `Aprovar todas de ${nomePessoa} (${l.length})` : `Tratar ${l.length} pendência(s)`, [
      h('p', { class: 'small' }, Object.entries(porTipo).map(([t, n]) => `${t}: ${n}`).join(' · ')),
      h('p', { class: 'small muted' }, `${imp} mudam o pagamento, ${risco} de risco trabalhista e ${l.length - imp - risco} informativa(s). A mesma decisão e o mesmo motivo valem para todas; cada uma fica no histórico com o seu nome e a hora.`),
      ops, mot.el],
    [['Aplicar a todas', async () => {
      if ((imp || risco) && st !== 'pendente' && !mot.ok()) { toast('Escolha o motivo ou escreva uma justificativa de verdade.'); return; }
      const quando = new Date().toISOString(); const j = mot.valor();
      for (const o of l) { if (['Feriado do monitoramento', 'Ocorrência não reconhecida', 'Feriado fora do calendário', CLASSIFICAR].includes(o.tipo)) continue; o.status = st; o.just = j || o.just || ''; o.hist = [...(o.hist || []), { quando, quem, status: st, just: j, lote: true }]; }
      await store.registrar?.(emp.id, 'ponto', 'Pendências tratadas em lote', { texto: `${l.length} pendência(s) · ${STATUS[st][0].toLowerCase()}${j ? ' · ' + j : ''}` }).catch(() => {});
      fechar(); await salvar('rascunho'); desenha(); toast(`${l.length} pendência(s) tratada(s).`);
    }, 'primary']]);
  }
  function tratar(o) {
    if (!aberto()) return;
    if (o.tipo === 'Ocorrência não reconhecida' && o.texto) {
      const salvaOc = async (sig) => { await carregarCadastro(); cad.ocorrencias = { ...(cad.ocorrencias || {}), [chaveOcorr(o.texto)]: sig }; await salvarCadastro();
        await store.registrar?.(emp.id, 'dp', 'Ocorrência do ponto cadastrada', { texto: `${o.texto} = ${SIGN_OCORR[sig][0]}` }).catch(() => {}); fechar(); await reprocessar(true); toast(`“${o.texto}” guardada como ${SIGN_OCORR[sig][0].toLowerCase()}. Vale para a empresa toda.`); };
      const fechar = abrirModal(`Ocorrência nova · ${o.texto}`, [h('p', { class: 'small' }, o.desc), h('p', { class: 'small muted' }, 'A resposta fica no dicionário de ocorrências da empresa: o apura. não pergunta de novo, para ninguém.'),
        h('div', { class: 'ptesc' }, ...Object.entries(SIGN_OCORR).map(([k, [t]], i) => h('button', { class: 'btn ' + (i === 0 ? 'primary' : 'ghost'), 'data-sig': k, onclick: () => salvaOc(k) }, t)))], []);
      return;
    }
    if (o.tipo === 'Feriado fora do calendário') {
      const depto = (F.cartoes.find((c) => chaveFunc(c) === o.func)?.depto || '').trim();
      const conf = async (tipo) => { await carregarCadastro(); const reg = { data: o.data, nome: 'Feriado confirmado no ponto', lojas: tipo === 'loja' ? depto : '', quem, quando: new Date().toISOString() };
        if (tipo === 'nao') cad.feriadosNao = [...(cad.feriadosNao || []), reg]; else cad.feriadosConf = [...(cad.feriadosConf || []), reg];
        await salvarCadastro(); await store.registrar?.(emp.id, 'dp', tipo === 'nao' ? 'Data marcada como não feriado' : 'Feriado confirmado', { texto: `${dataBr(o.data)}${reg.lojas ? ' · loja ' + reg.lojas : ' · empresa toda'}` }).catch(() => {});
        fechar(); await reprocessar(true); toast(tipo === 'nao' ? 'Marcado: não é feriado. Ninguém recebe por essa data.' : 'Feriado confirmado no calendário. Vale para todos os cartões.'); };
      const fechar = abrirModal(`Feriado fora do calendário · ${dataBr(o.data)}`, [h('p', { class: 'small' }, o.desc), h('p', { class: 'small muted' }, 'A confirmação vale para todos os funcionários: um clique resolve a data inteira.'),
        h('div', { class: 'ptesc' }, h('button', { class: 'btn primary', 'data-fer': 'empresa', onclick: () => conf('empresa') }, 'Feriado na empresa toda'), depto ? h('button', { class: 'btn ghost', 'data-fer': 'loja', onclick: () => conf('loja') }, `Feriado só na loja ${depto}`) : null, h('button', { class: 'btn ghost', 'data-fer': 'nao', onclick: () => conf('nao') }, 'Não é feriado'))], []);
      return;
    }
    if (o.tipo === 'Feriado do monitoramento') {
      const fechar = abrirModal(`Feriado do monitoramento · ${o.nome}`, [h('p', { class: 'small' }, o.desc), h('p', { class: 'small muted' }, `${dataBr(o.data)} · No cartão: ${o.info || '—'}. Se o sistema de ponto já lançou essas horas no EX100%, escolha “Já estão no cartão” para não pagar em dobro.`)],
        [['Já estão no cartão', async () => { o.somar = false; o.status = 'liberado'; o.just = 'Horas do feriado já estão no EX100% do cartão'; o.hist = [...(o.hist || []), { quando: new Date().toISOString(), quem, status: 'liberado', just: o.just }]; fechar(); await salvar('rascunho'); desenha(); }],
          [`Somar ${fmtHora(o.min)} no HE 100%`, async () => { o.somar = true; o.status = 'corrigido'; o.just = `${fmtHora(o.min)} do feriado somadas no HE 100%`; o.hist = [...(o.hist || []), { quando: new Date().toISOString(), quem, status: 'corrigido', just: o.just }]; fechar(); await salvar('rascunho'); desenha(); }, 'primary']]);
      return;
    }
    if (o.tipo === 'Classificar funcionária') {
      const fechar = abrirModal(`Regra dos domingos · ${o.nome}`, [h('p', { class: 'small' }, 'A indenização de domingos (R$ 70 a cada 2 domingos seguidos) vale para as funcionárias. Escolha uma opção: o apura. grava e refaz a análise na hora.')],
        [['Homem · não recebe domingos', async () => { fechar(); await marca(o.func, false); }], ['Mulher · recebe domingos', async () => { fechar(); await marca(o.func, true); }, 'primary']]);
      return;
    }
    let st = o.status === 'pendente' ? (filaDe(o) === 'info' ? 'liberado' : 'justificado') : o.status;
    const mot = campoMotivo(o.just || ''); const just = mot.el;
    const ops = h('div', { class: 'seg', style: { margin: '6px 0 10px' } });
    const desenhaOps = () => ops.replaceChildren(...['corrigido', 'justificado', 'liberado', 'pendente'].map((s) => h('button', { type: 'button', class: st === s ? 'on' : '', onclick: () => { st = s; desenhaOps(); } }, STATUS[s][0])));
    desenhaOps();
    const hist = (o.hist || []).length ? h('div', { class: 'small muted', style: { marginTop: '10px' } }, h('b', null, 'Histórico'), ...o.hist.slice().reverse().map((x) => h('div', null, `${new Date(x.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${x.quem} · ${STATUS[x.status]?.[0] || x.status}${x.just ? ' — ' + x.just : ''}`))) : null;
    const fechar = abrirModal(`${o.tipo} · ${o.nome}`, [h('p', { class: 'small' }, o.desc), h('p', { class: 'small muted' }, `${o.data ? dataBr(o.data) + ' · ' : ''}No cartão: ${o.info || '—'}`), ops, just, hist], [['Salvar', async () => {
      if ((st === 'justificado' || st === 'liberado') && filaDe(o) !== 'info' && !mot.ok()) { toast('Escolha o motivo ou escreva uma justificativa de verdade.'); return; }
      o.status = st; o.just = mot.valor(); o.hist = [...(o.hist || []), { quando: new Date().toISOString(), quem, status: st, just: o.just }];
      fechar(); await salvar('rascunho'); desenha();
    }, 'primary']]);
  }
  // ---------------------------------------------------------------- indenizações
  function telaInd() {
    return h('div', null,
      h('div', { class: 'msg info slim', style: { marginTop: '12px' } }, 'Feriados e domingos seguem as Regras de DP desta empresa (valor, quem recebe e a partir de quando). Folga no domingo recomeça a contagem. A regra usada aparece no detalhe de cada indenização e na ficha do funcionário.'),
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: '8px' } }, h('button', { class: 'btn ghost sm', id: 'pt-ajuste', onclick: ajustarIndenizacao }, '+ Ajuste manual')),
      ...blocosIndenizacao(F.ind, removerAjuste));
  }
  // ---------------------------------------------------------------- funcionários (o que vai para a folha)
  // ---------------------------------------------------------------- por funcionário: um de cada vez, pelo teclado
  // ← → troca a pessoa · ↑ ↓ troca o dia · Enter trata a pendência do dia
  function telaPessoa(lst) {
    if (!lst.length) return h('div', { class: 'card allok', style: { marginTop: '14px' } }, 'Nenhum cartão.');
    const ordem = [...lst].sort((a, b) => (F.oc.filter((o) => o.func === b.fk && !resolvida(o)).length - F.oc.filter((o) => o.func === a.fk && !resolvida(o)).length) || a.nome.localeCompare(b.nome));
    let pi = Math.max(0, ordem.findIndex((x) => x.fk === F.pessoa)); const x = ordem[pi]; F.pessoa = x.fk;
    const dias = F.cartoes.filter((c) => chaveFunc(c) === x.fk).flatMap((c) => c.dias).sort((a, b) => a.data.localeCompare(b.data));
    const ocs = F.oc.filter((o) => o.func === x.fk); const inds = F.ind.filter((i) => i.func === x.fk);
    const doDia = (dt) => ocs.filter((o) => o.data === dt || (o.ate && o.data <= dt && dt <= o.ate));
    if (!dias.some((d) => d.data === F.pessoaDia)) F.pessoaDia = (dias.find((d) => doDia(d.data).some((o) => !resolvida(o))) || dias[0])?.data;
    const DS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const dSel = dias.find((d) => d.data === F.pessoaDia);
    const ir = (dp, dd) => {
      if (dp) { pi = (pi + dp + ordem.length) % ordem.length; F.pessoa = ordem[pi].fk; F.pessoaDia = null; }
      if (dd) { const i = dias.findIndex((d) => d.data === F.pessoaDia); F.pessoaDia = dias[Math.min(dias.length - 1, Math.max(0, i + dd))]?.data; }
      desenha(); document.getElementById('pt-dia-sel')?.scrollIntoView?.({ block: 'nearest' });
    };
    const pendDia = () => doDia(F.pessoaDia).find((o) => !resolvida(o));
    document.removeEventListener('keydown', F.teclas || (() => {}));
    F.teclas = (e) => {
      if (F.aba !== 'pessoa' || !document.getElementById('pt-porpessoa') || document.querySelector('.modal-bg, .modal-back, .overlay') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
      const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (m) { e.preventDefault(); ir(...m); } else if (e.key === 'Enter' && pendDia()) { e.preventDefault(); tratar(pendDia()); }
    };
    document.addEventListener('keydown', F.teclas);
    const abertas = ocs.filter((o) => !resolvida(o)).length;
    const lin = (r, v) => h('div', { class: 'nfl' }, h('span', null, r), h('b', null, v || '—'));
    return h('div', { id: 'pt-porpessoa', style: { marginTop: '14px' } },
      h('div', { class: 'ptp-top' },
        h('button', { class: 'btn ghost sm', title: 'Anterior (←)', onclick: () => ir(-1, 0) }, '←'),
        h('div', { class: 'ptp-nome' }, h('b', null, x.nome), h('span', { class: 'small muted' }, ` · ${x.cargo || 'sem cargo'} · ${pi + 1} de ${ordem.length}`),
          abertas ? h('span', { class: 'pill amber', style: { marginLeft: '8px' } }, `${abertas} pendência(s)`) : h('span', { class: 'pill green', style: { marginLeft: '8px' } }, 'sem pendência')),
        h('button', { class: 'btn ghost sm', title: 'Próximo (→)', onclick: () => ir(1, 0) }, '→'),
        h('span', { class: 'small muted ptp-dica' }, '← → pessoa · ↑ ↓ dia · Enter trata')),
      h('div', { class: 'ptp-grid' },
        h('div', { class: 'tcard ptp-dias' }, h('table', { class: 'tbl res' }, h('tbody', null, ...dias.map((d) => {
          const p = doDia(d.data); const ab = p.some((o) => !resolvida(o));
          return h('tr', { class: (d.data === F.pessoaDia ? 'sel ' : '') + (d.domingo ? 'dom' : ''), id: d.data === F.pessoaDia ? 'pt-dia-sel' : null, onclick: () => { F.pessoaDia = d.data; desenha(); } },
            h('td', { class: 'num' }, `${dataBr(d.data).slice(0, 5)} ${DS[new Date(d.data + 'T12:00:00').getDay()]}`),
            h('td', { class: 'small' }, d.marcas.map((m) => m.h + (m.manual ? '*' : '')).join(' ') || (d.ocorrOrig || d.ocorr || '—'), d.fer ? h('span', { class: 'pill blue' }, 'Fer') : null),
            h('td', { class: 'r' }, p.length ? h('span', { class: 'pill ' + (ab ? 'amber' : 'green') }, ab ? '!' : '✓') : null));
        })))),
        h('div', { class: 'ptp-lado' },
          h('div', { class: 'nfb' }, h('h4', null, dSel ? `${dataBr(dSel.data)} · ${DS[new Date(dSel.data + 'T12:00:00').getDay()]}` : 'Dia'),
            lin('Batidas', dSel?.marcas.map((m) => m.h + (m.manual ? ' (manual)' : '')).join(' · ')), lin('Ocorrência', dSel?.ocorrOrig || dSel?.ocorr), lin('Feriado no cartão', dSel?.fer ? 'Sim (Fer)' : 'Não'),
            ...doDia(F.pessoaDia).map((o) => h('div', { class: 'ptp-oc' + (resolvida(o) ? ' ok' : '') }, h('b', null, o.tipo), h('div', { class: 'small' }, o.desc),
              resolvida(o) ? h('div', { class: 'small muted' }, 'Tratada' + (o.just ? ': ' + o.just : '')) : h('button', { class: 'btn primary sm', style: { marginTop: '6px' }, onclick: () => tratar(o) }, 'Tratar (Enter)'))),
            !doDia(F.pessoaDia).length ? h('div', { class: 'small muted' }, 'Nenhum alerta neste dia.') : null),
          h('div', { class: 'nfb' }, h('h4', null, 'Cálculo do período'), lin('HE 100%', x.ex100 ? fmtHora(x.ex100) : ''), lin('Saldo positivo', x.saldo ? fmtHora(x.saldo) : ''), lin('Adicional noturno', x.not ? fmtHora(x.not) : ''),
            lin('Faltas (dias)', x.faltas ? String(x.faltas) : ''), lin('DSR descontado', x.dsr ? String(x.dsr) : ''), lin('Indenizações', inds.length ? fmtMoeda(inds.reduce((s2, i) => s2 + i.valor, 0)) : ''),
            ...inds.map((i) => h('div', { class: 'small' }, `${i.tipo} · ${dataBr(i.data)} · ${fmtMoeda(i.valor)}`, i.regra ? h('div', { class: 'muted' }, 'Regra: ' + i.regra) : null))),
          ((o) => (o && Object.keys(o).length ? h('div', { class: 'nfb' }, h('h4', null, 'Regras aplicadas'), ...Object.values(o).map((t) => h('div', { class: 'small' }, t))) : null))(F.resumos?.[x.fk]?.origens))));
  }
  function telaFunc(lst) {
    const hh = (m) => (m ? fmtHora(m) : '');
    return h('div', { class: 'tcard nftab', style: { marginTop: '14px' } }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Cargo'), h('th', null, 'Regra dos domingos'), h('th', { class: 'r' }, 'HE 100%'), h('th', { class: 'r' }, 'Saldo positivo'), h('th', { class: 'r' }, 'Adic. noturno'), h('th', { class: 'r' }, 'Feriados'), h('th', { class: 'r' }, 'Ind. feriados'), h('th', { class: 'r' }, 'Pares de domingos'), h('th', { class: 'r' }, 'Ind. domingos'), h('th'))),
      h('tbody', null, ...lst.map((x) => h('tr', null, h('td', null, h('b', null, x.nome)), h('td', { class: 'small' }, x.cargo), h('td', null, ((v) => h('span', { class: 'pill ' + (v === true ? 'green' : v === false ? 'gray' : 'amber') }, v === true ? 'Sim' : v === false ? 'Não' : 'A marcar'))(cad?.funcionarias?.[x.fk])), h('td', { class: 'r num' }, hh(x.ex100)), h('td', { class: 'r num' }, hh(x.saldo)), h('td', { class: 'r num' }, hh(x.not)),
        h('td', { class: 'r num' }, x.feriados || ''), h('td', { class: 'r num' }, x.indFer ? fmtMoeda(x.indFer) : ''), h('td', { class: 'r num' }, x.domPares || ''), h('td', { class: 'r num' }, x.indDom ? fmtMoeda(x.indDom) : ''),
        h('td', { class: 'r', style: { whiteSpace: 'nowrap' } }, x.obs ? h('span', { class: 'pill blue', title: x.obs }, 'editado') : null, ' ', h('button', { class: 'btn ghost sm', onclick: () => editarCartao(x.fk) }, 'Editar'), ' ', h('button', { class: 'btn ghost sm', onclick: () => excluirCartao(x.fk, x.nome) }, 'Excluir')))))));
  }
  // ---------------------------------------------------------------- editar o cartão (dias e totais) e excluir
  function editarCartao(fk) {
    if (!aberto()) return;
    const cs = F.cartoes.filter((c) => chaveFunc(c) === fk); if (!cs.length) return;
    const linhas = []; const ID = (i) => `ed${i}`;
    const txtMarcas = (d) => d.marcas.map((m) => m.h + (m.manual ? '*' : '')).join(' ');
    const OCS = ['', 'FOLGA', 'ATESTAD', 'FALTA', 'FERIAS', 'ABONO', 'DSR'];
    cs.forEach((c, ci) => c.dias.forEach((d, di) => linhas.push({ ci, di, d, bat: h('input', { class: 'input sm2', value: txtMarcas(d), placeholder: '08:00 12:00 13:00 17:00' }),
      oc: h('select', { class: 'input sm2' }, ...[...new Set([...OCS, d.ocorr || ''])].map((o) => h('option', { value: o, selected: (d.ocorr || '') === o }, o || '—'))),
      fer: h('input', { type: 'checkbox', checked: !!d.fer }) })));
    const c0 = cs[0]; const t = c0.totais || {};
    const tot = { ex100: h('input', { class: 'input', value: t.ex100 || '', placeholder: 'hh:mm' }), saldo: h('input', { class: 'input', value: t.saldo || '', placeholder: 'hh:mm' }), not: h('input', { class: 'input', value: t.not || '', placeholder: 'hh:mm' }) };
    const just = h('textarea', { class: 'input', rows: 2, placeholder: 'Ex.: batida corrigida conforme folha de ponto assinada; Secullum exportou errado' });
    const DS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const fechar = abrirModal(`Editar cartão · ${c0.nome}`, [
      h('p', { class: 'small muted' }, 'Corrija as batidas (separadas por espaço; batida manual com *), a ocorrência do dia e os totais. O apura. refaz a análise e guarda o valor original no histórico.'),
      h('div', { class: 'tcard ptedit' }, h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Batidas'), h('th', null, 'Ocorrência'), h('th', null, 'Feriado'))),
        h('tbody', null, ...linhas.map((l) => h('tr', { class: l.d.editado ? 'editado' : '' }, h('td', { class: 'num' }, `${dataBr(l.d.data)} ${DS[new Date(l.d.data + 'T12:00:00').getDay()]}`), h('td', null, l.bat), h('td', null, l.oc), h('td', null, l.fer)))))),
      h('div', { class: 'nfb' }, h('h4', null, 'Totais (linha TOTAIS)'), h('div', { class: 'fgrid2' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'HE 100%'), tot.ex100), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Saldo'), tot.saldo), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Adicional noturno (NOT.TOT)'), tot.not))),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Justificativa (obrigatória)'), just)],
    [['Salvar e refazer a análise', async () => {
      const j = just.value.trim();
      const mud = []; const quando = new Date().toISOString();
      for (const l of linhas) {
        const toks = l.bat.value.trim().split(/[\s,;]+/).filter(Boolean);
        if (toks.some((x) => !/^\d{1,2}:\d{2}\*?$/.test(x))) { toast(`${dataBr(l.d.data)}: use o formato 08:00 (manual: 08:00*).`); return; }
        const novas = toks.map((x) => ({ h: x.replace('*', '').padStart(5, '0'), manual: x.endsWith('*') }));
        const antes = { marcas: txtMarcas(l.d), ocorr: l.d.ocorr || '', fer: !!l.d.fer };
        const depois = { marcas: novas.map((m) => m.h + (m.manual ? '*' : '')).join(' '), ocorr: l.oc.value, fer: l.fer.checked };
        if (antes.marcas !== depois.marcas || antes.ocorr !== depois.ocorr || antes.fer !== depois.fer) mud.push({ l, antes, depois, novas });
      }
      const tNovo = { ex100: tot.ex100.value.trim(), saldo: tot.saldo.value.trim(), not: tot.not.value.trim() };
      for (const [k, v] of Object.entries(tNovo)) if (v && paraMin(v) === null) { toast(`Total "${k}": use o formato hh:mm.`); return; }
      const mudTot = ['ex100', 'saldo', 'not'].some((k) => (t[k] || '') !== tNovo[k]);
      if (!mud.length && !mudTot) { fechar(); return; }
      if (!j) { toast('Escreva a justificativa da edição.'); return; }
      for (const { l, antes, depois, novas } of mud) {
        const c = cs[l.ci]; const d = c.dias[l.di];
        d.marcas = novas; d.ocorr = depois.ocorr; d.fer = depois.fer; d.editado = true;
        c.edicoes = [...(c.edicoes || []), { data: d.data, antes, depois, just: j, quem, quando }];
      }
      if (mudTot) { c0.totaisAjuste = { just: j, quem, quando, original: c0.totaisAjuste?.original || { ...t } }; c0.totais = { ...t, ...tNovo }; }
      fechar(); await reprocessar(true); toast(`${mud.length} dia(s)${mudTot ? ' e os totais' : ''} alterado(s). Análise refeita.`);
    }, 'primary']], true);
  }
  async function excluirCartao(fk, nome) {
    if (!aberto()) return;
    if (!(await confirmar({ titulo: `Excluir o cartão de ${nome}?`, texto: 'Tira o cartão deste fechamento, com as pendências, indenizações e ajustes dele. Para trazer de volta, importe o PDF de novo.', ok: 'Excluir cartão' }))) return;
    F.cartoes = F.cartoes.filter((c) => chaveFunc(c) !== fk); F.ajustes = (F.ajustes || []).filter((a) => a.func !== fk);
    await store.registrar?.(emp.id, 'ponto', 'Cartão excluído do fechamento', { texto: `${nome} · ${compLonga(S.comp)}` }).catch(() => {});
    await reprocessar(true); toast('Cartão excluído.');
  }
  async function excluirFechamento() {
    if (!(await confirmar({ titulo: `Excluir o fechamento de ${compLonga(S.comp)}?`, texto: 'Apaga todos os cartões, pendências, justificativas, indenizações e ajustes deste mês. Os outros meses e a marcação de funcionárias continuam. Não dá para desfazer.', ok: 'Excluir fechamento' }))) return;
    try {
      if (F.apId) await store.excluirApuracao(F.apId);
      await store.registrar?.(emp.id, 'ponto', 'Fechamento de ponto excluído', { texto: `${compLonga(S.comp)} · ${F.cartoes.length} cartão(ões)` }).catch(() => {});
      delete ESTADOS[k]; toast('Fechamento excluído.');
      Object.assign(F, { tela: 'lista', cartoes: [], oc: [], ind: [], ajustes: [], outros: [], erros: [], apId: null, status: null, resultado: null, resumos: null, validacao: null });
      await entrada();
    } catch (e) { toast(e.message); }
  }
  // ---------------------------------------------------------------- ajuste manual de indenização
  function ajustarIndenizacao() {
    if (!aberto()) return;
    const pessoas = []; const vistos = new Set();
    for (const c of F.cartoes) { const fk = chaveFunc(c); if (!vistos.has(fk)) { vistos.add(fk); pessoas.push({ fk, nome: c.nome, cargo: c.funcao }); } }
    const pes = h('select', { class: 'input' }, ...pessoas.map((p) => h('option', { value: p.fk }, p.nome)));
    const tipo = h('select', { class: 'input' }, h('option', { value: 'Feriado trabalhado' }, 'Feriado trabalhado'), h('option', { value: 'Domingos consecutivos' }, 'Domingos consecutivos (par)'));
    const op = h('select', { class: 'input' }, h('option', { value: '1' }, 'Incluir'), h('option', { value: '-1' }, 'Retirar'));
    const data = h('input', { class: 'input', type: 'date', value: F.cartoes[0]?.fim || '' });
    const valor = h('input', { class: 'input', value: '70,00', inputmode: 'decimal' });
    const just = h('textarea', { class: 'input', rows: 2, placeholder: 'Ex.: feriado municipal não marcado no Secullum' });
    const fechar = abrirModal('Ajuste manual de indenização', [h('div', { class: 'fgrid2' },
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Funcionário'), pes), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Tipo'), tipo),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Operação'), op), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Data'), data),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Valor (R$)'), valor)), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Justificativa (obrigatória)'), just),
      h('p', { class: 'small muted' }, 'O ajuste aparece separado do cálculo automático no detalhamento, no demonstrativo e no Excel.')],
    [['Salvar ajuste', async () => {
      const v = Number(String(valor.value).replace(/\./g, '').replace(',', '.'));
      if (!(v > 0)) { toast('Informe o valor.'); return; } if (!data.value) { toast('Informe a data.'); return; } if (!just.value.trim()) { toast('Escreva a justificativa.'); return; }
      const p = pessoas.find((x) => x.fk === pes.value);
      F.ajustes = [...(F.ajustes || []), { id: 'aj' + Date.now(), func: p.fk, nome: p.nome, cargo: p.cargo, tipo: tipo.value, data: data.value, valor: v * Number(op.value), just: just.value.trim(), quem, quando: new Date().toISOString() }];
      fechar(); await reprocessar(true); toast('Ajuste incluído.');
    }, 'primary']]);
  }
  async function removerAjuste(id) {
    if (!aberto()) return;
    if (!(await confirmar({ titulo: 'Remover este ajuste manual?', texto: 'O valor volta a ser só o do cálculo automático.', ok: 'Remover' }))) return;
    F.ajustes = (F.ajustes || []).filter((a) => a.id !== id); await reprocessar(true); toast('Ajuste removido.');
  }
  // ---------------------------------------------------------------- funcionárias (regra dos domingos)
  function telaMulheres() {
    const pessoas = []; const vistos = new Set();
    for (const c of F.cartoes) { const fk = chaveFunc(c); if (vistos.has(fk)) continue; vistos.add(fk); pessoas.push({ fk, nome: c.nome, cargo: c.funcao }); }
    pessoas.sort((a, b) => a.nome.localeCompare(b.nome));
    const sel = F.selMul || (F.selMul = new Set());
    const q = (F.buscaMul || '').trim().toUpperCase();
    const vis = q ? pessoas.filter((p) => p.nome.toUpperCase().includes(q)) : pessoas;
    const semMarca = pessoas.filter((p) => cad.funcionarias[p.fk] == null);
    const lista = h('div');
    const desenhaLista = () => lista.replaceChildren(...vis.map((p) => { const v = cad.funcionarias[p.fk]; const sug = F.sugestoes?.[p.fk];
      return h('div', { class: 'ptmul' + (sel.has(p.fk) ? ' sel' : '') },
        h('label', { class: 'ptmc' }, h('input', { type: 'checkbox', checked: sel.has(p.fk), onchange: (e) => { if (e.target.checked) sel.add(p.fk); else sel.delete(p.fk); contador(); e.target.closest('.ptmul').classList.toggle('sel', e.target.checked); } }),
          h('div', null, h('b', null, p.nome), h('small', { class: 'muted' }, [p.cargo, sug ? `sugestão: ${sug === 'F' ? 'mulher' : 'homem'}` : ''].filter(Boolean).join(' · ')))),
        h('div', { class: 'seg' }, h('button', { type: 'button', class: v === true ? 'on' : '', onclick: () => marca(p.fk, true) }, 'Mulher · recebe domingos'), h('button', { type: 'button', class: v === false ? 'on' : '', onclick: () => marca(p.fk, false) }, 'Homem · não recebe domingos'))); }));
    const cont = h('b', { id: 'pt-mul-cont' });
    const contador = () => { cont.textContent = `${sel.size} selecionado(s)`; };
    const selecionar = (l) => { sel.clear(); l.forEach((p) => sel.add(p.fk)); contador(); desenhaLista(); };
    const sugerir = () => {
      F.sugestoes = {}; sel.clear(); let f = 0; let m = 0; let n = 0;
      for (const p of pessoas.filter((x) => cad.funcionarias[x.fk] == null)) { const s2 = sugerirSexo(p.nome); if (s2) F.sugestoes[p.fk] = s2; if (s2 === 'F') { sel.add(p.fk); f++; } else if (s2 === 'M') m++; else n++; }
      contador(); desenhaLista();
      toast(`Sugestão: ${f} mulher(es) pré-selecionada(s), ${m} homem(ns), ${n} sem sugestão. Confira e clique em “Marcar selecionados”.`);
    };
    contador(); desenhaLista();
    return h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'ptbh' }, h('div', null, h('h3', null, 'Funcionárias'), h('p', { class: 'small muted', style: { margin: '2px 0 0' } }, `A regra dos domingos vale para as funcionárias. Marque uma vez: o apura. lembra nos próximos meses. ${semMarca.length ? semMarca.length + ' sem marcação.' : 'Todos marcados.'}`)),
        h('input', { class: 'input', placeholder: 'Buscar pelo nome', value: F.buscaMul || '', style: { maxWidth: '240px' }, oninput: (e) => { F.buscaMul = e.target.value; const k3 = e.target.selectionStart; desenha().then(() => { const el = document.querySelector('#pt-mul-busca'); el?.focus(); el?.setSelectionRange(k3, k3); }); }, id: 'pt-mul-busca' })),
      h('div', { class: 'ptlote' },
        h('button', { type: 'button', class: 'btn ghost sm', id: 'pt-mul-todos', onclick: () => selecionar(vis) }, 'Selecionar todos'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'pt-mul-sem', onclick: () => selecionar(semMarca) }, 'Selecionar sem marcação'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'pt-mul-sug', onclick: sugerir }, 'Sugerir pelo nome'),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => selecionar([]) }, 'Limpar'),
        h('span', { style: { flex: 1 } }), cont,
        h('button', { type: 'button', class: 'btn primary sm', id: 'pt-mul-lote-f', onclick: () => marcaLote([...sel], true) }, 'Marcar selecionados: Mulher'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'pt-mul-lote-m', onclick: () => marcaLote([...sel], false) }, 'Marcar selecionados: Homem')),
      lista);
  }
  async function marcaLote(fks, v) {
    if (!fks.length) { toast('Selecione pelo menos uma pessoa.'); return; }
    await carregarCadastro();
    for (const fk of fks) cad.funcionarias[fk] = v;
    await salvarCadastro();
    for (const fc of cad.func.filter((f) => f.cpf && fks.includes('cpf:' + f.cpf))) { fc.funcionaria = v; await store.salvarFuncionario(fc).catch(() => {}); }
    F.selMul = new Set(); F.sugestoes = {};
    await store.registrar?.(emp.id, 'ponto', 'Marcação em lote da regra dos domingos', { texto: `${fks.length} pessoa(s) como ${v ? 'mulher' : 'homem'}` }).catch(() => {});
    await reprocessar(true); toast(`${fks.length} pessoa(s) marcada(s) como ${v ? 'mulher (recebe domingos)' : 'homem'}.`);
  }
  // ---------------------------------------------------------------- fechamento congelado: só muda depois de reabrir com motivo
  function totaisRubricas() {
    const l = consolidado(); const sm = (k) => l.reduce((t, x) => t + (x[k] || 0), 0);
    return { ex100: sm('ex100'), saldo: sm('saldo'), not: sm('not'), indFer: Math.round(sm('indFer') * 100) / 100, indDom: Math.round(sm('indDom') * 100) / 100, faltas: sm('faltas'), dsr: sm('dsr'), funcionarios: l.length };
  }
  function aberto() {
    if (F.status !== 'concluida') return true;
    const mot = h('textarea', { class: 'input', id: 'pt-reabrir-mot', rows: 3, placeholder: 'Ex.: cartões reimportados depois do ajuste dos feriados no sistema de ponto' });
    const fechar = abrirModal('Reabrir o fechamento', [
      h('p', { class: 'small' }, `O fechamento de ${compLonga(S.comp)} está concluído${F.validacao ? ` (${new Date(F.validacao.quando).toLocaleDateString('pt-BR')}, ${F.validacao.quem})` : ''}: valores, regras e decisões estão congelados.`),
      h('p', { class: 'small muted' }, 'Ao reabrir, esta versão fica guardada no histórico, com a data, quem concluiu e os totais. O fechamento volta para auditoria até ser validado de novo.'),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Motivo da reabertura (obrigatório)'), mot)],
    [['Reabrir', async () => {
      if (!justValida(mot.value)) { toast('Escreva o motivo da reabertura.'); return; }
      F.versoes = [...(F.versoes || []), { quando: new Date().toISOString(), quem, motivo: mot.value.trim(), validacao: F.validacao || null, totais: F.validacao?.totais || totaisRubricas() }];
      F.validacao = null; F.status = 'rascunho'; await salvar('rascunho');
      await store.registrar?.(emp.id, 'ponto', 'Fechamento de ponto reaberto', { texto: `${compLonga(S.comp)} · ${mot.value.trim()}` }).catch(() => {});
      fechar(); desenha(); toast('Fechamento reaberto. A versão anterior ficou guardada.');
    }, 'primary']]);
    return false;
  }
  // ---------------------------------------------------------------- liberar e Excel
  async function liberar() {
    if (F.status === 'concluida') { abrirDemo(await salvar('concluida')); return; }
    const imp = impeditivasAbertas().length;
    if (imp) { toast(`Ainda há ${imp} pendência(s) que mudam o pagamento. Trate-as antes de concluir.`); F.aba = 'pend'; F.filtro = 'abertas'; F.filaPend = 'pagamento'; desenha(); return; }
    const risco = abertasDe('risco');
    const mot = campoMotivo();
    const conteudo = [h('p', { class: 'small' }, 'As indenizações ficam validadas e o fechamento é concluído. Valores, regras e decisões ficam congelados: para mudar depois, é preciso reabrir com o motivo.')];
    if (risco.length) conteudo.push(h('div', { class: 'msg warn slim' }, h('b', null, `${risco.length} pendência(s) de risco trabalhista em aberto. `), 'Trate uma a uma ou informe um motivo para todas.'), mot.el);
    const fechar = abrirModal('Validar e concluir o fechamento?', conteudo, [
      ...(risco.length ? [['Ver as pendências', () => { fechar(); F.aba = 'pend'; F.filtro = 'abertas'; F.filaPend = 'risco'; desenha(); }]] : []),
      ['Validar e concluir', async () => {
        if (risco.length && !mot.ok()) { toast('Escolha o motivo das pendências de risco ou trate uma a uma.'); return; }
        const quando = new Date().toISOString();
        for (const o of risco) { o.status = 'justificado'; o.just = mot.valor(); o.hist = [...(o.hist || []), { quando, quem, status: 'justificado', just: o.just, lote: true }]; }
        for (const x of F.ind) x.status = 'liberado';
        for (const o of F.oc) if (filaDe(o) === 'info' && o.status === 'pendente') { o.status = 'liberado'; o.hist = [...(o.hist || []), { quando, quem, status: 'liberado', just: 'informativo: liberado na validação' }]; }
        F.validacao = { quem, quando, versaoRegras: VERSAO_REGRAS, regras: { ...(cad?.regras || {}) }, totais: totaisRubricas() };
        const reg = await salvar('concluida');
        await store.registrar?.(emp.id, 'ponto', 'Ponto validado e concluído', { texto: `${consolidado().length} funcionário(s) · indenizações ${fmtMoeda(F.ind.reduce((s2, x) => s2 + x.valor, 0))}` }).catch(() => {});
        fechar(); toast('Fechamento concluído.'); abrirDemo(reg);
      }, 'primary']]);
  }
  function excel() {
    if (impeditivasAbertas().length) { toast('Resolva as pendências impeditivas para gerar o Excel.'); return; }
    const per = F.cartoes[0] ? `${dataBr(F.cartoes[0].ini)} a ${dataBr(F.cartoes[0].fim)}` : compBarra(S.comp);
    baixar(planilhaPonto([{ emp, cons: consolidado(), ind: F.ind, oc: F.oc, liberada: F.status === 'concluida' }], per), `Ponto ${compBarra(S.comp).replace('/', '-')} ${emp.razao.slice(0, 30)}.xlsx`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
  }
  // Excel de várias empresas (grupo): cada empresa no seu ponto já liberado; nada é somado entre empresas
  function integrar() {
    if (impeditivasAbertas().length) { toast('Resolva as pendências impeditivas antes de integrar.'); return; }
    if (F.status !== 'concluida') { toast('Valide e libere a planilha antes de integrar.'); return; }
    integrarPonto({ S, emp, comp: S.comp, cons: consolidado(), abrirConfig: () => abrirEmp?.(emp.id, 'folha'),
      aoGerar: async (x) => { F.integracoes = [...(F.integracoes || []), { ...x, quem, quando: new Date().toISOString() }]; await salvar('concluida'); } });
  }
  async function excelGrupo() {
    const lst = (S.empresas || []).slice().sort((a, b) => a.razao.localeCompare(b.razao) || a.cnpj.localeCompare(b.cnpj));
    const raiz = emp.cnpj.slice(0, 8);
    const sel = new Set([emp.id]);
    const info = new Map();
    const corpo = h('div', { class: 'ptgr' }, h('div', { class: 'small muted' }, 'Carregando as empresas…'));
    const desenhaLista = () => {
      const chk = (e) => { const i = info.get(e.id); const pode = i?.ok;
        return h('label', { class: 'ptgl' + (pode ? '' : ' off') }, h('input', { type: 'checkbox', checked: pode && sel.has(e.id), disabled: !pode, onchange: (ev) => { if (ev.target.checked) sel.add(e.id); else sel.delete(e.id); } }),
          h('div', null, h('b', null, e.razao + (e.estabelecimento ? ' · ' + e.estabelecimento : '')), h('small', { class: 'muted' }, `CNPJ ${fmtCNPJ(e.cnpj)}`)),
          h('span', { class: 'pill ' + (pode ? 'green' : i?.reg ? 'amber' : 'gray') }, pode ? 'Liberada' : i?.falta ? 'Falta marcar funcionária' : i?.reg ? 'Ainda não liberada' : 'Sem ponto no mês')); };
      corpo.replaceChildren(
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' } },
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { lst.filter((e) => info.get(e.id)?.ok).forEach((e) => sel.add(e.id)); desenhaLista(); } }, 'Marcar todas'),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { lst.filter((e) => e.cnpj.slice(0, 8) === raiz && info.get(e.id)?.ok).forEach((e) => sel.add(e.id)); desenhaLista(); } }, 'Marcar matriz e filiais'),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { sel.clear(); desenhaLista(); } }, 'Limpar')),
        ...lst.map(chk));
    };
    const fechar = abrirModal(`Excel de várias empresas · ${compLonga(S.comp)}`, [h('p', { class: 'small muted' }, 'Marque as empresas. Entram só as que têm o ponto do mês validado e liberado. Cada empresa fica na sua aba; os valores não são somados entre empresas.'), corpo],
      [['Integrar ao sistema de folha', async () => {
        const esc = lst.filter((e) => sel.has(e.id) && info.get(e.id)?.ok);
        if (!esc.length) { toast('Marque pelo menos uma empresa liberada.'); return; }
        const blocos = esc.map((e) => { const d = info.get(e.id).reg.dados; return { emp: e, cons: consolidar(d.cartoes || [], d.ind || [], d.resumos, {}, d.oc || []) }; });
        const r = await integrarVarias({ S, blocos, comp: S.comp });
        fechar(); toast(`${r.gerados} arquivo(s) gerado(s)${r.sem.length ? ` · sem integração configurada: ${r.sem.join(', ')}` : ''}.`);
      }], ['Gerar Excel', async () => {
        const esc = lst.filter((e) => sel.has(e.id) && info.get(e.id)?.ok);
        if (!esc.length) { toast('Marque pelo menos uma empresa liberada.'); return; }
        const blocos = esc.map((e) => { const d = info.get(e.id).reg.dados; return { emp: e, cons: consolidar(d.cartoes || [], d.ind || [], d.resumos, {}, d.oc || []), ind: d.ind || [], oc: d.oc || [], liberada: true }; });
        const c0 = blocos.map((b) => info.get(b.emp.id).reg.dados.cartoes?.[0]).find(Boolean);
        baixar(planilhaPonto(blocos, c0 ? `${dataBr(c0.ini)} a ${dataBr(c0.fim)}` : compBarra(S.comp)), `Ponto ${compBarra(S.comp).replace('/', '-')} ${esc.length} empresas.xlsx`);
        fechar();
      }, 'primary']], true);
    for (const e of lst) {
      const reg = e.id === emp.id && F.apId ? { status: F.status, dados: { cartoes: F.cartoes, ind: F.ind, oc: F.oc, resumos: F.resumos } }
        : (await store.faturas(e.id, S.comp + '-01').catch(() => [])).find((a) => a.dados?.modulo === 'ponto');
      const falta = (reg?.dados?.oc || []).some((o) => o.tipo === CLASSIFICAR && (o.status !== 'pendente' || !resolvida(o)));
      info.set(e.id, { reg, ok: reg?.status === 'concluida' && !falta, falta });
    }
    if (!info.get(emp.id)?.ok) sel.delete(emp.id);
    desenhaLista();
  }

  // regras novas: refaz a análise só em fechamento aberto; o concluído fica congelado (mostra o aviso e espera a reabertura)
  if (F.regrasNovas && F.status !== 'concluida') { F.regrasNovas = false; await reprocessar(true); toast('Regras do ponto atualizadas: a análise foi refeita, com o que já foi tratado mantido.'); }
  if (F.tela === 'trabalho') await desenha(); else await entrada();
  void paraMin;
  return raiz;
}

// ---------------------------------------------------------------- funções puras (uma ou várias empresas)
function consolidar(cartoes, ind, resumos, funcionarias = {}, oc = []) {
  const m = new Map();
  for (const c of cartoes) {
    const fk = chaveFunc(c); const r = resumos?.[fk] || auditar(c, { funcionaria: funcionarias?.[fk] }).resumo;
    const x = m.get(fk) || { fk, nome: c.nome, cargo: c.funcao, cpf: c.cpf, depto: c.depto || '', ex100: 0, saldo: 0, not: 0, feriados: 0, indFer: 0, domPares: 0, indDom: 0, carry: 0, faltas: 0, dsr: 0, semHE: false, monitor: false, interm: false, heZerada: 0 };
    x.ex100 += r.ex100 || 0; x.saldo += r.saldo || 0; x.not += r.not || 0; x.carry = r.carry || 0; x.faltas += r.faltas || 0; x.dsr += r.dsr || 0;
    x.semHE = x.semHE || !!r.semHE; x.monitor = x.monitor || !!r.monitor; x.interm = x.interm || !!r.interm;
    m.set(fk, x);
  }
  // monitoramento: horas do feriado que o analista mandou somar no HE 100%
  for (const o of oc || []) if (o.tipo === 'Feriado do monitoramento' && o.somar && o.min) { const x = m.get(o.func); if (x) x.ex100 += o.min; }
  // funções sem hora extra (ex.: gerente): HE 100% e saldo saem zerados; domingos e feriados continuam
  for (const x of m.values()) if (x.semHE && (x.ex100 || x.saldo)) { x.heZerada = x.ex100 + x.saldo; x.ex100 = 0; x.saldo = 0; }
  for (const i of ind) { const x = m.get(i.func); if (!x) continue; const q = i.ajuste ? Math.sign(i.valor) : 1; if (i.tipo === 'Feriado trabalhado') { x.feriados += q; x.indFer += i.valor; } else { x.domPares += q; x.indDom += i.valor; } }
  for (const c of cartoes) { const x = m.get(chaveFunc(c)); if (!x) continue; const obs = []; if (c.totaisAjuste) obs.push(`Totais ajustados manualmente: ${c.totaisAjuste.just}`); const ed = (c.edicoes || []).length; if (ed) obs.push(`Cartão editado no apura. (${ed} alteração(ões))`); x.obs = [x.obs, ...obs].filter(Boolean).join(' · '); }
  for (const x of m.values()) if (x.heZerada) x.obs = [x.obs, `Sem hora extra pela regra da empresa (${fmtHora(x.heZerada)} no cartão)`].filter(Boolean).join(' · ');
  return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}
function planilhaPonto(blocos, periodo) {
  const H = (m) => (m ? { v: m / 1440, s: 'hora' } : '');
  const soma = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  const nomeEmp = (e) => e.razao + (e.estabelecimento ? ' · ' + e.estabelecimento : '');
  const usados = new Set();
  const nomeAba = (e) => { let n = (e.estabelecimento && !/matriz/i.test(e.estabelecimento) ? e.estabelecimento : e.razao).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
    if (usados.has(n)) n = (n.slice(0, 24) + ' ' + e.cnpj.slice(8, 12)).slice(0, 31); usados.add(n); return n; };
  // Resumo geral: uma linha por funcionário; total de cada empresa logo abaixo dela (nunca soma empresas diferentes)
  const linhasResumo = []; let r = 4;
  for (const { emp, cons, liberada } of blocos) {
    const ini = r; const st = liberada ? 'Validada e liberada' : 'Em auditoria';
    for (const x of cons) { linhasResumo.push([nomeEmp(emp), fmtCNPJ(emp.cnpj), x.nome, x.cargo || '', H(x.ex100), H(x.saldo), H(x.not), x.feriados || '', x.indFer || '', x.domPares || '', x.indDom || '', st]); r++; }
    if (!cons.length) { linhasResumo.push([nomeEmp(emp), fmtCNPJ(emp.cnpj), 'Sem funcionários no fechamento', '', '', '', '', '', '', '', '', st]); r++; continue; }
    const fim = r - 1;
    linhasResumo.push([{ v: `Total ${nomeEmp(emp)}`, s: 'total' }, { v: fmtCNPJ(emp.cnpj), s: 'total' }, { v: `${cons.length} funcionário(s)`, s: 'total' }, { v: '', s: 'total' },
      ...['E', 'F', 'G'].map((c) => ({ f: `SUM(${c}${ini}:${c}${fim})`, s: 'totalhora' })), ...['H', 'I', 'J', 'K'].map((c) => ({ f: `SUM(${c}${ini}:${c}${fim})`, s: 'total' })), { v: '', s: 'total' }]);
    r++;
  }
  const resumo = { nome: 'Resumo geral', titulo: `Auditoria de ponto · fechamento ${periodo}`,
    colunas: [{ titulo: 'Empresa', largura: 38 }, { titulo: 'CNPJ', largura: 20 }, { titulo: 'Funcionário', largura: 34 }, { titulo: 'Cargo', largura: 24 }, { titulo: 'HE 100%', tipo: 'hora', largura: 10 }, { titulo: 'Saldo positivo', tipo: 'hora', largura: 13 }, { titulo: 'Adicional noturno', tipo: 'hora', largura: 15 },
      { titulo: 'Feriados trabalhados', tipo: 'numero', largura: 12 }, { titulo: 'Indenização feriados', tipo: 'moeda', largura: 14 }, { titulo: 'Pares de domingos', tipo: 'numero', largura: 12 }, { titulo: 'Indenização domingos', tipo: 'moeda', largura: 14 }, { titulo: 'Status da auditoria', largura: 18 }],
    linhas: linhasResumo };
  const abas = blocos.map(({ emp, cons }) => { const n = cons.length; return { nome: nomeAba(emp), titulo: `${emp.razao} · CNPJ ${fmtCNPJ(emp.cnpj)}`,
    colunas: [{ titulo: 'Funcionário', largura: 34 }, { titulo: 'Cargo', largura: 26 }, { titulo: 'HE 100%', tipo: 'hora', largura: 10 }, { titulo: 'Saldo positivo', tipo: 'hora', largura: 13 }, { titulo: 'Adicional noturno', tipo: 'hora', largura: 15 }, { titulo: 'Feriados trabalhados', tipo: 'numero', largura: 12 }, { titulo: 'Indenização feriados', tipo: 'moeda', largura: 14 }, { titulo: 'Domingos consecutivos (pares)', tipo: 'numero', largura: 14 }, { titulo: 'Indenização domingos', tipo: 'moeda', largura: 14 }, { titulo: 'Observação', largura: 44 }],
    linhas: [...cons.map((x) => [x.nome, x.cargo, H(x.ex100), H(x.saldo), H(x.not), x.feriados || '', x.indFer || '', x.domPares || '', x.indDom || '', x.obs || '']),
      ...(n ? [['Total', '', ...['C', 'D', 'E'].map((c) => ({ f: `SUM(${c}4:${c}${3 + n})`, s: 'totalhora' })), ...['F', 'G', 'H', 'I'].map((c) => ({ f: `SUM(${c}4:${c}${3 + n})`, s: 'total' }))]] : [])] }; });
  const det = { nome: 'Detalhamento indenizações', titulo: 'De onde vem cada valor',
    colunas: [{ titulo: 'Empresa', largura: 34 }, { titulo: 'Funcionário', largura: 32 }, { titulo: 'Tipo', largura: 22 }, { titulo: 'Data', largura: 11 }, { titulo: 'Quantidade', tipo: 'numero', largura: 10 }, { titulo: 'Detalhe', largura: 46 }, { titulo: 'Valor', tipo: 'moeda', largura: 12 }, { titulo: 'Status', largura: 12 }],
    linhas: blocos.flatMap(({ emp, ind }) => ind.map((x) => [nomeEmp(emp), x.nome, x.tipo, dataBr(x.data), x.qtd, x.detalhe, x.valor, x.status === 'liberado' ? 'Liberado' : 'A validar'])) };
  const pend = { nome: 'Pendências', titulo: 'Inconsistências, justificativas e status',
    colunas: [{ titulo: 'Empresa', largura: 34 }, { titulo: 'Funcionário', largura: 32 }, { titulo: 'Cargo', largura: 24 }, { titulo: 'Data', largura: 11 }, { titulo: 'Ocorrência', largura: 26 }, { titulo: 'Fila', largura: 20 }, { titulo: 'Descrição', largura: 50 }, { titulo: 'No cartão', largura: 26 }, { titulo: 'Status', largura: 12 }, { titulo: 'Justificativa', largura: 40 }],
    linhas: blocos.flatMap(({ emp, oc }) => oc.map((o) => [nomeEmp(emp), o.nome, o.cargo || '', o.data ? dataBr(o.data) : '', o.tipo, FILAS[filaDe(o)][0], o.desc, o.info || '', STATUS[o.status]?.[0] || o.status, o.just || ''])) };
  return gerarXlsx([resumo, ...abas, det, pend], 'apura.');
}
