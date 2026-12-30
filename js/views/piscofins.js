// apura. — PIS e COFINS · Apuração (não cumulativo): matriz (com as indústrias), filiais e consolidação, no layout da planilha.
// A planilha manda: o apura. refaz a conta, segue a planilha onde ela usou outra fórmula e mostra a diferença.
import { enviarGuiaModulo } from './clienteItens.js';
import { h, icon, toast, compLonga, compBarra } from '../ui.js';
import { lerZip, textoDoPdf } from '../fiscal/leitura.js';
import { lerFatura, linhasDasPaginas, conferirEnergia, energiaParaPlanilha } from '../fiscal/energia.js';
import { lerPasta, lerPlanilhaPC, calcular, explicaPerdcomp, lerContribGrande, conferirSped, c2, brl, lerFiscalFiliais, conferirFiscal, consertarContrib, CONTAS_F, gerarModeloPC, tipoEscrituracao, cabecalhoContrib } from '../fiscal/piscofins.js';
import { guardarLocal, lerLocal, apagarLocal, chaveLocal } from '../guardaLocal.js';
import { vencimentoFederal } from '../fiscal/contrib.js';
import { landingModulo, demonstrativo, evento, excluirCompetencia } from './modulo.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { abrirModal } from './fronteira.js';
import { abrirSuporte } from './mestre.js';
import { perguntarRecorrente, marcarVinculadas } from '../recorrente.js';
import { dadosPC, caixasPC, opcoesRelatorioPC } from './piscofinsDemo.js';
import { telaGerarContrib } from './gerarcontrib.js';

