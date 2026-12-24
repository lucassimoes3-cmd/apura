// apura. — Financeiro: regras puras (sem tela) — dias úteis, séries recorrentes, saldos, fluxo de caixa,
// conciliação pelo extrato (OFX), DRE gerencial, DFC, indicadores e exportação para a contabilidade.
import { feriadosDoAno } from '../feriados.js';

export const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
export const brl = (v) => 'R$ ' + r2(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dataDe = (s) => new Date(String(s).slice(0, 10) + 'T12:00:00');
export const hojeISO = () => iso(new Date());
export const somaDias = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); };
export const dmy = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');

// plano de categorias padrão (a empresa edita): grupo decide onde entra na DRE e no DFC
export const GRUPOS = { receita: 'Receitas', custo: 'Custos', despesa: 'Despesas', financeiro: 'Resultado financeiro', imposto: 'Impostos', socios: 'Sócios', investimento: 'Investimentos', financiamento: 'Empréstimos e financiamentos' };
export const CATEGORIAS_PADRAO = [
  ['Vendas de mercadorias', 'receita'], ['Prestação de serviços', 'receita'], ['Outras receitas', 'receita'], ['Rendimentos de aplicações', 'financeiro'],
  ['Fornecedores (mercadorias)', 'custo'], ['Matéria-prima e insumos', 'custo'], ['Fretes', 'custo'],
  ['Aluguel', 'despesa'], ['Energia elétrica', 'despesa'], ['Água', 'despesa'], ['Telefone e internet', 'despesa'], ['Folha de pagamento', 'despesa'], ['Encargos (FGTS e INSS)', 'despesa'],
  ['Honorários contábeis', 'despesa'], ['Manutenção', 'despesa'], ['Marketing', 'despesa'], ['Sistemas e assinaturas', 'despesa'], ['Despesas bancárias', 'financeiro'], ['Juros e multas', 'financeiro'], ['Outras despesas', 'despesa'],
  ['Impostos sobre vendas', 'imposto'], ['Impostos sobre o lucro', 'imposto'],
  ['Pró-labore', 'socios'], ['Distribuição de lucros', 'socios'], ['Retirada de sócio', 'socios'],
  ['Compra de equipamentos', 'investimento'], ['Empréstimos (parcelas)', 'financiamento'], ['Empréstimos recebidos', 'financiamento'],
].map(([nome, grupo]) => ({ nome, grupo, conta: '' }));

// ---------------------------------------------------------------- dias úteis
const cacheFer = new Map();
export function ehDiaUtil(s, uf = '', cidade = '') {
  const d = dataDe(s); const w = d.getDay(); if (w === 0 || w === 6) return false;
  const k = `${d.getFullYear()}|${uf}|${cidade}`; if (!cacheFer.has(k)) cacheFer.set(k, new Set(feriadosDoAno(d.getFullYear(), uf, cidade).filter((f) => f.tipo !== 'facultativo').map((f) => f.data)));
  return !cacheFer.get(k).has(s);
}
// fim de semana ou feriado: antecipa (dia útil anterior), adia (próximo dia útil) ou mantém
export function ajustarDiaUtil(s, regra = 'adia', uf = '', cidade = '') {
  if (regra === 'mantem') return s; let x = s; let n = 0;
  while (!ehDiaUtil(x, uf, cidade) && n++ < 10) x = somaDias(x, regra === 'antecipa' ? -1 : 1);
  return x;
}
// datas de uma série: parcelado (n vezes) ou recorrente (até uma data ou n vezes). dia fixo: sempre o mesmo dia do mês
export function datasDaSerie({ primeiro, freq = 'mensal', vezes = 1, ate = '', dia = null, util = 'adia', uf = '', cidade = '' }) {
  const out = []; const base = dataDe(primeiro); const d0 = dia || base.getDate();
  for (let i = 0; out.length < Math.min(Math.max(1, vezes || 1), 240); i++) {
    let x;
    if (freq === 'semanal' || freq === 'quinzenal') { const d = dataDe(primeiro); d.setDate(d.getDate() + i * (freq === 'semanal' ? 7 : 14)); x = iso(d); }
    else { const meses = freq === 'anual' ? 12 * i : freq === 'trimestral' ? 3 * i : freq === 'semestral' ? 6 * i : i; const y = base.getFullYear(), m = base.getMonth() + meses; const ult = new Date(y, m + 1, 0).getDate(); x = iso(new Date(y, m, Math.min(d0, ult))); }
    if (ate && x > ate) break;
    out.push({ original: x, venc: ajustarDiaUtil(x, util, uf, cidade) });
    if (!ate && out.length >= vezes) break;
  }
  return out;
}

