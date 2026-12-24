// apura. — página do gerente (link avulso /e/CODIGO): monta a escala da unidade e envia ao escritório.
// Sem login e sem acesso a mais nada: só os funcionários, setores e turnos que o escritório mandou neste link.
import { h, toast } from '../ui.js';
import { montarEscala, conferir, DIAS_SEMANA } from '../dp/escala.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const dm = (d) => d.split('-').reverse().slice(0, 2).join('/');
const CORES = ['#1F4B8F', '#6E56CF', '#0E8F8F', '#B4236B', '#C4572A', '#17724E', '#7A5AF8', '#9A5B00'];

export async function telaEscalaGerente(root, store, codigo) {
  const caixa = h('div', { class: 'eg' });
  rc(root, caixa);
  let L = null;
  try { L = await store.escalaLerPublico(codigo); } catch (e) { L = null; void e; }
  if (!L) { rc(caixa, h('div', { class: 'eg-msg' }, h('h2', null, 'Link expirado'), h('p', null, 'Este link de escala expirou ou não existe. Peça um novo ao escritório.'))); return; }
  const C = L.dados; const cor = (id) => CORES[Math.max(0, (C.turnos || []).findIndex((t) => t.id === id)) % CORES.length];
  const tur = Object.fromEntries((C.turnos || []).map((t) => [t.id, t]));
  let res = L.proposta?.grade ? { dias: L.proposta.dias, grade: L.proposta.grade, ...conferir(C, L.proposta.grade, L.proposta.dias) } : montarEscala(C);
  const enviado = L.status === 'enviado' || L.status === 'aprovado';
  const pinta = () => {
    const erros = res.alertas.filter((a) => a.nivel === 'erro');
    const fs = (C.funcs || []).filter((f) => f.ativo !== false);
    const trocar = (f, d) => {
      if (enviado) return; const x = res.grade[f.id][d]; if (x.t === 'FE' || x.t === 'X') return;
      const ops = [...(f.turnos?.length ? f.turnos : (C.turnos || []).map((t) => t.id)), 'F']; const at = x.t === 'T' ? x.turno : 'F'; const nx = ops[(ops.indexOf(at) + 1) % ops.length];
      res.grade[f.id][d] = nx === 'F' ? { t: 'F' } : { t: 'T', turno: nx }; try { navigator.vibrate?.(6); } catch { /* */ }
      Object.assign(res, conferir(C, res.grade, res.dias)); pinta();
    };
    const tab = h('div', { class: 'es-wrap' }, h('table', { class: 'es-grade', 'data-rot': '0' },
      h('thead', null, h('tr', null, h('th', { class: 'es-nome' }, 'Funcionário'), ...res.dias.map((d) => { const w = new Date(d + 'T12:00').getDay(); return h('th', { class: 'es-d' + (w === 0 ? ' dom' : '') }, h('small', null, DIAS_SEMANA[w].slice(0, 1)), d.slice(8, 10)); }))),
      h('tbody', null, ...(C.setores || []).flatMap((s) => { const l = fs.filter((f) => f.setor === s.id); return l.length ? [h('tr', { class: 'es-st' }, h('td', { colspan: String(res.dias.length + 1) }, s.nome)), ...l.map((f) => h('tr', null, h('td', { class: 'es-nome' }, h('b', null, f.nome)),
        ...res.dias.map((d) => { const x = res.grade[f.id]?.[d] || { t: 'F' }; const t = x.t === 'T' ? tur[x.turno] : null; return h('td', { class: 'es-c es-' + x.t + (enviado ? '' : ' clic'), style: t ? { background: cor(x.turno) } : null, onclick: () => trocar(f, d) }, t ? (t.nome || 'T').slice(0, 1).toUpperCase() : x.t === 'F' ? 'F' : x.t === 'FE' ? 'Fé' : '·'); })))] : []; }))));
    rc(caixa,
      h('div', { class: 'eg-top' }, h('small', null, 'Escala de trabalho'), h('h2', null, C.empresa || 'Unidade'), h('p', null, `De ${dm(C.ini)} a ${dm(C.fim)}`)),
      L.status === 'devolvido' && L.comentario ? h('div', { class: 'msg warn slim' }, h('b', null, 'O escritório pediu para ajustar: '), L.comentario) : null,
      enviado ? h('div', { class: 'msg ok slim' }, L.status === 'aprovado' ? 'O escritório aprovou esta escala. Obrigado!' : 'Escala enviada. O escritório vai conferir e aprovar.') : h('p', { class: 'eg-ajuda' }, 'O apura. já montou uma sugestão. Toque numa célula para trocar o turno ou a folga. As regras são conferidas na hora.'),
      h('div', { class: 'es-leg' }, ...(C.turnos || []).map((t) => h('span', null, h('i', { style: { background: cor(t.id) } }), `${(t.nome || 'T').slice(0, 1).toUpperCase()} = ${t.nome} ${t.ini}–${t.fim}`)), h('span', null, h('i', { class: 'f' }), 'F = folga')),
      tab,
      erros.length ? h('div', { class: 'card es-lista' }, h('b', null, 'Ajuste antes de enviar'), h('ul', null, ...erros.slice(0, 20).map((a) => h('li', { class: 'erro' }, a.texto)))) : null,
      enviado ? null : h('button', { class: 'btn primary lg eg-env', id: 'eg-enviar', disabled: !!erros.length, onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await store.escalaEnviarPublico(codigo, { dias: res.dias, grade: res.grade }); L.status = 'enviado'; toast('Escala enviada ao escritório ✓'); pinta(); } catch (err) { toast(err.message); e.currentTarget.disabled = false; }
      } }, erros.length ? `Corrija ${erros.length} ponto${erros.length > 1 ? 's' : ''} para enviar` : 'Enviar ao escritório'),
      h('div', { class: 'eg-by' }, 'by ', h('b', null, h('span', { class: 'ca-by-a' }, 'a'), 'puraweb')));
  };
  pinta();
}
