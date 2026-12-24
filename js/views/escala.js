// apura. — DP · Escala de trabalho (tela). O usuário escolhe as opções; o apura. monta e confere as regras.
// Guardado em apuracoes: dados.modulo = 'escala_config' (o cadastro, uma vez por empresa) e 'escala' (cada escala montada).
import { h, icon, toast, confirmar, compLonga } from '../ui.js';
import { abrirModal, imprimir } from './fronteira.js';
import { montarEscala, conferir, ESCALAS, DIAS_SEMANA, duracao, hhmm, limiteSemanal } from '../dp/escala.js';
import { feriadosDoAno } from '../feriados.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const uid = () => Math.random().toString(36).slice(2, 9);
const dm = (d) => d.split('-').reverse().slice(0, 2).join('/');
const fimDoMes = (c) => { const [a, m] = c.split('-').map(Number); return `${c}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`; };
const CORES = ['#1F4B8F', '#6E56CF', '#0E8F8F', '#B4236B', '#C4572A', '#17724E', '#7A5AF8', '#9A5B00'];
const minDe = (hm) => { const [a, b] = String(hm || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };

export async function viewEscala({ S, cabecalho }) {
  const emp = S.empresa;
  const regs = await S.store.modulosFeitos(emp.id, 'escala_config').catch(() => []);
  const regCfg = regs[0] || null;
  const funcsCad = await S.store.funcionarios(emp.id).catch(() => []);
  const ativos = funcsCad.filter((f) => (f.situacao || 'ativo') === 'ativo');
  const hz = { abre: '08:00', fecha: '18:00' };
  const C = regCfg?.dados?.cfg || {
    horarios: { 0: null, 1: { ...hz }, 2: { ...hz }, 3: { ...hz }, 4: { ...hz }, 5: { ...hz }, 6: { abre: '08:00', fecha: '12:00' } }, abreFeriado: false,
    setores: [...new Set(ativos.map((f) => (f.depto || '').trim()).filter(Boolean))].map((n) => ({ id: uid(), nome: n, cobertura: [] })),
    turnos: [], funcs: [], regras: { intervalo30: false, diaMaior: false, acordo12x36: false }, quemMonta: 'escritorio',
  };
  if (!C.setores.length) C.setores.push({ id: uid(), nome: 'Geral', cobertura: [] });
  // funcionários do cadastro que ainda não estão na escala entram com o padrão (5x2, jornada do limite atual)
  for (const f of ativos) if (!C.funcs.some((x) => x.id === f.id)) C.funcs.push({ id: f.id, nome: f.nome, setor: C.setores.find((s) => s.nome === (f.depto || '').trim())?.id || C.setores[0].id, escala: '5x2', jornada: limiteSemanal(new Date().toISOString().slice(0, 10)), turnos: [], rotativo: false, domingoCada: 3, semDias: [], diasFixos: [], ativo: true, ferias: (f.ferias || []).filter((p) => p.inicio && p.fim).map((p) => ({ ini: p.inicio, fim: p.fim })) });
  for (const x of C.funcs) { const f = funcsCad.find((y) => y.id === x.id); if (f) x.nome = f.nome; if (f && (f.situacao || 'ativo') !== 'ativo') x.ativo = false; }
  const salvarCfg = async (silencioso) => { try { const r = await S.store.salvarApuracao({ id: regCfg?.id, empresa_id: emp.id, competencia: '2000-01-01', modo: 'manual', status: 'concluida', dados: { modulo: 'escala_config', cfg: C }, resultado: {} }); if (regCfg) regCfg.id = r.id; else regs.unshift({ id: r.id }); if (!silencioso) toast('Cadastro da escala salvo.'); } catch (e) { toast(e.message); } };
  const ini0 = `${S.comp}-01`; const st = { aba: C.turnos.length ? 'montar' : 'cadastro', ini: ini0, fim: fimDoMes(S.comp), res: null, salvaId: null };
  const corpo = h('div');
  const corTurno = (id) => CORES[Math.max(0, C.turnos.findIndex((t) => t.id === id)) % CORES.length];

  // ---------------------------------------------------------------- cadastro (o que o apura. precisa para montar)
  function telaCadastro() {
    const chipsDias = (lista, onchg) => h('div', { class: 'es-dias' }, ...DIAS_SEMANA.map((d, k) => h('button', { type: 'button', class: 'es-dia' + (lista.includes(k) ? ' on' : ''), onclick: () => { const i = lista.indexOf(k); if (i >= 0) lista.splice(i, 1); else lista.push(k); onchg(); } }, d)));
    const horarios = h('div', { class: 'card es-card' }, h('h3', null, '1. Horário de funcionamento'), h('p', { class: 'small muted' }, 'Por dia da semana. Desmarque os dias em que a unidade fica fechada.'),
      h('div', { class: 'es-hz' }, ...DIAS_SEMANA.map((d, k) => { const x = C.horarios[k]; return h('div', { class: 'es-hzl' }, h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: !!x, onchange: (e) => { C.horarios[k] = e.target.checked ? { abre: '08:00', fecha: '18:00' } : null; pinta(); } }), h('b', null, d)),
        x ? h('input', { class: 'input', type: 'time', value: x.abre, oninput: (e) => { x.abre = e.target.value; } }) : h('span', { class: 'small muted' }, 'fechado'), x ? h('span', { class: 'small' }, 'às') : null, x ? h('input', { class: 'input', type: 'time', value: x.fecha, oninput: (e) => { x.fecha = e.target.value; } }) : null); })),
      h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: C.abreFeriado, onchange: (e) => { C.abreFeriado = e.target.checked; } }), h('span', null, 'Abre nos feriados')));
    const setores = h('div', { class: 'card es-card' }, h('h3', null, '2. Setores e quantas pessoas no mínimo'), h('p', { class: 'small muted' }, 'Ex.: Caixa, Salão, Cozinha, Recepção, Musculação. Para cada setor, quantas pessoas precisam estar trabalhando em cada faixa de horário.'),
      ...C.setores.map((s, si) => h('div', { class: 'es-setor' },
        h('div', { class: 'es-row' }, h('input', { class: 'input', value: s.nome, placeholder: 'Nome do setor', oninput: (e) => { s.nome = e.target.value; } }), C.setores.length > 1 ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { C.setores.splice(si, 1); pinta(); } }, 'Tirar setor') : null),
        ...s.cobertura.map((c, ci) => h('div', { class: 'es-cob' }, chipsDias(c.dias, pinta), h('input', { class: 'input', type: 'time', value: c.ini, oninput: (e) => { c.ini = e.target.value; } }), h('span', { class: 'small' }, 'às'), h('input', { class: 'input', type: 'time', value: c.fim, oninput: (e) => { c.fim = e.target.value; } }),
          h('input', { class: 'input', type: 'number', min: '0', value: c.min, title: 'Mínimo de pessoas', style: { width: '64px' }, oninput: (e) => { c.min = Number(e.target.value) || 0; } }), h('span', { class: 'small' }, 'pessoas'), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { s.cobertura.splice(ci, 1); pinta(); } }, '×'))),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { s.cobertura.push({ dias: [1, 2, 3, 4, 5], ini: '08:00', fim: '12:00', min: 1 }); pinta(); } }, '+ Faixa de horário'))),
      h('button', { type: 'button', class: 'btn ghost sm', id: 'es-setor-mais', onclick: () => { C.setores.push({ id: uid(), nome: '', cobertura: [] }); pinta(); } }, '+ Setor'));
    const turnos = h('div', { class: 'card es-card' }, h('h3', null, '3. Turnos'), h('p', { class: 'small muted' }, 'Entrada, saída e intervalo. Acima de 6h o intervalo mínimo é de 1 hora (30 min só com convenção).'),
      ...C.turnos.map((t, ti) => h('div', { class: 'es-turno' }, h('span', { class: 'es-cor', style: { background: corTurno(t.id) } }), h('input', { class: 'input', value: t.nome, placeholder: 'Nome (ex.: Manhã)', oninput: (e) => { t.nome = e.target.value; } }),
        h('input', { class: 'input', type: 'time', value: t.ini, oninput: (e) => { t.ini = e.target.value; dur(); } }), h('span', { class: 'small' }, 'às'), h('input', { class: 'input', type: 'time', value: t.fim, oninput: (e) => { t.fim = e.target.value; dur(); } }),
        h('input', { class: 'input', type: 'number', min: '0', step: '15', value: t.intervalo, title: 'Intervalo (minutos)', style: { width: '70px' }, oninput: (e) => { t.intervalo = Number(e.target.value) || 0; dur(); } }), h('span', { class: 'small' }, 'min de intervalo'),
        h('select', { class: 'input', title: 'Setor (opcional)', onchange: (e) => { t.setor = e.target.value || null; } }, h('option', { value: '' }, 'Todos os setores'), ...C.setores.map((s) => h('option', { value: s.id, selected: t.setor === s.id }, s.nome || 'Setor'))),
        h('small', { class: 'muted es-dur', id: 'es-dur-' + t.id }, hhmm(duracao(t)) + ' trabalhadas'), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { C.turnos.splice(ti, 1); for (const f of C.funcs) f.turnos = f.turnos.filter((x) => x !== t.id); pinta(); } }, '×'))),
      h('div', { class: 'es-row' }, h('button', { type: 'button', class: 'btn ghost sm', id: 'es-turno-mais', onclick: () => { C.turnos.push({ id: uid(), nome: '', ini: '08:00', fim: '16:24', intervalo: 60 }); pinta(); } }, '+ Turno'),
        !C.turnos.length ? h('button', { type: 'button', class: 'btn ghost sm', id: 'es-turnos-sug', onclick: () => { C.turnos.push({ id: uid(), nome: 'Manhã', ini: '07:00', fim: '15:24', intervalo: 60 }, { id: uid(), nome: 'Tarde', ini: '13:36', fim: '22:00', intervalo: 60 }); pinta(); } }, 'Usar Manhã e Tarde sugeridos') : null));
    const dur = () => { for (const t of C.turnos) { const el = turnos.querySelector('#es-dur-' + t.id); if (el) el.textContent = hhmm(duracao(t)) + ' trabalhadas'; } };
    const funcs = h('div', { class: 'card es-card' }, h('h3', null, '4. Funcionários'), h('p', { class: 'small muted' }, `Vêm do cadastro de Funcionários. Desde 16/12/2026 a jornada máxima é de 42h por semana (40h a partir de 16/12/2027) e a 6x1 deixa de valer (EC 141/2026).`),
      C.funcs.length ? h('div', { class: 'es-funcs' }, ...C.funcs.map((f) => h('div', { class: 'es-func' + (f.ativo === false ? ' off' : '') },
        h('label', { class: 'cli-at es-fn' }, h('input', { type: 'checkbox', checked: f.ativo !== false, onchange: (e) => { f.ativo = e.target.checked; pinta(); } }), h('b', null, f.nome)),
        h('div', { class: 'es-fc' },
          h('label', null, h('small', null, 'Setor'), h('select', { class: 'input', onchange: (e) => { f.setor = e.target.value; } }, ...C.setores.map((s) => h('option', { value: s.id, selected: f.setor === s.id }, s.nome || 'Setor')))),
          h('label', null, h('small', null, 'Escala'), h('select', { class: 'input', onchange: (e) => { f.escala = e.target.value; pinta(); } }, ...Object.entries(ESCALAS).map(([k, x]) => h('option', { value: k, selected: f.escala === k }, x.nome)))),
          h('label', null, h('small', null, 'Horas por semana'), h('input', { class: 'input', type: 'number', min: '1', max: '44', value: Math.round((f.jornada || 0) / 6) / 10, oninput: (e) => { f.jornada = Math.round((Number(e.target.value) || 0) * 60); } })),
          h('label', null, h('small', null, 'Folga no domingo'), h('select', { class: 'input', onchange: (e) => { f.domingoCada = Number(e.target.value); } }, h('option', { value: 3, selected: f.domingoCada !== 2 }, '1 a cada 3 semanas'), h('option', { value: 2, selected: f.domingoCada === 2 }, '1 a cada 2 semanas (quinzenal)')))),
        h('div', { class: 'es-fc2' }, h('small', null, 'Turnos que pode fazer'), h('div', { class: 'es-dias' }, ...C.turnos.map((t) => h('button', { type: 'button', class: 'es-dia' + (f.turnos.includes(t.id) ? ' on' : ''), onclick: () => { const i = f.turnos.indexOf(t.id); if (i >= 0) f.turnos.splice(i, 1); else f.turnos.push(t.id); pinta(); } }, t.nome || 'Turno'))),
          f.turnos.length > 1 ? h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: !!f.rotativo, onchange: (e) => { f.rotativo = e.target.checked; } }), h('span', null, 'Revezar os turnos a cada semana')) : null),
        f.escala === 'parcial' ? h('div', { class: 'es-fc2' }, h('small', null, 'Dias de trabalho'), chipsDias(f.diasFixos, pinta)) : h('div', { class: 'es-fc2' }, h('small', null, 'Não trabalha em'), chipsDias(f.semDias, pinta)),
        ['12x36', '5x1', '4x2'].includes(f.escala) ? h('label', { class: 'es-fc2' }, h('small', null, 'Primeiro dia de trabalho do ciclo'), h('input', { class: 'input', type: 'date', value: f.inicio12x36 || '', style: { width: '170px' }, oninput: (e) => { f.inicio12x36 = e.target.value; } })) : null))) : h('div', { class: 'msg info slim' }, 'Cadastre os funcionários em Funcionários: eles aparecem aqui sozinhos.'));
    const regras = h('div', { class: 'card es-card' }, h('h3', null, '5. Regras da convenção'), h('p', { class: 'small muted' }, 'Marque só o que a convenção ou o acordo da empresa permitem.'),
      h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: C.regras.intervalo30, onchange: (e) => { C.regras.intervalo30 = e.target.checked; } }), h('span', null, 'Intervalo de 30 minutos (reforma trabalhista, com convenção)')),
      h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: C.regras.diaMaior, onchange: (e) => { C.regras.diaMaior = e.target.checked; } }), h('span', null, 'Dias acima de 8h para fechar as 42h (transição da EC 141, com convenção)')),
      h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: C.regras.acordo12x36, onchange: (e) => { C.regras.acordo12x36 = e.target.checked; } }), h('span', null, 'Escala 12x36 (acordo ou convenção, CLT art. 59-A)')));
    const quem = h('div', { class: 'card es-card' }, h('h3', null, '6. Quem monta a escala'),
      h('div', { class: 'pcops' }, ...[['escritorio', 'O escritório', 'Monta aqui no apura.'], ['gerente', 'O gerente da loja', 'Recebe um link avulso, monta e envia para você aprovar']].map(([k, t, sb]) => h('label', { class: 'pcop' + (C.quemMonta === k ? ' on' : '') }, h('input', { type: 'radio', name: 'es-quem', checked: C.quemMonta === k, onchange: () => { C.quemMonta = k; pinta(); } }), h('div', null, h('b', null, t), h('small', null, sb))))));
    return h('div', { class: 'es-cad' }, horarios, setores, turnos, funcs, regras, quem,
      h('div', { class: 'acts-end sticky' }, h('button', { class: 'btn primary', id: 'es-salvar-cad', onclick: async () => { await salvarCfg(); st.aba = 'montar'; pinta(); } }, 'Salvar e ir para a escala')));
  }

  // ---------------------------------------------------------------- montar e ajustar
  const cfgDoPeriodo = () => {
    const anos = [...new Set([st.ini.slice(0, 4), st.fim.slice(0, 4)])].map(Number);
    const feriados = anos.flatMap((a) => feriadosDoAno(a, emp.uf || 'PB', emp.perfil_fiscal?.cidade || '')).filter((f) => f.tipo !== 'facultativo' && f.data >= st.ini && f.data <= st.fim);
    return { ...C, ini: st.ini, fim: st.fim, feriados };
  };
  function telaMontar() {
    const per = h('div', { class: 'es-per' }, h('label', null, h('small', null, 'De'), h('input', { class: 'input', type: 'date', id: 'es-ini', value: st.ini, oninput: (e) => { st.ini = e.target.value; } })), h('label', null, h('small', null, 'Até'), h('input', { class: 'input', type: 'date', id: 'es-fim', value: st.fim, oninput: (e) => { st.fim = e.target.value; } })),
      h('button', { class: 'btn primary', id: 'es-montar', onclick: () => {
        if (!C.turnos.length) { toast('Cadastre pelo menos um turno.'); st.aba = 'cadastro'; pinta(); return; }
        if (st.fim < st.ini) { toast('A data final é antes da inicial.'); return; }
        if ((new Date(st.fim) - new Date(st.ini)) / 864e5 > 62) { toast('Monte no máximo 2 meses de cada vez.'); return; }
        st.res = montarEscala(cfgDoPeriodo()); st.salvaId = null; pinta();
      } }, st.res ? 'Montar de novo' : 'Montar escala'),
      C.quemMonta === 'gerente' ? h('button', { class: 'btn ghost', id: 'es-link', onclick: pedirGerente }, 'Pedir ao gerente') : null);
    if (!st.res) return h('div', null, per, h('div', { class: 'vazio2' }, icon('pend', 28), h('b', null, 'Escolha o período e toque em Montar escala'), h('p', null, 'O apura. distribui as folgas e os turnos respeitando as regras e mostra onde falta gente.')));
    return h('div', null, per, grade(st.res, true));
  }
  function grade(res, editavel) {
    const { dias } = res; const fs = C.funcs.filter((f) => f.ativo !== false);
    const fer = Object.fromEntries((cfgDoPeriodo().feriados || []).map((f) => [f.data, f.nome]));
    const tur = Object.fromEntries(C.turnos.map((t) => [t.id, t]));
    const alertaDe = (fid, d) => res.alertas.some((a) => a.func === fid && a.dia === d && a.nivel === 'erro');
    const cel = (f, d) => {
      const x = res.grade[f.id]?.[d] || { t: 'F' }; const t = x.t === 'T' ? tur[x.turno] : null;
      return h('td', { class: 'es-c es-' + x.t + (alertaDe(f.id, d) ? ' es-err' : '') + (editavel ? ' clic' : ''), style: t ? { background: corTurno(x.turno) } : null, title: t ? `${t.nome} ${t.ini}–${t.fim}` : x.t === 'F' ? 'Folga' : x.t === 'FE' ? 'Férias' : 'Fechado',
        onclick: editavel ? () => trocar(f, d) : null }, t ? (t.nome || 'T').slice(0, 1).toUpperCase() : x.t === 'F' ? 'F' : x.t === 'FE' ? 'Fé' : '·');
    };
    const trocar = (f, d) => {
      const x = res.grade[f.id][d]; if (x.t === 'FE' || x.t === 'X') return;
      const ops = [...(f.turnos.length ? f.turnos : C.turnos.map((t) => t.id)), 'F']; const at = x.t === 'T' ? x.turno : 'F'; const nx = ops[(ops.indexOf(at) + 1) % ops.length];
      res.grade[f.id][d] = nx === 'F' ? { t: 'F' } : { t: 'T', turno: nx }; try { navigator.vibrate?.(6); } catch { /* */ }
      Object.assign(res, conferir(cfgDoPeriodo(), res.grade, res.dias)); pinta();
    };
    const porSetor = C.setores.map((s) => ({ s, l: fs.filter((f) => f.setor === s.id) })).filter((x) => x.l.length);
    const tab = h('div', { class: 'es-wrap' }, h('table', { class: 'es-grade', 'data-rot': '0' },
      h('thead', null, h('tr', null, h('th', { class: 'es-nome' }, 'Funcionário'), ...dias.map((d) => { const w = new Date(d + 'T12:00').getDay(); return h('th', { class: 'es-d' + (w === 0 ? ' dom' : '') + (fer[d] ? ' fer' : ''), title: fer[d] || '' }, h('small', null, DIAS_SEMANA[w].slice(0, 1)), d.slice(8, 10)); }))),
      h('tbody', null, ...porSetor.flatMap(({ s, l }) => [h('tr', { class: 'es-st' }, h('td', { colspan: String(dias.length + 1) }, s.nome || 'Setor')), ...l.map((f) => h('tr', null, h('td', { class: 'es-nome' }, h('b', null, f.nome), h('small', null, ESCALAS[f.escala]?.nome.split(' ·')[0] || '')), ...dias.map((d) => cel(f, d))))]))));
    const erros = res.alertas.filter((a) => a.nivel === 'erro'); const avisos = res.alertas.filter((a) => a.nivel !== 'erro');
    const legenda = h('div', { class: 'es-leg' }, ...C.turnos.map((t) => h('span', null, h('i', { style: { background: corTurno(t.id) } }), `${(t.nome || 'T').slice(0, 1).toUpperCase()} = ${t.nome} ${t.ini}–${t.fim}`)), h('span', null, h('i', { class: 'f' }), 'F = folga'), h('span', null, h('i', { class: 'fe' }), 'Fé = férias'), editavel ? h('span', { class: 'muted' }, 'Toque numa célula para trocar o turno ou a folga.') : null);
    return h('div', null,
      h('div', { class: 'es-res' }, h('div', { class: 'nfk ' + (erros.length ? 'alerta' : 'ok') }, h('small', null, 'Regras'), h('b', null, erros.length ? `${erros.length} a corrigir` : 'Tudo certo'), h('em', null, avisos.length ? `${avisos.length} aviso(s)` : 'CLT, reforma e EC 141')),
        h('div', { class: 'nfk ' + (res.buracos.length ? 'alerta' : 'ok') }, h('small', null, 'Cobertura'), h('b', null, res.buracos.length ? `${res.buracos.length} faixa(s) com falta` : 'Completa'), h('em', null, 'mínimo de pessoas por setor')),
        editavel ? h('div', { class: 'es-acts' }, h('button', { class: 'btn primary sm', id: 'es-salvar', onclick: () => salvarEscala(res) }, st.salvaId ? 'Salvo ✓' : 'Salvar escala'), h('button', { class: 'btn ghost sm', id: 'es-pdf', onclick: () => pdf(res) }, icon('doc', 14), 'PDF'), h('button', { class: 'btn ghost sm', id: 'es-xlsx', onclick: () => excel(res) }, icon('baixar', 14), 'Excel')) : null),
      legenda, tab,
      res.buracos.length ? h('div', { class: 'card es-lista' }, h('b', null, 'Onde falta gente'), h('ul', null, ...res.buracos.slice(0, 30).map((b) => h('li', null, `${dm(b.dia)} · ${b.nomeSetor} · ${b.ini}–${b.fim}: ${b.tem} de ${b.min}`)))) : null,
      res.alertas.length ? h('div', { class: 'card es-lista', id: 'es-alertas' }, h('b', null, 'Regras'), h('ul', null, ...res.alertas.slice(0, 40).map((a) => h('li', { class: a.nivel }, a.texto)))) : null);
  }
  async function salvarEscala(res) {
    try {
      const r = await S.store.salvarApuracao({ id: st.salvaId || undefined, empresa_id: emp.id, competencia: st.ini.slice(0, 7) + '-01', modo: 'manual', status: 'concluida',
        dados: { modulo: 'escala', ini: st.ini, fim: st.fim, grade: res.grade, dias: res.dias, cfg: C }, resultado: { demo: { titulo: 'Escala de trabalho', kpis: [{ rotulo: 'Funcionários', valor: C.funcs.filter((f) => f.ativo !== false).length, tipo: 'num' }] }, erros: res.alertas.filter((a) => a.nivel === 'erro').length, buracos: res.buracos.length } });
      st.salvaId = r.id; toast('Escala salva.'); pinta();
    } catch (e) { toast(e.message); }
  }
  const nomeT = (id) => C.turnos.find((t) => t.id === id);
  function linhasTxt(res) { return C.funcs.filter((f) => f.ativo !== false).map((f) => [f.nome, (C.setores.find((s) => s.id === f.setor) || {}).nome || '', ...res.dias.map((d) => { const x = res.grade[f.id][d]; return x.t === 'T' ? `${nomeT(x.turno)?.ini || ''}-${nomeT(x.turno)?.fim || ''}` : x.t === 'F' ? 'Folga' : x.t === 'FE' ? 'Férias' : 'Fechado'; })]); }
  function excel(res) {
    try { baixar(gerarXlsx([{ nome: 'Escala', titulo: `${emp.razao} · Escala de ${dm(st.ini)} a ${dm(st.fim)}`, colunas: [{ titulo: 'Funcionário', w: 32 }, { titulo: 'Setor', w: 16 }, ...res.dias.map((d) => ({ titulo: `${DIAS_SEMANA[new Date(d + 'T12:00').getDay()]} ${dm(d)}`, w: 12 }))], linhas: linhasTxt(res) }]), `Escala ${st.ini} a ${st.fim} - ${emp.razao.slice(0, 30)}.xlsx`); } catch (e) { toast(e.message); }
  }
  function pdf(res) {
    const g = grade(res, false); g.querySelectorAll('.es-res, .es-lista').forEach((x) => x.remove());
    imprimir(h('div', { class: 'es-print' }, h('h2', null, `${emp.razao} · Escala de trabalho`), h('p', null, `De ${st.ini.split('-').reverse().join('/')} a ${st.fim.split('-').reverse().join('/')}`), g), `Escala ${st.ini} a ${st.fim}`);
  }
  // ---------------------------------------------------------------- pedir ao gerente (link avulso, sem acesso a mais nada)
  async function pedirGerente() {
    if (!S.store.escalaCriarLink) { toast('Disponível depois de rodar o SQL da versão 1.28.0.'); return; }
    if (!C.turnos.length) { toast('Cadastre os turnos antes.'); return; }
    await salvarCfg(true);
    try {
      const cfg = cfgDoPeriodo(); const snap = { ...cfg, funcs: cfg.funcs.filter((f) => f.ativo !== false).map((f) => ({ ...f, ferias: f.ferias || [] })), empresa: emp.estabelecimento || emp.razao };
      const r = await S.store.escalaCriarLink(emp.id, snap);
      const link = `${location.origin}/e/${r.codigo}`; const txt = `Olá! Monte a escala de ${dm(st.ini)} a ${dm(st.fim)} da ${snap.empresa} por este link e toque em "Enviar ao escritório" no fim: ${link}`;
      abrirModal('Link para o gerente', [h('p', { class: 'small muted' }, 'O gerente não entra no apura.: o link mostra só os funcionários, setores e turnos desta unidade. Vale por 7 dias.'), h('div', { class: 'mu-link' }, h('code', null, link)),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' } }, h('button', { class: 'btn ghost sm', onclick: () => { navigator.clipboard?.writeText(link); toast('Link copiado ✓'); } }, 'Copiar link'), h('a', { class: 'btn primary sm', href: 'https://wa.me/?text=' + encodeURIComponent(txt), target: '_blank', rel: 'noopener' }, 'Mandar pelo WhatsApp'))]);
    } catch (e) { toast(e.message); }
  }
  async function telaGerente() {
    const box = h('div', null, h('div', { class: 'spin', style: { margin: '30px auto' } }));
    (async () => {
      let l = []; try { l = await (S.store.escalaLinks?.(emp.id) || []); } catch (e) { rc(box, h('div', { class: 'msg warn slim' }, e.message)); return; }
      if (!l.length) { rc(box, h('div', { class: 'vazio2' }, icon('enviar', 28), h('b', null, 'Nenhum pedido ao gerente'), h('p', null, 'Em Cadastro › Quem monta, escolha "O gerente da loja" e use o botão Pedir ao gerente na escala.'))); return; }
      rc(box, ...l.map((x) => h('div', { class: 'card es-ped' }, h('div', { class: 'es-row' }, h('b', null, `${dm(x.dados.ini)} a ${dm(x.dados.fim)}`), h('span', { class: 'pill ' + ({ aberto: 'amber', enviado: 'blue', aprovado: 'green', devolvido: 'red' }[x.status] || '') }, { aberto: 'Aguardando o gerente', enviado: 'Enviada · confira', aprovado: 'Aprovada', devolvido: 'Devolvida' }[x.status] || x.status)),
        h('small', { class: 'muted' }, `Criado em ${new Date(x.criado_em).toLocaleDateString('pt-BR')}${x.enviado_em ? ' · enviado em ' + new Date(x.enviado_em).toLocaleString('pt-BR') : ''}`),
        x.status === 'enviado' && x.proposta ? h('div', { class: 'es-row', style: { marginTop: '8px' } }, h('button', { class: 'btn ghost sm', onclick: () => { st.ini = x.dados.ini; st.fim = x.dados.fim; const g = x.proposta.grade; st.res = { dias: x.proposta.dias, grade: g, ...conferir({ ...x.dados, ...C, ini: x.dados.ini, fim: x.dados.fim }, g, x.proposta.dias) }; st.aba = 'montar'; pinta(); } }, 'Ver e ajustar'),
          h('button', { class: 'btn primary sm', onclick: async () => { try { await S.store.escalaLinkStatus(x.codigo, 'aprovado', ''); st.ini = x.dados.ini; st.fim = x.dados.fim; st.res = { dias: x.proposta.dias, grade: x.proposta.grade, ...conferir({ ...C, ini: x.dados.ini, fim: x.dados.fim, feriados: x.dados.feriados }, x.proposta.grade, x.proposta.dias) }; await salvarEscala(st.res); st.aba = 'montar'; pinta(); } catch (e) { toast(e.message); } } }, 'Aprovar e salvar'),
          h('button', { class: 'btn ghost sm', onclick: async () => { const ta = h('textarea', { class: 'input', rows: 3, placeholder: 'O que precisa mudar' }); const fe = abrirModal('Devolver ao gerente', [ta], [['Devolver', async () => { try { await S.store.escalaLinkStatus(x.codigo, 'devolvido', ta.value.trim()); fe(); telaGerente().then((t) => rc(corpo, abasEl(), t)); } catch (e) { toast(e.message); } }, 'primary']]); } }, 'Devolver com comentário')) : null)));
    })();
    return box;
  }
  async function telaSalvas() {
    const l = (await S.store.modulosFeitos(emp.id, 'escala').catch(() => [])).filter((r) => r.dados?.grade);
    if (!l.length) return h('div', { class: 'vazio2' }, icon('pend', 28), h('b', null, 'Nenhuma escala salva'), h('p', null, 'Monte uma escala e toque em Salvar escala.'));
    return h('div', { class: 'mgrid' }, ...l.map((r) => h('button', { class: 'mcard', type: 'button', onclick: () => { st.ini = r.dados.ini; st.fim = r.dados.fim; st.salvaId = r.id; st.res = { dias: r.dados.dias, grade: r.dados.grade, ...conferir(cfgDoPeriodo(), r.dados.grade, r.dados.dias) }; st.aba = 'montar'; pinta(); } },
      h('div', { class: 'mch' }, h('b', null, `${dm(r.dados.ini)} a ${dm(r.dados.fim)}`), h('span', { class: 'pill ' + (r.resultado?.erros ? 'red' : 'green') }, r.resultado?.erros ? `${r.resultado.erros} a corrigir` : 'Regras ok')),
      h('div', { class: 'mck' }, h('small', null, 'Faixas com falta de gente'), h('strong', null, String(r.resultado?.buracos ?? 0))))));
  }
  const abasEl = () => h('div', { class: 'seg', style: { marginBottom: '14px' } }, ...[['montar', 'Escala'], ['cadastro', 'Cadastro'], ['salvas', 'Salvas'], ...(C.quemMonta === 'gerente' ? [['gerente', 'Pedidos ao gerente']] : [])].map(([k, t]) => h('button', { class: st.aba === k ? 'on' : '', id: 'es-aba-' + k, onclick: () => { st.aba = k; pinta(); } }, t)));
  async function pinta() { const t = st.aba === 'cadastro' ? telaCadastro() : st.aba === 'salvas' ? await telaSalvas() : st.aba === 'gerente' ? await telaGerente() : telaMontar(); rc(corpo, abasEl(), t); }
  await pinta();
  void confirmar; void compLonga; void minDe;
  return h('div', null, cabecalho('Escala de trabalho', `${emp.estabelecimento || emp.razao} · o apura. monta as folgas e os turnos e confere as regras (CLT, reforma e EC 141/2026)`), corpo);
}
