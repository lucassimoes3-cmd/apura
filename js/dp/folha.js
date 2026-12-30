// apura. — Integração com a folha (Domínio e outros): lê a planilha modelo, liga colunas e funcionários,
// e gera o arquivo no mesmo layout do modelo, preenchido com o ponto validado.
import { lerPlanilha } from './planilha.js';
import { gerarXlsx } from '../fiscal/xlsx.js';
import { gerarXls } from './xls.js';

export const SISTEMAS = { dominio: 'Domínio', alterdata: 'Alterdata', senior: 'Senior', outro: 'Outro sistema' };

// o que pode ir em cada coluna do modelo
export const CAMPOS = [
  ['', '— deixar como está no modelo —'],
  ['codigo', 'Código do funcionário'], ['nome', 'Nome do funcionário'], ['cpf', 'CPF'], ['cargo', 'Cargo'],
  ['ex100', 'HE 100% (hh:mm)'], ['ex100_dec', 'HE 100% (horas decimais)'],
  ['saldo', 'Saldo positivo (hh:mm)'], ['saldo_dec', 'Saldo positivo (horas decimais)'],
  ['not', 'Adicional noturno (hh:mm)'], ['not_dec', 'Adicional noturno (horas decimais)'],
  ['indFer', 'Indenização de feriados (R$)'], ['feriados', 'Feriados trabalhados (quantidade)'],
  ['indDom', 'Indenização de domingos (R$)'], ['domPares', 'Pares de domingos (quantidade)'],
  ['indTotal', 'Indenizações (feriados + domingos, R$)'],
  ['faltas', 'Faltas (dias)'], ['dsr', 'DSR perdido pelas faltas (dias)'],
  ['competencia', 'Competência (MM/AAAA)'], ['cnpj', 'CNPJ da empresa'], ['fixo', 'Valor fixo (digitar)'],
];
const NOME_CAMPO = Object.fromEntries(CAMPOS);
export const nomeCampo = (k) => NOME_CAMPO[k] || k;

const linhaTotal = (l) => l.some((x) => /^total/i.test(String(x).trim()));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9% ]/g, ' ').replace(/\s+/g, ' ').trim();
const dig = (s) => String(s || '').replace(/\D/g, '');

// sugestão de ligação pelo título da coluna (o usuário confere e corrige)
export function sugerirMapa(cab, { decimal = false } = {}) {
  const d = (k) => (decimal && ['ex100', 'saldo', 'not'].includes(k) ? k + '_dec' : k);
  return cab.map((t) => { const r = sugerir1(t); return r.campo ? { campo: d(r.campo) } : r; });
}
function sugerir1(t) {
  {
    const n = norm(t);
    if (!n) return { campo: '' };
    if (/^tipo de/.test(n)) return { campo: '' };
    if (/^(cod|codigo|cod empregado|codigo empregado|matricula|cod func|codigo funcionario|empregado)$/.test(n) || /^cod(igo)? (do )?(empregado|funcionario|colaborador)/.test(n)) return { campo: 'codigo' };
    if (/^(nome|nome do empregado|nome empregado|funcionario|nome funcionario|colaborador|empregado nome)/.test(n)) return { campo: 'nome' };
    if (/^codigo folha|^cod folha/.test(n)) return { campo: 'codigo' };
    if (/\bcpf\b/.test(n)) return { campo: 'cpf' };
    if (/cargo|funcao/.test(n)) return { campo: 'cargo' };
    if (/(100|cem)/.test(n) && /(extra|he\b|hora)/.test(n)) return { campo: 'ex100' };
    if (/\b50\b|50%/.test(n) && /(extra|he\b|hora)/.test(n)) return { campo: 'saldo' };
    if (/noturn/.test(n)) return { campo: 'not' };
    if (/saldo|banco de horas/.test(n)) return { campo: 'saldo' };
    if (/feriad/.test(n)) return { campo: /qtd|quant|dias/.test(n) ? 'feriados' : 'indFer' };
    if (/doming/.test(n)) return { campo: /qtd|quant|pares/.test(n) ? 'domPares' : 'indDom' };
    if (/dsr/.test(n) && /falt/.test(n)) return { campo: 'dsr' };
    if (/^faltas?\b/.test(n)) return { campo: 'faltas' };
    if (/compet/.test(n)) return { campo: 'competencia' };
    return { campo: '' };
  }
}

