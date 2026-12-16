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
    if (linhaTotal(l)) return;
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
  return cons.map((x) => {
    if (salvos[x.fk]) { const m = doModelo.find((d) => d.codigo === salvos[x.fk]); return { fk: x.fk, nome: x.nome, codigo: salvos[x.fk], nomeModelo: m?.nome || '', como: 'salvo', conf: true }; }
    const cpf = dig(x.cpf);
    let m = cpf && doModelo.find((d) => d.cpf && d.cpf === cpf); if (m) return { fk: x.fk, nome: x.nome, codigo: m.codigo, nomeModelo: m.nome, como: 'cpf', conf: true };
    m = doModelo.find((d) => norm(d.nome) === norm(x.nome)); if (m) return { fk: x.fk, nome: x.nome, codigo: m.codigo, nomeModelo: m.nome, como: 'nome', conf: true };
    // nome cortado no sistema de folha (ex.: 31 letras): o nome completo começa com o nome do modelo
    m = doModelo.filter((d) => norm(d.nome).length >= 20 && norm(x.nome).startsWith(norm(d.nome)));
    if (m.length === 1) return { fk: x.fk, nome: x.nome, codigo: m[0].codigo, nomeModelo: m[0].nome, como: 'nome', conf: true };
    const melhor = doModelo.map((d) => ({ d, s: semelhanca(x.nome, d.nome) })).sort((a, b) => b.s - a.s)[0];
    if (melhor && melhor.s >= 0.5) return { fk: x.fk, nome: x.nome, codigo: melhor.d.codigo, nomeModelo: melhor.d.nome, como: 'sugestao', conf: false };
    return { fk: x.fk, nome: x.nome, codigo: '', nomeModelo: '', como: '', conf: false };
  });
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
    case 'competencia': return ctx.compBarra; case 'cnpj': return ctx.cnpj; case 'fixo': return fixo ?? '';
    default: return null; // mantém o que estava no modelo
  }
}

/**
 * Monta o arquivo no layout do modelo.
 * cfg: { modelo, mapa:[{campo, fixo}], ... } · vinc: saída de vincular() · cons: consolidado do ponto
 * Linhas do modelo com código vinculado recebem os valores; funcionários do ponto com código que não está no modelo entram no fim.
 */
export function montarArquivo(cfg, vinc, cons, ctx) {
  const { modelo, mapa } = cfg;
  const porCodigo = new Map(vinc.filter((v) => v.codigo).map((v) => [v.codigo, cons.find((c) => c.fk === v.fk)]));
  const cC = mapa.findIndex((m) => m?.campo === 'codigo');
  const preenche = (base, x, codigo) => base.map((orig, i) => { const m = mapa[i]; if (!m?.campo) return orig; const v = valorCampo(m.campo, m.fixo, x, { ...ctx, codigo }); return v === null ? orig : v; });
  const linhas = modelo.linhas.map((l) => l.slice());
  const usados = new Set();
  const ini = modelo.iDados ?? modelo.iCab + 1;
  for (let r = ini; r < linhas.length; r++) {
    const codigo = cC >= 0 ? String(linhas[r][cC] || '').trim() : '';
    if (!codigo || !porCodigo.has(codigo)) continue;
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
  linhas.splice(fimDados, 0, ...novas); fimDados += novas.length;
  const preenchidos = usados.size;
  // linha TOTAL: refaz as somas das colunas de valores e a contagem de funcionários
  const iTot = linhas.findIndex((l, r) => r >= fimDados && linhaTotal(l));
  if (iTot >= 0) {
    const cN = mapa.findIndex((m) => m?.campo === 'nome'); const depois = Math.max(cC, cN);
    linhas[iTot] = linhas[iTot].map((v, c) => {
      if (c === cC && /^\d+$/.test(String(v).trim())) return String(fimDados - ini - (linhas.slice(ini, fimDados).filter((l) => !/\d/.test(String(l[cC] || ''))).length));
      if (c > depois && String(v).trim() !== '' && !isNaN(Number(String(v).replace(',', '.')))) return String(Math.round(linhas.slice(ini, fimDados).reduce((s2, l) => s2 + (Number(String(l[c]).replace(',', '.')) || 0), 0) * 100) / 100);
      return v;
    });
  }
  // competência no cabeçalho
  if (modelo.comp && ctx.compBarra) { const [r, c] = modelo.comp; const [mm, aa] = ctx.compBarra.split('/'); linhas[r][c] = { data: `01/${mm}/${aa}` }; }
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
    return { blob: gerarXls(saida, { negrito, larguras, aba: modelo.aba || 'PLANILHA' }), ext: 'xls', preenchidos };
  }
  for (const l of linhas) for (let c = 0; c < l.length; c++) if (l[c] && typeof l[c] === 'object' && l[c].data) l[c] = l[c].data;
  if (modelo.tipo === 'csv') {
    const sep = modelo.sep || ';';
    const cel = (v) => { let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); if (/[";\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; return s; };
    return { blob: new Blob(['﻿' + linhas.map((l) => l.map(cel).join(sep)).join('\r\n')], { type: 'text/csv;charset=utf-8' }), ext: 'csv', preenchidos };
  }
  const tipoCol = mapa.map((m) => (['indFer', 'indDom', 'indTotal'].includes(m?.campo) ? 'moeda' : ['ex100_dec', 'saldo_dec', 'not_dec', 'feriados', 'domPares'].includes(m?.campo) ? 'numero' : 'texto'));
  const [primeira, ...resto] = linhas;
  const blob = gerarXlsx([{ nome: 'Planilha', colunas: primeira.map((t, i) => ({ titulo: String(t), tipo: tipoCol[i] === 'texto' ? undefined : tipoCol[i], largura: Math.max(10, Math.min(40, String(modelo.cab[i] || '').length + 4)) })),
    linhas: resto.map((l, ri) => l.map((v, i) => (ri + 1 >= (modelo.iDados ?? modelo.iCab + 1) && tipoCol[i] !== 'texto' && v !== '' && !isNaN(Number(v)) ? Number(v) : v))) }], 'apura.');
  return { blob, ext: 'xlsx', preenchidos };
}
