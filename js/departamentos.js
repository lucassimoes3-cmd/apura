// apura. — departamentos (Fiscal, Monitoramento, Controladoria, Departamento Pessoal, Financeiro e Área do Cliente); a chave interna de Controladoria continua 'compras'
// Tela inicial de escolha (na cor da marca) e o tema de cada departamento (menu em tom claro da cor dele).
import { h } from './ui.js';

export const DEPTOS = {
  // ordem por importância: Fiscal, Pessoal, Monitoramento, Controladoria, Financeiro; a Área do Cliente fica por último, em destaque
  fiscal: { nome: 'Fiscal', curto: 'Fiscal', sub: 'Fronteira, SPED, NFS-e e Auditoria' },
  dp: { nome: 'Departamento Pessoal', curto: 'Dep. Pessoal', sub: 'Ponto, funcionários e integração com a folha' },
  monit: { nome: 'Monitoramento', curto: 'Monitoramento', sub: 'Notas capturadas, entradas e certidões' },
  compras: { nome: 'Controladoria', curto: 'Controladoria', sub: 'Compras, custos e resultado' },
  financeiro: { nome: 'Financeiro', curto: 'Financeiro', sub: 'Contas a pagar e receber, fluxo de caixa e bancos' },
  cliente: { nome: 'Área do Cliente', curto: 'Área do Cliente', sub: 'Guias, comunicados e acesso dos clientes' },
};
export const deptoValido = (k) => (k in DEPTOS ? k : 'fiscal');
// empresa sem a informação vale para os dois departamentos
export const empresaNoDepto = (e, k) => k === 'cliente' || k === 'financeiro' || k === 'monit' || !Array.isArray(e?.departamentos) || !e.departamentos.length || e.departamentos.includes(k);
// atividade sem departamento é do Fiscal (as que já existiam)
export const atividadeNoDepto = (a, k) => (a?.alcance?.depto || 'fiscal') === k;

export function aplicarTema(k) {
  document.body.classList.remove('dep-fiscal', 'dep-dp', 'dep-compras', 'dep-cliente', 'dep-financeiro', 'dep-monit', 'dep-home');
  document.body.classList.add(k ? 'dep-' + k : 'dep-home');
}