/** Lê o modelo: acha a linha de títulos e os funcionários que já estão nele. */
export async function lerModelo(file) {
  const linhas = await lerPlanilha(file, { vazias: true });
  if (!linhas.some((l) => l.some((c) => String(c).trim()))) throw new Error('A planilha está vazia.');
  // linha de títulos: entre as primeiras, a que tem mais títulos reconhecidos (código, nome, HE...) e mais textos
  let iCab = 0; let melhor = -1;
  linhas.slice(0, 20).forEach((l, i) => {
    const textos = l.filter((c) => String(c).trim() && !/^[\d.,/:-]+$/.test(String(c).trim())).length;
    const reconhecidos = sugerirMapa(l.map((c) => String(c))).filter((x) => x.campo).length;
    const nota = reconhecidos * 3 + textos;
    if (textos >= 2 && nota > melhor) { melhor = nota; iCab = i; }
  });
  const larg = Math.max(...linhas.map((l) => l.length));
  const L = linhas.map((l) => Array.from({ length: larg }, (_, i) => String(l[i] ?? '')));
  return montarCabecalho({ arquivo: file.name, tipo: /\.csv$/i.test(file.name) ? 'csv' : /\.xls$/i.test(file.name) ? 'xls' : 'xlsx', sep: ';', linhas: L }, iCab);
}
/** Títulos a partir da linha i; se a linha de baixo completa os títulos (ex.: Domínio: nome + código da rubrica), junta as duas. */
export function montarCabecalho(m, iCab) {
  const L = m.linhas; const a = L[iCab] || []; const b = L[iCab + 1] || [];
  const numB = b.filter((x) => /^\d{1,5}$/.test(String(x).trim())).length;
  const txtB = b.filter((x) => String(x).trim() && !/^\d+$/.test(String(x).trim())).length;
  const dados = L.slice(iCab + 2, iCab + 6);
  const pareceDado = dados.some((l) => l.filter((x) => String(x).trim()).length >= 2);
  const duas = numB >= 3 && txtB <= 4 && pareceDado; // linha de códigos de rubrica logo abaixo dos nomes
  const cab = a.map((t, i) => { const x = String(t || '').trim(); const y = duas ? String(b[i] || '').trim() : '';
    const tt = y ? (/^\d+$/.test(y) ? `${x} (${y})` : `${x} ${y}`) : x; return tt.trim() || `Coluna ${String.fromCharCode(65 + (i % 26))}`; });
  // competência no cabeçalho (ex.: "Competencia: 01/11/2026")
  let comp = null;
  for (let r = 0; r < iCab; r++) { const c = L[r].findIndex((x) => /^compet/i.test(norm(x))); if (c >= 0) { const v = L[r].findIndex((x, j) => j > c && String(x).trim()); if (v >= 0) comp = [r, v]; } }
  return { ...m, iCab, iDados: iCab + (duas ? 2 : 1), duas, cab, comp };
}

/** Funcionários listados no modelo (linhas depois dos títulos), pelas colunas ligadas a código/nome/CPF. */
export function funcionariosDoModelo(modelo, mapa) {
  const col = (k) => mapa.findIndex((m) => m?.campo === k);
  const cC = col('codigo'); const cN = col('nome'); const cP = col('cpf');
  const out = [];
  const ini = modelo.iDados ?? modelo.iCab + 1;
  modelo.linhas.slice(ini).forEach((l, i) => {
    const codigo = cC >= 0 ? String(l[cC] || '').trim() : ''; const nome = cN >= 0 ? String(l[cN] || '').trim() : ''; const cpf = cP >= 0 ? dig(l[cP]) : '';
    if (linhaTotal(l) && (!/\d/.test(codigo) || !/[a-z]/i.test(nome))) return; // linha TOTAL de verdade (sem funcionário colado nela)
    if (cC >= 0 && !/\d/.test(codigo)) return; // título repetido, marcador "S", linha em branco
    if (codigo || nome) out.push({ linha: ini + i, codigo, nome, cpf });
  });
  return out;
}

// semelhança de nomes (palavras em comum, ignorando de/da/dos)
const palavras = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !['das', 'dos', 'del'].includes(w));
export function semelhanca(a, b) {
  const A = palavras(a); const B = palavras(b); if (!A.length || !B.length) return 0;
  const comum = A.filter((w) => B.includes(w)).length;
  const prim = A[0] === B[0] ? 0.2 : 0;
  return Math.min(1, comum / Math.max(A.length, B.length) + prim);
}

