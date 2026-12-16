// apura. — Auditoria de ponto (DP): leitura do cartão do Secullum RH e regras do fechamento (21 a 20).
// Nada é inventado: o que não dá para ler com segurança vira pendência para conferência humana.

// ------------------------------------------------------------------ horas
export const paraMin = (s) => { const m = String(s || '').trim().match(/^(-?)(\d{1,4}):(\d{2})$/); if (!m) return null; const v = Number(m[2]) * 60 + Number(m[3]); return m[1] ? -v : v; };
export const fmtHora = (min) => { if (min === null || min === undefined) return ''; const neg = min < 0; const a = Math.abs(min); return `${neg ? '-' : ''}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`; };
const iso = (d) => (d && /^\d{2}\/\d{2}\/\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : '');
export const dataBr = (i) => (i ? `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}` : '');
const diaSemana = (i) => new Date(i + 'T12:00:00').getDay(); // 0 = domingo
const somaDias = (i, n) => { const d = new Date(i + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const dig = (s) => String(s || '').replace(/\D/g, '');
export const chaveFunc = (c) => (c.cpf ? 'cpf:' + dig(c.cpf) : c.folha ? 'folha:' + c.folha : 'nome:' + String(c.nome || '').trim().toUpperCase());

// ------------------------------------------------------------------ leitura do PDF (itens do pdf.js: {s, x, y})
function linhasDe(itens, tol = 3) {
  const rows = [];
  for (const it of [...itens].sort((a, b) => b.y - a.y)) { const r = rows.find((q) => Math.abs(q.y - it.y) <= tol); if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] }); }
  rows.forEach((r) => r.its.sort((a, b) => a.x - b.x));
  return rows;
}
// quebra "14:04 17:48" ou "1SAÍDA" em pedaços com x estimado (o pdf.js às vezes junta células vizinhas)
function pedacos(it) {
  const partes = it.s.split(/\s+/).filter(Boolean);
  if (partes.length === 1) return [it];
  const w = it.w || it.s.length * 4.4; const passo = w / it.s.length; let x = it.x; const out = [];
  for (const p of it.s.split(/(\s+)/)) { if (p.trim()) out.push({ ...it, s: p, x }); x += p.length * passo; }
  return out;
}
const ROTULOS = ['EMPRESA:', 'CNPJ:', 'INSCRIÇÃO:', 'NOME:', 'Nº FOLHA:', 'C.T.P.S.:', 'CPF:', 'ADMISSÃO:', 'FUNÇÃO:', 'DEPARTAMENTO:', 'OBSERVAÇÃO:'];

