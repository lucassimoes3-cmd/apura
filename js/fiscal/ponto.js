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
// Padrões. Cada empresa ajusta as dela em "Regras da empresa" (na Auditoria de ponto); o que não for configurado usa estes valores.
export const REGRAS = {
  semControle: /GERENTE/i, // cargos sem auditoria de batidas (CLT, art. 62, II) — indenizações continuam
  mudancaFolgas: '2026-12-14', // até 13/12: 1 folga por semana (6x1); a partir de 14/12: 2 (5x2)
  valorDomingos: 70, // a cada 2 domingos trabalhados em sequência
  valorFeriado: 70,
  cargosAtendimento: /ATENDENTE DE LOJA|ATENDENTE DE LANCHONETE|FRENTE DE LOJA/i,
};
export const REGRAS_PADRAO = {
  valorDomingo: 70, valorFeriado: 70,
  domMulher: 'pares', // 'pares': a cada 2 domingos seguidos paga o 2º (com 4 seguidos, o 2º e o 4º) · 'quatro' · 'nao'
  domHomem: 'nao', // 'quatro': só com 4 domingos seguidos paga uma vez · 'pares' · 'nao'
  semHE: 'GERENTE', // funções sem hora extra (rubricas de HE saem zeradas); domingos e feriados continuam
  monitFuncoes: '', monitDeptos: '', // monitoramento: feriado inteiro a 100%, sem o valor fixo do feriado
  intermFuncoes: '', intermDeptos: 'INTERMITENTE', // intermitentes: não entram no arquivo da folha
  dsrFalta: 'semana', // 'semana': 1 DSR perdido por semana com falta sem justificativa (Lei 605/49, art. 6º) · 'nao'
  tolIntervalo: 0, // tolerância em minutos para intervalo curto (< 1h) e longo (> 2h)
  mudancaFolgas: '2026-12-14',
};
// junta os padrões com o que a empresa configurou
export const regrasDe = (r = {}) => ({ ...REGRAS_PADRAO, ...Object.fromEntries(Object.entries(r || {}).filter(([, v]) => v !== undefined && v !== null)) });
// lista "GERENTE, SUBGERENTE" → teste por palavra (sem acento, maiúsculas)
const semAc = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
export const casa = (lista, texto) => { const t = semAc(texto); return String(lista || '').split(/[,;\n]/).map((x) => semAc(x).trim()).filter(Boolean).some((x) => t.includes(x)); };
export const ehSemHE = (R, c) => casa(R.semHE, c.funcao);
export const ehMonitor = (R, c) => casa(R.monitFuncoes, c.funcao) || casa(R.monitDeptos, c.depto);
export const ehIntermitente = (R, c) => casa(R.intermFuncoes, c.funcao) || casa(R.intermDeptos, c.depto);
// dia trabalhado: pelo menos uma batida (o mesmo critério em todas as telas: auditoria, Horas e banco, resumo e arquivo)
export const trabalhou = (d) => (d?.marcas || []).length > 0;

// três filas: o que muda o pagamento (bloqueia o fechamento), risco trabalhista (exige motivo) e informativo
export const FILAS = { pagamento: ['Muda o pagamento', 'red'], risco: ['Risco trabalhista', 'amber'], info: ['Informativo', 'gray'] };
const FILA_TIPO = {
  'Falta uma batida': 'pagamento', 'Dia sem marcação': 'pagamento', 'Falta no dia': 'pagamento', 'Ocorrência não reconhecida': 'pagamento', 'Linha TOTAIS': 'pagamento',
  'Classificar funcionária': 'pagamento', 'Feriado do monitoramento': 'pagamento', 'Funcionário': 'pagamento', 'Feriado fora do calendário': 'pagamento', 'Feriado sem marca no cartão': 'pagamento',
  'Sem intervalo ou ausência': 'risco', 'Quantidade de batidas': 'risco', 'Batidas trocadas': 'risco', 'Intervalo curto': 'risco', 'Intervalo longo': 'risco', 'Folga a menos na semana': 'risco', 'Semana sem folga': 'risco',
  'Batida manual': 'info', 'Folgas a mais na semana': 'info', 'Domingos não indenizados': 'info', 'Empresa': 'info', 'Batidas ímpares': 'pagamento',
};
export const filaDe = (o) => (o?.fila && FILAS[o.fila] ? o.fila : FILA_TIPO[o?.tipo] || 'risco');
// justificativa com conteúdo (não aceita "a", "ok", "..." )
export const justValida = (t) => { const s = String(t || '').trim(); return s.length >= 8 && /[a-zà-ú]{3,}/i.test(s) && new Set(s.toLowerCase().replace(/\s/g, '')).size >= 4; };
export const MOTIVOS = ['Conferido com a folha de ponto assinada', 'Corrigido no sistema de ponto', 'Atestado ou declaração entregue ao DP', 'Acordo de compensação de horas', 'Confirmado com o gerente da loja', 'Afastamento ou férias no período'];

