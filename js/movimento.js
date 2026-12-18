// apura. — movimento: transições do site todo (só visual; não mexe em dados nem cálculos)
import { h } from './ui.js';

const calmo = () => { try { return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// ---- saída animada: modais, avisos e menus suspensos saem do mesmo jeito que entram
const SAI = { overlay: 260, toast: 240, dropdown: 200 };
const EL = globalThis.Element;
const removerOriginal = EL.prototype.remove;
EL.prototype.remove = function remover() {
  const cl = this.classList;
  const k = cl && Object.keys(SAI).find((c) => cl.contains(c));
  if (!k || !this.isConnected || cl.contains('saindo') || calmo()) { removerOriginal.call(this); return; }
  cl.add('saindo');
  setTimeout(() => removerOriginal.call(this), SAI[k]);
};

// ---- esqueleto enquanto a tela carrega (aparece só se demorar)
export const esqueleto = () => h('div', { class: 'skel', 'aria-label': 'Carregando' },
  h('i', { class: 's1' }), h('i', { class: 's2' }), h('div', { class: 's3' }, h('i'), h('i'), h('i')), h('i', { class: 's4' }));

// ---- entrada de uma tela: esmaece e sobe; na 1ª visita, linhas em cascata e números contando
const vistas = new Set();
const LINHAS = 'tbody tr, .pit, .crow, .prow, .aitem, .rev, .clist > *';
export function entrada(c, chave) {
  const el = c.firstElementChild; if (!el || calmo()) return;
  el.classList.add('vin');
  const primeira = !vistas.has(chave); vistas.add(chave);
  if (!primeira) return;
  let i = 0;
  for (const r of el.querySelectorAll(LINHAS)) {
    if (i >= 16) break;
    if (!r.offsetParent) continue;
    r.style.setProperty('--i', String(i++)); r.classList.add('casc');
    r.addEventListener('animationend', () => { r.classList.remove('casc'); r.style.removeProperty('--i'); }, { once: true });
  }
  el.querySelectorAll('.val .v, .kpi .v').forEach(contar);
}
// números do painel contam até o total (formato pt-BR mantido; termina no valor exato)
function contar(n) {
  const txt = n.textContent.trim();
  const m = txt.match(/^(R\$\s?)?(-?[\d.]+)(,(\d{2}))?$/); if (!m) return;
  const alvo = Number(m[2].replace(/\./g, '') + (m[3] ? '.' + m[4] : ''));
  if (!Number.isFinite(alvo) || Math.abs(alvo) < 1) return;
  const dec = m[3] ? 2 : 0; const pre = m[1] || '';
  const fmt = (v) => pre + v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const t0 = performance.now(); const dur = 520;
  const passo = (t) => {
    if (!n.isConnected) return;
    const p = Math.max(0, Math.min(1, (t - t0) / dur)); const e = 1 - Math.pow(1 - p, 3);
    n.textContent = p < 1 ? fmt(alvo * e) : txt;
    if (p < 1) requestAnimationFrame(passo);
  };
  n.textContent = fmt(0); requestAnimationFrame(passo);
}

// ---- abas e filtros: um fundo que desliza até a opção escolhida (lembra de onde veio, mesmo se a tela foi redesenhada)
const ultimaPos = new Map();
const chaveSeg = (s) => [...s.children].filter((b) => b.tagName === 'BUTTON').map((b) => b.textContent.trim()).join('|');
function posicionar(s, animar) {
  const bts = [...s.children].filter((b) => b.tagName === 'BUTTON');
  const on = bts.find((b) => b.classList.contains('on'));
  let ind = s.querySelector(':scope > .ind');
  if (!on || !on.offsetWidth) { if (ind) ind.style.opacity = '0'; return; }
  if (!ind) { ind = h('span', { class: 'ind sem', 'aria-hidden': 'true' }); s.prepend(ind); }
  const k = chaveSeg(s);
  // posição relativa antes de medir: sem isso a 1ª medida sai do lugar (pílula desalinhada)
  const primeira = !s.classList.contains('vivo'); if (primeira) s.classList.add('vivo');
  const alvo = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, ht: on.offsetHeight };
  const aplica = (p) => { ind.style.width = p.w + 'px'; ind.style.height = p.ht + 'px'; ind.style.transform = `translate(${p.x}px, ${p.y}px)`; ind.style.opacity = '1'; };
  const antes = ultimaPos.get(k);
  if (primeira) {
    ind.classList.add('sem'); aplica(antes && animar ? antes : alvo); void ind.offsetWidth;
    ind.classList.remove('sem'); if (antes && animar) aplica(alvo);
  } else aplica(alvo);
  ultimaPos.set(k, alvo);
}

// ---- item que acabou de ser marcado como feito: risca e esmaece (só na hora em que muda)
const FEITO = [['.aitem', 'done'], ['.rev', 'feito']];
let antesFeitos = new Set(), antesAbertos = new Set();
const chaveLinha = (el) => (el.querySelector('b')?.textContent || el.textContent).trim().slice(0, 90);
function marcarFeitos() {
  const feitos = new Set(), abertos = new Set();
  for (const [sel, cls] of FEITO) for (const el of document.querySelectorAll('#content ' + sel)) {
    const k = sel + chaveLinha(el);
    if (el.classList.contains(cls)) {
      feitos.add(k);
      if (!antesFeitos.has(k) && antesAbertos.has(k) && !calmo()) { el.classList.add('recem-feito'); setTimeout(() => el.classList.remove('recem-feito'), 600); }
    } else abertos.add(k);
  }
  antesFeitos = feitos; antesAbertos = abertos;
}

// ---- quando uma ação muda uma lista, as linhas que ficam deslizam até o novo lugar (em vez de pular)
const LISTA = '#content .pit, #content .aitem, #content .rev, #content .crow';
let fotos = null, fotoAte = 0;
function fotografar() {
  const m = new Map(); let n = 0;
  for (const el of document.querySelectorAll(LISTA)) { if (++n > 250) return; const k = chaveLinha(el); if (!m.has(k)) m.set(k, el.getBoundingClientRect().top); }
  fotos = m; fotoAte = performance.now() + 2500;
}
function deslizar() {
  if (!fotos || performance.now() > fotoAte || calmo()) return;
  const usados = new Set();
  for (const el of document.querySelectorAll(LISTA)) {
    const k = chaveLinha(el); if (usados.has(k) || !fotos.has(k)) continue; usados.add(k);
    const dy = fotos.get(k) - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 2 || Math.abs(dy) > 600) continue;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  fotos = null;
}
document.addEventListener('pointerdown', (e) => { if (e.target.closest?.('#content button, .overlay button, #content .pit, #content .aitem')) fotografar(); }, true);

// ---- um observador só, que roda uma vez por quadro
let agendado = false;
function quadro() {
  agendado = false;
  document.querySelectorAll('.seg, .tabs').forEach((s) => posicionar(s, true));
  marcarFeitos(); deslizar();
}
export function iniciarMovimento() {
  new MutationObserver(() => { if (!agendado) { agendado = true; requestAnimationFrame(quadro); } })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => document.querySelectorAll('.seg.vivo, .tabs.vivo').forEach((s) => posicionar(s, false)));
}