/**
 * Liga cada funcionário do ponto a um funcionário do modelo.
 * cons: [{fk, nome, cpf}], doModelo: [{codigo, nome, cpf}], salvos: {fk: codigo}
 * Retorna [{fk, nome, codigo, como: 'salvo'|'cpf'|'nome'|'sugestao'|'', conf}]
 */
export function vincular(cons, doModelo, salvos = {}) {
  // um código só pode ter um funcionário: na ordem de confiança (salvo, CPF, nome igual, nome cortado), o primeiro fica com o código
  // e nenhuma sugestão oferece um código que já é de outra pessoa
  const usado = new Map(); // codigo → fk
  const res = new Map(cons.map((x) => [x.fk, { fk: x.fk, nome: x.nome, codigo: '', nomeModelo: '', como: '', conf: false }]));
  const pega = (x, m, como, conf = true) => { if (!m || usado.has(m.codigo)) return false; usado.set(m.codigo, x.fk); res.set(x.fk, { fk: x.fk, nome: x.nome, codigo: m.codigo, nomeModelo: m.nome || '', como, conf }); return true; };
  const livres = () => cons.filter((x) => !res.get(x.fk).codigo);
  const repetidos = [];
  for (const x of cons) if (salvos[x.fk]) {
    const cod = String(salvos[x.fk]); const m = doModelo.find((d) => d.codigo === cod) || { codigo: cod, nome: '' };
    if (usado.has(cod)) { repetidos.push({ fk: x.fk, nome: x.nome, codigo: cod, com: usado.get(cod) }); continue; }
    pega(x, m, 'salvo');
  }
  for (const x of livres()) { const cpf = dig(x.cpf); if (cpf) pega(x, doModelo.find((d) => d.cpf && d.cpf === cpf), 'cpf'); }
  for (const x of livres()) pega(x, doModelo.find((d) => norm(d.nome) === norm(x.nome) && !usado.has(d.codigo)), 'nome');
  for (const x of livres()) { const m = doModelo.filter((d) => !usado.has(d.codigo) && norm(d.nome).length >= 20 && norm(x.nome).startsWith(norm(d.nome))); if (m.length === 1) pega(x, m[0], 'nome'); }
  for (const x of livres()) {
    const melhor = doModelo.filter((d) => !usado.has(d.codigo)).map((d) => ({ d, s: semelhanca(x.nome, d.nome) })).sort((a, b) => b.s - a.s)[0];
    if (melhor && melhor.s >= 0.5) { const r = res.get(x.fk); Object.assign(r, { codigo: melhor.d.codigo, nomeModelo: melhor.d.nome, como: 'sugestao', conf: false }); }
  }
  const out = cons.map((x) => res.get(x.fk));
  for (const r of repetidos) { const o = out.find((y) => y.fk === r.fk); Object.assign(o, { codigo: '', como: 'repetido', conf: false, repetido: r.codigo, repetidoCom: cons.find((c) => c.fk === r.com)?.nome || '' }); }
  return out;
}
/** Códigos usados por mais de um funcionário nos vínculos gravados (para corrigir à mão). */
export function codigosRepetidos(vinculos = {}, nomes = {}) {
  const por = {}; for (const [fk, cod] of Object.entries(vinculos || {})) if (cod) (por[cod] ||= []).push(fk);
  return Object.entries(por).filter(([, l]) => l.length > 1).map(([codigo, fks]) => ({ codigo, fks, nomes: fks.map((f) => nomes[f] || f) }));
}

const dec2 = (m) => (m ? Math.round((m / 60) * 100) / 100 : '');
const hhmm = (m) => (m ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : '');
const dec = (m) => (m ? Math.round((m / 60) * 100) / 100 : '');
function valorCampo(campo, fixo, x, ctx) {
  switch (campo) {
    case 'codigo': return ctx.codigo || ''; case 'nome': return x?.nome || ''; case 'cpf': return x?.cpf || ''; case 'cargo': return x?.cargo || '';
    case 'ex100': return hhmm(x?.ex100); case 'ex100_dec': return dec2(x?.ex100);
    case 'saldo': return hhmm(x?.saldo); case 'saldo_dec': return dec2(x?.saldo);
    case 'not': return hhmm(x?.not); case 'not_dec': return dec2(x?.not);
    case 'indFer': return x?.indFer || ''; case 'feriados': return x?.feriados || '';
    case 'indDom': return x?.indDom || ''; case 'domPares': return x?.domPares || '';
    case 'indTotal': return (x?.indFer || 0) + (x?.indDom || 0) || '';
    case 'faltas': return x?.faltas || ''; case 'dsr': return x?.dsr || '';
    case 'competencia': return ctx.compBarra; case 'cnpj': return ctx.cnpj; case 'fixo': return fixo ?? '';
    default: return null; // mantém o que estava no modelo
  }
}

