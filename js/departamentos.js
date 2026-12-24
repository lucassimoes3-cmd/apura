// apura. — departamentos (Fiscal, Controladoria e Departamento Pessoal); a chave interna de Controladoria continua 'compras'
// Tela inicial de escolha (na cor da marca) e o tema de cada departamento (menu em tom claro da cor dele).
import { h } from './ui.js';

export const DEPTOS = {
  fiscal: { nome: 'Fiscal', curto: 'Fiscal', sub: 'Fronteira, SPED, NFS-e e Auditoria' },
  compras: { nome: 'Controladoria', curto: 'Controladoria', sub: 'Compras, custos e resultado' },
  dp: { nome: 'Departamento Pessoal', curto: 'Dep. Pessoal', sub: 'Ponto, funcionários e integração com a folha' },
  financeiro: { nome: 'Financeiro', curto: 'Financeiro', sub: 'Contas a pagar e receber, fluxo de caixa e bancos' },
  cliente: { nome: 'Área do Cliente', curto: 'Área do Cliente', sub: 'Guias, comunicados e acesso dos clientes' },
};
export const deptoValido = (k) => (k in DEPTOS ? k : 'fiscal');
// empresa sem a informação vale para os dois departamentos
export const empresaNoDepto = (e, k) => k === 'cliente' || k === 'financeiro' || !Array.isArray(e?.departamentos) || !e.departamentos.length || e.departamentos.includes(k);
// atividade sem departamento é do Fiscal (as que já existiam)
export const atividadeNoDepto = (a, k) => (a?.alcance?.depto || 'fiscal') === k;

export function aplicarTema(k) {
  document.body.classList.remove('dep-fiscal', 'dep-dp', 'dep-compras', 'dep-cliente', 'dep-financeiro', 'dep-home');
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
  financeiro: `<svg viewBox="0 0 130 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="10" y="30" width="80" height="54" rx="8" fill="#fff"/><path d="M10 46h80"/><rect x="20" y="60" width="22" height="10" rx="3" fill="var(--ilu-f)"/>
    <circle cx="96" cy="64" r="24" fill="var(--ilu-f)"/><path d="M96 50v28M104 56c-2-3-5-4-8-4-4 0-7 2-7 5 0 7 15 4 15 11 0 3-3 5-8 5-3 0-6-1-8-4"/><path d="M30 18l10-10 10 10M40 8v18"/></g></svg>`,
  cliente: `<svg viewBox="0 0 130 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="40" y="6" width="50" height="98" rx="10" fill="#fff"/><path d="M58 94h14"/><rect x="48" y="18" width="34" height="12" rx="3" fill="var(--ilu-f)"/>
    <rect x="48" y="38" width="15" height="14" rx="3"/><rect x="67" y="38" width="15" height="14" rx="3"/><path d="M48 62h34M48 72h24"/>
    <path d="M100 30h16a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-6l-7 7v-7h-3a6 6 0 0 1-6-6" fill="var(--ilu-f)"/><path d="M8 52l14-14 14 14M14 46v20h16V46" /></g></svg>`,
};

const saudacao = () => { const hr = new Date().getHours(); return hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite'; };

/**
 * Tela inicial: escolher o departamento. resumo(k) → Promise<{texto, cor}> com a situação de cada um.
 * animar: 'abertura' (logo depois do login: abertura coreografada), 'direto' (F5: entra sem animação)
 * ou false (voltando de um departamento: a entrada suave de sempre).
 */
export function telaDepartamentos({ root, nome, logo, menuConta, entrar, resumo, animar = false }) {
  const abertura = animar === 'abertura' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sits = [];
  const cartoes = Object.entries(DEPTOS).map(([k, d], i) => {
    // na abertura a linha da situação fica vazia e aparece com um esmaecer quando chega (nada troca no meio do movimento)
    const sit = h('small', { class: 'dsit' }, abertura ? '' : '…');
    sits.push([k, sit]);
    const b = h('button', { class: 'dcard', id: 'dep-' + k, type: 'button', onclick: () => escolher(k, b) },
      h('span', { class: 'iw', html: ILU[k] }), h('b', null, d.nome), sit, h('span', { class: 'dgo' }, 'Entrar →'), h('kbd', null, String(i + 1)));
    return b;
  });
  let pediu = false;
  const pedirResumos = () => {
    if (pediu) return; pediu = true;
    for (const [k, sit] of sits) {
      resumo(k).then((r) => { sit.textContent = r.texto; sit.className = 'dsit ' + (r.cor || '') + (abertura ? ' chegou' : ''); }).catch(() => { sit.textContent = ''; });
    }
  };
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
  // na abertura a saudação entra palavra por palavra (letra por letra mudava o espaçamento no fim e dava um pulo)
  const palavras = frase.split(' ');
  const palavra = (w, wi) => { const s = h('span', { class: 'hw' }, w); s.style.setProperty('--w', wi); return s; };
  const titulo = abertura ? h('h1', null, ...palavras.flatMap((w, wi) => [wi ? ' ' : null, palavra(w, wi)]).filter(Boolean)) : h('h1', null, frase);
  cartoes.forEach((c, i) => c.style.setProperty('--i', i));
  const home = h('div', { id: 'home', class: abertura ? 'intro' : animar ? 'direto' : '' },
    h('div', { class: 'htop' }, h('div', { class: 'hbrand' }, logo), menuConta),
    h('div', { class: 'hcorpo' },
      titulo,
      h('p', { class: 'hsub' }, 'Escolha um departamento para começar.'),
      h('div', { class: 'dgrid' }, ...cartoes)));
  root.replaceChildren(home);
  if (!abertura) { pedirResumos(); return; }
  // abertura: uma animação só (≈1,2 s), que começa depois da fonte e do layout prontos.
  // No fim a tela fica exatamente como a tela parada ('direto'), então nada se mexe quando a animação termina.
  let fim = null;
  const terminar = () => {
    if (!home.classList.contains('intro')) return;
    clearTimeout(fim); home.removeEventListener('pointerdown', pula, true);
    home.classList.remove('intro', 'play'); home.classList.add('direto');
    pedirResumos();
  };
  const pula = () => terminar();
  home.addEventListener('pointerdown', pula, true);
  const comecar = () => {
    if (!home.isConnected || !home.classList.contains('intro')) return;
    void home.offsetHeight; // layout pronto antes do 1º quadro
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!home.classList.contains('intro')) return;
      home.classList.add('play');
      fim = setTimeout(terminar, DURACAO_ABERTURA + 80);
    }));
  };
  const fontes = document.fonts?.ready || Promise.resolve();
  Promise.race([fontes, new Promise((r) => setTimeout(r, 500))]).then(comecar, comecar);
}
export const DURACAO_ABERTURA = 1340; // ms: último (4º) cartão termina em 0,36 + 3 × 0,11 + 0,62 s (ver app.css)
