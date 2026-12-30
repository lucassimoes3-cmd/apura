// apura. — Férias: períodos aquisitivo e concessivo, saldo e alertas (CLT arts. 129 a 145)
import { addDias, addAnos, diasEntre, hojeIso, avosDesde } from './datas.js';

// CLT art. 130: dias de férias conforme as faltas injustificadas no período aquisitivo
export function diasDireito(faltas = 0) {
  if (faltas <= 5) return 30; if (faltas <= 14) return 24; if (faltas <= 23) return 18; if (faltas <= 32) return 12; return 0;
}
/**
 * Períodos de férias do funcionário até a data de referência (hoje, ou a demissão).
 * f: { admissao, ferias: [{ini, dias, abono, periodo}], dados: { faltas: {n: qtd} } }
 */
export function periodosFerias(f, ref = hojeIso()) {
  if (!f?.admissao) return [];
  const fim = f.demissao && f.demissao < ref ? f.demissao : ref;
  const per = [];
  for (let n = 0; addAnos(f.admissao, n) <= fim; n++) {
    const aqIni = addAnos(f.admissao, n); const aqFim = addDias(addAnos(f.admissao, n + 1), -1);
    const concFim = addDias(addAnos(f.admissao, n + 2), -1);
    const faltas = Number(f.dados?.faltas?.[n] || 0);
    const completo = aqFim <= fim;
    per.push({ n, aqIni, aqFim, concFim, faltas, completo, direito: completo ? diasDireito(faltas) : 0, avos: completo ? 12 : avosDesde(aqIni, fim), gozados: 0, gozos: [] });
  }
  // férias registradas: no período informado ou no mais antigo com saldo
  const gozos = [...(f.ferias || [])].sort((a, b) => String(a.ini).localeCompare(String(b.ini)));
  for (const g of gozos) {
    const usa = Number(g.dias || 0) + Number(g.abono || 0);
    let p = per.find((x) => x.n === g.periodo);
    if (!p) p = per.find((x) => x.completo && x.gozados < x.direito) || per.find((x) => x.gozados < (x.completo ? x.direito : 30));
    if (!p) continue;
    p.gozados += usa; p.gozos.push(g);
  }
  for (const p of per) {
    p.saldo = Math.max(0, (p.completo ? p.direito : 30) - p.gozados);
    if (!p.completo) { p.status = 'aquisicao'; continue; }
    if (!p.saldo) { p.status = 'gozadas'; continue; }
    // para não pagar em dobro, as férias precisam terminar dentro do período concessivo (art. 134 e 137)
    p.limiteInicio = addDias(p.concFim, -(p.saldo - 1));
    const d = diasEntre(ref, p.limiteInicio);
    p.diasLimite = d;
    p.status = p.concFim < ref ? 'vencida' : d < 0 ? 'vencida' : d <= 30 ? 'vence30' : d <= 60 ? 'vence60' : 'aberta';
  }
  // histórico não informado: período antigo sem nenhum gozo registrado antes do primeiro lançamento no apura.
  // não é "vencida" (o DP pode ter pago fora do apura.); vira vencida só quando o histórico é marcado como completo
  if (!f.dados?.feriasHistoricoCompleto) {
    const primeiro = gozos[0]?.ini || null;
    for (const p of per) if (p.status === 'vencida' && !p.gozos.length && (!primeiro || p.concFim < primeiro)) p.status = 'semhist';
  }
  return per;
}
export const STATUS_FERIAS = {
  vencida: ['Vencida · pagar em dobro', 'red', 1], vence30: ['Iniciar em até 30 dias', 'red', 2], vence60: ['Iniciar em até 60 dias', 'amber', 3],
  aberta: ['No prazo', 'blue', 4], semhist: ['Histórico não informado', 'gray', 4.5], aquisicao: ['Em aquisição', 'gray', 5], gozadas: ['Gozadas', 'green', 6],
};
// a situação mais urgente do funcionário
export function situacaoFerias(f, ref) {
  const per = periodosFerias(f, ref).filter((p) => p.status !== 'gozadas' && p.status !== 'aquisicao');
  if (!per.length) { const atual = periodosFerias(f, ref).find((p) => p.status === 'aquisicao'); return { status: 'aquisicao', periodo: atual || null }; }
  per.sort((a, b) => STATUS_FERIAS[a.status][2] - STATUS_FERIAS[b.status][2] || String(a.limiteInicio).localeCompare(String(b.limiteInicio)));
  return { status: per[0].status, periodo: per[0] };
}
