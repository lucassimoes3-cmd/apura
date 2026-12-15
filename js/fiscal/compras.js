// apura. — Compras: custo real de compra (simulador), histórico de preços e formação do preço de venda.
// Valores em reais (float) nas contas de tela; percentuais em %.
import { chaveProduto, nomeLimpo } from './produto.js';
import { cadeia } from './biblioteca.js';

const SSE = ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'];
export const ALIQ_INTERNA_PB = 20;
export function aliqInterestadual(ufOrig, ufDest = 'PB', importado = false) {
  if (!ufOrig || ufOrig === ufDest) return ALIQ_INTERNA_PB;
  if (importado) return 4;
  return SSE.includes(ufOrig) && !SSE.includes(ufDest) && ufDest !== 'ES' ? 7 : 12;
}
// a empresa toma crédito de ICMS? (Simples não; restaurante no 2,4% não)
export function tomaCreditoIcms(emp) {
  const reg = String(emp?.regime || '').toLowerCase(); const pf = emp?.perfil_fiscal || {};
  if (reg.includes('simples')) return false;
  if (cadeia(pf.segmento).includes('restaurante') && pf.respostas?.beneficio_24 === 'sim') return false;
  return true;
}
export const naoCumulativo = (emp) => /real/i.test(emp?.regime || '') && (emp?.perfil_fiscal?.pis_cofins || 'nao_cumulativo') === 'nao_cumulativo';

/**
 * Custo real de uma oferta (por unidade).
 * o = { preco, frete, ipi (%), uf, simples (bool), credSN (% informado na nota do Simples), st (bool), mva (%), finalidade: 'revenda'|'insumo'|'uso'|'ativo', importado }
 */
export function custoReal(o, emp) {
  const p = Number(o.preco) || 0, fr = Number(o.frete) || 0;
  const ipiV = p * (Number(o.ipi) || 0) / 100;
  const inter = o.uf && o.uf !== (emp?.uf || 'PB');
  const aliq = o.simples ? 0 : aliqInterestadual(o.uf, emp?.uf || 'PB', o.importado);
  const icmsDest = o.simples ? (p + fr) * (Number(o.credSN) || 0) / 100 : (p + fr) * aliq / 100;
  const revendaOuInsumo = o.finalidade === 'revenda' || o.finalidade === 'insumo';
  const credIcms = tomaCreditoIcms(emp) && revendaOuInsumo ? icmsDest : 0;
  const linhas = [['Preço', p], fr ? ['Frete', fr] : null, ipiV ? ['IPI', ipiV] : null];
  let st = 0, fronteira = 0, difal = 0, credFront = 0;
  const base = p + fr + ipiV;
  if (o.st && o.finalidade === 'revenda') { st = Math.max(0, base * (1 + (Number(o.mva) || 0) / 100) * ALIQ_INTERNA_PB / 100 - icmsDest); linhas.push(['ICMS-ST (encerra a fase)', st]); }
  else if (inter && revendaOuInsumo && !o.simples) {
    fronteira = Math.max(0, base * ALIQ_INTERNA_PB / 100 - icmsDest); linhas.push(['Fronteira (garantido)', fronteira]);
    if (tomaCreditoIcms(emp) && o.finalidade === 'revenda') { credFront = fronteira; }
  } else if (inter && revendaOuInsumo && o.simples) { fronteira = Math.max(0, base * (ALIQ_INTERNA_PB - aliqInterestadual(o.uf, emp?.uf || 'PB')) / 100); linhas.push(['Antecipação (fornecedor do Simples)', fronteira]); if (tomaCreditoIcms(emp) && o.finalidade === 'revenda') credFront = fronteira; }
  else if (inter && (o.finalidade === 'uso' || o.finalidade === 'ativo')) { difal = base * (ALIQ_INTERNA_PB - (o.simples ? aliqInterestadual(o.uf) : aliq)) / 100; linhas.push(['Diferencial de alíquotas (DIFAL)', difal]); }
  if (credIcms) linhas.push(['Crédito de ICMS da nota', -credIcms]);
  if (credFront) linhas.push(['Crédito do garantido (E111)', -credFront]);
  // PIS/COFINS no Real: 9,25% sobre o valor sem o ICMS (Lei 14.592/2023)
  let credPC = 0;
  if (naoCumulativo(emp) && revendaOuInsumo && !o.monofasico) { credPC = Math.max(0, (p + fr - icmsDest)) * 9.25 / 100; linhas.push(['Crédito de PIS/COFINS (9,25%)', -credPC]); }
  let credIpi = 0;
  if (o.finalidade === 'insumo' && emp?.perfil_fiscal?.respostas?.ipi === 'sim' && ipiV) { credIpi = ipiV; linhas.push(['Crédito de IPI', -credIpi]); }
  const total = base + st + fronteira + difal - credIcms - credFront - credPC - credIpi;
  return { total: Math.round(total * 100) / 100, linhas: linhas.filter(Boolean).map(([t, v]) => [t, Math.round(v * 100) / 100]), aliq, icmsDest, inter };
}