// ---------------------------------------------------------------- situação e saldos
export const valorFinal = (l) => (l.status === 'pago' ? r2(l.valor_pago ?? (Number(l.valor) + Number(l.juros || 0) + Number(l.multa || 0) - Number(l.desconto || 0))) : r2(l.valor));
export function situacao(l, hoje = hojeISO()) {
  if (l.status === 'cancelado') return ['Cancelado', 'gray'];
  if (l.status === 'pago') return [l.tipo === 'receber' ? 'Recebido' : 'Pago', 'green'];
  if (l.aprovacao === 'pendente') return ['Aguardando aprovação', 'blue'];
  if (l.venc < hoje) return [l.tipo === 'receber' ? 'Atrasado' : 'Vencido', 'red'];
  if (l.venc === hoje) return ['Vence hoje', 'amber'];
  if (l.venc <= somaDias(hoje, 7)) return ['Esta semana', 'amber'];
  return ['Em aberto', ''];
}
// saldo de cada conta até uma data (saldo inicial + o que foi pago/recebido/transferido por ela)
export function saldos(contas, lancs, ate = hojeISO()) {
  const out = Object.fromEntries(contas.map((c) => [c.id, r2(c.saldo_inicial || 0)]));
  for (const l of lancs) {
    if (l.status !== 'pago' || !l.pago_em || l.pago_em > ate) continue; const v = valorFinal(l);
    if (l.tipo === 'transferencia') { if (l.conta_id in out) out[l.conta_id] = r2(out[l.conta_id] - v); if (l.conta_destino in out) out[l.conta_destino] = r2(out[l.conta_destino] + v); continue; }
    if (!(l.conta_id in out)) continue; out[l.conta_id] = r2(out[l.conta_id] + (l.tipo === 'receber' ? v : -v));
  }
  return out;
}
// contas que entram no caixa (cartão e empréstimo não são dinheiro disponível)
export const ehCaixa = (c) => ['banco', 'caixa', 'aplicacao'].includes(c.tipo);
export function saldoDisponivel(contas, lancs, ate = hojeISO()) { const s = saldos(contas, lancs, ate); return r2(contas.filter(ehCaixa).reduce((t, c) => t + (s[c.id] || 0), 0)); }

