// apura. — Fiscal · Simples Nacional: importa as notas do mês e mostra o resumo da apuração do DAS.
// Faturamento segregado por anexo (revenda, produção própria, serviços; ST, monofásico, ISS retido, exportação),
// RBT12 pelos meses anteriores (o extrato do PGDAS-D é pedido uma vez), alíquota efetiva, partilha por tributo e o DAS.
// Compras do mês aparecem só para informação. Conferência com o valor do PGDAS-D.
// Guardado em apuracoes: dados.modulo = 'simples' (cada competência) e 'simples_config' (uma vez por empresa).
import { h, icon, toast, fmtMoeda, fmtData, compLonga, confirmar } from '../ui.js';
import { landingModulo } from './modulo.js';
import { abrirModal, imprimir } from './fronteira.js';
import { lerXmlNFe, lerDanfe, textoDoPdf, tipoPdf, lerZip } from '../fiscal/leitura.js';
import { lerXmlNfse, lerDanfse } from '../fiscal/nfse.js';
import { linhasPdf } from './nfse.js';
import { apurarSimples, classificarNotas, rbt12De, lerExtratoPgdas, TRIBUTOS_ORDEM, ANEXOS } from '../fiscal/simples.js';
import { ajustarDiaUtil } from '../fin/financeiro.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';

