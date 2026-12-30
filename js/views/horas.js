// apura. — DP · Horas: banco de horas por funcionário (mês a mês) e horas extras, domingos e feriados por loja.
// Tudo sai dos cartões de ponto já importados na Auditoria de ponto (nada é digitado de novo).
import { h, icon, toast, compLonga } from '../ui.js';
import { paraMin, fmtHora, trabalhou, chaveFunc } from '../fiscal/ponto.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';

const mins = (s) => paraMin(s) ?? 0;
const nomeLoja = (c) => (String(c.depto || '').trim() || 'Sem departamento');
// um cartão: o que conta para o banco e para o relatório da loja
export function resumoCartao(c) {
  const t = c.totais || {};
  const ex50 = mins(t.ex50), ex100 = mins(t.ex100), faltas = mins(t.faltas), noturno = mins(t.not);
  // saldo do mês: o do Secullum quando vem; senão extras menos faltas
  const saldo = paraMin(t.saldo) ?? (ex50 + ex100 - faltas);
  const trab = trabalhou; // mesmo critério da Auditoria de ponto e do arquivo da folha
  const domingos = (c.dias || []).filter((d) => d.domingo && trab(d)).length;
  const feriados = (c.dias || []).filter((d) => d.fer && trab(d)).length;
  return { ex50, ex100, faltas, noturno, saldo, domingos, feriados };
}

// junta as competências: banco acumulado por funcionário e totais por loja do mês escolhido
export function montarHoras(regs, comp) {
  const porMes = regs.filter((r) => Array.isArray(r.dados?.cartoes)).map((r) => ({ comp: String(r.competencia).slice(0, 7), cartoes: r.dados.cartoes })).sort((a, b) => a.comp.localeCompare(b.comp));
  const banco = new Map(); // chave do funcionário → { nome, loja, meses: {comp: saldo}, acumulado }
  for (const M of porMes) {
    if (M.comp > comp) continue;
    for (const c of M.cartoes) {
      const k = chaveFunc(c); const r = resumoCartao(c);
      const b = banco.get(k) || { nome: c.nome, loja: nomeLoja(c), funcao: c.funcao || '', meses: {}, acumulado: 0 };
      b.meses[M.comp] = (b.meses[M.comp] || 0) + r.saldo; b.acumulado += r.saldo; b.loja = nomeLoja(c); b.funcao = c.funcao || b.funcao; banco.set(k, b);
    }
  }
  const doMes = porMes.find((M) => M.comp === comp)?.cartoes || [];
  const lojas = new Map();
  for (const c of doMes) {
    const r = resumoCartao(c); const L = lojas.get(nomeLoja(c)) || { loja: nomeLoja(c), pessoas: 0, ex50: 0, ex100: 0, noturno: 0, faltas: 0, domingos: 0, feriados: 0 };
    L.pessoas++; for (const k of ['ex50', 'ex100', 'noturno', 'faltas', 'domingos', 'feriados']) L[k] += r[k]; lojas.set(L.loja, L);
  }
  const meses = porMes.map((M) => M.comp).filter((c) => c <= comp).slice(-6);
  return { banco: [...banco.values()].sort((a, b) => b.acumulado - a.acumulado), lojas: [...lojas.values()].sort((a, b) => (b.ex50 + b.ex100) - (a.ex50 + a.ex100)), meses, temMes: doMes.length > 0 };
}

