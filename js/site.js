// apura. — site de apresentação: abertura em movimento (3D leve), app do cliente com a marca ao vivo, departamentos com
// "Ver mais", etapas com a tela presa, simulador da Fronteira, formulário antes do WhatsApp, vídeo de 1 minuto e termos.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
const NUM_WHATS = '5583998871630';

// ---------------------------------------------------------------- janelas (formulário, vídeo, ver mais, termos)
let ultimoFoco = null;
function abre(id) { ultimoFoco = document.activeElement; const j = $(id); j.hidden = false; document.body.style.overflow = 'hidden'; setTimeout(() => (j.querySelector('input,button.j-x') || j).focus(), 30); }
function fecha(j) {
  j.hidden = true; document.body.style.overflow = '';
  if (j.id === 'j-video') { const v = $('#vid'); v.pause(); }
  if (j.id === 'legal' && /^\/(termos|privacidade)\/?$/.test(location.pathname)) history.pushState(null, '', '/');
  ultimoFoco?.focus?.();
}
$$('.janela').forEach((j) => {
  j.addEventListener('click', (e) => { if (e.target === j || e.target.closest('[data-fecha]')) fecha(j); });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const j = $$('.janela').find((x) => !x.hidden); if (j) fecha(j); } });

// ---------------------------------------------------------------- topo e menu
const topo = $('#topo');
const flut = $('#flut-whats');
// no celular, o botão do WhatsApp sai da frente quando um celular de exemplo passa pelo canto de baixo da tela
let celNoCanto = false;
if ('IntersectionObserver' in window) {
  const vistos = new Set();
  const io = new IntersectionObserver((es) => { for (const e of es) { if (e.isIntersecting) vistos.add(e.target); else vistos.delete(e.target); } celNoCanto = vistos.size > 0; aoRolar(); }, { rootMargin: '-62% 0px 0px 0px' });
  document.querySelectorAll('.cel, .q-cel').forEach((c) => io.observe(c));
  window.__observaCel = (el) => el.querySelectorAll('.cel').forEach((c) => io.observe(c));
}
const aoRolar = () => { topo.classList.toggle('rolou', scrollY > 8); flut.classList.toggle('ve', scrollY > innerHeight * 0.75 && !(celNoCanto && innerWidth <= 640)); };
addEventListener('scroll', aoRolar, { passive: true }); aoRolar();
$('#ano').textContent = String(new Date().getFullYear());
const entrar = $('#entrar'), entrarBt = $('#entrar-bt');
if (document.documentElement.classList.contains('logado')) {
  entrarBt.replaceWith(Object.assign(document.createElement('a'), { className: 'bt bt-link', href: '/app', textContent: 'Abrir o apura.' }));
} else {
  const fechaE = () => { entrar.classList.remove('aberto'); entrarBt.setAttribute('aria-expanded', 'false'); };
  entrarBt.addEventListener('click', (e) => { e.stopPropagation(); const ab = !entrar.classList.contains('aberto'); entrar.classList.toggle('aberto', ab); entrarBt.setAttribute('aria-expanded', String(ab)); });
  document.addEventListener('click', (e) => { if (!entrar.contains(e.target)) fechaE(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechaE(); });
}
const btMenu = $('#bt-menu');
btMenu.addEventListener('click', () => { const ab = !document.body.classList.contains('menu-aberto'); document.body.classList.toggle('menu-aberto', ab); btMenu.setAttribute('aria-expanded', String(ab)); });
$$('#menu a').forEach((a) => a.addEventListener('click', () => { document.body.classList.remove('menu-aberto'); btMenu.setAttribute('aria-expanded', 'false'); }));

// ---------------------------------------------------------------- demonstração: formulário antes do WhatsApp
$$('[data-demo]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); $('#fd-erro').hidden = true; abre('#j-demo'); }));
$$('#f-demo input').forEach((i) => i.addEventListener('input', () => { i.classList.remove('erro'); $('#fd-erro').hidden = true; }));
$('#f-demo').addEventListener('submit', (e) => {
  e.preventDefault();
  const nome = $('#fd-nome').value.trim(), esc = $('#fd-esc').value.trim(), qtd = $('#f-demo input[name=qtd]:checked')?.value;
  $('#fd-nome').classList.toggle('erro', !nome); $('#fd-esc').classList.toggle('erro', !esc);
  const falta = !nome ? 'Diga o seu nome.' : !esc ? 'Diga o nome do escritório.' : !qtd ? 'Escolha quantas empresas o escritório atende.' : '';
  if (falta) { const er = $('#fd-erro'); er.textContent = falta; er.hidden = false; (!nome ? $('#fd-nome') : !esc ? $('#fd-esc') : $('#fd-qtd input')).focus(); return; }
  const msg = `Olá! Sou ${nome}, do escritório ${esc}. Atendemos ${qtd} empresas e quero agendar uma demonstração do apura.`;
  window.open(`https://wa.me/${NUM_WHATS}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  fecha($('#j-demo'));
});

// ---------------------------------------------------------------- vídeo de 1 minuto
$('#bt-video').addEventListener('click', () => { abre('#j-video'); const v = $('#vid'); v.currentTime = 0; v.play().catch(() => {}); });

// ---------------------------------------------------------------- abertura: telas trocando e profundidade com o mouse
const telas = $$('#pc-telas img'); let tAtual = 0;
if (!calmo && telas.length > 1) setInterval(() => { if (document.hidden) return; telas[tAtual].classList.remove('on'); tAtual = (tAtual + 1) % telas.length; telas[tAtual].classList.add('on'); }, 4200);
const cena = $('#cena');
// 3D da abertura: a cena entra inclinada e se endireita ao rolar. No PC o mouse dá a profundidade; no celular e no tablet
// (sem mouse) a cena balança devagar sozinha. Quem pediu menos movimento no aparelho vê tudo parado e reto.
if (!calmo && cena) {
  const ab = $('#abertura');
  cena.classList.add('mov3d');
  $$('.camada', cena).forEach((c, i) => { c.style.setProperty('--p', c.dataset.prof || 10); c.style.setProperty('--i', i); });
  let mx = 0, my = 0, tx = 0, ty = 0, raf = 0, visivel = true;
  const quadro = (t) => {
    raf = 0;
    if (!mouse) { tx = Math.sin(t / 2600) * 0.32; ty = Math.cos(t / 3400) * 0.22; }
    mx += (tx - mx) * (mouse ? 0.09 : 1); my += (ty - my) * (mouse ? 0.09 : 1);
    const k = Math.max(0, Math.min(1, scrollY / (innerHeight * 0.75)));
    cena.style.setProperty('--mx', mx.toFixed(4)); cena.style.setProperty('--my', my.toFixed(4)); cena.style.setProperty('--k', k.toFixed(3));
    if (visivel && (!mouse || Math.abs(tx - mx) + Math.abs(ty - my) > 0.002)) raf = requestAnimationFrame(quadro);
  };
  const pede = () => { if (!raf && visivel) raf = requestAnimationFrame(quadro); };
  if (mouse) {
    ab.addEventListener('mousemove', (e) => { const r = cena.getBoundingClientRect(); tx = Math.max(-0.6, Math.min(0.6, (e.clientX - r.left) / r.width - 0.5)); ty = Math.max(-0.6, Math.min(0.6, (e.clientY - r.top) / r.height - 0.5)); pede(); });
    ab.addEventListener('mouseleave', () => { tx = 0; ty = 0; pede(); });
  }
  addEventListener('scroll', pede, { passive: true });
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visivel = e.isIntersecting; pede(); }).observe(ab);
  pede();
}

// ---------------------------------------------------------------- app do cliente: marca ao vivo e celular girando ao entrar
const CORES = [['#14213D', 'Marinho'], ['#0F6B5C', 'Verde'], ['#6D28D9', 'Roxo'], ['#B42318', 'Vinho'], ['#1F2937', 'Grafite']];
const cel = $('#cel-marca');
$('#pv-cores').innerHTML = CORES.map(([c, n], i) => `<button type="button" role="radio" aria-checked="${i === 0}" aria-label="${n}" data-cor="${c}" style="background:${c}"></button>`).join('');
$$('#pv-cores button').forEach((b) => b.addEventListener('click', () => {
  $$('#pv-cores button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  cel.style.setProperty('--cor', b.dataset.cor);
}));
const iniciais = (s) => (s.trim().split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('') || 'a.').toUpperCase();
$('#pv-nome').addEventListener('input', (e) => { const v = e.target.value.trim() || 'Contabilidade Modelo'; $('#ms-nome').textContent = v; $('#ms-ic').textContent = iniciais(v); });
if (!calmo && mouse) {
  // no PC o celular do app chega virado e fica de frente no meio da tela; o mouse inclina um pouco
  cel.classList.add('mov3d');
  const vis = $('#emp-vis');
  const gira = () => { const r = vis.getBoundingClientRect(); const d = (r.top + r.height / 2 - innerHeight / 2) / innerHeight; cel.style.setProperty('--gy', `${Math.max(-18, Math.min(18, -d * 30)).toFixed(2)}deg`); };
  addEventListener('scroll', gira, { passive: true }); gira();
  $('#app').addEventListener('mousemove', (e) => { const r = vis.getBoundingClientRect(); cel.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width) - 0.5) * 10}deg`); cel.style.setProperty('--rx', `${-(((e.clientY - r.top) / r.height) - 0.5) * 6}deg`); });
  $('#app').addEventListener('mouseleave', () => { cel.style.setProperty('--ry', '0deg'); cel.style.setProperty('--rx', '0deg'); });
}

// ---------------------------------------------------------------- departamentos
const pc = (img, alt, tit = 'apuraweb.com.br/app') => `<div class="pc"><div class="pc-barra"><i></i><i></i><i></i><span>${tit}</span></div><img src="/assets/site/img/${img}" alt="${alt}" width="1800" height="1125" loading="lazy"></div>`;
const STATUS = `<div class="iph-status"><b>9:41</b><span class="iph-ic"><svg viewBox="0 0 18 12" aria-hidden="true"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg viewBox="0 0 16 12" aria-hidden="true"><path d="M8 2.2c2.5 0 4.8 1 6.5 2.6l1.2-1.3A11 11 0 0 0 8 .4 11 11 0 0 0 .3 3.5l1.2 1.3A9.2 9.2 0 0 1 8 2.2zm0 3.7c1.5 0 2.9.6 3.9 1.5l1.2-1.3A7.4 7.4 0 0 0 8 4.1a7.4 7.4 0 0 0-5.1 2l1.2 1.3A5.6 5.6 0 0 1 8 5.9zM8 9.6l2.2-2.3a3.3 3.3 0 0 0-4.4 0z"/></svg><svg class="bat" viewBox="0 0 27 13" aria-hidden="true"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-opacity=".4"/><rect x="2.2" y="2.2" width="19.6" height="8.6" rx="2"/><path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill-opacity=".45"/></svg></span></div><div class="iph-ilha"></div>`;
const celHtml = (img, alt, marca) => `<div class="cel"><div class="iphone"><div class="iph-tela">${STATUS}<div class="iph-app"><img src="/assets/site/img/${img}" alt="${alt}" width="780" height="1688" loading="lazy">${marca ? '<div class="marca-sob"><span class="ms-ic" style="color:#14213D">CM</span><span class="ms-nome">Contabilidade Modelo</span></div>' : ''}</div><div class="iph-home"></div></div></div></div>`;
const ABAS = {
  fiscal: { t: 'Fiscal', p: 'Tudo o que cada empresa precisa entregar e pagar no mês, num painel só. O apura. avisa o que está vencendo e o que ficou para trás.',
    l: ['Fronteira calculada direto do XML, nota por nota', 'SPED Fiscal, SPED Contribuições e Simples Nacional', 'Agenda de obrigações com os prazos de cada regime'], v: pc('pc-empresa.webp', 'Resumo fiscal de uma empresa'),
    mais: { p: 'O Fiscal junta a apuração, as declarações e a agenda de todas as empresas do escritório. Cada empresa tem o seu resumo do mês: o que pagar, o que contestar e o que entregar.',
      l: ['Fronteira: importa os XMLs, classifica os itens e confere com a fatura da SEFAZ', 'Contestação de fatura com os valores certos', 'SPED Fiscal e SPED Contribuições ajustados e corrigidos', 'Simples Nacional com RBT12, Fator R e conferência do PGDAS-D', 'NFS-e com verificação de retenções', 'Calendário com os vencimentos de guias e obrigações, com feriados'],
      f: [pc('pc-fronteira.webp', 'Fronteira', 'Fronteira'), pc('pc-calendario.webp', 'Calendário fiscal', 'Calendário')] } },
  auditoria: { t: 'Auditoria', p: 'Solte o SPED e as notas: o apura. mostra cada erro, como está, como deveria estar e quanto isso custa. E corrige o que é seguro corrigir.',
    l: ['Erros e alertas com o valor certo ao lado', 'Correção automática só do que não muda o imposto', 'Antes e depois da apuração, antes de baixar o arquivo'], v: pc('pc-auditoria.webp', 'Auditoria de SPED'),
    mais: { p: 'Cada problema vem com o código da regra, a confiança e o tipo de correção: automática, você aprova ou corrigir na origem. Nada muda sem você ver.',
      l: ['Chaves de acesso, notas duplicadas e CFOP pela ótica de quem escritura', 'Débitos e créditos da apuração conferidos com os documentos', 'Créditos indevidos de energia, comunicação, frete e uso e consumo', 'Bloco 1, CIAP, inventário e bloco K', 'Exposição estimada a multas, sempre como alerta', 'Histórico de cada correção: quem fez, quando e os valores'],
      f: [pc('pc-antesdepois.webp', 'Antes e depois da correção', 'Antes e depois'), pc('pc-auditoria.webp', 'Auditoria', 'Auditoria')] } },
  pessoal: { t: 'Departamento Pessoal', p: 'Funcionários, férias, escalas e convenções de cada empresa, com os avisos certos na hora certa.',
    l: ['Férias vencendo e a vencer, sem planilha', 'Piso da convenção conferido no salário', 'Escala montada pelo gerente da empresa, por link'], v: pc('pc-pessoal.webp', 'Painel do Departamento Pessoal'),
    mais: { p: 'O DP acompanha cada funcionário do cadastro à rescisão e avisa antes do prazo, para nada virar multa ou pagamento em dobro.',
      l: ['Férias vencidas, a vencer e em dobro', 'Convenção coletiva com os pisos por cargo', 'Auditoria de ponto e banco de horas', 'Escala de trabalho montada pelo gerente, por link, sem login', 'Integração com a folha', 'Fator R para o Simples Nacional'],
      f: [pc('pc-funcionarios.webp', 'Funcionários', 'Funcionários'), pc('pc-pessoal.webp', 'Painel do DP', 'Departamento Pessoal')] } },
  monitoramento: { t: 'Monitoramento', p: 'A carteira inteira numa tela: notas capturadas, entradas, certidões e certificados, com o que está vencendo em primeiro lugar.',
    l: ['Radar da carteira com os alertas de todas as empresas', 'Captura de NF-e, CT-e e NFS-e pelo certificado, integrada ao Fiscal', 'Certidões em PDF com aviso antes de vencer'], v: pc('pc-radar.webp', 'Radar da carteira'),
    mais: { p: 'O Monitoramento vigia a carteira inteira de uma vez: o que chegou, o que falta e o que está vencendo, sem abrir empresa por empresa.',
      l: ['Captura automática de madrugada, sem repetir nota', 'Integrar com o Fiscal: as notas vão para o Fronteira, o SPED e a NFS-e quando você conferir', 'Controle de entradas da matriz e das filiais', 'Cadastro de fornecedores do escritório, com CNPJ', 'Relatório de notas faltantes de entrada, cruzado com o SPED', 'Certidões Federal, Estadual, Municipal, FGTS e Trabalhista com aviso de vencimento'],
      f: [pc('pc-captura.webp', 'Captura de notas', 'Captura de notas'), pc('pc-entradas.webp', 'Controle de entradas', 'Controle de entradas')] } },
  cliente: { t: 'Área do cliente', p: 'O app do seu cliente, com a marca do seu escritório. Guias, nota fiscal de serviço, certidões e mensagens, tudo no celular dele.',
    l: ['Guia conferida antes de chegar ao cliente', 'O cliente é avisado na hora e marca quando pagou', 'Você vê quem já viu e quem já pagou'],
    v: `<div class="dupla">${celHtml('cel-guias.webp', 'Guias no app do cliente')}${celHtml('cel-inicio.webp', 'Início do app do cliente', true)}</div>`,
    mais: { p: 'O cliente instala o app pelo navegador, em poucos toques, e recebe tudo o que o escritório manda, com aviso no celular.',
      l: ['Guias lidas pelo código de barras: empresa e valor conferidos', 'Pedidos de nota fiscal de serviço, certidões e documentos', 'Comunicados para um cliente ou para todos', 'Mensagens com o escritório', 'Honorários, parcelamentos e arquivo permanente', 'Marca, logo e cores do escritório'],
      f: [`<div class="dupla">${celHtml('cel-inicio.webp', 'Início do app', true)}${celHtml('cel-guias.webp', 'Guias')}</div>`] } },
  contabil: { t: 'Contábil', p: 'O departamento que fecha o ciclo: o que o Fiscal, o Pessoal e o Financeiro já sabem vira lançamento contábil, sem digitar de novo.',
    l: ['Lançamentos automáticos a partir das notas, da folha e das contas', 'Extrato bancário com conciliação sugerida', 'Balancete, DRE e Balanço do mês'],
    v: `<div class="breve-vis"><div class="bl"><i>1</i><div>Plano de contas<small>com modelo pronto</small></div></div><div class="bl"><i>2</i><div>Lançamentos automáticos<small>do Fiscal, do Pessoal e do Financeiro</small></div></div><div class="bl"><i>3</i><div>Conciliação bancária<small>pelo extrato OFX</small></div></div><div class="bl"><i>4</i><div>Balancete, DRE e Balanço<small>com a DRE no app do cliente</small></div></div></div>`,
    mais: { p: 'O Contábil está a caminho. Ele chega em duas fases: primeiro o dia a dia, depois o fechamento do ano.',
      l: ['Plano de contas do escritório', 'Lançamentos automáticos das notas, da folha e do financeiro', 'Extrato bancário (OFX) e conciliação', 'Balancete, DRE e Balanço', 'Livro Caixa para o Simples', 'Depois: encerramento do exercício, ECD e ECF'], f: [] } },
};
const painel = $('#painel'); let abaAtual = 'fiscal';
function mostraAba(k, anima = true) {
  const a = ABAS[k]; if (!a) return; abaAtual = k;
  $$('#abas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === k)));
  const poe = () => {
    $('#p-tit').innerHTML = a.t + (k === 'contabil' ? ' <em class="breve">em breve</em>' : ''); $('#p-txt').textContent = a.p;
    $('#p-lista').innerHTML = a.l.map((x) => `<li>${x}</li>`).join('');
    $('#p-vis').innerHTML = a.v; window.__observaCel?.($('#p-vis')); requestAnimationFrame(() => painel.classList.remove('trocando'));
  };
  if (!anima || calmo) return poe();
  painel.classList.add('trocando'); setTimeout(poe, 220);
}
$$('#abas button').forEach((b) => b.addEventListener('click', () => mostraAba(b.dataset.aba)));
if (mouse && !calmo) {
  const pv = $('#p-vis'); pv.classList.add('tilt3d');
  pv.addEventListener('mousemove', (e) => { const r = pv.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    pv.style.setProperty('--ry', `${((x - 0.5) * 9).toFixed(2)}deg`); pv.style.setProperty('--rx', `${(-(y - 0.5) * 7).toFixed(2)}deg`); pv.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`); pv.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`); pv.style.setProperty('--go', '1'); });
  pv.addEventListener('mouseleave', () => { pv.style.setProperty('--ry', '0deg'); pv.style.setProperty('--rx', '0deg'); pv.style.setProperty('--go', '0'); });
}
$('#abas').addEventListener('keydown', (e) => {
  if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
  const bs = $$('#abas button'); const i = bs.findIndex((b) => b.getAttribute('aria-selected') === 'true');
  const n = bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; n.focus(); mostraAba(n.dataset.aba);
});
mostraAba('fiscal', false);
$('#ver-mais').addEventListener('click', () => {
  const a = ABAS[abaAtual]; const m = a.mais;
  $('#jm-corpo').innerHTML = `<p class="kick">${abaAtual === 'contabil' ? 'Em breve' : 'Departamento'}</p><h2 id="jm-tit">${a.t}<span class="ponto">.</span></h2><p class="j-sub">${m.p}</p>
    <div class="mais-grade"><ul class="mais-lista">${m.l.map((x) => `<li>${x}</li>`).join('')}</ul><div class="mais-fotos">${m.f.join('')}</div></div>`;
  abre('#j-mais');
});

// ---------------------------------------------------------------- etapas: a tela fica parada e troca conforme a etapa
const etapas = $$('#lista-etapas li'); const quadros = $$('#palco .quadro');
let etAtual = -1;
function marcaEtapa(i) {
  if (i === etAtual) return; const ant = etAtual; etAtual = i;
  etapas.forEach((li, k) => li.classList.toggle('on', k === i));
  quadros.forEach((q, k) => { q.classList.toggle('on', k === i); q.classList.toggle('saiu', k < i); });
  if (ant < 0) return;
}
const ioE = new IntersectionObserver((es) => {
  const vis = es.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (vis) marcaEtapa(Number(vis.target.dataset.q));
}, { rootMargin: '-38% 0px -38% 0px', threshold: [0, .25, .5, 1] });
etapas.forEach((li) => ioE.observe(li));
marcaEtapa(0);
// a linha entre os números se desenha conforme a rolagem; as etapas que já passaram ficam acesas
const olE = $('#lista-etapas');
const mede = () => {
  const ns = $$('.et-n', olE); if (ns.length < 2) return; const o = olE.getBoundingClientRect();
  const c = (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top }; };
  const a = c(ns[0]), b = c(ns[ns.length - 1]);
  olE.style.setProperty('--lx', `${a.x - 1}px`); olE.style.setProperty('--lt', `${a.y}px`); olE.style.setProperty('--lh', `${b.y - a.y}px`);
  const p = calmo ? 1 : Math.max(0, Math.min(1, (innerHeight * 0.5 - (o.top + a.y)) / (b.y - a.y)));
  olE.style.setProperty('--prog', p.toFixed(4));
  ns.forEach((n, k) => n.closest('li').classList.toggle('feito', calmo || c(n).y <= a.y + p * (b.y - a.y) + 1));
};
olE.classList.add('com-linha');
addEventListener('scroll', mede, { passive: true }); addEventListener('resize', mede); addEventListener('load', mede); mede();

