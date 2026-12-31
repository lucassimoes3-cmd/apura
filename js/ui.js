// apura. — utilitários de interface
// Todo texto vindo de dados é inserido como texto (nunca como HTML).
// nulos e falsos não viram texto (replaceChildren/append escreveriam “null” na tela)
if (typeof Element !== 'undefined') for (const m of ['replaceChildren', 'append', 'prepend']) {
  for (const P of [Element.prototype, DocumentFragment.prototype]) {
    const orig = P[m]; if (!orig || orig.__apura) continue;
    const f = function (...k) { return orig.apply(this, k.filter((x) => x != null && x !== false)); }; f.__apura = true; P[m] = f;
  }
}

// celular: tabelas simples (cabeçalho de uma linha, sem colspan nem campos) ganham rótulos e viram cartões empilhados
export function rotularTabelas(raiz = document) {
  for (const t of raiz.querySelectorAll('table.tbl, .tcard table, .nftab table, table.nftab')) {
    if (t.dataset.rot === '0' || (t.classList.contains('res') && t.querySelector(':scope > tfoot')) || t.closest('.printarea, .rpprev, .overlay')) continue;
    const ths = [...t.querySelectorAll(':scope > thead > tr:first-child > th')];
    if (!ths.length || t.querySelector(':scope > thead > tr + tr, [colspan]:not([data-vazio]), input:not([type=checkbox]), select, textarea')) { t.dataset.rot = '0'; continue; }
    const rot = ths.map((x) => (x.innerText || x.textContent || '').trim());
    for (const tr of t.querySelectorAll(':scope > tbody > tr')) { if (tr.firstElementChild?.hasAttribute('data-rot')) continue; [...tr.children].forEach((td, k) => td.setAttribute('data-rot', rot[k] || '')); }
    t.dataset.rot = '1'; t.classList.add('cartoes');
  }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  let tm = null;
  const ob = new MutationObserver(() => { clearTimeout(tm); tm = setTimeout(() => { if (innerWidth <= 760) rotularTabelas(); }, 120); });
  const liga = () => ob.observe(document.body, { childList: true, subtree: true });
  if (document.body) liga(); else addEventListener('DOMContentLoaded', liga);
}

// toque com resposta: no Android o celular vibra de leve ao tocar num botão, aba ou cartão (iPhone não permite vibrar pelo navegador)
if (typeof document !== 'undefined' && typeof navigator !== 'undefined' && navigator.vibrate && matchMedia?.('(hover: none)').matches) {
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    const alvo = e.target.closest?.('.btn, .ctabs button, .seg > button, .tabs > button, .clic, .di, .dcard, .ca-sv, .ca-li, .cli-esc, .mcard, a[id^="nav-"]');
    if (alvo && !alvo.disabled) try { navigator.vibrate(alvo.matches('.btn.primary, .btn.forte') ? 14 : 8); } catch { /* */ }
  }, { passive: true });
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v; // usado SOMENTE com SVG fixo do próprio sistema
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  add(el, kids);
  if (tag === 'table' && attrs?.['data-ord']) tabelaOrdenavel(el, attrs['data-ord']);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else if (k instanceof Node) el.appendChild(k);
    else el.appendChild(document.createTextNode(String(k)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// --------- ícones (SVG fixos, sem dados do usuário) ---------
const I = {
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6.4-6.4"/><circle cx="16" cy="9" r=".9" fill="currentColor"/>',
  pend: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8.5 15l2.5 2.5 4.5-4.5"/>',
  front: '<path d="M2 7h11v9H2zM13 10h4l4 4v2h-8z"/><circle cx="6.5" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  sped: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  nfse: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z"/><path d="M9 8h6M9 12h6"/>',
  hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  conf: '<path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 10h1M14 10h1M9 14h1M14 14h1M10 21v-3h4v3"/>',
  mestre: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  suporte: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.2-4.4A8 8 0 1 1 21 12z"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5M12 16h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  cart: '<path d="M3 4h3l2.4 11h10.2L21 7H7"/><circle cx="10" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z"/>',
  baixar: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19h14"/>',
  cert: '<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M8 8h8M8 11h5"/><circle cx="16" cy="17" r="2.5"/><path d="m14.6 19-.6 2.5 2-1 2 1-.6-2.5"/>',
  fix: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.4-.4-2.4z"/>',
  raio: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.4-3.3 2.6-5.2 5.5-5.2s5.1 1.9 5.5 5.2"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17 13.9c2 .5 3.3 2.2 3.5 5.1"/>',
  audit: '<path d="M9 3h6l1 2h3v16H5V5h3z"/><path d="M9 13l2 2 4-4"/>',
  decl: '<path d="M4 6h6l2 2h8v11H4z"/><path d="M8 13h8M8 16h5"/>',
  contrib: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h6M9 15h6M9 18h4"/>',
  preench: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M13 7l4 4"/>',
  chev: '<path d="M15 6l-6 6 6 6"/>',
  clipe: '<path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15 7.6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  tarefa: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 2v4M16 2v4M8 12.5l2.5 2.5L16 9.5"/>',
  alerta: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  termo: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/><circle cx="16.5" cy="16.5" r="0"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h4"/>',
  celular: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
  enviar: '<path d="M21 3 10 14"/><path d="M21 3 14.5 21l-4.5-7-7-4.5z"/>',
  caixa: '<path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
  pagar: '<path d="M6 3h9l4 4v14H6z"/><path d="M12.5 9.5h-2a1.5 1.5 0 0 0 0 3h1.5a1.5 1.5 0 0 1 0 3H9.5M11.25 8v1.5M11.25 15.5V17"/>',
  msg: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  arquivo: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  parcela: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12l6 6"/>',
  dinheiro: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
  lixo: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  sair: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sino: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
};
export function icon(name, size = 19, stroke = 'currentColor', sw = 1.9) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', stroke); s.setAttribute('stroke-width', sw);
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = I[name] || '';
  return s;
}

// --------- formatação ---------
export const fmtMoeda = (n) => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const soDigitos = (s) => String(s || '').replace(/\D/g, '');
export function fmtCNPJ(c) {
  const d = soDigitos(c);
  return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d;
}
export function cnpjValido(c) {
  const d = soDigitos(c);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    const pesos = len === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2];
    const soma = pesos.reduce((acc, p, i) => acc + Number(d[i]) * p, 0);
    const r = soma % 11; return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}