// ilustrações em traço (mesmo traço e altura nas duas)
const ILU = {
  fiscal: `<svg viewBox="0 0 120 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="22" y="10" width="56" height="74" rx="7" fill="var(--ilu-f)"/>
    <path d="M40 26h58l14 14v58a7 7 0 0 1-7 7H47a7 7 0 0 1-7-7z" fill="#fff"/><path d="M98 26v14h14"/>
    <path d="M52 50h34M52 62h40M52 74h22"/><path d="M80 94l16-18"/><circle cx="81" cy="78" r="3.4"/><circle cx="95" cy="92" r="3.4"/></g></svg>`,
  monit: `<svg viewBox="0 0 130 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="58" cy="56" r="42" fill="none"/><circle cx="58" cy="56" r="26" fill="var(--ilu-f)"/><circle cx="58" cy="56" r="10"/><path d="M58 56l30-30"/>
    <circle cx="76" cy="44" r="4" fill="currentColor"/><circle cx="42" cy="70" r="3" fill="currentColor"/><rect x="92" y="62" width="30" height="38" rx="5" fill="var(--ilu-f)"/><path d="M99 74h16M99 84h16M99 94h9"/></g></svg>`,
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

// atalhos de cada departamento (telas do escritório: abrem já dentro do departamento)
const ATALHOS = {
  fiscal: [['pendencias', 'Pendências'], ['agenda', 'Agenda'], ['empresas', 'Empresas']],
  monit: [['entradas', 'Controle de entradas'], ['captura', 'Captura de notas'], ['certidoes', 'Certidões'], ['fornecedores', 'Fornecedores'], ['empresas', 'Empresas']],
  compras: [['pendencias', 'Pendências'], ['empresas', 'Empresas']],
  dp: [['pendencias', 'Pendências'], ['agenda', 'Agenda'], ['empresas', 'Empresas']],
  financeiro: [],
  cliente: [['cli_guias', 'Guias'], ['cli_pedidos', 'Pedidos dos clientes'], ['cli_msgs', 'Mensagens']],
};
const EM_BREVE = [['contabil', 'Contábil']];
const dataLonga = () => { const s = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };

/**
 * Tela inicial: os departamentos lado a lado, fechados ao entrar. Cada um mostra numa bolinha laranja quantas
 * pendências urgentes tem; ao clicar, abre embaixo o quadro dele (pendências agrupadas, botão para entrar e atalhos).
 * resumo(k) → Promise<{texto, cor, n, grupos:[{nome, n}]}>. entrar(k, vista) abre o departamento.
 * animar: 'abertura' (logo depois do login), 'direto' (F5) ou false (voltando de um departamento).
 */
// Logo do escritório num quadrado: a imagem (aparada, sem fundo branco em volta) ou as iniciais enquanto não há logo.
// logo: url, Promise<url> ou vazio. larga: logo bem mais larga que alta ganha mais espaço (não fica ilegível).
export function logoEsc(nome, logo, classe = '') {
  const ini = String(nome || '?').trim().split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const box = h('span', { class: 'elogo ini ' + classe, 'aria-hidden': 'true' }, ini);
  Promise.resolve(logo).then((src) => {
    if (!src) return;
    const im = h('img', { src, alt: '' });
    im.onload = () => { box.classList.remove('ini'); if (im.naturalWidth > im.naturalHeight * 1.8) box.classList.add('larga'); box.replaceChildren(im); };
  }).catch(() => {});
  return box;
}

export function telaDepartamentos({ root, nome, logo, menuConta, entrar, resumo, animar = false, compTexto = '', cabEsc = null, extras = [], escritorios = null }) {
  const abertura = animar === 'abertura' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dados = {}; const badges = {};
  let aberto = null;
  const chaves = Object.keys(DEPTOS);
  const abas = chaves.map((k, i) => {
    const badge = h('span', { class: 'dbadge', 'aria-hidden': 'true' });
    badges[k] = badge;
    const b = h('button', { class: 'deptab', id: 'dep-' + k, type: 'button', role: 'tab', 'aria-selected': 'false', 'aria-controls': 'dpainel', onclick: () => alterna(k) },
      h('span', { class: 'iw', html: ILU[k] }), k === 'cliente' ? h('span', { class: 'dnome' }, h('b', null, 'Área do Cliente'), h('small', null, 'o app do seu cliente')) : h('span', { class: 'dnome' }, k === 'dp' ? 'Pessoal' : DEPTOS[k].nome), badge, h('kbd', null, String(i + 1)));
    if (k === 'cliente') b.classList.add('cli-dest');
    b.style.setProperty('--i', i);
    return b;
  });
  const breve = EM_BREVE.map(([k, n], j) => { const b = h('div', { class: 'deptab breve', id: 'dep-' + k, title: 'Em breve' }, h('span', { class: 'iw', html: ILU_BREVE }), h('span', { class: 'dnome' }, n), h('span', { class: 'embreve' }, 'em breve')); b.style.setProperty('--i', chaves.length + j); return b; });
  const painel = h('div', { class: 'dpainel', id: 'dpainel', role: 'tabpanel', hidden: true });
  const dica = h('p', { class: 'ddica' }, 'Clique num departamento para ver as pendências.');
  // escritorios: tela de escolha (cartões dos escritórios); só a Área do Cliente fica ativa ao lado da saudação
  const modoEsc = Array.isArray(escritorios);
  if (modoEsc) dica.hidden = true;

  function desenhaPainel(k) {
    const d = DEPTOS[k]; const r = dados[k];
    const atalhos = ATALHOS[k] || [];
    const esq = h('div', { class: 'dp-esq' },
      h('h2', null, d.nome), h('p', { class: 'dp-sub' }, d.sub),
      h('div', { class: 'dp-acoes' },
        h('button', { class: 'btn primary', id: 'dp-abrir', onclick: () => sair(k) }, `Abrir ${d.curto}`),
        ...atalhos.map(([v, t]) => h('button', { class: 'btn ghost', onclick: () => sair(k, v) }, t))));
    let dir;
    if (!r) dir = h('div', { class: 'dp-caixa carregando' }, h('span', { class: 'spin' }), 'Conferindo as pendências…');
    else if (r.n > 0) {
      dir = h('div', { class: 'dp-caixa urg' },
        h('div', { class: 'dp-num' }, h('span', { class: 'dp-ic', html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 10v4.2M12 16.9v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' }),
          h('b', null, String(r.n)), h('span', null, r.rotulo || (r.n > 1 ? 'pendências urgentes' : 'pendência urgente'))),
        r.grupos?.length ? h('ul', { class: 'dp-lista' }, ...r.grupos.slice(0, 6).map((g) => h('li', null, h('span', { class: 'dp-qt' }, String(g.n)), h('span', null, g.nome))),
          r.grupos.length > 6 ? h('li', { class: 'mais' }, `e mais ${r.grupos.length - 6} tipo(s)`) : null) : null,
        h('button', { class: 'dp-ver', onclick: () => sair(k, k === 'cliente' ? 'cli_inicio' : 'pendencias') }, k === 'cliente' ? 'Ver novidades →' : 'Ver pendências →'));
    } else if (r.acao) {
      dir = h('div', { class: 'dp-caixa passo' }, h('div', null, h('b', null, r.texto), h('small', null, r.sub || '')), h('button', { class: 'btn primary', id: 'dp-passo', onclick: r.acao[1] }, r.acao[0]));
    } else dir = h('div', { class: 'dp-caixa ok' }, h('span', { class: 'dp-ok' }, '✓'), h('div', null, h('b', null, r.texto || 'Em dia'), h('small', null, k === 'financeiro' ? 'Contas, fluxo de caixa e bancos' : 'Nenhuma pendência urgente agora.')));
    painel.replaceChildren(h('div', { class: 'dp-in' }, esq, h('div', { class: 'dp-div' }), dir));
  }
  function alterna(k) {
    if (aberto === k) { fecha(); return; }
    aberto = k;
    abas.forEach((b) => { const on = b.id === 'dep-' + k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    desenhaPainel(k); painel.hidden = false; dica.hidden = true;
    painel.classList.remove('abre'); void painel.offsetWidth; painel.classList.add('abre');
  }
  function fecha() { aberto = null; painel.hidden = true; dica.hidden = false; abas.forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-selected', 'false'); }); }

  let pediu = false;
  const pedirResumos = () => {
    if (pediu) return; pediu = true;
    for (const k of modoEsc ? ['cliente'] : chaves) {
      resumo(k).then((r) => {
        dados[k] = r; const n = Number(r?.n || 0);
        badges[k].textContent = n ? (n > 99 ? '99+' : String(n)) : ''; badges[k].classList.toggle('tem', !!n); badges[k].title = n ? `${n} pendência(s) urgente(s)` : '';
        if (k === 'cliente') { const dn = abas.find((b) => b.id === 'dep-cliente')?.querySelector('.dnome'); dn?.querySelector('.cli-chips')?.remove();
          const gs = (r?.grupos || []).filter((g) => g.n); if (dn && gs.length) dn.append(h('span', { class: 'cli-chips' }, ...gs.map((g) => h('span', null, `${g.n} ${g.nome.toLowerCase()}`)))); }
        if (aberto === k) desenhaPainel(k);
      }).catch(() => { dados[k] = { texto: '', n: 0 }; if (aberto === k) desenhaPainel(k); });
    }
  };
  let saindo = false;
  function sair(k, vista) {
    if (saindo) return; saindo = true;
    home.classList.add('saindo'); document.removeEventListener('keydown', tecla);
    setTimeout(() => entrar(k, vista), 160);
  }
  const tecla = (e) => {
    if (e.target.closest?.('input,textarea,.modal')) return;
    if (e.key === 'Escape' && aberto) { fecha(); return; }
    if (e.key === 'Enter' && aberto && !e.target.closest?.('.dpainel, .hme')) { e.preventDefault(); sair(aberto); return; }
    if (modoEsc) return;
    const k = chaves[Number(e.key) - 1]; if (k) alterna(k);
  };
  document.addEventListener('keydown', tecla);
  const frase = `${saudacao()}, ${(nome || '').trim().split(' ')[0] || 'bem-vindo'}.`;
  const palavras = frase.split(' ');
  const palavra = (w, wi) => { const s = h('span', { class: 'hw' }, w); s.style.setProperty('--w', wi); return s; };
  const titulo = abertura ? h('h1', null, ...palavras.flatMap((w, wi) => [wi ? ' ' : null, palavra(w, wi)]).filter(Boolean)) : h('h1', null, frase);
  const home = h('div', { id: 'home', class: (abertura ? 'intro' : animar ? 'direto' : '') + ' novo' },
    h('div', { class: 'htop' }, h('div', { class: 'hbrand' }, logo), menuConta),
    h('div', { class: 'hcorpo' },
      // Área do Cliente em destaque na altura da saudação; os departamentos ficam sozinhos na linha de baixo
      h('div', { class: 'hcab' }, cabEsc ? h('div', { class: 'hsaud hesc' }, cabEsc) : h('div', { class: 'hsaud' }, titulo, h('p', { class: 'hsub' }, dataLonga() + (compTexto ? ` · competência ${compTexto}` : ''))), ...abas.filter((b) => b.id === 'dep-cliente')),
      modoEsc ? painel : null,
      modoEsc ? h('div', { class: 'escs-tit' }, 'Escritórios') : h('div', { class: 'dtabs', role: 'tablist', 'aria-label': 'Departamentos' }, ...abas.filter((b) => b.id !== 'dep-cliente'), ...breve, ...extras),
      modoEsc ? h('div', { class: 'escs', id: 'escs' }, ...escritorios.map((c, i) => {
        const el = h('button', { type: 'button', class: 'esccard ' + (c.classe || ''), id: c.id, onclick: () => { if (c.direto) { c.onclick(); return; } if (saindo) return; saindo = true; home.classList.add('saindo'); document.removeEventListener('keydown', tecla); setTimeout(c.onclick, 140); } },
          c.semLogo ? null : logoEsc(c.nome, c.logo, c.icone ? 'simb' : ''), h('span', { class: 'ectx' }, h('b', null, c.nome), c.sub ? h('small', null, c.sub) : null));
        if (c.icone) el.querySelector('.elogo').replaceChildren(c.icone);
        if (c.badge) { const bd = h('span', { class: 'ecbadge' }); el.append(bd); Promise.resolve(c.badge).then((n) => { if (n) { bd.textContent = n > 99 ? '99+' : String(n); bd.title = `${n} novidade(s) dos clientes`; bd.classList.add('tem'); } }).catch(() => {}); }
        el.style.setProperty('--i', i); return el;
      })) : null,
      modoEsc ? null : painel, modoEsc ? null : dica));
  root.replaceChildren(home);
  if (!abertura) { pedirResumos(); return; }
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
    void home.offsetHeight;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!home.classList.contains('intro')) return;
      home.classList.add('play');
      fim = setTimeout(terminar, DURACAO_ABERTURA + 80);
    }));
  };
  const fontes = document.fonts?.ready || Promise.resolve();
  Promise.race([fontes, new Promise((r) => setTimeout(r, 500))]).then(comecar, comecar);
}
export const DURACAO_ABERTURA = 1100; // ms: última aba termina em 0,30 + 5 × 0,06 + 0,5 s (ver app.css)
const ILU_BREVE = `<svg viewBox="0 0 120 110" class="ilu" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
  <rect x="18" y="12" width="84" height="88" rx="9" fill="#fff"/><path d="M34 34h52M34 50h52M34 66h30"/><circle cx="84" cy="80" r="12" fill="var(--ilu-f)"/><path d="M84 74v6l4 3"/></g></svg>`;
