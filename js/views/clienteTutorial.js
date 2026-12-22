// apura. — Área do Cliente: passo a passo para usar como aplicativo (iPhone ou Android) e ligar as notificações
import { h, icon, toast } from '../ui.js';
import { ativarPush, pushEstado, instalado, ehIphone } from '../push.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
// destaque de cada imagem (em % da imagem): onde tocar
const IOS = [
  { img: '/assets/tutorial/ios-1.jpg', t: 'Toque no botão de menu', s: 'No Safari, o botão com três linhas fica na barra de endereço, embaixo da tela.', alvo: [20.2, 33.6, 11.8, 41.2] },
  { img: '/assets/tutorial/ios-2.jpg', t: 'Toque em Compartilhar', s: 'É a segunda opção do menu.', alvo: [8.1, 29.3, 67.6, 9.8] },
  { img: '/assets/tutorial/ios-3.jpg', t: 'Toque em Ver Mais', s: 'Na fileira de baixo, o último botão (a setinha).', alvo: [74.2, 68.1, 16.9, 25.7] },
  { img: '/assets/tutorial/ios-4.jpg', t: 'Toque em Adicionar à Tela de Início', s: 'Depois confirme em Adicionar, no canto de cima. Pronto: o ícone fica na tela do celular.', alvo: [6.1, 70.4, 51.5, 7.3] },
];
const ANDROID = [
  { t: 'Toque nos três pontinhos', s: 'No Chrome, no canto de cima, à direita.', desenho: 'pontos' },
  { t: 'Toque em Instalar app', s: 'Em alguns celulares aparece “Adicionar à tela inicial”.', desenho: 'instalar' },
  { t: 'Confirme em Instalar', s: 'O ícone fica na tela do celular e abre direto na sua área.', desenho: 'confirmar' },
];
const desenhoAndroid = (k) => h('div', { class: 'tu-and' },
  h('div', { class: 'tu-andbar' }, h('span', { class: 'tu-url' }, 'apuraweb.com.br'), h('span', { class: 'tu-pts' + (k === 'pontos' ? ' alvo' : '') }, '⋮')),
  k === 'pontos' ? null : h('div', { class: 'tu-andmenu' }, ...(k === 'instalar' ? ['Nova guia', 'Histórico', 'Downloads', 'Instalar app', 'Configurações'] : []).map((x) => h('div', { class: x === 'Instalar app' ? 'alvo' : '' }, x)),
    k === 'confirmar' ? h('div', { class: 'tu-andok' }, h('b', null, 'Instalar app?'), h('div', null, h('span', null, 'Cancelar'), h('span', { class: 'alvo' }, 'Instalar'))) : null));