/** Lê um PDF do Secullum (todas as páginas). Devolve { cartoes: [...], erros: [...] } */
export function lerSecullum(paginas, arquivo = '') {
  const cartoes = []; const erros = [];
  paginas.forEach((itens0, pi) => {
    const itens = itens0.flatMap(pedacos);
    const rows = linhasDe(itens);
    const txt = itens.map((i) => i.s).join(' ');
    if (!/CART[ÃA]O PONTO|Secullum/i.test(txt)) { if (pi === 0) erros.push(`${arquivo}: não parece um cartão ponto do Secullum.`); return; }
    // ---- cabeçalho: rótulo e o valor logo abaixo, na mesma coluna
    const rot = []; // rótulos podem vir quebrados ("Nº" + "FOLHA:")
    for (const r of rows) {
      const ts = r.its.map((i) => i.s);
      for (let k = 0; k < r.its.length; k++) {
        const s1 = ts[k], s2 = `${ts[k]} ${ts[k + 1] || ''}`;
        const achou = ROTULOS.find((L) => L === s1) || ROTULOS.find((L) => L === s2);
        if (achou) { rot.push({ L: achou, x: r.its[k].x, y: r.y }); if (achou === s2 && achou !== s1) k++; }
      }
    }
    const valor = (L) => {
      const r0 = rot.find((x) => x.L === L); if (!r0) return '';
      const mesmos = rot.filter((x) => Math.abs(x.y - r0.y) < 3 && x.x > r0.x).sort((a, b) => a.x - b.x);
      const lim = mesmos.length ? mesmos[0].x - 2 : 9999;
      const abaixo = rows.filter((r) => r.y < r0.y - 2 && r.y > r0.y - 18).sort((a, b) => b.y - a.y);
      for (const r of abaixo) { const v = r.its.filter((i) => i.x >= r0.x - 4 && i.x < lim && !ROTULOS.includes(i.s)).map((i) => i.s).join(' ').trim(); if (v) return v; }
      return '';
    };
    // ---- tabela: cabeçalho DATA ... NOT.TOT.
    const hdr = rows.find((r) => r.its.some((i) => i.s === 'DATA') && r.its.some((i) => /^NORMAIS$/i.test(i.s)));
    if (!hdr) { // página de continuação? junta ao cartão anterior
      if (!cartoes.length) erros.push(`${arquivo}, página ${pi + 1}: não encontrei a tabela de marcações.`);
    }
    const H = (re) => hdr?.its.find((i) => re.test(i.s))?.x;
    const xEnt = hdr ? hdr.its.filter((i) => /^ENTRADA/i.test(i.s)).map((i) => i.x).sort((a, b) => a - b)[0] : null;
    const cols = { NORMAIS: H(/^NORMAIS$/i), FALTAS: H(/^FALTAS$/i), EX50: H(/^EX50%$/i), EX100: H(/^EX100%$/i), SALDO: H(/^SALDO$/i), NOT: H(/^NOT\.?TOT\.?$/i) };
    const largura = xEnt && cols.NORMAIS ? (cols.NORMAIS - xEnt) / 6 : 40;
    const colDe = (x) => {
      if (xEnt && x < xEnt - 6) return 'data';
      if (cols.NORMAIS && x < cols.NORMAIS - 6) return 'b' + Math.max(0, Math.min(5, Math.floor((x - xEnt + 6) / largura)));
      let best = null, d = 1e9; for (const [k, cx] of Object.entries(cols)) if (cx !== undefined && Math.abs(x - cx) < d) { d = Math.abs(x - cx); best = k; } return best;
    };
    const dias = []; let totais = null;
    for (const r of rows) {
      const t0 = r.its[0]?.s || '';
      const ehDia = /^\d{2}\/\d{2}\/\d{4}$/.test(t0); const ehTot = /^TOTAIS$/i.test(t0);
      if (!ehDia && !ehTot) continue;
      const cel = {};
      for (const i of r.its.slice(1)) { const c = colDe(i.x); if (!c || c === 'data') { if (/^(Seg|Ter|Qua|Qui|Sex|S[áa]b|Dom|Fer)$/i.test(i.s)) cel.dia = i.s; continue; } cel[c] = cel[c] ? cel[c] + ' ' + i.s : i.s; }
      if (ehTot) { totais = { normais: cel.NORMAIS || '', faltas: cel.FALTAS || '', ex50: cel.EX50 || '', ex100: cel.EX100 || '', saldo: cel.SALDO || '', not: cel.NOT || '' }; continue; }
      const marcas = []; let ocorr = '';
      for (let k = 0; k < 6; k++) {
        const v = (cel['b' + k] || '').trim(); if (!v) continue;
        const m = v.match(/^(\d{1,2}:\d{2})([*¨^]?)$/);
        if (m) marcas.push({ h: m[1], manual: m[2] === '*', abono: m[2] === '¨', pre: m[2] === '^', pos: k });
        else if (!ocorr) ocorr = v.toUpperCase();
      }
      const data = iso(t0);
      dias.push({ data, dia: cel.dia || '', fer: /^Fer$/i.test(cel.dia || ''), domingo: diaSemana(data) === 0, marcas, ocorr, normais: cel.NORMAIS || '', faltas: cel.FALTAS || '', ex50: cel.EX50 || '', ex100: cel.EX100 || '', saldo: cel.SALDO || '', not: cel.NOT || '' });
    }
    const per = (txt.match(/Per[íi]odo:\s*(\d{2}\/\d{2}\/\d{4})\s*at[ée]\s*(\d{2}\/\d{2}\/\d{4})/i) || []);
    let nome = valor('NOME:'); let folha = valor('Nº FOLHA:');
    const g = nome.match(/^(.*?[A-ZÀ-Ú])(\d{3,})$/); if (g) { nome = g[1]; if (!folha) folha = g[2]; }
    if (hdr) {
      cartoes.push({ arquivo, pagina: pi + 1, empresa: valor('EMPRESA:'), cnpj: dig(valor('CNPJ:')), nome: nome.replace(/\s+/g, ' ').trim(), folha: dig(folha), cpf: dig(valor('CPF:')),
        admissao: iso(valor('ADMISSÃO:')), funcao: valor('FUNÇÃO:'), depto: valor('DEPARTAMENTO:'), ini: iso(per[1] || ''), fim: iso(per[2] || ''), dias, totais });
    } else if (cartoes.length && dias.length) { const c = cartoes[cartoes.length - 1]; c.dias.push(...dias); if (totais) c.totais = totais; }
  });
  return { cartoes, erros };
}

