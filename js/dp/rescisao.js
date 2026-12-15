// apura. — Cálculo da rescisão (para conferência). Tabelas de 2026.
// Base: CLT arts. 477 a 487, 129 a 146, 484-A, 479; Lei 4.090/62 (13º); Lei 12.506/2011 (aviso proporcional);
// Lei 8.036/90 (FGTS); Lei 7.713/88 art. 6º, V; Lei 15.270/2025 (redução do IRRF).
import { addDias, anosCompletos, diasEntre, avos13, dataBr } from './datas.js';
import { periodosFerias } from './ferias.js';

export const TABELAS_2026 = {
  salarioMinimo: 1621.0,
  inss: [[1621.0, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]], // progressiva; teto 8.475,55
  irrf: [[2428.8, 0, 0], [2826.65, 0.075, 182.16], [3751.05, 0.15, 394.16], [4664.68, 0.225, 675.49], [Infinity, 0.275, 908.73]],
  dependente: 189.59, simplificado: 607.2,
  // Lei 15.270/2025: até R$ 5.000 o imposto zera (redução de até R$ 312,89); de 5.000,01 a 7.350, redução = 978,62 − 0,133145 × rendimentos
  reducao: { ate: 5000, max: 312.89, limite: 7350, a: 978.62, b: 0.133145 },
};
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

export function inss(base, T = TABELAS_2026) {
  let ant = 0; let v = 0;
  for (const [lim, al] of T.inss) { if (base <= ant) break; v += (Math.min(base, lim) - ant) * al; ant = lim; }
  return r2(v);
}
export function irrf(rendimentos, inssDesc, dependentes = 0, T = TABELAS_2026) {
  if (rendimentos <= 0) return { base: 0, imposto: 0, reducao: 0, valor: 0, simplificado: false };
  const legal = inssDesc + dependentes * T.dependente;
  const simplificado = T.simplificado > legal;
  const base = Math.max(0, rendimentos - (simplificado ? T.simplificado : legal));
  const [, al, ded] = T.irrf.find(([lim]) => base <= lim);
  const imposto = Math.max(0, r2(base * al - ded));
  const R = T.reducao;
  const reducao = rendimentos <= R.ate ? Math.min(imposto, R.max) : rendimentos <= R.limite ? Math.min(imposto, Math.max(0, r2(R.a - R.b * rendimentos))) : 0;
  return { base: r2(base), imposto, reducao: r2(reducao), valor: r2(imposto - reducao), simplificado };
}

export const TIPOS = {
  sem_justa: { nome: 'Dispensa sem justa causa', base: 'CLT, art. 477; Lei 8.036/90, art. 18, § 1º', aviso: 'proporcional', multa: 0.4, f13: true, fProp: true, saque: 'Saque de 100% do FGTS', seguro: true },
  indireta: { nome: 'Rescisão indireta', base: 'CLT, art. 483', aviso: 'proporcional', multa: 0.4, f13: true, fProp: true, saque: 'Saque de 100% do FGTS', seguro: true },
  acordo: { nome: 'Acordo entre as partes', base: 'CLT, art. 484-A', aviso: 'metade', multa: 0.2, f13: true, fProp: true, saque: 'Saque de até 80% do FGTS', seguro: false },
  pedido: { nome: 'Pedido de demissão', base: 'CLT, art. 487', aviso: 'empregado', multa: 0, f13: true, fProp: true, saque: 'Sem saque do FGTS', seguro: false },
  justa: { nome: 'Justa causa', base: 'CLT, art. 482', aviso: 'nenhum', multa: 0, f13: false, fProp: false, saque: 'Sem saque do FGTS', seguro: false },
  exp_fim: { nome: 'Término do contrato de experiência', base: 'CLT, arts. 443 e 445', aviso: 'nenhum', multa: 0, f13: true, fProp: true, saque: 'Saque de 100% do FGTS', seguro: false },
  exp_antecipada: { nome: 'Rescisão antecipada da experiência (pelo empregador)', base: 'CLT, art. 479', aviso: 'nenhum', multa: 0.4, f13: true, fProp: true, saque: 'Saque de 100% do FGTS', seguro: false },
};

/**
 * e: { tipo, admissao, saida (último dia do contrato / data da comunicação), avisoModo: 'indenizado'|'trabalhado'|'nao_cumprido'|'dispensado',
 *      salario, variaveis, dependentes, saldoFgts, adiantamento13, fimExperiencia, ferias: [...], faltas: {...} }
 */
