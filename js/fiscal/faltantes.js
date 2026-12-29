// apura. — cruzamento das notas de compra com o Controle de entradas (Monitoramento)
// Uma nota "teve entrada" quando o número bate e o fornecedor também: pelo CNPJ do cadastro de
// fornecedores ou, sem cadastro, por uma palavra forte do nome (Aurora, Boa Vista…).
import { itensDaNota, infoNota } from './sped.js';

export const numN = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FRACAS = new Set(['ltda', 'eireli', 'epp', 'me', 'sa', 's/a', 'cia', 'comercio', 'comercial', 'industria', 'distribuidora', 'distribuicao', 'atacado', 'atacadista', 'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'ind', 'servicos', 'produtos', 'alimentos', 'brasil', 'nordeste', 'filial', 'matriz', 'transportes', 'transportadora', 'the', 'and']);
export const palavras = (s) => sem(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !FRACAS.has(w));
export const normNome = (s) => sem(s).replace(/[^a-z0-9]+/g, ' ').trim();

/** nome → CNPJ pelo cadastro (nome principal e os nomes já usados nas entradas) */
export function mapaFornecedores(fornecedores = []) {
  const m = new Map();
  for (const f of fornecedores) for (const n of [f.nome, ...(f.apelidos || [])]) if (n && f.cnpj) m.set(normNome(n), String(f.cnpj).replace(/\D/g, ''));
  return m;
}
/** nomes usados nas entradas que ainda não estão em nenhum fornecedor cadastrado */
export function nomesSemCadastro(usados = [], fornecedores = []) {
  const ja = new Set(fornecedores.flatMap((f) => [f.nome, ...(f.apelidos || [])]).map(normNome));
  return usados.filter((u) => u.nome && !ja.has(normNome(u.nome)));
}

/** a nota teve entrada? → { st: 'ok' | 'falta' | 'conferir', entrada } */
export function situacaoEntrada(nota, entradas, mapa) {
  const n = numN(nota.numero); if (!n) return { st: 'falta' };
  const cands = entradas.filter((e) => numN(e.numero) === n);
  if (!cands.length) return { st: 'falta' };
  const cn = String(nota.cnpj || '').replace(/\D/g, '');
  const pw = new Set(palavras(nota.nome));
  for (const e of cands) {
    const cnE = mapa.get(normNome(e.fornecedor));
    if (cnE && cn) { if (cnE === cn || cnE.slice(0, 8) === cn.slice(0, 8)) return { st: 'ok', entrada: e }; continue; }
    if (palavras(e.fornecedor).some((w) => pw.has(w))) return { st: 'ok', entrada: e };
  }
  return { st: 'conferir', entrada: cands[0] };
}

/**
 * notas de compra do período (SPED e/ou Captura) que não tiveram entrada.
 * sp: SPED lido (opcional); caps: notas capturadas [{numero, emit_cnpj, emit_nome, emissao, valor, chave, itens?}]
 */
export function montarFaltantes({ sp = null, caps = [], entradas = [], fornecedores = [] }) {
  const mapa = mapaFornecedores(fornecedores);
  const out = []; const chavesSped = new Set();
  if (sp) {
    for (const d of sp.entradas) {
      const inf = infoNota(sp, d);
      if (['02', '03', '04', '05'].includes(inf.cod_sit) || inf.ind_emit === '0') continue; // canceladas e notas próprias
      if (inf.chave) chavesSped.add(inf.chave);
      const its = itensDaNota(sp, d).map((x) => ({ desc: x.tipoLinha === 'C190' ? 'Sem itens no SPED (só o resumo C190)' : x.desc, qtd: x.qtd ?? null, un: x.un || '', vUnit: x.qtd ? x.vItem / x.qtd : null, vTotal: x.vItem }));
      const nota = { origem: 'SPED', numero: inf.numero, serie: inf.serie, emissao: inf.emissao, nome: inf.emit.nome, cnpj: inf.emit.cnpj, valor: inf.vDoc, chave: inf.chave, itens: its };
      const s = situacaoEntrada(nota, entradas, mapa);
      if (s.st !== 'ok') out.push({ ...nota, st: s.st, obs: s.st === 'conferir' ? `Há entrada com este número para “${s.entrada.fornecedor}”` : '' });
    }
  }
  for (const c of caps) {
    if (c.tipo && c.tipo !== 'nfe') continue;
    if (c.situacao === 'cancelada') continue;
    if (c.chave && chavesSped.has(c.chave)) { const j = out.find((x) => x.chave === c.chave); if (j) j.origem = 'SPED e Captura'; continue; }
    const nota = { origem: 'Captura', numero: String(Number(c.numero) || c.numero || ''), serie: '', emissao: c.emissao, nome: c.emit_nome, cnpj: c.emit_cnpj, valor: Number(c.valor || 0), chave: c.chave, itens: c.itens || [] };
    const s = situacaoEntrada(nota, entradas, mapa);
    if (s.st !== 'ok') out.push({ ...nota, st: s.st, obs: [sp ? 'Não está no SPED' : '', s.st === 'conferir' ? `Há entrada com este número para “${s.entrada.fornecedor}”` : ''].filter(Boolean).join(' · ') });
  }
  return out.sort((a, b) => String(a.emissao).localeCompare(String(b.emissao)) || Number(numN(a.numero)) - Number(numN(b.numero)));
}

export const COLUNAS_FALTANTES = [
  ['numero', 'Número da nota', true], ['fornecedor', 'Fornecedor', true], ['valor', 'Valor total da NF-e', true],
  ['produto', 'Produto', true], ['qtd', 'Quantidade', true], ['vunit', 'Valor unitário', true], ['vtotal', 'Valor total do produto', true],
  ['emissao', 'Emissão', false], ['cnpj', 'CNPJ do fornecedor', false], ['origem', 'Onde apareceu', false], ['obs', 'Observação', false],
];