// preço de venda: preço = custo / (1 − (impostos + despesas + margem))
export function impostosVenda(emp, { st = false } = {}) {
  const reg = String(emp?.regime || '').toLowerCase(); const pf = emp?.perfil_fiscal || {};
  if (reg.includes('simples')) return [['Simples Nacional (alíquota efetiva)', 6]];
  const rest = cadeia(pf.segmento).includes('restaurante') && pf.respostas?.beneficio_24 === 'sim';
  const icms = st ? 0 : rest ? 2.4 : ALIQ_INTERNA_PB;
  const l = [['ICMS' + (st ? ' (já pago na ST)' : rest ? ' (carga de 2,4%)' : ''), icms]];
  if (naoCumulativo(emp)) l.push(['PIS/COFINS (9,25%, antes dos créditos)', 9.25]); else l.push(['PIS/COFINS (3,65%)', 3.65]);
  if (reg.includes('real')) l.push(['IRPJ/CSLL (estimado sobre o lucro)', 0]); else l.push(['IRPJ/CSLL (presunção de 8% e 12%)', 2.28]);
  return l;
}
export function precoVenda(custo, margem, despesas, impostos) {
  const t = impostos.reduce((s, [, v]) => s + (Number(v) || 0), 0) + (Number(despesas) || 0) + (Number(margem) || 0);
  if (t >= 100) return { erro: 'A soma de margem, despesas e impostos passa de 100%.' };
  const preco = (Number(custo) || 0) / (1 - t / 100);
  return { preco: Math.round(preco * 100) / 100, partes: [['Custo', Number(custo) || 0], ...impostos.map(([n, v]) => [n, preco * v / 100]), ['Despesas', preco * (Number(despesas) || 0) / 100], ['Margem', preco * (Number(margem) || 0) / 100]] };
}

// ---------------------------------------------------------------- histórico de preços
// notas de entrada (XML) → linhas da tabela precos
export function precosDeNotas(notas, emp, comp, origem) {
  const raiz = String(emp.cnpj || '').replace(/\D/g, '').slice(0, 8);
  const out = [];
  for (const n of notas || []) {
    if (n.origem !== 'xml' || String(n.tpNF) !== '1') continue;
    if (raiz && String(n.dest?.cnpj || '').slice(0, 8) !== raiz) continue; // só compras desta empresa
    for (const it of n.itens || []) {
      const q = Number(it.qCom) || 0; if (!(q > 0)) continue;
      out.push({ empresa_id: emp.id, competencia: comp + '-01', data: n.emissao || null, chave_prod: chaveProduto({ gtin: it.gtin, ncm: it.ncm, descricao: it.xProd }), descricao: nomeLimpo(it.xProd), original: it.xProd || '', ncm: it.ncm || '', gtin: it.gtin || '',
        unidade: it.uCom || '', fornecedor: n.emit?.nome || '', fornecedor_cnpj: n.emit?.cnpj || '', uf: n.emit?.uf || '', quantidade: q, valor_unit: Math.round(((it.vProd || 0) - (it.vDesc || 0)) / q * 10000) / 10000, origem, chave_nota: n.chave || `${n.emit?.cnpj}-${n.numero}` });
    }
  }
  return out;
}
// agrupa por produto: último preço, variação e alerta de aumento
export function agruparPrecos(linhas) {
  const m = new Map();
  for (const l of linhas) { const g = m.get(l.chave_prod) || { chave: l.chave_prod, nome: l.descricao || nomeLimpo(l.original), ncm: l.ncm, unidade: l.unidade, compras: [] }; g.compras.push(l); m.set(l.chave_prod, g); }
  return [...m.values()].map((g) => {
    g.compras.sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const ult = g.compras[g.compras.length - 1]; const ant = g.compras.slice(-4, -1);
    const media = ant.length ? ant.reduce((t, x) => t + Number(x.valor_unit), 0) / ant.length : null;
    const varia = media ? (Number(ult.valor_unit) - media) / media * 100 : null;
    const fornecedores = [...new Set(g.compras.map((x) => x.fornecedor))];
    const melhor = g.compras.reduce((b, x) => (Number(x.valor_unit) < Number(b.valor_unit) ? x : b), g.compras[0]);
    return { ...g, ultimo: Number(ult.valor_unit), data: ult.data, fornecedor: ult.fornecedor, media, varia, alerta: varia !== null && varia > 10, fornecedores, melhor };
  }).sort((a, b) => (b.alerta - a.alerta) || (Math.abs(b.varia || 0) - Math.abs(a.varia || 0)) || a.nome.localeCompare(b.nome));
}
