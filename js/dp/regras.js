// apura. — DP · Motor de regras do ponto por níveis e vigência.
// Cada regra tem tipo, parâmetros, a quem se aplica, início e fim de vigência, base (lei, CCT, ACT ou acordo interno),
// rubrica, situação, autor e data. Para cada funcionário e cada dia vale a regra vigente mais específica:
// funcionário > cargo ou setor > loja > empresa > grupo > padrão do apura.

export const NIVEIS = [
  ['grupo', 'Grupo', 1], ['empresa', 'Empresa', 2], ['loja', 'Loja (departamento do cartão)', 3],
  ['cargo', 'Cargo (função do cartão)', 4], ['setor', 'Setor (departamento do cartão)', 4], ['funcionario', 'Funcionário', 5],
];
const PESO = Object.fromEntries(NIVEIS.map(([k, , p]) => [k, p]));
export const nomeNivel = (k) => (NIVEIS.find((n) => n[0] === k) || [k, k])[1];
export const BASES = [['lei', 'Lei'], ['cct', 'Convenção coletiva (CCT)'], ['act', 'Acordo coletivo (ACT)'], ['interno', 'Acordo interno']];
export const nomeBase = (k) => (BASES.find((b) => b[0] === k) || [k, k])[1];

// tipos de regra e os parâmetros de cada um: [chave, rótulo, tipo do campo, padrão, opções]
export const TIPOS = {
  periodo: { nome: 'Período do ponto', campos: [['diaIni', 'Dia inicial', 'num', 21], ['diaFim', 'Dia final', 'num', 20]] },
  jornada: { nome: 'Jornada e escala', campos: [['horasSemana', 'Horas por semana', 'num', 44], ['folgas', 'Folgas por semana', 'num', 1], ['horario', 'Horário', 'txt', '']] },
  he: { nome: 'Hora extra', campos: [['semHE', 'Sem hora extra (as rubricas de HE saem zeradas)', 'bool', false], ['soSaldo', 'HE 50% só com saldo positivo', 'bool', true], ['he100Negativo', 'HE 100% paga mesmo com saldo negativo', 'bool', true]] },
  domingo: { nome: 'Domingo trabalhado', campos: [['publico', 'Para', 'sel', 'todos', [['todos', 'Todos'], ['mulher', 'Mulheres'], ['homem', 'Homens']]],
    ['modo', 'Regra', 'sel', 'pares', [['pares', 'A cada 2 domingos seguidos (paga o 2º e o 4º)'], ['quatro', 'Só com 4 domingos seguidos'], ['nao', 'Não paga domingos']]], ['valor', 'Valor (R$)', 'moeda', 70]] },
  feriado: { nome: 'Feriado trabalhado', campos: [['modo', 'Como paga', 'sel', 'fixo', [['fixo', 'Valor fixo por feriado (horas normais ficam normais)'], ['cem', 'Dia inteiro a 100%, sem o valor fixo'], ['nao', 'Não paga valor de feriado']]], ['valor', 'Valor (R$)', 'moeda', 70]] },
  noturno: { nome: 'Adicional noturno', campos: [['ini', 'Início', 'txt', '22:00'], ['fim', 'Fim', 'txt', '05:00'], ['pct', 'Percentual', 'num', 20], ['reduzida', 'Hora reduzida (52min30s)', 'bool', true]] },
  faltas: { nome: 'Faltas e DSR', campos: [['dsr', 'Desconta o DSR da semana com falta', 'bool', true], ['rubFalta', 'Rubrica da falta', 'txt', '8792'], ['rubDsr', 'Rubrica do DSR', 'txt', '8794'], ['abonam', 'Ocorrências que abonam', 'txt', 'ATESTADO, DECLARAÇÃO, ABONO']] },
  auditoria: { nome: 'Auditoria', campos: [['tolIntervalo', 'Tolerância do intervalo (minutos)', 'num', 0]] },
  exportacao: { nome: 'Exportação para a folha', campos: [['excluir', 'Não vai para o arquivo da folha (ex.: intermitente)', 'bool', true]] },
};
export const nomeTipo = (k) => TIPOS[k]?.nome || k;
export const padraoDoTipo = (tipo) => Object.fromEntries((TIPOS[tipo]?.campos || []).map(([k, , , p]) => [k, p]));