export async function viewHoras({ S, cabecalho }) {
  const emp = S.empresa;
  const regs = await S.store.modulosFeitos(emp.id, 'ponto').catch(() => []);
  const H = montarHoras(regs, S.comp);
  let aba = 'lojas'; let limite = 40 * 60; // alerta de banco acumulado acima de 40h
  const corpo = h('div');
  const hh = (m) => fmtHora(m) || '0:00';
  const sinal = (m) => h('b', { class: 'num ' + (m > 0 ? 'hpos' : m < 0 ? 'hneg' : '') }, (m > 0 ? '+' : '') + hh(m));
  const desenha = () => {
    if (!regs.some((r) => r.dados?.cartoes?.length)) { corpo.replaceChildren(h('div', { class: 'vazio2' }, icon('clock', 28), h('b', null, 'Nenhum cartão de ponto importado'), h('p', null, 'Importe os cartões na Auditoria de ponto: o banco de horas e o relatório por loja saem sozinhos daqui.'))); return; }
    const seg = h('div', { class: 'seg' }, ...[['lojas', 'Por loja'], ['banco', 'Banco de horas']].map(([k, t]) => h('button', { class: aba === k ? 'on' : '', id: 'hr-aba-' + k, onclick: () => { aba = k; desenha(); } }, t)));
    if (aba === 'lojas') {
      const T = H.lojas.reduce((t, L) => { for (const k of ['ex50', 'ex100', 'noturno', 'domingos', 'feriados', 'faltas']) t[k] = (t[k] || 0) + L[k]; return t; }, {});
      corpo.replaceChildren(seg,
        !H.temMes ? h('div', { class: 'msg info slim', style: { marginTop: '12px' } }, `Sem cartões de ponto em ${compLonga(S.comp)}. Troque a competência no topo.`) : h('div', null,
          h('div', { class: 'nfks seis', style: { marginTop: '12px' } },
            h('div', { class: 'nfk' }, h('small', null, 'Horas extras 50%'), h('b', null, hh(T.ex50)), h('em', null, 'no mês')),
            h('div', { class: 'nfk' }, h('small', null, 'Horas extras 100%'), h('b', null, hh(T.ex100)), h('em', null, 'domingos e feriados')),
            h('div', { class: 'nfk' }, h('small', null, 'Adicional noturno'), h('b', null, hh(T.noturno)), h('em', null, 'das 22h às 5h')),
            h('div', { class: 'nfk' }, h('small', null, 'Domingos trabalhados'), h('b', null, String(T.domingos)), h('em', null, 'dias somados')),
            h('div', { class: 'nfk' }, h('small', null, 'Feriados trabalhados'), h('b', null, String(T.feriados)), h('em', null, 'dias somados')),
            h('div', { class: 'nfk' }, h('small', null, 'Faltas'), h('b', null, hh(T.faltas)), h('em', null, 'horas no mês'))),
          h('div', { class: 'tcard', style: { marginTop: '12px' } }, h('table', { class: 'tbl' },
            h('thead', null, h('tr', null, h('th', null, 'Loja / departamento'), h('th', { class: 'r' }, 'Pessoas'), h('th', { class: 'r' }, 'Extra 50%'), h('th', { class: 'r' }, 'Extra 100%'), h('th', { class: 'r' }, 'Noturno'), h('th', { class: 'r' }, 'Domingos'), h('th', { class: 'r' }, 'Feriados'), h('th', { class: 'r' }, 'Faltas'))),
            h('tbody', null, ...H.lojas.map((L) => h('tr', null, h('td', null, h('b', null, L.loja)), h('td', { class: 'r num' }, String(L.pessoas)), h('td', { class: 'r num' }, hh(L.ex50)), h('td', { class: 'r num' }, hh(L.ex100)), h('td', { class: 'r num' }, hh(L.noturno)), h('td', { class: 'r num' }, String(L.domingos)), h('td', { class: 'r num' }, String(L.feriados)), h('td', { class: 'r num' }, hh(L.faltas)))))))));
    } else {
      const acima = H.banco.filter((b) => b.acumulado > limite).length;
      corpo.replaceChildren(seg,
        h('div', { class: 'hr-lim' }, h('span', { class: 'small' }, 'Avisar quem passar de'), h('input', { class: 'input', type: 'number', min: '1', value: limite / 60, style: { width: '80px' }, oninput: (e) => { limite = (Number(e.target.value) || 40) * 60; desenha(); } }), h('span', { class: 'small' }, 'horas no banco')),
        acima ? h('div', { class: 'msg warn slim' }, `${acima} funcionário${acima > 1 ? 's' : ''} com mais de ${limite / 60}h acumuladas no banco.`) : null,
        h('div', { class: 'tcard', style: { marginTop: '10px' } }, h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Loja'), ...H.meses.map((m) => h('th', { class: 'r' }, m.slice(5, 7) + '/' + m.slice(2, 4))), h('th', { class: 'r' }, 'Saldo acumulado'))),
          h('tbody', null, ...H.banco.map((b) => h('tr', { class: b.acumulado > limite ? 'hr-alto' : '' }, h('td', null, h('b', null, b.nome), b.funcao ? h('div', { class: 'small muted' }, b.funcao) : null), h('td', null, b.loja),
            ...H.meses.map((m) => h('td', { class: 'r num' }, b.meses[m] != null ? (b.meses[m] > 0 ? '+' : '') + hh(b.meses[m]) : '—')), h('td', { class: 'r' }, sinal(b.acumulado))))))));
    }
  };
  const excel = () => {
    const abas = [
      { nome: 'Por loja', titulo: `${emp.razao} · Horas por loja · ${compLonga(S.comp)}`, colunas: [{ titulo: 'Loja / departamento', w: 34 }, { titulo: 'Pessoas' }, { titulo: 'Extra 50%' }, { titulo: 'Extra 100%' }, { titulo: 'Noturno' }, { titulo: 'Domingos' }, { titulo: 'Feriados' }, { titulo: 'Faltas' }],
        linhas: H.lojas.map((L) => [L.loja, L.pessoas, fmtHora(L.ex50), fmtHora(L.ex100), fmtHora(L.noturno), L.domingos, L.feriados, fmtHora(L.faltas)]) },
      { nome: 'Banco de horas', titulo: `${emp.razao} · Banco de horas até ${compLonga(S.comp)}`, colunas: [{ titulo: 'Funcionário', w: 36 }, { titulo: 'Loja', w: 24 }, ...H.meses.map((m) => ({ titulo: m.slice(5, 7) + '/' + m.slice(0, 4) })), { titulo: 'Acumulado' }],
        linhas: H.banco.map((b) => [b.nome, b.loja, ...H.meses.map((m) => (b.meses[m] != null ? fmtHora(b.meses[m]) : '')), fmtHora(b.acumulado)]) },
    ];
    try { baixar(gerarXlsx(abas), `Horas e banco ${S.comp} - ${emp.razao.slice(0, 30)}.xlsx`); } catch (e) { toast(e.message); }
  };
  desenha();
  return h('div', null, cabecalho('Horas e banco de horas', `${emp.razao} · horas extras, domingos e feriados por loja e o saldo de cada funcionário`, [h('button', { class: 'btn ghost sm', id: 'hr-excel', onclick: excel }, icon('baixar', 14), 'Excel')]), corpo);
}