const SEM_TRABALHO = /^(FOLGA|ATESTAD|ATESTADO|DECLARA|F[ÉE]RIAS|AFAST|LICEN|L\.\s?MAT|DSR|COMPENS|ABONO|FERIADO|FER\b|FALTA)/;
let seq = 0; const id = () => 'oc' + Date.now().toString(36) + (seq++).toString(36);

/** Dias do fim do fechamento que pertencem a uma semana que só termina no fechamento seguinte. */
export function caudaDe(c) {
  if (!c.ini || !c.fim) return [];
  let seg = c.fim; while (diaSemana(seg) !== 1) seg = somaDias(seg, -1);
  if (somaDias(seg, 6) <= c.fim) return [];
  return c.dias.filter((d) => d.data >= seg).map((d) => ({ data: d.data, ocorr: d.ocorr, marcas: d.marcas.map((m) => ({ h: m.h })) }));
}
// horário normal do funcionário no mês: mediana de cada batida nos dias com 4 batidas em ordem (entrada, saída e volta do intervalo, saída)
export const NOMES_BATIDA = ['entrada', 'saída para o intervalo', 'volta do intervalo', 'saída'];
export function padraoDe(c) {
  const dias = c.dias.filter((d) => d.marcas.length === 4).map((d) => d.marcas.map((m) => paraMin(m.h))).filter((v) => v.every((x) => x !== null) && v.every((x, i) => i === 0 || x > v[i - 1]));
  if (dias.length < 4) return null;
  const med = (a) => { const o = [...a].sort((x, y) => x - y); const k = o.length >> 1; return o.length % 2 ? o[k] : Math.round((o[k - 1] + o[k]) / 2); };
  return [0, 1, 2, 3].map((i) => med(dias.map((v) => v[i])));
}
// qual batida falta num dia de 3 batidas: o encaixe nos 4 horários normais com a menor distância
export function qualFalta(min, pad) {
  if (!pad || min.length !== 3) return null;
  let melhor = null;
  for (let falta = 0; falta < 4; falta++) {
    const slots = [0, 1, 2, 3].filter((i) => i !== falta);
    const custo = slots.reduce((t, sl, k) => t + Math.abs(min[k] - pad[sl]), 0);
    if (!melhor || custo < melhor.custo) melhor = { falta, custo };
  }
  return melhor.custo <= 240 ? NOMES_BATIDA[melhor.falta] : null;
}
// batidas fora do lugar: horários fora de ordem ou uma batida no horário de outra (ex.: a entrada no horário do intervalo)
export function trocadas(min, pad) {
  if (min.some((x) => x === null)) return null;
  for (let i = 1; i < min.length; i++) if (min[i] < min[i - 1] && !(i === min.length - 1 && min[0] >= 17 * 60)) return { tipo: 'ordem', i };
  if (pad && min.length === 4) {
    for (let i = 0; i < 4; i++) {
      const dPropria = Math.abs(min[i] - pad[i]);
      const outra = [0, 1, 2, 3].filter((j) => j !== i).map((j) => ({ j, d: Math.abs(min[i] - pad[j]) })).sort((a, b) => a.d - b.d)[0];
      if (dPropria >= 150 && outra.d <= 45) return { tipo: 'lugar', i, j: outra.j };
    }
  }
  return null;
}
// minutos trabalhados no dia (pares de batidas; turno que passa da meia-noite soma 24h)
export function minutosDia(d) {
  const m = (d.marcas || []).map((x) => paraMin(x.h)); if (m.some((x) => x === null) || m.length < 2) return 0;
  let t = 0; for (let i = 0; i + 1 < m.length; i += 2) { let a = m[i], b = m[i + 1]; if (b < a) b += 1440; t += b - a; } return t;
}
// domingos anteriores ao início do fechamento (para a memória do cálculo: a data real do domingo do mês anterior)
const domingosAntes = (ini, n) => { const out = []; let d = somaDias(ini, -1); while (diaSemana(d) !== 0) d = somaDias(d, -1); for (let k = 0; k < n; k++) { out.unshift(d); d = somaDias(d, -7); } return out; };

