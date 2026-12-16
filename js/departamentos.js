// apura. — departamentos (Fiscal, Controladoria e Departamento Pessoal); a chave interna de Controladoria continua 'compras'
// Tela inicial de escolha (na cor da marca) e o tema de cada departamento (menu em tom claro da cor dele).
import { h } from './ui.js';

export const DEPTOS = {
  fiscal: { nome: 'Fiscal', curto: 'Fiscal', sub: 'Fronteira, SPED, NFS-e e Auditoria' },
  compras: { nome: 'Controladoria', curto: 'Controladoria', sub: 'Compras, custos e resultado' },
  dp: { nome: 'Departamento Pessoal', curto: 'Dep. Pessoal', sub: 'Ponto, funcionários e integração com a folha' },
};
export const deptoValido = (k) => (k in DEPTOS ? k : 'fiscal');
// empresa sem a informação vale para os dois departamentos
export const empresaNoDepto = (e, k) => !Array.isArray(e?.departamentos) || !e.departamentos.length || e.departamentos.includes(k);
// atividade sem departamento é do Fiscal (as que já existiam)
export const atividadeNoDepto = (a, k) => (a?.alcance?.depto || 'fiscal') === k;

export function aplicarTema(k) {
  document.body.classList.remove('dep-fiscal', 'dep-dp', 'dep-compras', 'dep-home');
  document.body.classList.add(k ? 'dep-' + k : 'dep-home');
}

// ilustrações em traço (mesmo traço e altura nas duas)
const ILU = {
  fiscal: `<svg viewBox="0 0 120 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="22" y="10" width="56" height="74" rx="7" fill="var(--ilu-f)"/>
    <path d="M40 26h58l14 14v58a7 7 0 0 1-7 7H47a7 7 0 0 1-7-7z" fill="#fff"/><path d="M98 26v14h14"/>
    <path d="M52 50h34M52 62h40M52 74h22"/><path d="M80 94l16-18"/><circle cx="81" cy="78" r="3.4"/><circle cx="95" cy="92" r="3.4"/></g></svg>`,
  compras: `<svg viewBox="0 0 130 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M10 18h16l12 52h58l12-38H34" fill="#fff"/><path d="M38 70l-4 14h66"/><circle cx="46" cy="96" r="7" fill="var(--ilu-f)"/><circle cx="90" cy="96" r="7" fill="var(--ilu-f)"/>
    <path d="M56 46h30M60 32v28" /><rect x="96" y="8" width="26" height="26" rx="6" fill="var(--ilu-f)"/><path d="M103 21h12M109 15v12"/></g></svg>`,
  dp: `<svg viewBox="0 0 150 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="36" cy="40" r="13" fill="var(--ilu-f)"/><path d="M14 92c0-15 10-24 22-24s22 9 22 24z" fill="var(--ilu-f)"/>
    <circle cx="114" cy="40" r="13" fill="var(--ilu-f)"/><path d="M92 92c0-15 10-24 22-24s22 9 22 24z" fill="var(--ilu-f)"/>
    <circle cx="75" cy="34" r="16" fill="#fff"/><path d="M45 100c0-19 13-31 30-31s30 12 30 31z" fill="#fff"/><path d="M68 70l7 9 7-9"/></g></svg>`,
};

const saudacao = () => { const hr = new Date().getHours(); return hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite'; };

/**
 * Tela inicial: escolher o departamento. resumo(k) → Promise<{texto, cor}> com a situação de cada um.
 */
export function telaDepartamentos({ root, nome, logo, menuConta, entrar, resumo, fixo, aoFixar, animar = false }) {
  const cartoes = Object.entries(DEPTOS).map(([k, d], i) => {
    const sit = h('small', { class: 'dsit' }, '…');
    resumo(k).then((r) => { sit.textContent = r.texto; sit.className = 'dsit ' + (r.cor || ''); }).catch(() => { sit.textContent = ''; });
    const b = h('button', { class: 'dcard', id: 'dep-' + k, type: 'button', onclick: () => escolher(k, b) },
      h('span', { class: 'iw', html: ILU[k] }), h('b', null, d.nome), sit, h('span', { class: 'dgo' }, 'Entrar →'), h('kbd', null, String(i + 1)));
    return b;
  });
  let saindo = false;
  function escolher(k, b) {
    if (saindo) return; saindo = true;
    b?.classList.add('escolhido'); home.classList.add('saindo');
    document.removeEventListener('keydown', tecla);
    setTimeout(() => entrar(k), 180);
  }
  const tecla = (e) => { if (e.target.closest?.('input,textarea')) return; const k = Object.keys(DEPTOS)[Number(e.key) - 1]; if (k) escolher(k, cartoes[Number(e.key) - 1]); };
  document.addEventListener('keydown', tecla);
  const frase = `${saudacao()}, ${(nome || '').trim().split(' ')[0] || 'bem-vindo'}.`;
  // abertura: só uma vez por login; letras entram em sequência (agrupadas por palavra para não quebrar no meio)
  const palavras = frase.split(' ');
  const titulo = animar ? h('h1', { 'aria-label': frase }, ...palavras.flatMap((w, wi) => [wi ? ' ' : null, h('span', { class: 'hw', 'aria-hidden': 'true' }, ...[...w].map((ch, ci) => h('span', { class: 'hl', style: { animationDelay: `${0.34 + (palavras.slice(0, wi).join(' ').length + (wi ? 1 : 0) + ci) * 0.022}s` } }, ch)))]).filter(Boolean)) : h('h1', null, frase);
  cartoes.forEach((c, i) => c.style.setProperty('--i', i));
  const chk = h('input', { type: 'checkbox', checked: !!fixo, onchange: (e) => aoFixar(e.target.checked) });
  const home = h('div', { id: 'home' },
    h('div', { class: 'htop' }, h('div', { class: 'hbrand' }, logo), menuConta),
    h('div', { class: 'hcorpo' },
      titulo,
      h('p', { class: 'hsub' }, 'Escolha um departamento para começar.'),
      h('div', { class: 'dgrid' }, ...cartoes),
      h('label', { class: 'hfix' }, chk, 'Abrir sempre no último departamento usado')));
  if (animar && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    home.classList.add('intro');
    const pula = () => { home.classList.add('pulou'); home.removeEventListener('pointerdown', pula, true); };
    home.addEventListener('pointerdown', pula, true);
    setTimeout(() => { home.classList.remove('intro'); home.removeEventListener('pointerdown', pula, true); }, 2400);
  }
  root.replaceChildren(home);
}