const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const pct = (v, d = 2) => (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
const num = (v) => { const s = String(v ?? '').trim(); if (!s) return null; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : null; };
const mesTxt = (k) => { const [a, m] = k.split('-'); return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m) - 1]}/${a.slice(2)}`; };
const somaComp = (c, n) => { const [a, m] = c.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const NOME_TRIB = { IRPJ: 'IRPJ', CSLL: 'CSLL', COFINS: 'COFINS', PIS: 'PIS/Pasep', CBS: 'CBS', IBS: 'IBS', CPP: 'CPP (INSS patronal)', IPI: 'IPI', ICMS: 'ICMS', ISS: 'ISS' };
const ANEXO_SERV = [['III', 'Anexo III'], ['IV', 'Anexo IV (CPP fora do DAS)'], ['V*', 'Fator R (Anexo III ou V)']];
const SESS = {}; // notas lidas nesta sessão (não vão para o banco: guardamos só o resumo de cada nota)

export async function viewSimplesNacional({ S, cabecalho }) {
  const emp = S.empresa; const raiz = h('div', { class: 'vin', id: 'sn' });
  const desenha = (el) => { raiz.replaceChildren(el); window.scrollTo({ top: 0 }); };
  // ------------------------------------------------------------ configuração da empresa (uma vez)
  const cfgRegs = await S.store.modulosFeitos(emp.id, 'simples_config').catch(() => []);
  let regCfg = cfgRegs[0] || null;
  const C = { anexoServico: 'III', folha12: '', inicio: '', historico: {}, ...(regCfg?.dados || {}) };
  async function salvarCfg() {
    const r = await S.store.salvarApuracao({ id: regCfg?.id, empresa_id: emp.id, competencia: '2000-01-01', modo: 'manual', status: 'concluida', dados: { ...C, modulo: 'simples_config' }, resultado: {} });
    if (!regCfg) regCfg = { id: r.id };
  }
  // receitas dos meses já apurados aqui entram sozinhas no histórico
  async function historico() {
    const regs = await S.store.modulosFeitos(emp.id, 'simples').catch(() => []);
    const H = { ...(C.historico || {}) };
    for (const r of regs) if (r.status === 'concluida' && typeof r.resultado?.receitaMes === 'number') H[String(r.competencia).slice(0, 7)] = r.resultado.receitaMes;
    return { H, regs };
  }

  // Fator R: folha dos 12 meses pelo DP do apura. (salários + 13º proporcional + FGTS 8% + pró-labore informado); dá para corrigir à mão
  async function folhaDoDp(comp) {
    const fs = await S.store.funcionarios(emp.id).catch(() => []);
    const ini = somaComp(comp, -12); let total = 0; let n = 0; let restrito = 0;
    for (const f of fs) {
      if (f.salarioRestrito) { restrito++; continue; }
      const sal = Number(f.salario) || 0; if (!sal) continue;
      const adm = String(f.admissao || '').slice(0, 7); const sai = String(f.demissao || f.rescisao?.entrada?.saida || '').slice(0, 7);
      let meses = 0; for (let i = 0; i < 12; i++) { const m = somaComp(ini, i); if ((!adm || m >= adm) && (!sai || m <= sai) && !(f.situacao === 'demitido' && !sai)) meses++; }
      if (!meses) continue; n++;
      total += sal * meses * (1 + 1 / 12) * 1.08; // 13º proporcional e FGTS 8%
    }
    const pl = (num(C.proLabore) || 0) * 12;
    return { valor: r2(total + pl), funcionarios: n, restrito, proLabore: pl, temDp: fs.length > 0 };
  }

  // ------------------------------------------------------------ uma competência
  async function abrirComp(reg) {
    const comp = reg ? String(reg.competencia).slice(0, 7) : S.comp;
    const k = emp.id + '|' + comp;
    const F = SESS[k] ||= { notas: reg?.dados?.notas || [], manuais: reg?.dados?.manuais || [], excluidas: new Set(reg?.dados?.excluidas || []), pgdas: reg?.dados?.pgdas || { total: '', trib: {} }, erros: [], prog: null, regId: reg?.id || null, status: reg?.status || 'rascunho' };
    const { H } = await historico();
    const tela = h('div');
    let R = null; let rb = null; let agg = null;

    function agregar() {
      const vivas = F.notas.filter((n) => !F.excluidas.has(n.id));
      const grupos = new Map();
      for (const n of vivas) for (const g of n.receitas || []) { const kk = [g.anexo, g.st, g.mono, g.issRet, g.exporta].join('|'); const x = grupos.get(kk) || { ...g, valor: 0 }; x.valor = r2(x.valor + g.valor); grupos.set(kk, x); }
      for (const m of F.manuais) { const v = num(m.valor) || 0; if (!v) continue; const kk = [m.anexo, !!m.st, !!m.mono, !!m.issRet, false].join('|'); const x = grupos.get(kk) || { anexo: m.anexo, st: !!m.st, mono: !!m.mono, issRet: !!m.issRet, exporta: false, rotulo: '', valor: 0 }; x.valor = r2(x.valor + v); grupos.set(kk, x); }
      const devol = vivas.flatMap((n) => n.devolucoes || []);
      for (const d of devol) { const alvo = [...grupos.values()].filter((g) => (g.anexo === d.anexo || (d.anexo === 'I' && g.anexo === 'II')) && !g.exporta).sort((a, b) => b.valor - a.valor)[0]; if (alvo) alvo.valor = r2(Math.max(0, alvo.valor - d.valor)); }
      const NOME = { I: 'Revenda de mercadorias', II: 'Venda de produção própria', III: 'Serviços', IV: 'Serviços (Anexo IV)', V: 'Serviços (Anexo V)', 'V*': 'Serviços (Fator R)' };
      const receitas = [...grupos.values()].filter((g) => g.valor > 0).map((g) => ({ ...g, rotulo: [NOME[g.anexo] || g.anexo, g.st ? 'com ICMS-ST' : '', g.mono ? 'monofásico' : '', g.issRet ? 'ISS retido' : '', g.exporta ? 'exportação' : ''].filter(Boolean).join(' · ') }));
      const compras = vivas.flatMap((n) => n.compras || []);
      return { receitas, devol, compras, vivas, ignoradas: vivas.filter((n) => n.ignorada) };
    }
    function calcular() {
      agg = agregar();
      const receitaMes = r2(agg.receitas.reduce((s, g) => s + g.valor, 0));
      rb = rbt12De(comp, H, { inicio: C.inicio, receitaMes });
      R = apurarSimples({ comp, rbt12: rb.rbt12, folha12: num(C.folha12), receitas: agg.receitas });
    }
    async function salvar(status = F.status === 'concluida' ? 'concluida' : 'rascunho') {
      calcular();
      const venc = ajustarDiaUtil(`${somaComp(comp, 1)}-20`, 'adia', emp.uf || '');
      const demo = { titulo: 'Simples Nacional', kpis: [{ rotulo: 'DAS a recolher', valor: Math.round(R.das * 100), destaque: true }, { rotulo: 'Faturamento', valor: Math.round(R.receita * 100) }, { rotulo: 'Alíquota efetiva', valor: pct(R.aliquotaMedia), tipo: 'txt' }] };
      const r = await S.store.salvarApuracao({ id: F.regId, empresa_id: emp.id, competencia: comp + '-01', modo: 'manual', status,
        dados: { modulo: 'simples', notas: F.notas, manuais: F.manuais, excluidas: [...F.excluidas], pgdas: F.pgdas },
        resultado: { receitaMes: R.receita, rbt12: R.rbt12, das: R.das, venc, resumo: R, compras: r2(agg.compras.reduce((s, c) => s + c.valor, 0)), demo } });
      F.regId = F.regId || r.id; F.status = status;
      return venc;
    }
    let tSalvar = null; const salvarDepois = () => { clearTimeout(tSalvar); tSalvar = setTimeout(() => salvar().catch(() => {}), 600); };

    // ------------------------------------------------------------ importar notas
    async function importar(files) {
      const fila = Array.from(files).map((f) => ({ nome: f.name, obter: () => f.arrayBuffer().then((b) => new Uint8Array(b)) }));
      let lidas = 0, rep = 0; F.erros = []; let feitos = 0;
      while (fila.length) {
        const f = fila.shift(); feitos++; F.prog = { i: feitos, n: feitos + fila.length, nome: f.nome }; if (feitos % 4 === 1) { redesenha(); await new Promise((ok) => setTimeout(ok, 0)); }
        try {
          const bytes = await f.obter(); const ext = f.nome.toLowerCase().split('.').pop();
          if (ext === 'zip') { (await lerZip(bytes)).forEach((z) => fila.push({ nome: z.nome, obter: async () => z.bytes })); continue; }
          let nfe = [], nfse = [];
          if (ext === 'xml') {
            const t = new TextDecoder('utf-8').decode(bytes);
            if (/<(NFSe|CompNfse|infNFSe)\b/i.test(t)) nfse = [lerXmlNfse(t, f.nome)]; else nfe = [lerXmlNFe(t, f.nome)];
          } else if (ext === 'pdf') {
            const pags = await textoDoPdf(bytes); if (!pags.flat().length) throw new Error('PDF sem texto (escaneado). Use o XML');
            const tp = tipoPdf(pags);
            if (tp === 'danfe') nfe = lerDanfe(pags, f.nome);
            else if (tp === 'nfse') nfse = [lerDanfse(linhasPdf(pags), f.nome)];
            else { const ex = lerExtratoPgdas(pags); if (Object.keys(ex.meses).length) { usarExtrato(ex); continue; } throw new Error('PDF não reconhecido (nem DANFE, nem DANFSe, nem extrato do PGDAS-D)'); }
          } else throw new Error('Formato não suportado');
          for (const n of nfe) addNota(classificarNotas({ nfe: [n], emp, anexoServico: C.anexoServico }), n.chave || `${n.emit?.cnpj}-${n.numero}`, n.mod === '65' ? 'NFC-e' : 'NF-e', n) ? lidas++ : rep++;
          for (const x of nfse) addNota(classificarNotas({ nfse: [x], emp, anexoServico: C.anexoServico }), x.chave || `${x.prest?.cnpj}-${x.numero}`, 'NFS-e', x) ? lidas++ : rep++;
        } catch (e) { F.erros.push(`${f.nome}: ${e.message}`); }
      }
      F.prog = null; F.ultima = { lidas, rep };
      await salvar().catch((e) => toast(e.message)); redesenha();
    }
    function addNota(c, id, tipo, n) {
      if (F.notas.some((x) => x.id === id)) return false;
      const nr = c.notasReceita[0]; const dv = c.devolucoes[0]; const cp = c.compras[0]; const ig = c.ignoradas[0];
      F.notas.push({ id, tipo: cp ? cp.tipo : tipo, numero: (nr || dv || cp || ig || {}).numero || n.numero, emissao: (nr || dv || cp || {}).emissao || n.emissao || '', quem: (nr || dv || cp || {}).quem || '',
        valor: nr?.valor ?? dv?.valor ?? cp?.valor ?? 0, papel: nr ? 'receita' : dv ? 'devolucao' : cp ? 'compra' : 'ignorada', motivo: ig?.motivo || '', issRet: !!nr?.issRet,
        receitas: c.receitas.map(({ anexo, st, mono, issRet, exporta, valor }) => ({ anexo, st, mono, issRet, exporta, valor })), devolucoes: c.devolucoes, compras: c.compras, ignorada: !!ig });
      return true;
    }
    async function usarExtrato(ex) {
      const n = Object.keys(ex.meses).length; if (!n) return;
      C.historico = { ...(C.historico || {}), ...ex.meses }; Object.assign(H, ex.meses);
      await salvarCfg().catch((e) => toast(e.message));
      toast(`Extrato do PGDAS-D lido: ${n} mes(es) guardado(s)${ex.rbt12 != null ? ` · RBT12 do extrato ${fmtMoeda(ex.rbt12)}` : ''}.`);
    }

    // ------------------------------------------------------------ meses anteriores (RBT12)
    function editarMeses() {
      const meses = []; for (let i = 12; i >= 1; i--) meses.push(somaComp(comp, -i));
      const ins = meses.map((m) => h('input', { class: 'input num', 'data-mes': m, inputmode: 'decimal', placeholder: '0,00', value: H[m] !== undefined ? String(H[m]).replace('.', ',') : '' }));
      const iIni = h('input', { class: 'input', id: 'sn-inicio', type: 'month', value: (C.inicio || '').slice(0, 7) });
      const arq = h('input', { type: 'file', accept: '.pdf', style: { display: 'none' }, onchange: async () => { try { const pags = await textoDoPdf(new Uint8Array(await arq.files[0].arrayBuffer())); const ex = lerExtratoPgdas(pags); if (!Object.keys(ex.meses).length) { toast('Não encontrei as receitas anteriores neste PDF. Confira se é o extrato do PGDAS-D.'); return; } ins.forEach((i) => { if (ex.meses[i.dataset.mes] !== undefined) i.value = String(ex.meses[i.dataset.mes]).replace('.', ','); }); C.historico = { ...(C.historico || {}), ...ex.meses }; toast(`Extrato lido: ${Object.keys(ex.meses).length} mes(es).`); } catch (e) { toast(e.message); } } });
      const fechar = abrirModal('Receitas dos 12 meses anteriores', [
        h('p', { class: 'small muted', style: { margin: '-4px 0 12px' } }, `A alíquota de ${compLonga(comp)} sai da soma destes meses (RBT12). Importe o extrato do PGDAS-D uma vez: o apura. guarda os meses e, daí para frente, soma sozinho cada mês apurado aqui.`),
        h('div', { class: 'sn-ext' }, h('button', { class: 'btn primary sm', id: 'sn-ext-btn', onclick: () => arq.click() }, icon('upload', 14), 'Importar extrato do PGDAS-D (PDF)'), arq),
        h('div', { class: 'sn-meses' }, ...meses.map((m, i) => h('label', { class: 'cpo' }, h('span', null, mesTxt(m)), ins[i]))),
        h('label', { class: 'cpo', style: { marginTop: '10px', maxWidth: '260px' } }, h('span', null, 'Início das atividades (se tiver menos de 12 meses)'), iIni),
      ], [['Salvar', async () => {
        for (const i of ins) { const v = num(i.value); if (v === null) delete C.historico[i.dataset.mes]; else C.historico[i.dataset.mes] = v; }
        C.inicio = iIni.value || ''; Object.keys(H).forEach((k2) => delete H[k2]); Object.assign(H, (await historico()).H);
        try { await salvarCfg(); fechar(); await salvar(); redesenha(); toast('Meses anteriores guardados.'); } catch (e) { toast(e.message); }
      }, 'primary']], true);
    }

    // ------------------------------------------------------------ tela
    function redesenha() {
      calcular();
      const travada = F.status === 'concluida';
      const inp = h('input', { type: 'file', multiple: true, accept: '.xml,.pdf,.zip', style: { display: 'none' }, onchange: () => importar(inp.files) });
      const drop = travada ? null : h('div', { class: 'drop slim2', id: 'sn-drop', tabindex: '0', onclick: () => inp.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); importar(e.dataTransfer.files); } },
        ...(F.prog ? [h('b', null, `Lendo ${F.prog.i} de ${F.prog.n} arquivo(s)…`), h('div', { class: 'small muted' }, F.prog.nome || '')]
          : [h('b', null, 'Arraste as notas do mês: XML ou PDF de NF-e, NFC-e e NFS-e'), h('div', { class: 'small muted' }, 'Vendas, serviços prestados, devoluções e compras juntos: o apura. separa pelo CNPJ e pelo CFOP. ZIP também vale.')]), inp);
      const faltam = rb.faltam.length && !rb.proporcional;
      const cardRbt = h('div', { class: 'card sn-rbt ' + (faltam ? 'warn' : ''), id: 'sn-rbt' },
        h('div', null, h('small', null, `RBT12 de ${compLonga(comp)}`), h('b', { class: 'num' }, fmtMoeda(rb.rbt12)),
          h('span', null, rb.primeiroMes ? 'Primeiro mês de atividade: receita do mês × 12' : rb.proporcional ? `Início das atividades: média de ${rb.meses.length} mês(es) × 12` : faltam ? `Faltam ${rb.faltam.length} mês(es): ${rb.faltam.map(mesTxt).join(', ')}` : '12 meses completos')),
        h('button', { class: 'btn ' + (faltam ? 'primary' : 'ghost') + ' sm', id: 'sn-meses', onclick: editarMeses }, faltam ? 'Importar extrato do PGDAS-D' : 'Ver meses anteriores'));
      const cfg = h('div', { class: 'card sn-cfg' },
        h('label', { class: 'cpo' }, h('span', null, 'Serviços prestados vão para o'), h('select', { class: 'input', id: 'sn-anexo-serv', disabled: travada, onchange: async (e) => { C.anexoServico = e.target.value; reclassificar(); await salvarCfg().catch(() => {}); redesenha(); salvarDepois(); } }, ...ANEXO_SERV.map(([v, t]) => h('option', { value: v, selected: C.anexoServico === v }, t)))),
        C.anexoServico === 'V*' ? h('label', { class: 'cpo' }, h('span', null, 'Folha dos últimos 12 meses (Fator R)'), h('input', { class: 'input num', id: 'sn-folha', inputmode: 'decimal', disabled: travada, value: C.folha12 || '', placeholder: '0,00', onchange: async (e) => { C.folha12 = e.target.value; C.folhaOrigem = 'informado'; await salvarCfg().catch(() => {}); redesenha(); salvarDepois(); } }),
          h('small', { class: 'muted', id: 'sn-folha-origem' }, C.folhaOrigem === 'dp' ? `Puxado do DP do apura. em ${C.folhaEm || ''}: ${C.folhaTexto || ''}` : C.folha12 ? 'Informado por você' : 'Informe a folha ou puxe do DP'),
          R.fatorR != null ? h('small', { class: 'muted' }, `Fator R ${pct(R.fatorR)} → ${R.fatorR >= 0.28 ? 'Anexo III' : 'Anexo V'}`) : null) : null,
        C.anexoServico === 'V*' ? h('label', { class: 'cpo' }, h('span', null, 'Pró-labore mensal dos sócios'), h('input', { class: 'input num', id: 'sn-prolabore', inputmode: 'decimal', disabled: travada, value: C.proLabore || '', placeholder: '0,00', onchange: async (e) => { C.proLabore = e.target.value; await salvarCfg().catch(() => {}); } }),
          travada ? null : h('button', { type: 'button', class: 'btn ghost sm', id: 'sn-puxar-dp', onclick: async () => {
            const f = await folhaDoDp(comp);
            if (!f.temDp) { toast('Esta empresa ainda não tem funcionários no DP do apura. Informe a folha no campo.'); return; }
            if (f.restrito && !f.funcionarios) { toast('Os salários desta empresa estão restritos no DP. Informe a folha no campo.'); return; }
            C.folha12 = String(f.valor).replace('.', ','); C.folhaOrigem = 'dp'; C.folhaEm = new Date().toLocaleDateString('pt-BR');
            C.folhaTexto = `salários, 13º e FGTS de ${f.funcionarios} funcionário(s)${f.proLabore ? ' + pró-labore' : ''}${f.restrito ? ` · ${f.restrito} com salário restrito ficaram de fora` : ''}`;
            await salvarCfg().catch(() => {}); redesenha(); salvarDepois(); toast('Folha puxada do DP. Confira e corrija se precisar.');
          } }, 'Puxar do DP')) : null);

      // receitas e DAS
      const kpi = (id, rot, val, sub, dest) => h('div', { class: 'card sn-k' + (dest ? ' dest' : ''), id }, h('small', null, rot), h('strong', { class: 'num' }, val), sub ? h('span', null, sub) : null);
      const g0 = R.grupos[0];
      const venc = ajustarDiaUtil(`${somaComp(comp, 1)}-20`, 'adia', emp.uf || '');
      const kpis = h('div', { class: 'sn-kpis' },
        kpi('sn-k-fat', 'Faturamento do mês', fmtMoeda(R.receita), `${agg.vivas.filter((n) => n.papel === 'receita').length} nota(s)${F.manuais.some((m) => num(m.valor)) ? ' + receitas sem nota' : ''}`),
        kpi('sn-k-rbt', 'RBT12', fmtMoeda(R.rbt12), g0 ? `${g0.faixa}ª faixa` : '—'),
        kpi('sn-k-aliq', 'Alíquota efetiva', R.receita ? pct(R.aliquotaMedia, 4) : '—', g0 ? R.grupos.length > 1 ? 'média das receitas' : `nominal ${String(g0.nominal).replace('.', ',')}%` : ''),
        kpi('sn-k-das', 'DAS a recolher', fmtMoeda(R.das), `vence ${fmtData(venc)}`, true));
      const tribs = TRIBUTOS_ORDEM.filter((t) => R.totais[t] !== undefined);
      const tabTrib = h('div', { class: 'card sn-trib' }, h('h3', null, 'Imposto por imposto'),
        h('table', { class: 'tbl res', id: 'sn-tab-trib' }, h('thead', null, h('tr', null, h('th', null, 'Tributo'), h('th', { class: 'r' }, 'Valor'), h('th', { class: 'r' }, '% do DAS'))),
          h('tbody', null, ...tribs.map((t) => h('tr', null, h('td', null, NOME_TRIB[t]), h('td', { class: 'r num' }, fmtMoeda(R.totais[t])), h('td', { class: 'r num muted' }, R.das ? pct(R.totais[t] / R.das, 1) : '—')))),
          h('tfoot', null, h('tr', null, h('td', null, h('b', null, 'DAS a recolher')), h('td', { class: 'r num' }, h('b', null, fmtMoeda(R.das))), h('td')))),
        R.reforma ? h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Desde 2027 a CBS e uma pequena parcela do IBS ocupam, no DAS, o lugar do PIS e da COFINS (LC 214/2025).') : null);
      const tabRec = h('div', { class: 'card sn-rec' }, h('h3', null, 'Receitas do mês'),
        R.grupos.length ? h('table', { class: 'tbl res', id: 'sn-tab-rec' }, h('thead', null, h('tr', null, h('th', null, 'Receita'), h('th', null, 'Anexo · faixa'), h('th', { class: 'r' }, 'Alíquota'), h('th', { class: 'r' }, 'Receita'), h('th', { class: 'r' }, 'DAS'))),
          h('tbody', null, ...R.grupos.map((g) => h('tr', null, h('td', null, g.rotulo, g.tirados.length ? h('small', { class: 'muted', style: { display: 'block' } }, 'Sem ' + g.tirados.filter((t) => R.totais[t] !== undefined || ['ICMS', 'ISS', 'PIS', 'COFINS'].includes(t)).join(', ') + ' nesta receita') : null),
            h('td', null, `${g.anexo} · ${g.faixa}ª`), h('td', { class: 'r num' }, pct(g.aliquotaAplicada, 4)), h('td', { class: 'r num' }, fmtMoeda(g.valor)), h('td', { class: 'r num' }, fmtMoeda(g.das)))))) :
          h('div', { class: 'small muted' }, 'Nenhuma receita ainda. Importe as notas de venda e de serviço do mês.'),
        travada ? null : h('button', { class: 'btn ghost sm', id: 'sn-manual', style: { marginTop: '10px' }, onclick: receitaManual }, '+ Receita sem nota'),
        F.manuais.length ? h('div', { class: 'sn-man' }, ...F.manuais.map((m, i) => h('div', { class: 'sn-manl' }, h('span', null, `${m.desc || 'Receita sem nota'} · Anexo ${m.anexo}${m.st ? ' · ICMS-ST' : ''}${m.mono ? ' · monofásico' : ''}${m.issRet ? ' · ISS retido' : ''}`), h('b', { class: 'num' }, fmtMoeda(num(m.valor) || 0)), travada ? null : h('button', { class: 'lnk', onclick: () => { F.manuais.splice(i, 1); redesenha(); salvarDepois(); } }, 'tirar')))) : null,
        agg.devol.length ? h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, `Devoluções de venda descontadas: ${fmtMoeda(r2(agg.devol.reduce((s, d) => s + d.valor, 0)))} (${agg.devol.length} nota(s)).`) : null);
      // limite do ano: receita acumulada no ano-calendário (RBA), com o limite proporcional no ano de início
      const anoC = comp.slice(0, 4); let rba = R.receita; for (const [k2, v] of Object.entries(H)) if (k2.startsWith(anoC) && k2 < comp) rba += Number(v) || 0; rba = r2(rba);
      const iniAno = C.inicio && String(C.inicio).slice(0, 4) === anoC ? Number(String(C.inicio).slice(5, 7)) : 1; const mesesAno = 12 - iniAno + 1;
      const lim = (x) => r2(x * mesesAno / 12); const sub = lim(3600000), teto = lim(4800000);
      const avLim = [];
      if (rba > teto * 1.2) avLim.push(`Receita do ano (${fmtMoeda(rba)}) passou o limite do Simples (${fmtMoeda(teto)}) em mais de 20%: a exclusão vale a partir do mês seguinte (LC 123/2006, art. 3º, §§ 9º-A e 10).`);
      else if (rba > teto) avLim.push(`Receita do ano (${fmtMoeda(rba)}) passou o limite do Simples (${fmtMoeda(teto)}), em até 20%: a exclusão vale a partir de janeiro do ano seguinte.`);
      else if (rba > sub * 1.2) avLim.push(`Receita do ano (${fmtMoeda(rba)}) passou o sublimite (${fmtMoeda(sub)}) em mais de 20%: o ICMS e o ISS saem do DAS a partir do mês seguinte.`);
      else if (rba > sub) avLim.push(`Receita do ano (${fmtMoeda(rba)}) passou o sublimite (${fmtMoeda(sub)}), em até 20%: o ICMS e o ISS saem do DAS a partir de janeiro do ano seguinte.`);
      else if (rba >= sub * 0.85) avLim.push(`Atenção: a receita do ano (${fmtMoeda(rba)}) já está em ${pct(rba / sub, 0)} do sublimite de ${fmtMoeda(sub)}. Faltam ${fmtMoeda(r2(sub - rba))}.`);
      const outroMes = agg.vivas.filter((n) => n.papel !== 'ignorada' && n.emissao && n.emissao.slice(0, 7) !== comp);
      const listaAv = [...avLim, ...R.avisos, ...(outroMes.length ? [`${outroMes.length} nota(s) emitida(s) fora de ${compLonga(comp)} (${[...new Set(outroMes.map((n) => mesTxt(n.emissao.slice(0, 7))))].join(', ')}). Confira se são deste mês; se não forem, tire-as do cálculo na lista de notas.`] : [])];
      const avisos = listaAv.length ? h('div', { class: 'msg warn slim', id: 'sn-avisos' }, ...listaAv.map((a) => h('div', null, a))) : null;

      // conferência com o PGDAS-D
      const conf = h('div', { class: 'card sn-conf', id: 'sn-conf' });
      const desenhaConf = () => {
        const tot = num(F.pgdas.total); const dif = tot === null ? null : r2(tot - R.das);
        const linhaTrib = (t) => { const v = num(F.pgdas.trib?.[t]); const d = v === null ? null : r2(v - (R.totais[t] || 0));
          return h('tr', null, h('td', null, NOME_TRIB[t]), h('td', { class: 'r num' }, fmtMoeda(R.totais[t] || 0)), h('td', { class: 'r' }, h('input', { class: 'input num sn-pin', inputmode: 'decimal', placeholder: '0,00', value: F.pgdas.trib?.[t] || '', disabled: travada, onchange: (e) => { F.pgdas.trib = { ...(F.pgdas.trib || {}), [t]: e.target.value }; desenhaConf(); salvarDepois(); } })),
            h('td', { class: 'r' }, d === null ? '' : Math.abs(d) <= 0.01 ? h('span', { class: 'sn-ok' }, '✓') : h('span', { class: 'sn-dif' }, (d > 0 ? '+' : '') + fmtMoeda(d)))); };
        conf.replaceChildren(h('h3', null, 'Conferir com o PGDAS-D'),
          h('div', { class: 'sn-confl' }, h('label', { class: 'cpo' }, h('span', null, 'DAS calculado no PGDAS-D'), h('input', { class: 'input num', id: 'sn-pgdas', inputmode: 'decimal', placeholder: '0,00', value: F.pgdas.total || '', disabled: travada, onchange: (e) => { F.pgdas.total = e.target.value; desenhaConf(); salvarDepois(); } })),
            dif === null ? h('span', { class: 'small muted' }, 'Digite o valor do DAS do PGDAS-D para conferir.') : Math.abs(dif) <= 0.01 ? h('span', { class: 'sn-ok big', id: 'sn-conf-ok' }, '✓ Bate com o apura.') : h('span', { class: 'sn-dif big', id: 'sn-conf-dif' }, `Diferença de ${fmtMoeda(Math.abs(dif))} (${dif > 0 ? 'PGDAS-D maior' : 'PGDAS-D menor'})`)),
          h('details', { class: 'sn-det', open: Object.values(F.pgdas.trib || {}).some((v) => num(v) !== null) || (dif !== null && Math.abs(dif) > 0.01) }, h('summary', null, 'Conferir imposto por imposto'),
            h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Tributo'), h('th', { class: 'r' }, 'apura.'), h('th', { class: 'r' }, 'PGDAS-D'), h('th', { class: 'r' }, ''))), h('tbody', null, ...tribs.map(linhaTrib)))));
      };
      desenhaConf();

      // compras (só informação)
      const comp2 = agg.compras; const totC = r2(comp2.reduce((s, c) => s + c.valor, 0));
      const porForn = new Map(); for (const c of comp2) porForn.set(c.quem || c.cnpj, r2((porForn.get(c.quem || c.cnpj) || 0) + c.valor));
      const top = [...porForn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      const compras = h('div', { class: 'card sn-comp', id: 'sn-compras' }, h('div', { class: 'sn-selo' }, icon('alerta', 13), 'Só para informação · não entra no cálculo do Simples'),
        h('h3', null, 'Compras do mês'),
        comp2.length ? h('div', null, h('div', { class: 'sn-ct' }, h('b', { class: 'num' }, fmtMoeda(totC)), h('span', null, `${comp2.length} nota(s) de compra e serviço tomado`)),
          h('ul', { class: 'sn-forn' }, ...top.map(([n, v]) => h('li', null, h('span', null, n), h('b', { class: 'num' }, fmtMoeda(v)))))) : h('div', { class: 'small muted' }, 'Nenhuma nota de compra importada. Se quiser acompanhar, importe as notas de entrada junto.'));

      // notas importadas
      const lst = F.notas.length ? h('details', { class: 'card sn-notas', id: 'sn-notas' }, h('summary', null, `Notas importadas (${F.notas.length})`, F.excluidas.size ? ` · ${F.excluidas.size} fora do cálculo` : ''),
        h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Emissão'), h('th', null, 'Com quem'), h('th', null, 'Entra como'), h('th', { class: 'r' }, 'Valor'), h('th'))),
          h('tbody', null, ...F.notas.map((n) => { const fora = F.excluidas.has(n.id);
            return h('tr', { class: fora ? 'sn-fora' : '' }, h('td', null, `${n.tipo} ${n.numero || ''}`), h('td', null, n.emissao ? fmtData(n.emissao) : '—'), h('td', null, n.quem || '—'),
              h('td', null, ({ receita: n.issRet ? 'Receita · ISS retido' : 'Receita', devolucao: 'Devolução de venda', compra: 'Compra (informação)', ignorada: 'Fora: ' + (n.motivo || '') })[n.papel]),
              h('td', { class: 'r num' }, fmtMoeda(n.valor)), h('td', { class: 'r' }, travada || n.papel === 'ignorada' ? null : h('button', { class: 'lnk', onclick: () => { if (fora) F.excluidas.delete(n.id); else F.excluidas.add(n.id); redesenha(); salvarDepois(); } }, fora ? 'voltar' : 'tirar'))); })))) : null;
      const ult = F.ultima ? h('div', { class: 'msg ' + (F.ultima.lidas ? 'ok' : 'warn') + ' slim' }, `${F.ultima.lidas} nota(s) nova(s)${F.ultima.rep ? ` · ${F.ultima.rep} repetida(s)` : ''}${F.erros.length ? ` · ${F.erros.length} arquivo(s) com problema` : ''}.`) : null;
      const erros = F.erros.length ? h('details', { class: 'msg err slim' }, h('summary', null, 'Arquivos não lidos'), h('ul', null, ...F.erros.map((e) => h('li', null, e)))) : null;

      tela.replaceChildren(
        cabecalho('Simples Nacional', `${compLonga(comp)} · apuração do DAS`, [
          h('button', { class: 'btn ghost sm', onclick: () => voltar() }, '← Competências'),
          h('button', { class: 'btn ghost sm', id: 'sn-excel', onclick: excel }, icon('baixar', 14), 'Excel'),
          h('button', { class: 'btn ghost sm', id: 'sn-pdf', onclick: pdf }, icon('doc', 14), 'PDF'),
          travada ? h('button', { class: 'btn ghost', id: 'sn-reabrir', onclick: async () => { await salvar('rascunho'); redesenha(); toast('Competência reaberta.'); } }, 'Reabrir')
            : h('button', { class: 'btn primary', id: 'sn-concluir', onclick: concluir }, 'Concluir')]),
        travada ? h('div', { class: 'msg ok slim', id: 'sn-concluida' }, `Competência concluída. A receita de ${compLonga(comp)} já entra no RBT12 dos próximos meses.`) : null,
        drop, ult, erros, cardRbt, kpis, avisos, h('div', { class: 'sn-grid' }, h('div', null, tabRec, tabTrib), h('div', null, conf, compras)), cfg, lst);
    }
    function reclassificar() { /* o anexo dos serviços muda a classificação das notas de serviço já importadas */
      for (const n of F.notas) for (const g of n.receitas || []) if (['III', 'IV', 'V*', 'V'].includes(g.anexo) && !['I', 'II'].includes(g.anexo)) g.anexo = C.anexoServico;
    }
    function receitaManual() {
      const d = { desc: '', anexo: 'I', valor: '', st: false, mono: false, issRet: false };
      const fechar = abrirModal('Receita sem nota', [
        h('p', { class: 'small muted', style: { margin: '-4px 0 12px' } }, 'Para vendas que não estão nas notas importadas (por exemplo, cupons do PDV que não vieram em XML).'),
        h('label', { class: 'cpo' }, h('span', null, 'Descrição'), h('input', { class: 'input', id: 'sn-m-desc', placeholder: 'Ex.: cupons do PDV', oninput: (e) => { d.desc = e.target.value; } })),
        h('label', { class: 'cpo' }, h('span', null, 'Atividade'), h('select', { class: 'input', id: 'sn-m-anexo', onchange: (e) => { d.anexo = e.target.value; } }, h('option', { value: 'I' }, 'Revenda de mercadorias (Anexo I)'), h('option', { value: 'II' }, 'Produção própria (Anexo II)'), h('option', { value: C.anexoServico }, 'Serviços'))),
        h('label', { class: 'cpo' }, h('span', null, 'Valor'), h('input', { class: 'input num', id: 'sn-m-valor', inputmode: 'decimal', placeholder: '0,00', oninput: (e) => { d.valor = e.target.value; } })),
        h('div', { class: 'chips', style: { marginTop: '8px' } }, ...[['st', 'Com ICMS-ST'], ['mono', 'PIS/COFINS monofásico'], ['issRet', 'ISS retido']].map(([kk, t]) => { const b = h('button', { type: 'button', class: 'chip', onclick: () => { d[kk] = !d[kk]; b.classList.toggle('on', d[kk]); } }, t); return b; })),
      ], [['Incluir', () => { if (!num(d.valor)) { toast('Informe o valor.'); return; } F.manuais.push(d); fechar(); redesenha(); salvarDepois(); }, 'primary']]);
    }
    async function concluir() {
      calcular();
      if (!R.receita && !(await confirmar({ titulo: 'Concluir sem faturamento?', texto: `${compLonga(comp)} fica com receita zero e DAS zero.`, ok: 'Concluir' }))) return;
      if (rb.faltam.length && !rb.proporcional && !(await confirmar({ titulo: 'Faltam meses no RBT12', texto: `Faltam ${rb.faltam.map(mesTxt).join(', ')}. Sem eles, a alíquota pode sair menor do que a do PGDAS-D. Concluir assim mesmo?`, ok: 'Concluir' }))) return;
      try {
        const venc = await salvar('concluida');
        if (R.das > 0) {
          const atuais = (await S.store.guias(emp.id).catch(() => [])).filter((g) => g.modulo === 'simples' && String(g.competencia).slice(0, 7) === comp);
          await S.store.salvarGuia({ id: atuais[0]?.id, empresa_id: emp.id, modulo: 'simples', receita: 'DAS', receita_descricao: `DAS · Simples Nacional · PA ${comp.split('-').reverse().join('/')}`, competencia: comp + '-01', numero: '', vencimento: venc, valor_cobrado: 0, valor_calculado: R.das, valor_contestavel: 0, status: atuais[0]?.status === 'concluida' ? 'concluida' : 'pendente' }).catch((e) => toast('Guia do DAS não lançada: ' + e.message));
        }
        await S.store.registrar(emp.id, 'simples', 'Simples Nacional concluído', { texto: `${compLonga(comp)} · faturamento ${fmtMoeda(R.receita)} · DAS ${fmtMoeda(R.das)}` }).catch(() => {});
        toast('Competência concluída. O DAS entrou na agenda.'); redesenha();
      } catch (e) { toast(e.message); }
    }
    function docResumo() {
      calcular();
      const marca = S.marca?.nome || S.escritorioNome || '';
      const linha = (a, b) => h('tr', null, h('td', null, a), h('td', { class: 'r' }, b));
      return h('div', { class: 'sn-doc' },
        h('div', { class: 'sn-doch' }, h('div', null, h('h2', null, 'Demonstrativo do Simples Nacional'), h('div', null, `${emp.razao} · CNPJ ${String(emp.cnpj || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}`), h('div', null, `Período de apuração: ${compLonga(comp)}`)), marca ? h('b', null, marca) : null),
        h('table', { class: 'sn-doct' }, h('tbody', null, linha('Faturamento do mês', fmtMoeda(R.receita)), linha('RBT12 (12 meses anteriores)', fmtMoeda(R.rbt12)), linha('Faixa', R.grupos[0] ? `${R.grupos[0].faixa}ª` : '—'), linha('Alíquota efetiva', R.receita ? pct(R.aliquotaMedia, 4) : '—'), linha('DAS a recolher', fmtMoeda(R.das)))),
        h('h3', null, 'Receitas'), h('table', { class: 'sn-doct' }, h('tbody', null, ...R.grupos.map((g) => linha(`${g.rotulo} · Anexo ${g.anexo} · ${g.faixa}ª faixa · ${pct(g.aliquotaAplicada, 4)}`, fmtMoeda(g.valor))))),
        h('h3', null, 'Tributos'), h('table', { class: 'sn-doct' }, h('tbody', null, ...TRIBUTOS_ORDEM.filter((t) => R.totais[t] !== undefined).map((t) => linha(NOME_TRIB[t], fmtMoeda(R.totais[t]))), linha('Total do DAS', fmtMoeda(R.das)))),
        h('p', { class: 'sn-docp' }, 'Compras do mês (só para informação, não entram no cálculo): ' + fmtMoeda(r2(agg.compras.reduce((s, c) => s + c.valor, 0)))),
        h('p', { class: 'sn-docp' }, 'Cálculo de conferência pelo apura. A declaração e o DAS oficiais são gerados no PGDAS-D.'));
    }
    function pdf() { imprimir(docResumo(), `Simples Nacional ${comp.split('-').reverse().join('-')} ${emp.razao}`); }
    function excel() {
      calcular();
      baixar(gerarXlsx([
        { nome: 'Resumo', titulo: `Simples Nacional · ${emp.razao} · ${compLonga(comp)}`, colunas: [{ titulo: 'Item', largura: 40 }, { titulo: 'Valor', largura: 18 }],
          linhas: [['Faturamento do mês', R.receita], ['RBT12', R.rbt12], ['Alíquota efetiva', pct(R.aliquotaMedia, 4)], ['DAS a recolher', R.das], ...TRIBUTOS_ORDEM.filter((t) => R.totais[t] !== undefined).map((t) => [NOME_TRIB[t], R.totais[t]])] },
        { nome: 'Receitas', titulo: 'Receitas do mês', colunas: [{ titulo: 'Receita', largura: 44 }, { titulo: 'Anexo', largura: 8 }, { titulo: 'Faixa', largura: 8 }, { titulo: 'Alíquota', largura: 12 }, { titulo: 'Valor', largura: 16 }, { titulo: 'DAS', largura: 14 }],
          linhas: R.grupos.map((g) => [g.rotulo, g.anexo, g.faixa, pct(g.aliquotaAplicada, 4), g.valor, g.das]) },
        { nome: 'Notas', titulo: 'Notas importadas', colunas: [{ titulo: 'Nota', largura: 18 }, { titulo: 'Emissão', largura: 12 }, { titulo: 'Com quem', largura: 40 }, { titulo: 'Entra como', largura: 24 }, { titulo: 'Valor', largura: 14 }, { titulo: 'No cálculo', largura: 10 }],
          linhas: F.notas.map((n) => [`${n.tipo} ${n.numero || ''}`, n.emissao ? fmtData(n.emissao) : '', n.quem, n.papel, n.valor, F.excluidas.has(n.id) ? 'não' : 'sim']) },
      ], 'apura.'), `Simples Nacional ${comp.split('-').reverse().join('-')}.xlsx`);
    }
    redesenha();
    desenha(tela);
  }
  async function voltar() { desenha(await landing()); }
  async function excluirComp(c) {
    const regs = (await S.store.modulosFeitos(emp.id, 'simples').catch(() => [])).filter((r) => String(r.competencia).slice(0, 7) === c);
    if (!regs.length) return;
    if (!(await confirmar({ titulo: `Excluir ${compLonga(c).toUpperCase()}?`, texto: 'A apuração do Simples desta competência será apagada. A receita deste mês sai do RBT12 dos meses seguintes (a não ser que esteja nos meses anteriores do extrato).', ok: 'Excluir', perigo: true }))) return;
    try { for (const r of regs) await S.store.excluirApuracao(r.id); delete SESS[emp.id + '|' + c]; toast('Competência excluída.'); voltar(); } catch (e) { toast(e.message); }
  }
  async function landing() {
    return landingModulo({ S, modulo: 'simples', titulo: 'Simples Nacional', sub: 'Apuração do DAS pelas notas do mês', cabecalho,
      novo: () => abrirComp(null), abrir: (reg) => abrirComp(reg), vazio: 'Nenhuma apuração do Simples ainda.', excluir: (c) => excluirComp(c) });
  }
  desenha(await landing());
  return raiz;
}
export { ANEXOS };