export function calcularRescisao(e, T = TABELAS_2026) {
  const t = TIPOS[e.tipo]; if (!t) throw new Error('Escolha o tipo de rescisão.');
  if (!e.admissao || !e.saida) throw new Error('Informe a admissão e a data de saída.');
  if (e.saida < e.admissao) throw new Error('A data de saída é anterior à admissão.');
  const sal = Number(e.salario || 0); if (!(sal > 0)) throw new Error('Informe o salário.');
  const rem = sal + Number(e.variaveis || 0); // remuneração (salário + média das variáveis)
  const dia = rem / 30;
  const avisos = []; const verbas = []; const desc = [];
  const add = (l, rotulo, ref, valor, base, inc = {}) => { if (valor > 0.004) l.push({ rotulo, ref, valor: r2(valor), base, ...inc }); };

  // ---- aviso prévio (Lei 12.506/2011: 30 dias + 3 por ano completo, até 90 — proporcional só em favor do empregado)
  const anos = anosCompletos(e.admissao, e.saida);
  const diasAviso = t.aviso === 'proporcional' || t.aviso === 'metade' ? Math.min(90, 30 + 3 * anos) : t.aviso === 'empregado' ? 30 : 0;
  let diasIndenizados = 0;
  if (t.aviso === 'proporcional') diasIndenizados = e.avisoModo === 'trabalhado' ? Math.max(0, diasAviso - 30) : e.avisoModo === 'dispensado' ? 0 : diasAviso;
  if (t.aviso === 'metade') diasIndenizados = e.avisoModo === 'trabalhado' ? 0 : Math.floor(diasAviso / 2);
  // a projeção do aviso indenizado conta para 13º e férias (CLT, art. 487, § 1º)
  const projetada = diasIndenizados ? addDias(e.saida, diasIndenizados) : e.saida;

  // ---- saldo de salário (dias do mês da saída; mês comercial de 30 dias)
  const diasSaldo = Math.min(30, Number(e.saida.slice(8, 10)));
  add(verbas, 'Saldo de salário', `${diasSaldo} dia(s)`, (sal / 30) * diasSaldo, 'CLT, art. 462 (dias trabalhados no mês)', { inss: 'mensal', ir: 'mensal', fgts: true });

  // ---- aviso prévio indenizado
  if (diasIndenizados) add(verbas, t.aviso === 'metade' ? 'Aviso prévio indenizado (metade)' : 'Aviso prévio indenizado', `${diasIndenizados} dia(s)`, dia * diasIndenizados,
    t.aviso === 'metade' ? 'CLT, art. 484-A, I, "a"' : `CLT, art. 487, § 1º; Lei 12.506/2011 (${anos} ano(s) completo(s): ${diasAviso} dias)`, { ir: 'isento', fgts: true });
  if (t.aviso === 'empregado' && e.avisoModo === 'nao_cumprido') add(desc, 'Aviso prévio não cumprido pelo empregado', '30 dias', sal, 'CLT, art. 487, § 2º');

  // ---- indenização da experiência antecipada (art. 479: metade da remuneração dos dias que faltavam)
  if (e.tipo === 'exp_antecipada') {
    if (!e.fimExperiencia || e.fimExperiencia <= e.saida) avisos.push('Informe a data prevista para o fim da experiência para calcular a indenização do art. 479.');
    else { const rest = diasEntre(e.saida, e.fimExperiencia); add(verbas, 'Indenização do art. 479 (metade dos dias restantes)', `${rest} dia(s) ÷ 2`, (dia * rest) / 2, 'CLT, art. 479', { ir: 'isento' }); }
  }

  // ---- 13º proporcional (Lei 4.090/62; não é devido na justa causa)
  if (t.f13) {
    const ano = Number(e.saida.slice(0, 4)); const anoP = Number(projetada.slice(0, 4));
    const fimAno = `${ano}-12-31`;
    const a1 = avos13(e.admissao, projetada < fimAno ? projetada : fimAno, ano);
    const a2 = anoP > ano ? avos13(e.admissao, projetada, anoP) : 0;
    const avosSem = avos13(e.admissao, e.saida, ano);
    add(verbas, '13º salário proporcional', `${avosSem}/12`, (rem / 12) * avosSem, 'Lei 4.090/62, art. 3º', { inss: '13', ir: '13', fgts: true });
    const extra = a1 - avosSem + a2;
    if (extra > 0) add(verbas, '13º salário sobre o aviso indenizado', `${extra}/12`, (rem / 12) * extra, 'CLT, art. 487, § 1º (projeção do aviso)', { inss: '13', ir: '13', fgts: true });
    if (Number(e.adiantamento13 || 0) > 0) add(desc, 'Adiantamento do 13º já pago', '', Number(e.adiantamento13), 'Lei 4.749/65');
  }

  // ---- férias: vencidas (sempre devidas) e proporcionais (exceto justa causa)
  const per = periodosFerias({ admissao: e.admissao, ferias: e.ferias || [], dados: { faltas: e.faltas || {} } }, projetada);
  for (const p of per.filter((x) => x.completo && x.saldo > 0)) {
    const dobro = p.concFim < e.saida; // concedidas fora do prazo (art. 137)
    const v = dia * p.saldo;
    add(verbas, `Férias vencidas ${dataBr(p.aqIni)} a ${dataBr(p.aqFim)}${dobro ? ' (em dobro)' : ''}`, `${p.saldo} dia(s)`, dobro ? v * 2 : v, dobro ? 'CLT, arts. 137 e 146' : 'CLT, art. 146', { ir: 'isento' });
    add(verbas, `1/3 sobre férias vencidas${dobro ? ' (em dobro)' : ''}`, '', (dobro ? v * 2 : v) / 3, 'Constituição, art. 7º, XVII', { ir: 'isento' });
  }
  const atual = per.find((x) => !x.completo);
  if (t.fProp && atual && atual.avos > 0) {
    const fator = (30 - Math.min(30, atual.gozados)) / 30; // desconta dias já gozados por antecipação
    const v = (rem / 12) * atual.avos * fator;
    add(verbas, 'Férias proporcionais', `${atual.avos}/12`, v, t.aviso === 'empregado' ? 'CLT, art. 146, parágrafo único; Súmula 261 do TST' : 'CLT, art. 146, parágrafo único', { ir: 'isento' });
    add(verbas, '1/3 sobre férias proporcionais', '', v / 3, 'Constituição, art. 7º, XVII', { ir: 'isento' });
  } else if (!t.fProp && atual?.avos) avisos.push('Justa causa: férias proporcionais não são devidas (Súmula 171 do TST).');

  // ---- INSS (mensal e 13º separados) e IRRF (mensal e 13º separados; férias indenizadas e aviso indenizado isentos)
  const soma = (f) => r2(verbas.filter(f).reduce((s, x) => s + x.valor, 0));
  const bMensal = soma((x) => x.inss === 'mensal'); const b13 = soma((x) => x.inss === '13');
  const inM = inss(bMensal, T); const in13 = inss(b13, T);
  add(desc, 'INSS sobre o saldo de salário', `base ${fmt(bMensal)}`, inM, 'Lei 8.212/91, art. 20 (tabela progressiva 2026)');
  add(desc, 'INSS sobre o 13º salário', `base ${fmt(b13)}`, in13, 'Lei 8.212/91, art. 28, § 7º');
  const deps = Number(e.dependentes || 0);
  const irM = irrf(soma((x) => x.ir === 'mensal'), inM, deps, T);
  const ir13 = irrf(soma((x) => x.ir === '13'), in13, deps, T);
  add(desc, 'IRRF sobre o saldo de salário', `base ${fmt(irM.base)}${irM.reducao ? ` · redução ${fmt(irM.reducao)}` : ''}`, irM.valor, 'Lei 7.713/88; Lei 15.270/2025 (redução)');
  add(desc, 'IRRF sobre o 13º salário', `base ${fmt(ir13.base)}${ir13.reducao ? ` · redução ${fmt(ir13.reducao)}` : ''}`, ir13.valor, 'Lei 7.713/88, art. 16; Lei 15.270/2025');

  // ---- FGTS do mês da rescisão (8%) e multa (Lei 8.036/90, arts. 15 e 18; Súmula 305 do TST para o aviso indenizado)
  const baseFgts = soma((x) => x.fgts);
  const depMes = r2(baseFgts * 0.08);
  const saldo = Number(e.saldoFgts || 0);
  const multa = t.multa ? r2((saldo + depMes) * t.multa) : 0;
  if (t.multa && !saldo) avisos.push('Informe o saldo do FGTS (extrato do FGTS Digital) para calcular a multa corretamente. Sem ele, a multa considera só o depósito deste mês.');

  // ---- prazos
  const fimContrato = e.avisoModo === 'trabalhado' || t.aviso === 'nenhum' ? e.saida : e.saida;
  const prazoPg = addDias(fimContrato, 10);
  const prazos = [
    { rotulo: 'Pagar as verbas e entregar os documentos', data: prazoPg, base: 'CLT, art. 477, § 6º (10 dias corridos do término do contrato). Atraso: multa de um salário (art. 477, § 8º).' },
    { rotulo: 'Recolher o FGTS rescisório e a multa (FGTS Digital)', data: prazoPg, base: 'Lei 8.036/90, art. 18' },
    { rotulo: 'Enviar o desligamento ao eSocial (S-2299)', data: addDias(e.saida, 10), base: 'Manual do eSocial: até o 10º dia seguinte ao desligamento' },
  ];
  if (diasIndenizados) prazos.push({ rotulo: 'Data de saída projetada (anotar na CTPS digital)', data: projetada, base: 'OJ 82 da SDI-1 do TST' });

  const proventos = r2(verbas.reduce((s, x) => s + x.valor, 0)); const descontos = r2(desc.reduce((s, x) => s + x.valor, 0));
  return {
    tipo: e.tipo, tipoNome: t.nome, baseTipo: t.base, anos, diasAviso, diasIndenizados, projetada, verbas, descontos: desc,
    totais: { proventos, descontos, liquido: r2(proventos - descontos) },
    fgts: { base: baseFgts, deposito: depMes, saldoInformado: saldo, multaPct: t.multa, multa, saque: t.saque }, seguro: t.seguro,
    prazos, avisos, tabelas: '2026 (salário mínimo R$ 1.621,00; teto do INSS R$ 8.475,55)',
  };
}
const fmt = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
