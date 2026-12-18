// apura. — regras do painel: guias únicas, atividades recorrentes e itens da agenda (sem tela)
import { compSoma, diasAte } from './ui.js';

const pad = (n) => String(n).padStart(2, '0');
export const chaveGuia = (g) => `${g.empresa_id}|${g.modulo}|${g.competencia}|${g.receita}|${g.numero || ''}`;
// uma guia por empresa + módulo + competência + receita + número (a mais recente vale)
export function unicasGuias(guias) {
  const m = new Map();
  for (const g of [...guias].sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')))) m.set(chaveGuia(g), g);
  return [...m.values()];
}
export function guiasRepetidas(guias) {
  const fica = new Set(unicasGuias(guias.filter((g) => g.modulo === 'fronteira')).map((g) => g.id));
  return guias.filter((g) => g.modulo === 'fronteira' && !fica.has(g.id));
}

// ---------------------------------------------------------------- atividades
// data em dia útil (sábado e domingo; feriados não são considerados)
export function ajustarDiaUtil(iso, modo) {
  if (!iso || modo === 'manter') return iso;
  const [a, m, d] = iso.split('-').map(Number); const dt = new Date(a, m - 1, d);
  while (dt.getDay() === 0 || dt.getDay() === 6) dt.setDate(dt.getDate() + (modo === 'postergar' ? 1 : -1));
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
// vencimento da atividade numa competência 'AAAA-MM' (ou null se não houver ocorrência nela)
export function vencimentoAtividade(a, comp) {
  if (a.repete === 'unica') {
    if (!a.data_unica) return null;
    return compDaUnica(a) === comp ? ajustarDiaUtil(a.data_unica, a.dia_util) : null;
  }
  if (!a.dia) return null;
  const alvo = compSoma(comp, a.mes_offset ?? 1); const [y, mm] = alvo.split('-').map(Number);
  const ult = new Date(y, mm, 0).getDate();
  return ajustarDiaUtil(`${y}-${pad(mm)}-${pad(Math.min(a.dia, ult))}`, a.dia_util);
}
export const compDaUnica = (a) => (a.data_unica ? compSoma(a.data_unica.slice(0, 7), -(a.mes_offset ?? 1)) : null);
// a quais empresas a atividade se aplica (lista vazia = atividade sem empresa)
export function empresasDaAtividade(a, empresas) {
  const al = a.alcance || {}; const t = al.tipo || 'uma';
  if (t === 'nenhuma') return [null];
  const doEsc = empresas.filter((e) => (e.meuEscritorio || null) === (a.escritorio_id || null));
  if (t === 'todas') return doEsc;
  if (t === 'regime') return doEsc.filter((e) => (al.regimes || []).includes(e.regime));
  return empresas.filter((e) => (al.empresas || []).includes(e.id));
}
// ocorrências das atividades nas competências pedidas
export function ocorrencias(atividades, empresas, comps, feitas) {
  const out = [];
  for (const a of atividades.filter((x) => x.ativo !== false)) {
    const emps = empresasDaAtividade(a, empresas);
    for (const comp of comps) {
      const venc = vencimentoAtividade(a, comp); if (!venc) continue;
      // só a partir do cadastro: não cria atrasos de meses anteriores à atividade
      if (a.criado_em && venc < String(a.criado_em).slice(0, 10) && !feitas.some((x) => x.atividade_id === a.id && x.competencia.slice(0, 7) === comp)) continue;
      for (const e of emps) {
        const f = feitas.find((x) => x.atividade_id === a.id && (x.empresa_id || null) === (e?.id || null) && x.competencia.slice(0, 7) === comp);
        // nem antes do cadastro da empresa: empresa nova não herda atrasos de meses em que ainda não estava no apura. (o que já foi feito continua)
        if (!f && e?.criado_em && venc < String(e.criado_em).slice(0, 10)) continue;
        out.push({ tipo: 'atividade', id: `a|${a.id}|${e?.id || ''}|${comp}`, a, emp: e, comp, venc, feita: f || null });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- itens da agenda (guias + atividades + notas guardadas)
const fmtV = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// quanto vai ser pago de fato numa guia do Fronteira: o cobrado menos o que foi (ou deve ser) retirado na revisão
// sem resposta: cobrado − contestável; deferida / em parte: cobrado − valor reconhecido; indeferida: o cobrado
export function aPagarGuia(g) {
  const cob = Number(g.valor_cobrado || 0);
  if (g.modulo !== 'fronteira' || !(cob > 0)) return Number(g.valor_calculado || 0);
  const rv = g.dados?.revisao;
  const tira = rv && rv.status !== 'enviada' && rv.valor_final != null ? Number(rv.valor_final) : Number(g.valor_contestavel || 0);
  return Math.round((cob - tira) * 100) / 100;
}
export function itensDeGuias(guias, empresas) {
  const out = [];
  for (const g of guias) {
    const emp = empresas.find((e) => e.id === g.empresa_id); if (!emp) continue;
    const comp = String(g.competencia).slice(0, 7);
    const base = { tipo: 'guia', id: 'g|' + g.id, g, emp, comp, venc: g.vencimento || null };
    if (g.semFatura) out.push({ ...base, titulo: `Guia ${g.receita} sem fatura`, sub2: 'sem fatura no apura', valor: Number(g.valor_cobrado || g.valor_calculado || 0), acao: 'orfa' });
    else if (g.modulo === 'fronteira' && !(Number(g.valor_cobrado) > 0)) out.push({ ...base, titulo: `Pagar guia ${g.receita}`, sub2: 'cálculo manual', valor: Number(g.valor_calculado || 0), feita: g.dados?.pago ? { status: 'paga' } : null, acao: 'pagar' });
    else if (g.modulo === 'piscofins' || g.modulo === 'contrib') out.push({ ...base, titulo: `Pagar DARF ${g.receita_descricao ? g.receita_descricao.replace(/^DARF\s*/, '') : g.receita}`, valor: Number(g.valor_calculado || 0), feita: g.status === 'concluida' ? { status: 'paga' } : null, acao: 'pagar' });
    else if (g.modulo === 'nfse') out.push({ ...base, titulo: g.receita_descricao || g.receita, valor: Number(g.valor_calculado || 0), feita: g.status === 'concluida' ? { status: 'paga' } : null, acao: 'pagar' });
    else if (g.status === 'contestada') out.push({ ...base, venc: null, titulo: `Revisão enviada · receita ${g.receita}`, valor: Number(g.dados?.revisao?.valor ?? g.valor_contestavel ?? 0), aguardando: true, desde: g.dados?.revisao?.enviada_em, acao: 'fatura' });
    else if (Number(g.valor_contestavel) > 0.05 && g.status === 'aberta') out.push({ ...base, titulo: `Contestar fatura ${g.receita}`, valor: Number(g.valor_contestavel), feita: null, acao: 'fatura' });
    else out.push({ ...base, titulo: `Guia ${g.receita} sem divergência`, valor: aPagarGuia(g), feita: g.status === 'concluida' && !g.vencimento ? { status: 'ok' } : null, info: true, acao: 'fatura' });
  }
  return out;
}
export function itensDeAtividades(ocs) {
  return ocs.map((o) => ({ ...o, titulo: o.a.titulo, sub2: o.feita?.comentario || undefined, valor: null, acao: 'atividade' }));
}
export function itensDeTransferidas(transf, empresas) {
  return transf.map((t) => ({ tipo: 'sped', id: 't|' + t.id, t, emp: empresas.find((e) => e.id === t.empresa_id), comp: String(t.competencia_destino).slice(0, 7), venc: null,
    titulo: `Nota ${t.numero} guardada para este SPED`, sub2: t.emitente, valor: Number(t.valor || 0), acao: 'sped' })).filter((x) => x.emp);
}
// urgência de um item pendente
export function urgencia(it) {
  if (it.feita) return { k: 'ok', nome: 'Concluída', cor: 'green', ordem: 900 };
  if (it.aguardando) return { k: 'aguardando', nome: 'Aguardando SEFAZ', cor: 'blue', ordem: 700 };
  if (!it.venc) return { k: 'semdata', nome: 'A fazer', cor: 'amber', ordem: 600 };
  const d = diasAte(it.venc); it.dias = d;
  if (d < 0) return { k: 'atrasada', nome: it.tipo === 'guia' && it.g?.modulo === 'fronteira' ? 'Prazo encerrado' : `Atrasada ${-d} dia${d === -1 ? '' : 's'}`, cor: it.tipo === 'guia' && it.g?.modulo === 'fronteira' ? 'gray' : 'red', ordem: it.tipo === 'guia' && it.g?.modulo === 'fronteira' ? 800 : d };
  if (d === 0) return { k: 'hoje', nome: 'Vence hoje', cor: 'red', ordem: 100 };
  if (d <= 3) return { k: 'breve', nome: `Vence em ${d} dia${d === 1 ? '' : 's'}`, cor: 'red', ordem: 100 + d };
  if (d <= 7 || (it.tipo === 'atividade' && d <= (it.a?.antecedencia ?? 3))) return { k: 'semana', nome: `Em ${d} dias`, cor: 'amber', ordem: 200 + d };
  return { k: 'prox', nome: `Em ${d} dias`, cor: 'blue', ordem: 300 + d };
}
export const pendente = (it) => !it.feita && !it.info;
export const ordenar = (l) => l.map((it) => ({ it, u: urgencia(it) })).sort((a, b) => a.u.ordem - b.u.ordem || String(a.it.venc || '').localeCompare(String(b.it.venc || ''))).map((x) => Object.assign(x.it, { u: x.u }));
export { fmtV };