// ---------------------------------------------------------------- revela ao rolar e cards com inclinação
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visto'); io.unobserve(e.target); } }), { threshold: .12 });
$$('.sec-cab, .painel, .calc, .emp-txt, .card, .faq details, .final-in, .exp-txt, .dep-fig, .abas, .emp-vis').forEach((el) => {
  el.classList.add('revela'); io.observe(el);
  if (el.matches('.card, .faq details')) el.style.setProperty('--d', [...el.parentElement.children].indexOf(el));
});
if (mouse && !calmo) $$('.card').forEach((c) => {
  c.addEventListener('mousemove', (e) => { const r = c.getBoundingClientRect(); c.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - .5) * 8}deg`); c.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - .5) * 8}deg`); c.style.setProperty('--gx', `${((e.clientX - r.left) / r.width) * 100}%`); c.style.setProperty('--gy', `${((e.clientY - r.top) / r.height) * 100}%`); });
  c.addEventListener('mouseleave', () => { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
});

// ---------------------------------------------------------------- simulador da Fronteira (mesmo cálculo do sistema; destino PB por enquanto)
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
const DESTINOS = ['PB'];
const brl = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
const num = (v) => { const s = String(v ?? '').replace(/[R$\s]/g, ''); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
$('#calc').addEventListener('submit', (e) => e.preventDefault());
$('#c-uf').innerHTML = UFS.filter((u) => u !== 'PB').map((u) => `<option${u === 'SP' ? ' selected' : ''}>${u}</option>`).join('');
$('#c-destuf').innerHTML = UFS.map((u) => DESTINOS.includes(u) ? `<option value="${u}" selected>${u}</option>` : `<option value="${u}" disabled>${u} · em breve</option>`).join('');
let calcularAvulsa = null;
import('/js/views/fronteiraAvulsa.js').then((m) => { calcularAvulsa = m.calcularAvulsa; calcula(); }).catch(() => { $('#simulador').hidden = true; });
function calcula() {
  if (!calcularAvulsa) return;
  const sn = $('#c-sn').checked; const cl = $('#c-dest').value;
  const d = { uf: $('#c-uf').value, vProd: String(num($('#c-valor').value)), vFrete: String(num($('#c-frete').value)), classe: cl, remetente: 'normal', pCredSN: '', origem: 'nacional', destino: 'normal', atividade: 'comercio',
    vDesc: '', vOutro: '', vIPI: '', vICMS: sn ? '0' : '', aliq: '', freteCte: '', st: false, mva: '', descricao: '' };
  if (!num(d.vProd)) { $('#r-valor').textContent = '—'; $('#r-rec').textContent = 'Informe o valor dos produtos'; $('#r-det').innerHTML = ''; return; }
  let r; try { r = calcularAvulsa(d); } catch { $('#r-valor').textContent = '—'; $('#r-rec').textContent = 'Não foi possível calcular'; return; }
  const L = r.linha || {}; const g = L.g1106 || L.g1154;
  if (!g) { $('#r-valor').textContent = brl(0); $('#r-rec').textContent = 'Sem Fronteira para esta operação'; $('#r-det').innerHTML = ''; return; }
  $('#r-valor').textContent = brl(g.icms);
  $('#r-tit').textContent = L.g1106 ? 'ICMS ST por Entradas a recolher' : 'ICMS Normal Fronteira (DIFAL a recolher)';
  $('#r-rec').textContent = `Receita ${L.g1106 ? '1106' : '1154'}`;
  const linha = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
  $('#r-det').innerHTML = linha('Valor da operação', brl(r.valor)) + linha('Alíquota de origem', pct(r.aliq / 100)) +
    linha('Base de cálculo', brl(g.bc)) + linha('Crédito da nota', brl(g.cred || 0));
}
['#c-uf', '#c-valor', '#c-frete', '#c-dest', '#c-sn'].forEach((s) => { $(s).addEventListener('input', calcula); $(s).addEventListener('change', calcula); });
['#c-valor', '#c-frete'].forEach((s) => $(s).addEventListener('blur', (e) => { const n = num(e.target.value); e.target.value = n ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''; }));

// ---------------------------------------------------------------- termos e privacidade
const LEGAL = {
  termos: `<h2>Termos de uso</h2><p class="atual">Versão de dezembro de 2026</p>
    <h3>1. O que é o apura.</h3><p>O apura. é um sistema na internet para escritórios contábeis organizarem o trabalho fiscal, pessoal e o atendimento aos seus clientes.</p>
    <h3>2. Acesso</h3><p>O acesso é feito somente por convite. Cada pessoa usa o próprio e-mail e a própria senha e é responsável por guardá-los. O escritório decide quem da equipe e quais clientes têm acesso, e a quais empresas.</p>
    <h3>3. Responsabilidade pelas informações</h3><p>O escritório é responsável pelos dados e arquivos que coloca no sistema e pela conferência do que entrega ao Fisco. Os cálculos, as conferências e os alertas do apura. ajudam no trabalho, mas não substituem a análise do profissional responsável.</p>
    <h3>4. Uso correto</h3><p>Não é permitido usar o apura. para fins ilegais, tentar acessar dados de terceiros ou prejudicar o funcionamento do sistema.</p>
    <h3>5. Contratação</h3><p>As condições comerciais são combinadas diretamente com cada escritório.</p>
    <h3>6. Contato</h3><p>Dúvidas sobre estes termos: WhatsApp (83) 99887-1630.</p>`,
  privacidade: `<h2>Política de privacidade</h2><p class="atual">Versão de dezembro de 2026 · Lei Geral de Proteção de Dados (Lei 13.709/2018)</p>
    <h3>1. Quais dados tratamos</h3><ul><li>Dados de acesso: nome, e-mail e registros de uso do sistema.</li><li>Dados que o escritório coloca no sistema sobre as empresas clientes: cadastros, documentos fiscais, guias e informações do departamento pessoal.</li><li>Certificados digitais, guardados de forma cifrada e usados apenas para buscar documentos fiscais nos portais oficiais.</li></ul>
    <h3>2. Para que usamos</h3><p>Para oferecer o sistema ao escritório e aos clientes dele: guardar, calcular, conferir, avisar e entregar as informações. Não vendemos nem compartilhamos dados para publicidade.</p>
    <h3>3. Quem vê os dados</h3><p>Cada usuário vê apenas o que o escritório liberou. Os clientes veem somente as próprias empresas. Os dados ficam em provedores de infraestrutura contratados para hospedar o sistema.</p>
    <h3>4. Segurança</h3><p>Usamos conexão segura, controle de acesso por usuário e criptografia para o certificado digital.</p>
    <h3>5. Seus direitos</h3><p>Você pode pedir acesso, correção ou exclusão dos seus dados pessoais, conforme a LGPD. Os dados das empresas clientes são controlados pelo escritório contábil responsável.</p>
    <h3>6. Este site</h3><p>Este site não usa cookies de publicidade nem ferramentas de rastreamento. O formulário de demonstração não guarda dados: ele só monta a mensagem do WhatsApp.</p>
    <h3>7. Contato</h3><p>Pedidos sobre privacidade: WhatsApp (83) 99887-1630.</p>`,
};
function abreLegal(k, empilha = true) {
  if (!LEGAL[k]) return; $('#legal-corpo').innerHTML = LEGAL[k]; abre('#legal');
  if (empilha && location.pathname !== '/' + k) history.pushState({ legal: k }, '', '/' + k);
}
$$('[data-legal]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); abreLegal(a.dataset.legal); }));
addEventListener('popstate', () => { const m = location.pathname.match(/^\/(termos|privacidade)\/?$/); if (m) abreLegal(m[1], false); else if (!$('#legal').hidden) { $('#legal').hidden = true; document.body.style.overflow = ''; } });
{ const m = location.pathname.match(/^\/(termos|privacidade)\/?$/); if (m) abreLegal(m[1], false); }

// etapas: no celular e no tablet (sem o palco ao lado), cada passo leva a própria imagem
document.querySelectorAll('#lista-etapas li').forEach((li, i) => {
  const q = document.querySelectorAll('#palco .quadro')[i]; if (!q) return;
  const m = document.createElement('div'); m.className = 'et-mini'; m.setAttribute('aria-hidden', 'true');
  m.appendChild((q.querySelector('.pc') || q.querySelector('.cel')).cloneNode(true));
  m.querySelectorAll('img').forEach((im) => im.setAttribute('loading', 'lazy'));
  li.querySelector('div').appendChild(m);
  window.__observaCel?.(m);
});