const MESES = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESES_L = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
// competência = 'AAAA-MM'
export const compLabel = (c) => { const [a, m] = c.split('-'); return `${MESES[+m - 1]}/${a}`; };
export const compLonga = (c) => { const [a, m] = c.split('-'); return `${MESES_L[+m - 1]}/${a}`; };
export const compBarra = (c) => { const [a, m] = c.split('-'); return `${m}/${a}`; };
export function compSoma(c, n) { const [a, m] = c.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
export function compPadrao() { const d = new Date(); return compSoma(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, -1); }
export const compParaData = (c) => `${c}-01`;
export function fmtData(iso) { if (!iso) return '—'; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${a}`; }
export function fmtDataHora(iso) { const d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
export function diasAte(iso) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round((new Date(a, m - 1, d) - hoje) / 86400000);
}
export function iniciais(nome) { const p = String(nome || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase(); }

// --------- toast e modal ---------
let toastT;
export function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.appendChild(t);
  clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200);
}
export function confirmar({ titulo, texto, ok = 'Confirmar', cancelar = 'Cancelar', perigo = false }) {
  return new Promise((res) => {
    const fechar = (v) => { ov.remove(); document.removeEventListener('keydown', esc); res(v); };
    const esc = (e) => { if (e.key === 'Escape') fechar(false); };
    const ov = h('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) fechar(false); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('h3', null, titulo), h('p', null, texto),
        h('div', { class: 'acts' },
          h('button', { class: 'btn ghost', onclick: () => fechar(false) }, cancelar),
          h('button', { class: 'btn ' + (perigo ? 'danger' : 'primary'), onclick: () => fechar(true) }, ok))));
    document.addEventListener('keydown', esc);
    document.body.appendChild(ov);
    ov.querySelector('.btn.' + (perigo ? 'danger' : 'primary')).focus();
  });
}

// logo (usa os arquivos do usuário, sem fundo)
export function logoImg(escuro, cls = 'logo') {
  return h('img', { class: cls, src: escuro ? '/assets/logo-escuro.svg' : '/assets/logo.svg', alt: 'apura.' });
}

// ---------------------------------------------------------------- tabelas que ordenam ao clicar no título da coluna
// a ordem escolhida fica lembrada (por tabela). Linhas "det" (detalhe aberto) e "cont" (continuação) andam junto com a linha de cima;
// linhas "grp" (cabeçalho de nota) separam blocos: a ordem vale dentro de cada bloco.
const ORD_K = 'apura.u.ord.';
export function ordemSalva(chave) { try { return JSON.parse(localStorage.getItem(ORD_K + chave) || 'null'); } catch { return null; } }
const textoCel = (td) => { if (!td) return ''; if (td.dataset?.ord !== undefined) return td.dataset.ord; const f = td.firstElementChild; return ((f && f.textContent) || td.textContent || '').trim(); };
export function numeroCel(t) {
  const s = String(t ?? '').trim();
  const d = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (d) return Number(d[3] + d[2] + d[1]);
  const m = s.match(/^(\d{2})\/(\d{4})$/); if (m) return Number(m[2] + m[1]);
  const x = s.replace(/R\$|\s|%/g, ''); if (!/^-?[\d.]+(,\d+)?$/.test(x)) return null;
  return Number(x.replace(/\./g, '').replace(',', '.'));
}
export function compararTexto(a, b) { return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }); }
export function tabelaOrdenavel(table, chave, { aoMudar } = {}) {
  const ths = [...(table.tHead?.rows[0]?.cells || [])]; const tb = table.tBodies[0];
  if (!tb || !ths.length) return table;
  const rot = (th) => th.textContent.replace(/[▲▼]/g, '').trim();
  const extra = (tr) => tr.classList.contains('det') || tr.classList.contains('cont');
  const numerica = (i) => { let n = 0, t = 0; for (const tr of tb.rows) { if (tr.classList.contains('grp') || extra(tr)) continue; const v = textoCel(tr.cells[i]); if (!v || v === '—') continue; t++; if (numeroCel(v) !== null) n++; } return t > 0 && n / t >= 0.8; };
  let st = ordemSalva(chave);
  const idx = () => (st ? ths.findIndex((th) => rot(th) === st.col) : -1);
  const marcar = () => ths.forEach((th, i) => { th.querySelector('.sa')?.remove(); if (i === idx()) th.append(h('span', { class: 'sa' }, st.dir === 'asc' ? '▲' : '▼')); th.classList.toggle('on', i === idx()); });
  const ordenar = () => {
    const i = idx(); if (i < 0) return;
    const num = numerica(i); const mult = st.dir === 'asc' ? 1 : -1;
    const val = (tr) => { const t = textoCel(tr.cells[i]); if (!t || t === '—') return null; return num ? numeroCel(t) : t; };
    const blocos = [[]]; // cada bloco: [cabeçalho grp?, unidades...]
    for (const tr of [...tb.rows]) {
      if (tr.classList.contains('grp')) { blocos.push([tr]); continue; }
      const b = blocos[blocos.length - 1];
      if (extra(tr) && b.length && Array.isArray(b[b.length - 1])) b[b.length - 1].push(tr); else b.push([tr]);
    }
    const frag = document.createDocumentFragment();
    for (const b of blocos) {
      const cab = b[0] && !Array.isArray(b[0]) ? b.shift() : null; if (cab) frag.append(cab);
      b.map((u, k) => ({ u, k, v: val(u[0]) })).sort((x, y) => {
        if (x.v === null || y.v === null) return x.v === null && y.v === null ? x.k - y.k : x.v === null ? 1 : -1;
        const c = num ? x.v - y.v : compararTexto(x.v, y.v);
        return c ? c * mult : x.k - y.k;
      }).forEach(({ u }) => frag.append(...u));
    }
    tb.append(frag);
  };
  ths.forEach((th, i) => {
    if (!rot(th)) return;
    th.classList.add('sortable'); th.title = 'Clique para ordenar';
    th.addEventListener('click', () => {
      st = idx() === i ? { col: rot(th), dir: st.dir === 'asc' ? 'desc' : 'asc' } : { col: rot(th), dir: th.classList.contains('r') ? 'desc' : 'asc' };
      try { localStorage.setItem(ORD_K + chave, JSON.stringify(st)); } catch { /* */ }
      if (aoMudar) { aoMudar(st); return; }
      ordenar(); marcar();
    });
  });
  marcar(); if (!aoMudar) ordenar();
  return table;
}

// janela montada à mão (sem abrirModal): × no canto, Esc e, se quiser, clique fora para fechar
export function janelaFechavel(ov, fechar, { fora = true, x = true } = {}) {
  const esc = (e) => {
    if (!ov.isConnected) { document.removeEventListener('keydown', esc); return; }
    if (e.key === 'Escape' && [...document.querySelectorAll('.overlay')].at(-1) === ov) fechar();
  };
  document.addEventListener('keydown', esc);
  if (fora) ov.addEventListener('click', (e) => { if (e.target === ov) fechar(); });
  const m = ov.querySelector('.modal');
  if (x && m && !m.querySelector('.x')) m.prepend(h('button', { class: 'x x-canto', type: 'button', 'aria-label': 'Fechar', title: 'Fechar', onclick: fechar }, '×'));
  return ov;
}