const SESS = {};
const fmtCNPJ = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const pct = (x) => (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';

export async function viewPisCofins({ S, cabecalho }) {
  const emp = S.empresa; const raiz = h('div');
  const desenha = (el) => { raiz.replaceChildren(el); window.scrollTo({ top: 0 }); };
  const k = emp.id + '|' + S.comp;

  // ------------------------------------------------------------ guias 6912/5856 no Resumo, Agenda e painel de impostos
  const guiasDe = (F, K) => { const v = vencimentoFederal(F.comp); return [{ receita: '6912', nome: 'PIS/Pasep – Não cumulativo', valor: c2(K.cons.rec.pis), venc: v }, { receita: '5856', nome: 'COFINS – Não cumulativa', valor: c2(K.cons.rec.cof), venc: v }].filter((g) => g.valor > 0); };
  async function lancarGuias(F, K, { silencioso = false } = {}) {
    try {
      const quero = guiasDe(F, K); const comp = F.comp + '-01';
      const atuais = (await S.store.guias(emp.id)).filter((g) => g.modulo === 'piscofins' && g.competencia === comp);
      for (const g of atuais) if (!quero.some((q) => q.receita === g.receita) && g.status !== 'concluida') await S.store.excluirGuia(g.id);
      for (const q of quero) { const g = atuais.find((x) => x.receita === q.receita);
        await S.store.salvarGuia({ id: g?.id, empresa_id: emp.id, modulo: 'piscofins', receita: q.receita, receita_descricao: `${q.receita}-01 · ${q.nome} · PA ${F.comp.split('-').reverse().join('/')}`, competencia: comp, numero: '', vencimento: q.venc, valor_cobrado: 0, valor_calculado: q.valor, valor_contestavel: 0, status: g?.status === 'concluida' ? 'concluida' : 'pendente' }); }
      if (quero.length) {
        await marcarVinculadas({ store: S.store, S, emp, modulo: 'piscofins', receitas: quero.map((q) => q.receita) }).catch(() => {});
        if (!silencioso) await perguntarRecorrente({ store: S.store, S, emp, modulo: 'piscofins', itens: quero.map((q) => ({ receita: q.receita, titulo: `DARF ${q.receita}-01 – ${q.nome}`, venc: q.venc, dia: 25 })) });
      }
    } catch (e) { toast('Guias não lançadas: ' + e.message); }
  }

  // ------------------------------------------------------------ demonstrativo
  function demoInfo(F, K) {
    const ct = (x) => Math.round(c2(x) * 100); // o demonstrativo trabalha em centavos
    const comp = F.comp;
    const forum = K.alertas.filter((a) => a.tipo === 'formula' || a.tipo === 'filial');
    return {
      titulo: 'PIS e COFINS',
      kpis: [{ rotulo: 'PIS a recolher (6912)', valor: ct(K.cons.rec.pis), destaque: true }, { rotulo: 'COFINS a recolher (5856)', valor: ct(K.cons.rec.cof), destaque: true }, { rotulo: 'Débitos (PIS + COFINS)', valor: ct(K.cons.deb.pis + K.cons.deb.cof) }, { rotulo: 'Créditos (PIS + COFINS)', valor: ct(K.cons.cred.pis + K.cons.cred.cof) }],
      grafico: { titulo: 'Débitos × créditos', itens: [{ rotulo: 'Débitos da matriz', valor: ct(K.matriz.deb.pis + K.matriz.deb.cof) }, { rotulo: 'Débitos das filiais', valor: ct(K.filiais.deb.pis + K.filiais.deb.cof) }, { rotulo: 'Créditos da matriz', valor: ct(K.matriz.cred.pis + K.matriz.cred.cof), cor: '#1E8A55' }, { rotulo: 'Créditos das filiais', valor: ct(K.filiais.cred.pis + K.filiais.cred.cof), cor: '#1E8A55' }] },
      decisoes: [
        { texto: F.seguir ? 'Valores seguem a planilha do escritório' : 'Fórmulas da planilha corrigidas pelo apura.', base: `${F.P.cred.length} CFOPs de entrada, ${F.P.deb.length} de saída e ${F.P.filiais.length} filiais` },
        ...(forum.length ? [{ texto: `${forum.length} ponto(s) da planilha com fórmula diferente do cálculo`, base: F.seguir ? `Seguindo a planilha · corrigindo daria PIS ${brl(F.Kc.cons.rec.pis)} e COFINS ${brl(F.Kc.cons.rec.cof)}` : 'Corrigidos no cálculo' }] : []),
        { texto: 'Débitos sobre vendas sem o ICMS; créditos sobre compras sem IPI e ICMS', base: 'STF, Tema 69; Lei 10.637/2002 e Lei 10.833/2003' },
        ...(K.perdcomp?.itens.length ? [{ texto: `Compensação por PER/DCOMP de ${brl(K.perdcomp.total)} (${K.perdcomp.itens.length} lançamentos): PIS quitado ${brl(K.perdcomp.quita.pis)} · COFINS quitada ${brl(K.perdcomp.quita.cof)}${K.perdcomp.pisNaCof > 0.004 ? ` (sobra do PIS de ${brl(K.perdcomp.pisNaCof)} usada na COFINS)` : ''}${K.perdcomp.cofNoPis > 0.004 ? ` (sobra da COFINS de ${brl(K.perdcomp.cofNoPis)} usada no PIS)` : ''}`, base: K.perdcomp.itens.map((i) => `${i.num || 'nº não informado'}: ${brl(i.valor)}`).join(' · ') }] : []),
      ],
      // a troca entre “seguir a planilha” e “corrigir fórmulas” aparece uma vez só (a última)
      eventos: ((l) => { const tg = (e) => /^(Voltou a seguir a planilha|Fórmulas da planilha corrigidas)/.test(e.texto); const ult = l.filter(tg).at(-1); return l.filter((e) => !tg(e) || e === ult); })(F.eventos || []).slice(-8),
      comp,
    };
  }
  // cálculo atualizado (ex.: compensações por PER/DCOMP): o demonstrativo, o resultado e as guias guardados passam a valer o novo valor
  async function atualizarSeMudou(full) {
    if (full.dados?.P && full.resultado) {
      const sg = full.dados.seguir !== false; const Kn = calcular(full.dados.P, { seguirPlanilha: sg });
      if (Math.abs(c2(Kn.cons.rec.pis) - c2(full.resultado.pis || 0)) > 0.004 || Math.abs(c2(Kn.cons.rec.cof) - c2(full.resultado.cofins || 0)) > 0.004) {
        try {
          const F = await montar({ P: full.dados.P, nome: full.dados.arquivo, sped: full.dados.sped ? { ...full.dados.sped, compras: {} } : null, reg: full, seguir: sg, eventos: full.dados.eventos || [], salvarAgora: false });
          F.fiscal = full.dados.fiscal || null; F.escrit = full.dados.escrit || null; F.contasF = full.dados.contasF || null; F.consertado = full.dados.consertado || null; F.faturasEnergia = full.dados.faturasEnergia || null;
          F.eventos.push(evento(`Recalculado com as compensações por PER/DCOMP: PIS ${brl(Kn.cons.rec.pis)} · COFINS ${brl(Kn.cons.rec.cof)}`, 'apura.'));
          const novo = await salvar(F, full.status === 'concluida' ? 'concluida' : 'rascunho');
          if (full.status === 'concluida') await lancarGuias(F, sg ? F.K : F.Kc, { silencioso: true });
          full = { ...full, ...novo, status: full.status, criado_em: full.criado_em, atualizado_em: new Date().toISOString() };
        } catch (e) { toast('Não foi possível atualizar a competência: ' + e.message); }
      }
    }
    return full;
  }
  const demoDe = async (reg) => {
    const comp = String(reg.competencia).slice(0, 7);
    let full = reg; if (!full.dados?.P) { const l = await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => []); full = l.find((x) => x.id === reg.id) || reg; }
    full = await atualizarSeMudou(full);
    const regs = await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => []);
    const ant = regs.filter((x) => x.dados?.P && String(x.competencia).slice(0, 7) < comp).sort((a, b) => String(b.competencia).localeCompare(String(a.competencia)))[0];
    const seguir = full.dados?.seguir !== false;
    // filiais em destaque (marcadas no cadastro da filial, ex.: Galpão): bloco próprio, como a matriz
    const raiz = String(emp.cnpj).slice(0, 8);
    const destaques = (S.todasEmpresas || S.empresas || []).filter((x) => String(x.cnpj).slice(0, 8) === raiz && x.perfil_fiscal?.destaque).map((x) => ({ suf: String(x.cnpj).slice(8), nome: x.perfil_fiscal.destaque_nome || x.estabelecimento || 'Filial ' + String(x.cnpj).slice(8, 12) }));
    let D = null, Dant = null; try { D = dadosPC(full.dados?.P, seguir, destaques); Dant = ant ? dadosPC(ant.dados.P, ant.dados.seguir !== false, destaques) : null; } catch (e) { console.warn(e); }
    const guias = full.resultado?.guias || [];
    return demonstrativo({ emp, comp, modulo: 'PIS e COFINS', reg: full,
      antes: D ? caixasPC({ D, Dant, guias, comp }) : [],
      pdf: D ? () => opcoesRelatorioPC({ emp, comp, D, Dant, guias, quem: S.perfil?.chamar || S.perfil?.nome }) : null,
      extra: [cartaoGuias(guias, comp), cartaoConsolidacao(full.resultado?.cons)],
      voltar: async () => desenha(await landing()), continuar: async () => desenha(await abrirReg(full)), excluir: () => excluirComp(comp) });
  };
  const excluirComp = (comp) => excluirCompetencia({ S, emp, comp, chave: 'piscofins', nome: 'PIS e COFINS', limpar: () => { delete SESS[emp.id + '|' + comp]; apagarLocal(chaveLocal('sped-contrib', emp.id, comp)); }, depois: async () => desenha(await landing()) });
  function cartaoGuias(guias, comp) {
    if (!guias?.length) return null;
    const per = comp ? comp.split('-').reverse().join('/') : '';
    return h('div', { class: 'card cxguias' }, h('b', null, 'Guias a pagar (DARF)'),
      ...guias.map((g) => h('div', { class: 'cxg' }, h('div', { class: 'cxgc' }, h('span', { class: 'cod' }, g.receita + '-01'), h('div', null, h('b', null, g.nome), h('small', null, `Código ${g.receita}-01 · PA ${per} · vence ${dataBR(g.venc)}`))), h('div', { class: 'cxgv' }, h('b', { class: 'num' }, brl(g.valor)), h('div', { class: 'cxgb' }, h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { try { navigator.clipboard.writeText(g.valor.toFixed(2).replace('.', ',')); toast('Valor copiado ✓'); } catch { /* */ } } }, 'Copiar valor'), h('button', { class: 'btn ghost sm', type: 'button', onclick: () => enviarGuiaModulo(S, { empresa: emp, titulo: `DARF ${g.receita}-01 · ${g.nome}`, comp, venc: g.venc, valor: g.valor, codigos: [g.receita] }) }, 'Enviar ao cliente'))))),
      h('ol', { class: 'cxpassos' }, h('li', null, 'No MIT (DCTFWeb), informe o PIS/Pasep não cumulativo (6912-01) e a COFINS não cumulativa (5856-01) do período.'), h('li', null, 'Transmita a DCTFWeb do mês.'), h('li', null, `Emita o DARF pela própria DCTFWeb e pague até ${dataBR(guias[0].venc)}.`)));
  }
  function cartaoConsolidacao(c) {
    if (!c) return null;
    const l = (rot, p, co, cls) => h('tr', { class: cls || '' }, h('td', null, rot), h('td', { class: 'r num' }, brl(p)), h('td', { class: 'r num' }, brl(co)));
    return h('div', { class: 'dcard' }, h('h4', null, 'Consolidação matriz + filiais'), h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
      h('tbody', null, l('Débitos', c.deb.pis, c.deb.cof), l('Créditos', c.cred.pis, c.cred.cof), l('A recolher', c.rec.pis, c.rec.cof, 'tot'))));
  }

  // ------------------------------------------------------------ salvar
  async function salvar(F, status = 'rascunho') {
    const K = F.seguir ? F.K : F.Kc;
    const demo = demoInfo(F, K);
    const reg0 = { id: F.reg?.id, empresa_id: emp.id, competencia: F.comp + '-01', modo: 'manual', status,
      dados: { modulo: 'piscofins', P: F.P, seguir: F.seguir, arquivo: F.nome, sped: F.sped ? { cnpj: F.sped.cnpj, estab: F.sped.estab, vendas: F.sped.vendas, energia: F.sped.energia || null, nome: F.sped.nome } : null, faturasEnergia: F.faturasEnergia || null, eventos: F.eventos, fiscal: F.fiscal || null, escrit: F.escrit || null, contasF: F.contasF || null, consertado: F.consertado || null },
      resultado: { demo, guias: guiasDe(F, K), cons: { deb: K.cons.deb, cred: K.cons.cred, rec: K.cons.rec }, pis: c2(K.cons.rec.pis), cofins: c2(K.cons.rec.cof), txt: !!F.consertado } };
    // o banco devolve só o id: o registro completo (competência, status, demonstrativo) fica com o que foi salvo
    const { id } = await S.store.salvarApuracao(reg0); const reg = { ...reg0, id };
    F.reg = reg; F.salvoEm = new Date();
    return reg;
  }

  // ------------------------------------------------------------ montar a partir dos arquivos
  // uma apuração por competência: reaproveita a que já existe (rascunho ou concluída)
  async function regDoMes(comp) {
    const l = (await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => [])).filter((r) => String(r.competencia).slice(0, 7) === comp);
    return l.find((r) => r.status === 'concluida') || l[0] || null;
  }
  async function montar({ P, nome, sped = null, reg = null, seguir = true, eventos = null, salvarAgora = true }) {
    const K = calcular(P, { seguirPlanilha: true }), Kc = calcular(P, { seguirPlanilha: false });
    const comp = P.comp || S.comp; const chave = emp.id + '|' + comp; const ant = SESS[chave];
    const F = SESS[chave] = { P, K, Kc, nome, sped, reg, seguir, comp, aba: 'cons', eventos: eventos || [], difSped: conferirSped(P, sped), arqSped: ant && (!reg || ant.reg?.id === reg.id) ? ant.arqSped : null, fiscal: null, versoesFiscal: null };
    if (salvarAgora) await salvar(F).catch((e) => toast('Não foi possível salvar: ' + e.message));
    return F;
  }
  async function abrirReg(reg) {
    const P = reg.dados?.P; if (!P) { toast('Apuração sem a planilha guardada.'); return landing(); }
    const s0 = SESS[emp.id + '|' + String(reg.competencia).slice(0, 7)];
    if (s0 && s0.reg?.id === reg.id) return trabalho(s0);
    const F = await montar({ P, nome: reg.dados.arquivo, sped: reg.dados.sped ? { ...reg.dados.sped, compras: {} } : null, reg, seguir: reg.dados.seguir !== false, eventos: reg.dados.eventos || [], salvarAgora: false });
    F.fiscal = reg.dados.fiscal || null; F.escrit = reg.dados.escrit || null; F.contasF = reg.dados.contasF || null; F.consertado = reg.dados.consertado || null; F.faturasEnergia = reg.dados.faturasEnergia || null;
    // cálculo atualizado (ex.: compensações por PER/DCOMP): o resultado e as guias guardados passam a valer o novo valor
    const Kn = F.seguir ? F.K : F.Kc;
    if (reg.resultado && (Math.abs(c2(Kn.cons.rec.pis) - c2(reg.resultado.pis || 0)) > 0.004 || Math.abs(c2(Kn.cons.rec.cof) - c2(reg.resultado.cofins || 0)) > 0.004)) {
      F.eventos.push(evento(`Recalculado com as compensações por PER/DCOMP: PIS ${brl(Kn.cons.rec.pis)} · COFINS ${brl(Kn.cons.rec.cof)}`, 'apura.'));
      try { await salvar(F, reg.status === 'concluida' ? 'concluida' : 'rascunho'); if (reg.status === 'concluida') await lancarGuias(F, Kn, { silencioso: true }); } catch (e) { toast('Não foi possível atualizar: ' + e.message); }
    }
    return trabalho(F);
  }

  // ------------------------------------------------------------ faturas de energia (PDF ou .zip com PDFs): lê e guarda só os números
  async function lerFaturasEnergia(arqs, P, prog = () => {}) {
    const raiz = String(P.cnpj || emp.cnpj || '').slice(0, 8);
    const pdfs = [];
    const abreZip = async (bytes, nivel = 0) => { for (const z of await lerZip(bytes)) { if (/\.pdf$/i.test(z.nome)) pdfs.push({ nome: z.nome.split('/').pop(), bytes: z.bytes }); else if (/\.zip$/i.test(z.nome) && nivel < 2) await abreZip(z.bytes, nivel + 1); } };
    for (const a of arqs) {
      const b = new Uint8Array(await a.arrayBuffer());
      if (/\.zip$/i.test(a.name)) await abreZip(b).catch(() => toast(`Não consegui abrir ${a.name}.`)); else pdfs.push({ nome: a.name, bytes: b });
    }
    const out = [];
    for (let i = 0; i < pdfs.length; i++) {
      prog(i + 1, pdfs.length);
      try { out.push(lerFatura(linhasDasPaginas(await textoDoPdf(pdfs[i].bytes)), pdfs[i].nome, raiz)); }
      catch { out.push({ arquivo: pdfs[i].nome, legivel: false, motivo: 'não deu para abrir o PDF' }); }
    }
    if (!pdfs.length) toast('Nenhum PDF de fatura de energia encontrado.');
    return out;
  }
  function confEnergia(F, k) {
    if (!F.faturasEnergia?.length) return null;
    const raiz = String(F.P.cnpj || emp.cnpj || '').slice(0, 8);
    const msuf = String(F.P.cnpj || emp.cnpj || '').slice(8);
    const fil = k.fil.map((f) => ({ suf: f.suf, rot: f.rot, energia: f.S }));
    if (msuf && !fil.some((f) => f.suf === msuf)) fil.unshift({ suf: msuf, rot: 'Matriz', energia: F.P.compCred?.energia?.G || 0 });
    return conferirEnergia({ raiz, filiais: fil, faturas: F.faturasEnergia, sped: F.sped?.energia || null });
  }

  // ------------------------------------------------------------ importar: três campos e “Apurar”
  function telaImportar(F0 = null) {
    const A = { xl: null, ctb: F0?.arqSped || null, fis: [], en: [] };
    const st = h('div', { class: 'small muted', id: 'pc-st', style: { marginTop: '12px', minHeight: '18px' } });
    const barra = h('div', { class: 'nfprog', style: { display: 'none' } }, h('i', { style: { width: '0%' } }));
    const btn = h('button', { class: 'btn primary', id: 'pc-apurar', disabled: true, onclick: () => apurar() }, F0 ? 'Apurar de novo' : 'Apurar');
    const atual = () => { btn.disabled = !(A.xl || F0); };
    function campo({ id, n, titulo, sub, aceita, multi, obrig, jaTem, extra = null }) {
      const nome = h('div', { class: 'pcslot-arq' });
      const marca = () => {
        const arqs = id === 'xl' ? (A.xl ? [A.xl] : []) : id === 'ctb' ? (A.ctb ? [A.ctb] : []) : A[id];
        caixa.classList.toggle('ok', !!arqs.length || !!jaTem);
        nome.replaceChildren(arqs.length ? h('span', null, '✓ ', arqs.length > 1 ? `${arqs.length} arquivos` : arqs[0].name, h('button', { class: 'lnk', type: 'button', onclick: (e) => { e.stopPropagation(); if (id === 'xl') A.xl = null; else if (id === 'ctb') A.ctb = null; else A[id] = []; marca(); atual(); } }, 'tirar')) : jaTem ? h('span', null, '✓ ', jaTem, h('small', { class: 'muted' }, ' (já importado)')) : h('span', { class: 'muted' }, obrig ? 'obrigatório' : 'opcional'));
      };
      const pega = (files) => { const l = [...files].filter((f) => aceita.test(f.name)); if (!l.length) { toast('Arquivo não aceito neste campo.'); return; } if (id === 'xl') A.xl = l[0]; else if (id === 'ctb') A.ctb = l[0]; else A[id] = [...A[id], ...l]; marca(); atual(); };
      const inp = h('input', { type: 'file', multiple: !!multi, accept: id === 'xl' ? '.xlsx' : id === 'en' ? '.pdf,.zip' : '.txt,.zip', style: { display: 'none' }, onchange: (e) => { pega(e.target.files); e.target.value = ''; } });
      const caixa = h('div', { class: 'pcslot', id: 'pc-slot-' + id, tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); caixa.classList.add('over'); }, ondragleave: () => caixa.classList.remove('over'), ondrop: (e) => { e.preventDefault(); caixa.classList.remove('over'); pega(e.dataTransfer.files); } },
        h('span', { class: 'pcslot-n' }, n), h('div', { class: 'pcslot-t' }, h('b', null, titulo), h('small', null, sub), extra), nome, inp);
      marca();
      return caixa;
    }
    async function apurar() {
      btn.disabled = true; barra.style.display = 'block'; const prog = (p, t) => { barra.firstChild.style.width = Math.round(p * 100) + '%'; st.textContent = t; };
      try {
        let P = F0?.P || null, nome = F0?.nome || '';
        if (A.xl) { prog(0.02, 'Lendo a planilha…'); P = lerPlanilhaPC(await lerPasta(new Uint8Array(await A.xl.arrayBuffer()))); nome = A.xl.name; }
        if (!P) { st.textContent = 'Anexe a planilha de apuração (.xlsx).'; btn.disabled = false; return; }
        if (P.cnpj && emp.cnpj && P.cnpj.slice(0, 8) !== String(emp.cnpj).slice(0, 8)) { st.textContent = `A planilha é de outra empresa (CNPJ ${fmtCNPJ(P.cnpj)}).`; btn.disabled = false; return; }
        let sped = A.xl ? null : F0?.sped || null, arq = A.ctb;
        if (arq && /\.zip$/i.test(arq.name)) { prog(0.05, 'Abrindo o .zip do SPED Contribuições…'); const zs = await lerZip(new Uint8Array(await arq.arrayBuffer())); const t = zs.find((z) => /\.txt$/i.test(z.nome)); arq = t ? new File([t.bytes], t.nome) : null; if (!t) toast('Não há .txt no zip do SPED Contribuições.'); }
        if (arq && arq !== F0?.arqSped) {
          sped = await lerContribGrande(arq, (p) => prog(0.05 + p * 0.55, `Lendo o SPED Contribuições… ${Math.round(p * 100)}%`)).catch((e) => { toast('SPED Contribuições não lido: ' + e.message); return null; });
          if (sped && P.cnpj && sped.cnpj && sped.cnpj.slice(0, 8) !== P.cnpj.slice(0, 8)) { toast('O SPED Contribuições é de outra empresa: não foi usado.'); sped = null; arq = null; }
        }
        let versoes = A.xl ? [] : F0?.versoesFiscal || [];
        if (A.fis.length) versoes = [...versoes, ...await lerFiscalFiliais(A.fis, (a, t, nm) => prog(0.6 + (a / t) * 0.38, `Lendo SPED Fiscal ${a} de ${t} · ${nm}`))];
        prog(0.99, 'Apurando…');
        const comp = P.comp || S.comp;
        const reg = (F0 && F0.comp === comp ? F0.reg : null) || await regDoMes(comp);
        const evs = reg?.dados?.eventos || F0?.eventos || [];
        const F = await montar({ P, nome, sped, reg, seguir: F0 ? F0.seguir : true, eventos: [...evs], salvarAgora: false });
        F.arqSped = arq || null; F.versoesFiscal = versoes; F.fiscal = versoes.length ? conferirFiscal(P, versoes) : (A.xl ? null : F0?.fiscal || null);
        // faturas de energia: só os números lidos ficam guardados (o PDF não); a conferência é refeita sempre que a tela abre
        F.faturasEnergia = A.en.length ? await lerFaturasEnergia(A.en, P, (a, t) => prog(0.99, `Lendo fatura de energia ${a} de ${t}…`)) : F0?.faturasEnergia || null;
        F.eventos.push(evento(`${F0 ? 'Arquivos trocados' : 'Arquivos importados'}: planilha (${P.filiais.length} filiais)${sped ? `, SPED Contribuições (${sped.estab.length} estabelecimentos)` : ''}${F.fiscal ? `, SPED Fiscal (${F.fiscal.fiscais} arquivos do mês)` : ''}${A.en.length ? `, faturas de energia (${F.faturasEnergia.length})` : ''}`, S.perfil?.nome));
        await salvar(F).catch((e) => toast('Não foi possível salvar: ' + e.message));
        if (comp !== S.comp) { toast(`A planilha é de ${compLonga(comp)}: o mês do topo mudou para ${compLonga(comp)}.`); SESS._abrir = emp.id + '|' + comp; S.trocarComp?.(comp); if (S.trocarComp) return; }
        desenha(trabalho(F));
      } catch (e) { st.textContent = e.message; btn.disabled = false; }
    }
    const fiscN = F0?.fiscal ? `${F0.fiscal.fiscais} arquivos do mês` : null;
    return h('div', { class: 'vin' }, cabecalho('PIS e COFINS', `${compLonga(F0?.comp || S.comp)} · apuração não cumulativa (Lucro Real) · matriz e filiais`, [h('button', { class: 'btn ghost sm', onclick: async () => desenha(F0 ? trabalho(F0) : await landing()) }, F0 ? '← Voltar à apuração' : '← Competências')]),
      !/real/i.test(emp.regime || '') ? h('div', { class: 'msg warn slim', style: { marginBottom: '14px' } }, `Esta empresa está cadastrada como ${emp.regime || 'sem regime'}. A apuração não cumulativa é do Lucro Real.`) : null,
      h('div', { class: 'card pcimp' },
        campo({ id: 'xl', n: '1', titulo: 'Planilha de apuração do PIS/COFINS', sub: '.xlsx com as abas do mês, FILIAIS e aluguéis', aceita: /\.xlsx$/i, obrig: true, jaTem: F0?.nome, extra: h('button', { class: 'lnk', type: 'button', id: 'pc-baixar-modelo2', style: { alignSelf: 'flex-start', marginTop: '4px' }, onclick: (e) => { e.stopPropagation(); baixarPlanilhaModelo(F0); } }, icon('baixar', 13), ' Baixar planilha modelo') }),
        campo({ id: 'ctb', n: '2', titulo: 'SPED Contribuições do Domínio', sub: '.txt ou .zip · para conferir e gerar o consertado', aceita: /\.(txt|zip)$/i, jaTem: F0?.arqSped ? null : F0?.sped ? 'lido antes (anexe de novo para gerar o consertado)' : null }),
        campo({ id: 'fis', n: '3', titulo: 'SPED Fiscal das filiais', sub: '.txt ou .zip, mesmo com pastas e recibos dentro · vários de uma vez', aceita: /\.(txt|zip)$/i, multi: true, jaTem: fiscN }),
        campo({ id: 'en', n: '4', titulo: 'Faturas de energia', sub: 'PDFs ou um .zip com os PDFs · opcional, só para conferir com a planilha e o SPED Contribuições', aceita: /\.(pdf|zip)$/i, multi: true, jaTem: F0?.faturasEnergia?.length ? `${F0.faturasEnergia.length} fatura${F0.faturasEnergia.length === 1 ? '' : 's'} conferida${F0.faturasEnergia.length === 1 ? '' : 's'}` : null }),
        h('div', { class: 'pcimp-pe' }, h('span', { class: 'small muted' }, 'Anexe o que tiver e clique em Apurar. Só a planilha é obrigatória.'), btn), barra, st),
      h('div', { class: 'card', style: { marginTop: '16px', padding: '18px 22px' } }, h('b', null, 'Como funciona'),
        h('ol', { class: 'small', style: { margin: '10px 0 0 18px', lineHeight: '1.9' } },
          h('li', null, 'O apura. refaz cada conta da planilha (matriz, indústrias e filiais). A planilha manda: onde a fórmula dela for diferente, o valor dela é mantido e a diferença aparece em “Conferências”.'),
          h('li', null, 'Com o SPED Fiscal das filiais, confere vendas e ICMS loja por loja, usando o último arquivo transmitido.'),
          h('li', null, 'Com o SPED Contribuições do Domínio, gera o arquivo consertado fechando com a planilha.'))));
  }

  // ------------------------------------------------------------ tela de trabalho
  function trabalho(F) {
    const K = () => (F.seguir ? F.K : F.Kc);
    const corpo = h('div'); const topo = h('div');
    const nConf = () => F.K.alertas.length + (F.fiscal ? F.fiscal.n.anterior + F.fiscal.n.dif : F.difSped.length);
    function desenhaTopo() {
      const k = K(); const pis = c2(k.cons.rec.pis), cof = c2(k.cons.rec.cof);
      const fp = F.P.plan.final; const tot = F.P.plan.apc?.recTot?.v ?? (F.P.plan.apc?.rec ? F.P.plan.apc.rec.pis + F.P.plan.apc.rec.cof : null);
      const bate = fp ? Math.abs(pis - c2(fp.pis)) < 0.005 && Math.abs(cof - c2(fp.cof)) < 0.005 : tot != null ? Math.abs(Math.max(pis, 0) + Math.max(cof, 0) - c2(tot)) < 0.005 : false;
      const X = k.perdcomp; const subPC = (t) => (X?.quita?.[t] > 0.004 ? h('span', { class: 'small', style: { opacity: '.85' } }, c2(k.cons.rec[t]) <= 0 ? `quitado por PER/DCOMP (${brl(X.quita[t])})` : `compensado ${brl(X.quita[t])} por PER/DCOMP`) : null);
      const dPis = c2(F.Kc.cons.rec.pis) - c2(F.K.cons.rec.pis), dCof = c2(F.Kc.cons.rec.cof) - c2(F.K.cons.rec.cof);
      topo.replaceChildren(
        h('div', { class: 'pckpis' },
          h('div', { class: 'card kpi2 big' }, h('small', null, 'PIS a recolher · 6912'), h('strong', { class: 'num', id: 'pc-pis' }, brl(pis)), subPC('pis')),
          h('div', { class: 'card kpi2 big' }, h('small', null, 'COFINS a recolher · 5856'), h('strong', { class: 'num', id: 'pc-cof' }, brl(cof)), subPC('cof')),
          h('div', { class: 'card kpi2' }, h('small', null, 'Total do mês'), h('strong', { class: 'num', id: 'pc-total' }, brl(Math.max(pis, 0) + Math.max(cof, 0))), h('span', { class: 'small muted' }, `vence ${dataBR(vencimentoFederal(F.comp))}`)),
          h('div', { class: 'card kpi2 ' + (F.seguir ? (bate ? 'ok' : 'warn') : 'warn') }, h('small', null, 'Conferência com a planilha'),
            h('strong', { id: 'pc-bate' }, F.seguir ? (bate ? '✓ Bate centavo por centavo' : 'Diferente da planilha') : 'Fórmulas corrigidas'),
            h('span', { class: 'small muted' }, fp ? `Planilha: PIS ${brl(fp.pis)} · COFINS ${brl(fp.cof)}` : tot != null ? `Planilha: total a recolher ${brl(tot)}` : ''))),
        (Math.abs(dPis) > 0.004 || Math.abs(dCof) > 0.004) ? h('div', { class: 'card pcmodo' },
          h('div', null, h('b', null, 'A planilha tem fórmulas que mudam o resultado. '), `Corrigindo, o PIS ${dPis >= 0 ? 'sobe' : 'cai'} ${brl(Math.abs(dPis))} e a COFINS ${dCof >= 0 ? 'sobe' : 'cai'} ${brl(Math.abs(dCof))}. `, h('a', { class: 'lnk', onclick: () => { F.aba = 'conf'; desenhaAbas(); } }, 'Ver os pontos')),
          h('div', { class: 'seg', id: 'pc-modo' }, ...[[true, 'Seguir a planilha'], [false, 'Corrigir fórmulas']].map(([v, t]) => h('button', { type: 'button', class: F.seguir === v ? 'on' : '', onclick: async () => { F.seguir = v; F.eventos.push(evento(v ? 'Voltou a seguir a planilha' : 'Fórmulas da planilha corrigidas', S.perfil?.nome)); desenhaTopo(); desenhaAbas(); await salvar(F).catch(() => {}); } }, t)))) : null);
    }
    const ABAS = [['cons', 'Consolidação'], ['matriz', 'Matriz'], ['filiais', () => `Filiais (${F.P.filiais.length})`], ['sem', 'Créditos sem nota'], ['conf', () => `Conferências (${nConf()})`], ...(F.faturasEnergia?.length ? [['energia', 'Energia']] : [])];
    const abasEl = h('div', { class: 'seg vivo', id: 'pc-abas' });
    function desenhaAbas() {
      abasEl.replaceChildren(...ABAS.map(([id, t]) => h('button', { type: 'button', id: 'pc-aba-' + id, class: F.aba === id ? 'on' : '', onclick: () => { F.aba = id; desenhaAbas(); } }, typeof t === 'function' ? t() : t)));
      if (F.aba === 'energia' && !F.faturasEnergia?.length) F.aba = 'cons';
      corpo.replaceChildren({ cons: abaCons, matriz: abaMatriz, filiais: abaFiliais, sem: abaSem, conf: abaConf, energia: abaEnergia }[F.aba]());
    }
    // consolidação
    function abaCons() {
      const k = K();
      const bloco = (titulo, a, sub) => h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, titulo), sub ? h('small', null, sub) : null),
        h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
          h('tbody', null, h('tr', null, h('td', null, 'Débitos'), h('td', { class: 'r num' }, brl(a.deb.pis)), h('td', { class: 'r num' }, brl(a.deb.cof))),
            h('tr', null, h('td', null, 'Créditos'), h('td', { class: 'r num' }, brl(a.cred.pis)), h('td', { class: 'r num' }, brl(a.cred.cof))),
            a.rec && (a.comp?.pis || a.comp?.cof) ? h('tr', null, h('td', null, 'Quitado por PER/DCOMP'), h('td', { class: 'r num' }, '− ' + brl(a.comp.pis)), h('td', { class: 'r num' }, '− ' + brl(a.comp.cof))) : null,
            h('tr', { class: 'tot' }, h('td', null, a.rec ? 'A recolher' : 'Saldo'), h('td', { class: 'r num' }, brl(a.rec ? a.rec.pis : a.saldo.pis)), h('td', { class: 'r num' }, brl(a.rec ? a.rec.cof : a.saldo.cof))))));
      return h('div', null, h('div', { class: 'pcgrid3' }, bloco('Matriz', k.matriz, 'matriz e indústrias, por CFOP'), bloco('Filiais', k.filiais, `${F.P.filiais.length} lojas`), bloco('Consolidação', k.cons, 'matriz + filiais · DARF 6912 e 5856')), cartaoPerdcomp(k));
    }
    // compensações por PER/DCOMP: nº de cada uma, lançar outras, e a explicação (vai para o Excel e o demonstrativo)
    function cartaoPerdcomp(k) {
      const X = k.perdcomp; const nomeT = { pis: 'PIS · 6912', cof: 'COFINS · 5856' };
      const recalcular = async (txt) => { F.K = calcular(F.P, { seguirPlanilha: true }); F.Kc = calcular(F.P, { seguirPlanilha: false }); if (txt) F.eventos.push(evento(txt, S.perfil?.nome)); await salvar(F).catch((e) => toast('Não foi possível salvar: ' + e.message)); desenhaTopo(); desenhaAbas(); };
      const novo = { trib: 'cof', valor: '', num: '' };
      const add = h('div', { class: 'pcpd-add', id: 'pc-pd-add', hidden: true },
        h('select', { class: 'input', id: 'pc-pd-trib', onchange: (e) => { novo.trib = e.target.value; } }, h('option', { value: 'pis' }, 'PIS · 6912'), h('option', { value: 'cof', selected: true }, 'COFINS · 5856')),
        h('input', { class: 'input', id: 'pc-pd-valor', placeholder: 'Valor (R$)', inputmode: 'decimal', oninput: (e) => { novo.valor = e.target.value; } }),
        h('input', { class: 'input', id: 'pc-pd-num', placeholder: 'Nº do PER/DCOMP (opcional)', maxlength: 40, oninput: (e) => { novo.num = e.target.value; } }),
        h('button', { class: 'btn primary sm', id: 'pc-pd-salvar', onclick: async () => { const v = Number(String(novo.valor).replace(/\./g, '').replace(',', '.')); if (!(v > 0)) { toast('Informe o valor do PER/DCOMP.'); return; } (F.P.perdcompManual ||= []).push({ id: 'm-' + Date.now().toString(36), trib: novo.trib, valor: c2(v), num: novo.num.trim() }); await recalcular(`PER/DCOMP lançado: ${brl(v)} em ${nomeT[novo.trib]}`); } }, 'Lançar'));
      const linhas = (X?.itens || []).map((i, n) => h('tr', null,
        h('td', null, String(n + 1)),
        h('td', null, h('input', { class: 'input pcpd-num', id: 'pc-pd-num-' + i.id, value: i.num, placeholder: 'nº do PER/DCOMP', maxlength: 40, onchange: async (e) => { if (i.origem === 'manual') { const m = F.P.perdcompManual.find((x) => x.id === i.id); if (m) m.num = e.target.value.trim(); } else (F.P.perdcompNum ||= {})[i.id] = e.target.value.trim(); await recalcular(); } })),
        h('td', null, nomeT[i.trib]), h('td', { class: 'r num' }, brl(i.valor)),
        h('td', null, h('small', { class: 'muted' }, i.origem === 'manual' ? 'lançado no apura.' : 'da planilha (linha Compensar)')),
        h('td', { class: 'r' }, i.origem === 'manual' ? h('button', { class: 'btn ghost sm', title: 'Excluir', onclick: async () => { F.P.perdcompManual = F.P.perdcompManual.filter((x) => x.id !== i.id); await recalcular('PER/DCOMP excluído'); } }, '×') : null)));
      return h('div', { class: 'card pcbloco pcpd', id: 'pc-perdcomp' },
        h('div', { class: 'pcbh' }, h('b', null, 'Compensações (PER/DCOMP)'), h('button', { class: 'btn ghost sm', id: 'pc-pd-novo', onclick: () => { add.hidden = !add.hidden; } }, '+ Lançar PER/DCOMP')),
        add,
        X?.itens.length ? h('div', null,
          h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Nº do PER/DCOMP'), h('th', null, 'Lançado em'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Origem'), h('th', null, ''))), h('tbody', null, ...linhas),
            h('tfoot', null, h('tr', { class: 'tot' }, h('td', null, ''), h('td', null, 'Total'), h('td', null, ''), h('td', { class: 'r num' }, brl(X.total)), h('td', null, ''), h('td', null, '')))),
          h('div', { class: 'pcpd-exp' }, ...explicaPerdcomp(k).map((t) => h('p', null, t))))
          : h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, 'Nenhuma compensação neste mês. Se algum débito de PIS ou COFINS for quitado por PER/DCOMP, lance aqui: o apura. tira do valor a recolher e explica no demonstrativo.'));
    }
    // matriz
    function abaMatriz() {
      const k = K();
      const tab = (titulo, linhas, colI) => h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, titulo)), h('div', { class: 'tcard' }, h('table', { class: 'tbl pctab pccfop' },
        h('colgroup', null, h('col', { style: { width: '60px' } }), h('col'), h('col', { style: { width: '128px' } }), h('col', { style: { width: '104px' } }), h('col', { style: { width: '112px' } }), h('col', { style: { width: '128px' } }), h('col', { style: { width: '100px' } }), h('col', { style: { width: '112px' } })),
        h('thead', null, h('tr', null, h('th', null, 'CFOP'), h('th', null, 'Descrição'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, colI), h('th', { class: 'r' }, 'ICMS'), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
        h('tbody', null, ...linhas.filter((l) => l.H || l.K).map((l) => h('tr', { title: l.pH && l.pH.length > 1 ? 'Valor = ' + l.pH.map((x) => brl(x)).join(' + ') + ' (matriz + indústria)' : '' }, h('td', { class: 'num' }, h('b', null, l.cfop)), h('td', null, h('div', { class: 'pcdesc' }, l.nome)), h('td', { class: 'r num' }, brl(l.H)), h('td', { class: 'r num' }, brl(l.I)), h('td', { class: 'r num' }, brl(l.J)), h('td', { class: 'r num' }, brl(l.K)), h('td', { class: 'r num' }, brl(l.M)), h('td', { class: 'r num' }, brl(l.O))))))));
      const compTab = (titulo, comp, P0, ordem) => h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, titulo)), h('table', { class: 'tbl pctab' },
        h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
        h('tbody', null, ...ordem.filter((kk) => comp[kk]).map((kk) => { const al = F.K.alertas.find((a) => a.tipo === 'formula' && a.onde.startsWith(P0[kk]?.rotulo || '#')); return h('tr', { class: al ? 'pcal' : '' }, h('td', null, P0[kk]?.rotulo || kk, al ? h('span', { class: 'pill amber', style: { marginLeft: '8px', fontSize: '11px' } }, 'fórmula da planilha') : null), h('td', { class: 'r num' }, brl(comp[kk].G)), h('td', { class: 'r num' }, brl(comp[kk].H)), h('td', { class: 'r num' }, brl(comp[kk].I))); }),
          h('tr', { class: 'tot' }, h('td', null, 'Total'), h('td', { class: 'r num' }, brl(ordem.reduce((t, kk) => t + (comp[kk]?.G || 0), 0))), h('td', { class: 'r num' }, brl(ordem.reduce((t, kk) => t + (comp[kk]?.H || 0), 0))), h('td', { class: 'r num' }, brl(ordem.reduce((t, kk) => t + (comp[kk]?.I || 0), 0)))))));
      return h('div', null,
        tab('Créditos sobre compras (por CFOP)', k.cred, 'IPI'),
        compTab('Composição dos créditos', k.comp, F.P.compCred, ['industrializacao', 'comercializacao', 'insumos', 'fretes', 'energia', 'dev_ind', 'dev_com', 'aluguel_maq', 'servicos_pj', 'depreciacao', 'estoque']),
        tab('Débitos sobre saídas (por CFOP)', k.deb, 'ICMS ST'),
        compTab('Composição dos débitos', k.compD, F.P.compDeb, ['venda_ind', 'venda_terc', 'dev_comp_ind', 'dev_comp_com', 'baixa', 'financeiras']));
    }
    // filiais
    function abaFiliais() {
      const k = K(); let busca = '';
      const cad = new Map((S.todasEmpresas || []).map((e) => [String(e.cnpj).slice(8), e]));
      const nomeF = (f) => F.P.cnpjs.find((c) => c.cnpj.slice(8) === f.suf)?.rot || '';
      const erro = new Set(F.K.alertas.filter((a) => a.tipo === 'filial').map((a) => a.onde.replace('Filial ', '')));
      const dif = new Map(F.difSped.map((d) => [d.rot, d]));
      const tb = h('tbody');
      const linhas = () => k.fil.filter((f) => !busca || f.rot.includes(busca) || nomeF(f).toLowerCase().includes(busca));
      const desenhaL = () => tb.replaceChildren(...linhas().map((f) => h('tr', { class: 'clk' + (erro.has(f.rot) ? ' pcal' : ''), onclick: () => detalheFilial(f) },
        h('td', null, h('b', null, f.rot), h('small', { class: 'muted', style: { display: 'block' } }, [nomeF(f), F.P.cnpjs.find((c) => c.cnpj.slice(8) === f.suf)?.uf].filter(Boolean).join(' · ')), erro.has(f.rot) ? h('span', { class: 'pill amber', style: { fontSize: '10.5px' } }, 'fórmula') : null, dif.has(f.rot) && !F.fiscal ? h('span', { class: 'pill', style: { fontSize: '10.5px', marginLeft: '4px' } }, '≠ SPED Contrib.') : null, f.semMov ? h('span', { class: 'pill', style: { fontSize: '10.5px' } }, 'sem mov.') : null, pillFiscal(f.rot)),
        h('td', { class: 'r num' }, brl(f.B)), h('td', { class: 'r num' }, brl(f.C)), h('td', { class: 'r num' }, brl(f.D)), h('td', { class: 'r num' }, brl(f.E)), h('td', { class: 'r num' }, brl(f.F)),
        h('td', { class: 'r num' }, brl(f.K + f.O + f.S)), h('td', { class: 'r num' }, brl(f.L + f.P + f.T)), h('td', { class: 'r num' }, brl(f.M + f.Q + f.U)))));
      desenhaL();
      const FT = k.FT;
      return h('div', { class: 'card pcbloco' },
        h('div', { class: 'pcbh' }, h('b', null, 'Filiais'), h('input', { class: 'input', id: 'pc-busca', placeholder: 'Buscar filial (0002-56, FL 21…)', style: { maxWidth: '280px' }, oninput: (e) => { busca = e.target.value.trim().toLowerCase(); desenhaL(); } })),
        h('div', { class: 'tcard' }, h('table', { class: 'tbl pctab pcfil' },
          h('colgroup', null, h('col', { style: { width: '170px' } }), ...Array(8).fill(0).map(() => h('col'))),
          h('thead', null, h('tr', null, h('th', null, 'Filial'), h('th', { class: 'r' }, 'Vendas'), h('th', { class: 'r' }, 'ICMS'), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'), h('th', { class: 'r' }, 'Base créditos'), h('th', { class: 'r' }, 'Créd. PIS'), h('th', { class: 'r' }, 'Créd. COFINS'))),
          tb, h('tfoot', null, h('tr', { class: 'tot' }, h('td', null, 'Total'), h('td', { class: 'r num' }, brl(FT.B)), h('td', { class: 'r num' }, brl(FT.C)), h('td', { class: 'r num' }, brl(FT.D)), h('td', { class: 'r num' }, brl(FT.E)), h('td', { class: 'r num' }, brl(FT.F)), h('td', { class: 'r num' }, brl(FT.K + FT.O + FT.S)), h('td', { class: 'r num' }, brl(FT.L + FT.P + FT.T)), h('td', { class: 'r num' }, brl(FT.M + FT.Q + FT.U)))))));
    }
    function detalheFilial(f) {
      const al = F.K.alertas.find((a) => a.tipo === 'filial' && a.onde === 'Filial ' + f.rot); const d = F.difSped.find((x) => x.rot === f.rot);
      const l = (r, a, b2, c3) => h('tr', null, h('td', null, r), h('td', { class: 'r num' }, brl(a)), h('td', { class: 'r num' }, brl(b2)), h('td', { class: 'r num' }, brl(c3)));
      abrirModal(`Filial ${f.rot}`, [
        h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
          h('tbody', null, l(`Vendas ${brl(f.B)} − ICMS ${brl(f.C)}`, f.D, f.E, f.F), l(`Compras ${brl(f.H)} − IPI ${brl(f.I)} − ICMS ${brl(f.J)}`, f.K, f.L, f.M), l('Aluguel (PJ)', f.O, f.P, f.Q), l('Energia', f.S, f.T, f.U))),
        al ? h('div', { class: 'msg warn slim', style: { marginTop: '12px' } }, h('b', null, 'Planilha: '), al.texto, '. ', ...al.itens.map((i) => h('div', { class: 'small' }, `${i.nome}: planilha ${brl(i.planilha)} · cálculo ${brl(i.correto)} (${brl(i.dif)})`))) : null,
        d ? h('div', { class: 'msg slim', style: { marginTop: '12px' } }, h('b', null, 'SPED Contribuições: '), d.tipo === 'sem_sped' ? 'sem notas desta filial no arquivo.' : `vendas ${brl(d.sped.vendas)} e ICMS ${brl(d.sped.icms)} (planilha: ${brl(d.planilha.vendas)} e ${brl(d.planilha.icms)}). A planilha manda.`) : null,
      ]);
    }
    // energia: fatura × planilha × SPED Contribuições, filial por filial (só confere; nada é mudado)
    function abaEnergia() {
      const R = confEnergia(F, K()); if (!R) return h('div');
      const comSped = !!F.sped?.energia;
      const resumo = [R.n.bate ? `${R.n.bate} bate${R.n.bate === 1 ? '' : 'm'}` : null, R.n.dif ? `${R.n.dif} com diferença` : null, R.n.semFatura ? `${R.n.semFatura} sem fatura` : null, R.n.soltas ? `${R.n.soltas} fatura${R.n.soltas === 1 ? '' : 's'} sem filial` : null].filter(Boolean).join(' · ');
      return h('div', null,
        h('div', { class: 'card pcbloco', id: 'pc-energia' },
          h('div', { class: 'pcbh' }, h('b', null, 'Energia'), h('small', null, `${R.faturas} fatura${R.faturas === 1 ? '' : 's'} lida${R.faturas === 1 ? '' : 's'}${resumo ? ' · ' + resumo : ''}`)),
          !comSped ? h('div', { class: 'msg slim', style: { margin: '0 0 10px' } }, 'Sem o SPED Contribuições anexado nesta apuração: a conferência é só fatura × planilha.') : null,
          !R.linhas.length ? h('div', { class: 'small muted', style: { padding: '8px 0' } }, 'Nenhuma fatura deu para ler. Veja a lista abaixo.') : h('div', { class: 'tcard' }, h('table', { class: 'tbl pctab' },
            h('thead', null, h('tr', null, h('th', null, 'Filial'), h('th', { class: 'r' }, 'Fatura'), h('th', { class: 'r' }, 'Planilha'), h('th', { class: 'r' }, 'SPED Contribuições'), h('th', null, 'Situação'))),
            h('tbody', null, ...R.linhas.map((l) => h('tr', { class: l.cor === 'amber' ? 'pcal' : '' },
              h('td', null, h('b', null, l.rot), l.semCnpj ? h('small', { class: 'muted', style: { display: 'block' } }, 'sem o CNPJ da empresa na fatura') : null),
              h('td', { class: 'r num' }, l.fatura ? brl(l.fatura.total) : '—', l.fatura && l.fatura.liquido !== l.fatura.total ? h('small', { class: 'muted', style: { display: 'block' } }, `sem ilum. pública, multa e juros: ${brl(l.fatura.liquido)}`) : null, l.fatura?.n > 1 ? h('small', { class: 'muted', style: { display: 'block' } }, `${l.fatura.n} faturas`) : null),
              h('td', { class: 'r num' }, l.planilha == null ? '—' : brl(l.planilha)),
              h('td', { class: 'r num' }, !comSped || l.sped == null ? '—' : brl(l.sped)),
              h('td', null, h('span', { class: 'pill ' + l.cor }, l.situacao), l.bateCom ? h('small', { class: 'muted', style: { display: 'block', marginTop: '3px' } }, `com o ${l.bateCom === 'total a pagar' ? 'total a pagar' : 'total ' + l.bateCom}`) : null))))))),
        R.ilegiveis.length ? h('div', { class: 'card pcbloco', id: 'pc-energia-ileg' }, h('div', { class: 'pcbh' }, h('b', null, 'Faturas que não deu para ler'), h('small', null, String(R.ilegiveis.length))),
          ...R.ilegiveis.map((x) => h('div', { class: 'small', style: { padding: '6px 0' } }, h('b', null, x.arquivo), ': ', x.motivo, '.'))) : null);
    }
    // créditos sem nota
    function abaSem() {
      const k = K(); const cc = F.P.compCred;
      const itens = [['energia', 'Energia elétrica (matriz)'], ['aluguel_maq', 'Aluguel de máquinas'], ['servicos_pj', 'Serviços de pessoa jurídica'], ['depreciacao', 'Depreciação do ativo imobilizado'], ['estoque', 'Estoque de abertura (0,65% e 3%)']];
      const filEn = k.fil.filter((f) => f.S > 0).length;
      return h('div', { class: 'pcgrid2' },
        h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, 'Matriz')), h('table', { class: 'tbl pctab' },
          h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'Base'), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
          h('tbody', null, ...itens.map(([kk, rot]) => h('tr', null, h('td', null, rot), h('td', { class: 'r num' }, brl(cc[kk]?.G || 0)), h('td', { class: 'r num' }, brl(k.comp[kk]?.H || 0)), h('td', { class: 'r num' }, brl(k.comp[kk]?.I || 0))))))),
        h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, `Aluguéis de PJ · ${F.P.alugueis.length} lojas`), h('small', null, `energia informada em ${filEn} filiais`)),
          h('div', { class: 'tcard' }, h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, 'Filial'), h('th', null, 'Locador'), h('th', { class: 'r' }, 'Valor'))),
            h('tbody', null, ...F.P.alugueis.map((a) => h('tr', null, h('td', null, h('b', null, a.filial), h('small', { class: 'muted', style: { display: 'block' } }, `${a.uf} · ${a.loja}`)), h('td', null, h('div', { class: 'pcdesc' }, a.titular), h('small', { class: 'muted' }, a.cnpj)), h('td', { class: 'r num' }, brl(a.valor))))),
            h('tfoot', null, h('tr', { class: 'tot' }, h('td', null, 'Total'), h('td'), h('td', { class: 'r num' }, brl(F.P.alugueis.reduce((t, a) => t + a.valor, 0)))))))));
    }
    // conferências
    function abaConf() {
      const al = F.K.alertas;
      const grupo = (titulo, lst, render) => (lst.length ? h('div', { class: 'card pcbloco' }, h('div', { class: 'pcbh' }, h('b', null, titulo), h('small', null, `${lst.length}`)), ...lst.map(render)) : null);
      const fil = al.filter((a) => a.tipo === 'filial'), form = al.filter((a) => a.tipo === 'formula' || a.tipo === 'intervalo' || a.tipo === 'fora'), aten = al.filter((a) => a.tipo === 'estoque' || a.tipo === 'insumos' || a.tipo === 'digitado');
      const efeito = fil.reduce((t, a) => ({ pis: t.pis + a.efeito.pis, cof: t.cof + a.efeito.cof }), { pis: 0, cof: 0 });
      return h('div', null,
        grupo(`Filiais com fórmula diferente${fil.length ? ` · efeito no débito: PIS ${brl(-efeito.pis)} e COFINS ${brl(-efeito.cof)}` : ''}`, fil, (a) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, a.onde), h('span', { class: 'small muted' }, ` · ${a.celula}`), h('div', { class: 'small' }, a.texto)),
          h('div', { class: 'pcvals' }, ...a.itens.slice(0, 3).map((i) => h('div', { class: 'small' }, `${i.nome}: planilha ${brl(i.planilha)} · cálculo ${brl(i.correto)}`))))),
        grupo('Fórmulas da planilha', form, (a) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, a.onde), a.celula ? h('span', { class: 'small muted' }, ` · ${a.celula}`) : null, h('div', { class: 'small' }, a.texto || (a.formula ? `fórmula “=${a.formula}”` : ''))),
          a.planilha !== undefined ? h('div', { class: 'pcvals' }, h('div', { class: 'small' }, `planilha ${brl(a.planilha)}`), h('div', { class: 'small' }, `cálculo ${brl(a.correto)}`), h('b', { class: 'small' }, `diferença ${brl(a.dif)}`)) : null)),
        grupo('Pontos de atenção', aten, (a) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, a.onde), h('div', { class: 'small' }, a.texto)))),
        blocoFiscal(),
        F.fiscal ? (F.difSped.length ? h('div', { class: 'msg slim' }, `O SPED Contribuições do Domínio difere da planilha em ${F.difSped.length} filiais. Com o SPED Fiscal anexado, a conferência acima é a que vale (o Domínio conta a baixa de estoque e versões antigas).`) : null) : F.sped ? grupo(`SPED Contribuições × planilha (a planilha manda)`, F.difSped, (d) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, `Filial ${d.rot}`), h('div', { class: 'small' }, d.tipo === 'sem_sped' ? 'sem notas no SPED' : `vendas no SPED ${brl(d.sped.vendas)} · ICMS ${brl(d.sped.icms)}`)), h('div', { class: 'pcvals' }, h('div', { class: 'small' }, `planilha ${brl(d.planilha.vendas)} · ICMS ${brl(d.planilha.icms)}`), h('b', { class: 'small' }, `diferença ${brl(d.dif)}`)))) : h('div', { class: 'msg slim' }, 'Importe o SPED Contribuições do mês junto com a planilha para conferir loja por loja e cadastrar as filiais.'),
        !al.length && !F.difSped.length && !F.fiscal ? h('div', { class: 'card allok' }, h('div', { class: 'big' }, '✓'), h('b', null, 'Nada a conferir.')) : null);
    }
    // SPED Fiscal das filiais
    function pillFiscal(rot) {
      const x = F.fiscal?.filiais.find((y) => y.rot === rot); if (!x || x.status === 'falta' || x.status === 'sem_mov') return null;
      const m = { bate: ['green', '✓ SPED Fiscal'], anterior: ['amber', 'substituto depois'], dif: ['amber', '≠ SPED Fiscal'] }[x.status];
      return h('span', { class: 'pill ' + m[0], style: { fontSize: '10.5px', marginLeft: '4px' } }, m[1]);
    }
    function blocoFiscal() {
      if (!F.fiscal) return h('div', { class: 'card pcbloco pcfisc0' }, h('div', { class: 'pcbh' }, h('b', null, 'SPED Fiscal das filiais'), h('button', { class: 'btn ghost sm', onclick: importarFiscal }, icon('upload', 14), 'Importar')), h('div', { class: 'small muted' }, 'Solte os SPED Fiscal das filiais (soltos ou em .zip, mesmo com pastas e recibos dentro). O apura. acha cada filial pelo CNPJ, usa o último arquivo transmitido e confere vendas e ICMS com a planilha.'));
      const X = F.fiscal; const ant = X.filiais.filter((x) => x.status === 'anterior'), dif = X.filiais.filter((x) => x.status === 'dif'), falta = X.filiais.filter((x) => x.status === 'falta');
      return h('div', { class: 'card pcbloco', id: 'pc-fiscal' },
        h('div', { class: 'pcbh' }, h('b', null, 'SPED Fiscal das filiais × planilha'), h('button', { class: 'btn ghost sm', onclick: importarFiscal }, icon('upload', 14), 'Importar mais')),
        h('div', { class: 'pcfk' }, ...[['ok', X.n.bate, 'batem com o último SPED'], ['warn', X.n.anterior, 'batem com versão anterior'], ['warn', X.n.dif, 'diferentes'], ['', X.n.falta, 'sem SPED Fiscal']].map(([c, v, t]) => h('div', { class: 'pcfkc ' + c }, h('strong', null, String(v)), h('small', null, t)))),
        ant.length ? h('div', { class: 'pcsub' }, h('b', null, 'Substituto transmitido depois da planilha'), h('div', { class: 'small muted' }, `Se a planilha for atualizada: base ${brl(X.efeito.base)} · PIS ${brl(X.efeito.pis)} · COFINS ${brl(X.efeito.cof)}. Hoje vale a planilha.`),
          ...ant.map((x) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, 'Filial ' + x.rot), h('div', { class: 'small muted' }, `planilha = versão de ${dataBR(x.anterior.data.slice(0, 10))} · último SPED de ${dataBR(x.sped.data.slice(0, 10))}`)), h('div', { class: 'pcvals' }, h('div', { class: 'small' }, `vendas ${brl(x.dif.vendas)} · ICMS ${brl(x.dif.icms)}`))))) : null,
        dif.length ? h('div', { class: 'pcsub' }, h('b', null, 'Diferente do SPED Fiscal'), ...dif.map((x) => h('div', { class: 'pcitem' }, h('div', null, h('b', null, 'Filial ' + x.rot), h('div', { class: 'small muted' }, `SPED: vendas ${brl(x.sped.vendas)} · ICMS ${brl(x.sped.icms)}`)), h('div', { class: 'pcvals' }, h('div', { class: 'small' }, `planilha: ${brl(x.planilha.vendas)} · ${brl(x.planilha.icms)}`), h('b', { class: 'small' }, `vendas ${brl(x.dif.vendas)} · ICMS ${brl(x.dif.icms)}`))))) : null,
        falta.length ? h('div', { class: 'pcsub' }, h('b', null, `Faltam ${falta.length} filiais`), h('div', { class: 'small muted pcfalta' }, falta.map((x) => x.rot).join(' · '))) : null,
        X.outrasComp.length ? h('div', { class: 'small muted', style: { marginTop: '10px' } }, `Ignorados por serem de outra competência: ${X.outrasComp.map((o) => `${o.nome.split('/').pop()} (${o.comp.split('-').reverse().join('/')})`).join(', ')}`) : null);
    }
    function importarFiscal() {
      const st = h('div', { class: 'small muted', style: { marginTop: '10px' } }); const bar = h('div', { class: 'nfprog', style: { display: 'none' } }, h('i', { style: { width: '0%' } }));
      const inp = h('input', { type: 'file', multiple: true, accept: '.txt,.zip', style: { display: 'none' }, onchange: (e) => vai(e.target.files) });
      let fecha = null;
      async function vai(files) {
        bar.style.display = 'block';
        const novos = await lerFiscalFiliais([...files], (a, t, nm) => { bar.firstChild.style.width = Math.round((a / t) * 100) + '%'; st.textContent = `Lendo ${a} de ${t} · ${nm}`; });
        F.versoesFiscal = [...(F.versoesFiscal || []), ...novos];
        F.fiscal = conferirFiscal(F.P, F.versoesFiscal);
        F.eventos.push(evento(`SPED Fiscal das filiais: ${F.fiscal.fiscais} arquivo(s) do mês · ${F.fiscal.n.bate} batem · ${F.fiscal.n.anterior} com substituto depois · ${F.fiscal.n.falta} faltando`, S.perfil?.nome));
        await salvar(F).catch(() => {});
        fecha?.(); F.aba = 'conf'; desenhaAbas();
        toast(`${F.fiscal.n.bate + F.fiscal.n.anterior} filiais conferidas pelo SPED Fiscal.`);
      }
      const drop = h('div', { class: 'drop', id: 'pc-fdrop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); vai(e.dataTransfer.files); } },
        icon('upload', 26), h('b', null, 'Solte os SPED Fiscal das filiais'), h('span', null, '.txt ou .zip, mesmo com pastas, recibos e PDFs dentro'), inp);
      fecha = abrirModal('SPED Fiscal das filiais', [drop, bar, st]);
    }
    // SPED Contribuições consertado
    async function gerarConsertado() {
      const st = h('div', { class: 'small muted', style: { marginTop: '10px', minHeight: '18px' } }); const bar = h('div', { class: 'nfprog', style: { display: 'none' } }, h('i', { style: { width: '0%' } }));
      // opções: estoque de abertura e contas contábeis dos créditos sem nota (guardadas para os próximos meses)
      const chave = 'apura.pc.contas.' + emp.id; let guard = {}; try { guard = JSON.parse(localStorage.getItem(chave) || '{}'); } catch { /* */ }
      const contas = { ...(guard.contas || {}), ...(F.contasF || {}) };
      let estoque = F.estoqueModo || guard.estoque || 'f150';
      const temEst = (F.P.compCred.estoque?.G || 0) > 0;
      const rad = (v, t, sub) => h('label', { class: 'pcop' + (estoque === v ? ' on' : '') }, h('input', { type: 'radio', name: 'pc-est', checked: estoque === v, onchange: () => { estoque = v; caixaOp.querySelectorAll('.pcop').forEach((x) => x.classList.toggle('on', x.contains(document.activeElement) || x.querySelector('input').checked)); } }), h('div', null, h('b', null, t), h('small', null, sub)));
      const linhasCta = CONTAS_F.map(([k, rot]) => {
        if (k === 'estoque' && !temEst) return null;
        const PADRAO = { energia: ['99901', 'ENERGIA ELETRICA'], aluguel: ['99902', 'ALUGUEIS DE PREDIOS'], aluguel_maq: ['99903', 'ALUGUEIS DE MAQUINAS E EQUIPAMENTOS'], servicos: ['99904', 'SERVICOS TOMADOS DE PESSOA JURIDICA'], estoque: ['', ''], depreciacao: ['99905', 'DEPRECIACAO DE MAQUINAS E EQUIPAMENTOS'] };
        const c = (contas[k] ||= { cod: '', nome: '' }); if (!c.cod && PADRAO[k]) { c.cod = PADRAO[k][0]; c.nome = PADRAO[k][1]; }
        return h('div', { class: 'pccta' }, h('span', null, ({ energia: 'Energia elétrica', aluguel: 'Aluguéis de prédios (PJ)', aluguel_maq: 'Aluguéis de máquinas e equipamentos', servicos: 'Serviços tomados de PJ (insumo)', depreciacao: 'Depreciação de máquinas e equipamentos', estoque: 'Estoque de abertura (F150)' })[k] || rot), h('input', { class: 'input', placeholder: 'código', value: c.cod, oninput: (e) => { c.cod = e.target.value.trim(); } }), h('input', { class: 'input', placeholder: 'nome da conta (se não existir no 0500)', value: c.nome, oninput: (e) => { c.nome = e.target.value; } }));
      });
      // tipo da escrituração: original ou retificadora (com o recibo da entrega anterior)
      const esc = { tipo: F.escrit?.tipo || null, recibo: F.escrit?.recibo || '' };
      const recIn = h('input', { class: 'input', id: 'pc-recibo', placeholder: 'número do recibo da escrituração anterior (41 caracteres)', value: esc.recibo, oninput: (e) => { esc.recibo = e.target.value.trim(); st.textContent = ''; avisoRec(); } });
      const recAviso = h('div', { class: 'small', style: { minHeight: '16px', marginTop: '4px' } });
      const avisoRec = () => { const n = esc.recibo.length; recAviso.textContent = esc.tipo !== '1' ? '' : !n ? 'Informe o recibo da última entrega deste mês.' : n !== 41 ? `O recibo tem 41 caracteres; este tem ${n}. Confira antes de gerar.` : '✓ recibo com 41 caracteres'; recAviso.style.color = esc.tipo === '1' && n !== 41 ? '#B7700B' : '#1E8A55'; };
      const caixaRec = h('div', { style: { marginTop: '8px' } }, recIn, recAviso);
      const radT = (v, t, sub) => h('label', { class: 'pcop' + (esc.tipo === v ? ' on' : '') }, h('input', { type: 'radio', name: 'pc-tipo', value: v, checked: esc.tipo === v, onchange: () => { esc.tipo = v; marcaT(); } }), h('div', null, h('b', null, t), h('small', null, sub)));
      const caixaTipo = h('div', { class: 'pcops', id: 'pc-tipo' });
      const marcaT = () => { caixaTipo.replaceChildren(radT('0', 'Original', 'Primeira entrega do mês'), radT('1', 'Retificadora', 'Corrige uma entrega já feita · precisa do recibo')); caixaRec.style.display = esc.tipo === '1' ? 'block' : 'none'; avisoRec(); };
      const detecta = async (arq) => { if (esc.tipo !== null || !arq || /\.zip$/i.test(arq.name)) return; const t = await tipoEscrituracao(arq).catch(() => null); if (t && esc.tipo === null) { esc.tipo = t.tipo; if (!esc.recibo) esc.recibo = t.recibo; recIn.value = esc.recibo; marcaT(); } };
      // serviços de PJ (insumo): um crédito por prestador, a partir das NFS-e tomadas no módulo NFS-e (ou digitadas aqui)
      const totServ = c2(F.P.compCred.servicos_pj?.G || 0);
      const boxServ = h('div', { class: 'pcserv', id: 'pc-serv' });
      const pintaServ = () => {
        const l = F.servPJ || []; const soma = c2(l.filter((x) => x.on).reduce((t, x) => t + (Number(x.valor) || 0), 0)); const dif = c2(totServ - soma);
        boxServ.replaceChildren(
          ...l.map((x, k) => h('div', { class: 'pcserv-l' }, h('input', { type: 'checkbox', checked: x.on, onchange: (e) => { x.on = e.target.checked; pintaServ(); } }),
            h('span', null, h('b', null, x.nome || 'Prestador'), h('small', { class: 'muted' }, x.cnpj ? x.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : 'informe o CNPJ')),
            x.manual ? h('input', { class: 'input', placeholder: 'CNPJ', value: x.cnpj, style: { width: '150px' }, oninput: (e) => { x.cnpj = e.target.value.replace(/\D/g, ''); } }) : null,
            h('input', { class: 'input num', type: 'number', step: '0.01', value: x.valor, style: { width: '120px' }, oninput: (e) => { x.valor = Number(e.target.value) || 0; tSoma(); } }),
            h('button', { type: 'button', class: 'btn ghost sm', title: 'Tirar', onclick: () => { l.splice(k, 1); pintaServ(); } }, '×'))),
          h('div', { class: 'pcserv-t', id: 'pc-serv-soma' }),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { (F.servPJ ||= []).push({ cnpj: '', nome: '', valor: dif > 0 ? dif : 0, on: true, manual: true }); pintaServ(); } }, '+ Prestador'));
        const tSoma = () => { const s2 = c2((F.servPJ || []).filter((x) => x.on).reduce((t, x) => t + (Number(x.valor) || 0), 0)); const d2 = c2(totServ - s2); const el = boxServ.querySelector('#pc-serv-soma'); if (el) { el.textContent = Math.abs(d2) < 0.01 ? `✓ Soma ${brl(s2)} = planilha` : `Soma ${brl(s2)} de ${brl(totServ)} · ${d2 > 0 ? `faltam ${brl(d2)} (vão como ajuste, com o motivo)` : `passou ${brl(-d2)}`}`; el.className = 'pcserv-t ' + (Math.abs(d2) < 0.01 ? 'ok' : 'warn'); } };
        tSoma();
      };
      if (totServ > 0 && !F.servPJ) {
        boxServ.replaceChildren(h('small', { class: 'muted' }, 'Buscando as NFS-e tomadas do mês…'));
        S.store.modulosFeitos(emp.id, 'nfse').catch(() => []).then((regs) => {
          const r = regs.find((x) => String(x.competencia).slice(0, 7) === F.comp); const por = {};
          for (const n of r?.dados?.notas || []) { if (n.tipo !== 'tomada' || !n.prest?.cnpj || String(n.prest.cnpj).length !== 14) continue; const k = n.prest.cnpj; (por[k] ||= { cnpj: k, nome: n.prest.nome || '', valor: 0, on: true }).valor = c2(por[k].valor + (Number(n.vServ) || 0)); }
          F.servPJ = Object.values(por).sort((a, b) => b.valor - a.valor); pintaServ();
        });
      } else if (totServ > 0) pintaServ();
      const caixaOp = h('div', { class: 'pcopts' },
        h('div', null, h('b', { class: 'small' }, 'Tipo da escrituração'), caixaTipo, caixaRec),
        temEst ? h('div', null, h('b', { class: 'small' }, 'Estoque de abertura'), h('div', { class: 'pcops' }, rad('f150', 'No F150 · detalhado', 'Recomendado · base do mês = 1/12 do estoque, como o PVA exige'), rad('ajuste', 'Como ajuste de crédito (M110/M510)', 'Com o motivo descrito'))) : null,
        totServ > 0 ? h('div', { style: { marginTop: '12px' } }, h('b', { class: 'small' }, `Serviços de PJ (insumo) · ${brl(totServ)} na planilha`), h('div', { class: 'small muted' }, 'Cada prestador vira um F100 com o CNPJ dele. Vêm das NFS-e tomadas no módulo NFS-e deste mês; ajuste ou inclua à mão.'), boxServ) : null,
        h('div', { style: { marginTop: '12px' } }, h('b', { class: 'small' }, 'Contas contábeis dos créditos (F100/F120, energia e estoque)'), h('div', { class: 'small muted' }, 'O PVA exige a conta. Se o código não estiver no 0500 do arquivo, o apura. inclui com o nome informado.'), ...linhasCta));
      const chaveSped = chaveLocal('sped-contrib', emp.id, F.comp);
      const inp = h('input', { type: 'file', accept: '.txt,.zip', style: { display: 'none' }, onchange: (e) => { arqEsc = e.target.files[0]; nomeArq.textContent = '✓ ' + arqEsc.name; drop.classList.add('ok'); detecta(arqEsc); guardarLocal(chaveSped, arqEsc); } });
      let arqEsc = F.arqSped || null; const nomeArq = h('span', { class: 'small' }, arqEsc ? '✓ ' + arqEsc.name : '');
      const drop = h('div', { class: 'pcslot' + (arqEsc ? ' ok' : ''), id: 'pc-cdrop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); arqEsc = e.dataTransfer.files[0]; nomeArq.textContent = '✓ ' + arqEsc.name; drop.classList.add('ok'); detecta(arqEsc); } },
        h('span', { class: 'pcslot-n' }, '↑'), h('div', { class: 'pcslot-t' }, h('b', null, 'SPED Contribuições do Domínio'), h('small', { id: 'pc-sped-onde' }, F.arqSped ? 'o que você anexou na apuração' : '.txt ou .zip · fica guardado neste computador até concluir o mês')), h('div', { class: 'pcslot-arq' }, nomeArq), inp);
      let fecha = null;
      async function vai() {
        let arq = arqEsc; if (!arq) { st.textContent = 'Anexe o SPED Contribuições do Domínio.'; return; }
        if (esc.tipo === null) { st.textContent = 'Escolha se a escrituração é original ou retificadora.'; return; }
        if (esc.tipo === '1' && !esc.recibo) { st.textContent = 'Retificadora: informe o número do recibo da escrituração anterior.'; recIn.focus(); return; }
        if (/\.zip$/i.test(arq.name)) { st.textContent = 'Abrindo o .zip…'; const zs = await lerZip(new Uint8Array(await arq.arrayBuffer())); const t = zs.find((z) => /\.txt$/i.test(z.nome)); if (!t) { st.textContent = 'Não há .txt no zip.'; return; } arq = new File([t.bytes], t.nome); }
        // travas: arquivo de outro mês, de outra empresa ou sem as notas (o transmitido baixado do ReceitaNetBX)
        const cab = await cabecalhoContrib(arq).catch(() => null);
        if (!cab) { st.textContent = 'Este arquivo não parece um SPED Contribuições (falta o registro 0000).'; return; }
        if (cab.comp && cab.comp !== F.comp) { st.textContent = `Trava: o arquivo é de ${compBarra(cab.comp)} e esta apuração é de ${compBarra(F.comp)}. Anexe o SPED do mesmo mês da planilha.`; return; }
        if (cab.cnpj && String(cab.cnpj).slice(0, 8) !== String(emp.cnpj).slice(0, 8)) { st.textContent = `Trava: o arquivo é do CNPJ ${cab.cnpj}, de outra empresa.`; return; }
        if (cab.semNotas) { st.textContent = 'Trava: este arquivo não tem as notas (parece o arquivo já transmitido, baixado do ReceitaNetBX). Gere no Domínio o SPED Contribuições completo do mês e anexe aqui.'; return; }
        if (temEst && estoque === 'f150' && !contas.estoque?.cod) { st.textContent = 'Informe a conta contábil do estoque de abertura (o PVA exige a conta no F150).'; return; }
        bar.style.display = 'block'; F.arqSped = arq; F.contasF = contas; F.estoqueModo = estoque; F.escrit = { tipo: esc.tipo, recibo: esc.tipo === '1' ? esc.recibo : '' };
        try { localStorage.setItem(chave, JSON.stringify({ contas, estoque })); } catch { /* */ }
        const nomeTxt = `SPED Contribuicoes consertado ${compBarra(F.comp).replace('/', '-')} - ${emp.razao.slice(0, 30)}.txt`;
        const opts = { estoque, contas, tipo: esc.tipo, recibo: esc.recibo, servicos: (F.servPJ || []).filter((x) => x.on), ufPorCnpj: Object.fromEntries((S.todasEmpresas || []).filter((x) => x.uf).map((x) => [String(x.cnpj), x.uf])) };
        const rodar = (pares, onP) => consertarContrib(arq, F.P, K(), onP, { ...opts, pares });
        const chaveC = 'apura.pc.concil.' + emp.id; let gC = {}; try { gC = JSON.parse(localStorage.getItem(chaveC) || '{}'); } catch { /* */ }
        try {
          const ret = await rodar(gC.pares || {}, (p) => { bar.firstChild.style.width = Math.round(p * 100) + '%'; st.textContent = p < 0.3 ? `Lendo o arquivo… ${Math.round(p * 100)}%` : `Consertando o SPED Contribuições… ${Math.round(p * 100)}%`; });
          fecha?.(); conciliacao(ret, { rodar, nomeTxt, chaveC });
        } catch (e) { st.textContent = 'Não foi possível: ' + e.message; }
      }
      // depois da conciliação: grava o que foi feito e mostra o resultado com o botão de baixar
      async function finalizar(resumo, blob, nomeTxt) {
        F.consertado = { em: new Date().toISOString(), pis: resumo.alvo.pis.rec, cof: resumo.alvo.cof.rec, ajustes: resumo.ajustes, docs: resumo.docs, seguir: F.seguir, concil: resumo.concil };
        F.eventos.push(evento(`SPED Contribuições consertado gerado (${resumo.docs.toLocaleString('pt-BR')} notas) · PIS ${brl(resumo.alvo.pis.rec)} · COFINS ${brl(resumo.alvo.cof.rec)}${resumo.concil?.n ? ` · conciliação: ${resumo.concil.n} diferenças por estabelecimento, ${resumo.concil.notas} pelas notas` : ''}`, S.perfil?.nome));
        await salvar(F).catch(() => {});
        mostraConsertado(resumo, () => baixar(blob, nomeTxt));
      }
      // conciliação por estabelecimento: notas do arquivo × planilha, antes de gerar. Nada vai em bolo: cada diferença sai com o estabelecimento e o motivo.
      function conciliacao(ret, { rodar, nomeTxt, chaveC }) {
        let gC = {}; try { gC = JSON.parse(localStorage.getItem(chaveC) || '{}'); } catch { /* */ }
        const R0 = ret.resumo; const pares = { ...(R0.pares || {}) };
        let naMatriz = Array.isArray(gC.naMatriz) ? gC.naMatriz.slice() : null;
        let C = ret.conciliar({ naMatriz: naMatriz || [] });
        if (naMatriz === null) { naMatriz = C.indSug.slice(); C = ret.conciliar({ naMatriz }); }
        const dec = { ...(F.concil?.comp === F.comp ? F.concil.decisoes || {} : {}) };
        const guarda = () => { try { localStorage.setItem(chaveC, JSON.stringify({ pares, naMatriz })); } catch { /* */ } };
        const fmtC = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
        const sinal = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + brl(Math.abs(x));
        const numLoja = (rot) => parseInt(String(rot).split('-')[0], 10);
        // sugestão de par: mesmo número de loja; senão, vendas quase iguais
        const sugPar = (s0) => C.soArq.find((a) => numLoja(a.rot) === numLoja(s0.rot)) || C.soArq.find((a) => s0.vendas > 0 && Math.abs(a.vendas - s0.vendas) / s0.vendas < 0.03) || null;
        const escPar = {}; for (const s0 of C.semArq) escPar[s0.suf] = sugPar(s0)?.cnpj || '';
        const resumoEl = h('div', { class: 'pccon-res', id: 'pccon-res' });
        const corpoT = h('tbody');
        let filtro = ''; const abertos = new Set();
        const efeitos = () => {
          const d = { pis: { deb: 0, cred: 0 }, cof: { deb: 0, cred: 0 } };
          for (const x of C.linhas) if (dec[x.id] === 'notas') for (const t of ['pis', 'cof']) d[t][x.tipo === 'vendas' ? 'deb' : 'cred'] += x.efeito[t];
          return d;
        };
        const pintaRes = () => {
          const d = efeitos(); const plan = { pis: c2(F.K?.cons?.rec?.pis ?? K().cons.rec.pis), cof: c2(F.K?.cons?.rec?.cof ?? K().cons.rec.cof) };
          const novo = { pis: Math.max(0, c2(plan.pis + d.pis.deb - d.pis.cred)), cof: Math.max(0, c2(plan.cof + d.cof.deb - d.cof.cred)) };
          const muda = Math.abs(novo.pis - plan.pis) > 0.004 || Math.abs(novo.cof - plan.cof) > 0.004;
          const nNotas = C.linhas.filter((x) => dec[x.id] === 'notas').length;
          resumoEl.replaceChildren(
            h('div', { class: 'pccon-k' }, h('small', null, 'Diferenças'), h('b', null, String(C.linhas.length)), h('span', null, `${C.linhas.length - nNotas} pela planilha · ${nNotas} pelas notas`)),
            h('div', { class: 'pccon-k' }, h('small', null, 'PIS a recolher'), h('b', null, brl(novo.pis)), h('span', null, muda ? `planilha ${brl(plan.pis)}` : 'igual à planilha')),
            h('div', { class: 'pccon-k' }, h('small', null, 'COFINS a recolher'), h('b', null, brl(novo.cof)), h('span', null, muda ? `planilha ${brl(plan.cof)}` : 'igual à planilha')),
            muda ? h('div', { class: 'msg warn slim pccon-av' }, h('b', null, 'O valor do mês muda. '), 'Se este mês já foi declarado ou pago, retifique também a DCTFWeb e ajuste a guia.') : null);
        };
        const detalhe = (x) => {
          const ests = x.grupo || [x.cnpj]; const k0 = x.tipo === 'vendas' ? 'v' : 'c'; const por = {}; let canc = { n: 0, v: 0 };
          for (const e of ests) { const d = R0.det?.[e]; if (!d) continue; for (const [cf, o] of Object.entries(d[k0])) { const y = (por[cf] ||= { n: 0, bc: 0 }); y.n += o.n; y.bc += o.bc; } canc = { n: canc.n + d.canc.n, v: canc.v + d.canc.v }; }
          const itens = Object.entries(por).sort((a, b) => b[1].bc - a[1].bc);
          return h('div', { class: 'pccon-det' },
            x.grupo?.length > 1 ? h('div', null, `Matriz junto com: ${x.grupo.filter((e) => e !== F.P.cnpj).map((e) => e.slice(8, 12) + '-' + e.slice(12)).join(', ')}${x.tipo === 'compras' && R0.fretes ? ` · inclui fretes (CT-e) de ${brl(R0.fretes)}` : ''}`) : null,
            x.foraPlan ? h('div', null, 'Este estabelecimento está no arquivo, mas não tem linha na planilha.') : null,
            x.noArq === false ? h('div', null, 'Não há notas deste CNPJ no arquivo. Se a planilha usa outro número para a loja, ligue os dois em "Lojas com número diferente".') : null,
            itens.length ? h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, 'CFOP'), h('th', { class: 'r' }, x.tipo === 'vendas' ? 'Itens de venda' : 'Itens com crédito'), h('th', { class: 'r' }, 'Base nas notas'))),
              h('tbody', null, ...itens.map(([cf, o]) => h('tr', null, h('td', null, cf), h('td', { class: 'r num' }, o.n.toLocaleString('pt-BR')), h('td', { class: 'r num' }, brl(o.bc)))))) : null,
            x.tipo === 'vendas' && canc.n ? h('div', null, `${canc.n.toLocaleString('pt-BR')} nota(s) cancelada(s) ou inutilizada(s) de ${brl(canc.v)}: não entram nas notas. Confira se a planilha somou alguma delas.`) : null,
            h('div', { class: 'muted' }, x.dif > 0 ? 'As notas têm mais que a planilha.' : 'A planilha tem mais que as notas.'));
        };
        const pintaT = () => {
          const q = filtro.trim().toLowerCase();
          const ls = C.linhas.filter((x) => !q || x.rot.toLowerCase().includes(q) || x.cnpj.includes(q.replace(/\D/g, '') || '~'));
          corpoT.replaceChildren(...ls.flatMap((x) => {
            const segBtn = (v, t) => h('button', { type: 'button', class: (dec[x.id] || 'planilha') === v ? 'on' : '', onclick: () => { if (v === 'planilha') delete dec[x.id]; else dec[x.id] = v; pintaT(); pintaRes(); } }, t);
            const aberto = abertos.has(x.id);
            const det = h('tr', { class: 'pccon-dr', style: { display: aberto ? '' : 'none' } }, h('td', { colspan: 7 }, aberto ? detalhe(x) : null));
            const tr = h('tr', { class: dec[x.id] === 'notas' ? 'notas' : '' },
              h('td', null, h('div', { class: 'pccon-c1' }, h('button', { type: 'button', class: 'pccon-ab' + (aberto ? ' on' : ''), title: 'Ver as notas', onclick: (e) => { const ab = det.style.display === 'none'; det.style.display = ab ? '' : 'none'; e.currentTarget.classList.toggle('on', ab); if (ab) abertos.add(x.id); else abertos.delete(x.id); if (ab && !det.firstChild.childElementCount) det.firstChild.append(detalhe(x)); } }, '›'),
                h('span', { class: 'pccon-nm' }, h('b', null, x.rot === 'Matriz' ? 'Matriz e indústrias' : x.rot), h('small', null, fmtC(x.cnpj))))),
              h('td', { class: 'pccon-tp' }, x.tipo === 'vendas' ? 'Vendas' : 'Compras com crédito'),
              h('td', { class: 'r num' }, brl(x.docs)), h('td', { class: 'r num' }, brl(x.plan)), h('td', { class: 'r num' }, sinal(x.dif)),
              h('td', { class: 'r num' }, sinal(c2((x.tipo === 'vendas' ? 1 : -1) * (x.efeito.pis + x.efeito.cof)))),
              h('td', null, h('div', { class: 'seg pccon-seg' }, segBtn('planilha', 'Planilha'), segBtn('notas', 'Notas'))));
            return [tr, det];
          }));
        };
        // lojas com número diferente (planilha × arquivo)
        const aplicados = Object.entries(pares);
        const secPares = C.semArq.length || aplicados.length ? h('div', { class: 'pccon-sec' },
          h('b', null, 'Lojas com número diferente'),
          h('div', { class: 'small muted' }, 'Estas lojas estão na planilha, mas o CNPJ delas não aparece no arquivo. Quase sempre é o dígito do CNPJ digitado errado na planilha. Ligue cada uma à loja certa do arquivo.'),
          ...C.semArq.map((s0) => h('div', { class: 'pccon-par' },
            h('span', null, h('b', null, s0.rot), h('small', null, `planilha · vendas ${brl(s0.vendas)}`)), h('span', { class: 'muted' }, '→'),
            h('select', { class: 'input', onchange: (e) => { escPar[s0.suf] = e.target.value; } },
              h('option', { value: '' }, 'Não está no arquivo'),
              ...C.soArq.map((a) => h('option', { value: a.cnpj, selected: escPar[s0.suf] === a.cnpj }, `${a.rot} · vendas ${brl(a.vendas)}${sugPar(s0)?.cnpj === a.cnpj ? ' (sugerida)' : ''}`))))),
          ...aplicados.map(([suf, cnpj]) => h('div', { class: 'pccon-par ok' }, h('span', null, h('b', null, F.P.filiais.find((f) => f.suf === suf)?.rot || suf), h('small', null, 'planilha')), h('span', { class: 'muted' }, '='), h('span', null, h('b', null, cnpj.slice(8, 12) + '-' + cnpj.slice(12)), h('small', null, 'arquivo')),
            h('button', { type: 'button', class: 'btn ghost sm', onclick: () => refazer({ ...pares, [suf]: undefined }) }, 'Desfazer'))),
          C.semArq.length ? h('button', { type: 'button', class: 'btn sm', id: 'pccon-aplicar', onclick: () => { const novo = { ...pares }; for (const [suf, c] of Object.entries(escPar)) if (c) novo[suf] = c; refazer(novo); } }, 'Ligar as lojas e refazer') : null) : null;
        // indústrias que a planilha soma na matriz
        const candInd = [...new Set([...naMatriz, ...C.indSug])];
        const secInd = candInd.length ? h('div', { class: 'pccon-sec' },
          h('b', null, 'Somados na matriz'),
          h('div', { class: 'small muted' }, 'A planilha põe a matriz e as indústrias juntas, no bloco da matriz. Marque os estabelecimentos que entram nele.'),
          ...candInd.map((e) => h('label', { class: 'pccon-ind' }, h('input', { type: 'checkbox', checked: naMatriz.includes(e), onchange: (ev) => { naMatriz = ev.target.checked ? [...naMatriz, e] : naMatriz.filter((y) => y !== e); C = ret.conciliar({ naMatriz }); guarda(); pintaT(); pintaRes(); } }),
            h('span', null, h('b', null, e.slice(8, 12) + '-' + e.slice(12)), h('small', null, `${fmtC(e)} · compras com crédito ${brl(R0.credEst?.[e] || 0)} · vendas ${brl(R0.debEst?.[e] || 0)}`))))) : null;
        const todos = (v) => { for (const x of C.linhas) { if (v === 'notas') dec[x.id] = 'notas'; else delete dec[x.id]; } pintaT(); pintaRes(); };
        const barra = h('div', { class: 'pccon-bar' },
          h('input', { class: 'input', id: 'pccon-busca', placeholder: 'Buscar loja ou CNPJ', oninput: (e) => { filtro = e.target.value; pintaT(); } }),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => todos('planilha') }, 'Tudo pela planilha'),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => todos('notas') }, 'Tudo pelas notas'));
        const tabela = h('div', { class: 'pccon-tw' }, h('table', { class: 'tbl pctab pccon-t' },
          h('thead', null, h('tr', null, h('th', null, 'Estabelecimento'), h('th', null, ''), h('th', { class: 'r' }, 'Notas do arquivo'), h('th', { class: 'r' }, 'Planilha'), h('th', { class: 'r' }, 'Diferença'), h('th', { class: 'r' }, 'Efeito PIS+COFINS'), h('th', null, 'Seguir'))), corpoT));
        let fechaC = null;
        async function refazer(novo) {
          for (const k0 of Object.keys(novo)) if (!novo[k0]) delete novo[k0];
          const bar2 = h('div', { class: 'nfprog' }, h('i', { style: { width: '0%' } })); const st2 = h('div', { class: 'small muted' }, 'Refazendo com as lojas ligadas…');
          fechaC?.(); const fechaP = abrirModal('Conciliação por estabelecimento', [st2, bar2]);
          try {
            const r2 = await rodar(novo, (p) => { bar2.firstChild.style.width = Math.round(p * 100) + '%'; });
            try { localStorage.setItem(chaveC, JSON.stringify({ pares: novo, naMatriz })); } catch { /* */ }
            fechaP(); conciliacao(r2, { rodar, nomeTxt, chaveC });
          } catch (e) { st2.textContent = 'Não foi possível: ' + e.message; }
        }
        const excelC = () => {
          const linhas = C.linhas.map((x) => [x.rot, fmtC(x.cnpj), x.tipo === 'vendas' ? 'Vendas' : 'Compras com crédito', x.docs, x.plan, x.dif, c2((x.tipo === 'vendas' ? 1 : -1) * x.efeito.pis), c2((x.tipo === 'vendas' ? 1 : -1) * x.efeito.cof), dec[x.id] === 'notas' ? 'Notas do arquivo' : 'Planilha']);
          baixar(gerarXlsx([{ nome: 'Conciliação', titulo: `${emp.razao} · Conciliação do SPED Contribuições × planilha · ${compBarra(F.comp)}`,
            colunas: [{ titulo: 'Estabelecimento', w: 14 }, { titulo: 'CNPJ', w: 20 }, { titulo: 'Tipo', w: 20 }, { titulo: 'Notas do arquivo', tipo: 'moeda' }, { titulo: 'Planilha', tipo: 'moeda' }, { titulo: 'Diferença', tipo: 'moeda' }, { titulo: 'Efeito PIS', tipo: 'moeda' }, { titulo: 'Efeito COFINS', tipo: 'moeda' }, { titulo: 'Seguir', w: 18 }],
            linhas: [...linhas, [''], ...Object.entries(pares).map(([suf, c]) => ['Loja ligada', `${F.P.filiais.find((f) => f.suf === suf)?.rot || suf} (planilha) = ${c.slice(8, 12)}-${c.slice(12)} (arquivo)`]), ...(naMatriz.length ? [['Somados na matriz', naMatriz.map((e) => e.slice(8, 12) + '-' + e.slice(12)).join(', ')]] : [])] }]),
          `Conciliacao PIS-COFINS ${compBarra(F.comp).replace('/', '-')} - ${emp.razao.slice(0, 30)}.xlsx`);
        };
        const gerar = async () => {
          guarda(); F.concil = { comp: F.comp, decisoes: { ...dec }, naMatriz: naMatriz.slice(), pares: { ...pares } };
          const { blob, resumo } = ret.montar({ naMatriz, decisoes: dec });
          fechaC?.(); await finalizar(resumo, blob, nomeTxt);
        };
        pintaT(); pintaRes();
        fechaC = abrirModal('Conciliação por estabelecimento', [
          h('p', { class: 'small', style: { marginTop: 0 } }, C.linhas.length ? 'Onde as notas do arquivo diferem da planilha. Para cada diferença, escolha o que vale: a planilha (o arquivo leva um ajuste com o estabelecimento e o motivo) ou as notas (sem ajuste, e o valor do mês muda). Nada vai num ajuste único.' : '✓ As notas do arquivo batem com a planilha em todos os estabelecimentos.'),
          secPares, secInd, resumoEl, C.linhas.length ? barra : null, C.linhas.length ? tabela : null,
        ], [['Excel da conciliação', excelC], ['Gerar o arquivo', gerar, 'primary']], true);
        const bG = [...document.querySelectorAll('.overlay .acts .btn.primary')].pop(); if (bG) { bG.id = 'pccon-gerar'; bG.closest('.modal')?.classList.add('pccon-m'); }
      }
      marcaT(); detecta(arqEsc);
      if (!arqEsc) lerLocal(chaveSped).then((g) => { if (!g || arqEsc) return; arqEsc = g.arquivo; F.arqSped = g.arquivo; nomeArq.textContent = '✓ ' + g.arquivo.name; drop.classList.add('ok'); const o = drop.querySelector('#pc-sped-onde'); if (o) o.textContent = `guardado neste computador em ${new Date(g.em).toLocaleDateString('pt-BR')}`; detecta(arqEsc); });
      fecha = abrirModal('SPED Contribuições consertado', [drop, caixaOp, bar, st], [['Gerar e baixar', vai, 'primary']], true);
    }
    function mostraConsertado(R, baixarArq = null) {
      const l = (r, p, c, cls) => h('tr', { class: cls || '' }, h('td', null, r), h('td', { class: 'r num' }, p), h('td', { class: 'r num' }, c));
      const aj = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + brl(Math.abs(x)).replace('−', '');
      const fix = [
        R.tipo ? (R.tipo === '1' ? `Retificadora · recibo anterior: ${R.recibo}` : 'Escrituração original') : null,
        `${R.docs.toLocaleString('pt-BR')} notas com CST acertado (vendas 01, compras com crédito 50, sem crédito 70, demais 49)`,
        R.ctaPreenchida ? `${R.ctaPreenchida.toLocaleString('pt-BR')} itens sem conta contábil receberam a conta (vendas/compras da própria filial ou energia)` : null,
        R.part0150 ? `${R.part0150} cadastros de participante sem CNPJ/CPF retirados (${R.partLimpo.toLocaleString('pt-BR')} NFC-e sem participante, como permite o leiaute)` : null,
        R.mun0150 ? `${R.mun0150} participantes sem município receberam o município da filial` : null,
        R.fretes ? `CT-e de frete com D101/D105: crédito sobre ${brl(R.fretes)}` : null,
        R.contasNovas ? `${R.contasNovas} conta(s) contábil(eis) incluída(s) no 0500` : null,
        R.c175Junto ? `${R.c175Junto} linhas de C175 repetidas na mesma nota foram juntadas (mesmo CFOP, CST e conta)` : null,
        R.c175Criado ? `${R.c175Criado} NFC-e sem C175 receberam o consolidado` : null,
        R.part0150Novos ? `${R.part0150Novos} fornecedores incluídos no 0150 (distribuidora de energia e locadores da planilha) para os créditos do bloco F` : null,
        R.servPJ?.length ? `Serviços de PJ: ${R.servPJ.length} prestador(es) com F100 próprio (${brl(R.servPJ.reduce((t, x) => t + x.valor, 0))})` : null,
        R.semPart?.length ? `Créditos sem fornecedor identificado foram para ajuste de crédito (M110/M510), com o motivo: ${R.semPart.map((x) => `${x.desc} ${brl(x.valor)}`).join('; ')}` : null,
        R.semNoArquivo?.length ? `${R.semNoArquivo.length} loja(s) com movimento na planilha não estão no arquivo do Domínio: ${R.semNoArquivo.join(', ')}` : null,
        'Compras de pessoa física ficam sem crédito (CST 70), como exige o PVA',
        R.foraDo0140?.length ? `Crédito de energia/aluguel das filiais sem notas (${R.foraDo0140.join(', ')}) lançado no F010 da matriz` : null,
        R.energiaSemDup ? `Energia que já tem conta no arquivo (C500/C501, ${brl(R.energiaSemDup)}) não foi repetida no F100; o crédito total continua o da planilha` : null,
        R.saldoAnt ? `Saldo de crédito de ${R.saldoAnt.pis?.per ? R.saldoAnt.pis.per.slice(0, 2) + '/' + R.saldoAnt.pis.per.slice(2) : 'período anterior'} não usado neste mês, para bater com a planilha (1100/1500): passa para os próximos meses ${[R.saldoAnt.pis ? 'PIS ' + brl(R.saldoAnt.pis.saldo) : '', R.saldoAnt.cof ? 'COFINS ' + brl(R.saldoAnt.cof.saldo) : ''].filter(Boolean).join(' · ')}` : null,
      ].filter(Boolean);
      abrirModal('SPED Contribuições consertado ✓', [
        h('ul', { class: 'small pcfix' }, ...fix.map((t) => h('li', null, t))),
        h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'r' }, 'PIS'), h('th', { class: 'r' }, 'COFINS'))),
          h('tbody', null, l('Contribuição (M210 / M610)', brl(R.alvo.pis.deb), brl(R.alvo.cof.deb)), l('Créditos descontados', brl(R.alvo.pis.cred), brl(R.alvo.cof.cred)), l('A recolher (6912 / 5856)', brl(R.alvo.pis.rec), brl(R.alvo.cof.rec), 'tot'),
            R.ajustes.pis.porEstContrib !== undefined ? l('Contribuição · ajuste por estabelecimento (M220 / M620)', aj(R.ajustes.pis.porEstContrib), aj(R.ajustes.cof.porEstContrib)) : l('Ajuste da contribuição (M220 / M620)', aj(R.ajustes.pis.contribuicao), aj(R.ajustes.cof.contribuicao)),
            R.ajustes.pis.restoContrib ? l('Contribuição · demais diferenças (M220 / M620)', aj(R.ajustes.pis.restoContrib), aj(R.ajustes.cof.restoContrib)) : null,
            R.ajustes.pis.estoque ? l('Estoque de abertura (M110 / M510)', aj(R.ajustes.pis.estoque), aj(R.ajustes.cof.estoque)) : null,
            R.ajustes.pis.semDoc ? l('Créditos sem documento (M110 / M510)', aj(R.ajustes.pis.semDoc), aj(R.ajustes.cof.semDoc)) : null,
            R.ajustes.pis.devolucoes ? l('Devoluções de compras · estorno (M110 / M510)', aj(R.ajustes.pis.devolucoes), aj(R.ajustes.cof.devolucoes)) : null,
            R.ajustes.pis.porEstCred !== undefined ? l('Créditos · ajuste por estabelecimento (M110 / M510)', aj(R.ajustes.pis.porEstCred), aj(R.ajustes.cof.porEstCred)) : l('Diferença de conferência (M110 / M510)', aj(R.ajustes.pis.conferencia ?? R.ajustes.pis.credito), aj(R.ajustes.cof.conferencia ?? R.ajustes.cof.credito)),
            R.ajustes.pis.restoCred ? l('Créditos · demais diferenças: fretes, energia, arredondamentos (M110 / M510)', aj(R.ajustes.pis.restoCred), aj(R.ajustes.cof.restoCred)) : null)),
        R.concil ? h('div', { class: 'small', id: 'pc-concil-res', style: { marginTop: '10px' } }, R.concil.n ? `Conciliação: ${R.concil.n} diferença(s) por estabelecimento · ${R.concil.n - R.concil.notas} pela planilha, cada uma num ajuste com a loja e o motivo · ${R.concil.notas} pelas notas, sem ajuste.` : '✓ Conciliação: as notas batem com a planilha em todos os estabelecimentos.') : null,
        !R.concil && R.difEst?.length ? h('div', { class: 'pcdifs' + (R.acimaLimite ? ' alerta' : ''), id: 'pc-difest' },
          h('b', null, R.acimaLimite ? 'Diferença acima de 1%: confira estas lojas antes de transmitir' : 'Onde os documentos diferem da planilha'),
          h('table', { class: 'tbl pctab' }, h('thead', null, h('tr', null, h('th', null, 'Loja'), h('th', null, ''), h('th', { class: 'r' }, 'No arquivo'), h('th', { class: 'r' }, 'Na planilha'), h('th', { class: 'r' }, 'Diferença'))),
            h('tbody', null, ...R.difEst.slice(0, 12).map((d) => h('tr', null, h('td', null, d.rot), h('td', null, d.tipo === 'vendas' ? 'base das vendas' : 'base das compras'), h('td', { class: 'r num' }, brl(d.docs)), h('td', { class: 'r num' }, brl(d.plan)), h('td', { class: 'r num' }, aj(d.dif))))))) : null,
        R.semConta?.length ? h('div', { class: 'msg warn slim', style: { marginTop: '12px' } }, h('b', null, 'Sem conta contábil: '), R.semConta.join(', '), '. O PVA vai apontar erro nessas linhas: informe a conta e gere de novo.') : null,
        h('div', { class: 'msg warn slim', style: { marginTop: '12px' } }, h('b', null, 'Antes de transmitir: '), 'valide no PVA. Cada ajuste está separado pelo motivo' + (R.concil ? ' e pelo estabelecimento.' : ' (estoque, créditos sem documento, devoluções e a diferença de conferência).')),
        baixarArq && R.acimaLimite ? h('label', { class: 'cli-at', style: { marginTop: '10px' } }, h('input', { type: 'checkbox', id: 'pc-conferi', onchange: (e) => { const b = document.getElementById('pc-baixar-sped'); if (b) b.disabled = !e.target.checked; } }), h('span', null, 'Conferi as diferenças acima e quero baixar o arquivo assim mesmo')) : null,
      ], baixarArq ? [['Baixar o SPED consertado', () => baixarArq(), 'primary']] : [], true);
      const bb = [...document.querySelectorAll('.overlay .acts .btn.primary')].pop(); if (bb && baixarArq) { bb.id = 'pc-baixar-sped'; bb.disabled = !!R.acimaLimite; }
    }
    // ações
    const faltam = () => (F.sped ? F.sped.estab.filter((e) => e.cnpj !== String(emp.cnpj) && !(S.todasEmpresas || []).some((x) => String(x.cnpj) === e.cnpj)) : []);
    async function cadastrarFiliais() {
      const lst = faltam(); if (!lst.length) return toast('Todas as filiais do SPED já estão cadastradas.');
      const fechaM = abrirModal(`Cadastrar ${lst.length} filiais?`, [h('p', null, `O apura. cria ${lst.length} estabelecimentos ligados a ${emp.razao}, com nome, CNPJ, UF e IE do SPED Contribuições (registro 0140). Na carteira, ficam recolhidos embaixo da matriz.`)], [['Cadastrar', async () => {
        fechaM();
        let n = 0; const bar = h('div', { class: 'nfprog' }, h('i', { style: { width: '0%' } })); const t = h('span'); const box = h('div', { class: 'card', style: { position: 'fixed', right: '24px', bottom: '24px', zIndex: 90, padding: '16px 20px', width: '320px' } }, h('b', null, 'Cadastrando filiais…'), bar, t); document.body.append(box);
        for (const e of lst) {
          const rot = F.P.cnpjs.find((c) => c.cnpj === e.cnpj)?.rot;
          try { await S.store.salvarEmpresa({ razao: emp.razao, estabelecimento: rot ? `Filial ${rot.replace(/^FL\s*/i, '')}` : `Filial ${e.cnpj.slice(8, 12)}`, cnpj: e.cnpj, ie: e.ie || '', uf: e.uf || emp.uf, regime: emp.regime, tipos: ['comercio'], travas: [], departamentos: emp.departamentos || ['fiscal'], escritorio_id: emp.escritorio_id || null, perfil_fiscal: { ...(emp.perfil_fiscal || {}), estab: 'filial', matriz_id: emp.id } }); n++; }
          catch (err) { console.warn(err); }
          bar.firstChild.style.width = Math.round((n / lst.length) * 100) + '%'; t.textContent = `${n} de ${lst.length}`;
        }
        box.remove(); toast(`${n} filiais cadastradas.`); F.eventos.push(evento(`${n} filiais cadastradas pelo SPED Contribuições (0140)`, S.perfil?.nome)); await salvar(F).catch(() => {});
        S.recarregarEmpresas?.();
      }, 'primary']]);
    }
    function excel() {
      const k = K(); const lin = (l) => [l.cfop + ' ' + l.nome, l.H, l.I, l.J, l.K, l.L, l.M, l.N, l.O];
      const colsC = [{ titulo: 'CFOP', w: 46 }, { titulo: 'Valor total', tipo: 'moeda' }, { titulo: 'IPI / ICMS ST', tipo: 'moeda' }, { titulo: 'ICMS', tipo: 'moeda' }, { titulo: 'BC PIS/COFINS', tipo: 'moeda' }, { titulo: 'Alíq.', tipo: 'pctd' }, { titulo: 'VL. PIS', tipo: 'moeda' }, { titulo: 'Alíq.', tipo: 'pctd' }, { titulo: 'VL. COFINS', tipo: 'moeda' }];
      const comp = (o, P0, ordem) => ordem.filter((kk) => o[kk]).map((kk) => [P0[kk]?.rotulo || kk, o[kk].G, o[kk].H, o[kk].I]);
      const abas = [
        { nome: 'Consolidação', titulo: `${emp.razao} · PIS e COFINS ${compBarra(F.comp)}`, colunas: [{ titulo: '', w: 30 }, { titulo: 'PIS', tipo: 'moeda' }, { titulo: 'COFINS', tipo: 'moeda' }],
          linhas: [['MATRIZ'], ['Débitos', k.matriz.deb.pis, k.matriz.deb.cof], ['Créditos', k.matriz.cred.pis, k.matriz.cred.cof], ['Saldo', k.matriz.saldo.pis, k.matriz.saldo.cof], [''], ['FILIAIS'], ['Débitos', k.filiais.deb.pis, k.filiais.deb.cof], ['Créditos', k.filiais.cred.pis, k.filiais.cred.cof], ['Saldo', k.filiais.saldo.pis, k.filiais.saldo.cof], [''], ['CONSOLIDAÇÃO'], ['Débitos', k.cons.deb.pis, k.cons.deb.cof], ['Créditos', k.cons.cred.pis, k.cons.cred.cof], ['Saldo do mês', k.cons.saldo.pis, k.cons.saldo.cof], ['Quitado por PER/DCOMP', k.cons.comp.pis, k.cons.comp.cof], ['A recolher (6912-01 / 5856-01)', { v: c2(k.cons.rec.pis), s: 'total' }, { v: c2(k.cons.rec.cof), s: 'total' }]] },
        ...(k.perdcomp.itens.length ? [{ nome: 'PER-DCOMP', titulo: `${emp.razao} · Compensações (PER/DCOMP) · ${compBarra(F.comp)}`, colunas: [{ titulo: '#', w: 5 }, { titulo: 'Nº do PER/DCOMP', w: 32 }, { titulo: 'Lançado em', w: 18 }, { titulo: 'Valor', tipo: 'moeda' }, { titulo: 'Origem', w: 30 }],
          linhas: [...k.perdcomp.itens.map((i, n) => [String(n + 1), i.num || '(não informado)', i.trib === 'pis' ? 'PIS 6912' : 'COFINS 5856', i.valor, i.origem === 'manual' ? 'lançado no apura.' : 'planilha (linha Compensar)']), ['', 'Total', '', { v: k.perdcomp.total, s: 'total' }, ''], [''], ...explicaPerdcomp(k).map((t) => ['', t])] }] : []),
        { nome: 'Créditos', colunas: colsC, linhas: [...k.cred.map(lin), [''], ['Composição', 'Base', 'PIS', 'COFINS'], ...comp(k.comp, F.P.compCred, Object.keys(F.P.compCred))] },
        { nome: 'Débitos', colunas: colsC, linhas: [...k.deb.map(lin), [''], ['Composição', 'Base', 'PIS', 'COFINS'], ...comp(k.compD, F.P.compDeb, Object.keys(F.P.compDeb))] },
        { nome: 'Filiais', colunas: ['Filial', 'Vendas', 'ICMS', 'BC PIS-COFINS', 'Vl. PIS', 'VL. COFINS', 'Compras', 'IPI', 'ICMS', 'BC PIS-COFINS', 'Vl. PIS', 'VL. COFINS', 'Aluguel', 'PIS', 'COFINS', 'Energia', 'PIS', 'COFINS'].map((t, i) => ({ titulo: t, tipo: i ? 'moeda' : 'texto', w: i ? 14 : 12 })),
          linhas: [...k.fil.map((f) => [f.rot, f.B, f.C, f.D, f.E, f.F, f.H, f.I, f.J, f.K, f.L, f.M, f.O, f.P, f.Q, f.S, f.T, f.U]), ['Total', ...['B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M', 'O', 'P', 'Q', 'S', 'T', 'U'].map((c) => ({ v: k.FT[c], s: 'total' }))]] },
        { nome: 'Conferências', colunas: [{ titulo: 'Onde', w: 40 }, { titulo: 'Detalhe', w: 70 }, { titulo: 'Planilha', tipo: 'moeda' }, { titulo: 'Cálculo', tipo: 'moeda' }, { titulo: 'Diferença', tipo: 'moeda' }],
          linhas: [...F.K.alertas.map((a) => [a.onde, a.texto || (a.formula ? '=' + a.formula : ''), a.planilha ?? '', a.correto ?? '', a.dif ?? '']), ...F.difSped.map((d) => ['Filial ' + d.rot + ' (SPED)', d.tipo === 'sem_sped' ? 'sem notas no SPED' : 'vendas diferentes', d.planilha.vendas, d.sped.vendas, d.dif])] },
      ];
      baixar(gerarXlsx(abas), `PIS-COFINS ${compBarra(F.comp).replace('/', '-')} - ${emp.razao.slice(0, 40)}.xlsx`);
    }
    async function concluir() {
      F.eventos.push(evento('Apuração concluída', S.perfil?.nome));
      const reg = await salvar(F, 'concluida'); await lancarGuias(F, K()); apagarLocal(chaveLocal('sped-contrib', emp.id, F.comp)); // mês concluído: o SPED guardado no PC é apagado
      toast('Apuração concluída. Guias 6912 e 5856 lançadas.'); delete SESS[emp.id + '|' + F.comp];
      desenha(await demoDe(reg));
    }
    desenhaTopo(); desenhaAbas();
    const nf = faltam().length;
    return h('div', { class: 'vin' }, cabecalho('PIS e COFINS', `${compLonga(F.comp)} · ${F.P.empresa || emp.razao} · ${F.P.filiais.length} filiais · ${F.nome || 'planilha'}`, [
      h('button', { class: 'btn ghost sm', onclick: async () => desenha(await landing()) }, '← Competências'),
      nf ? h('button', { class: 'btn ghost sm', id: 'pc-cadfil', onclick: cadastrarFiliais }, `Cadastrar ${nf} filiais`) : null,
      h('button', { class: 'btn ghost sm', id: 'pc-trocar', onclick: () => desenha(telaImportar(F)) }, 'Trocar arquivos'),
      h('button', { class: 'btn ghost sm', id: 'pc-modelo2', onclick: () => modeloPlanilha(F) }, 'Planilha do mês'),
      h('button', { class: 'btn ghost sm', id: 'pc-fisc', onclick: importarFiscal }, 'SPED Fiscal das filiais'),
      h('button', { class: 'btn ghost sm', id: 'pc-cons', onclick: gerarConsertado }, 'SPED Contribuições consertado'),
      h('button', { class: 'btn ghost sm', id: 'pc-excel', onclick: excel }, icon('baixar', 14), 'Excel'),
      h('button', { class: 'btn primary sm', id: 'pc-concluir', onclick: concluir }, 'Concluir competência'),
      h('button', { class: 'btn ghost sm dexcl', id: 'pc-excluir', onclick: () => excluirComp(F.comp) }, 'Excluir competência')]),
      topo, abasEl, corpo);
  }

  // ------------------------------------------------------------ modelo da planilha: vazio ou preenchido pelos SPED Fiscal das filiais
  const filiaisDoCadastro = () => (S.todasEmpresas || []).filter((e) => String(e.cnpj).slice(0, 8) === String(emp.cnpj).slice(0, 8) && String(e.cnpj) !== String(emp.cnpj)).map((e) => ({ suf: String(e.cnpj).slice(8), uf: e.uf }));
  // planilha do mês anterior mais recente (antes da competência), para repetir linhas, filiais e aluguéis
  const planilhaBase = (regs, comp, F0 = null) => { if (F0?.P && F0.P.comp < comp) return F0.P; const ant = regs.filter((r) => r.dados?.P && String(r.competencia).slice(0, 7) < comp).sort((a, b) => String(b.competencia).localeCompare(String(a.competencia)))[0]; return ant?.dados?.P || F0?.P || regs.find((r) => r.dados?.P)?.dados?.P || null; };
  // "Baixar planilha modelo": já com a empresa, o CNPJ, a competência do topo, as filiais do cadastro e os aluguéis do mês anterior
  async function baixarPlanilhaModelo(F0 = null) {
    try {
      const regs = await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => []);
      const comp = S.comp; const [a, m] = comp.split('-');
      const { blob } = gerarModeloPC({ emp, comp, P: planilhaBase(regs, comp, F0), filiais: filiaisDoCadastro(), versoes: [], alter: {}, modelo: true });
      baixar(blob, `Planilha de Apuração do PIS-COFINS -${m}-${a}.xlsx`);
      toast(`Planilha modelo de ${m}/${a} baixada. Preencha as células amarelas e anexe na apuração.`);
    } catch (e) { toast(e.message); }
  }
  async function modeloPlanilha(F0 = null) {
    const regs = await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => []);
    const filiaisCad = filiaisDoCadastro();
    let comp = S.comp; let arqs = [];
    const base = () => planilhaBase(regs, comp, F0);
    const alter = {};
    const st = h('div', { class: 'small muted', style: { marginTop: '10px', minHeight: '18px' } }); const bar = h('div', { class: 'nfprog', style: { display: 'none' } }, h('i', { style: { width: '0%' } }));
    const caixaAlug = h('div');
    const desenhaAlug = () => {
      const P = base(); const lst = (P?.filiais || []).filter((f) => f.O > 0);
      caixaAlug.replaceChildren(!P ? h('div', { class: 'msg slim' }, 'Ainda não há planilha importada antes desta competência: o modelo sai com as filiais do cadastro e os aluguéis em branco.')
        : h('div', null, h('b', { class: 'small' }, `Aluguéis (repetem ${compLonga(P.comp)}) · informe só o que mudou`),
          h('div', { class: 'pcalug' }, ...lst.map((f) => h('div', { class: 'pcalugl' }, h('span', null, f.rot), h('span', { class: 'num muted' }, brl(f.O)), h('input', { class: 'input', inputmode: 'decimal', placeholder: 'novo valor', value: alter[f.suf] ?? '', oninput: (e) => { const t = e.target.value.trim(); alter[f.suf] = t ? Number(t.replace(/\./g, '').replace(',', '.')) : ''; } }))))));
    };
    const selComp = h('input', { class: 'input', type: 'month', value: comp, style: { maxWidth: '170px' }, onchange: (e) => { comp = e.target.value || comp; desenhaAlug(); } });
    const nomeArq = h('div', { class: 'pcslot-arq' });
    const inp = h('input', { type: 'file', multiple: true, accept: '.txt,.zip', style: { display: 'none' }, onchange: (e) => { arqs = [...arqs, ...e.target.files]; nomeArq.textContent = `✓ ${arqs.length} arquivo(s)`; drop.classList.add('ok'); e.target.value = ''; } });
    const drop = h('div', { class: 'pcslot', id: 'pc-mdrop', tabindex: 0, onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); arqs = [...arqs, ...e.dataTransfer.files]; nomeArq.textContent = `✓ ${arqs.length} arquivo(s)`; drop.classList.add('ok'); } },
      h('span', { class: 'pcslot-n' }, '↑'), h('div', { class: 'pcslot-t' }, h('b', null, 'SPED Fiscal da matriz e das filiais do mês'), h('small', null, '.txt ou .zip, mesmo com pastas e recibos · CFOPs da matriz e vendas, ICMS e compras de cada filial')), nomeArq, inp);
    // faturas de energia (opcional): preenchem a coluna Energia de cada filial e a linha de energia da matriz
    let arqsEn = [];
    const nomeEn = h('div', { class: 'pcslot-arq' });
    const poeEn = (lst) => { arqsEn = [...arqsEn, ...[...lst].filter((f) => /\.(pdf|zip)$/i.test(f.name))]; nomeEn.textContent = arqsEn.length ? `✓ ${arqsEn.length} arquivo(s)` : ''; dropEn.classList.toggle('ok', !!arqsEn.length); };
    const inpEn = h('input', { type: 'file', multiple: true, accept: '.pdf,.zip', style: { display: 'none' }, onchange: (e) => { poeEn(e.target.files); e.target.value = ''; } });
    const dropEn = h('div', { class: 'pcslot', id: 'pc-mdrop-en', tabindex: 0, style: { marginTop: '10px' }, onclick: () => inpEn.click(), ondragover: (e) => { e.preventDefault(); dropEn.classList.add('over'); }, ondragleave: () => dropEn.classList.remove('over'), ondrop: (e) => { e.preventDefault(); dropEn.classList.remove('over'); poeEn(e.dataTransfer.files); } },
      h('span', { class: 'pcslot-n' }, '↑'), h('div', { class: 'pcslot-t' }, h('b', null, 'Faturas de energia'), h('small', null, 'PDFs ou um .zip com os PDFs · opcional · preenche a energia de cada filial e da matriz pelo CNPJ da fatura')), nomeEn, inpEn);
    let fecha = null;
    async function gerar(vazio) {
      const P = base(); const [a, m] = comp.split('-');
      let versoes = null;
      if (!vazio) {
        if (!arqs.length) { st.textContent = 'Anexe os SPED Fiscal da matriz e das filiais do mês.'; return; }
        bar.style.display = 'block';
        versoes = await lerFiscalFiliais(arqs, (x, t, nm) => { bar.firstChild.style.width = Math.round((x / t) * 100) + '%'; st.textContent = `Lendo ${x} de ${t} · ${nm}`; });
        if (!versoes.some((v) => v.tipo === 'fiscal' && v.comp === comp)) { st.textContent = `Nenhum SPED Fiscal de ${m}/${a} nos arquivos.`; return; }
      }
      let energia = null;
      if (!vazio && arqsEn.length) {
        const faturas = await lerFaturasEnergia(arqsEn, { cnpj: emp.cnpj }, (x, t) => { bar.firstChild.style.width = Math.round((x / t) * 100) + '%'; st.textContent = `Lendo fatura de energia ${x} de ${t}…`; });
        energia = energiaParaPlanilha({ raiz: String(emp.cnpj || '').slice(0, 8), faturas, comp });
      }
      const { blob, resumo } = gerarModeloPC({ emp, comp, P, filiais: filiaisCad, versoes, alter: vazio ? {} : alter, energia });
      const en = resumo.energia || {};
      baixar(blob, `${vazio ? 'Modelo' : 'Planilha'} de Apuração do PIS-COFINS -${m}-${a}.xlsx`);
      fecha?.();
      if (vazio) { toast('Modelo baixado.'); return; }
      abrirModal('Planilha preenchida ✓', [
        h('ul', { class: 'small pcfix' },
          h('li', null, `${resumo.preenchidas.length} filiais com vendas, ICMS e compras do SPED Fiscal (último arquivo transmitido, sem baixa de estoque)`),
          !en.usou ? h('li', null, h('b', null, 'Energia em branco em todas as filiais: '), 'preencha antes de importar.')
            : h('li', { id: 'pc-en-resumo' }, h('b', null, 'Energia: '), `${en.lidas} fatura${en.lidas === 1 ? '' : 's'} lida${en.lidas === 1 ? '' : 's'} · ${en.comEnergia.length} filia${en.comEnergia.length === 1 ? 'l' : 'is'} preenchida${en.comEnergia.length === 1 ? '' : 's'}${en.matriz ? ` · matriz ${brl(en.matriz)}` : ''} (total da fatura sem iluminação pública, multa e juros)${resumo.energiaEmBranco ? `. ${resumo.energiaEmBranco} filia${resumo.energiaEmBranco === 1 ? 'l ficou' : 'is ficaram'} sem fatura, em branco.` : '.'}`),
          en.outroMes?.length ? h('li', null, h('b', null, 'Confira o mês da fatura de energia: '), en.outroMes.join(' · ')) : null,
          en.soltas?.length ? h('li', null, h('b', null, `${en.soltas.length} fatura${en.soltas.length === 1 ? '' : 's'} sem o CNPJ da empresa: `), en.soltas.map((x) => `${x.arquivo} (${brl(x.valor)})`).join(' · '), '. Lance à mão na filial certa.') : null,
          en.ilegiveis?.length ? h('li', null, h('b', null, `${en.ilegiveis.length} fatura${en.ilegiveis.length === 1 ? '' : 's'} que não deu para ler: `), en.ilegiveis.map((x) => `${x.arquivo} (${x.motivo})`).join(' · ')) : null,
          h('li', null, `Aluguéis repetidos de ${P ? compLonga(P.comp) : '—'}${resumo.aluguelAlterado.length ? ` · alterados: ${resumo.aluguelAlterado.join(', ')}` : ''}`),
          resumo.faltam.length ? h('li', null, h('b', null, `${resumo.faltam.length} filiais sem SPED Fiscal: `), resumo.faltam.join(' · '), ' (marcadas na coluna “Observação”)') : null,
          resumo.numeroErrado?.length ? h('li', { id: 'pc-num-errado' }, h('b', null, `Confira o número de ${resumo.numeroErrado.length === 1 ? '1 filial' : resumo.numeroErrado.length + ' filiais'}: `), resumo.numeroErrado.join(' · '), '. O número veio da planilha anterior e não fecha com o dígito do CNPJ (marcado na coluna “Observação”).') : null,
          resumo.conferir.length ? h('li', null, h('b', null, 'Conferir: '), resumo.conferir.join(', '), ' — linha zerada no mês anterior e com movimento no SPED (ficou zerada; veja a observação)') : null,
          resumo.matriz ? h('li', null, 'Matriz: créditos e débitos por CFOP preenchidos pelo SPED Fiscal da matriz. Confira as linhas antes de importar.') : h('li', null, 'Matriz: o SPED Fiscal da matriz não veio junto, então os créditos e débitos por CFOP ficam para você preencher.'),
          resumo.cfopsFora?.length ? h('li', null, h('b', null, 'CFOPs da matriz fora do modelo: '), resumo.cfopsFora.join(', '), '. Se algum gerar crédito ou débito, peça a inclusão pelo suporte.') : null),
      ]);
    }
    desenhaAlug();
    fecha = abrirModal('Planilha do PIS e COFINS', [
      h('div', { class: 'pcmrow' }, h('span', { class: 'small' }, 'Competência'), selComp),
      h('div', { class: 'small muted', style: { margin: '6px 0 12px' } }, 'Mesmo layout que o apura. lê, com as fórmulas certas em todas as linhas e uma linha para cada filial.'),
      drop, dropEn, h('div', { style: { marginTop: '14px' } }, caixaAlug), bar, st,
      h('div', { class: 'msg slim info', style: { marginTop: '12px' } }, 'Precisa de uma linha, um CFOP ou um campo que não está no modelo? ',
        h('a', { id: 'pc-pedido', onclick: () => abrirSuporte(S.store, 'PIS e COFINS · planilha modelo', { categoria: 'sugestao', assunto: 'Pedido: incluir na planilha do PIS e COFINS', dica: 'Diga o que precisa entrar na planilha (linha, CFOP, campo) e anexe a planilha ou um print.' }) }, 'Peça ao suporte'), ' e anexe a planilha.'),
    ], [['Baixar modelo vazio', () => gerar(true)], ['Preencher pelos SPED Fiscal', () => gerar(false), 'primary']], true);
  }

  // ------------------------------------------------------------ landing
  async function landing() {
    // competências guardadas com o cálculo antigo: atualiza antes de listar
    for (const r of await S.store.modulosFeitos(emp.id, 'piscofins').catch(() => [])) if (r.dados?.P) await atualizarSeMudou(r).catch(() => {});
    return landingModulo({ S, modulo: 'piscofins', titulo: 'PIS e COFINS', sub: 'Apuração não cumulativa · matriz e filiais', cabecalho,
      novo: () => desenha(telaImportar()), abrir: async (reg, o) => desenha(reg.status === 'concluida' && !o?.continuar ? await demoDe(reg) : await abrirReg(reg)),
      vazio: 'Nenhuma apuração de PIS e COFINS ainda.', excluir: (c) => excluirComp(c), acoesExtra: [h('button', { class: 'btn ghost sm', id: 'pc-modelo', onclick: () => modeloPlanilha() }, icon('baixar', 14), 'Planilha do mês'), h('button', { class: 'btn ghost sm', id: 'pc-baixar-modelo', onclick: () => baixarPlanilhaModelo() }, icon('baixar', 14), 'Baixar planilha modelo'), h('button', { class: 'btn ghost sm', id: 'pc-gerar-contrib', onclick: async () => desenha(await telaGerarContrib({ S, cabecalho, voltar: async () => desenha(await landing()) })) }, 'Gerar contribuições')] });
  }
  // depois de trocar o mês do topo para o da planilha, abre direto a apuração
  if (SESS._abrir === k && SESS[k]) { delete SESS._abrir; raiz.replaceChildren(trabalho(SESS[k])); return raiz; }
  raiz.replaceChildren(await landing());
  return raiz;
}
