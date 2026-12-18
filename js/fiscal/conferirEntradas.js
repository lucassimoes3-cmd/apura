// apura. 1.24.0 — notas do SPED Fiscal × notas que tiveram entrada no Controle de entradas (Controladoria)
// O Controle de entradas guarda número, fornecedor (como foi digitado) e emissão; não tem chave nem CNPJ.
// Por isso a nota do SPED casa com a entrada pelo número e, para confirmar, pelo fornecedor parecido ou pela mesma emissão.
// Número igual sem fornecedor nem emissão conferindo vira "parecida": a pessoa diz se é a mesma nota.
import { infoNota } from './sped.js';

export const numN = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
export const milhar = (s) => { const d = numN(s); return d ? Number(d).toLocaleString('pt-BR') : String(s || ''); };
const VAZIAS = new Set(['ltda', 'me', 'epp', 'eireli', 'sa', 's', 'a', 'cia', 'e', 'de', 'da', 'do', 'das', 'dos', 'comercio', 'industria', 'distribuidora']);
const palavras = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((p) => p && !VAZIAS.has(p));
// fornecedor digitado à mão × nome do participante no SPED
export function parecido(a, b) {
  const x = palavras(a), y = palavras(b); if (!x.length || !y.length) return false;
  const jx = x.join(' '), jy = y.join(' ');
  if (jx === jy || jx.includes(jy) || jy.includes(jx)) return true;
  const sy = new Set(y); const comuns = x.filter((p) => sy.has(p)).length;
  if (comuns / Math.min(x.length, y.length) >= 0.6) return true;
  return x[0].length >= 4 && x[0] === y[0];
}
// mês da entrada no horário de quem está usando (a competência do Controle de entradas é pela data de entrada)
export const mesEntrada = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const inicioMes = (comp, n = 0) => { const [a, m] = comp.split('-').map(Number); return new Date(a, m - 1 + n, 1).toISOString(); };

// entradas do mês anterior ao seguinte: uma nota do SPED pode ter tido entrada no mês ao lado
export async function carregarEntradas(store, empId, comp) {
  return store.notasArquivo(empId, { ini: inicioMes(comp, -1), fim: inicioMes(comp, 2) });
}
// notas do SPED que entram na conferência: entradas de terceiros que continuam no TXT
export function notasDoSped(sp, removidas = new Set()) {
  return sp.entradas.filter((d) => !removidas.has(d.i) && d.r[3] === '1').map((d) => ({ d, info: infoNota(sp, d) }));
}

/**
 * compara as notas do SPED com as entradas
 * mesma: { [indice do C100]: id da entrada | 'nao' } — o que a pessoa respondeu nas parecidas
 * devolve { bate, semEntrada, foraSped } — semEntrada traz outroMes (entrada em outro mês) ou parecida (número igual)
 */
export function conferir({ notas, entradas, comp, mesma = {} }) {
  const usadas = new Set(); const porNum = new Map();
  for (const n of entradas) { const k = numN(n.numero); if (!k) continue; if (!porNum.has(k)) porNum.set(k, []); porNum.get(k).push(n); }
  const doMes = (n) => mesEntrada(n.entrada_em) === comp;
  const melhor = (l) => l.filter((n) => !usadas.has(n.id)).sort((a, b) => doMes(b) - doMes(a))[0] || null;
  const bate = [], semEntrada = [];
  for (const x of notas) {
    const { d, info } = x; const cands = porNum.get(numN(info.numero)) || [];
    const resp = mesma[d.i];
    let n = resp && resp !== 'nao' ? cands.find((c) => c.id === resp && !usadas.has(c.id)) || null : null;
    const confirmada = !!n;
    if (!n) n = melhor(cands.filter((c) => parecido(c.fornecedor, info.emit.nome) || (c.emissao && c.emissao === info.emissao)));
    if (n) {
      usadas.add(n.id);
      if (doMes(n)) bate.push({ ...x, n, nomeDiferente: !parecido(n.fornecedor, info.emit.nome), confirmada });
      else semEntrada.push({ ...x, outroMes: n });
      continue;
    }
    const p = resp === 'nao' ? null : melhor(cands);
    if (p) usadas.add(p.id);   // enquanto ninguém responde, a entrada parecida não aparece de novo em "fora do SPED"
    semEntrada.push({ ...x, parecida: p });
  }
  const foraSped = entradas.filter((n) => doMes(n) && !usadas.has(n.id)).sort((a, b) => String(a.entrada_em).localeCompare(String(b.entrada_em)));
  return { bate, semEntrada, foraSped };
}

// linhas do relatório de controle. tipo: 'todas' | 'com' (tiveram entrada no mês) | 'sem' (no SPED sem entrada)
export const TIPOS_RELATORIO = [
  ['todas', 'Todas as notas', 'As que tiveram entrada e as que estão no SPED sem entrada'],
  ['com', 'Apenas as notas que tiveram entrada', 'Entradas do mês, estejam ou não no SPED'],
  ['sem', 'Apenas as notas sem entrada', 'Estão no SPED e ninguém deu entrada no mês'],
];
export function linhasRelatorio(res, tipo, periodo = new Set()) {
  const l = [];
  const sit = (x) => (x.outroMes ? `Sem entrada no mês · entrada em ${new Date(x.outroMes.entrada_em).toLocaleDateString('pt-BR')}` : x.parecida ? 'Sem entrada · número igual, fornecedor diferente' : 'Sem entrada');
  if (tipo !== 'sem') {
    for (const x of res.bate) l.push({ ordem: 3, nf: x.info.numero, serie: x.info.serie, forn: x.info.emit.nome, cnpj: x.info.emit.cnpj, emissao: x.info.emissao, noSped: x.info.entrada, valor: x.info.vDoc, entrada: x.n.entrada_em, quem: x.n.criado_nome || '', situacao: x.nomeDiferente ? 'Bate (fornecedor escrito diferente)' : 'Bate', cor: 'green', vai: periodo.has(x.d.i) ? 'Período seguinte' : 'Fica no SPED' });
    for (const n of res.foraSped) l.push({ ordem: 2, nf: numN(n.numero), serie: '', forn: n.fornecedor, cnpj: '', emissao: n.emissao || '', noSped: '', valor: null, entrada: n.entrada_em, quem: n.criado_nome || '', situacao: 'Falta no SPED', cor: 'red', vai: '' });
  }
  // a entrada da nota parecida também é uma entrada do mês: no relatório só com entradas, ela aparece para confirmar
  if (tipo === 'com') for (const x of res.semEntrada) if (x.parecida) { const n = x.parecida; l.push({ ordem: 2, nf: numN(n.numero), serie: '', forn: n.fornecedor, cnpj: '', emissao: n.emissao || '', noSped: '', valor: null, entrada: n.entrada_em, quem: n.criado_nome || '', situacao: `Parecida: no SPED a NF ${x.info.numero} é de ${x.info.emit.nome}`, cor: 'amber', vai: '' }); }
  if (tipo !== 'com') for (const x of res.semEntrada) l.push({ ordem: 1, nf: x.info.numero, serie: x.info.serie, forn: x.info.emit.nome, cnpj: x.info.emit.cnpj, emissao: x.info.emissao, noSped: x.info.entrada, valor: x.info.vDoc, entrada: x.outroMes?.entrada_em || '', quem: x.outroMes?.criado_nome || '', situacao: sit(x), cor: 'amber', vai: periodo.has(x.d.i) ? 'Período seguinte' : 'Fica no SPED' });
  return l.sort((a, b) => a.ordem - b.ordem || Number(a.nf) - Number(b.nf));
}