// fluxo de caixa: realizado (pago/recebido) e previsto (em aberto pelo vencimento), por dia, semana ou mês
export function fluxoDeCaixa(contas, lancs, ini, fim, grao = 'dia') {
  const hoje = hojeISO(); const caixaIds = new Set(contas.filter(ehCaixa).map((c) => c.id));
  const chave = (s) => (grao === 'mes' ? s.slice(0, 7) : grao === 'semana' ? semanaIni(s) : s);
  const B = new Map();
  const add = (k, campo, v) => { const b = B.get(k) || { k, entra: 0, sai: 0, entraPrev: 0, saiPrev: 0 }; b[campo] = r2(b[campo] + v); B.set(k, b); };
  for (const l of lancs) {
    if (l.status === 'cancelado' || l.tipo === 'transferencia') continue;
    if (l.status === 'pago') { if (!l.pago_em || l.pago_em < ini || l.pago_em > fim || (l.conta_id && !caixaIds.has(l.conta_id) && contas.length)) continue; add(chave(l.pago_em), l.tipo === 'receber' ? 'entra' : 'sai', valorFinal(l)); }
    else { const d = l.venc < hoje ? hoje : l.venc; if (d < ini || d > fim) continue; add(chave(d), l.tipo === 'receber' ? 'entraPrev' : 'saiPrev', r2(l.valor)); }
  }
  let saldo = saldoDisponivel(contas, lancs, somaDias(ini, -1));
  const linhas = [...B.values()].sort((a, b) => a.k.localeCompare(b.k)).map((b) => { saldo = r2(saldo + b.entra - b.sai + b.entraPrev - b.saiPrev); return { ...b, saldo }; });
  const negativo = linhas.find((x) => x.saldo < 0) || null;
  return { linhas, negativo, saldoIni: saldoDisponivel(contas, lancs, somaDias(ini, -1)) };
}
export const semanaIni = (s) => { const d = dataDe(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };

// ---------------------------------------------------------------- cartão de crédito: em qual fatura cai a compra
export function faturaDaCompra(dataCompra, fechaDia, vencDia) {
  const d = dataDe(dataCompra); let y = d.getFullYear(), m = d.getMonth();
  if (d.getDate() > fechaDia) m += 1; // depois do fechamento: fatura do mês seguinte
  const fecha = iso(new Date(y, m, Math.min(fechaDia, new Date(y, m + 1, 0).getDate())));
  let vy = y, vm = m; if (vencDia <= fechaDia) vm += 1; const venc = iso(new Date(vy, vm, Math.min(vencDia, new Date(vy, vm + 1, 0).getDate())));
  return { fecha, venc, ref: venc.slice(0, 7) };
}
// empréstimo pela tabela Price: parcela fixa, juros do mês sobre o saldo
export function tabelaPrice(valor, taxaMes, n) {
  const i = Number(taxaMes) / 100; const p = i ? valor * i / (1 - Math.pow(1 + i, -n)) : valor / n; let saldo = valor; const out = [];
  for (let k = 1; k <= n; k++) { const j = r2(saldo * i); const amort = r2(p - j); saldo = r2(saldo - amort); out.push({ n: k, parcela: r2(p), juros: j, amortizacao: amort, saldo: Math.max(0, saldo) }); }
  return out;
}

// ---------------------------------------------------------------- extrato do banco (OFX) e conciliação
export function lerOFX(texto) {
  const t = String(texto); const out = [];
  const tag = (b, n) => { const m = b.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i')); return m ? m[1].trim() : ''; };
  for (const b of t.split(/<STMTTRN>/i).slice(1)) {
    const bloco = b.split(/<\/STMTTRN>/i)[0]; const dt = tag(bloco, 'DTPOSTED'); const v = Number(tag(bloco, 'TRNAMT').replace(',', '.'));
    if (!/^\d{8}/.test(dt) || !isFinite(v)) continue;
    out.push({ id: tag(bloco, 'FITID') || `${dt}-${v}-${out.length}`, data: `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`, valor: r2(v), memo: tag(bloco, 'MEMO') || tag(bloco, 'NAME'), doc: tag(bloco, 'CHECKNUM') });
  }
  const banco = tag(t, 'ORG') || tag(t, 'BANKID'); const conta = tag(t, 'ACCTID');
  return { banco, conta, itens: out };
}
// casa cada linha do extrato com um lançamento: mesmo valor e data até 4 dias de diferença (já pago ou em aberto)
export function conciliar(itens, lancs, contaId) {
  const usados = new Set(lancs.filter((l) => l.ofx_id).map((l) => l.ofx_id)); const pegos = new Set();
  return itens.map((x) => {
    if (usados.has(x.id)) return { ...x, sit: 'conciliado', lanc: lancs.find((l) => l.ofx_id === x.id) };
    const tipo = x.valor >= 0 ? 'receber' : 'pagar'; const v = Math.abs(x.valor);
    const cand = lancs.filter((l) => !pegos.has(l.id) && !l.ofx_id && l.tipo === tipo && l.status !== 'cancelado' && (!contaId || !l.conta_id || l.conta_id === contaId) && Math.abs((l.status === 'pago' ? valorFinal(l) : r2(l.valor)) - v) < 0.01)
      .map((l) => ({ l, dist: Math.abs((dataDe(l.status === 'pago' ? l.pago_em || l.venc : l.venc) - dataDe(x.data)) / 864e5) })).filter((c) => c.dist <= 4).sort((a, b) => a.dist - b.dist);
    if (cand[0]) { pegos.add(cand[0].l.id); return { ...x, sit: 'sugerido', lanc: cand[0].l }; }
    return { ...x, sit: 'novo', lanc: null };
  });
}

// ---------------------------------------------------------------- DRE gerencial, DFC e indicadores
const grupoDe = (cats, nome) => cats.find((c) => c.nome === nome)?.grupo || (nome ? 'despesa' : '');
// regime: 'caixa' (pelo pagamento) ou 'competencia' (pelo mês de competência/vencimento)
export function dre(lancs, cats, meses, regime = 'competencia') {
  const mesDe = (l) => (regime === 'caixa' ? (l.status === 'pago' ? (l.pago_em || '').slice(0, 7) : '') : (l.competencia || l.venc.slice(0, 7)));
  const T = Object.fromEntries(meses.map((m) => [m, { receita: 0, imposto: 0, custo: 0, despesa: 0, financeiro: 0, socios: 0, porCat: {} }]));
  for (const l of lancs) {
    if (l.status === 'cancelado' || l.tipo === 'transferencia' || (regime === 'caixa' && l.status !== 'pago')) continue;
    const m = mesDe(l); if (!T[m]) continue; const g = grupoDe(cats, l.categoria) || (l.tipo === 'receber' ? 'receita' : 'despesa'); if (['investimento', 'financiamento'].includes(g)) continue;
    const v = (l.tipo === 'receber' ? 1 : -1) * (regime === 'caixa' ? valorFinal(l) : r2(l.valor));
    const k = g === 'receita' ? 'receita' : g === 'financeiro' ? 'financeiro' : g; T[m][k] = r2(T[m][k] + v); T[m].porCat[l.categoria || '(sem categoria)'] = r2((T[m].porCat[l.categoria || '(sem categoria)'] || 0) + v);
  }
  for (const m of meses) { const x = T[m]; x.liquida = r2(x.receita + x.imposto); x.bruto = r2(x.liquida + x.custo); x.operacional = r2(x.bruto + x.despesa); x.resultado = r2(x.operacional + x.financeiro); x.aposSocios = r2(x.resultado + x.socios); }
  return T;
}
// DFC pelo método direto: operacional, investimentos e financiamentos (inclui sócios)
export function dfc(lancs, cats, ini, fim) {
  const R = { operacional: 0, investimento: 0, financiamento: 0, linhas: {} };
  for (const l of lancs) {
    if (l.status !== 'pago' || !l.pago_em || l.pago_em < ini || l.pago_em > fim || l.tipo === 'transferencia') continue;
    const g = grupoDe(cats, l.categoria); const atv = g === 'investimento' ? 'investimento' : ['financiamento', 'socios'].includes(g) ? 'financiamento' : 'operacional';
    const v = (l.tipo === 'receber' ? 1 : -1) * valorFinal(l); R[atv] = r2(R[atv] + v); const k = atv + '|' + (l.categoria || '(sem categoria)'); R.linhas[k] = r2((R.linhas[k] || 0) + v);
  }
  R.total = r2(R.operacional + R.investimento + R.financiamento); return R;
}
export function indicadores(lancs, hoje = hojeISO()) {
  const pagos = lancs.filter((l) => l.status === 'pago' && l.pago_em);
  const prazo = (tipo) => { const l = pagos.filter((x) => x.tipo === tipo && x.criado_em); if (!l.length) return null; return Math.round(l.reduce((t, x) => t + Math.max(0, (dataDe(x.pago_em) - dataDe(x.criado_em.slice(0, 10))) / 864e5), 0) / l.length); };
  const rec = lancs.filter((l) => l.tipo === 'receber' && l.status !== 'cancelado'); const atr = rec.filter((l) => l.status === 'aberto' && l.venc < hoje);
  const atrasoMedio = (tipo) => { const l = pagos.filter((x) => x.tipo === tipo); if (!l.length) return null; return Math.round(l.reduce((t, x) => t + (dataDe(x.pago_em) - dataDe(x.venc)) / 864e5, 0) / l.length); };
  return { pmp: prazo('pagar'), pmr: prazo('receber'), atrasoPagar: atrasoMedio('pagar'), atrasoReceber: atrasoMedio('receber'), inadimplencia: rec.length ? r2(atr.reduce((t, l) => t + Number(l.valor), 0)) : 0, inadPct: rec.length ? r2(atr.reduce((t, l) => t + Number(l.valor), 0) / Math.max(0.01, rec.reduce((t, l) => t + Number(l.valor), 0)) * 100) : 0, atrasados: atr.length };
}

// ---------------------------------------------------------------- exportação para a contabilidade (Domínio: importação de lançamentos)
// CSV com data, conta débito, conta crédito, valor e histórico (as contas vêm do cadastro: categoria → conta contábil; banco/caixa → conta contábil)
export function exportarContabil(lancs, cats, contas, ini, fim) {
  const ctaCat = Object.fromEntries(cats.map((c) => [c.nome, c.conta || ''])); const ctaBanco = Object.fromEntries(contas.map((c) => [c.id, c.dados?.contaContabil || '']));
  const linhas = [['Data', 'Conta débito', 'Conta crédito', 'Valor', 'Histórico']]; const faltam = new Set();
  for (const l of lancs.filter((x) => x.status === 'pago' && x.pago_em >= ini && x.pago_em <= fim).sort((a, b) => a.pago_em.localeCompare(b.pago_em))) {
    const v = valorFinal(l).toFixed(2).replace('.', ','); const hist = `${l.descricao}${l.parceiro ? ' - ' + l.parceiro : ''}`.replace(/;/g, ',').slice(0, 200);
    let deb, cred;
    if (l.tipo === 'transferencia') { deb = ctaBanco[l.conta_destino]; cred = ctaBanco[l.conta_id]; }
    else if (l.tipo === 'pagar') { deb = ctaCat[l.categoria]; cred = ctaBanco[l.conta_id]; }
    else { deb = ctaBanco[l.conta_id]; cred = ctaCat[l.categoria]; }
    if (!deb) faltam.add(l.tipo === 'receber' ? 'conta contábil do banco' : `categoria ${l.categoria || '(sem categoria)'}`); if (!cred) faltam.add(l.tipo === 'pagar' ? 'conta contábil do banco' : `categoria ${l.categoria || '(sem categoria)'}`);
    linhas.push([dmy(l.pago_em), deb || '', cred || '', v, hist]);
  }
  return { csv: linhas.map((x) => x.join(';')).join('\r\n'), n: linhas.length - 1, faltam: [...faltam] };
}
// importar planilha (CSV ou colunas do Excel): data, descrição, valor (+ entrada / − saída), categoria, parceiro
export function lerPlanilhaFin(linhas) {
  const out = []; const num = (v) => Number(String(v ?? '').replace(/[R$\s.]/g, '').replace(',', '.'));
  const dt = (v) => { const s = String(v ?? '').trim(); let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (m) return `${m[3]}-${m[2]}-${m[1]}`; m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; if (typeof v === 'number' && v > 30000) return iso(new Date(Math.round((v - 25569) * 864e5) + 12 * 3600e3)); return ''; };
  for (const l of linhas) { const d = dt(l[0]); const v = typeof l[2] === 'number' ? l[2] : num(l[2]); if (!d || !isFinite(v) || !v || !String(l[1] || '').trim()) continue; out.push({ venc: d, descricao: String(l[1]).trim().slice(0, 160), valor: Math.abs(r2(v)), tipo: v < 0 ? 'pagar' : 'receber', categoria: String(l[3] || '').trim().slice(0, 80), parceiro: String(l[4] || '').trim().slice(0, 160) }); }
  return out;
}
