// apura. — Integração com a folha (Domínio e outros): lê a planilha modelo, liga colunas e funcionários,
// e gera o arquivo no mesmo layout do modelo, preenchido com o ponto validado.
import { lerPlanilha } from './planilha.js';
import { gerarXlsx } from '../fiscal/xlsx.js';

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

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9% ]/g, ' ').replace(/\s+/g, ' ').trim();
const dig = (s) => String(s || '').replace(/\D/g, '');

// sugestão de ligação pelo título da coluna (o usuário confere e corrige)
export function sugerirMapa(cab) {
  return cab.map((t) => {
    const n = norm(t);
    if (!n) return { campo: '' };
    if (/^(cod|codigo|cod empregado|codigo empregado|matricula|cod func|codigo funcionario|empregado)$/.test(n) || /^cod(igo)? (do )?(empregado|funcionario|colaborador)/.test(n)) return { campo: 'codigo' };
    if (/^(nome|nome do empregado|nome empregado|funcionario|nome funcionario|colaborador|empregado nome)/.test(n)) return { campo: 'nome' };
    if (/\bcpf\b/.test(n)) return { campo: 'cpf' };
    if (/cargo|funcao/.test(n)) return { campo: 'cargo' };
    if (/(100|cem)/.test(n) && /(extra|he\b|hora)/.test(n)) return { campo: 'ex100' };
    if (/noturn/.test(n)) return { campo: 'not' };
    if (/saldo|banco de horas/.test(n)) return { campo: 'saldo' };
    if (/feriad/.test(n)) return { campo: /qtd|quant|dias/.test(n) ? 'feriados' : 'indFer' };
    if (/doming/.test(n)) return { campo: /qtd|quant|pares/.test(n) ? 'domPares' : 'indDom' };
    if (/compet/.test(n)) return { campo: 'competencia' };
    return { campo: '' };
  });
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
  const cab = Array.from({ length: larg }, (_, i) => String(linhas[iCab][i] ?? '').trim() || `Coluna ${String.fromCharCode(65 + (i % 26))}`);
  return { arquivo: file.name, tipo: /\.csv$/i.test(file.name) ? 'csv' : 'xlsx', sep: ';', linhas: linhas.map((l) => Array.from({ length: larg }, (_, i) => String(l[i] ?? ''))), iCab, cab };
}

/** Funcionários listados no modelo (linhas depois dos títulos), pelas colunas ligadas a código/nome/CPF. */
export function funcionariosDoModelo(modelo, mapa) {
  const col = (k) => mapa.findIndex((m) => m?.campo === k);
  const cC = col('codigo'); const cN = col('nome'); const cP = col('cpf');
  const out = [];
  modelo.linhas.slice(modelo.iCab + 1).forEach((l, i) => {
    const codigo = cC >= 0 ? String(l[cC] || '').trim() : ''; const nome = cN >= 0 ? String(l[cN] || '').trim() : ''; const cpf = cP >= 0 ? dig(l[cP]) : '';
    if (codigo || nome) out.push({ linha: modelo.iCab + 1 + i, codigo, nome, cpf });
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
    const melhor = doModelo.map((d) => ({ d, s: semelhanca(x.nome, d.nome) })).sort((a, b) => b.s - a.s)[0];
    if (melhor && melhor.s >= 0.5) return { fk: x.fk, nome: x.nome, codigo: melhor.d.codigo, nomeModelo: melhor.d.nome, como: 'sugestao', conf: false };
    return { fk: x.fk, nome: x.nome, codigo: '', nomeModelo: '', como: '', conf: false };
  });
}

const hhmm = (m) => (m ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : '');
const dec = (m) => (m ? Math.round((m / 60) * 100) / 100 : '');
function valorCampo(campo, fixo, x, ctx) {
  switch (campo) {
    case 'codigo': return ctx.codigo || ''; case 'nome': return x?.nome || ''; case 'cpf': return x?.cpf || ''; case 'cargo': return x?.cargo || '';
    case 'ex100': return hhmm(x?.ex100); case 'ex100_dec': return dec(x?.ex100);
    case 'saldo': return hhmm(x?.saldo); case 'saldo_dec': return dec(x?.saldo);
    case 'not': return hhmm(x?.not); case 'not_dec': return dec(x?.not);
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
  for (let r = modelo.iCab + 1; r < linhas.length; r++) {
    const codigo = cC >= 0 ? String(linhas[r][cC] || '').trim() : '';
    if (!codigo || !porCodigo.has(codigo)) continue;
    // linha que já está no modelo: código, nome e CPF continuam como o sistema de folha cadastrou
    const nova = preenche(linhas[r], porCodigo.get(codigo), codigo);
    mapa.forEach((m, i) => { if (['codigo', 'nome', 'cpf'].includes(m?.campo) && String(linhas[r][i]).trim()) nova[i] = linhas[r][i]; });
    linhas[r] = nova; usados.add(codigo);
  }
  const vazio = Array.from({ length: modelo.cab.length }, () => '');
  for (const v of vinc) if (v.codigo && !usados.has(v.codigo)) { linhas.push(preenche(vazio, cons.find((c) => c.fk === v.fk), v.codigo)); usados.add(v.codigo); }
  const preenchidos = usados.size;
  if (modelo.tipo === 'csv') {
    const sep = modelo.sep || ';';
    const cel = (v) => { let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); if (/[";\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"'; return s; };
    return { blob: new Blob(['﻿' + linhas.map((l) => l.map(cel).join(sep)).join('\r\n')], { type: 'text/csv;charset=utf-8' }), ext: 'csv', preenchidos };
  }
  const tipoCol = mapa.map((m) => (['indFer', 'indDom', 'indTotal'].includes(m?.campo) ? 'moeda' : ['ex100_dec', 'saldo_dec', 'not_dec', 'feriados', 'domPares'].includes(m?.campo) ? 'numero' : 'texto'));
  const [primeira, ...resto] = linhas;
  const blob = gerarXlsx([{ nome: 'Planilha', colunas: primeira.map((t, i) => ({ titulo: String(t), tipo: tipoCol[i] === 'texto' ? undefined : tipoCol[i], largura: Math.max(10, Math.min(40, String(modelo.cab[i] || '').length + 4)) })),
    linhas: resto.map((l, ri) => l.map((v, i) => (ri + 1 > modelo.iCab && tipoCol[i] !== 'texto' && v !== '' && !isNaN(Number(v)) ? Number(v) : v))) }], 'apura.');
  return { blob, ext: 'xlsx', preenchidos };
}