/**
 * Monta o arquivo no layout do modelo.
 * cfg: { modelo, mapa:[{campo, fixo}], ... } · vinc: saída de vincular() · cons: consolidado do ponto
 * Linhas do modelo com código vinculado recebem os valores; funcionários do ponto com código que não está no modelo entram no fim.
 */
export function montarArquivo(cfg, vinc0, cons, ctx) {
  const { modelo, mapa } = cfg;
  // excluídos com motivo (intermitente, rescisão…) não entram; dois funcionários nunca podem ir para o mesmo código
  const vinc = vinc0.filter((v) => !ctx.excluir?.has(v.fk));
  const cods = vinc.filter((v) => v.codigo).map((v) => String(v.codigo));
  const rep = cods.filter((c, i) => cods.indexOf(c) !== i);
  if (rep.length) throw new Error(`Código ${[...new Set(rep)].join(', ')} ligado a mais de um funcionário. Corrija os vínculos antes de gerar.`);
  const porCodigo = new Map(vinc.filter((v) => v.codigo).map((v) => [v.codigo, cons.find((c) => c.fk === v.fk)]));
  const cC = mapa.findIndex((m) => m?.campo === 'codigo');
  const preenche = (base, x, codigo) => base.map((orig, i) => { const m = mapa[i]; if (!m?.campo) return orig; const v = valorCampo(m.campo, m.fixo, x, { ...ctx, codigo }); return v === null ? orig : v; });
  const linhas = modelo.linhas.map((l) => l.slice());
  const usados = new Set();
  const ini = modelo.iDados ?? modelo.iCab + 1;
  // linha de rubricas do Domínio (logo abaixo dos títulos): código escolhido para "Outros Eventos" e quatro dígitos (0150)
  if (modelo.duas) {
    const rr = modelo.iCab + 1;
    linhas[rr] = linhas[rr].map((v, i) => { const sub = String(mapa[i]?.rubrica || '').trim(); const val = sub || String(v ?? '').trim(); return /^\d{1,4}$/.test(val) && i > 2 ? val.padStart(4, '0') : val || v; });
  }
  // marcador "S" do modelo: sai do meio e volta para depois do último funcionário (antes do TOTAL)
  let linhaS = null;
  { const iS = linhas.findIndex((l, r) => r >= ini && !linhaTotal(l) && l.some((x) => String(x).trim().toUpperCase() === 'S') && !l.some((x, c) => c > 0 && /\d/.test(String(x)))); if (iS >= 0) linhaS = linhas.splice(iS, 1)[0]; }
  for (let r = ini; r < linhas.length; r++) {
    const codigo = cC >= 0 ? String(linhas[r][cC] || '').trim() : '';
    if (!codigo) continue;
    { const cN1 = mapa.findIndex((m) => m?.campo === 'nome'); if (linhaTotal(linhas[r]) && !(cN1 >= 0 && /[a-z]/i.test(String(linhas[r][cN1] || '')))) continue; } // linha TOTAL do modelo
    // funcionário do modelo sem cartão neste ponto: as colunas de valores saem vazias (nunca leva valor de outro mês)
    if (!porCodigo.has(codigo)) { mapa.forEach((m, i) => { if (m?.campo && !['codigo', 'nome', 'cpf', 'cargo', 'competencia', 'cnpj', 'fixo'].includes(m.campo)) linhas[r][i] = ''; }); continue; }
    // linha que já está no modelo: código, nome e CPF continuam como o sistema de folha cadastrou
    const nova = preenche(linhas[r], porCodigo.get(codigo), codigo);
    mapa.forEach((m, i) => { if (['codigo', 'nome', 'cpf'].includes(m?.campo) && String(linhas[r][i]).trim()) nova[i] = linhas[r][i]; });
    linhas[r] = nova; usados.add(codigo);
  }
  // funcionários novos entram depois do último funcionário do modelo (antes do "S" / TOTAL)
  let fimDados = ini; for (let r = ini; r < linhas.length; r++) { const cod = cC >= 0 ? String(linhas[r][cC] || '').trim() : ''; if (linhaTotal(linhas[r])) break; if (/\d/.test(cod) || cC < 0) fimDados = r + 1; }
  const vazio = Array.from({ length: modelo.cab.length }, () => '');
  // modelo do Domínio: a 1ª coluna ("Tipo de cálculo") repete o valor das outras linhas
  const tipoPadrao = modelo.duas && cC > 0 ? String(linhas[ini]?.[0] || '') : '';
  const novas = [];
  for (const v of vinc) if (v.codigo && !usados.has(v.codigo)) { const l = preenche(vazio, cons.find((c) => c.fk === v.fk), v.codigo); if (tipoPadrao && !mapa[0]?.campo) l[0] = tipoPadrao; novas.push(l); usados.add(v.codigo); }
  if (cC >= 0) {
    // reorganiza: todos os funcionários juntos (inclusive os que estavam depois do "S" ou do TOTAL), os novos, e só então o "S" e o TOTAL
    // (no modelo colado por cima, a linha do "S" e a do TOTAL podem ter um funcionário: ele continua funcionário, e o marcador é refeito no fim)
    const cNf = mapa.findIndex((m) => m?.campo === 'nome');
    const ehFunc = (l) => /\d/.test(String(l[cC] || '').trim()) && (!linhaTotal(l) || (cNf >= 0 && /[a-z]/i.test(String(l[cNf] || ''))));
    const corpo = linhas.splice(ini);
    const funcs = corpo.filter(ehFunc); const tots = corpo.filter((l) => !ehFunc(l) && linhaTotal(l)); const outros = corpo.filter((l) => !ehFunc(l) && !linhaTotal(l) && l.some((x) => String(x ?? '').trim()));
    let marcaS = linhaS, marcaT = null;
    for (const l of funcs) { const a0 = String(l[0] ?? '').trim(); if (cC > 0 && /^s$/i.test(a0)) { l[0] = ''; marcaS ||= Array.from({ length: modelo.cab.length }, (_, c) => (c === 0 ? 'S' : '')); } if (cC > 0 && /^total/i.test(a0)) { l[0] = ''; marcaT = a0; } }
    if (!tots.length && marcaT) { const cN0 = mapa.findIndex((m) => m?.campo === 'nome'); const dep0 = Math.max(cC, cN0); tots.push(Array.from({ length: modelo.cab.length }, (_, c) => (c === 0 ? marcaT : c > dep0 && mapa[c]?.campo ? '0' : ''))); }
    linhas.push(...funcs, ...novas, ...(marcaS ? [marcaS] : []), ...tots, ...outros);
    fimDados = ini + funcs.length + novas.length;
  } else { linhas.splice(fimDados, 0, ...novas); fimDados += novas.length; if (linhaS) linhas.splice(fimDados, 0, linhaS); }
  // tipo de cálculo (1ª coluna do Domínio): 11 = folha mensal, em toda linha de funcionário
  if (modelo.duas && !mapa[0]?.campo && cC > 0) for (let r = ini; r < fimDados; r++) if (/\d/.test(String(linhas[r][cC] || '')) && !String(linhas[r][0] || '').trim()) linhas[r][0] = String(cfg.tipoCalculo || '11');
  const preenchidos = usados.size;
  // conferência: soma de cada coluna de valores no arquivo × soma do apura. (sem os excluídos)
  const aMin = (v) => { const t = String(v ?? '').trim(); const m = t.match(/^(\d+):(\d{2})$/); if (m) return Number(m[1]) * 60 + Number(m[2]); const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const conferencia = mapa.map((m, i) => ({ m, i })).filter(({ m }) => m?.campo && !['codigo', 'nome', 'cpf', 'cargo', 'competencia', 'cnpj', 'fixo'].includes(m.campo)).map(({ m, i }) => {
    const arquivo = linhas.slice(ini, fimDados).filter((l) => usados.has(String(l[cC] || '').trim())).reduce((t, l) => t + aMin(l[i]), 0);
    const esperado = vinc.filter((v) => v.codigo).reduce((t, v) => t + aMin(valorCampo(m.campo, m.fixo, cons.find((c) => c.fk === v.fk), {})), 0);
    return { coluna: modelo.cab[i], campo: m.campo, arquivo: Math.round(arquivo * 100) / 100, esperado: Math.round(esperado * 100) / 100, ok: Math.abs(arquivo - esperado) < 0.01 };
  });
  // linha TOTAL: refaz as somas das colunas de valores e a contagem de funcionários
  const iTot = linhas.findIndex((l, r) => r >= fimDados && linhaTotal(l));
  if (iTot >= 0) {
    const cN = mapa.findIndex((m) => m?.campo === 'nome'); const depois = Math.max(cC, cN);
    linhas[iTot] = linhas[iTot].map((v, c) => {
      if (c === cC && /^\d+$/.test(String(v).trim())) return String(fimDados - ini - (linhas.slice(ini, fimDados).filter((l) => !/\d/.test(String(l[cC] || ''))).length));
      if (c > depois && String(v).trim() !== '') {
        const vals = linhas.slice(ini, fimDados).map((l) => String(l[c] ?? '').trim()).filter(Boolean);
        if (vals.some((x) => /^\d+:\d{2}$/.test(x))) return hhmm(vals.reduce((t, x) => { const mm = x.match(/^(\d+):(\d{2})$/); return t + (mm ? Number(mm[1]) * 60 + Number(mm[2]) : 0); }, 0)) || '00:00';
        if (!isNaN(Number(String(v).replace(',', '.')))) return String(Math.round(vals.reduce((s2, x) => s2 + (Number(x.replace(',', '.')) || 0), 0) * 100) / 100);
      }
      return v;
    });
  }
  // competência no cabeçalho
  if (modelo.comp && ctx.compBarra) { const [r, c] = modelo.comp; linhas[r][c] = ctx.compBarra; } // mm/aaaa, como o modelo do Domínio pede
  if (modelo.tipo === 'xls') {
    const ehNum = (v) => typeof v === 'number' || (/^-?\d+([.,]\d+)?$/.test(String(v).trim()) && !/^0\d/.test(String(v).trim()));
    const tipoCol = mapa.map((m) => (['indFer', 'indDom', 'indTotal', 'ex100_dec', 'saldo_dec', 'not_dec'].includes(m?.campo) ? 'num' : 'texto'));
    const saida = linhas.map((l, r) => l.map((v, c) => {
      if (v && typeof v === 'object' && v.data) { const [d, mm, aa] = v.data.split('/').map(Number); return { v: Math.round((Date.UTC(aa, mm - 1, d) - Date.UTC(1899, 11, 30)) / 864e5), s: 'data' }; }
      if (r < ini) return ehNum(v) && String(v).length < 16 ? Number(String(v).replace(',', '.')) : v;
      if (ehNum(v)) { const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); return tipoCol[c] === 'num' || (r === iTot && c > cC) ? { v: n, s: 'num' } : n; }
      return v;
    }));
    const negrito = new Set([0, modelo.iCab, ...(modelo.duas ? [modelo.iCab + 1] : []), ...(iTot >= 0 ? [iTot] : [])]);
    const larguras = modelo.cab.map((t, c) => Math.max(8, Math.min(36, Math.max(String(t).length, ...linhas.slice(ini, ini + 40).map((l) => String(l[c] ?? '').length)) + 2)));
    return { blob: gerarXls(saida, { negrito, larguras, aba: modelo.aba || 'PLANILHA' }), ext: 'xls', preenchidos, conferencia };
  }
  for (const l of linhas) for (let c = 0; c < l.length; c++) if (l[c] && typeof l[c] === 'object' && l[c].data) l[c] = l[c].data;
  if (modelo.tipo === 'csv') {
    const sep = modelo.sep || ';';
    const cel = (v) => { let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); if (/[";\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; return s; };
    return { blob: new Blob(['﻿' + linhas.map((l) => l.map(cel).join(sep)).join('\r\n')], { type: 'text/csv;charset=utf-8' }), ext: 'csv', preenchidos, conferencia };
  }
  const tipoCol = mapa.map((m) => (['indFer', 'indDom', 'indTotal'].includes(m?.campo) ? 'moeda' : ['ex100_dec', 'saldo_dec', 'not_dec', 'feriados', 'domPares'].includes(m?.campo) ? 'numero' : 'texto'));
  const [primeira, ...resto] = linhas;
  const blob = gerarXlsx([{ nome: 'Planilha', colunas: primeira.map((t, i) => ({ titulo: String(t), tipo: tipoCol[i] === 'texto' ? undefined : tipoCol[i], largura: Math.max(10, Math.min(40, String(modelo.cab[i] || '').length + 4)) })),
    linhas: resto.map((l, ri) => l.map((v, i) => (ri + 1 >= (modelo.iDados ?? modelo.iCab + 1) && tipoCol[i] !== 'texto' && v !== '' && !isNaN(Number(v)) ? Number(v) : v))) }], 'apura.');
  return { blob, ext: 'xlsx', preenchidos, conferencia };
}