// abre o passo a passo por cima do app; aoFim() quando fechar
export function tutorialInstalar({ root = document.body, P, store, pedidoInstalar = null, aoFim = null }) {
  let sis = ehIphone() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : null;
  let i = 0;
  const caixa = h('div', { class: 'tu-cx' });
  const ov = h('div', { class: 'tu', role: 'dialog', 'aria-label': 'Usar como aplicativo' }, caixa);
  if (P) { ov.style.setProperty('--ca-topo', P.topo); ov.style.setProperty('--ca-dest', P.destaque); }
  const fechar = () => { ov.classList.add('sai'); setTimeout(() => ov.remove(), 220); try { localStorage.setItem('apura.cli.tutorial', '1'); } catch { /* */ } aoFim?.(); };
  const pontos = (n) => h('div', { class: 'tu-dots' }, ...Array.from({ length: n }, (_, k) => h('i', { class: k === i ? 'on' : '' })));
  const topo = (t) => h('div', { class: 'tu-top' }, h('b', null, t), h('button', { type: 'button', class: 'tu-x', 'aria-label': 'Fechar', id: 'tu-fechar', onclick: fechar }, '×'));
  const passoNotif = () => {
    const est = pushEstado();
    const erro = h('div', { class: 'tu-erro', id: 'tu-erro', role: 'alert', hidden: true });
    rc(caixa, topo('Avisos no celular'),
      h('div', { class: 'tu-notif' }, h('span', { class: 'tu-sino' }, icon('sino', 30)),
        h('b', null, 'Receba os avisos do escritório'),
        h('p', null, 'Guia nova, resposta do escritório, nota pronta e comunicados chegam como notificação, mesmo com o app fechado.'),
        est === 'instalar' ? h('p', { class: 'tu-obs' }, 'No iPhone, as notificações funcionam depois de instalar o app na Tela de Início. Abra pelo ícone e ative em Menu › Notificações.') : null,
        est === 'bloqueado' ? h('p', { class: 'tu-obs' }, 'As notificações estão bloqueadas neste celular. Libere em Ajustes › Notificações e volte aqui.') : null,
        est === 'ligado' ? h('p', { class: 'tu-obs' }, 'As notificações já estão permitidas neste celular.') : null,
        est === 'sem' ? h('p', { class: 'tu-obs' }, 'Este navegador não recebe notificações. No celular, use o Safari (iPhone) ou o Chrome (Android).') : null, erro),
      h('div', { class: 'tu-acts' },
        ['pedir', 'ligado'].includes(est) ? h('button', { type: 'button', class: 'ca-bt pri lg', id: 'tu-notif-on', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Ativando…'; erro.textContent = ''; erro.hidden = true;
          try { await ativarPush(store, 'cliente'); toast('Notificações ativadas neste aparelho.'); rc(caixa, topo('Avisos no celular'), h('div', { class: 'tu-notif' }, h('span', { class: 'ca-ok-anim' }, '✓'), h('b', null, 'Notificações ativadas'), h('p', null, 'Pronto: os avisos do escritório chegam neste celular.')), h('div', { class: 'tu-acts' }, h('button', { type: 'button', class: 'ca-bt pri lg', id: 'tu-ok', onclick: fechar }, 'Concluir'))); }
          catch (er) { erro.textContent = er.message || 'Não foi possível ativar agora. Tente de novo.'; erro.hidden = false; b.disabled = false; b.textContent = 'Tentar de novo'; }
        } }, est === 'ligado' ? 'Ativar de novo neste aparelho' : 'Ativar notificações') : null,
        h('button', { type: 'button', class: 'ca-bt lg', id: 'tu-depois', onclick: fechar }, est === 'ligado' ? 'Concluir' : 'Agora não')));
  };
  const desenha = () => {
    if (!sis) {
      rc(caixa, topo('Use como aplicativo'),
        h('p', { class: 'tu-sub' }, 'Instale no celular: o ícone fica na tela inicial e abre direto na sua área, sem digitar endereço.'),
        h('div', { class: 'tu-sis' },
          h('button', { type: 'button', class: 'tu-op', id: 'tu-ios', onclick: () => { sis = 'ios'; i = 0; desenha(); } }, h('b', null, 'iPhone'), h('small', null, 'Safari')),
          h('button', { type: 'button', class: 'tu-op', id: 'tu-android', onclick: () => { sis = 'android'; i = 0; desenha(); } }, h('b', null, 'Android'), h('small', null, 'Chrome'))),
        h('div', { class: 'tu-acts' }, h('button', { type: 'button', class: 'ca-bt lg', onclick: fechar }, 'Agora não')));
      return;
    }
    const L = sis === 'ios' ? IOS : ANDROID;
    if (i >= L.length) { passoNotif(); return; }
    const p = L[i];
    const figura = p.img
      ? h('div', { class: 'tu-fig' }, h('img', { src: p.img, alt: p.t, draggable: false }), h('span', { class: 'tu-alvo', style: { left: p.alvo[0] + '%', top: p.alvo[1] + '%', width: p.alvo[2] + '%', height: p.alvo[3] + '%' } }))
      : h('div', { class: 'tu-fig' }, desenhoAndroid(p.desenho));
    rc(caixa, topo(sis === 'ios' ? 'Instalar no iPhone' : 'Instalar no Android'),
      h('div', { class: 'tu-passo', key: i }, h('div', { class: 'tu-ph' }, h('span', { class: 'tu-n' }, String(i + 1)), h('span', null, h('b', null, p.t), h('small', null, p.s))), figura),
      i === 0 && sis === 'ios' ? h('small', { class: 'tu-obs' }, 'Use o Safari. Em iPhones mais antigos, o botão Compartilhar (quadrado com a seta) fica direto na barra de baixo.') : null,
      i === 0 && sis === 'android' && pedidoInstalar?.() ? h('button', { type: 'button', class: 'ca-bt pri lg', id: 'tu-instalar-ja', onclick: async () => { const ok = await pedidoInstalar(true); if (ok) { i = L.length; desenha(); } } }, 'Instalar agora') : null,
      pontos(L.length + 1),
      h('div', { class: 'tu-acts' },
        h('button', { type: 'button', class: 'ca-bt lg', onclick: () => { if (i === 0) { sis = null; desenha(); } else { i--; desenha(); } } }, 'Voltar'),
        h('button', { type: 'button', class: 'ca-bt pri lg', id: 'tu-prox', onclick: () => { i++; desenha(); } }, i === L.length - 1 ? 'Já instalei' : 'Próximo')));
  };
  // já instalado: só falta ligar as notificações
  if (instalado()) i = 99;
  if (instalado()) sis = sis || 'ios';
  desenha();
  root.appendChild(ov);
  return { fechar };
}
