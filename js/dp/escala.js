// apura. — DP · Escala de trabalho: monta a escala de um período a partir do que o usuário cadastrou
// (setores, turnos, cobertura mínima e funcionários) e confere as regras da CLT, da reforma trabalhista e da EC 141/2026.
//  · jornada máxima semanal pela data: 44h até 15/12/2026, 42h de 16/12/2026 a 15/12/2027 e 40h depois (EC 141/2026)
//  · a partir de 16/12/2026: 2 dias de repouso por semana, um preferencialmente no domingo (a 6x1 deixa de valer para CLT)
//  · 11h de descanso entre uma jornada e outra (CLT art. 66) · intervalo de 1h acima de 6h (art. 71), 30 min só com convenção
//  · rodízio de domingos: folga em pelo menos 1 domingo a cada 3 semanas (comércio, Lei 10.101/2000) ou a cada 2 (regra quinzenal)
//  · 12x36 só por acordo ou convenção (art. 59-A); no máximo 8h por dia, salvo convenção na transição da EC 141
export const ESCALAS = {
  '5x2': { nome: '5x2 · cinco dias e duas folgas', trab: 5 },
  '6x1': { nome: '6x1 · seis dias e uma folga', trab: 6 },
  '5x1': { nome: '5x1 · cinco dias e uma folga', ciclo: [1, 1, 1, 1, 1, 0] },
  '4x2': { nome: '4x2 · quatro dias e duas folgas', ciclo: [1, 1, 1, 1, 0, 0] },
  '12x36': { nome: '12x36 · doze horas e trinta e seis de descanso', ciclo: [1, 0] },
  parcial: { nome: 'Tempo parcial · dias escolhidos', trab: 0 },
};
export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dataDe = (s) => new Date(s + 'T12:00:00');
const minDe = (hhmm) => { const [a, b] = String(hhmm || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
// duração trabalhada de um turno (sem o intervalo); turno que passa da meia-noite soma 24h
export const duracao = (t) => { let d = minDe(t.fim) - minDe(t.ini); if (d <= 0) d += 1440; return d - (Number(t.intervalo) || 0); };
const fimAbs = (t) => { let f = minDe(t.fim); if (f <= minDe(t.ini)) f += 1440; return f; };
// limite semanal pela data (EC 141/2026)
export function limiteSemanal(dia) { return dia < '2026-12-16' ? 44 * 60 : dia < '2027-12-16' ? 42 * 60 : 40 * 60; }
export const ec141 = (dia) => dia >= '2026-12-16';
export function diasDoPeriodo(ini, fim) { const out = []; for (let d = dataDe(ini); iso(d) <= fim; d.setDate(d.getDate() + 1)) out.push(iso(d)); return out; }
// semana de segunda a domingo: chave = data da segunda-feira
const semanaDe = (dia) => { const d = dataDe(dia); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return iso(d); };

/**
 * Monta a escala.
 * cfg: { ini, fim, horarios: {0..6: {abre, fecha} | null}, feriados: [{data, nome}], abreFeriado: bool,
 *        setores: [{id, nome, cobertura: [{dias: [0..6], ini, fim, min}]}], turnos: [{id, nome, ini, fim, intervalo, setor}],
 *        funcs: [{id, nome, setor, escala, jornada (min/semana), turnos: [ids], rotativo: bool, diasFixos: [0..6] (parcial), semDias: [0..6],
 *                 domingoCada: 2|3, ferias: [{ini, fim}], inicio12x36: 'AAAA-MM-DD'}],
 *        regras: { intervalo30: bool, diaMaior: bool, acordo12x36: bool } }
 */
export function montarEscala(cfg) {
  const dias = diasDoPeriodo(cfg.ini, cfg.fim);
  const turnos = Object.fromEntries((cfg.turnos || []).map((t) => [t.id, t]));
  const fer = Object.fromEntries((cfg.feriados || []).map((f) => [f.data, f.nome]));
  const fechado = (dia) => { const hz = cfg.horarios?.[dataDe(dia).getDay()]; return !hz || (fer[dia] && !cfg.abreFeriado); };
  const emFerias = (f, dia) => (f.ferias || []).some((p) => dia >= p.ini && dia <= p.fim);
  const grade = {}; // func → dia → { t: 'T', turno } | { t: 'F' } | { t: 'FE' } | { t: 'X' } (loja fechada)
  const escalados = {}; // dia → setor → [{ func, turno }]
  const semanas = [...new Set(dias.map(semanaDe))];
  const funcs = (cfg.funcs || []).filter((f) => f.ativo !== false);
  // procura do setor no dia: soma das coberturas mínimas
  const demanda = (dia, setor) => { const ds = dataDe(dia).getDay(); return ((cfg.setores || []).find((s) => s.id === setor)?.cobertura || []).filter((c) => (c.dias || []).includes(ds)).reduce((m, c) => Math.max(m, Number(c.min) || 0), 0); };
  const cont = {}; const conta = (dia, setor, d) => { const k = dia + '|' + setor; cont[k] = (cont[k] || 0) + d; };
  const presentes = (dia, setor) => cont[dia + '|' + setor] || 0;
  funcs.forEach((f, fi) => {
    const G = (grade[f.id] = {});
    const esc = ESCALAS[f.escala] ? f.escala : '5x2';
    // a 6x1 deixa de valer na vigência da EC 141: vira 5x2
    const escDia = (dia) => (esc === '6x1' && ec141(dia) ? '5x2' : esc);
    if (ESCALAS[esc].ciclo) {
      const base = f.inicio12x36 || cfg.ini; const n = ESCALAS[esc].ciclo.length;
      for (const dia of dias) {
        const k = Math.round((dataDe(dia) - dataDe(base)) / 864e5); const trab = ESCALAS[esc].ciclo[((k % n) + n) % n];
        G[dia] = emFerias(f, dia) ? { t: 'FE' } : fechado(dia) ? { t: 'X' } : trab ? { t: 'T' } : { t: 'F' };
      }
    } else if (esc === 'parcial') {
      for (const dia of dias) G[dia] = emFerias(f, dia) ? { t: 'FE' } : fechado(dia) ? { t: 'X' } : (f.diasFixos || []).includes(dataDe(dia).getDay()) ? { t: 'T' } : { t: 'F' };
    } else {
      // 5x2 / 6x1: por semana, as folgas caem no domingo do rodízio, nos dias proibidos e nos dias com mais gente sobrando no setor
      const cada = Number(f.domingoCada) || 3;
      semanas.forEach((sem, si) => {
        const dd = dias.filter((d) => semanaDe(d) === sem);
        for (const dia of dd) G[dia] = emFerias(f, dia) ? { t: 'FE' } : fechado(dia) ? { t: 'X' } : { t: 'T' };
        const trabDias = ESCALAS[escDia(dd[0])].trab; const folgasSem = 7 - trabDias;
        const ehFolga = (dia) => G[dia].t !== 'T';
        let folgas = 7 - dd.length > 0 ? Math.round(folgasSem * dd.length / 7) : folgasSem; // semana cortada no início/fim do período
        folgas -= dd.filter((d) => G[d].t === 'X').length;
        const dom = dd.find((d) => dataDe(d).getDay() === 0);
        if (dom && G[dom].t === 'T' && folgas > 0 && (si + fi) % cada === 0) { G[dom] = { t: 'F' }; folgas--; }
        for (const dia of dd) if (folgas > 0 && G[dia].t === 'T' && (f.semDias || []).includes(dataDe(dia).getDay())) { G[dia] = { t: 'F' }; folgas--; }
        while (folgas > 0) {
          const cand = dd.filter((d) => G[d].t === 'T').sort((a, b) => (presentes(b, f.setor) - demanda(b, f.setor)) - (presentes(a, f.setor) - demanda(a, f.setor)) || ((dataDe(a).getDay() + fi) % 7) - ((dataDe(b).getDay() + fi) % 7));
          if (!cand.length) break; G[cand[0]] = { t: 'F' }; folgas--;
        }
        void ehFolga;
      });
    }
    // turno de cada dia trabalhado: fixo, rotativo por semana ou o que cobre a maior falta no setor
    const ps = (f.turnos || []).filter((id) => turnos[id]); const lista = ps.length ? ps : Object.keys(turnos).filter((id) => !turnos[id].setor || turnos[id].setor === f.setor);
    for (const dia of dias) {
      if (G[dia].t !== 'T') continue;
      let tid = lista[0];
      if (lista.length > 1) {
        if (f.rotativo) tid = lista[semanas.indexOf(semanaDe(dia)) % lista.length];
        else tid = lista.slice().sort((a, b) => falta(dia, f.setor, turnos[b]) - falta(dia, f.setor, turnos[a]))[0];
      }
      G[dia].turno = tid || null;
      if (tid) { conta(dia, f.setor, 1); ((escalados[dia] ||= {})[f.setor] ||= []).push({ func: f.id, turno: tid }); }
    }
  });
  function falta(dia, setor, t) {
    if (!t) return 0; const ds = dataDe(dia).getDay(); let s = 0;
    for (const c of ((cfg.setores || []).find((x) => x.id === setor)?.cobertura || []).filter((c) => (c.dias || []).includes(ds))) {
      const tem = (escalados[dia]?.[setor] || []).filter((e) => cobre(turnos[e.turno], c)).length; if (cobre(t, c) && tem < (Number(c.min) || 0)) s += (Number(c.min) || 0) - tem;
    }
    return s;
  }
  return { dias, grade, ...conferir(cfg, grade, dias) };
}
// o turno cobre a faixa da cobertura?
const cobre = (t, c) => t && minDe(t.ini) <= minDe(c.ini) && fimAbs(t) >= (minDe(c.fim) <= minDe(c.ini) ? minDe(c.fim) + 1440 : minDe(c.fim));

// confere a escala (também depois de o usuário mudar uma célula): regras e buracos de cobertura
export function conferir(cfg, grade, dias) {
  const turnos = Object.fromEntries((cfg.turnos || []).map((t) => [t.id, t]));
  const alertas = []; const buracos = [];
  const R = cfg.regras || {};
  for (const f of (cfg.funcs || []).filter((x) => x.ativo !== false)) {
    const G = grade[f.id] || {};
    // horas por semana e folgas por semana
    const porSem = {};
    for (const d of dias) { const s = semanaDe(d); const x = (porSem[s] ||= { min: 0, folgas: 0, dias: 0, domingoFolga: false }); x.dias++; if (G[d]?.t === 'T' && turnos[G[d].turno]) x.min += duracao(turnos[G[d].turno]); else x.folgas++; if (dataDe(d).getDay() === 0 && G[d]?.t !== 'T') x.domingoFolga = true; }
    for (const [s, x] of Object.entries(porSem)) {
      const lim = Math.min(Number(f.jornada) || 44 * 60, limiteSemanal(s));
      if (f.escala !== '12x36' && x.min > lim) alertas.push({ func: f.id, nivel: 'erro', dia: s, texto: `${f.nome}: ${hhmm(x.min)} na semana de ${s.split('-').reverse().slice(0, 2).join('/')}; o limite é ${hhmm(lim)}${limiteSemanal(s) < 44 * 60 ? ' (EC 141/2026)' : ''}.` });
      if (x.dias === 7 && ec141(s) && f.escala !== '12x36' && x.folgas < 2) alertas.push({ func: f.id, nivel: 'erro', dia: s, texto: `${f.nome}: só ${x.folgas} folga na semana de ${s.split('-').reverse().slice(0, 2).join('/')}. Desde 16/12/2026 são 2 dias de repouso por semana (EC 141/2026).` });
      if (x.dias === 7 && x.folgas < 1) alertas.push({ func: f.id, nivel: 'erro', dia: s, texto: `${f.nome}: semana sem folga (${s.split('-').reverse().slice(0, 2).join('/')}).` });
    }
    // rodízio de domingos
    const doms = dias.filter((d) => dataDe(d).getDay() === 0); const cada = Number(f.domingoCada) || 3; let seguidos = 0;
    for (const d of doms) { if (G[d]?.t === 'T') { seguidos++; if (seguidos >= cada) { alertas.push({ func: f.id, nivel: 'aviso', dia: d, texto: `${f.nome}: ${seguidos} domingos seguidos trabalhados até ${d.split('-').reverse().join('/')}. A folga precisa cair em pelo menos 1 domingo a cada ${cada} semanas.` }); seguidos = 0; } } else seguidos = 0; }
    // 11h entre jornadas, intervalo e jornada diária
    for (let i = 0; i < dias.length; i++) {
      const a = G[dias[i]]; if (a?.t !== 'T' || !turnos[a.turno]) continue; const t = turnos[a.turno];
      const dur = duracao(t); const intv = Number(t.intervalo) || 0;
      if (dur > 6 * 60 && intv < (R.intervalo30 ? 30 : 60)) alertas.push({ func: f.id, nivel: 'erro', dia: dias[i], texto: `${f.nome} · ${dias[i].split('-').reverse().join('/')}: turno ${t.nome} com intervalo de ${intv} min; acima de 6h o mínimo é ${R.intervalo30 ? '30 min (convenção)' : '1 hora'}.` });
      if (dur > 8 * 60 && f.escala !== '12x36' && !R.diaMaior) alertas.push({ func: f.id, nivel: 'aviso', dia: dias[i], texto: `${f.nome} · ${dias[i].split('-').reverse().join('/')}: ${hhmm(dur)} no dia, acima de 8h. Só com convenção ou acordo (transição da EC 141).` });
      if (f.escala === '12x36' && !R.acordo12x36) { alertas.push({ func: f.id, nivel: 'aviso', dia: dias[i], texto: `${f.nome}: a 12x36 precisa de acordo ou convenção (CLT art. 59-A). Marque nas regras se a empresa tem.` }); break; }
      const b = G[dias[i + 1]]; if (b?.t === 'T' && turnos[b.turno]) { const desc = minDe(turnos[b.turno].ini) + 1440 - fimAbs(t); if (desc < 11 * 60) alertas.push({ func: f.id, nivel: 'erro', dia: dias[i + 1], texto: `${f.nome}: só ${hhmm(Math.max(0, desc))} de descanso entre ${dias[i].split('-').reverse().slice(0, 2).join('/')} e ${dias[i + 1].split('-').reverse().slice(0, 2).join('/')}; o mínimo é 11h.` }); }
    }
  }
  // buracos de cobertura por setor e faixa
  for (const d of dias) {
    const ds = dataDe(d).getDay();
    for (const s of cfg.setores || []) for (const c of (s.cobertura || []).filter((x) => (x.dias || []).includes(ds))) {
      const tem = (cfg.funcs || []).filter((f) => f.setor === s.id && grade[f.id]?.[d]?.t === 'T' && cobre(turnos[grade[f.id][d].turno], c)).length;
      if (tem < (Number(c.min) || 0)) buracos.push({ dia: d, setor: s.id, nomeSetor: s.nome, ini: c.ini, fim: c.fim, min: Number(c.min) || 0, tem });
    }
  }
  return { alertas, buracos };
}
