// apura. — Consertar erros do SPED (dentro do SPED Fiscal / Contribuições e nas Ferramentas rápidas).
// Importa o TXT (+ PDF de erros do PVA, opcional), mostra cada erro com como e por que corrigir,
// o usuário marca e aprova, e sai o TXT consertado com o demonstrativo. Tudo fica guardado.
import { h, icon, toast, compLonga, compBarra, fmtCNPJ } from '../ui.js';
import { textoDoPdf, lerXmlNFe, lerZip } from '../fiscal/leitura.js';
import { decodificar, codificar } from '../fiscal/contrib.js';
import { tipoTxt, cabecalhoTxt, compDoTxt, lerPva, conferir, aplicar } from '../fiscal/consertar.js';
import { baixar } from '../fiscal/xlsx.js';
import { landingModulo, demonstrativo, evento } from './modulo.js';

const NOME = { fiscal: 'SPED Fiscal', contrib: 'SPED Contribuições' };
const FAIXA = {
  escolha: { cor: 'amber', titulo: 'Requer sua decisão', sub: 'Há mais de uma forma correta. Escolha a opção adequada ou envie o arquivo que falta.', ic: '🟡' },
  auto: { cor: 'green', titulo: 'Correção automática', sub: 'Correção padronizada, aplicada sempre da mesma forma.', ic: '🟢' },
  manual: { cor: 'red', titulo: 'Correção manual necessária', sub: 'Depende de informações que não constam no arquivo. Veja o motivo e a orientação.', ic: '🔴' },
};
const SESS = {};

/**
 * ctx: { S, cabecalho, tipo:'fiscal'|'contrib', avulso:boolean, voltar?:fn, inicial?:{bytes,nome} }
 * Com empresa (avulso=false) grava em apuracoes (modulo conserto_<tipo>) e lembra as escolhas no perfil.
 * Avulso grava em avulsos (sem empresa).
 */