const semAc = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const contem = (lista, texto) => { const t = semAc(texto); return String(lista || '').split(/[,;\n]/).map(semAc).filter(Boolean).some((x) => t.includes(x)); };
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (i) => (i ? `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}` : '');

// a regra vale para esta pessoa? (alvo e, no domingo, o público)
export function seAplica(r, p) {
  const a = r.alvo || { nivel: 'empresa' };
  if (a.nivel === 'loja' || a.nivel === 'setor') { if (!contem(a.valor, p.depto)) return false; }
  else if (a.nivel === 'cargo') { if (!contem(a.valor, p.funcao)) return false; }
  else if (a.nivel === 'funcionario') { if (!String(a.valor || '').split('|').includes(p.fk)) return false; }
  if (r.tipo === 'domingo') { const pub = r.params?.publico || 'todos'; if (pub === 'mulher' && p.sexo !== 'F') return false; if (pub === 'homem' && p.sexo !== 'M') return false; }
  return true;
}
// 'ativa' vale; 'simulacao' só vale na simulação; 'inativa' nunca
export const vigente = (r, data, simular = false) => (r.situacao === 'ativa' || !r.situacao || (simular && r.situacao === 'simulacao')) && (!r.ini || r.ini <= data) && (!r.fim || data <= r.fim);
// a regra vigente mais específica do tipo, para a pessoa, na data
export function regraDe(regras, tipo, p, data, simular = false) {
  const c = (regras || []).filter((r) => r.tipo === tipo && vigente(r, data, simular) && seAplica(r, p));
  if (!c.length) return null;
  c.sort((a, b) => (PESO[b.alvo?.nivel || 'empresa'] - PESO[a.alvo?.nivel || 'empresa']) || String(b.ini || '').localeCompare(String(a.ini || '')) || String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  return c[0];
}
// descrição curta da regra (para a memória de cálculo e para a lista)
export function descreve(r) {
  const p = { ...padraoDoTipo(r.tipo), ...(r.params || {}) };
  switch (r.tipo) {
    case 'periodo': return `Dia ${p.diaIni} ao dia ${p.diaFim}`;
    case 'jornada': return `${p.horasSemana ? p.horasSemana + 'h por semana · ' : ''}${p.folgas} folga(s) por semana${p.horario ? ' · ' + p.horario : ''}`;
    case 'he': return p.semHE ? 'Sem hora extra' : `HE 50% ${p.soSaldo ? 'só com saldo positivo' : 'sobre o excedente'} · HE 100% ${p.he100Negativo ? 'mesmo com saldo negativo' : 'só com saldo positivo'}`;
    case 'domingo': return `${{ todos: 'Todos', mulher: 'Mulheres', homem: 'Homens' }[p.publico]}: ${{ pares: 'a cada 2 domingos seguidos', quatro: 'com 4 domingos seguidos', nao: 'não recebem' }[p.modo]}${p.modo !== 'nao' ? ' · ' + moeda(p.valor) : ''}`;
    case 'feriado': return p.modo === 'fixo' ? `${moeda(p.valor)} por feriado trabalhado` : p.modo === 'cem' ? 'Feriado inteiro a 100%, sem o valor fixo' : 'Não paga valor de feriado';
    case 'noturno': return `${p.ini} às ${p.fim} · ${p.pct}%${p.reduzida ? ' · hora reduzida' : ''}`;
    case 'faltas': return `${p.dsr ? 'Desconta o DSR' : 'Sem desconto de DSR'} · falta ${p.rubFalta || '—'} · DSR ${p.rubDsr || '—'}`;
    case 'auditoria': return `Tolerância do intervalo: ${p.tolIntervalo} min`;
    case 'exportacao': return p.excluir ? 'Não vai para o arquivo da folha' : 'Vai para o arquivo da folha';
    default: return '';
  }
}
export const origem = (r) => `${nomeTipo(r.tipo)} · ${nomeNivel(r.alvo?.nivel || 'empresa')}${r.alvo?.valor && r.alvo.nivel !== 'funcionario' ? ' ' + r.alvo.valor : ''}${r.ini ? ` · desde ${dataBr(r.ini)}` : ''}${r.fim ? ` até ${dataBr(r.fim)}` : ''} · ${nomeBase(r.base || 'interno')}${r.baseRef ? ' ' + r.baseRef : ''}`;

/**
 * Regras do dia no formato que a auditoria usa (o mesmo das regras simples da Fase 1), mais a origem de cada uma.
 * p: { fk, funcao, depto, sexo: 'F'|'M'|'' }
 */
export function regrasNoDia(regras, p, data, simular = false) {
  const R = {}; const orig = {};
  const pega = (tipo) => { const r = regraDe(regras, tipo, p, data, simular); if (r) orig[tipo] = origem(r); return r ? { ...padraoDoTipo(tipo), ...(r.params || {}) } : null; };
  const dom = pega('domingo');
  if (dom) { if (p.sexo === 'F') R.domMulher = dom.modo; else if (p.sexo === 'M') R.domHomem = dom.modo; else { R.domMulher = dom.modo; R.domHomem = dom.modo; } R.valorDomingo = Number(dom.valor) || 0; }
  const fer = pega('feriado'); if (fer) { R.feriadoModo = fer.modo; R.valorFeriado = Number(fer.valor) || 0; }
  const he = pega('he'); if (he) { R.semHEp = !!he.semHE; R.soSaldo = he.soSaldo !== false; }
  const fa = pega('faltas'); if (fa) { R.dsrFalta = fa.dsr ? 'semana' : 'nao'; R.abonam = fa.abonam || ''; }
  const au = pega('auditoria'); if (au) R.tolIntervalo = Number(au.tolIntervalo) || 0;
  const ex = pega('exportacao'); if (ex) R.excluirFolha = !!ex.excluir;
  const jo = pega('jornada'); if (jo) { R.folgas = Number(jo.folgas) || 0; R.horasSemana = Number(jo.horasSemana) || 0; }
  pega('periodo'); pega('noturno');
  return { R, origens: orig };
}

// as regras simples da Fase 1 viram regras por nível (uma vez), para nada mudar no resultado
export function migrarSimples(s = {}, autor = 'apura.') {
  const r = []; const quando = new Date().toISOString(); let n = 0;
  const nova = (tipo, params, alvo = { nivel: 'empresa' }, extra = {}) => r.push({ id: 'rg' + Date.now().toString(36) + (n++), tipo, params, alvo, ini: '', fim: '', base: 'interno', baseRef: '', rubrica: '', situacao: 'ativa', autor, criadoEm: quando, ...extra });
  const vd = s.valorDomingo ?? 70; const vf = s.valorFeriado ?? 70;
  nova('domingo', { publico: 'mulher', modo: s.domMulher || 'pares', valor: vd });
  nova('domingo', { publico: 'homem', modo: s.domHomem || 'nao', valor: vd });
  nova('feriado', { modo: 'fixo', valor: vf });
  if (s.monitFuncoes) nova('feriado', { modo: 'cem', valor: 0 }, { nivel: 'cargo', valor: s.monitFuncoes });
  if (s.monitDeptos) nova('feriado', { modo: 'cem', valor: 0 }, { nivel: 'setor', valor: s.monitDeptos });
  if ((s.semHE ?? 'GERENTE')) nova('he', { semHE: true, soSaldo: true, he100Negativo: true }, { nivel: 'cargo', valor: s.semHE ?? 'GERENTE' });
  nova('he', { semHE: false, soSaldo: true, he100Negativo: true });
  if (s.intermFuncoes) nova('exportacao', { excluir: true }, { nivel: 'cargo', valor: s.intermFuncoes });
  if ((s.intermDeptos ?? 'INTERMITENTE')) nova('exportacao', { excluir: true }, { nivel: 'setor', valor: s.intermDeptos ?? 'INTERMITENTE' });
  nova('faltas', { dsr: (s.dsrFalta || 'semana') === 'semana', rubFalta: '8792', rubDsr: '8794', abonam: 'ATESTADO, DECLARAÇÃO, ABONO' });
  nova('auditoria', { tolIntervalo: Number(s.tolIntervalo) || 0 });
  const mud = s.mudancaFolgas || '2026-12-14';
  const ant = (() => { const d = new Date(mud + 'T12:00:00'); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  nova('jornada', { horasSemana: '', folgas: 1, horario: '' }, { nivel: 'empresa' }, { fim: ant });
  nova('jornada', { horasSemana: '', folgas: 2, horario: '' }, { nivel: 'empresa' }, { ini: mud });
  nova('periodo', { diaIni: 21, diaFim: 20 });
  return r;
}