// ------------------------------------------------------------------ regras
export const REGRAS = {
  semControle: /GERENTE/i, // cargos sem auditoria de batidas (CLT, art. 62, II) — indenizações continuam
  mudancaFolgas: '2026-12-14', // até 13/12: 1 folga por semana (6x1); a partir de 14/12: 2 (5x2)
  valorDomingos: 70, // a cada 2 domingos trabalhados em sequência
  valorFeriado: 70,
  cargosAtendimento: /ATENDENTE DE LOJA|ATENDENTE DE LANCHONETE|FRENTE DE LOJA/i,
};
const SEM_TRABALHO = /^(FOLGA|ATESTAD|ATESTADO|DECLARA|F[ÉE]RIAS|AFAST|LICEN|DSR|COMPENS|ABONO|FERIADO|FER\b|FALTA)/;
let seq = 0; const id = () => 'oc' + Date.now().toString(36) + (seq++).toString(36);

/**
 * Audita um cartão. ctx: { funcionaria: true|false|undefined, carry: n (domingos trabalhados em sequência que sobraram do mês anterior: 0 ou 1) }
 * Devolve { ocorrencias, indenizacoes, resumo }.
 */
/** Dias do fim do fechamento que pertencem a uma semana que só termina no fechamento seguinte. */
export function caudaDe(c) {
  if (!c.ini || !c.fim) return [];
  let seg = c.fim; while (diaSemana(seg) !== 1) seg = somaDias(seg, -1);
  if (somaDias(seg, 6) <= c.fim) return [];
  return c.dias.filter((d) => d.data >= seg).map((d) => ({ data: d.data, ocorr: d.ocorr, marcas: d.marcas.map((m) => ({ h: m.h })) }));
}
export function auditar(c, ctx = {}) {
  const oc = []; const ind = [];
  const add = (o) => oc.push({ id: id(), status: 'pendente', just: '', hist: [], ...o });
  const base = { func: chaveFunc(c), nome: c.nome, cargo: c.funcao };
  // identificação
  if (!c.empresa || !c.cnpj) add({ ...base, data: '', tipo: 'Empresa', impeditiva: false, desc: 'Não foi possível identificar a empresa ou o CNPJ no cartão.', info: c.empresa || '—', acao: 'Confira o cabeçalho do cartão.' });
  if (!c.nome) add({ ...base, data: '', tipo: 'Funcionário', impeditiva: false, desc: 'Nome do funcionário não identificado.', info: '—', acao: 'Confira o cartão.' });
  // dias
  const semControle = REGRAS.semControle.test(c.funcao || '');
  for (const d of semControle ? [] : c.dias) {
    if (c.admissao && d.data < c.admissao) continue;
    const n = d.marcas.length; const ocorr = d.ocorr;
    const info = [d.marcas.map((m) => m.h + (m.manual ? '*' : '')).join(' '), ocorr].filter(Boolean).join(' · ') || 'sem marcação';
    if (n % 2 === 1) add({ ...base, data: d.data, tipo: 'Batidas ímpares', impeditiva: true, desc: `${n} batida(s) no dia: a quantidade precisa ser par (4 ou 6).`, info, acao: 'Corrija a marcação no Secullum ou justifique.' });
    else if (n && n !== 4 && n !== 6 && !ocorr) add({ ...base, data: d.data, tipo: 'Quantidade de batidas', impeditiva: false, desc: `${n} batidas no dia: o esperado é 4 ou 6.`, info, acao: 'Confira a jornada do dia.' });
    if (!n && !ocorr && !d.fer) add({ ...base, data: d.data, tipo: 'Dia sem marcação', impeditiva: false, desc: 'Dia sem batidas e sem ocorrência (folga, atestado, férias).', info, acao: 'Confira se houve falta, folga ou atestado não lançado.' });
    if (ocorr && !SEM_TRABALHO.test(ocorr)) add({ ...base, data: d.data, tipo: 'Ocorrência não reconhecida', impeditiva: false, desc: `Ocorrência "${ocorr}" não reconhecida pelo apura.`, info, acao: 'Confira e justifique.' });
    if (/^FALTA/.test(ocorr) && !n) add({ ...base, data: d.data, tipo: 'Falta no dia', impeditiva: false, desc: 'Falta lançada no cartão. Confira o desconto na folha (dia e DSR).', info, acao: 'Confira se há atestado ou abono; se não, desconte.' });
    for (const m of d.marcas.filter((x) => x.manual)) add({ ...base, data: d.data, tipo: 'Batida manual', impeditiva: false, desc: `Batida ${m.h} lançada manualmente (*).`, info, acao: 'Confira o motivo do lançamento manual.' });
  }
  // folgas semanais (segunda a domingo, só semanas inteiras dentro do período)
  // a semana que cruza o dia 20 começa num fechamento e termina no outro: os dias do mês anterior (ctx.cauda) completam a semana
  const cauda = (ctx.cauda || []).filter((d) => c.ini && d.data < c.ini);
  const porData = new Map([...cauda, ...c.dias].map((d) => [d.data, d]));
  if (c.ini && c.fim && !semControle) {
    let seg = c.ini; while (diaSemana(seg) !== 1) seg = somaDias(seg, 1);
    if (cauda.length && seg !== c.ini) { const ant = somaDias(seg, -7); if (porData.has(ant)) seg = ant; }
    for (; somaDias(seg, 6) <= c.fim; seg = somaDias(seg, 7)) {
      const ds = Array.from({ length: 7 }, (_, k) => porData.get(somaDias(seg, k))).filter(Boolean);
      if (ds.length < 7) continue;
      if (c.admissao && seg < c.admissao) continue;
      const folgas = ds.filter((d) => /^FOLGA/.test(d.ocorr) && !d.marcas.length).length;
      const justif = ds.filter((d) => /^(ATESTAD|F[ÉE]RIAS|AFAST|LICEN)/.test(d.ocorr)).length;
      const precisa = seg >= REGRAS.mudancaFolgas ? 2 : 1; const regra = precisa === 2 ? '5x2 (2 folgas)' : '6x1 (1 folga)';
      const sem = `${dataBr(seg)} a ${dataBr(somaDias(seg, 6))}`;
      if (folgas < precisa) add({ ...base, data: seg, tipo: folgas ? 'Folga a menos na semana' : 'Semana sem folga', impeditiva: false, desc: `Semana ${sem}: ${folgas} folga(s); a regra do período é ${regra}.${justif ? ` Há ${justif} dia(s) de atestado/férias: confira.` : ''}`, info: ds.map((d) => (d.marcas.length ? 'T' : d.ocorr ? d.ocorr.slice(0, 3) : '·')).join(' '), acao: 'Confira a escala ou justifique.' });
      else if (folgas > precisa) add({ ...base, data: seg, tipo: 'Folgas a mais na semana', impeditiva: true, desc: `Semana ${sem}: ${folgas} folgas; a regra do período é ${regra}.`, info: ds.filter((d) => /^FOLGA/.test(d.ocorr) && !d.marcas.length).map((d) => dataBr(d.data)).join(', '), acao: 'Corrija no Secullum ou justifique.' });
    }
  }
  // feriados trabalhados (FER com pelo menos uma batida): R$ 70 cada
  for (const d of c.dias) if (d.fer && d.marcas.length) ind.push({ id: id(), func: base.func, nome: c.nome, tipo: 'Feriado trabalhado', data: d.data, qtd: 1, valor: REGRAS.valorFeriado, status: 'pendente', detalhe: `${dataBr(d.data)} (Fer) com ${d.marcas.length} batidas` });
  // domingos (só funcionárias): R$ 70 a cada 2 domingos trabalhados em sequência; folga ou dia não trabalhado recomeça; ao chegar em 4, recomeça
  let carryOut = 0;
  if (ctx.funcionaria === undefined) add({ ...base, data: '', tipo: 'Classificar funcionária', impeditiva: true, desc: 'A regra dos domingos vale para as funcionárias. Marque se esta pessoa é funcionária.', info: c.nome, acao: 'Marque em “Funcionárias” no topo.' });
  else if (ctx.funcionaria) {
    const doms = c.dias.filter((d) => d.domingo && (!c.admissao || d.data >= c.admissao));
    let run = ctx.carry || 0; let datas = ctx.carry ? ['(domingo do mês anterior)'] : [];
    for (const d of doms) {
      if (d.marcas.length) {
        run++; datas.push(dataBr(d.data));
        if (run % 2 === 0) ind.push({ id: id(), func: base.func, nome: c.nome, tipo: 'Domingos consecutivos', data: d.data, qtd: 2, valor: REGRAS.valorDomingos, status: 'pendente', detalhe: `${run === 2 ? '1º e 2º' : '3º e 4º'} domingos seguidos: ${datas.slice(-2).join(' e ')}` });
        if (run === 4) { run = 0; datas = []; }
      } else { run = 0; datas = []; }
    }
    carryOut = run % 2;
  } else {
    // marcado como homem, mas trabalhou domingos seguidos: só um aviso para conferir a marcação
    let run = 0; const seq = [];
    for (const d of c.dias.filter((x) => x.domingo)) { if (d.marcas.length) { run++; if (run === 2) seq.push(d.data); if (run === 4) run = 0; } else run = 0; }
    if (seq.length) add({ ...base, data: seq[0], tipo: 'Domingos não indenizados', impeditiva: false, desc: `Trabalhou ${seq.length * 2} domingo(s) em sequência, mas está marcado como homem (a regra dos domingos vale para funcionárias).`, info: seq.map(dataBr).join(', '), acao: 'Se for funcionária, corrija em “Funcionárias”.' });
  }
  // linha TOTAIS: só valores positivos de EX100%, SALDO e NOT.TOT
  const t = c.totais;
  if (!t) add({ ...base, data: '', tipo: 'Linha TOTAIS', impeditiva: false, desc: 'A linha TOTAIS não foi encontrada no cartão.', info: '', acao: 'Confira o arquivo (pode estar incompleto).' });
  const pos = (s) => { const m = paraMin(s); return m !== null && m > 0 ? m : null; };
  if (t) for (const [k, rot] of [['ex100', 'EX100%'], ['saldo', 'SALDO'], ['not', 'NOT.TOT.']]) if (t[k] && paraMin(t[k]) === null) add({ ...base, data: '', tipo: 'Linha TOTAIS', impeditiva: false, desc: `Valor de ${rot} ilegível na linha TOTAIS.`, info: t[k], acao: 'Confira o arquivo.' });
  const resumo = { cauda: caudaDe(c), ex100: t ? pos(t.ex100) : null, saldo: t ? pos(t.saldo) : null, not: t ? pos(t.not) : null, ex50: t ? pos(t.ex50) : null, carry: carryOut,
    feriados: ind.filter((x) => x.tipo === 'Feriado trabalhado').length, indFeriados: ind.filter((x) => x.tipo === 'Feriado trabalhado').reduce((s, x) => s + x.valor, 0),
    domPares: ind.filter((x) => x.tipo === 'Domingos consecutivos').length, indDomingos: ind.filter((x) => x.tipo === 'Domingos consecutivos').reduce((s, x) => s + x.valor, 0) };
  return { ocorrencias: oc, indenizacoes: ind, resumo };
}