/**
 * Audita um cartão. ctx: { funcionaria: true|false|undefined, carry: domingos seguidos que sobraram do mês anterior, regras }
 * Devolve { ocorrencias, indenizacoes, resumo }.
 */
// dicionário de ocorrências da empresa: texto do cartão → o que significa
export const SIGN_OCORR = { abona: ['Abona o dia (afastamento, licença, atestado)', 'AFAST'], falta: ['Falta', 'FALTA'], folga: ['Folga', 'FOLGA'], trabalho: ['Dia normal de trabalho', ''] };
export const chaveOcorr = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// turno que passa da meia-noite: as batidas depois da meia-noite pertencem à jornada do dia (soma 24h)
export const ordenaJornada = (min) => { if (!min.length || min.some((x) => x === null) || min[0] < 12 * 60) return min; const out = [min[0]]; let soma = 0; for (let i = 1; i < min.length; i++) { if (min[i] + soma < out[i - 1] && soma === 0) soma = 1440; out.push(min[i] + soma); } return out; };
export function auditar(c0, ctx = {}) {
  // ocorrências conhecidas pelo dicionário da empresa viram o equivalente (FALTA, FOLGA, afastamento); a demissão limita os dias
  const dic = ctx.ocorrencias || {};
  const traduz = (o) => { const k = chaveOcorr(o); if (!k || !dic[k]) return o; return SIGN_OCORR[dic[k]]?.[1] ?? o; };
  const c = { ...c0, dias: (c0.dias || []).filter((d) => !ctx.demissao || d.data <= ctx.demissao).map((d) => (d.ocorr && dic[chaveOcorr(d.ocorr)] ? { ...d, ocorr: traduz(d.ocorr), ocorrOrig: d.ocorr } : d)) };
  const R = regrasDe(ctx.regras);
  // regras por nível e vigência (Regras de DP): as do dia valem por cima das simples
  const cacheD = new Map();
  const Rd = (data) => { if (!ctx.regrasDia) return R; if (!cacheD.has(data)) cacheD.set(data, regrasDe({ ...(ctx.regras || {}), ...ctx.regrasDia(data).R })); return cacheD.get(data); };
  const Rf = Rd(c.fim || c.ini || '');
  const oc = []; const ind = [];
  const add = (o) => { const fila = o.fila || FILA_TIPO[o.tipo] || 'risco'; oc.push({ id: id(), status: 'pendente', just: '', hist: [], ...o, fila, impeditiva: fila === 'pagamento' }); };
  const base = { func: chaveFunc(c), nome: c.nome, cargo: c.funcao };
  const monitorDe = (Rx) => (Rx.feriadoModo ? Rx.feriadoModo === 'cem' : ehMonitor(Rx, c));
  const monitor = monitorDe(Rf), semHE = Rf.semHEp ?? ehSemHE(Rf, c), interm = Rf.excluirFolha ?? ehIntermitente(Rf, c);
  // identificação
  if (!c.empresa || !c.cnpj) add({ ...base, data: '', tipo: 'Empresa', desc: 'Não foi possível identificar a empresa ou o CNPJ no cartão.', info: c.empresa || '—', acao: 'Confira o cabeçalho do cartão.' });
  if (!c.nome) add({ ...base, data: '', tipo: 'Funcionário', desc: 'Nome do funcionário não identificado.', info: '—', acao: 'Confira o cartão.' });
  // dias
  const semControle = REGRAS.semControle.test(c.funcao || '');
  const pad = padraoDe(c);
  const hm = (x) => fmtHora(x);
  for (const d of semControle ? [] : c.dias) {
    const tol = Math.max(0, Number(Rd(d.data).tolIntervalo) || 0);
    if (c.admissao && d.data < c.admissao) continue;
    const n = d.marcas.length; const ocorr = d.ocorr;
    const info = [d.marcas.map((m) => m.h + (m.manual ? '*' : '')).join(' '), ocorr].filter(Boolean).join(' · ') || 'sem marcação';
    const min = ordenaJornada(d.marcas.map((m) => paraMin(m.h)));
    if (n % 2 === 1) {
      const qf = n === 3 ? qualFalta(min, pad) : null;
      add({ ...base, data: d.data, tipo: 'Falta uma batida', desc: n === 1 ? 'Só uma batida no dia: faltam as outras marcações.' : `${n} batidas no dia: falta uma${qf ? `, provavelmente a ${qf}` : ''}. O certo é 4 (ou 6, com dois intervalos).`, info, acao: 'Corrija a marcação no sistema de ponto ou justifique.' });
    } else if (n === 2 && !ocorr) add({ ...base, data: d.data, tipo: 'Sem intervalo ou ausência', gerente: true, desc: `Só entrada e saída (${d.marcas.map((m) => m.h).join(' e ')}): não bateu o intervalo ou se ausentou.`, info, acao: 'Confirmar com o gerente da loja.' });
    else if (n && n !== 4 && n !== 6 && !ocorr) add({ ...base, data: d.data, tipo: 'Quantidade de batidas', desc: `${n} batidas no dia: o esperado é 4 ou 6.`, info, acao: 'Confira a jornada do dia.' });
    // batidas trocadas e tempos que não fecham (dias com 4 ou 6 batidas)
    if ((n === 4 || n === 6) && min.every((x) => x !== null)) {
      const tr = trocadas(min, pad);
      if (tr?.tipo === 'ordem') add({ ...base, data: d.data, tipo: 'Batidas trocadas', desc: `As batidas estão fora de ordem (${d.marcas.map((m) => m.h).join(' · ')}): a ${n === 4 ? NOMES_BATIDA[tr.i] : `${tr.i + 1}ª batida`} (${d.marcas[tr.i].h}) vem antes da anterior.${pad && n === 4 ? ` Horário normal: ${pad.map(hm).join(' · ')}.` : ''}`, info, acao: 'Confira as batidas do dia no sistema de ponto.' });
      else if (tr?.tipo === 'lugar') add({ ...base, data: d.data, tipo: 'Batidas trocadas', desc: `Possível batida trocada: a ${NOMES_BATIDA[tr.i]} (${d.marcas[tr.i].h}) está no horário da ${NOMES_BATIDA[tr.j]} (normal ~${hm(pad[tr.j])}). Horário normal: ${pad.map(hm).join(' · ')}.`, info, acao: 'Confira as batidas do dia no sistema de ponto.' });
      else {
        const int = min[2] - min[1]; const t1 = min[1] - min[0]; const t2 = min[3] - min[2];
        if (t1 < 30 || t2 < 30) add({ ...base, data: d.data, tipo: 'Batidas trocadas', desc: `Turno de só ${hm(Math.min(t1, t2))} entre duas batidas: sinal de batida fora do lugar ou repetida.`, info, acao: 'Confira as batidas do dia no sistema de ponto.' });
        else if (n === 4 && int < 60 - tol) add({ ...base, data: d.data, tipo: 'Intervalo curto', desc: `Intervalo de ${hm(int)} (${d.marcas[1].h} às ${d.marcas[2].h}): o mínimo é 1 hora para jornada acima de 6 horas.`, info, acao: 'Confira a marcação ou a jornada do dia.' });
        else if (n === 4 && int > 120 + tol) add({ ...base, data: d.data, tipo: 'Intervalo longo', desc: `Intervalo de ${hm(int)} (${d.marcas[1].h} às ${d.marcas[2].h}): acima de 2 horas.`, info, acao: 'Confira a marcação ou se há acordo para intervalo maior.' });
      }
    }
    if (!n && !ocorr && !d.fer) add({ ...base, data: d.data, tipo: 'Dia sem marcação', desc: 'Dia sem batidas e sem ocorrência (folga, atestado, férias): pode ser falta.', info, acao: 'Confira se houve falta, folga ou atestado não lançado.' });
    if (ocorr && !SEM_TRABALHO.test(ocorr)) {
      const ult = oc[oc.length - 1]; const ontem = somaDias(d.data, -1);
      if (ult && ult.tipo === 'Ocorrência não reconhecida' && ult.texto === ocorr && ult.ate === ontem) { ult.ate = d.data; ult.dias++; ult.desc = `Ocorrência "${ocorr}" de ${dataBr(ult.data)} a ${dataBr(d.data)} (${ult.dias} dias): o apura. ainda não conhece. Diga uma vez o que ela é e o apura. guarda para a empresa.`; }
      else add({ ...base, data: d.data, ate: d.data, dias: 1, texto: ocorr, tipo: 'Ocorrência não reconhecida', desc: `Ocorrência "${ocorr}" em ${dataBr(d.data)}: o apura. ainda não conhece. Diga uma vez o que ela é e o apura. guarda para a empresa.`, info, acao: 'Clique em Tratar e escolha o que a ocorrência significa.' });
    }
    if (/^FALTA/.test(ocorr) && !n) add({ ...base, data: d.data, tipo: 'Falta no dia', desc: `Falta lançada no cartão: entra como 1 dia de falta${Rd(d.data).dsrFalta === 'semana' ? ' e o DSR da semana' : ''} no arquivo da folha.`, info, acao: 'Se houver atestado ou abono, corrija no sistema de ponto e reimporte.' });
    // batidas manuais: um alerta por dia, com todas as batidas manuais do dia
    const man = d.marcas.filter((x) => x.manual);
    if (man.length) add({ ...base, data: d.data, tipo: 'Batida manual', desc: `${man.length === 1 ? 'Batida lançada' : `${man.length} batidas lançadas`} manualmente (*): ${man.map((m) => m.h).join(', ')}.`, info, acao: 'Confira o motivo do lançamento manual.' });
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
      const justif = ds.filter((d) => /^(ATESTAD|F[ÉE]RIAS|AFAST|LICEN|L\.\s?MAT)/.test(d.ocorr)).length;
      if (justif >= 5) continue; // semana de afastamento ou férias: não há o que conferir nas folgas
      const Rs = Rd(seg); const precisa = Rs.folgas != null ? Rs.folgas : seg >= (Rs.mudancaFolgas || REGRAS.mudancaFolgas) ? 2 : 1; const regra = precisa === 2 ? '5x2 (2 folgas)' : precisa === 1 ? '6x1 (1 folga)' : `${precisa} folga(s)`;
      const sem = `${dataBr(seg)} a ${dataBr(somaDias(seg, 6))}`;
      if (folgas < precisa) add({ ...base, data: seg, tipo: folgas ? 'Folga a menos na semana' : 'Semana sem folga', desc: `Semana ${sem}: ${folgas} folga(s); a regra do período é ${regra}.${justif ? ` Há ${justif} dia(s) de atestado/férias: confira.` : ''}`, info: ds.map((d) => `${dataBr(d.data).slice(0, 5)} ${d.marcas.length ? d.marcas.length + ' bat.' : d.ocorr || '—'}`).join(' · '), acao: 'Confira a escala e as folgas da semana.' });
      else if (folgas > precisa) add({ ...base, data: seg, tipo: 'Folgas a mais na semana', desc: `Semana ${sem}: ${folgas} folgas; a regra do período é ${regra}.`, info: ds.filter((d) => /^FOLGA/.test(d.ocorr) && !d.marcas.length).map((d) => dataBr(d.data)).join(', '), acao: 'Confira se é compensação ou folga a mais.' });
    }
  }
  // faltas (dias com FALTA e sem batida) e DSR perdido: 1 por semana com falta sem justificativa
  const diasFalta = c.dias.filter((d) => /^FALTA/.test(d.ocorr || '') && !trabalhou(d) && (!c.admissao || d.data >= c.admissao));
  const semanasFalta = new Set(diasFalta.map((d) => { let s2 = d.data; while (diaSemana(s2) !== 1) s2 = somaDias(s2, -1); return s2; }));
  // feriados trabalhados (Fer com pelo menos uma batida)
  // feriado que paga: o do calendário (nacional automático ou confirmado na empresa) e, sem calendário, a marca Fer do cartão
  const cal = ctx.feriados || null;
  const fers = c.dias.filter((d) => trabalhou(d) && (cal ? cal.eh(d.data, c.depto) && !cal.negado(d.data, c.depto) : d.fer));
  if (cal) for (const d of c.dias) {
    if (c.admissao && d.data < c.admissao) continue;
    const doCal = cal.eh(d.data, c.depto);
    if (d.fer && !doCal && !cal.negado(d.data, c.depto)) add({ ...base, data: d.data, tipo: 'Feriado fora do calendário', desc: `O cartão marca feriado (Fer) em ${dataBr(d.data)}, mas a data não está no calendário de feriados da empresa. Só feriado confirmado gera pagamento.`, info: d.marcas.map((x) => x.h).join(' ') || 'sem batida', acao: 'Confirme o feriado (vale para a empresa toda ou só para a loja) ou diga que não é feriado.' });
    else if (doCal && !d.fer && trabalhou(d)) add({ ...base, data: d.data, tipo: 'Feriado sem marca no cartão', desc: `${dataBr(d.data)} é feriado (${doCal.nome}), mas o cartão não marca “Fer”. O valor do feriado entra; confira se as horas do dia saíram a 100% no sistema de ponto.`, info: d.marcas.map((x) => x.h).join(' '), acao: 'Ajuste o feriado no sistema de ponto e reimporte, ou justifique.' });
  }
  let minFerMonit = 0;
  for (const d of fers) {
    const Rx = Rd(d.data); const modoF = monitorDe(Rx) ? 'cem' : Rx.feriadoModo || 'fixo';
    if (modoF === 'cem') {
      // feriado inteiro a 100%, sem o valor fixo (ex.: monitoramento) — o analista confirma se as horas já estão no EX100% do cartão
      const m = minutosDia(d); minFerMonit += m;
      add({ ...base, data: d.data, tipo: 'Feriado do monitoramento', min: m, desc: `Feriado trabalhado com a regra “dia inteiro a 100%”: ${hm(m)} no dia, sem o valor fixo do feriado.`, info: d.marcas.map((x) => x.h).join(' '), acao: 'Escolha se as horas do dia entram no HE 100% ou se o cartão já trouxe essas horas.' });
    } else if (modoF === 'fixo' && Rx.valorFeriado > 0) ind.push({ id: id(), func: base.func, nome: c.nome, tipo: 'Feriado trabalhado', data: d.data, qtd: 1, valor: Rx.valorFeriado, status: 'pendente', regra: ctx.regrasDia?.(d.data)?.origens?.feriado || '',
      detalhe: `${dataBr(d.data)}${cal?.eh(d.data, c.depto) ? ` (${cal.eh(d.data, c.depto).nome})` : ' (Fer)'} com ${d.marcas.length} batidas · ${Rx.valorFeriado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} por feriado` });
  }
  // domingos: a regra depende da marcação Mulher/Homem (dado do cadastro) e da configuração da empresa
  let carryOut = 0;
  const modoDe = (Rx) => (ctx.funcionaria === true ? Rx.domMulher : ctx.funcionaria === false ? Rx.domHomem : null);
  const modo = modoDe(Rf) === 'nao' && c.dias.some((d) => d.domingo && modoDe(Rd(d.data)) !== 'nao') ? 'pares' : modoDe(Rf);
  if (ctx.funcionaria === undefined || ctx.funcionaria === null) add({ ...base, data: '', tipo: 'Classificar funcionária', desc: 'A regra dos domingos depende da marcação Mulher/Homem no cadastro. Marque esta pessoa.', info: c.nome, acao: 'Marque em “Funcionárias” no topo.' });
  else if (modo === 'pares' || modo === 'quatro') {
    const passoDe = (data) => { const m = modoDe(Rd(data)); return m === 'quatro' ? 4 : m === 'pares' ? 2 : 0; }; // paga a cada 2 (2º e 4º) ou só no 4º, pela regra do dia
    const doms = c.dias.filter((d) => d.domingo && (!c.admissao || d.data >= c.admissao));
    let run = Math.min(Number(ctx.carry) || 0, 3); let datas = run && c.ini ? domingosAntes(c.ini, run).map(dataBr) : [];
    for (const d of doms) {
      if (trabalhou(d)) {
        run++; datas.push(dataBr(d.data));
        const passo = passoDe(d.data); const vDom = Rd(d.data).valorDomingo;
        if (passo && run % passo === 0 && vDom > 0) ind.push({ id: id(), func: base.func, nome: c.nome, tipo: 'Domingos consecutivos', data: d.data, qtd: passo, valor: vDom, status: 'pendente', regra: ctx.regrasDia?.(d.data)?.origens?.domingo || '',
          detalhe: `${passo === 2 ? (run === 2 ? '1º e 2º' : '3º e 4º') : '4'} domingos seguidos: ${datas.slice(-passo).join(', ')} · ${vDom.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` });
        if (run === 4) { run = 0; datas = []; }
      } else { run = 0; datas = []; }
    }
    carryOut = run;
  } else if (ctx.funcionaria === false) {
    // homem sem regra de domingos: só um aviso, se trabalhou domingos seguidos
    let run = 0; const seq2 = [];
    for (const d of c.dias.filter((x) => x.domingo)) { if (trabalhou(d)) { run++; if (run === 2) seq2.push(d.data); if (run === 4) run = 0; } else run = 0; }
    if (seq2.length) add({ ...base, data: seq2[0], tipo: 'Domingos não indenizados', desc: `Trabalhou ${seq2.length * 2} domingo(s) em sequência, mas está marcado como homem e a empresa não paga domingos para homens.`, info: seq2.map(dataBr).join(', '), acao: 'Se a marcação estiver errada, corrija em “Funcionárias”.' });
  }
  // linha TOTAIS: só valores positivos de EX100%, SALDO e NOT.TOT
  const t = c.totais;
  if (!t) add({ ...base, data: '', tipo: 'Linha TOTAIS', desc: 'A linha TOTAIS não foi encontrada no cartão.', info: '', acao: 'Confira o arquivo (pode estar incompleto).' });
  const pos = (s) => { const m = paraMin(s); return m !== null && m > 0 ? m : null; };
  if (t) for (const [k, rot] of [['ex100', 'EX100%'], ['saldo', 'SALDO'], ['not', 'NOT.TOT.']]) if (t[k] && paraMin(t[k]) === null) add({ ...base, data: '', tipo: 'Linha TOTAIS', desc: `Valor de ${rot} ilegível na linha TOTAIS.`, info: t[k], acao: 'Confira o arquivo.' });
  const resumo = { cauda: caudaDe(c), ex100: t ? pos(t.ex100) : null, saldo: t ? pos(t.saldo) : null, not: t ? pos(t.not) : null, ex50: t ? pos(t.ex50) : null, carry: carryOut,
    feriados: ind.filter((x) => x.tipo === 'Feriado trabalhado').length, indFeriados: ind.filter((x) => x.tipo === 'Feriado trabalhado').reduce((s, x) => s + x.valor, 0),
    domPares: ind.filter((x) => x.tipo === 'Domingos consecutivos').length, indDomingos: ind.filter((x) => x.tipo === 'Domingos consecutivos').reduce((s, x) => s + x.valor, 0),
    faltas: diasFalta.length, dsr: Rf.dsrFalta === 'semana' ? semanasFalta.size : 0, semHE, monitor, interm, minFerMonit, depto: c.depto || '', origens: ctx.regrasDia ? ctx.regrasDia(c.fim || c.ini || '').origens : null };
  return { ocorrencias: oc, indenizacoes: ind, resumo };
}
