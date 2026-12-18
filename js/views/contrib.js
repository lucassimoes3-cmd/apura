// apura. — SPED Contribuições: confere, propõe com o porquê, você marca e ele gera o TXT corrigido.
// Vale para todos os segmentos (regras da Biblioteca fiscal) e para Real e Presumido.
import { h, icon, toast, compLonga, compBarra } from '../ui.js';
import { lerArquivos } from '../fiscal/leitura.js';
import { guiasContrib } from '../fiscal/contrib.js';
import { perguntarRecorrente, marcarVinculadas } from '../recorrente.js';
import { decodificar, codificar, lerContrib, base, baseDeXmls, lerFiscalResumo, esqueletoContrib, analisar, calcular, opcoesPadrao, gerar, resumoDe, brl } from '../fiscal/contrib.js';
import { REGRAS, NCM_PC, segmento } from '../fiscal/biblioteca.js';
import { baixar } from '../fiscal/xlsx.js';
import { landingModulo, demonstrativo, contar, evento, cardConsertar, excluirCompetencia } from './modulo.js';
import { viewConsertar, conferenciaPva } from './consertar.js';

const SESS = {};
const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const copiar = (v) => { try { navigator.clipboard.writeText(v); toast('Copiado: ' + v); } catch { toast(v); } };
// guias do PIS/COFINS: código, valor, período e vencimento, com o passo a passo para emitir
function cartaoGuias(guias, comp) {
  if (!guias?.length) return h('div', { class: 'card cxguias' }, h('b', null, 'Guias a pagar'), h('div', { class: 'small muted', style: { marginTop: '6px' } }, 'Sem PIS/COFINS a recolher nesta competência.'));
  const per = comp ? comp.split('-').reverse().join('/') : '';
  return h('div', { class: 'card cxguias', id: 'cx-guias' }, h('b', null, 'Guias a pagar (DARF)'),
    ...guias.map((g) => h('div', { class: 'cxg' },
      h('div', { class: 'cxgc' }, h('span', { class: 'cod' }, g.receita), h('div', null, h('b', null, g.nome), h('small', null, `Período ${per} · vence ${dataBR(g.venc)}`))),
      h('div', { class: 'cxgv' }, h('b', { class: 'num' }, brl(g.valor)), h('button', { class: 'lnk', type: 'button', onclick: () => copiar((g.valor / 100).toFixed(2).replace('.', ',')) }, 'copiar valor')))),
    h('div', { class: 'cxgtot' }, h('span', null, 'Total'), h('b', { class: 'num' }, brl(guias.reduce((t, g) => t + g.valor, 0)))),
    h('ol', { class: 'cxpassos' },
      h('li', null, 'Na DCTFWeb, abra o MIT (Módulo de Inclusão de Tributos) e informe o PIS e a COFINS do período com os códigos acima.'),
      h('li', null, 'Transmita a DCTFWeb do mês.'),
      h('li', null, `Emita o DARF pela própria DCTFWeb e pague até ${dataBR(guias[0].venc)} (dia 25; se não for dia útil, antecipa).`)));
}
// SPED Fiscal tem o bloco E (E001); a EFD-Contribuições tem o 0110 e os blocos M/F
const ehFiscal = (bb) => { const t = decodificar(bb).texto; return /(^|\n)\|E001\|/.test(t) && !/(^|\n)\|0110\|/.test(t); }; // trabalho aberto por empresa+competência (some ao recarregar; o rascunho fica no banco)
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
    const gerado = !!reg.dados?.gerado; const bytes = await S.store.lerArquivo(emp.id, gerado ? 'contrib_gerado' : 'contrib', comp).catch(() => null);
    if (!bytes) { toast('O arquivo desta competência não está disponível. Importe o TXT novamente; as escolhas serão reaplicadas.'); SESS[emp.id + '|' + comp] = { reg, P: reg.dados?.P }; return desenha(await telaImportar()); }
    await carregar(bytes, reg.dados?.arquivo || 'efd.txt', { reg, P: reg.dados?.P, gerado });
  };
  const demoDe = (reg) => demonstrativo({ emp, comp: String(reg.competencia).slice(0, 7), modulo: 'SPED Contribuições', reg, extra: [cartaoGuias(reg.resultado?.guias || [], String(reg.competencia).slice(0, 7))],
    voltar: () => viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)),
    continuar: () => abrirReg(reg, { continuar: true }),
    excluir: () => excluirCompetencia({ S, emp, comp: String(reg.competencia).slice(0, 7), chave: 'contrib', nome: 'SPED Contribuições', limpar: () => { delete SESS[emp.id + '|' + String(reg.competencia).slice(0, 7)]; }, depois: () => viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)) }),
    arquivos: reg.dados?.gerado ? [['TXT gerado', async () => { const b = await S.store.lerArquivo(emp.id, 'contrib_gerado', String(reg.competencia).slice(0, 7)); if (!b) return toast('Arquivo não guardado.'); const { texto, enc } = decodificar(b); const sp = lerContrib(texto); const bb = base(sp, { xml: reg.dados?.xml || null, fiscal: reg.dados?.fiscal || null, seg, gerado: true }); const P = reg.dados?.P || opcoesPadrao(sp, bb, emp); const g = gerar(sp, bb, P, seg); baixar(new Blob([codificar(g.linhas.join('\r\n') + '\r\n', enc)]), 'EFD-Contribuicoes-' + String(reg.competencia).slice(0, 7) + '.txt'); }]] : [['TXT original', async () => { const b = await S.store.lerArquivo(emp.id, 'contrib', String(reg.competencia).slice(0, 7)); if (b) baixar(new Blob([b]), reg.dados?.arquivo || 'efd-contribuicoes.txt'); else toast('Arquivo não guardado.'); }],
      ['TXT corrigido', async () => { const b = await S.store.lerArquivo(emp.id, 'contrib', String(reg.competencia).slice(0, 7)); if (!b) return toast('Arquivo não guardado.'); const { texto, enc } = decodificar(b); const sp = lerContrib(texto); const bb = base(sp, { xml: reg.dados?.xml || null, fiscal: reg.dados?.fiscal || null, seg }); const P = reg.dados?.P || opcoesPadrao(sp, bb, emp); const g = gerar(sp, bb, P, seg); baixar(new Blob([codificar(g.linhas.join('\r\n') + '\r\n', enc)]), 'EFD-Contribuicoes-corrigida-' + compBarra(String(reg.competencia).slice(0, 7)).replace('/', '-') + '.txt'); }]] });

  async function telaImportar() {
    const inp = h('input', { type: 'file', accept: '.txt,.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
    const st = h('div', { class: 'small muted', style: { marginTop: '8px' } });
    async function receber(files) {
      const l = [...files]; const txts = l.filter((f) => /\.txt$/i.test(f.name)); const outros = l.filter((f) => !/\.txt$/i.test(f.name));
      // separa a EFD-Contribuições do SPED Fiscal pelo conteúdo
      let txt = null, bytes = null, fiscalBytes = null;
      for (const f of txts) { const bb = new Uint8Array(await f.arrayBuffer()); if (ehFiscal(bb)) fiscalBytes = bb; else { txt = f; bytes = bb; } }
      if (!txt) { st.textContent = 'Inclua o TXT da EFD-Contribuições (o SPED Fiscal e os XMLs são opcionais).'; return; }
      st.replaceChildren(h('div', { class: 'prog' }, h('i', { style: { width: '10%' } })), h('span', null, 'Lendo o arquivo…'));
      let xmls = [];
      if (outros.length) { const bar = st.querySelector('.prog i'); const r = await lerArquivos(outros, (n, t) => { bar.style.width = Math.round(10 + 80 * n / t) + '%'; st.lastChild.textContent = `Lendo XMLs ${n} de ${t}…`; }); xmls = r.notas; }
      await carregar(bytes, txt.name, { ...(SESS[k] || {}), xmls, fiscalBytes });
    }
    const drop = h('div', { class: 'drop', id: 'cx-drop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); receber(e.dataTransfer.files); } },
      icon('upload', 28), h('b', null, 'Solte aqui o TXT da EFD-Contribuições'), h('span', null, 'Junto, se tiver: o SPED Fiscal do mês (ICMS a excluir da base) e os XMLs das notas de saída (NFC-e/NF-e) ou um .zip — com eles o apura. separa bebidas frias, monofásicos e a taxa de serviço item a item, e deixa o arquivo pronto.'), inp);
    const sg = segmento(seg);
    return h('div', { class: 'vin' }, cabecalho('SPED Contribuições', `${compLonga(S.comp)} · ${sg ? sg.nome : 'segmento não informado'} · confere, propõe e você decide`), drop, st,
      !emp.perfil_fiscal?.segmento ? h('div', { class: 'msg warn slim', style: { marginTop: '14px' } }, 'Informe o segmento da empresa em Cadastro › Perfil da empresa para o apura aplicar as regras certas do manual.') : null);
  }

  async function carregar(bytes, nome, { reg, P: P0, xmls = [], fiscalBytes = null, fiscal: fiscal0 = null, xml: xml0 = null, gerado = false } = {}) {
    let sp, b; const { texto, enc } = decodificar(bytes);
    try { sp = lerContrib(texto); } catch (e) { toast(e.message); return; }
    if (sp.cnpj && emp.cnpj && sp.cnpj.slice(0, 8) !== String(emp.cnpj).replace(/\D/g, '').slice(0, 8)) toast('Atenção: o CNPJ do arquivo é de outra empresa.');
    const xml = xmls.length ? baseDeXmls(xmls, seg) : (xml0 || reg?.dados?.xml || null);
    let fiscal = fiscal0 || reg?.dados?.fiscal || null;
    if (fiscalBytes) {
      try { fiscal = lerFiscalResumo(decodificar(fiscalBytes).texto); } catch (e) { toast(e.message); }
      if (fiscal && sp.cnpj && fiscal.cnpj && fiscal.cnpj.slice(0, 8) !== sp.cnpj.slice(0, 8)) { toast('O SPED Fiscal é de outra empresa: não foi usado.'); fiscal = null; }
      else if (fiscal && fiscal.fim && sp.fim && fiscal.fim !== sp.fim) { toast('O SPED Fiscal é de outra competência: não foi usado.'); fiscal = null; }
    }
    b = base(sp, { xml, fiscal, seg, gerado });
    const an = analisar(sp, b, emp, seg);
    const P = { ...an.P, ...(P0 || {}), separar: { ...an.P.separar, ...(P0?.separar || {}) }, manual: { ...an.P.manual, ...(P0?.manual || {}) } };
    const comp = sp.comp;
    const F = SESS[emp.id + '|' + comp] = { sp, b, an, P, nome, enc, bytes, reg, xml, fiscal, comp, gerado, status: reg?.status, aplicar: Object.fromEntries(an.achados.filter((a) => a.corrige).map((a) => [a.id, a.grav === 'erro' || a.grav === 'atencao'])), eventos: reg?.resultado?.demo?.eventos || [] };
    if (gerado && !reg) F.eventos.push(evento(`EFD-Contribuições montada a partir do SPED Fiscal (${fiscal?.docs || 0} documentos de saída)${xmls.length ? ` com ${xmls.length} XMLs` : ''}`, S.perfil?.nome));
    else if (!reg || xmls.length || fiscalBytes) F.eventos.push(evento(`EFD-Contribuições importada (${!b.docs && sp.f550.length ? `${sp.f550.length} linha(s) do F550 · receita ${brl(b.receita)}` : `${b.docs} documentos de saída`})${xmls.length ? ` com ${xmls.length} XMLs` : ''}${fiscalBytes && fiscal ? ' e o SPED Fiscal' : ''}`, S.perfil?.nome));
    // guarda o TXT (últimas 3 competências) e o rascunho
    S.store.guardarArquivo(emp.id, gerado ? 'contrib_gerado' : 'contrib', comp, bytes).catch((e) => toast(e.message));
    await salvarRascunho(F);
    desenha(trabalho(F));
  }

  async function salvarRascunho(F, status) {
    status = status || F.status || 'rascunho'; F.status = status;
    const calc = calcular(F.sp, F.b, F.P, seg);
    const demo = demoInfo(F, calc);
    try {
      const r = await S.store.salvarApuracao({ id: F.reg?.id, empresa_id: emp.id, competencia: F.comp + '-01', modo: 'manual', status,
        dados: { modulo: 'contrib', gerado: !!F.gerado, arquivo: F.nome, P: F.P, xml: F.xml ? { porClasse: F.xml.porClasse, porClasseCfop: F.xml.porClasseCfop, taxa: F.xml.taxa, notasTaxa: F.xml.notasTaxa, total: F.xml.total, bruto: F.xml.bruto, notas: F.xml.notas, canceladas: F.xml.canceladas, ncmAjustes: (F.xml.ncmAjustes || []).slice(0, 30) } : null, fiscal: F.fiscal || null },
        resultado: { contrib: resumoDe(F.sp, F.b, calc), demo, receita: calc.receita, total: calc.total, guias: guiasContrib(F.sp, F.b, calc) } });
      F.reg = { ...(F.reg || {}), id: r.id, status, competencia: F.comp + '-01', resultado: { demo, guias: guiasContrib(F.sp, F.b, calc) }, dados: { P: F.P, gerado: !!F.gerado, arquivo: F.nome, xml: F.xml || null, fiscal: F.fiscal || null } };
    } catch (e) { void e; }
  }
  function demoInfo(F, calc) {
    const kpis = [{ rotulo: 'PIS + COFINS do mês', valor: calc.total, destaque: true }, F.gerado ? { rotulo: 'Receita das saídas', valor: calc.receitaBruta } : { rotulo: 'Antes (declarado)', valor: F.b.pisDecl + F.b.cofDecl }, { rotulo: 'Receita tributada', valor: calc.tributavel }, { rotulo: 'ICMS fora da base', valor: calc.icmsExcl }];
    const antesDepois = F.gerado ? [{ rotulo: 'Base de cálculo', antes: calc.receitaBruta, depois: calc.bc }] : [{ rotulo: 'PIS (M210)', antes: F.b.pisDecl, depois: calc.pisTotal }, { rotulo: 'COFINS (M610)', antes: F.b.cofDecl, depois: calc.cofTotal }];
    for (const [cl, val] of Object.entries(calc.classes)) antesDepois.push({ rotulo: NCM_PC[cl].nome.split(' (')[0] + ` · CST ${NCM_PC[cl].cst}`, antes: F.gerado ? 'na receita' : 'não separadas', depois: val, tipo: 'moeda' });
    if (calc.taxa) antesDepois.push({ rotulo: 'Taxa de serviço / gorjeta', antes: 'na receita', depois: calc.taxa });
    const itens = [{ rotulo: 'Tributada (CST 01)', valor: calc.tributavel - calc.icmsExcl }, ...Object.entries(calc.classes).map(([cl, val]) => ({ rotulo: NCM_PC[cl].nome.split(' (')[0], valor: val })), { rotulo: 'ICMS excluído', valor: calc.icmsExcl, cor: '#B5C0D0' }, ...(calc.taxa ? [{ rotulo: 'Taxa de serviço', valor: calc.taxa, cor: '#E0A12B' }] : [])];
    const decisoes = [];
    if (F.gerado) decisoes.push({ texto: 'EFD-Contribuições montada pelo apura. a partir do SPED Fiscal', base: 'Receita das saídas (C190) e ICMS a recolher (E110/E116)' });
    decisoes.push({ texto: F.P.tratado ? 'Arquivo já tratado: mantido consolidado no F550, como veio' : (F.sp.cumulativo && (F.P.modo === 'consolidado' || (F.sp.f550.length && !F.sp.docs.length))) ? 'Escrituração consolidada (F550), regime de competência' : 'Escrituração detalhada (documentos corrigidos)', base: 'Guia Prático da EFD-Contribuições' });
    decisoes.push({ texto: { destacado: 'ICMS destacado excluído da base', efetivo: 'Só o ICMS efetivo (carga de 2,4%) excluído da base', recolher: `ICMS a recolher do SPED Fiscal (${brl(calc.icmsExcl)}) excluído da base`, informado: `ICMS informado (${brl(calc.icmsExcl)}) excluído da base`, nenhum: 'ICMS mantido na base' }[F.P.icms], base: regra('comercio.tema69')?.base });
    if (F.P.fonteXml) decisoes.push({ texto: `Receita apurada pelos XMLs das notas de saída (${F.xml?.notas || ''} notas)`, base: 'Itens de cada NFC-e/NF-e: NCM, CFOP e descrição' });
    if (calc.taxa) decisoes.push({ texto: `Taxa de serviço de ${brl(calc.taxa)} fora da receita`, base: regra('restaurante.taxa_servico')?.base });
    if (F.P.lc224) decisoes.push({ texto: 'Redução linear aplicada sobre alíquota zero/monofásico', base: 'LC 224/2025' });
    return { titulo: 'SPED Contribuições', kpis, antesDepois, grafico: { titulo: 'Para onde foi a receita', itens }, eventos: F.eventos, decisoes };
  }

  // anexa o SPED Fiscal e/ou os XMLs depois de importar a EFD-Contribuições
  function anexar(F) {
    const inp = h('input', { type: 'file', accept: '.txt,.xml,.zip', multiple: true, style: { display: 'none' }, onchange: async (e) => {
      const l = [...e.target.files]; let fiscalBytes = null; const outros = l.filter((f) => !/\.txt$/i.test(f.name));
      for (const f of l.filter((x) => /\.txt$/i.test(x.name))) { const bb = new Uint8Array(await f.arrayBuffer()); if (ehFiscal(bb)) fiscalBytes = bb; }
      let xmls = [];
      if (outros.length) { toast(`Lendo ${outros.length} arquivo(s)…`); xmls = (await lerArquivos(outros, () => {})).notas; }
      if (!fiscalBytes && !xmls.length) { toast('Nenhum SPED Fiscal ou XML reconhecido.'); return; }
      await carregar(F.bytes, F.nome, { reg: F.reg, xmls, fiscalBytes, fiscal: F.fiscal, xml: xmls.length ? null : F.xml, gerado: F.gerado });
      toast(`${fiscalBytes ? 'SPED Fiscal' : ''}${fiscalBytes && xmls.length ? ' e ' : ''}${xmls.length ? xmls.length + ' XMLs' : ''} incluído(s) no cálculo.`);
    } });
    const falta = [!F.fiscal && !F.gerado ? 'SPED Fiscal' : null, !F.xml ? 'XMLs' : null].filter(Boolean);
    return h('button', { class: 'btn ghost sm', id: 'cx-anexar', title: 'Incluir o SPED Fiscal do mês e/ou os XMLs das notas de saída', onclick: () => inp.click() }, inp, falta.length ? '+ ' + falta.join(' e ') : '+ Anexar arquivos');
  }
  // guias do PIS/COFINS nas Pendências/Resumo da empresa (uma por código na competência) e atividade recorrente
  async function lancarGuias(F, calc) {
    try {
      const quero = guiasContrib(F.sp, F.b, calc); const comp = F.comp + '-01';
      const atuais = (await S.store.guias(emp.id)).filter((g) => g.modulo === 'contrib' && g.competencia === comp);
      for (const g of atuais) if (!quero.some((q) => q.receita === g.receita) && g.status !== 'concluida') await S.store.excluirGuia(g.id);
      for (const q of quero) { const g = atuais.find((x) => x.receita === q.receita);
        await S.store.salvarGuia({ id: g?.id, empresa_id: emp.id, modulo: 'contrib', receita: q.receita, receita_descricao: `DARF ${q.receita} · ${q.nome}`, competencia: comp, numero: '', vencimento: q.venc, valor_cobrado: 0, valor_calculado: q.valor / 100, valor_contestavel: 0, status: g?.status === 'concluida' ? 'concluida' : 'pendente' }); }
      if (quero.length) {
        await marcarVinculadas({ store: S.store, S, emp, modulo: 'contrib', receitas: quero.map((q) => q.receita) }).catch(() => {});
        await perguntarRecorrente({ store: S.store, S, emp, modulo: 'contrib', itens: quero.map((q) => ({ receita: q.receita, titulo: `DARF ${q.receita} – ${q.nome}`, venc: q.venc, dia: 25 })) });
      }
    } catch (e) { toast('Guias não lançadas: ' + e.message); }
  }
  function trabalho(F) {
    const { sp, b, an } = F;
    const kAntes = h('strong'), kDepois = h('strong'), kDif = h('span', { class: 'pill' });
    const tabAD = h('tbody'); const boxGuias = h('div');
    const atualizar = (animar) => {
      const calc = calcular(sp, b, F.P, seg);
      if (animar) contar(kDepois, calc.total); else kDepois.textContent = brl(calc.total);
      kAntes.textContent = brl(F.gerado ? calc.receitaBruta : b.pisDecl + b.cofDecl);
      const dif = calc.total - (b.pisDecl + b.cofDecl); kDif.textContent = F.gerado ? `PIS ${brl(calc.pisTotal)} · COFINS ${brl(calc.cofTotal)}` : (dif >= 0 ? '+ ' : '− ') + brl(Math.abs(dif)); kDif.className = 'pill ' + (F.gerado ? '' : dif > 0 ? 'amber' : 'green');
      const linhas = F.gerado ? [['Receita das saídas', null, calc.receitaBruta], ['Taxa de serviço fora', null, calc.taxa], ['Sai da base (CST 04/06)', null, calc.fora], ['ICMS excluído', null, calc.icmsExcl], ['Base de cálculo', null, calc.bc], ['PIS (M210)', null, calc.pisTotal], ['COFINS (M610)', null, calc.cofTotal]] : [['Receita bruta', b.receita, calc.receitaBruta], ['Taxa de serviço fora', 0, calc.taxa], ['Sai da base (CST 04/06)', 0, calc.fora], ['ICMS excluído', 0, calc.icmsExcl], ['Base de cálculo', null, calc.bc], ['PIS (M210)', b.pisDecl, calc.pisTotal], ['COFINS (M610)', b.cofDecl, calc.cofTotal]];
      tabAD.replaceChildren(...linhas.map(([r, a, d]) => h('tr', null, h('td', null, r), h('td', { class: 'ant' }, a === null ? '—' : brl(a)), h('td', { class: 'seta' }, '→'), h('td', { class: 'dep' }, brl(d)))));
      boxGuias.replaceChildren(cartaoGuias(guiasContrib(sp, b, calc), F.comp));
      clearTimeout(F.t); F.t = setTimeout(() => salvarRascunho(F), 600);
    };
    const porque = (id) => { const r = regra(id); if (!r) return null; const box = h('div', { class: 'why hide' }, h('b', null, r.titulo), h('p', null, r.texto), h('small', null, 'Base legal: ' + r.base)); return [h('button', { class: 'lnk', type: 'button', onclick: () => box.classList.toggle('hide') }, 'Por quê?'), box]; };
    const radio = (nome, valor, rotulo, sub, val) => h('label', { class: 'op' + (F.P[nome] === valor ? ' on' : '') }, h('input', { type: 'radio', name: 'cx-' + nome, checked: F.P[nome] === valor, onchange: (e) => { F.P[nome] = valor; if (nome === 'icms' && valor === 'recolher' && b.fiscal) { F.P.icmsValor = b.fiscal.icmsRecolher; const iv = document.getElementById('cx-icmsval'); if (iv) iv.value = (F.P.icmsValor / 100).toFixed(2).replace('.', ','); } e.target.closest('.ops').querySelectorAll('.op').forEach((o) => o.classList.toggle('on', o.contains(e.target))); F.eventos.push(evento(`Escolheu: ${rotulo}`, S.perfil?.nome)); atualizar(true); } }), h('div', null, h('b', null, rotulo), sub ? h('small', null, sub) : null), val !== undefined ? h('span', { class: 'vv2' }, brl(val)) : null);
    const simular = (patch) => calcular(sp, b, { ...F.P, ...patch }, seg).total;
    const escolhas = (a) => {
      if (a.escolha === 'icms') return h('div', { class: 'ops' }, b.fiscal ? radio('icms', 'recolher', `Excluir o ICMS a recolher do SPED Fiscal (${brl(b.fiscal.icmsRecolher)})`, 'E110/E116 do mês · STF, Tema 69', simular({ icms: 'recolher', icmsValor: b.fiscal.icmsRecolher })) : null,
        radio('icms', 'informado', 'Informar o valor do ICMS a excluir', 'Use quando o tratamento considerou outro valor'),
        h('label', { class: 'cxval' }, h('span', null, 'ICMS a excluir'), h('input', { class: 'input num', id: 'cx-icmsval', inputmode: 'decimal', value: ((F.P.icmsValor || 0) / 100).toFixed(2).replace('.', ','), onchange: (e) => { F.P.icmsValor = Math.round(Number(e.target.value.replace(/\./g, '').replace(',', '.')) * 100) || 0; F.P.icms = (b.fiscal && F.P.icmsValor === b.fiscal.icmsRecolher) ? 'recolher' : 'informado'; e.target.closest('.ops')?.querySelectorAll('label.op').forEach((o) => { const on = F.P.icms === 'recolher' ? /SPED Fiscal/.test(o.textContent) : /^Informar/.test(o.textContent.trim()); o.classList.toggle('on', on); const r = o.querySelector('input'); if (r) r.checked = on; }); F.eventos.push(evento(`ICMS a excluir informado: ${brl(F.P.icmsValor)}`, S.perfil?.nome)); atualizar(true); } })),
        radio('icms', 'destacado', 'Excluir o ICMS destacado nas notas', 'STF, Tema 69', simular({ icms: 'destacado' })), F.P.beneficio24 ? radio('icms', 'efetivo', 'Excluir só o ICMS efetivo (carga de 2,4%)', 'Interpretação conservadora no benefício', simular({ icms: 'efetivo' })) : null, radio('icms', 'nenhum', 'Não excluir', 'Mantém o ICMS na base', simular({ icms: 'nenhum' })));
      if (a.escolha === 'taxaValor') return h('label', { class: 'cxval' }, h('span', null, 'Taxa de serviço a tirar da receita'), h('input', { class: 'input num', id: 'cx-taxaval', inputmode: 'decimal', placeholder: '0,00', value: F.P.taxaValor ? (F.P.taxaValor / 100).toFixed(2).replace('.', ',') : '', onchange: (e) => { F.P.taxaValor = Math.round(Number(e.target.value.replace(/\./g, '').replace(',', '.')) * 100) || 0; F.P.taxa = 'excluir'; atualizar(true); } }));
      if (a.escolha === 'taxa') return h('div', { class: 'ops' }, radio('taxa', 'excluir', 'Tirar da receita', 'Repassada aos empregados', simular({ taxa: 'excluir' })), radio('taxa', 'manter', 'Manter na receita', null, simular({ taxa: 'manter' })));
      if (a.id === 'sem_xml') return h('div', { class: 'manual' }, ...Object.entries(NCM_PC).map(([cl, d]) => h('label', null, h('span', null, d.nome), h('input', { class: 'input', inputmode: 'decimal', placeholder: '0,00', value: F.P.manual[cl] ? (F.P.manual[cl] / 100).toFixed(2).replace('.', ',') : '', onchange: (e) => { F.P.manual[cl] = Math.round(Number(e.target.value.replace(/\./g, '').replace(',', '.')) * 100) || 0; atualizar(true); } }))));
      return null;
    };
    const lista = an.achados.map((a, i) => {
      const chk = a.corrige ? h('input', { type: 'checkbox', checked: F.aplicar[a.id] !== false, onchange: (e) => { F.aplicar[a.id] = e.target.checked; if (a.id.startsWith('classe_')) F.P.separar[a.id.slice(7)] = e.target.checked; if (a.id === 'taxa_servico') F.P.taxa = e.target.checked ? 'excluir' : 'manter'; if (a.id === 'icms_base') F.P.icms = e.target.checked ? (F.P.icms === 'nenhum' ? 'destacado' : F.P.icms) : 'nenhum'; atualizar(true); } }) : h('span', { class: 'nochk', title: 'Corrigir na origem' }, '—');
      return h('div', { class: 'cxa ' + a.grav, style: { animationDelay: (i * 50) + 'ms' } },
        h('div', { class: 'cxh' }, chk, h('span', { class: 'sev ' + ({ erro: 'sa', atencao: 'sm', sugestao: 'sb', ok: 'sok' }[a.grav] || 'sb') }, { erro: 'Erro', atencao: 'Atenção', sugestao: 'Sugestão', ok: 'OK' }[a.grav]),
          h('div', { class: 'cxt' }, h('b', null, a.titulo), h('small', null, a.detalhe)), a.impacto ? h('span', { class: 'imp' }, (a.impacto > 0 ? '' : '− ') + brl(Math.abs(a.impacto))) : null,
          !a.corrige && a.grav !== 'sugestao' && a.grav !== 'ok' && a.grav !== 'atencao' ? h('span', { class: 'pill' }, 'Corrigir na origem') : null),
        h('div', { class: 'cxb' }, escolhas(a), ...(a.regra ? porque(a.regra) || [] : [])));
    });
    const modo = sp.cumulativo && !F.gerado ? h('div', { class: 'card cxmodo' }, h('b', null, 'Forma de escriturar'), h('div', { class: 'ops' }, radio('modo', 'consolidado', 'Consolidado (F550)', 'Uma linha por CST; separa bebidas e monofásicos. Recomendado no Presumido.'), radio('modo', 'detalhado', 'Detalhado (corrige cada documento)', 'Mantém as notas; não separa por produto.'))) : null;
    const lc = h('label', { class: 'card cxlc' }, h('input', { type: 'checkbox', checked: !!F.P.lc224, onchange: (e) => { F.P.lc224 = e.target.checked; atualizar(true); } }), h('div', null, h('b', null, 'Redução linear da LC 224/2025'), h('small', null, 'Cobra 10% das alíquotas cheias sobre o que tem alíquota zero ou monofásico (M220/M620). Conferir se o seu incentivo está sujeito.')), ...(porque('comercio.lc224') || []));
    const btnGerar = h('button', { class: 'btn primary', id: 'cx-gerar', onclick: async () => {
      const g = gerar(sp, b, F.P, seg);
      const txtG = g.linhas.join('\r\n') + '\r\n'; const nomeG = (F.gerado ? 'EFD-Contribuicoes-' : 'EFD-Contribuicoes-corrigida-') + compBarra(F.comp).replace('/', '-') + '.txt';
      // 1.9.0: conferência do PVA antes de concluir
      const dec = await conferenciaPva({ texto: txtG, tipo: 'contrib', emp });
      if (dec === 'cancelar') return;
      if (dec === 'consertar') {
        F.eventos.push(evento('TXT corrigido gerado (encaminhado para Corrigir erros)', S.perfil?.nome)); await salvarRascunho(F, 'concluida');
        desenha(await viewConsertar({ S, cabecalho, tipo: 'contrib', voltar: () => { viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); }, inicial: { bytes: codificar(txtG, F.enc), nome: nomeG, aviso: 'Este é o TXT gerado agora no SPED Contribuições. Se tiver o relatório de erros do PVA, anexe-o e clique em Analisar erros.' } }));
        return;
      }
      baixar(new Blob([codificar(txtG, F.enc)]), nomeG);
      F.eventos.push(evento(F.gerado ? 'TXT exportado e competência concluída' : 'TXT corrigido gerado', S.perfil?.nome));
      await salvarRascunho(F, 'concluida');
      await lancarGuias(F, g.calc);
      S.store.registrar(emp.id, 'contrib', F.gerado ? 'EFD-Contribuições gerada do SPED Fiscal' : 'EFD-Contribuições corrigida', { texto: F.gerado ? `PIS+COFINS ${brl(g.calc.total)}` : `PIS+COFINS ${brl(b.pisDecl + b.cofDecl)} → ${brl(g.calc.total)}` }).catch(() => {});
      toast(F.gerado ? 'EFD-Contribuições exportada e concluída. Valide no PVA antes de transmitir.' : 'TXT corrigido gerado. Valide no PVA antes de transmitir.');
      if (F.gerado) { delete SESS[emp.id + '|' + F.comp]; desenha(demoDe(F.reg)); }
    } }, F.gerado ? 'Exportar TXT e concluir' : 'Gerar TXT corrigido');
    const pg = h('div', { class: 'vin' },
      cabecalho(F.gerado ? 'Gerar SPED Contribuições' : 'SPED Contribuições', F.gerado ? `${compLonga(F.comp)} · ${sp.nome} · montada a partir do SPED Fiscal (${F.fiscal?.docs || 0} documentos de saída)` : `${compLonga(F.comp)} · ${sp.nome} · ${sp.cumulativo ? 'cumulativo (Presumido)' : 'não cumulativo (Real)'} · ${b.docs} documentos`, [anexar(F), h('button', { class: 'btn ghost sm', onclick: () => { delete SESS[emp.id + '|' + F.comp]; viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); } }, '← Competências'), h('button', { class: 'btn ghost sm', onclick: async () => { delete SESS[emp.id + '|' + F.comp]; desenha(await telaImportar()); } }, 'Recomeçar')]),
      h('div', { class: 'cxkpis' }, h('div', { class: 'kpi2' }, h('small', null, F.gerado ? 'Receita das saídas' : 'Antes (declarado)'), kAntes), h('div', { class: 'kpi2 big' }, h('small', null, F.gerado ? 'PIS + COFINS a recolher' : 'Depois (com o que você marcou)'), kDepois, kDif), h('div', { class: 'kpi2' }, h('small', null, 'Erros e avisos'), h('strong', null, String(an.achados.filter((a) => a.grav !== 'sugestao' && a.grav !== 'ok').length)))),
      h('div', { class: 'cxwrap' }, h('div', { class: 'cxl' }, ...lista, modo, lc),
        h('div', { class: 'cxr' }, h('div', { class: 'sticky' }, h('div', { class: 'card' }, h('b', null, 'Antes × depois'), h('table', { class: 'dad' }, tabAD), h('div', { class: 'small muted', style: { margin: '10px 0' } }, 'O TXT corrigido refaz o bloco M (e o F, no consolidado) e reconta os registros. Valide no PVA antes de transmitir.'), btnGerar), boxGuias))));
    atualizar(true);
    return pg;
  }

  // 1.19.0: construir a EFD-Contribuições a partir do SPED Fiscal (Lucro Presumido)
  async function telaGerar() {
    const inp = h('input', { type: 'file', accept: '.txt,.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
    const st = h('div', { class: 'small muted', style: { marginTop: '8px' } });
    async function receber(files) {
      const l = [...files]; let fiscalBytes = null; const outros = l.filter((f) => !/\.txt$/i.test(f.name));
      for (const f of l.filter((x) => /\.txt$/i.test(x.name))) { const bb = new Uint8Array(await f.arrayBuffer()); if (ehFiscal(bb)) fiscalBytes = bb; }
      if (!fiscalBytes) { st.textContent = 'Inclua o TXT do SPED Fiscal (EFD ICMS/IPI) do mês. Os XMLs são opcionais.'; return; }
      let fiscal;
      try { fiscal = lerFiscalResumo(decodificar(fiscalBytes).texto); } catch (e) { st.textContent = e.message; return; }
      const cnpjEmp = String(emp.cnpj || '').replace(/\D/g, '');
      if (cnpjEmp && fiscal.cnpj && fiscal.cnpj.slice(0, 8) !== cnpjEmp.slice(0, 8)) { st.textContent = 'O SPED Fiscal é de outra empresa (CNPJ diferente).'; return; }
      if (!fiscal.saidas) { st.textContent = 'O SPED Fiscal não tem notas de saída no período: não há receita para o PIS/COFINS.'; return; }
      st.replaceChildren(h('div', { class: 'prog' }, h('i', { style: { width: '10%' } })), h('span', null, 'Montando a EFD-Contribuições…'));
      let xmls = [];
      if (outros.length) { const bar = st.querySelector('.prog i'); const r = await lerArquivos(outros, (n, t) => { bar.style.width = Math.round(10 + 80 * n / t) + '%'; st.lastChild.textContent = `Lendo XMLs ${n} de ${t}…`; }); xmls = r.notas; }
      const contador = await S.store.preench('contador').catch(() => null);
      const texto = esqueletoContrib({ fiscal, emp, contador });
      const comp = `${fiscal.fim.slice(4, 8)}-${fiscal.fim.slice(2, 4)}`;
      if (!contador?.nome) toast('Dados do contador (0100) não preenchidos: complete em “Preenchimento para geração de declarações”.');
      await carregar(codificar(texto, 'latin1'), 'EFD-Contribuicoes-' + comp + '.txt', { xmls, fiscal, gerado: true });
    }
    const drop = h('div', { class: 'drop', id: 'cg-drop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); receber(e.dataTransfer.files); } },
      icon('upload', 28), h('b', null, 'Solte aqui o SPED Fiscal do mês'), h('span', null, 'Junto, se tiver, os XMLs das notas de saída (NFC-e/NF-e) ou um .zip: com eles o apura. separa bebidas frias, monofásicos e a taxa de serviço item a item.'), inp);
    return h('div', { class: 'vin' }, cabecalho('Gerar SPED Contribuições', `${compLonga(S.comp)} · a partir do SPED Fiscal · Lucro Presumido (cumulativo)`, [h('button', { class: 'btn ghost sm', onclick: () => viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)) }, '← Voltar')]),
      emp.regime && !/presumido/i.test(emp.regime) ? h('div', { class: 'msg warn slim', style: { marginBottom: '14px' } }, `Esta empresa está cadastrada como ${emp.regime}. Por enquanto a geração cobre o Lucro Presumido (cumulativo); no Lucro Real faltam os créditos das entradas.`) : null,
      drop, st,
      h('div', { class: 'card', style: { marginTop: '16px', padding: '18px 22px' } }, h('b', null, 'Como funciona'),
        h('ol', { class: 'small', style: { margin: '10px 0 0 18px', lineHeight: '1.9' } }, h('li', null, 'O apura. lê a receita das saídas (C190) e o ICMS a recolher (E110/E116) do SPED Fiscal.'), h('li', null, 'Você escolhe: taxa de serviço, bebidas frias e monofásicos, ICMS a excluir e LC 224/2025.'), h('li', null, 'Exporta o TXT (F550 + bloco M) e a competência fica concluída, com o demonstrativo salvo.'))));
  }
  const cardGerar = () => h('button', { class: 'mcard conserto', type: 'button', id: 'card-gerar', onclick: async () => desenha(await telaGerar()) }, h('span', { class: 'mplus' }, icon('sped', 18)), h('b', null, 'Gerar a partir do SPED Fiscal'), h('small', null, 'Importe o SPED Fiscal (e os XMLs, se tiver), escolha as opções e exporte a EFD-Contribuições pronta.'));

  const aberto = SESS[k]?.sp && SESS[k].status !== 'concluida' ? SESS[k] : null;
  if (aberto) desenha(trabalho(aberto));
  else desenha(await landingModulo({ S, modulo: 'contrib', titulo: 'SPED Contribuições', sub: 'PIS e COFINS conferidos e corrigidos, com o porquê de cada ajuste', cabecalho,
    novo: async () => desenha(await telaImportar()), abrir: (reg, o) => abrirReg(reg, o), vazio: 'Nenhuma EFD-Contribuições conferida ainda.',
    cardsExtra: [cardGerar(), cardConsertar(async () => desenha(await viewConsertar({ S, cabecalho, tipo: 'contrib', voltar: () => { viewContrib({ S, cabecalho }).then((el) => raiz.replaceWith(el)); } })))] }));
  return raiz;
}
