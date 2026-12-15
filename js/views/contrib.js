// apura. — SPED Contribuições: confere, propõe com o porquê, você marca e ele gera o TXT corrigido.
// Vale para todos os segmentos (regras da Biblioteca fiscal) e para Real e Presumido.
import { h, icon, toast, compLonga, compBarra } from '../ui.js';
import { lerArquivos } from '../fiscal/leitura.js';
import { decodificar, codificar, lerContrib, base, baseDeXmls, analisar, calcular, opcoesPadrao, gerar, resumoDe, brl } from '../fiscal/contrib.js';
import { REGRAS, NCM_PC, segmento } from '../fiscal/biblioteca.js';
import { baixar } from '../fiscal/xlsx.js';
import { landingModulo, demonstrativo, contar, evento, cardConsertar } from './modulo.js';
import { viewConsertar, conferenciaPva } from './consertar.js';

const SESS = {}; // trabalho aberto por empresa+competência (some ao recarregar; o rascunho fica no banco)
const regra = (id) => REGRAS.find((r) => r.id === id);

export async function viewContrib({ S, cabecalho }) {
  const emp = S.empresa; const k = emp.id + '|' + S.comp;
  const raiz = h('div');
  const seg = emp.perfil_fiscal?.segmento || 'comercio';
  const desenha = async (el) => raiz.replaceChildren(el);
  const abrirReg = async (reg, { continuar } = {}) => {
    if (reg.status === 'concluida' && !continuar) return desenha(demoDe(reg));
    // retoma: o TXT guardado + as escolhas
    const comp = String(reg.competencia).slice(0, 7);
    const bytes = await S.store.lerArquivo(emp.id, 'contrib', comp).catch(() => null);
    if (!bytes) { toast('O arquivo desta competência não está guardado. Importe o TXT de novo; as escolhas serão reaplicadas.'); SESS[emp.id + '|' + comp] = { reg, P: reg.dados?.P }; return desenha(await telaImportar()); }
    await carregar(bytes, reg.dados?.arquivo || 'efd.txt', { reg, P: reg.dados?.P });
  };
  const demoDe = (reg) => demonstrativo({ emp, comp: String(reg.competencia).slice(0, 7), modulo: 'SPED Contribuições', reg,
    voltar: () => viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)),
    continuar: () => abrirReg(reg, { continuar: true }),
    arquivos: [['TXT original', async () => { const b = await S.store.lerArquivo(emp.id, 'contrib', String(reg.competencia).slice(0, 7)); if (b) baixar(new Blob([b]), reg.dados?.arquivo || 'efd-contribuicoes.txt'); else toast('Arquivo não guardado.'); }],
      ['TXT corrigido', async () => { const b = await S.store.lerArquivo(emp.id, 'contrib', String(reg.competencia).slice(0, 7)); if (!b) return toast('Arquivo não guardado.'); const { texto, enc } = decodificar(b); const sp = lerContrib(texto); const bb = base(sp, {}); const P = reg.dados?.P || opcoesPadrao(sp, bb, emp); const g = gerar(sp, bb, P, seg); baixar(new Blob([codificar(g.linhas.join('\r\n') + '\r\n', enc)]), 'EFD-Contribuicoes-corrigida-' + compBarra(String(reg.competencia).slice(0, 7)).replace('/', '-') + '.txt'); }]] });

  async function telaImportar() {
    const inp = h('input', { type: 'file', accept: '.txt,.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
    const st = h('div', { class: 'small muted', style: { marginTop: '8px' } });
    async function receber(files) {
      const l = [...files]; const txt = l.find((f) => /\.txt$/i.test(f.name)); const outros = l.filter((f) => !/\.txt$/i.test(f.name));
      if (!txt) { st.textContent = 'Inclua o TXT da EFD-Contribuições.'; return; }
      st.replaceChildren(h('div', { class: 'prog' }, h('i', { style: { width: '10%' } })), h('span', null, 'Lendo o arquivo…'));
      const bytes = new Uint8Array(await txt.arrayBuffer());
      let xmls = [];
      if (outros.length) { const bar = st.querySelector('.prog i'); const r = await lerArquivos(outros, (n, t) => { bar.style.width = Math.round(10 + 80 * n / t) + '%'; st.lastChild.textContent = `Lendo XMLs ${n} de ${t}…`; }); xmls = r.notas; }
      await carregar(bytes, txt.name, { ...(SESS[k] || {}), xmls });
    }
    const drop = h('div', { class: 'drop', id: 'cx-drop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); receber(e.dataTransfer.files); } },
      icon('upload', 28), h('b', null, 'Solte aqui o TXT da EFD-Contribuições'), h('span', null, 'Junto, se quiser, os XMLs das notas de saída (NFC-e/NF-e) ou um .zip: com eles o apura separa bebidas frias, monofásicos, alimentos e a taxa de serviço.'), inp);
    const sg = segmento(seg);
    return h('div', { class: 'vin' }, cabecalho('SPED Contribuições', `${compLonga(S.comp)} · ${sg ? sg.nome : 'segmento não informado'} · confere, propõe e você decide`), drop, st,
      !emp.perfil_fiscal?.segmento ? h('div', { class: 'msg warn slim', style: { marginTop: '14px' } }, 'Informe o segmento da empresa no Perfil da empresa para o apura aplicar as regras certas do manual.') : null);
  }

  async function carregar(bytes, nome, { reg, P: P0, xmls = [] } = {}) {
    let sp, b; const { texto, enc } = decodificar(bytes);
    try { sp = lerContrib(texto); } catch (e) { toast(e.message); return; }
    if (sp.cnpj && emp.cnpj && sp.cnpj.slice(0, 8) !== String(emp.cnpj).replace(/\D/g, '').slice(0, 8)) toast('Atenção: o CNPJ do arquivo é de outra empresa.');
    const xml = xmls.length ? baseDeXmls(xmls, seg) : (reg?.dados?.xml || null);
    b = base(sp, { xml });
    const an = analisar(sp, b, emp, seg);
    const P = { ...an.P, ...(P0 || {}), separar: { ...an.P.separar, ...(P0?.separar || {}) }, manual: { ...an.P.manual, ...(P0?.manual || {}) } };
    const comp = sp.comp;
    const F = SESS[emp.id + '|' + comp] = { sp, b, an, P, nome, enc, bytes, reg, xml, comp, status: reg?.status, aplicar: Object.fromEntries(an.achados.filter((a) => a.corrige).map((a) => [a.id, a.grav === 'erro' || a.grav === 'atencao'])), eventos: reg?.resultado?.demo?.eventos || [] };
    if (!reg) F.eventos.push(evento(`EFD-Contribuições importada (${b.docs} documentos de saída)${xml ? ` com ${xmls.length} XMLs` : ''}`, S.perfil?.nome));
    // guarda o TXT (últimas 3 competências) e o rascunho
    S.store.guardarArquivo(emp.id, 'contrib', comp, bytes).catch((e) => toast(e.message));
    await salvarRascunho(F);
    desenha(trabalho(F));
  }

  async function salvarRascunho(F, status) {
    status = status || F.status || 'rascunho'; F.status = status;
    const calc = calcular(F.sp, F.b, F.P, seg);
    const demo = demoInfo(F, calc);
    try {
      const r = await S.store.salvarApuracao({ id: F.reg?.id, empresa_id: emp.id, competencia: F.comp + '-01', modo: 'manual', status,
        dados: { modulo: 'contrib', arquivo: F.nome, P: F.P, xml: F.xml ? { porClasse: F.xml.porClasse, taxa: F.xml.taxa, notasTaxa: F.xml.notasTaxa } : null },
        resultado: { contrib: resumoDe(F.sp, F.b, calc), demo, receita: calc.receita, total: calc.total } });
      F.reg = { ...(F.reg || {}), id: r.id, status, competencia: F.comp + '-01', resultado: { demo }, dados: { P: F.P } };
    } catch (e) { void e; }
  }
  function demoInfo(F, calc) {
    const kpis = [{ rotulo: 'PIS + COFINS do mês', valor: calc.total, destaque: true }, { rotulo: 'Antes (declarado)', valor: F.b.pisDecl + F.b.cofDecl }, { rotulo: 'Receita tributada', valor: calc.tributavel }, { rotulo: 'ICMS fora da base', valor: calc.icmsExcl }];
    const antesDepois = [{ rotulo: 'PIS (M210)', antes: F.b.pisDecl, depois: calc.pisTotal }, { rotulo: 'COFINS (M610)', antes: F.b.cofDecl, depois: calc.cofTotal }];
    for (const [cl, val] of Object.entries(calc.classes)) antesDepois.push({ rotulo: NCM_PC[cl].nome.split(' (')[0] + ` · CST ${NCM_PC[cl].cst}`, antes: 'não separadas', depois: val, tipo: 'moeda' });
    if (calc.taxa) antesDepois.push({ rotulo: 'Taxa de serviço / gorjeta', antes: 'na receita', depois: calc.taxa });
    const itens = [{ rotulo: 'Tributada (CST 01)', valor: calc.tributavel - calc.icmsExcl }, ...Object.entries(calc.classes).map(([cl, val]) => ({ rotulo: NCM_PC[cl].nome.split(' (')[0], valor: val })), { rotulo: 'ICMS excluído', valor: calc.icmsExcl, cor: '#B5C0D0' }, ...(calc.taxa ? [{ rotulo: 'Taxa de serviço', valor: calc.taxa, cor: '#E0A12B' }] : [])];
    const decisoes = [];
    decisoes.push({ texto: F.P.modo === 'consolidado' ? 'Escrituração consolidada (F550), regime de competência' : 'Escrituração detalhada (documentos corrigidos)', base: 'Guia Prático da EFD-Contribuições' });
    decisoes.push({ texto: { destacado: 'ICMS destacado excluído da base', efetivo: 'Só o ICMS efetivo (carga de 2,4%) excluído da base', nenhum: 'ICMS mantido na base' }[F.P.icms], base: regra('comercio.tema69')?.base });
    if (calc.taxa) decisoes.push({ texto: `Taxa de serviço de ${brl(calc.taxa)} fora da receita`, base: regra('restaurante.taxa_servico')?.base });
    if (F.P.lc224) decisoes.push({ texto: 'Redução linear aplicada sobre alíquota zero/monofásico', base: 'LC 224/2025' });
    return { titulo: 'SPED Contribuições', kpis, antesDepois, grafico: { titulo: 'Para onde foi a receita', itens }, eventos: F.eventos, decisoes };
  }

  function trabalho(F) {
    const { sp, b, an } = F;
    const kAntes = h('strong'), kDepois = h('strong'), kDif = h('span', { class: 'pill' });
    const tabAD = h('tbody');
    const atualizar = (animar) => {
      const calc = calcular(sp, b, F.P, seg);
      if (animar) contar(kDepois, calc.total); else kDepois.textContent = brl(calc.total);
      kAntes.textContent = brl(b.pisDecl + b.cofDecl);
      const dif = calc.total - (b.pisDecl + b.cofDecl); kDif.textContent = (dif >= 0 ? '+ ' : '− ') + brl(Math.abs(dif)); kDif.className = 'pill ' + (dif > 0 ? 'amber' : 'green');
      const linhas = [['Receita bruta', b.receita, calc.receitaBruta], ['Taxa de serviço fora', 0, calc.taxa], ['Sai da base (CST 04/06)', 0, calc.fora], ['ICMS excluído', 0, calc.icmsExcl], ['Base de cálculo', null, calc.bc], ['PIS (M210)', b.pisDecl, calc.pisTotal], ['COFINS (M610)', b.cofDecl, calc.cofTotal]];
      tabAD.replaceChildren(...linhas.map(([r, a, d]) => h('tr', null, h('td', null, r), h('td', { class: 'ant' }, a === null ? '—' : brl(a)), h('td', { class: 'seta' }, '→'), h('td', { class: 'dep' }, brl(d)))));
      clearTimeout(F.t); F.t = setTimeout(() => salvarRascunho(F), 600);
    };
    const porque = (id) => { const r = regra(id); if (!r) return null; const box = h('div', { class: 'why hide' }, h('b', null, r.titulo), h('p', null, r.texto), h('small', null, 'Base legal: ' + r.base)); return [h('button', { class: 'lnk', type: 'button', onclick: () => box.classList.toggle('hide') }, 'Por quê?'), box]; };
    const radio = (nome, valor, rotulo, sub, val) => h('label', { class: 'op' + (F.P[nome] === valor ? ' on' : '') }, h('input', { type: 'radio', name: 'cx-' + nome, checked: F.P[nome] === valor, onchange: (e) => { F.P[nome] = valor; e.target.closest('.ops').querySelectorAll('.op').forEach((o) => o.classList.toggle('on', o.contains(e.target))); F.eventos.push(evento(`Escolheu: ${rotulo}`, S.perfil?.nome)); atualizar(true); } }), h('div', null, h('b', null, rotulo), sub ? h('small', null, sub) : null), val !== undefined ? h('span', { class: 'vv2' }, brl(val)) : null);
    const simular = (patch) => calcular(sp, b, { ...F.P, ...patch }, seg).total;
    const escolhas = (a) => {
      if (a.escolha === 'icms') return h('div', { class: 'ops' }, radio('icms', 'destacado', 'Excluir o ICMS destacado nas notas', 'STF, Tema 69', simular({ icms: 'destacado' })), F.P.beneficio24 ? radio('icms', 'efetivo', 'Excluir só o ICMS efetivo (carga de 2,4%)', 'Interpretação conservadora no benefício', simular({ icms: 'efetivo' })) : null, radio('icms', 'nenhum', 'Não excluir', 'Mantém o ICMS na base', simular({ icms: 'nenhum' })));
      if (a.escolha === 'taxa') return h('div', { class: 'ops' }, radio('taxa', 'excluir', 'Tirar da receita', 'Repassada aos empregados', simular({ taxa: 'excluir' })), radio('taxa', 'manter', 'Manter na receita', null, simular({ taxa: 'manter' })));
      if (a.id === 'sem_xml') return h('div', { class: 'manual' }, ...Object.entries(NCM_PC).map(([cl, d]) => h('label', null, h('span', null, d.nome), h('input', { class: 'input', inputmode: 'decimal', placeholder: '0,00', value: F.P.manual[cl] ? (F.P.manual[cl] / 100).toFixed(2).replace('.', ',') : '', onchange: (e) => { F.P.manual[cl] = Math.round(Number(e.target.value.replace(/\./g, '').replace(',', '.')) * 100) || 0; atualizar(true); } }))));
      return null;
    };
    const lista = an.achados.map((a, i) => {
      const chk = a.corrige ? h('input', { type: 'checkbox', checked: F.aplicar[a.id] !== false, onchange: (e) => { F.aplicar[a.id] = e.target.checked; if (a.id.startsWith('classe_')) F.P.separar[a.id.slice(7)] = e.target.checked; if (a.id === 'taxa_servico') F.P.taxa = e.target.checked ? 'excluir' : 'manter'; if (a.id === 'icms_base') F.P.icms = e.target.checked ? (F.P.icms === 'nenhum' ? 'destacado' : F.P.icms) : 'nenhum'; atualizar(true); } }) : h('span', { class: 'nochk', title: 'Corrigir na origem' }, '—');
      return h('div', { class: 'cxa ' + a.grav, style: { animationDelay: (i * 50) + 'ms' } },
        h('div', { class: 'cxh' }, chk, h('span', { class: 'sev ' + ({ erro: 'sa', atencao: 'sm', sugestao: 'sb' }[a.grav] || 'sb') }, { erro: 'Erro', atencao: 'Atenção', sugestao: 'Sugestão' }[a.grav]),
          h('div', { class: 'cxt' }, h('b', null, a.titulo), h('small', null, a.detalhe)), a.impacto ? h('span', { class: 'imp' }, (a.impacto > 0 ? '' : '− ') + brl(Math.abs(a.impacto))) : null,
          !a.corrige && a.grav !== 'sugestao' ? h('span', { class: 'pill' }, 'Corrigir na origem') : null),
        h('div', { class: 'cxb' }, escolhas(a), ...(a.regra ? porque(a.regra) || [] : [])));
    });
    const modo = sp.cumulativo ? h('div', { class: 'card cxmodo' }, h('b', null, 'Forma de escriturar'), h('div', { class: 'ops' }, radio('modo', 'consolidado', 'Consolidado (F550)', 'Uma linha por CST; separa bebidas e monofásicos. Recomendado no Presumido.'), radio('modo', 'detalhado', 'Detalhado (corrige cada documento)', 'Mantém as notas; não separa por produto.'))) : null;
    const lc = h('label', { class: 'card cxlc' }, h('input', { type: 'checkbox', checked: !!F.P.lc224, onchange: (e) => { F.P.lc224 = e.target.checked; atualizar(true); } }), h('div', null, h('b', null, 'Redução linear da LC 224/2025'), h('small', null, 'Cobra 10% das alíquotas cheias sobre o que tem alíquota zero ou monofásico (M220/M620). Conferir se o seu incentivo está sujeito.')), ...(porque('comercio.lc224') || []));
    const btnGerar = h('button', { class: 'btn primary', id: 'cx-gerar', onclick: async () => {
      const g = gerar(sp, b, F.P, seg);
      const txtG = g.linhas.join('\r\n') + '\r\n'; const nomeG = 'EFD-Contribuicoes-corrigida-' + compBarra(F.comp).replace('/', '-') + '.txt';
      // 1.9.0: conferência do PVA antes de concluir
      const dec = await conferenciaPva({ texto: txtG, tipo: 'contrib', emp });
      if (dec === 'cancelar') return;
      if (dec === 'consertar') {
        F.eventos.push(evento('TXT corrigido gerado (enviado para Consertar erros)', S.perfil?.nome)); await salvarRascunho(F, 'concluida');
        desenha(await viewConsertar({ S, cabecalho, tipo: 'contrib', voltar: () => { viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); }, inicial: { bytes: codificar(txtG, F.enc), nome: nomeG, aviso: 'Este é o TXT que você acabou de gerar no SPED Contribuições. Junte o PDF de erros do PVA, se tiver, e clique em Analisar os erros.' } }));
        return;
      }
      baixar(new Blob([codificar(txtG, F.enc)]), nomeG);
      F.eventos.push(evento('TXT corrigido gerado', S.perfil?.nome));
      await salvarRascunho(F, 'concluida');
      S.store.registrar(emp.id, 'contrib', 'EFD-Contribuições corrigida', { texto: `PIS+COFINS ${brl(b.pisDecl + b.cofDecl)} → ${brl(g.calc.total)}` }).catch(() => {});
      toast('TXT corrigido gerado. Valide no PVA antes de transmitir.');
    } }, 'Gerar TXT corrigido');
    const pg = h('div', { class: 'vin' },
      cabecalho('SPED Contribuições', `${compLonga(F.comp)} · ${sp.nome} · ${sp.cumulativo ? 'cumulativo (Presumido)' : 'não cumulativo (Real)'} · ${b.docs} documentos`, [h('button', { class: 'btn ghost sm', onclick: () => { delete SESS[emp.id + '|' + F.comp]; viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); } }, '← Competências'), h('button', { class: 'btn ghost sm', onclick: async () => { delete SESS[emp.id + '|' + F.comp]; desenha(await telaImportar()); } }, 'Recomeçar')]),
      h('div', { class: 'cxkpis' }, h('div', { class: 'kpi2' }, h('small', null, 'Antes (declarado)'), kAntes), h('div', { class: 'kpi2 big' }, h('small', null, 'Depois (com o que você marcou)'), kDepois, kDif), h('div', { class: 'kpi2' }, h('small', null, 'Erros e avisos'), h('strong', null, String(an.achados.filter((a) => a.grav !== 'sugestao').length)))),
      h('div', { class: 'cxwrap' }, h('div', { class: 'cxl' }, ...lista, modo, lc),
        h('div', { class: 'cxr' }, h('div', { class: 'card sticky' }, h('b', null, 'Antes × depois'), h('table', { class: 'dad' }, tabAD), h('div', { class: 'small muted', style: { margin: '10px 0' } }, 'O TXT corrigido refaz o bloco M (e o F, no consolidado) e reconta os registros. Valide no PVA antes de transmitir.'), btnGerar))));
    atualizar(true);
    return pg;
  }

  const aberto = SESS[k]?.sp && SESS[k].status !== 'concluida' ? SESS[k] : null;
  if (aberto) desenha(trabalho(aberto));
  else desenha(await landingModulo({ S, modulo: 'contrib', titulo: 'SPED Contribuições', sub: 'PIS e COFINS conferidos e corrigidos, com o porquê de cada ajuste', cabecalho,
    novo: async () => desenha(await telaImportar()), abrir: (reg, o) => abrirReg(reg, o), vazio: 'Nenhuma EFD-Contribuições conferida ainda.',
    cardsExtra: [cardConsertar(async () => desenha(await viewConsertar({ S, cabecalho, tipo: 'contrib', voltar: () => { viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); } })))] }));
  return raiz;
}