export async function viewConsertar(ctx) {
  const { S, cabecalho, tipo, avulso } = ctx;
  const emp = avulso ? null : S.empresa; const store = S.store;
  const mod = 'conserto_' + tipo;
  const raiz = h('div', { class: 'vin' });
  const desenha = (el) => { raiz.replaceChildren(el); window.scrollTo({ top: 0 }); };
  const titulo = 'Consertar erros · ' + NOME[tipo];
  const voltarBtn = ctx.voltar ? h('button', { class: 'btn ghost sm', onclick: ctx.voltar }, '← ' + (avulso ? 'Ferramentas rápidas' : NOME[tipo])) : null;

  async function entrada() {
    if (avulso) return desenha(telaImportar());
    const el = await landingModulo({ S, modulo: mod, titulo, sub: 'Importe o TXT e o relatório de erros do PVA (PDF). Cada erro é explicado com a correção proposta; após sua aprovação, o TXT corrigido é gerado', cabecalho,
      novo: () => desenha(telaImportar()), abrir: (reg) => abrirReg(reg), vazio: 'Nenhuma correção realizada nesta empresa.', sempreNovo: true, rotuloNovo: 'Consertar um SPED', acoesExtra: voltarBtn ? [voltarBtn] : [] });
    desenha(el);
  }

  // ---------------------------------------------------------------- importar
  function telaImportar(msgInicial) {
    const F = { txt: null, pdf: null, xmls: [] };
    const st = h('div', { class: 'czst' });
    const chips = h('div', { class: 'czchips' });
    const btn = h('button', { class: 'btn primary', disabled: true, id: 'cz-analisar', onclick: () => analisar(F) }, 'Analisar erros');
    const mostra = () => {
      chips.replaceChildren(
        h('span', { class: 'chip ' + (F.txt ? 'on' : '') }, F.txt ? '✓ ' + F.txt.nome : 'TXT do ' + NOME[tipo] + ' (obrigatório)'),
        h('span', { class: 'chip ' + (F.pdf ? 'on' : '') }, F.pdf ? '✓ ' + F.pdf.nome : 'Relatório de erros do PVA (opcional)'),
        ...(F.xmls.length ? [h('span', { class: 'chip on' }, `✓ ${F.xmls.length} XML${F.xmls.length === 1 ? '' : 's'}`)] : []));
      btn.disabled = !F.txt;
    };
    async function receber(files) {
      st.textContent = 'Lendo…';
      for (const f of [...files]) {
        try {
          const b = new Uint8Array(await f.arrayBuffer()); const ext = f.name.toLowerCase().split('.').pop();
          if (ext === 'txt') {
            const { texto } = decodificar(b); const t = tipoTxt(texto);
            if (!t) throw new Error('não parece um SPED (falta o registro 0000)');
            if (t !== tipo) throw new Error(`é ${t === 'fiscal' ? 'um SPED Fiscal' : 'uma EFD-Contribuições'}; aqui é o ${NOME[tipo]}`);
            F.txt = { nome: f.name, bytes: b };
          } else if (ext === 'pdf') F.pdf = { nome: f.name, bytes: b };
          else if (ext === 'xml') F.xmls.push(lerXmlNFe(new TextDecoder('utf-8').decode(b), f.name));
          else if (ext === 'zip') { for (const z of await lerZip(b)) if (/\.xml$/i.test(z.nome)) { try { F.xmls.push(lerXmlNFe(new TextDecoder('utf-8').decode(z.bytes), z.nome)); } catch { /* */ } } }
          else throw new Error('formato não aceito');
        } catch (e) { toast(`${f.name}: ${e.message}`); }
      }
      st.textContent = ''; mostra();
    }
    const inp = h('input', { type: 'file', accept: '.txt,.pdf,.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
    const drop = h('div', { class: 'drop', id: 'cz-drop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); receber(e.dataTransfer.files); } },
      icon('upload', 28), h('b', null, `Arraste aqui o TXT do ${NOME[tipo]} e o relatório de erros do PVA`), h('span', null, 'O PDF é o relatório "Pendências de Validação" do PVA. Sem ele, o apura. executa as mesmas conferências diretamente no TXT. Os XMLs (ou .zip) são opcionais e servem para completar as informações das notas.'), inp);
    if (ctx.inicial) { F.txt = { nome: ctx.inicial.nome, bytes: ctx.inicial.bytes }; ctx.inicial = null; }
    mostra();
    return h('div', { class: 'vin' },
      cabecalho(titulo, avulso ? 'Ferramenta rápida · sem cadastro da empresa' : `${emp.razao} · os arquivos e o resultado ficam guardados`, [voltarBtn].filter(Boolean)),
      msgInicial ? h('div', { class: 'msg warn slim', style: { marginBottom: '12px' } }, msgInicial) : null,
      drop, chips, st, h('div', { class: 'czbar' }, btn));
  }

  // ---------------------------------------------------------------- análise
  async function analisar(F) {
    const { texto, enc } = decodificar(F.txt.bytes);
    const cab = cabecalhoTxt(texto, tipo); const comp = compDoTxt(cab) || S.comp;
    let pva = null;
    if (F.pdf) {
      try { pva = lerPva(await textoDoPdf(F.pdf.bytes)); } catch (e) { toast(e.message); }
      if (pva?.cnpj && cab.cnpj && pva.cnpj !== cab.cnpj) toast(`Atenção: o relatório de erros do PVA é do CNPJ ${fmtCNPJ(pva.cnpj)} e o TXT é do ${fmtCNPJ(cab.cnpj)}.`);
    }
    if (emp && cab.cnpj && String(emp.cnpj).replace(/\D/g, '') !== cab.cnpj) toast(`Atenção: o TXT é do CNPJ ${fmtCNPJ(cab.cnpj)}, diferente desta empresa.`);
    const lembrar = emp?.perfil_fiscal?.conserto || {};
    const conf = conferir(texto, tipo, { pva, emp, lembrar });
    const W = SESS[(emp?.id || 'av') + '|' + tipo] = { F, texto, enc, cab, comp, pva, conf, xmls: [...F.xmls], esc: {}, eventos: [] };
    for (const g of conf.grupos) W.esc[g.id] = g.faixa === 'manual' ? false : (g.opcoes ? (lembrar[g.id] && g.opcoes.some((o) => o.id === lembrar[g.id]) ? lembrar[g.id] : g.padrao) : true);
    W.eventos.push(evento(`${NOME[tipo]} importado (${conf.linhas.length.toLocaleString('pt-BR')} linhas)${pva ? ` com o PDF do PVA: ${conf.totalPva} erro${conf.totalPva === 1 ? '' : 's'}` : ' sem o PDF do PVA: conferências do apura.'}`, S.perfil?.nome));
    desenha(telaTrabalho(W));
  }

  function telaTrabalho(W) {
    const { conf, cab } = W;
    const cont = (f) => conf.grupos.filter((g) => g.faixa === f);
    const nPva = (gs) => gs.reduce((t, g) => t + (g.pva || 0), 0);
    const kpi = (rot, val, cls, sub) => h('div', { class: 'kpi2 ' + (cls || '') }, h('small', null, rot), h('strong', null, String(val)), sub ? h('em', null, sub) : null);
    const kp = h('div', { class: 'cxkpis cz4' },
      W.pva ? kpi('Erros no PVA', conf.totalPva, 'big', `${conf.reconhecidos} reconhecido${conf.reconhecidos === 1 ? '' : 's'}`) : kpi('Conferências do apura.', conf.grupos.length ? conf.grupos.length + ' ' + (conf.grupos.length === 1 ? 'ocorrência' : 'ocorrências') : 'nenhum erro', 'big', 'sem o relatório do PVA'),
      kpi('🟢 Correção automática', cont('auto').length, '', W.pva ? `${nPva(cont('auto'))} erro(s) do PVA` : ''),
      kpi('🟡 Requer sua decisão', cont('escolha').length, '', W.pva ? `${nPva(cont('escolha'))} erro(s) do PVA` : ''),
      kpi('🔴 Correção manual', cont('manual').length, '', W.pva ? `${nPva(cont('manual'))} erro(s) do PVA` : ''));
    const secs = ['escolha', 'auto', 'manual'].map((f) => {
      const gs = cont(f); if (!gs.length) return null;
      return h('div', { class: 'czsec' }, h('div', { class: 'czsh' }, h('b', null, FAIXA[f].ic + ' ' + FAIXA[f].titulo), h('small', null, FAIXA[f].sub)), ...gs.map((g, i) => cartao(W, g, i)));
    });
    const gerarBtn = h('button', { class: 'btn primary', id: 'cz-gerar', onclick: () => gerar(W) }, 'Gerar TXT corrigido');
    const resumoSel = h('small', { class: 'muted', id: 'cz-sel' });
    W.atualizaSel = () => { const n = conf.grupos.filter((g) => W.esc[g.id] && g.faixa !== 'manual').length; resumoSel.textContent = `${n} correç${n === 1 ? 'ão selecionada' : 'ões selecionadas'} · os totalizadores são recalculados ao final`; };
    W.atualizaSel();
    return h('div', { class: 'vin' },
      cabecalho(titulo, `${cab.nome} · ${fmtCNPJ(cab.cnpj)} · ${W.comp ? compLonga(W.comp) : ''}`, [h('button', { class: 'btn ghost sm', onclick: () => desenha(telaImportar()) }, 'Recomeçar'), voltarBtn].filter(Boolean)),
      kp,
      !conf.grupos.length ? h('div', { class: 'card allok' }, h('div', { class: 'big' }, '✓'), h('b', null, 'Nenhum erro encontrado.'), h('p', null, 'O TXT pode ser gerado com os totalizadores recalculados.')) : null,
      ...secs.filter(Boolean),
      h('div', { class: 'czfoot' }, resumoSel, gerarBtn));
  }

  function cartao(W, g, i) {
    const manual = g.faixa === 'manual';
    const ck = manual ? null : h('input', { type: 'checkbox', checked: !!W.esc[g.id], onchange: (e) => { W.esc[g.id] = e.target.checked ? (g.opcoes ? (W.ultima?.[g.id] || g.padrao) : true) : false; desenhaOps(); W.atualizaSel(); } });
    const ops = h('div', { class: 'czops' });
    const desenhaOps = () => {
      if (!g.opcoes || g.precisaXml) { ops.replaceChildren(); return; }
      ops.replaceChildren(...g.opcoes.map((o) => h('label', { class: 'op' + (W.esc[g.id] === o.id ? ' on' : '') },
        h('input', { type: 'radio', name: 'op-' + g.id, checked: W.esc[g.id] === o.id, onchange: () => { W.esc[g.id] = o.id; (W.ultima ||= {})[g.id] = o.id; if (ck) ck.checked = true; desenhaOps(); W.atualizaSel(); } }),
        h('div', null, h('b', null, o.rotulo, o.id === g.padrao ? h('span', { class: 'pill blue' }, 'sugerido') : null), h('small', null, o.desc)))));
    };
    desenhaOps();
    const porque = h('div', { class: 'why hide' }, h('p', null, g.porque), h('small', null, 'Base: ' + g.base));
    const lista = h('div', { class: 'czitens' });
    const mostraItens = (todos) => {
      const l = todos ? g.itens : g.itens.slice(0, 5);
      lista.replaceChildren(...l.map((x) => h('div', { class: 'czit' }, h('code', null, x.texto))),
        ...(g.itens.length > 5 && !todos ? [h('a', { onclick: () => mostraItens(true) }, `Ver todos (${g.itens.length})`)] : []));
    };
    if (!g.precisaXml) mostraItens(false);
    const xmlBox = g.precisaXml ? caixaXml(W, g) : null;
    const cont = [g.pva ? `${g.pva} no PVA` : '', g.itens.length ? `${g.itens.length} no arquivo` : ''].filter(Boolean).join(' · ');
    return h('div', { class: 'czg czg-' + g.faixa, id: 'czg-' + g.id, style: { animationDelay: (i * 50) + 'ms' } },
      h('div', { class: 'czgh' }, ck ? h('label', { class: 'czck' }, ck) : h('span', { class: 'czx' }, '✕'),
        h('div', { class: 'czgt' }, h('b', null, g.titulo), h('small', null, g.oque)),
        cont ? h('span', { class: 'pill ' + FAIXA[g.faixa].cor }, cont) : null),
      h('div', { class: 'czgb' }, h('div', { class: 'czcomo' }, h('b', null, manual ? 'Orientação: ' : 'Correção proposta: '), manual ? g.porque : g.como),
        ops, xmlBox, lista, manual ? null : h('a', { class: 'czpq', onclick: () => porque.classList.toggle('hide') }, 'Fundamento'), manual ? h('small', { class: 'muted' }, 'Base: ' + g.base) : porque));
  }

  // campo para importar o XML das notas sem C190: uma a uma ou, quando são muitas, todos os XMLs do período de uma vez
  function caixaXml(W, g) {
    const box = h('div', { class: 'czxml' });
    let todas = false;
    const lerLote = async (files) => {
      const out = [];
      for (const f of [...files]) {
        try {
          const b = new Uint8Array(await f.arrayBuffer());
          if (/\.zip$/i.test(f.name)) { for (const z of await lerZip(b)) if (/\.xml$/i.test(z.nome)) { try { out.push(lerXmlNFe(new TextDecoder('utf-8').decode(z.bytes), z.nome)); } catch { /* não é NF-e */ } } }
          else out.push(lerXmlNFe(new TextDecoder('utf-8').decode(b), f.name));
        } catch (er) { if (files.length === 1) toast(`${f.name}: ${er.message}`); }
      }
      return out;
    };
    const receber = async (files, it) => {
      const lst = await lerLote(files);
      const faltam = g.itens.filter((x) => !W.xmls.some((n) => n.chave === x.chave));
      const achou = lst.filter((n) => faltam.some((x) => x.chave === n.chave) && !W.xmls.some((m) => m.chave === n.chave));
      if (it && !achou.some((n) => n.chave === it.chave)) toast(`Este XML pertence a outra nota (chave final ${lst[0]?.chave?.slice(-12) || '?'}). É necessário o XML da ${it.texto.split(' · ')[0]}.`);
      else if (!it) toast(achou.length ? `${achou.length} nota${achou.length === 1 ? '' : 's'} identificada${achou.length === 1 ? '' : 's'} entre ${lst.length} XML${lst.length === 1 ? '' : 's'}.` : `Nenhum dos ${lst.length} XMLs corresponde às notas sem C190.`);
      else toast('XML conferido: a chave de acesso corresponde à nota.');
      for (const n of achou) W.xmls.push(n);
      if (achou.length) W.eventos.push(evento(`${achou.length} XML${achou.length === 1 ? '' : 's'} importado${achou.length === 1 ? '' : 's'} para montar o C190`, S.perfil?.nome));
      desenhaX(); W.atualizaSel?.();
    };
    const desenhaX = () => {
      const tem = (it) => W.xmls.find((x) => x.chave === it.chave);
      const ok = g.itens.filter(tem).length; const muitas = g.itens.length > 5;
      const loteInp = h('input', { type: 'file', accept: '.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files) });
      const topo = muitas ? h('div', { class: 'czlote' + (ok === g.itens.length ? ' ok' : '') },
        h('div', null, h('b', null, ok === g.itens.length ? `✓ XML recebido das ${g.itens.length} notas` : `XML recebido de ${ok} de ${g.itens.length} notas`),
          h('small', null, ok === g.itens.length ? 'O C190 será gerado para todas.' : 'Importe todos os XMLs do período (arquivos soltos ou .zip). As notas são identificadas automaticamente pela chave de acesso.')),
        ok < g.itens.length ? h('button', { class: 'btn primary sm', id: 'cz-xml-lote', onclick: () => loteInp.click() }, icon('upload', 14), 'Importar XMLs do período') : null, loteInp,
        h('div', { class: 'czbarra' }, h('i', { style: { width: (ok / g.itens.length * 100).toFixed(1) + '%' } }))) : null;
      const visiveis = muitas && !todas ? g.itens.filter((x) => !tem(x)).slice(0, 5) : g.itens;
      const linhas = visiveis.map((it) => {
        const n = tem(it);
        const inp = h('input', { type: 'file', accept: '.xml,.zip', multiple: true, style: { display: 'none' }, onchange: (e) => receber(e.target.files, it) });
        return h('div', { class: 'czxr' + (n ? ' ok' : '') }, h('span', null, n ? '✓' : '!'),
          h('div', null, h('b', null, it.texto), h('small', null, n ? `XML ${n.numero}: ${n.itens.length} ite${n.itens.length === 1 ? 'm' : 'ns'} · o C190 será gerado` : 'Importe o XML desta nota para gerar o C190.')),
          n ? null : h('button', { class: 'btn ' + (muitas ? 'ghost' : 'primary') + ' sm', onclick: () => inp.click() }, icon('upload', 14), 'Importar XML'), inp);
      });
      const resto = muitas && !todas ? g.itens.filter((x) => !tem(x)).length - visiveis.length : 0;
      box.replaceChildren(...[topo, ...linhas, resto > 0 ? h('a', { class: 'czpq', onclick: () => { todas = true; desenhaX(); } }, `Ver todas as notas (${g.itens.length})`) : null].filter(Boolean));
    };
    desenhaX();
    return box;
  }

  // ---------------------------------------------------------------- gerar e guardar
  async function gerar(W) {
    const r = aplicar(W.conf, W.esc, { xmls: W.xmls });
    const depois = conferir(r.texto, tipo, { emp });
    const resta = depois.grupos.filter((g) => g.itens.length);
    const bytesOk = codificar(r.texto, W.enc);
    const nomeOk = W.F.txt.nome.replace(/\.txt$/i, '') + ' - corrigido.txt';
    const feitos = r.feitos.filter((f) => f.mudou);
    const pendentes = [...W.conf.grupos.filter((g) => g.faixa === 'manual'), ...resta.filter((g) => g.faixa !== 'manual' && !W.conf.grupos.some((x) => x.id === g.id && x.faixa === 'manual'))];
    const corrigidosPva = W.conf.grupos.filter((g) => W.esc[g.id] && g.faixa !== 'manual' && !resta.some((x) => x.id === g.id)).reduce((t, g) => t + (g.pva || 0), 0);
    for (const f of feitos) W.eventos.push(evento(`${f.titulo}${f.rotulo ? ': ' + f.rotulo : ''}`, S.perfil?.nome));
    W.eventos.push(evento('TXT corrigido gerado e totalizadores recalculados', S.perfil?.nome));
    const demo = {
      titulo: 'Consertar erros · ' + NOME[tipo],
      kpis: [
        W.pva ? { rotulo: 'Erros do PVA corrigidos', valor: `${corrigidosPva} de ${W.conf.totalPva}`, tipo: 'txt', destaque: true } : { rotulo: 'Correções aplicadas', valor: feitos.length, tipo: 'num', destaque: true },
        { rotulo: 'Correções aplicadas', valor: feitos.length, tipo: 'num' },
        { rotulo: 'Pendências manuais', valor: pendentes.length, tipo: 'num' },
        { rotulo: 'Linhas do arquivo', valor: `${W.conf.linhas.length.toLocaleString('pt-BR')} → ${r.linhas.length.toLocaleString('pt-BR')}`, tipo: 'txt' },
      ],
      antesDepois: W.conf.grupos.filter((g) => g.faixa !== 'manual').map((g) => ({ rotulo: g.titulo, antes: `${g.pva || g.itens.length} erro${(g.pva || g.itens.length) === 1 ? '' : 's'}`, depois: resta.some((x) => x.id === g.id) ? 'pendente' : W.esc[g.id] ? 'corrigido' : 'não marcado', tipo: 'txt' })),
      grafico: W.pva ? { titulo: 'Erros do PVA por faixa', tipo: 'num', itens: ['auto', 'escolha', 'manual'].map((f) => ({ rotulo: FAIXA[f].titulo, valor: W.conf.grupos.filter((g) => g.faixa === f).reduce((t, g) => t + (g.pva || 0), 0), cor: f === 'auto' ? 'var(--green)' : f === 'escolha' ? 'var(--amber)' : 'var(--red)' })) } : null,
      decisoes: feitos.map((f) => { const g = W.conf.grupos.find((x) => x.id === f.id); return { texto: `${f.titulo}${f.rotulo ? ' → ' + f.rotulo : ''}${g ? ': ' + g.como : ''}`, base: g?.base }; }),
      eventos: W.eventos,
      pendentes: pendentes.map((g) => ({ titulo: g.titulo, porque: g.id === 'c190' ? 'XML não informado para as notas: ' + g.itens.map((x) => x.texto.split(' · ')[0]).slice(0, 8).join(', ') + (g.itens.length > 8 ? '…' : '') + '. Importe os XMLs e gere o arquivo novamente.' : g.porque, n: g.faixa === 'manual' ? (g.pva || g.itens.length) : g.itens.length })),
    };
    const escolhas = Object.fromEntries(Object.entries(W.esc).filter(([, v]) => typeof v === 'string'));
    let reg = null;
    try {
      if (avulso) {
        const a = await store.salvarAvulso({ ferramenta: mod, titulo: demo.titulo, razao: W.cab.nome, cnpj: W.cab.cnpj, competencia: W.comp ? W.comp + '-01' : null, resultado: { demo, arquivo: W.F.txt.nome, pdf: W.F.pdf?.nome || null, escolhas } });
        reg = { id: a.id, status: 'concluida', resultado: { demo }, competencia: W.comp + '-01', atualizado_em: new Date().toISOString() };
        await Promise.all([store.guardarAvulso(a.id, 'original.txt', W.F.txt.bytes), store.guardarAvulso(a.id, 'consertado.txt', bytesOk), W.F.pdf ? store.guardarAvulso(a.id, 'erros.pdf', W.F.pdf.bytes) : null]).catch((e) => toast(e.message));
      } else {
        const a = await store.salvarApuracao({ empresa_id: emp.id, competencia: W.comp + '-01', modo: 'manual', status: 'concluida', dados: { modulo: mod, arquivo: W.F.txt.nome, pdf: W.F.pdf?.nome || null, escolhas }, resultado: { demo } });
        reg = { id: a.id, status: 'concluida', resultado: { demo }, dados: { modulo: mod, arquivo: W.F.txt.nome, pdf: W.F.pdf?.nome || null }, competencia: W.comp + '-01', atualizado_em: new Date().toISOString() };
        await Promise.all([store.guardarArquivo(emp.id, mod, W.comp, W.F.txt.bytes), store.guardarArquivo(emp.id, mod + '_ok', W.comp, bytesOk), W.F.pdf ? store.guardarArquivo(emp.id, mod + '_pdf', W.comp, W.F.pdf.bytes) : null]).catch((e) => toast(e.message));
        // lembra as escolhas deste estabelecimento para o mês seguinte
        if (Object.keys(escolhas).length) {
          const pf = { ...(emp.perfil_fiscal || {}), conserto: { ...(emp.perfil_fiscal?.conserto || {}), ...escolhas } };
          store.salvarEmpresa({ id: emp.id, perfil_fiscal: pf }).then(() => { emp.perfil_fiscal = pf; }).catch(() => {});
        }
        store.registrar(emp.id, tipo === 'fiscal' ? 'sped' : 'contrib', 'Erros do ' + NOME[tipo] + ' corrigidos', { texto: `${feitos.length} correção(ões)${W.pva ? `; ${corrigidosPva} de ${W.conf.totalPva} erros do PVA` : ''}${pendentes.length ? `; ${pendentes.length} pendência(s) para correção manual` : ''}` }).catch(() => {});
      }
    } catch (e) { toast(e.message); }
    baixar(new Blob([bytesOk], { type: 'text/plain' }), nomeOk);
    toast('TXT corrigido gerado. Valide no PVA antes da transmissão.');
    desenha(telaResultado({ reg, comp: W.comp, razao: W.cab.nome, cnpj: W.cab.cnpj, arquivos: { original: W.F.txt.bytes, ok: bytesOk, pdf: W.F.pdf?.bytes, nome: W.F.txt.nome, nomeOk } }));
  }

  function cartaoPendentes(demo) {
    const p = demo?.pendentes || [];
    if (!p.length) return h('div', { class: 'dcard' }, h('h4', null, 'Pendências para correção manual'), h('p', { class: 'small' }, '✓ Nenhuma. Todos os erros selecionados foram corrigidos.'));
    return h('div', { class: 'dcard czpend' }, h('h4', null, 'Pendências para correção manual'), h('ul', { class: 'ddec' }, ...p.map((x) => h('li', null, h('span', null, `${x.titulo} (${x.n})`), h('small', null, x.porque)))));
  }

  function telaResultado({ reg, comp, razao, cnpj, arquivos }) {
    const fakeEmp = emp || { razao: razao + (cnpj ? ' · ' + fmtCNPJ(cnpj) : '') };
    const arqs = [['TXT corrigido', () => baixar(new Blob([arquivos.ok]), arquivos.nomeOk)], ['TXT original', () => baixar(new Blob([arquivos.original]), arquivos.nome)]];
    if (arquivos.pdf) arqs.push(['Relatório de erros do PVA', () => baixar(new Blob([arquivos.pdf], { type: 'application/pdf' }), 'erros PVA ' + compBarra(comp).replace('/', '-') + '.pdf')]);
    const pg = demonstrativo({ emp: fakeEmp, comp, modulo: 'Consertar erros', reg, voltar: avulso ? ctx.voltar : entrada, refazer: () => desenha(telaImportar()), arquivos: arqs, extra: [cartaoPendentes(reg?.resultado?.demo)] });
    return h('div', { class: 'vin' }, pg);
  }

  // registro já feito (empresa)
  async function abrirReg(reg) {
    const comp = String(reg.competencia).slice(0, 7);
    const ler = (m) => store.lerArquivo(emp.id, m, comp).catch(() => null);
    const sem = () => toast('O arquivo desta competência não está mais disponível (são mantidas as 3 últimas).');
    const nome = reg.dados?.arquivo || 'sped.txt';
    const arqs = [['TXT corrigido', async () => { const b = await ler(mod + '_ok'); b ? baixar(new Blob([b]), nome.replace(/\.txt$/i, '') + ' - corrigido.txt') : sem(); }],
      ['TXT original', async () => { const b = await ler(mod); b ? baixar(new Blob([b]), nome) : sem(); }]];
    if (reg.dados?.pdf) arqs.push(['Relatório de erros do PVA', async () => { const b = await ler(mod + '_pdf'); b ? baixar(new Blob([b], { type: 'application/pdf' }), reg.dados.pdf) : sem(); }]);
    desenha(h('div', { class: 'vin' }, demonstrativo({ emp, comp, modulo: 'Consertar erros', reg, voltar: entrada, refazer: () => desenha(telaImportar()), arquivos: arqs, extra: [cartaoPendentes(reg.resultado?.demo)] })));
  }

  if (ctx.inicial) desenha(telaImportar(ctx.inicial.aviso)); else await entrada();
  return raiz;
}

// demonstrativo de um avulso já feito (lista "Avulsos")
export function demoAvulso({ S, a, voltar }) {
  const comp = a.competencia ? String(a.competencia).slice(0, 7) : S.comp;
  const d = a.resultado?.demo || {};
  const ler = async (n, nomeSaida, tipoMime) => { const b = await S.store.lerAvulso(a.id, n).catch(() => null); if (!b) return toast('Arquivo não encontrado.'); baixar(new Blob([b], tipoMime ? { type: tipoMime } : {}), nomeSaida); };
  const base = (a.resultado?.arquivo || 'sped.txt').replace(/\.txt$/i, '');
  const arqs = /^conserto_/.test(a.ferramenta) ? [['TXT corrigido', () => ler('consertado.txt', base + ' - corrigido.txt')], ['TXT original', () => ler('original.txt', base + '.txt')]] : [];
  if (a.resultado?.pdf) arqs.push(['Relatório de erros do PVA', () => ler('erros.pdf', a.resultado.pdf, 'application/pdf')]);
  const extra = d.pendentes ? [h('div', { class: 'dcard czpend' }, h('h4', null, 'Pendências para correção manual'), d.pendentes.length ? h('ul', { class: 'ddec' }, ...d.pendentes.map((x) => h('li', null, h('span', null, `${x.titulo} (${x.n})`), h('small', null, x.porque)))) : h('p', { class: 'small' }, '✓ Nenhuma. Todos os erros selecionados foram corrigidos.'))] : [];
  return h('div', { class: 'vin' }, demonstrativo({ emp: { razao: (a.razao || 'Sem nome') + (a.cnpj ? ' · ' + fmtCNPJ(a.cnpj) : '') }, comp, modulo: a.titulo, reg: { status: 'concluida', resultado: a.resultado, atualizado_em: a.criado_em }, voltar, arquivos: arqs, extra }));
}

/**
 * Conferência do PVA antes de concluir (SPED Fiscal e Contribuições): roda as conferências no TXT gerado.
 * Devolve 'ok' (nada a apontar), 'concluir' (baixar assim mesmo), 'consertar' ou 'cancelar'.
 */
export function conferenciaPva({ texto, tipo, emp }) {
  const conf = conferir(texto, tipo, { emp, lembrar: emp?.perfil_fiscal?.conserto || {} });
  const gs = conf.grupos.filter((g) => g.itens.length);
  if (!gs.length) return Promise.resolve('ok');
  return new Promise((res) => {
    const fechar = (v) => { ov.remove(); document.removeEventListener('keydown', esc); res(v); };
    const esc = (e) => { if (e.key === 'Escape') fechar('cancelar'); };
    const ov = h('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) fechar('cancelar'); } },
      h('div', { class: 'modal czmodal', role: 'dialog', 'aria-modal': 'true', id: 'cz-conferencia' },
        h('h3', null, `O PVA deve apontar ${gs.length === 1 ? 'um erro' : gs.length + ' tipos de erro'} neste TXT`),
        h('p', null, 'Antes da conclusão, o arquivo gerado passou pelas conferências do PVA:'),
        h('ul', { class: 'czml' }, ...gs.map((g) => h('li', null, h('span', null, FAIXA[g.faixa].ic), h('div', null, h('b', null, g.titulo), h('small', null, `${g.itens.length} ocorrência${g.itens.length === 1 ? '' : 's'} · ${g.faixa === 'manual' ? 'correção manual necessária' : g.faixa === 'auto' ? 'correção automática' : 'requer sua decisão'}`))))),
        h('div', { class: 'acts' },
          h('button', { class: 'btn ghost', onclick: () => fechar('cancelar') }, 'Voltar'),
          h('button', { class: 'btn ghost', id: 'cz-mesmo-assim', onclick: () => fechar('concluir') }, 'Concluir assim mesmo'),
          h('button', { class: 'btn primary', id: 'cz-consertar-agora', onclick: () => fechar('consertar') }, 'Corrigir agora'))));
    document.addEventListener('keydown', esc);
    document.body.appendChild(ov);
    ov.querySelector('#cz-consertar-agora').focus();
  });
}
