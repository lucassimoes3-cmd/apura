// apura. — aplicação (Entrega 1: Fundação)
import { h, clear, icon, toast, fmtMoeda, fmtCNPJ, fmtData, fmtDataHora, diasAte, iniciais,
  compPadrao, compSoma, compLabel, compLonga, compParaData, confirmar } from './ui.js';
import { configurado, SupabaseStore, DemoStore } from './store.js';
import { formEmpresa } from './views/empresaForm.js';
import { viewFronteira as telaFronteira, limparCacheFiscal, ehFronteira, abrirModal, definirMarcaEscritorio, logoAparada } from './views/fronteira.js';
import { aPagarGuia, unicasGuias, guiasRepetidas, ocorrencias, itensDeGuias, itensDeAtividades, itensDeTransferidas, ordenar, pendente, vencimentoAtividade, ajustarDiaUtil } from './painel.js';
import { viewRegime } from './views/regime.js';
import { abrirRelatorio } from './views/relatorio.js';
import { viewMestre, abrirSuporte } from './views/mestre.js';
import { painelEscritorio, entrarNoEscritorio } from './views/escritorio.js';
import { viewSped as telaSped } from './views/sped.js';
import { viewNfse as telaNfse } from './views/nfse.js';
import { viewPonto as telaPonto } from './views/ponto.js';
import { viewFuncionarios, baixarModeloFuncionarios } from './views/funcionarios.js';
import { viewConvencoes } from './views/convencoes.js';
import { situacaoFerias } from './dp/ferias.js';
import { viewIntegracaoFolha } from './views/integracao_folha.js';
import { blocoImpostos } from './views/impostos.js';
import { viewPreenchimento } from './views/preenchimento.js';
import { viewAuditoria as telaAuditoria } from './views/auditoria.js';
import { viewContrib as telaContrib } from './views/contrib.js';
import { viewPisCofins } from './views/piscofins.js';
import { viewGuiasIcms } from './views/icms.js';
import { VERSAO } from './versao.js';
import { iniciarMovimento, entrada, esqueleto } from './movimento.js';
import { viewSimulador, viewPrecos, viewPrecoVenda, viewResumoCompras } from './views/compras.js';
import { viewBiblioteca } from './views/biblioteca.js';
import { viewArquivoNotas } from './views/arquivoNotas.js';
import { viewCliInicio, viewCliAcessos, viewCliMarca, telaClienteApp, PALETAS } from './views/cliente.js';
import { viewCliItens, viewCliMsgs, NAV_CLI } from './views/clienteItens.js';
import { viewHoras } from './views/horas.js';
import { viewRegrasDp } from './views/regrasDp.js';
import { viewsFin } from './views/financeiro.js';
import { viewEscala } from './views/escala.js';
import { viewCliPedidos, viewCliClientes, viewCliEmpresa } from './views/clienteAtend.js';
import { obrigacoesDe, REGRAS, ehFilial, regimeDe } from './fiscal/biblioteca.js';
import { feriadosDoAno, temMunicipais } from './feriados.js';
import { viewAvulsos, viewFerramenta, viewConsertar } from './views/avulsos.js';
import { viewFronteiraAvulsa } from './views/fronteiraAvulsa.js';
import { viewSimplesNacional } from './views/simplesNacional.js';
import { viewCaptura } from './views/captura.js';
import { viewRadar, viewCertidoes, viewFornecedores, viewResumoMonit, itensDeCertidoes, viewEntradasEsc, cartaoNotasFiscal } from './views/monitoramento.js';
import { agruparPrecos } from './fiscal/compras.js';
import { cardCruzamentos, pacoteFechamento } from './views/integracao.js';
import { DEPTOS, deptoValido, empresaNoDepto, atividadeNoDepto, aplicarTema, telaDepartamentos, logoEsc } from './departamentos.js';
import { ligarVoltar, desligarVoltar, marcarLugar } from './voltar.js';

const root = document.getElementById('root');
const S = {
  real: null,          // SupabaseStore (quando configurado)
  store: null,         // store em uso (real ou demonstração)
  perfil: null,
  empresas: [],
  empresa: null,
  comp: compPadrao(),
  view: 'resumo',
  viewEsc: 'painel',
  escritorio: null,    // null = Geral
  escritorios: [],
  todasEmpresas: [],
  depto: 'fiscal',     // departamento escolhido: 'fiscal' | 'compras' | 'dp'
};
let unsubAuth = null;
// abertura dos departamentos: só logo depois de entrar (login); ao atualizar a página (F5) a primeira tela entra direto
let aberturaPendente = false;
let primeiraTela = true;

// ============================== INÍCIO ==============================
// app instalável: o apura. para o escritório; "Meu contador" na área do cliente
function prepararInstalacao() {
  const cli = naAreaCliente();
  let m = document.querySelector('link[rel=manifest]'); if (!m) { m = h('link', { rel: 'manifest' }); document.head.appendChild(m); }
  m.setAttribute('href', cli ? '/cliente.webmanifest' : naContador() ? '/contador.webmanifest' : '/apura.webmanifest');
  if (naContador() && !document.querySelector('meta[name=apple-mobile-web-app-title]')) document.head.append(h('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }), h('meta', { name: 'apple-mobile-web-app-title', content: 'Contador' }));
  let t = document.querySelector('link[rel=apple-touch-icon]'); if (!t) { t = h('link', { rel: 'apple-touch-icon' }); document.head.appendChild(t); }
  t.setAttribute('href', cli ? '/assets/cliente-180.png' : '/assets/apura-180.png');
  if (/^\/(cliente(\/|$)|c\/)/.test(location.pathname) || new URLSearchParams(location.search).has('cliente')) modoAplicativo();
  if ('serviceWorker' in navigator && !window.__teste) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
async function iniciar() {
  root.replaceChildren(h('div', { class: 'loading' }, h('div', { class: 'spin' })));
  try { prepararInstalacao(); } catch { /* segue sem instalar */ }
  // Links que chegam por e-mail (convite / recuperação de senha)
  const hp = new URLSearchParams(location.hash.slice(1));
  const tipoLink = hp.get('type');
  const qp = new URLSearchParams(location.search);
  const erroLink = hp.get('error_description') || qp.get('error_description');

  if (!configurado()) { telaLogin({ aviso: 'naoConfigurado' }); return; }

  try { S.real = await SupabaseStore.criar(); }
  catch { telaLogin({ erro: 'Não foi possível carregar o serviço de login. Verifique a internet e recarregue a página.' }); return; }

  // área do cliente: a marca do escritório já na tela de login
  if (naAreaCliente()) {
    try { sessionStorage.setItem('apura.areaCli', '1'); } catch { /* */ }
    const end = enderecoCliente();
    if (end) { try { aplicarMarcaCli(await S.real.cliMarcaPublica(end)); } catch { /* sem a marca: entra o login neutro */ } }
  }
  let modoSenha = null;
  unsubAuth = S.real.aoMudarAuth((evt) => {
    if (evt === 'PASSWORD_RECOVERY') { modoSenha = 'recuperar'; telaDefinirSenha('recuperar'); }
    if (evt === 'SIGNED_OUT' && !S.store?.demo) { S.perfil = null; telaLogin({}); }
  });
  // convite pelo WhatsApp (…/cliente/escritorio?convite=…): o link só é usado quando o cliente toca em Continuar
  const conv = qp.get('convite');
  if (conv) { history.replaceState(null, '', location.pathname); telaConvite(conv, qp.get('t') === 's' ? 's' : 'c'); return; }
  // escala montada pelo gerente: apuraweb.com.br/e/XXXXXXXXXXXX (sem login, só o que o escritório mandou)
  const linkEscala = location.pathname.match(/^\/e\/([A-Za-z0-9]{10,24})\/?$/);
  if (linkEscala) { const { telaEscalaGerente } = await import('./views/escalaGerente.js'); await telaEscalaGerente(root, S.store?.escalaLerPublico ? S.store : S.real, linkEscala[1]); return; }
  // link curto do convite: apuraweb.com.br/c/XXXXXXXX
  const curto = location.pathname.match(/^\/c\/([A-Za-z0-9]{8,16})\/?$/);
  if (curto) {
    let cv = null; try { cv = await S.real.resgatarConvite(curto[1]); } catch { /* */ }
    const doApura = cv?.endereco === '@apura'; // convite de usuário do apura. (feito pelo Mestre)
    if (cv?.endereco && !doApura) { try { localStorage.setItem('apura.cli.end', cv.endereco); aplicarMarcaCli(await S.real.cliMarcaPublica(cv.endereco)); } catch { /* */ } }
    history.replaceState(null, '', doApura ? '/app' : '/cliente' + (cv?.endereco ? '/' + cv.endereco : ''));
    if (!cv) { telaLogin({ erro: 'Este convite expirou ou já foi usado. Peça um novo ao escritório.' }); return; }
    telaConvite(cv.token, cv.tipo === 's' ? 's' : 'c'); return;
  }
  const sessao = await S.real.sessao();
  if (location.hash || qp.get('error')) history.replaceState(null, '', location.pathname); // limpa tokens da barra

  if (erroLink) { telaLogin({ erro: /expired|invalid/i.test(erroLink) ? 'O link expirou ou já foi usado. Peça um novo convite ou use “Esqueci minha senha”.' : erroLink }); return; }
  // convite ou nova senha de um cliente: a tela já sai com a marca do escritório dele
  if (sessao && ['invite', 'signup', 'recovery'].includes(tipoLink) && !MARCA_CLI) { try { const l = await S.real.clienteEu(); if (l.length) aplicarMarcaCli({ nome: l[0].escritorio, logo: l[0].logo, paleta: l[0].paleta }); } catch { /* */ } }
  if (sessao && (tipoLink === 'invite' || tipoLink === 'signup')) { telaDefinirSenha('convite'); return; }
  if (sessao && tipoLink === 'recovery') { if (!modoSenha) telaDefinirSenha('recuperar'); return; }
  let demoAtivo = false;
  try { demoAtivo = sessionStorage.getItem('apura.demo') === '1'; } catch { /* */ }
  if (sessao) { S.store = demoAtivo ? new DemoStore() : S.real; await entrarNoSistema(); }
  else telaLogin({});
}

async function entrarNoSistema() {
  limparCacheFiscal();
  S.perfil = S.store.demo ? await S.store.perfil() : await S.real.perfil();
  // registra o acesso; usuário bloqueado é desconectado
  try {
    const ac = S.store.demo ? await S.store.acesso() : await S.real.acesso();
    if (ac.bloqueado && !S.store.demo) { await S.real.sair(); S.store = null; aplicarFaixaDemo(); telaLogin({ erro: 'Seu acesso está bloqueado. Fale com o administrador do apura.' }); return; }
    S.admin = !!ac.admin;
  } catch { S.admin = false; }
  S.avisos = await S.store.avisos().catch(() => []);
  aplicarFaixaDemo();
  S.limpouGuias = false;
  await carregarEmpresas();
  // cliente de um escritório (sem empresas nem escritório próprios): entra direto na área do cliente
  if (!S.store.demo && !S.todasEmpresas.length && !(S.escritorios || []).length && S.store.clienteEu) {
    const cli = await S.store.clienteEu().catch(() => []);
    // app do contador aberto com um login de cliente: avisa e oferece trocar de conta
    if (cli.length && naContador()) {
      desligarVoltar();
      const em = (await S.real.sb?.auth?.getUser?.().catch(() => null))?.data?.user?.email || '';
      root.replaceChildren(moldura(
        h('h2', { id: 'contador-cli' }, 'Este é o app do contador'),
        h('p', { class: 'muted', style: { margin: '6px 0 16px' } }, `Você entrou com um acesso de cliente${em ? ' (' + em + ')' : ''}. Para atender os clientes, entre com o login do escritório.`),
        h('button', { class: 'btn primary', id: 'contador-trocar', style: { width: '100%' }, onclick: async () => { try { await S.real.sair(); } catch { /* */ } S.perfil = null; telaLogin({}); } }, 'Entrar com outra conta'),
        h('a', { class: 'small', id: 'contador-ir-cli', href: '/cliente', style: { display: 'block', textAlign: 'center', marginTop: '14px' } }, 'Abrir a Área do Cliente')));
      return;
    }
    if (cli.length) { desligarVoltar(); aplicarMarcaCli({ nome: cli[0].escritorio, logo: cli[0].logo, paleta: cli[0].paleta }); telaClienteApp({ root, S, acessos: cli, sair: async () => { try { await S.real.sair(); } catch { /* */ } S.perfil = null; telaLogin({}); } }); return; }
  }
  vigiarClientes();
  // primeira vez: como quer ser chamado (antes dos departamentos)
  if (!S.store.demo && !S.perfil?.chamar) await perguntarNome();
  // toda entrada começa do zero: tela dos departamentos, com tudo recolhido
  zerarEstadoDeNavegacao();
  desligarVoltar(); ligarVoltar();
  // app do contador (/contador): direto na Área do Cliente; a notificação abre a tela certa
  if (naContador()) {
    const qp = new URLSearchParams(location.search); const ab = qp.get('abrir'); const emp = qp.get('emp');
    if (location.search) history.replaceState(null, '', '/contador');
    const alvo = S.todasEmpresas.find((e) => e.id === emp);
    if (alvo?.meuEscritorio) { S.escritorio = alvo.meuEscritorio; S.cliEmp = alvo.id; try { sessionStorage.setItem('apura.esc', S.escritorio); } catch { /* */ } }
    aberturaPendente = false;
    await entrarDepto('cliente', alvo && ab !== 'pedidos' && ab !== 'msgs' ? 'cli_empresa' : { pedidos: 'cli_pedidos', msgs: 'cli_msgs', guias: 'cli_guias', solic: 'cli_solic' }[ab] || 'cli_inicio');
    return;
  }
  telaInicio();
}
// apaga o que ficou aberto da visita anterior (departamento, escritório, grupos do menu, menu recolhido)
function zerarEstadoDeNavegacao() {
  try {
    const manter = new Set(['apura.demo', 'apura.avisos']);
    for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k && k.startsWith('apura.') && !manter.has(k)) sessionStorage.removeItem(k); }
    localStorage.removeItem('apura.u.deptoFixo'); localStorage.removeItem('apura.u.deptoUlt');
  } catch { /* */ }
  S.escritorio = null; S.escolheuEsc = false; document.body.classList.remove('menu-mini');
  if (innerWidth < 760) document.body.classList.add('menu-mini');
}
// ============================== PRIMEIRO ACESSO: como quer ser chamado ==============================
function perguntarNome() {
  return new Promise((pronto) => {
    const sug = String(S.perfil?.nome || '').split(/[\s.@_]/)[0] || '';
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const inp = h('input', { class: 'input', id: 'pn-nome', maxlength: 40, autocomplete: 'given-name', value: /\d/.test(sug) ? '' : cap(sug), placeholder: 'Seu nome ou apelido' });
    const err = h('div', { class: 'pnerr' });
    const btn = h('button', { class: 'btn primary', id: 'pn-ok', type: 'submit' }, 'Continuar');
    const form = h('form', { class: 'pncard', onsubmit: async (e) => {
      e.preventDefault(); const v = inp.value.trim().replace(/\s+/g, ' ');
      if (v.length < 2) { err.textContent = 'Escreva como você quer ser chamado.'; inp.focus(); return; }
      btn.disabled = true; btn.textContent = 'Salvando…';
      try { await S.real.salvarChamar(v); } catch (x) { console.warn(x); }
      S.perfil = { ...S.perfil, chamar: v };
      tela.classList.add('saindo'); setTimeout(pronto, 260);
    } },
      h('span', { class: 'pnlogo' }, logoVivo()),
      h('h2', null, 'Que bom ter você aqui.'),
      h('p', null, 'Como você quer ser chamado?'),
      inp, err, btn,
      h('small', null, 'Dá para trocar depois no menu da sua conta.'));
    const tela = h('div', { id: 'pnome' }, form);
    root.replaceChildren(tela); setTimeout(() => { inp.focus(); inp.select(); }, 350);
  });
}
function trocarChamar() {
  const inp = h('input', { class: 'input', id: 'tc-nome', maxlength: 40, value: S.perfil?.chamar || '' });
  const fechar = abrirModal('Como você quer ser chamado?', [h('div', { class: 'field' }, inp)], [['Salvar', async () => {
    const v = inp.value.trim().replace(/\s+/g, ' '); if (v.length < 2) { inp.focus(); return; }
    await S.real.salvarChamar(v).catch(() => {}); S.perfil = { ...S.perfil, chamar: v }; fechar();
    if (document.getElementById('home')) telaInicio(); toast('Pronto, ' + v.split(' ')[0] + '.');
  }, 'primary']]);
  setTimeout(() => inp.focus(), 50);
}
// ============================== DEPARTAMENTOS ==============================
// logo de cada escritório (a mesma da Área do Cliente › Marca), aparada como nos relatórios
const logosEsc = new Map();
function logoDoEsc(id) {
  if (!id) return Promise.resolve('');
  if (!logosEsc.has(id)) logosEsc.set(id, Promise.resolve(S.store.clienteMarca?.(id)).then((m) => logoAparada(m?.logo || '')).catch(() => ''));
  return logosEsc.get(id);
}
// novidades dos clientes de um escritório (pedidos e mensagens): bolinha no cartão do escritório
async function novidadesEsc(id) {
  const r = await S.store.cliResumo?.(id).catch(() => null);
  return r ? Object.values(r.novas || {}).reduce((a, b) => a + Number(b || 0), 0) + Number(r.mensagens || 0) : 0;
}
const qtdEmp = (n) => `${n} empresa${n === 1 ? '' : 's'}`;
const empsDoEsc = (id) => (S.todasEmpresas || []).filter((e) => !id || (e.meuEscritorio || null) === id);
// Tela inicial em dois passos: 1) escritórios (cartões com a logo); 2) departamentos do escritório escolhido + Empresas e cadastro.
// Quem só tem um escritório entra direto nele. A escolha vale até sair do apura. (cada entrada começa pela escolha).
async function telaInicio() {
  document.querySelectorAll(".dropdown").forEach((d) => d.parentNode?.removeChild(d));
  S.empresa = null; aplicarTema(null); try { sessionStorage.removeItem('apura.depto'); } catch { /* */ }
  if (!S.escritorios) await carregarEmpresas().catch(() => {});
  const escs = S.escritorios || [];
  const semEsc = (S.todasEmpresas || []).filter((e) => !e.meuEscritorio).length;
  const temTodos = escs.length > 1 || (escs.length === 1 && semEsc > 0);
  if (!S.escolheuEsc && !temTodos) { S.escolheuEsc = true; S.escritorio = escs[0]?.id || null; try { sessionStorage.setItem('apura.esc', S.escritorio || ''); } catch { /* */ } await carregarEmpresas().catch(() => {}); }
  const me = h('button', { class: 'hme', 'data-menu': '1', title: 'Sua conta', onclick: (e) => { e.stopPropagation(); menuUsuario(me); } }, h('span', { class: 'avatar' }, iniciais(S.perfil?.chamar || S.perfil?.nome)));
  // abertura: ao entrar com a senha e sempre que o apura. é aberto numa aba nova; no F5 da mesma aba entra direto
  let abaNova = false; try { abaNova = !sessionStorage.getItem('apura.aberto'); sessionStorage.setItem('apura.aberto', '1'); } catch { /* */ }
  const animar = aberturaPendente || (primeiraTela && abaNova) ? 'abertura' : primeiraTela ? 'direto' : false;
  aberturaPendente = false; primeiraTela = false;
  const base = { root, nome: S.perfil?.chamar || S.perfil?.nome, logo: logoVivo(), menuConta: me, animar, compTexto: compLonga(S.comp),
    entrar: (k, vista) => entrarDepto(k, vista || 'painel'), resumo: resumoDepto };
  const escolher = async (id) => { S.escritorio = id; S.escolheuEsc = true; try { sessionStorage.setItem('apura.esc', id || ''); } catch { /* */ } await carregarEmpresas(); telaInicio(); };
  if (!S.escolheuEsc) {
    // passo 1: escolher o escritório
    if (S.escritorio) { S.escritorio = null; await carregarEmpresas().catch(() => {}); }
    logosEsc.clear();
    const cartoes = [...escs.map((x) => ({ id: 'esc-' + x.id, nome: x.nome, sub: qtdEmp(empsDoEsc(x.id).length), logo: logoDoEsc(x.id), badge: novidadesEsc(x.id), onclick: () => escolher(x.id) })),
      ...(temTodos ? [{ id: 'esc-todos', nome: 'Todos os escritórios', sub: semEsc ? `tudo junto · inclui ${semEsc} sem escritório` : 'tudo junto, como no fechamento do mês', classe: 'todos', icone: '∑', onclick: () => escolher(null) }] : []),
      { id: 'esc-novo', nome: '+ Novo escritório', classe: 'novo so-pc', semLogo: true, direto: true, onclick: () => editarEscritorio(null) }];
    telaDepartamentos({ ...base, escritorios: cartoes });
    marcarLugar('inicio', () => telaInicio());
    return;
  }
  // passo 2: dentro do escritório (ou "Todos os escritórios")
  const nomeE = S.escritorio ? nomeEscritorio() : (escs.length ? 'Todos os escritórios' : '');
  const hr = new Date().getHours(); const saud = hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite';
  const quem = String(S.perfil?.chamar || S.perfil?.nome || '').trim().split(' ')[0];
  const cab = nomeE ? h('div', null,
    temTodos ? h('button', { type: 'button', class: 'esc-voltar', id: 'esc-voltar', onclick: () => { S.escolheuEsc = false; telaInicio(); } }, '← Escritórios') : null,
    h('div', { class: 'esc-cab' }, S.escritorio ? logoEsc(nomeE, logoDoEsc(S.escritorio), 'g') : (() => { const l = logoEsc('', '', 'g simb'); l.textContent = '∑'; return l; })(),
      h('div', { class: 'esc-cabt' }, h('h1', null, nomeE), h('p', { class: 'hsub' }, [`${saud}${quem ? ', ' + quem : ''}`, qtdEmp(empsDoEsc(S.escritorio).length), S.comp ? 'competência ' + compLonga(S.comp) : ''].filter(Boolean).join(' · '))))) : null;
  const cad = h('button', { type: 'button', class: 'deptab cad', id: 'dep-cadastro', onclick: () => telaCadastro() }, h('span', { class: 'iw cadic' }, icon('conf', 22)), h('span', { class: 'dnome' }, 'Empresas e cadastro'));
  telaDepartamentos({ ...base, cabEsc: cab, extras: [cad] });
  marcarLugar('inicio', () => telaInicio());
}
// ============================== EMPRESAS E CADASTRO (fora dos departamentos) ==============================
// Criar, editar e excluir empresas (matriz e filiais, certificado, regime, departamentos em que aparecem),
// entrar com código e cuidar do escritório (nome, CNPJ, equipe e permissões). Dentro dos departamentos fica só o trabalho.
async function telaCadastro(editar) {
  document.querySelectorAll(".dropdown").forEach((d) => d.parentNode?.removeChild(d));
  S.empresa = null; aplicarTema(null);
  if (!S.depto) S.depto = 'fiscal';
  await carregarEmpresas().catch(() => {});
  const me = h('button', { class: 'hme', 'data-menu': '1', title: 'Sua conta', onclick: (e) => { e.stopPropagation(); menuUsuario(me); } }, h('span', { class: 'avatar' }, iniciais(S.perfil?.chamar || S.perfil?.nome)));
  const nomeE = S.escritorio ? nomeEscritorio() : ((S.escritorios || []).length ? 'Todos os escritórios' : 'Tela inicial');
  const corpo = h('div', { class: 'cad-corpo' });
  const voltar = h('button', { type: 'button', class: 'esc-voltar', id: 'cad-voltar', onclick: () => (editar !== undefined && corpo.dataset.form ? telaCadastro() : telaInicio()) }, '← ' + nomeE);
  const tela = h('div', { id: 'home', class: 'novo cadastro' }, h('div', { class: 'htop' }, h('div', { class: 'hbrand' }, logoVivo()), me), h('div', { class: 'hcorpo' }, voltar, corpo));
  root.replaceChildren(tela); window.scrollTo(0, 0);
  marcarLugar('cadastro', () => telaCadastro());
  const escEsc = S.escritorios.find((x) => x.id === S.escritorio);
  const form = (emp) => {
    corpo.dataset.form = '1'; voltar.textContent = '← Empresas e cadastro'; voltar.onclick = () => telaCadastro();
    const fim = async () => { limparCacheFiscal(); await carregarEmpresas(); telaCadastro(); };
    corpo.replaceChildren(formEmpresa({ store: S.store, depto: S.depto, empresas: S.todasEmpresas, empresa: emp || null, escritorios: emp?.compartilhada ? [] : S.escritorios, escritorioPadrao: S.escritorio,
      aoSalvar: async (e) => { await fim(); toast(emp ? 'Cadastro salvo.' : `${e.razao || 'Empresa'} cadastrada.`); }, aoCancelar: () => telaCadastro(), aoExcluir: emp && !emp.compartilhada ? fim : null }));
    window.scrollTo(0, 0);
  };
  if (editar !== undefined) { form(editar); return; }
  const todas = empsDoEsc(S.escritorio).slice().sort((a, b) => a.razao.localeCompare(b.razao) || a.cnpj.localeCompare(b.cnpj));
  const busca = h('input', { class: 'input', id: 'cad-busca', placeholder: 'Buscar por nome ou CNPJ', autocomplete: 'off', oninput: () => desenha() });
  const lista = h('div', { class: 'cad-lista', id: 'cad-lista' });
  const regimeTxt = (e) => e.regime || '';
  const linha = (e, filial) => h('div', { class: 'cad-l' + (filial ? ' fil' : ''), 'data-id': e.id },
    h('div', { class: 'cad-n' }, h('b', null, filial ? `Filial ${e.cnpj.slice(8, 12)}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}` : e.razao),
      h('small', null, [fmtCNPJ(e.cnpj), filial ? '' : regimeTxt(e), e.uf].filter(Boolean).join(' · '))),
    h('div', { class: 'cad-dep' }, ...(Array.isArray(e.departamentos) && e.departamentos.length ? e.departamentos : ['todos']).map((d) => h('span', { class: 'chip' }, d === 'todos' ? 'Todos os departamentos' : (d === 'dp' ? 'Pessoal' : DEPTOS[d]?.nome || d)))),
    h('button', { type: 'button', class: 'btn ghost sm cad-ed', onclick: () => form(e) }, e.compartilhada ? 'Ver cadastro' : 'Editar cadastro'));
  function desenha() {
    const q = busca.value.trim().toLowerCase(); const qd = q.replace(/\D/g, '');
    const ok = (e) => !q || e.razao.toLowerCase().includes(q) || (e.estabelecimento || '').toLowerCase().includes(q) || (qd && e.cnpj.includes(qd));
    // agrupadas como nos departamentos: mesma raiz de CNPJ, matriz em cima e filiais embaixo
    const raizes = new Map();
    for (const e of todas) { const k = e.cnpj.slice(0, 8); if (!raizes.has(k)) raizes.set(k, []); raizes.get(k).push(e); }
    const grupos = [...raizes.values()].map((l) => { const ord = l.slice().sort((x, y) => ehMatriz(y) - ehMatriz(x) || x.cnpj.localeCompare(y.cnpj)); return { m: ord[0], fs: ord.slice(1) }; })
      .filter((g) => ok(g.m) || g.fs.some(ok)).sort((x, y) => x.m.razao.localeCompare(y.m.razao));
    lista.replaceChildren(...(grupos.length ? grupos.map((g) => h('div', { class: 'cad-g' }, linha(g.m, false), ...g.fs.filter((f) => ok(f) || ok(g.m)).map((f) => linha(f, true))))
      : [h('div', { class: 'vazio2' }, icon('conf', 28), h('b', null, todas.length ? 'Nenhuma empresa encontrada.' : 'Nenhuma empresa cadastrada ainda.'), h('p', null, todas.length ? 'Tente outro nome ou CNPJ.' : 'Cadastre a primeira empresa ou entre com um código.'))]));
  }
  desenha();
  const dono = S.escritorio && souDonoEsc(S.escritorio);
  corpo.replaceChildren(
    h('div', { class: 'cad-cab' }, h('div', null, h('h1', null, 'Empresas e cadastro'), h('p', { class: 'hsub' }, `${qtdEmp(todas.length)}${S.escritorio ? ' no escritório ' + nomeE : ''}. Aqui fica o cadastro; dentro dos departamentos fica só o trabalho.`)),
      h('div', { class: 'cad-acts' },
        h('button', { class: 'btn ghost', id: 'cad-codigo', onclick: entrarComCodigo }, '⇄ Entrar com código'),
        h('button', { class: 'btn primary', id: 'cad-nova', onclick: () => form(null) }, '+ Cadastrar empresa'))),
    h('div', { class: 'cad-sec' }, busca, lista),
    escEsc || !S.escritorio ? h('div', { class: 'cad-esc' }, h('h3', null, 'Escritório'),
      S.escritorio ? h('div', { class: 'cad-escl' }, logoEsc(nomeE, logoDoEsc(S.escritorio), 'm'), h('div', null, h('b', null, nomeE), h('small', null, escEsc?.cnpj ? 'CNPJ ' + fmtCNPJ(escEsc.cnpj) : 'CNPJ não informado'))) : null,
      h('div', { class: 'cad-escb' },
        dono ? h('button', { class: 'btn ghost', id: 'cad-esc-ed', onclick: () => editarEscritorio(escEsc) }, 'Nome, CNPJ ou excluir') : null,
        S.escritorio ? h('button', { class: 'btn ghost', id: 'cad-esc-eq', onclick: () => abrirPainelEscritorio() }, 'Equipe e permissões') : null,
        S.escritorio ? h('button', { class: 'btn ghost', id: 'cad-esc-logo', onclick: async () => { S.depto = 'cliente'; await entrarDepto('cliente', 'cli_marca'); } }, 'Logo do escritório') : null,
        h('button', { class: 'btn ghost so-pc', id: 'cad-esc-novo', onclick: () => editarEscritorio(null) }, '+ Novo escritório'))) : null);
}
// botão voltar do navegador: reabre uma tela anterior (departamento, escritório, empresa e tela)
async function voltarPara({ depto, esc, viewEsc, id, view }) {
  rodadaResumo++; await filaResumo;
  if (depto && depto !== S.depto) { S.depto = deptoValido(depto); aplicarTema(S.depto); try { sessionStorage.setItem('apura.depto', S.depto); } catch { /* */ } }
  if (id) { await carregarEmpresas(); await abrirEmpresa(id, view); return; }
  if ((esc || null) !== (S.escritorio || null)) { S.escritorio = esc || null; try { sessionStorage.setItem('apura.esc', S.escritorio || ''); } catch { /* */ } }
  await carregarEmpresas(); await abrirEscritorio(viewEsc || 'painel');
}
// Área do Cliente na tela inicial: quantos clientes já têm acesso
async function resumoCliente() {
  const escs = S.escritorios || [];
  if (!escs.length) return { texto: 'Crie um escritório para começar', sub: 'A Área do Cliente funciona por escritório: cada cliente vê a marca do escritório dele.', cor: '', acao: ['Criar escritório', () => editarEscritorio(null)] };
  try {
    const l = (await Promise.all(escs.map((x) => S.store.clienteAcessos(x.id).catch(() => [])))).flat().filter((a) => a.ativo !== false);
    const rs = await Promise.all(escs.map((x) => S.store.cliResumo?.(x.id).catch(() => null)));
    const nov = rs.reduce((t, r) => t + (r ? Object.values(r.novas || {}).reduce((a, b) => a + Number(b || 0), 0) + Number(r.mensagens || 0) : 0), 0);
    if (nov) return { texto: `${nov} novidade${nov > 1 ? 's' : ''} dos clientes`, cor: 'amber', n: nov, rotulo: nov > 1 ? 'novidades dos clientes' : 'novidade dos clientes',
      grupos: [['pedidos', 'Pedidos'], ['mensagens', 'Mensagens']].map(([c, t]) => ({ nome: t, n: rs.reduce((x, r) => x + (c === 'mensagens' ? Number(r?.mensagens || 0) : Object.values(r?.novas || {}).reduce((a, b) => a + Number(b || 0), 0)), 0) })).filter((g) => g.n) };
    return l.length ? { texto: `${l.length} cliente${l.length > 1 ? 's' : ''} com acesso`, cor: 'green' } : { texto: 'Nenhum cliente com acesso ainda', cor: '' };
  } catch { return { texto: '', cor: '' }; }
}
// situação de cada departamento na tela inicial (só uma linha)
// um departamento por vez: cada um carrega as próprias empresas, e nada fica trocado no fim
let filaResumo = Promise.resolve(); let rodadaResumo = 0;
function resumoDepto(k) {
  const rodada = rodadaResumo;
  if (k === 'cliente') return resumoCliente();
  if (k === 'financeiro') return Promise.resolve({ texto: 'Contas, fluxo de caixa e bancos', cor: '' });
  const p = filaResumo.then(async () => {
    if (rodada !== rodadaResumo) return { texto: '', cor: '' }; // já saiu da tela inicial: não carrega mais nada
    const ant = { depto: S.depto, empresas: S.empresas, todas: S.todasEmpresas }; S.depto = k;
    try {
      await carregarEmpresas(); const D = await carregarDados(); const us = D.pend.filter((it) => it.u.cor === 'red'); const urg = us.length;
      // agrupadas por tipo: "(2) DCTFWeb", "(4) PGDAS-D · envio da guia", "(1) SPED Contribuições · envio da declaração"
      const grupos = new Map();
      for (const it of us) { const nm = nomeGrupoPend(it); grupos.set(nm, (grupos.get(nm) || 0) + 1); }
      const gl = [...grupos].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome));
      return urg ? { texto: `${urg} pendência${urg > 1 ? 's' : ''} urgente${urg > 1 ? 's' : ''}`, cor: 'amber', n: urg, grupos: gl } : { texto: 'Em dia', cor: 'green', n: 0, grupos: [] };
    } finally { S.depto = ant.depto; S.empresas = ant.empresas; S.todasEmpresas = ant.todas; }
  });
  filaResumo = p.catch(() => {});
  return p;
}
// nome do grupo de uma pendência na tela inicial
function nomeGrupoPend(it) {
  if (it.tipo === 'obrigacao') { const n = String(it.ob?.nome || it.titulo || '').split(' (')[0]; return /DAS|PGDAS|DARF|guia/i.test(n) ? `${n} · envio da guia` : `${n} · envio da declaração`; }
  if (it.tipo === 'guia') return it.acao === 'fatura' ? 'Contestar fatura da Fronteira' : 'Pagamento de guia';
  return it.a?.titulo || it.titulo || 'Outras';
}
async function entrarDepto(k, vista = 'painel') {
  rodadaResumo++; await filaResumo;
  S.depto = deptoValido(k); aplicarTema(S.depto);
  try { sessionStorage.setItem('apura.depto', S.depto); } catch { /* */ }
  await carregarEmpresas();
  const veioDoF5 = primeiraTela && !aberturaPendente; aberturaPendente = false; primeiraTela = false;
  await abrirEscritorio(vista);
  if (!veioDoF5) document.getElementById('app')?.classList.add('chegando');
}
function menuDepto(ancora) {
  if (document.querySelector('.dropdown:not(.saindo)')) { fecharMenus(); return; }
  const op = (k) => h('button', { class: S.depto === k ? 'on' : '', onclick: () => { fecharMenus(); if (k !== S.depto) entrarDepto(k); } }, h('span', { class: 'dpt dpt-' + k }), DEPTOS[k].nome, S.depto === k ? h('span', { class: 'ok' }, '✓') : null);
  // o menu fica solto na página (fora do menu lateral), para não ser cortado quando o menu está recolhido
  const r = ancora.getBoundingClientRect();
  const dd = h('div', { class: 'dropdown deptdd solto', style: { left: r.left + 'px', top: r.bottom + 6 + 'px' }, onclick: (e) => e.stopPropagation() },
    h('button', { class: 'dd-ini', onclick: () => { fecharMenus(); telaInicio(); } }, '⌂ Tela inicial'), h('div', { class: 'sep' }), h('div', { class: 'ddh' }, 'Departamento'), ...Object.keys(DEPTOS).map(op));
  document.body.append(dd);
}
function faixaAvisos() {
  let fechados = []; try { fechados = JSON.parse(sessionStorage.getItem('apura.avisos') || '[]'); } catch { /* */ }
  const vis = (S.avisos || []).filter((a) => a.ativo && !fechados.includes(a.id));
  if (!vis.length) return null;
  const box = h('div', { class: 'avisos' }, ...vis.map((a) => h('div', { class: 'msg slim ' + (a.nivel === 'atencao' ? 'warn' : 'info'), style: { display: 'flex', gap: '10px', alignItems: 'flex-start' } },
    h('div', { style: { flex: 1 } }, h('b', null, a.titulo), a.texto ? h('span', null, ' — ' + a.texto) : null),
    h('button', { class: 'x', title: 'Fechar', onclick: (e) => { fechados.push(a.id); try { sessionStorage.setItem('apura.avisos', JSON.stringify(fechados)); } catch { /* */ } e.target.closest('.msg').remove(); } }, '×'))));
  return box;
}
function contextoAtual() { return S.empresa ? `${S.empresa.razao} · ${VIEWS[S.view]?.nome || ''}` : `Escritório ${nomeEscritorio()} · ${NAV_ESC[S.viewEsc]?.nome || ''}`; }

// ============================== ACESSO ==============================
function moldura(...conteudo) {
  // área do cliente: login e senha com a marca do escritório; o apuraweb aparece só no rodapé, discreto
  if (MARCA_CLI || naAreaCliente()) {
    const M = MARCA_CLI; const P = PALETAS[M?.paleta] || PALETAS.azul;
    // celular: faixa com a cor e a logo do escritório em cima e o cartão do login por cima da faixa
    const caixa = h('div', { class: 'auth cli' },
      h('div', { class: 'cli-hero' }, h('div', { class: 'ca-lmarca', id: 'ca-lmarca' },
        M?.logo ? h('span', { class: 'cli-logo' }, h('img', { src: M.logo, alt: M.nome || 'Logo do escritório' })) : h('span', { class: 'ca-mono' }, M ? iniciais(M.nome) : icon('users', 22)),
        h('b', null, M?.nome || 'Área do cliente'), h('small', null, M ? 'Área do cliente' : 'O app do seu escritório de contabilidade'))),
      h('div', { class: 'abox' }, ...conteudo),
      h('div', { class: 'afoot' }, 'by ', h('b', null, 'apuraweb')));
    caixa.style.setProperty('--cli-topo', P.topo); caixa.style.setProperty('--cli-dest', P.destaque);
    return caixa;
  }
  // logo no mesmo lugar do site e do sistema (canto de cima, à esquerda) e o caminho de volta para o site
  return h('div', { class: 'auth' }, h('div', { class: 'deco' }),
    h('div', { class: 'atopo' }, h('a', { class: 'atopo-logo', href: '/', 'aria-label': 'apura., voltar ao site' }, logoVivo()), h('a', { class: 'btn ghost sm', href: '/', id: 'voltar-site' }, '← Voltar ao site')),
    h('div', { class: 'abox' }, ...conteudo),
    h('div', { class: 'afoot' }, 'apura. · acesso somente por convite'));
}
// marca do escritório na área do cliente: nome na aba, logo como ícone e a cor do celular
let MARCA_CLI = null;
function aplicarMarcaCli(m) {
  if (!m) return; MARCA_CLI = m;
  try { sessionStorage.setItem('apura.areaCli', '1'); } catch { /* */ }
  document.title = m.nome || 'Área do cliente';
  const P = PALETAS[m.paleta] || PALETAS.azul;
  let tc = document.querySelector('meta[name=theme-color]'); if (!tc) { tc = h('meta', { name: 'theme-color' }); document.head.appendChild(tc); } tc.setAttribute('content', P.topo);
  if (m.logo) { const ic = document.querySelector('link[rel=icon]') || document.head.appendChild(h('link', { rel: 'icon' })); ic.setAttribute('href', m.logo); }
  document.querySelector('link[rel=manifest]')?.setAttribute('href', '/cliente.webmanifest'); document.querySelector('link[rel=apple-touch-icon]')?.setAttribute('href', '/assets/cliente-180.png');
  if (!document.querySelector('link[rel=manifest]')) document.head.append(h('link', { rel: 'manifest', href: '/cliente.webmanifest' }), h('link', { rel: 'apple-touch-icon', href: '/assets/cliente-180.png' }));
  if (!document.querySelector('meta[name=apple-mobile-web-app-title]')) document.head.append(h('meta', { name: 'apple-mobile-web-app-title', content: 'Meu contador' }));
  modoAplicativo();
}
// 1.31: app do cliente com cara de aplicativo no celular: tela travada, sem zoom e sem a página "elástica"
function modoAplicativo() {
  const vp = document.querySelector('meta[name=viewport]') || document.head.appendChild(h('meta', { name: 'viewport' }));
  vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  if (!document.querySelector('meta[name=apple-mobile-web-app-capable]')) document.head.append(h('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }), h('meta', { name: 'mobile-web-app-capable', content: 'yes' }), h('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }));
  document.documentElement.classList.add('ca-modoapp');
  if (modoAplicativo.feito) return; modoAplicativo.feito = true;
  // o Safari do iPhone ignora o user-scalable: o zoom de pinça é barrado aqui
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
// endereço próprio do escritório: apuraweb.com.br/cliente/nome-do-escritorio (nos testes, ?cliente=nome)
function enderecoCliente() {
  const m = location.pathname.match(/\/cliente\/([a-z0-9-]{3,40})\/?$/i);
  const q = new URLSearchParams(location.search).get('cliente');
  const e = String(m?.[1] || q || '').toLowerCase();
  if (e) { try { localStorage.setItem('apura.cli.end', e); } catch { /* */ } return e; }
  try { return localStorage.getItem('apura.cli.end') || ''; } catch { return ''; }
}

// endereço da área do cliente: apuraweb.com.br/cliente (nos testes, ?cliente)
const naContador = () => /^\/contador\/?$/.test(location.pathname);
const naAreaCliente = () => /^\/(cliente(\/|$)|c\/)/.test(location.pathname) || new URLSearchParams(location.search).has('cliente') || (() => { try { return sessionStorage.getItem('apura.areaCli') === '1'; } catch { return false; } })();
function telaLogin({ erro, info, aviso }) {
  S.empresa = null; desligarVoltar();
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'username', placeholder: 'seu@email.com', id: 'email' });
  const senha = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'Sua senha', id: 'senha' });
  const msg = h('div', { class: 'msg hide' });
  const mostra = (t, tipo) => { msg.className = 'msg ' + tipo; msg.textContent = t; };
  if (erro) mostra(erro, 'err'); else if (info) mostra(info, 'ok');
  const btn = h('button', { class: 'btn primary lg', type: 'submit', id: 'entrar' }, 'Entrar');
  const semBanco = aviso === 'naoConfigurado';
  if (semBanco) { email.disabled = true; senha.disabled = true; btn.disabled = true; mostra('O sistema ainda não está conectado ao banco de dados (veja o guia de publicação). Enquanto isso, você pode explorar em modo demonstração.', 'info'); }

  const form = h('form', { novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    if (!email.value.trim() || !senha.value) { mostra('Informe e-mail e senha.', 'err'); return; }
    btn.disabled = true; btn.textContent = 'Entrando…';
    try { await S.real.entrar(email.value, senha.value); S.store = S.real; try { sessionStorage.removeItem('apura.demo'); } catch { /* */ } aberturaPendente = true; await entrarNoSistema(); }
    catch (e) { mostra(e.message, 'err'); btn.disabled = false; btn.textContent = 'Entrar'; }
  } },
  msg,
  h('div', { class: 'field' }, h('label', { class: 'lbl', for: 'email' }, 'E-mail'), email),
  h('div', { class: 'field' }, h('label', { class: 'lbl', for: 'senha' }, 'Senha'), senha),
  btn,
  h('div', { class: 'alinks' },
    semBanco ? h('span') : h('a', { onclick: telaEsqueci }, 'Esqueci minha senha'),
    // o modo demonstração não fica mais aberto na tela de login: só quem já entrou liga (menu do usuário). Nos testes, o link continua.
    naAreaCliente() || !window.__teste ? h('span') : h('a', { onclick: () => { aberturaPendente = true; entrarDemo(); }, id: 'linkdemo' }, 'Modo demonstração')));
  if (!naAreaCliente() && !MARCA_CLI) form.prepend(h('h2', { class: 'atit' }, 'Entrar no apura.'));
  if (naAreaCliente()) form.prepend(h('div', { class: 'ca-login', id: 'ca-login' }, h('b', null, 'Bem-vindo'), h('small', null, 'Entre com o e-mail que o seu escritório cadastrou.')));
  root.replaceChildren(moldura(form));
  // no celular o teclado não abre sozinho (ele empurrava a tela e dava zoom)
  if (!semBanco && !matchMedia('(pointer: coarse)').matches) email.focus();
}

function telaConvite(token, t) {
  const msg = h('div', { class: 'msg hide' });
  const btn = h('button', { class: 'btn primary lg', type: 'button', id: 'conv-ok', onclick: async () => {
    btn.disabled = true; btn.textContent = 'Confirmando…';
    try {
      await S.real.confirmarConvite(token, t);
      if (!MARCA_CLI) { try { const l = await S.real.clienteEu(); if (l.length) aplicarMarcaCli({ nome: l[0].escritorio, logo: l[0].logo, paleta: l[0].paleta }); } catch { /* */ } }
      telaDefinirSenha(t === 's' ? 'recuperar' : 'convite');
    } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; btn.disabled = false; btn.textContent = 'Continuar'; }
  } }, 'Continuar');
  root.replaceChildren(moldura(h('div', { class: 'ca-convite' },
    h('h2', null, t === 's' ? 'Criar nova senha' : 'Boas-vindas!'),
    h('div', { class: 'desc' }, t === 's' ? 'Toque em Continuar para criar uma nova senha de acesso.' : naAreaCliente() ? 'Seu escritório liberou o seu acesso. Toque em Continuar para criar a sua senha.' : 'Você foi convidado para o apura. Toque em Continuar para criar a sua senha.'),
    msg, btn,
    h('div', { class: 'alinks' }, h('a', { onclick: () => telaLogin({}) }, 'Já tenho senha'), h('span')))));
}

function telaEsqueci() {
  const email = h('input', { class: 'input', type: 'email', placeholder: 'seu@email.com' });
  const msg = h('div', { class: 'msg hide' });
  const btn = h('button', { class: 'btn primary lg', type: 'submit' }, 'Enviar link');
  const form = h('form', { novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    if (!/.+@.+\..+/.test(email.value)) { msg.className = 'msg err'; msg.textContent = 'Informe um e-mail válido.'; return; }
    btn.disabled = true;
    try { await S.real.esqueciSenha(email.value); }
    catch (e) { msg.className = 'msg err'; msg.textContent = e.message; btn.disabled = false; return; }
    // Mesmo texto exista ou não a conta (não revela quem está cadastrado)
    msg.className = 'msg ok'; msg.textContent = `Se este e-mail tiver acesso${MARCA_CLI || naAreaCliente() ? '' : ' ao apura.'}, você vai receber um link para criar uma nova senha.`;
  } },
  h('h2', null, 'Esqueci minha senha'), h('div', { class: 'desc' }, 'Informe o e-mail do seu acesso. Enviaremos um link para criar uma nova senha.'),
  msg, h('div', { class: 'field' }, email), btn,
  h('div', { class: 'alinks' }, h('a', { onclick: () => telaLogin({}) }, '← Voltar ao login'), h('span')));
  root.replaceChildren(moldura(form));
  email.focus();
}

function telaDefinirSenha(modo) {
  const convite = modo === 'convite';
  const nome = h('input', { class: 'input', placeholder: 'Como você quer ser chamado', autocomplete: 'name' });
  const s1 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'mínimo 8 caracteres' });
  const s2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'repita a senha' });
  const msg = h('div', { class: 'msg hide' });
  const btn = h('button', { class: 'btn primary lg', type: 'submit' }, convite ? 'Criar meu acesso' : 'Salvar nova senha');
  const form = h('form', { novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    const erro = (t) => { msg.className = 'msg err'; msg.textContent = t; };
    if (convite && !nome.value.trim()) return erro('Informe seu nome.');
    if (s1.value.length < 8) return erro('A senha precisa ter pelo menos 8 caracteres.');
    if (s1.value !== s2.value) return erro('As senhas não conferem.');
    btn.disabled = true; btn.textContent = 'Salvando…';
    try {
      await S.real.definirSenha(s1.value, convite ? nome.value.trim() : null);
      if (convite && (MARCA_CLI || naAreaCliente())) { try { await S.real.salvarChamar(nome.value.trim()); } catch { /* pergunta depois */ } }
      S.store = S.real;
      await S.real.registrar(null, 'geral', convite ? 'Acesso criado pelo convite' : 'Senha redefinida');
      toast(convite ? (MARCA_CLI || naAreaCliente() ? 'Acesso criado.' : 'Acesso criado. Bem-vindo ao apura.!') : 'Senha alterada.');
      aberturaPendente = true; await entrarNoSistema();
    } catch (e) { erro(e.message); btn.disabled = false; btn.textContent = convite ? 'Criar meu acesso' : 'Salvar nova senha'; }
  } },
  h('h2', null, convite ? (MARCA_CLI || naAreaCliente() ? 'Boas-vindas!' : 'Bem-vindo ao apura.') : 'Criar nova senha'),
  h('div', { class: 'desc' }, convite ? 'Seu convite foi confirmado. Defina seu nome e sua senha para entrar.' : 'Defina a nova senha do seu acesso.'),
  msg,
  convite ? h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Seu nome'), nome) : null,
  h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Senha'), s1),
  h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Confirmar senha'), s2),
  btn,
  h('div', { class: 'alinks' }, h('a', { id: 'senha-voltar', onclick: async () => { try { await S.real.sair(); } catch { /* */ } telaLogin({}); } }, '← Voltar ao login'), h('span')));
  root.replaceChildren(moldura(form));
  (convite ? nome : s1).focus();
}

// ========================= MODO DEMONSTRAÇÃO =========================
async function entrarDemo() {
  S.store = new DemoStore();
  try { sessionStorage.setItem('apura.demo', '1'); } catch { /* */ }
  await entrarNoSistema();
}
async function alternarDemo() {
  fecharMenus();
  if (S.store.demo) {
    try { sessionStorage.removeItem('apura.demo'); } catch { /* */ }
    const sess = S.real ? await S.real.sessao() : null;
    if (!sess) { S.store = null; aplicarFaixaDemo(); telaLogin({ info: 'Você saiu do modo demonstração.' }); return; }
    S.store = S.real; S.empresa = null; await entrarNoSistema(); toast('Modo demonstração desligado. Você está nos seus dados reais.');
  } else { S.empresa = null; await entrarDemo(); toast('Modo demonstração: dados fictícios, nada é salvo.'); }
}
function aplicarFaixaDemo() {
  document.querySelector('.demobar')?.remove();
  const ativo = !!S.store?.demo;
  document.body.classList.toggle('demo', ativo);
  if (ativo) document.body.prepend(h('div', { class: 'demobar', role: 'status' }, 'Modo demonstração', h('span', { class: 'longo' }, ' · dados fictícios · nada é salvo'),
    h('button', { onclick: alternarDemo }, 'Sair', h('span', { class: 'longo' }, ' do modo demonstração'))));
}

async function sair() {
  fecharMenus();
  if (S.store?.demo && !(S.real && await S.real.sessao())) { S.store = null; aplicarFaixaDemo(); try { sessionStorage.removeItem('apura.demo'); } catch { /* */ } telaLogin({}); return; }
  try { sessionStorage.removeItem('apura.demo'); } catch { /* */ }
  S.store = null; aplicarFaixaDemo();
  await S.real.sair();
  telaLogin({ info: 'Você saiu do apura.' });
}

// ============================== MENU DO USUÁRIO ==============================
// menu recolhido: o nome do item aparece ao lado ao passar o mouse
document.addEventListener('mouseover', (e) => {
  const a = e.target.closest?.('#app .side .nav a[data-tip]');
  document.querySelectorAll('.tip-nav').forEach((t) => { if (!a || t.dataset.de !== a.id) t.parentNode?.removeChild(t); });
  if (!a || !document.body.classList.contains('menu-mini') || document.querySelector(`.tip-nav[data-de="${a.id}"]`)) return;
  const r = a.getBoundingClientRect();
  document.body.append(h('div', { class: 'tip-nav', 'data-de': a.id, style: { left: r.right + 10 + 'px', top: r.top + r.height / 2 + 'px' } }, a.dataset.tip));
});
function fecharMenus() { document.querySelectorAll('.dropdown:not(.saindo)').forEach((d) => d.remove()); }
document.addEventListener('click', (e) => { if (!e.target.closest('.dropdown') && !e.target.closest('[data-menu]')) fecharMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenus(); });

function menuUsuario(ancora, extras = []) {
  if (!S.store) return;
  if (document.querySelector('.dropdown:not(.saindo)')) { fecharMenus(); return; }
  const tg = h('span', { class: 'toggle' + (S.store.demo ? ' on' : '') });
  const dd = h('div', { class: 'dropdown', role: 'menu', onclick: (e) => e.stopPropagation() },
    h('div', { style: { padding: '10px 12px 8px' } }, h('b', null, S.perfil?.chamar || S.perfil?.nome || ''), h('div', { class: 'small muted' }, S.perfil?.email || '')),
    h('div', { class: 'sep' }),
    ...extras,
    !S.store.demo ? h('div', { class: 'di', id: 'btn-chamar', onclick: () => { fecharMenus(); trocarChamar(); } }, h('span', { class: 'dic' }, icon('users', 16), 'Como quero ser chamado')) : null,
    h('div', { class: 'di', id: 'btn-suporte', onclick: () => { fecharMenus(); abrirSuporte(S.store, contextoAtual()); } }, h('span', { class: 'dic' }, icon('suporte', 16), 'Falar com o suporte')),
    S.admin ? h('div', { class: 'di', id: 'btn-mestre', onclick: () => { fecharMenus(); telaMestre(); } }, h('span', { class: 'dic' }, icon('mestre', 16), 'Área Mestre')) : null,
    h('div', { class: 'di', onclick: alternarDemo, id: 'tg-demo' }, h('span', null, 'Modo demonstração'), tg),
    h('div', { class: 'sep' }),
    h('div', { class: 'di', onclick: sair, id: 'btn-sair' }, 'Sair'),
    h('div', { class: 'small muted', style: { padding: '6px 12px 2px', fontSize: '10.5px' } }, 'apura. versão ' + VERSAO));
  // posição fixa (o menu lateral corta elementos que saem dele)
  const r = ancora.getBoundingClientRect();
  dd.style.position = 'fixed'; dd.style.top = 'auto'; dd.style.right = 'auto';
  if (ancora.closest('.side')) { dd.style.left = Math.max(8, r.left) + 'px'; dd.style.bottom = (innerHeight - r.top + 8) + 'px'; }
  else { dd.style.top = (r.bottom + 10) + 'px'; dd.style.right = Math.max(8, innerWidth - r.right) + 'px'; }
  document.body.appendChild(dd);
}

// ============================== ÚLTIMAS ESCOLHAS (conveniência deste navegador) ==============================
const lembrado = (k, padrao) => { try { const v = localStorage.getItem('apura.u.' + k); return v === null ? padrao : JSON.parse(v); } catch { return padrao; } };
const lembrar = (k, v) => { try { localStorage.setItem('apura.u.' + k, JSON.stringify(v)); } catch { /* */ } };

// ============================== DADOS DO ESCRITÓRIO ==============================
const rotulosTipo = (t = []) => t.map((x) => ({ industria: 'Indústria', comercio: 'Comércio', servicos: 'Serviços' }[x])).filter(Boolean);
const soServicos = (e) => (e?.tipos || []).length > 0 && (e.tipos || []).every((t) => t === 'servicos');
// módulos de fechamento conforme o regime: Simples não entrega EFD-Contribuições; só serviços não tem ICMS (Fronteira e SPED Fiscal); MEI não tem nenhum
const modulosDe = (e) => {
  if (S.depto === 'dp') return ['ponto']; if (['compras', 'financeiro', 'monit'].includes(S.depto)) return [];
  const reg = regimeDe(e); if (reg === 'mei') return [];
  const serv = soServicos(e); const m = [];
  if (!serv) m.push('fronteira', 'sped');
  if (reg !== 'simples' && !ehFilial(e)) m.push('contrib'); // EFD-Contribuições: só a matriz entrega (vale para o CNPJ inteiro)
  m.push('nfse');
  if (reg === 'simples') m.push('simples');
  return m;
};
const SIGLA_MOD = { simples: 'Simples', fronteira: 'Fronteira', sped: 'EFD', contrib: 'Contrib.', nfse: 'NFS-e', ponto: 'Ponto', atividades: 'Ativ.' };
const NOME_MOD = { simples: 'Simples Nacional', fronteira: 'Fronteira', sped: 'SPED Fiscal', contrib: 'SPED Contribuições', nfse: 'NFS-e', ponto: 'Auditoria de ponto' };
const nomeDepto = (fiscal, compras, dp) => (S.depto === 'dp' ? dp : S.depto === 'compras' ? compras : fiscal);
const ehMatriz = (e) => !ehFilial(e);
const nomeCurto = (e) => (e ? `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}` : 'Escritório (sem empresa)');

S.trocarComp = (c) => { S.comp = c; try { localStorage.setItem('apura.u.comp', JSON.stringify(c)); } catch { /* */ } desenhaView(); };
// relatórios sem a logo do apura.: usam a marca do escritório da empresa aberta (ou do escritório selecionado)
definirMarcaEscritorio(async () => {
  const id = S.empresa?.meuEscritorio || S.empresa?.escritorio_id || S.escritorio || (S.escritorios?.length === 1 ? S.escritorios[0].id : null);
  if (!id) return null;
  const esc = (S.escritorios || []).find((x) => x.id === id);
  const m = await S.store.clienteMarca?.(id).catch(() => null);
  return { nome: m?.nome || esc?.nome || '', cnpj: esc?.cnpj || '', logo: m?.logo || '' };
});
S.recarregarEmpresas = () => carregarEmpresas().then(() => desenhaView()).catch(() => {});
async function carregarEmpresas() {
  const [emps, parts, escs, eu, favs] = await Promise.all([S.store.empresas(), S.store.participacoes().catch(() => []), S.store.escritorios().catch(() => []), S.store.eu().catch(() => null), S.store.favoritos?.().catch(() => []) || []]);
  S.eu = eu; S.escritorios = escs; S.favoritos = new Set(favs || []);
  // escritório compartilhado: o que cada um pode em cada departamento (sem escritório compartilhado, pode tudo)
  const pods = await Promise.all(escs.map((x) => (S.store.meusPoderes ? S.store.meusPoderes(x.id).catch(() => null) : null)));
  S.poderesEsc = Object.fromEntries(escs.map((x, i) => [x.id, pods[i]]));
  const doEscritorio = new Set(escs.map((x) => x.id));
  S.todasEmpresas = emps.filter((e) => !e.juntada_com).map((e) => {
    const compartilhada = !!(eu && e.owner && e.owner !== eu);
    const p = parts.find((x) => x.empresa_id === e.id);
    // empresa de outra pessoa dentro de um escritório em que eu estou: fica nesse escritório
    const noEsc = compartilhada && e.escritorio_id && doEscritorio.has(e.escritorio_id);
    return { ...e, compartilhada: compartilhada && !noEsc, deOutro: compartilhada, meuEscritorio: compartilhada && !noEsc ? (p?.escritorio_id || null) : (e.escritorio_id || null) };
  }).filter((e) => nivelDepto(e.meuEscritorio, S.depto) !== 'nenhum');
  if (S.escritorio && !escs.some((x) => x.id === S.escritorio)) S.escritorio = null;
  // Geral (sem escritório escolhido): todas as empresas de todos os escritórios
  S.empresas = S.todasEmpresas.filter((e) => (!S.escritorio || (e.meuEscritorio || null) === S.escritorio) && empresaNoDepto(e, S.depto));
}
// nível no departamento: 'editar', 'ver' ou 'nenhum' (definido pelo responsável no escritório compartilhado)
function nivelDepto(esc, dep) { return (esc && S.poderesEsc?.[esc]?.niveis?.[dep]) || 'editar'; }
function avisoNivel(esc) {
  const n = nivelDepto(esc, S.depto); if (n === 'editar') return null;
  return h('div', { class: 'msg slim info', id: 'aviso-nivel', style: { marginBottom: '12px' } }, `Neste escritório você pode ver o ${DEPTOS[S.depto].nome.toLowerCase()}, mas não alterar. Quem define isso é o responsável pelo departamento.`);
}
const ehFav = (e) => !!S.favoritos?.has(e.id);
// estrela de favorita: as que você mais usa ficam em cima
function estrela(e, depois) {
  const b = h('button', { class: 'fav' + (ehFav(e) ? ' on' : ''), type: 'button', title: ehFav(e) ? 'Tirar das favoritas' : 'Marcar como favorita (fica em cima)', 'aria-pressed': String(ehFav(e)), onclick: async (ev) => {
    ev.stopPropagation(); const ligar = !ehFav(e);
    ligar ? S.favoritos.add(e.id) : S.favoritos.delete(e.id);
    try { await S.store.salvarFavorito(e.id, ligar); } catch (err) { ligar ? S.favoritos.delete(e.id) : S.favoritos.add(e.id); toast(err.message); }
    depois?.();
  } }, ehFav(e) ? '★' : '☆');
  return b;
}
// tudo que o painel, a agenda e as pendências precisam (só as empresas do escritório escolhido)
async function carregarDados() {
  const emps = S.empresas; const ids = emps.map((e) => e.id);
  const comps = [-3, -2, -1, 0, 1, 2].map((n) => compSoma(S.comp, n));
  const [guias0, atv, feitas, resTodos, transf, certs, caps] = await Promise.all([
    S.store.guiasDe(ids).catch(() => []), S.store.atividades().catch(() => []), S.store.feitas(comps[0] + '-01', comps[5] + '-01').catch(() => []),
    S.store.resumos(ids, comps[0] + '-01', comps[5] + '-01').catch(() => []), Promise.all(emps.map((e) => S.store.transferidas(e.id).catch(() => []))).then((l) => l.flat()),
    ['fiscal', 'monit'].includes(S.depto) ? S.store.certificados(ids).catch(() => []) : [], S.depto === 'monit' ? S.store.capturadas(ids).catch(() => []) : []]);
  const certidoes = S.depto === 'monit' ? await S.store.certidoes(ids).catch(() => []) : [];
  const [funcs, sinds] = S.depto === 'dp' ? await Promise.all([S.store.funcionariosDe?.(ids).catch(() => []) || [], S.store.sindicatosDe?.(ids).catch(() => []) || []]) : [[], []];
  // guias do Fronteira repetidas (versões antigas): ficam só as mais recentes
  const rep = guiasRepetidas(guias0);
  if (rep.length && !S.limpouGuias) { S.limpouGuias = true; for (const g of rep) await S.store.excluirGuia(g.id).catch(() => {}); }
  const res = resTodos.filter((r) => String(r.competencia).slice(0, 7) === S.comp);
  // guia do Fronteira cuja fatura foi excluída: não conta como "a contestar" nem "a pagar"
  const c7 = (x) => String(x.competencia).slice(0, 7);
  const guias = unicasGuias(guias0.filter((g) => !rep.includes(g))).map((g) => {
    if (g.modulo !== 'fronteira' || !comps.includes(c7(g)) || g.dados?.exemplo) return g;
    const aps = resTodos.filter((a) => a.empresa_id === g.empresa_id && c7(a) === c7(g) && ehFronteira(a));
    const tem = g.apuracao_id ? aps.some((a) => a.id === g.apuracao_id) : aps.some((a) => !a.receita || a.receita === g.receita);
    return tem ? g : { ...g, semFatura: true };
  });
  const atividades = atv.filter((a) => atividadeNoDepto(a, S.depto) && (!S.escritorio || (a.escritorio_id || null) === S.escritorio || (a.alcance?.empresas || []).some((id) => ids.includes(id))));
  const ocs = ocorrencias(atividades, emps, comps, feitas);
  const fiscal = S.depto === 'fiscal';
  const obrig = fiscal ? itensDeObrigacoes(emps, comps, atividades) : [];
  const todos = ordenar([...(fiscal ? itensDeGuias(guias, emps) : []), ...itensDeAtividades(ocs), ...obrig, ...(fiscal ? itensDeTransferidas(transf, emps) : []), ...(S.depto === 'monit' ? [...itensDeCertificados(certs, emps, caps), ...itensDeCertidoes(certidoes, emps, S.comp)] : []), ...(S.depto === 'dp' ? itensDeDp(funcs, emps, sinds) : [])]);
  const doMes = todos.filter((it) => it.comp === S.comp);
  // de outros meses: o que não foi feito e está atrasado ou vence em até 7 dias (nunca some ao trocar a competência)
  const outros = todos.filter((it) => it.comp !== S.comp && pendente(it) && !it.aguardando && it.venc && it.u.k !== 'prox' && !(it.u.k === 'atrasada' && it.tipo === 'guia' && it.g.modulo === 'fronteira'));
  return { emps, guias, atividades, ocs, feitas, res, todos, doMes, outros, certs, pend: ordenar([...doMes.filter(pendente), ...outros]) };
}
// certificado digital vencendo (30 dias antes) e XMLs capturados que serão apagados em até 5 dias
// DP: férias que precisam começar em até 60 dias (ou vencidas), rescisões a pagar e convenções coletivas (consulta no Mediador)
function itensDeDp(funcs, emps, sinds = []) {
  const out = [];
  const hoje = new Date().toISOString().slice(0, 10);
  for (const s of sinds) {
    const e = emps.find((x) => x.id === s.empresa_id); if (!e || !['nova', 'vencida', 'vence', 'fora_do_ar'].includes(s.status)) continue;
    const nome = s.nome || 'sindicato ' + fmtCNPJ(s.cnpj);
    const fimVig = (s.achados || []).map((a) => a.vigencia_fim).filter((d) => d && d >= hoje).sort()[0];
    const tit = { nova: `Convenção nova registrada: ${nome}`, vencida: `Convenção vencida: ${nome}`, vence: `Convenção vence: ${nome}`, fora_do_ar: `Mediador fora do ar: confira ${nome} pelo PDF` }[s.status];
    out.push({ tipo: 'convencao', id: 'cv|' + s.id, a: { titulo: 'Convenção coletiva' }, emp: e, comp: S.comp, venc: s.status === 'vence' && fimVig ? fimVig : hoje, titulo: tit, sub2: String(s.status_texto || '').slice(0, 140), acao: 'convencoes' });
  }
  for (const f of funcs) {
    const e = emps.find((x) => x.id === f.empresa_id); if (!e) continue;
    if (f.situacao === 'demitido') {
      const r = f.rescisao; if (!r?.resultado || r.paga) continue;
      out.push({ tipo: 'rescisao', id: 'r|' + f.id, a: { titulo: 'Rescisão' }, emp: e, comp: S.comp, venc: r.resultado.prazos[0].data, titulo: `Pagar a rescisão de ${f.nome}`, sub2: `${r.resultado.tipoNome} · CLT, art. 477, § 6º`, valor: r.resultado.totais?.liquido ?? null, acao: 'funcionarios' });
      continue;
    }
    const s = situacaoFerias(f); const p = s.periodo;
    if (!p || !['vencida', 'vence30', 'vence60'].includes(s.status)) continue;
    out.push({ tipo: 'ferias', id: 'f|' + f.id, a: { titulo: 'Férias' }, emp: e, comp: S.comp, venc: s.status === 'vencida' ? p.concFim : p.limiteInicio, titulo: s.status === 'vencida' ? `Férias vencidas: ${f.nome}` : `Programar as férias de ${f.nome}`, sub2: s.status === 'vencida' ? 'Fora do prazo: pagamento em dobro (CLT, art. 137)' : `Saldo de ${p.saldo} dias · iniciar até ${fmtData(p.limiteInicio)}`, acao: 'funcionarios' });
  }
  return out;
}
function itensDeCertificados(certs, emps, caps) {
  const out = [];
  for (const c of certs || []) {
    const e = emps.find((x) => x.id === c.empresa_id); if (!e || !c.validade) continue;
    const d = Math.ceil((new Date(c.validade + 'T23:59:59') - new Date()) / 864e5); if (d > 30) continue;
    out.push({ tipo: 'certificado', id: 'c|' + e.id, a: { titulo: 'Certificado digital' }, emp: e, comp: S.comp, venc: c.validade, titulo: d < 0 ? 'Certificado digital vencido' : 'Certificado digital vence', sub2: 'Renove e envie o novo em Cadastro › Perfil da empresa', acao: 'certificado' });
  }
  const grupos = new Map();
  for (const n of caps || []) { const k = n.empresa_id + '|' + n.competencia; const g = grupos.get(k); if (!g || n.expira_em < g.expira_em) grupos.set(k, n); }
  for (const n of grupos.values()) {
    const e = emps.find((x) => x.id === n.empresa_id); if (!e) continue;
    const d = Math.ceil((new Date(n.expira_em + 'T23:59:59') - new Date()) / 864e5); if (d > 5) continue;
    out.push({ tipo: 'captura', id: 'x|' + e.id + '|' + n.competencia, a: { titulo: 'XMLs capturados' }, emp: e, comp: S.comp, venc: n.expira_em, titulo: `XMLs de ${compLabel(n.competencia)} serão apagados`, sub2: 'Baixe o .zip na Captura de notas para guardar', acao: 'captura' });
  }
  return out;
}
// obrigações do calendário (pelo regime e segmento de cada empresa); some se já houver atividade com o mesmo nome
const normT = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const OBRIG_INICIO = '2026-12-14';
function itensDeObrigacoes(emps, comps, atividades) {
  const out = [];
  for (const e of emps) {
    const feitas = e.perfil_fiscal?.obrig_feitas || {};
    const minhas = atividades.filter((a) => a.ativo !== false && (['todas'].includes(a.alcance?.tipo) || (a.alcance?.empresas || []).includes(e.id) || (a.alcance?.tipo === 'regime' && (a.alcance?.regimes || []).includes(e.regime)))).map((a) => normT(a.titulo));
    const desde = [OBRIG_INICIO, String(e.criado_em || '').slice(0, 10)].sort().pop();
    for (const comp of [compSoma(S.comp, -1), S.comp]) for (const o of obrigacoesDe(e, comp)) {
      if (o.venc < desde) continue; // só a partir desta versão (e do cadastro da empresa): não cria atrasos antigos
      const n = normT(o.nome.split(' (')[0]); if (minhas.some((t) => t.includes(n) || n.includes(t))) continue;
      const f = feitas[o.id + '|' + o.ref]; const semFato = f?.status === 'sem_fato';
      out.push({ tipo: 'obrigacao', id: `o|${e.id}|${o.id}|${o.ref}`, ob: o, a: { titulo: o.nome }, emp: e, comp: o.ref.length === 4 ? comp : o.ref, venc: o.venc, titulo: o.nome, sub2: semFato ? 'Sem fato gerador · entregar sem movimento' : o.confirmado ? 'prazo legal' : 'prazo a confirmar', feita: semFato ? null : f || null, semFato, acao: 'obrigacao' });
    }
  }
  return out;
}
function fechamentoDe(emp, resumos, D) {
  const rs = resumos.filter((r) => r.empresa_id === emp.id);
  const feito = (m) => rs.some((r) => r.status === 'concluida' && !r.resultado?.semMovimento && (m === 'fronteira' ? ehFronteira(r) : (r.modulo || r.dados?.modulo) === m));
  const semMov = (m) => rs.some((r) => (r.modulo || r.dados?.modulo) === m && r.resultado?.semMovimento);
  const andamento = (m) => rs.some((r) => r.status !== 'concluida' && (m === 'fronteira' ? ehFronteira(r) : (r.modulo || r.dados?.modulo) === m));
  // SPED Contribuições gerado pelo PIS e COFINS (o arquivo é um só para o CNPJ: vale para a matriz e as filiais)
  const grupo = [emp.id, emp.perfil_fiscal?.matriz_id].filter(Boolean);
  const pcTxt = resumos.some((r) => grupo.includes(r.empresa_id) && r.status === 'concluida' && (r.modulo || r.dados?.modulo) === 'piscofins' && r.resultado?.txt);
  const itens = modulosDe(emp).map((m) => { const viaPc = m === 'contrib' && pcTxt && !feito(m); return { mod: m, nome: NOME_MOD[m], ok: feito(m) || semMov(m) || viaPc, semMov: semMov(m), viaPc, andamento: !feito(m) && !viaPc && andamento(m) }; });
  const ocs = (D?.ocs || []).filter((o) => o.emp?.id === emp.id && o.comp === S.comp);
  if (ocs.length) itens.push({ mod: 'atividades', nome: 'Atividades', ok: ocs.every((o) => o.feita), extra: `${ocs.filter((o) => o.feita).length}/${ocs.length}` });
  return { itens, completo: itens.every((x) => x.ok), travada: (emp.travas || []).includes(S.comp) };
}
// validade do certificado digital na carteira
function certPill(e, D) {
  const c = (D.certs || []).find((x) => x.empresa_id === e.id);
  if (!c) return h('span', { class: 'certp none', title: 'Sem certificado digital cadastrado' }, icon('cert', 13));
  const d = Math.ceil((new Date(c.validade + 'T23:59:59') - new Date()) / 864e5);
  return h('span', { class: 'certp ' + (d < 0 ? 'red' : d <= 30 ? 'amber' : 'ok'), title: `Certificado digital ${d < 0 ? 'vencido em' : 'válido até'} ${fmtData(c.validade)}` }, icon('cert', 13), d < 0 ? 'vencido' : fmtData(c.validade).slice(0, 5) + '/' + c.validade.slice(2, 4));
}
function situacaoEmpresa(emp, D) {
  const its = D.pend.filter((it) => it.emp?.id === emp.id);
  const atr = its.filter((it) => it.u.k === 'atrasada' && it.u.cor === 'red').length;
  const pend = its.filter((it) => !it.aguardando).length;
  if ((emp.travas || []).includes(S.comp)) return ['Fechada', 'green'];
  if (atr) return [`${atr} atrasada${atr > 1 ? 's' : ''}`, 'red'];
  if (pend) return [`${pend} pendência${pend > 1 ? 's' : ''}`, 'amber'];
  if (its.some((it) => it.aguardando)) return ['Revisão enviada', 'blue'];
  return ['Em dia', 'green'];
}

// ============================== CASCA (menu lateral + topo) ==============================
const NAV_ESC = { cli_inicio: { ic: 'celular', nome: 'Visão geral', cli: true }, cli_clientes: { ic: 'users', nome: 'Clientes e acessos', cli: true }, cli_empresa: { ic: 'conf', nome: 'Cliente', cli: true, sub: 'cli_clientes' }, cli_guias: { ic: 'pagar', nome: 'Guias', cli: true }, cli_pedidos: { ic: 'nfse', nome: 'Pedidos dos clientes', cli: true }, cli_honor: { ic: 'tag', nome: 'Honorários', cli: true, sub: 'cli_cobr' }, cli_cert: { ic: 'cert', nome: 'Certidões', cli: true, sub: 'cli_docs' }, cli_comun: { ic: 'msg', nome: 'Comunicados', cli: true }, cli_holer: { ic: 'doc', nome: 'Holerites', cli: true, sub: 'cli_docs' }, cli_proc: { ic: 'tarefa', nome: 'Processos', cli: true, sub: 'cli_docs' },
  cli_solic: { ic: 'enviar', nome: 'Solicitações', cli: true, sub: 'cli_docs' }, cli_receb: { ic: 'caixa', nome: 'Recebidos', cli: true, sub: 'cli_docs' }, cli_arq: { ic: 'arquivo', nome: 'Arquivo permanente', cli: true, sub: 'cli_docs' }, cli_parc: { ic: 'parcela', nome: 'Parcelamentos', cli: true, sub: 'cli_cobr' }, cli_msgs: { ic: 'msg', nome: 'Mensagens', cli: true }, cli_acessos: { ic: 'users', nome: 'Acessos dos clientes', cli: true, sub: 'cli_clientes' }, cli_marca: { ic: 'conf', nome: 'Marca do escritório', cli: true },
  cli_docs: { ic: 'arquivo', nome: 'Documentos', cli: true, grupo: true }, cli_cobr: { ic: 'tag', nome: 'Cobranças', cli: true, grupo: true },
  painel: { ic: 'grid', nome: 'Visão geral', curto: 'Início' }, entradas: { ic: 'doc', nome: 'Controle de entradas', curto: 'Entradas', monit: true }, empresas: { ic: 'conf', nome: 'Empresas' }, agenda: { ic: 'pend', nome: 'Agenda' }, captura: { ic: 'baixar', nome: 'Captura de notas', curto: 'Captura', monit: true }, certidoes: { ic: 'cert', nome: 'Certidões', monit: true }, fornecedores: { ic: 'users', nome: 'Fornecedores', monit: true }, atividades: { ic: 'tarefa', nome: 'Atividades', sub: 'agenda' }, calendario: { ic: 'pend', nome: 'Calendário', sub: 'agenda' }, pendencias: { ic: 'alerta', nome: 'Pendências', sub: 'agenda' }, biblioteca: { ic: 'book', nome: 'Biblioteca fiscal' }, preench: { ic: 'preench', nome: 'Preenchimento para geração de declarações', oculto: true },
  av_sped: { ic: 'fix', nome: 'Consertar SPED Fiscal', rapida: 'fiscal' }, av_contrib: { ic: 'fix', nome: 'Consertar SPED Contribuições', rapida: 'fiscal' }, av_nfse: { ic: 'nfse', nome: 'Verificar retenções', rapida: 'fiscal' }, av_auditoria: { ic: 'audit', nome: 'Auditar SPED', rapida: 'fiscal' }, av_fronteira: { ic: 'front', nome: 'Fronteira sem XML', curto: 'Fronteira', rapida: 'fiscal' }, av_simulador: { ic: 'cart', nome: 'Simulador de compra', rapida: 'compras' }, avulsos: { ic: 'raio', nome: 'Ferramentas rápidas', rapida: 'todas' } };
const VIEWS = {
  resumo: { ic: 'grid', nome: 'Resumo' }, agendaEmp: { ic: 'pend', nome: 'Calendário' }, config: { ic: 'conf', nome: 'Perfil da empresa' }, regime: { ic: 'termo', nome: 'Regime especial' }, historico: { ic: 'hist', nome: 'Histórico' },
  fronteira: { ic: 'front', nome: 'Fronteira' }, sped: { ic: 'sped', nome: 'SPED Fiscal', curto: 'SPED' }, contrib: { ic: 'contrib', nome: 'SPED Contribuições' }, icms: { ic: 'doc', nome: 'Guias do ICMS', curto: 'ICMS' }, piscofins: { ic: 'chart', nome: 'Apuração', curto: 'PIS/COFINS', titulo: 'PIS e COFINS · Apuração' }, nfse: { ic: 'nfse', nome: 'NFS-e' }, simples: { ic: 'chart', nome: 'Simples Nacional', curto: 'Simples' }, auditoria: { ic: 'audit', nome: 'Auditoria' }, ponto: { ic: 'clock', nome: 'Auditoria de ponto', curto: 'Ponto' }, funcionarios: { ic: 'users', nome: 'Funcionários' }, convencoes: { ic: 'termo', nome: 'Convenção coletiva' }, regrasdp: { ic: 'conf', nome: 'Regras de DP', curto: 'Regras' }, folha: { ic: 'link', nome: 'Integração com a folha', curto: 'Folha' }, horas: { ic: 'clock', nome: 'Horas e banco', curto: 'Horas' },
  fin_painel: { ic: 'grid', nome: 'Visão geral', curto: 'Geral' }, fin_pagar: { ic: 'pagar', nome: 'Contas a pagar', curto: 'Pagar' }, fin_receber: { ic: 'caixa', nome: 'Contas a receber', curto: 'Receber' }, fin_cal: { ic: 'pend', nome: 'Calendário financeiro', curto: 'Agenda' }, fin_fluxo: { ic: 'chart', nome: 'Fluxo de caixa', curto: 'Fluxo' },
  fin_bancos: { ic: 'dinheiro', nome: 'Bancos e cartões' }, fin_concil: { ic: 'conf', nome: 'Conciliação bancária' }, fin_relat: { ic: 'doc', nome: 'Relatórios e DRE' }, fin_cad: { ic: 'termo', nome: 'Cadastros' }, escala: { ic: 'pend', nome: 'Escala de trabalho', curto: 'Escala' },
  cadastro: { ic: 'conf', nome: 'Cadastro' }, simulador: { ic: 'cart', nome: 'Simulador de compra', curto: 'Simulador' }, precos: { ic: 'chart', nome: 'Histórico de preços', curto: 'Preços' }, precovenda: { ic: 'tag', nome: 'Preço de venda' }, arquivo: { ic: 'doc', nome: 'Controle de entradas', curto: 'Entradas' }, certidoesEmp: { ic: 'cert', nome: 'Certidões' },
  custo: { ic: 'doc', nome: 'Custo e lucro', titulo: 'Custo e lucro da venda', construcao: true }, margem: { ic: 'chart', nome: 'Lucro por produto', titulo: 'Margem e lucro por produto', construcao: true }, equilibrio: { ic: 'grid', nome: 'Ponto de equilíbrio', construcao: true }, dre: { ic: 'decl', nome: 'DRE gerencial', construcao: true },
};
const bloqueado = (k) => S.depto === 'fiscal' && ['fronteira', 'sped', 'icms'].includes(k) && soServicos(S.empresa);
const navEsc = () => Object.fromEntries(Object.entries(NAV_ESC).filter(([k, d]) => (S.depto === 'cliente' ? !!d.cli && !d.sub : !d.cli && !d.rapida && !d.sub && !d.oculto && (!d.monit || S.depto === 'monit') && (S.depto === 'fiscal' || !(d.fiscal || ['preench', 'biblioteca'].includes(k))))));
// item do menu que fica aceso (Agenda agrupa Pendências, Calendário e Atividades; Cadastro agrupa Perfil, Regime e Histórico)
// Área do Cliente do escritório: menu curto em seções; Documentos, Cobranças e Clientes reúnem telas em abas
const SEC_CLI = [[null, ['cli_inicio']], ['Atendimento', ['cli_pedidos', 'cli_msgs', 'cli_comun']], ['Enviar ao cliente', ['cli_guias', 'cli_docs', 'cli_cobr']], ['Configurar', ['cli_clientes', 'cli_marca']]];
const ABAS_CLI = { cli_docs: [['cli_cert', 'Certidões'], ['cli_holer', 'Holerites'], ['cli_receb', 'Recebidos'], ['cli_solic', 'Solicitações'], ['cli_proc', 'Processos'], ['cli_arq', 'Arquivo permanente']],
  cli_cobr: [['cli_honor', 'Honorários'], ['cli_parc', 'Parcelamentos']], cli_clientes: [['cli_clientes', 'Clientes'], ['cli_acessos', 'Acessos']] };
const ultCli = {};
const navAtivoEsc = () => NAV_ESC[S.viewEsc]?.sub || S.viewEsc;
const CAD = ['config', 'regime', 'historico'];
const navAtivoEmp = () => (CAD.includes(S.view) ? 'cadastro' : S.view);
// Ferramentas rápidas (sem cadastrar empresa): seção separada no pé do menu do escritório
const navRapidas = () => Object.entries(NAV_ESC).filter(([k, d]) => d.rapida && k !== 'avulsos' && d.rapida === S.depto);
function avisoBloqueio() { confirmar({ titulo: 'Módulo não usado', texto: 'Empresa apenas de Serviços, não utiliza esses módulos.', ok: 'Entendi', cancelar: 'Fechar' }); }
const nomeEscritorio = () => S.escritorios?.find((x) => x.id === S.escritorio)?.nome || (S.escritorios?.length ? 'Todos os escritórios' : 'Geral');
// logo do menu: um desenho só. Recolhido, "pura" some e o ponto desliza até o "a" (o "a" não muda de lugar nem de tamanho)
const LOGO_SVG = '<svg class="logo-vivo" viewBox="420 225 1325 340" role="img" aria-label="apura."><g fill="#22262E" fill-rule="evenodd">'
  + '<path d="M447 310C454 263 494 237 555 237C625 237 666 268 666 329V450Q666 467 668 482H612L608 456Q578 487 530 487C472 487 436 461 436 413C436 364 475 341 547 335C577 332 599 332 607 327V321C607 298 589 285 556 285C527 285 509 296 504 318ZM607 372Q589 376 555 379C513 383 495 391 495 411C495 428 509 437 535 437C576 437 607 416 607 385Z"/>'
  + '<g class="lv-resto"><path d="M698 242H756V270Q786 237 831 237C899 237 946 289 946 362C946 434 900 487 831 487Q787 487 756 454V551H698ZM818 292C781 292 754 321 754 361C754 401 782 430 818 430C856 430 883 402 883 361C883 321 856 292 818 292Z"/><path d="M971 242H1030V373C1030 409 1047 430 1078 430C1110 430 1131 407 1131 371V242H1190V482H1131V454Q1106 487 1060 487C1004 487 971 450 971 391Z"/><path d="M1228 242H1286V272Q1308 238 1347 238Q1362 238 1373 242V301Q1359 295 1342 295C1308 295 1287 321 1287 359V482H1228Z"/><path d="M447 310C454 263 494 237 555 237C625 237 666 268 666 329V450Q666 467 668 482H612L608 456Q578 487 530 487C472 487 436 461 436 413C436 364 475 341 547 335C577 332 599 332 607 327V321C607 298 589 285 556 285C527 285 509 296 504 318ZM607 372Q589 376 555 379C513 383 495 391 495 411C495 428 509 437 535 437C576 437 607 416 607 385Z" transform="translate(949 0)"/></g></g><rect class="lv-ponto" x="1663" y="417" width="65" height="65" fill="#2E7DD7"/></svg>';
function logoVivo() { const s = document.createElement('span'); s.className = 'logo-wrap'; s.innerHTML = LOGO_SVG; return s; }
function alternarMenu() { const mini = !document.body.classList.contains('menu-mini'); document.body.classList.toggle('menu-mini', mini); try { sessionStorage.setItem('apura.menu', mini ? '0' : '1'); } catch { /* */ } }

// grupo que abre ao clicar (Ferramentas rápidas: Declarações e NFS-e)
function grupoNav(id, ic, nome, chaves, item) {
  let aberto = chaves.includes(S.viewEsc); try { if (sessionStorage.getItem('apura.' + id) === '1') aberto = true; } catch { /* */ }
  const filhos = chaves.map((k) => { const a = item(k, NAV_ESC[k], S.viewEsc === k, () => irEsc(k)); a.classList.add('sub'); return a; });
  const caixa = h('div', { class: 'subgrp' + (aberto ? ' aberto' : '') }, h('div', { class: 'subin' }, ...filhos));
  const grp = h('a', { id: 'nav-' + id, class: 'grp' + (aberto ? ' aberto' : ''), title: nome, 'aria-expanded': String(aberto), onclick: () => {
    const ab = !grp.classList.contains('aberto'); grp.classList.toggle('aberto', ab); caixa.classList.toggle('aberto', ab); grp.setAttribute('aria-expanded', String(ab));
    try { sessionStorage.setItem('apura.' + id, ab ? '1' : '0'); } catch { /* */ }
  } }, icon(ic), h('span', { class: 'txt' }, nome), h('span', { class: 'seta txt' }, icon('chev', 12)));
  return [grp, caixa];
}
// grupos que abrem embaixo: Declarações Fiscais (SPED Fiscal e Contribuições), ICMS (Fronteira e Guias do ICMS) e PIS e COFINS (Apuração)
const GRUPOS_EMP = [['decl', 'decl', 'Declarações Fiscais', ['sped', 'contrib']], ['icmsg', 'front', 'ICMS', ['fronteira', 'icms']], ['pcg', 'contrib', 'PIS e COFINS', ['piscofins']]];
function navModulos(item) {
  const out = [];
  for (const [id, ic, nome, chaves] of GRUPOS_EMP) {
    let aberto = chaves.includes(S.view); try { if (sessionStorage.getItem('apura.' + id) === '1') aberto = true; } catch { /* */ }
    const filhos = chaves.map((k) => { const a = item(k, VIEWS[k], S.view === k, () => (bloqueado(k) ? avisoBloqueio() : irPara(k)), { lock: bloqueado(k) }); a.classList.add('sub'); return a; });
    // subitens recuados, ligados por uma linha fina; abrem deslizando (grid 0fr → 1fr)
    const caixa = h('div', { class: 'subgrp' + (aberto ? ' aberto' : '') }, h('div', { class: 'subin' }, ...filhos));
    const grp = h('a', { id: 'nav-' + id, class: 'grp' + (aberto ? ' aberto' : ''), title: nome, 'aria-expanded': String(aberto), onclick: () => {
      const ab = !grp.classList.contains('aberto'); grp.classList.toggle('aberto', ab); caixa.classList.toggle('aberto', ab); grp.setAttribute('aria-expanded', String(ab));
      try { sessionStorage.setItem('apura.' + id, ab ? '1' : '0'); } catch { /* */ }
    } }, icon(ic), h('span', { class: 'txt' }, nome), h('span', { class: 'seta txt' }, icon('chev', 12)));
    out.push(grp, caixa);
  }
  const sn = regimeDe(S.empresa) === 'simples' ? [item('simples', VIEWS.simples, S.view === 'simples', () => irPara('simples'))] : [];
  return [...out, item('nfse', VIEWS.nfse, S.view === 'nfse', () => (bloqueado('nfse') ? avisoBloqueio() : irPara('nfse')), { lock: bloqueado('nfse') }), ...sn];
}
function casca(modo) {
  // menus soltos na página (departamento, usuário, escritório) não sobrevivem à troca de tela
  document.querySelectorAll(".dropdown, .tip-nav").forEach((d) => d.parentNode?.removeChild(d));
  const me = h('div', { class: 'me', 'data-menu': '1', title: 'Sua conta', onclick: (e) => { e.stopPropagation(); menuUsuario(me); } },
    h('div', { class: 'avatar' }, iniciais(S.perfil?.chamar || S.perfil?.nome)), h('div', { class: 'txt' }, h('b', null, S.perfil?.chamar || S.perfil?.nome || ''), h('small', null, 'Usuário')));
  const logo = h('div', { class: 'brand', title: 'Recolher / abrir menu', onclick: alternarMenu }, logoVivo());
  const item = (id, def, ativo, onclick, extra) => h('a', { id: 'nav-' + id, class: (ativo ? 'on' : '') + (extra?.lock ? ' lock' : ''), title: def.nome, onclick },
    icon(def.ic), h('span', { class: 'txt' }, def.nome), extra?.badge ? h('span', { class: 'badge ' + (extra.badgeCor || ''), id: 'badge-' + id }, extra.badge) : h('span', { class: 'badge hide', id: 'badge-' + id }), extra?.lock ? h('span', { class: 'lk txt' }, icon('lock', 13)) : null);
  let topo, navs;
  if (modo === 'escritorio') {
    const n = S.empresas.length;
    const esc = h('div', { class: 'esc', 'data-menu': '1', id: 'esc-card', onclick: (e) => { e.stopPropagation(); menuEscritorio(esc); } },
      logoEsc(nomeEscritorio(), logoDoEsc(S.escritorio), 'emono'), h('div', { class: 'txt' }, h('b', null, nomeEscritorio()), h('small', null, `${n} empresa${n === 1 ? '' : 's'}`)), h('span', { class: 'ch txt' }, '⇅'));
    topo = [esc, S.depto === 'cliente' ? null : h('div', { class: 'navsec txt' }, 'Escritório')];
    const rap = S.escritorio || S.depto === 'cliente' ? [] : navRapidas(); // dentro de um escritório não aparecem (são para empresas sem cadastro)
    navs = [S.depto === 'cliente' ? h('nav', { class: 'nav' }, ...SEC_CLI.flatMap(([t, ks]) => [t ? h('div', { class: 'navsec txt' }, t) : null, ...ks.map((k) => item(k, NAV_ESC[k], navAtivoEsc() === k, () => irEsc(k)))]))
      : h('nav', { class: 'nav' }, ...Object.entries(navEsc()).map(([k, d]) => item(k, d, navAtivoEsc() === k, () => irEsc(k === 'agenda' ? (S.ultAgenda || 'pendencias') : k)))),
      ...(rap.length ? [h('div', { class: 'navsec txt rapidas', title: 'Utilizar os módulos sem cadastrar a empresa' }, 'Ferramentas rápidas', h('small', null, 'sem cadastro da empresa')),
        h('nav', { class: 'nav rapidas' }, ...(S.depto === 'fiscal'
          ? [...grupoNav('rdecl', 'decl', 'Declarações', ['av_sped', 'av_contrib', 'av_auditoria'], item), ...grupoNav('ricms', 'front', 'ICMS', ['av_fronteira'], item), ...grupoNav('rnfse', 'nfse', 'NFS-e', ['av_nfse'], item)]
          : rap.map(([k, d]) => item(k, d, S.viewEsc === k, () => irEsc(k)))),
          (() => { const a = item('avulsos', { ic: 'raio', nome: 'Feitos sem cadastro' }, S.viewEsc === 'avulsos', () => irEsc('avulsos')); a.classList.add('feitos'); return a; })())] : [])];
  } else {
    const e = S.empresa;
    const volta = h('a', { class: 'volta', onclick: () => abrirEscritorio('painel'), title: 'Voltar ao escritório' }, '← ', h('span', { class: 'txt' }, nomeEscritorio()));
    const card = h('div', { class: 'esc emp troca', id: 'emp-troca', role: 'button', tabindex: '0', title: 'Trocar de estabelecimento (matriz e filiais)', onclick: (ev) => { ev.stopPropagation(); menuEstabelecimentos(ev.currentTarget); }, onkeydown: (ev) => { if (ev.key === 'Enter') menuEstabelecimentos(ev.currentTarget); } }, h('div', { class: 'emono' + (ehMatriz(e) ? '' : ' fil') }, iniciais(e.razao)),
      h('div', { class: 'txt' }, h('b', null, e.estabelecimento && !ehMatriz(e) ? e.estabelecimento : e.razao), h('small', null, `${ehMatriz(e) ? 'Matriz' : 'Filial'} · ${fmtCNPJ(e.cnpj)}`), e.compartilhada ? h('small', { class: 'shr' }, '⇄ compartilhada') : null));
    topo = [volta, card];
    navs = S.depto === 'financeiro'
      ? [h('div', { class: 'navsec txt' }, 'Empresa'), h('nav', { class: 'nav' }, ...['resumo', 'cadastro', 'agendaEmp'].map((k) => item(k, VIEWS[k], navAtivoEmp() === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Financeiro'), h('nav', { class: 'nav' }, ...['fin_painel', 'fin_pagar', 'fin_receber', 'fin_cal', 'fin_fluxo'].map((k) => item(k, VIEWS[k], S.view === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Bancos e análise'), h('nav', { class: 'nav' }, ...['fin_bancos', 'fin_concil', 'fin_relat', 'fin_cad'].map((k) => item(k, VIEWS[k], S.view === k, () => irPara(k))))]
      : S.depto === 'monit'
      ? [h('div', { class: 'navsec txt' }, 'Empresa'), h('nav', { class: 'nav' }, ...['resumo', 'cadastro', 'agendaEmp'].map((k) => item(k, VIEWS[k], navAtivoEmp() === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Monitoramento'), h('nav', { class: 'nav' }, ...['arquivo', 'certidoesEmp'].map((k) => item(k, VIEWS[k], S.view === k, () => irPara(k))))]
      : S.depto === 'compras'
      ? [h('div', { class: 'navsec txt' }, 'Empresa'), h('nav', { class: 'nav' }, ...['resumo', 'cadastro', 'agendaEmp'].map((k) => item(k, VIEWS[k], navAtivoEmp() === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Compras'), h('nav', { class: 'nav' }, ...['simulador', 'precos', 'precovenda'].map((k) => item(k, VIEWS[k], S.view === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Custos'), h('nav', { class: 'nav' }, ...['custo'].map((k) => { const a = item(k, VIEWS[k], S.view === k, () => irPara(k)); a.classList.add('breve'); a.title = VIEWS[k].nome + ' · em construção'; return a; })),
        h('div', { class: 'navsec txt' }, 'Resultado'), h('nav', { class: 'nav' }, ...['margem', 'equilibrio', 'dre'].map((k) => { const a = item(k, VIEWS[k], S.view === k, () => irPara(k)); a.classList.add('breve'); a.title = VIEWS[k].nome + ' · em construção'; return a; }))]
      : S.depto === 'dp'
      ? [h('div', { class: 'navsec txt' }, 'Empresa'), h('nav', { class: 'nav' }, ...['resumo', 'cadastro', 'agendaEmp'].map((k) => item(k, VIEWS[k], navAtivoEmp() === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Módulos de DP'), h('nav', { class: 'nav' }, item('funcionarios', VIEWS.funcionarios, S.view === 'funcionarios', () => irPara('funcionarios')), item('convencoes', VIEWS.convencoes, S.view === 'convencoes', () => irPara('convencoes')), item('regrasdp', VIEWS.regrasdp, S.view === 'regrasdp', () => irPara('regrasdp')), item('ponto', VIEWS.ponto, S.view === 'ponto', () => irPara('ponto')), item('horas', VIEWS.horas, S.view === 'horas', () => irPara('horas')), item('escala', VIEWS.escala, S.view === 'escala', () => irPara('escala')), item('folha', VIEWS.folha, S.view === 'folha', () => irPara('folha')))]
      : [h('div', { class: 'navsec txt' }, 'Empresa'), h('nav', { class: 'nav' }, ...['resumo', 'cadastro', 'agendaEmp'].map((k) => item(k, VIEWS[k], navAtivoEmp() === k, () => irPara(k)))),
        h('div', { class: 'navsec txt' }, 'Módulos'), h('nav', { class: 'nav' }, ...navModulos(item)), h('nav', { class: 'nav afastado' }, item('auditoria', VIEWS.auditoria, S.view === 'auditoria', () => irPara('auditoria')))];
  }
  const dep = h('div', { class: 'depsel', 'data-menu': '1', id: 'depsel', title: 'Trocar de departamento', onclick: (e) => { e.stopPropagation(); menuDepto(dep); } },
    icon(S.depto === 'dp' ? 'users' : S.depto === 'monit' ? 'radar' : S.depto === 'compras' ? 'cart' : S.depto === 'cliente' ? 'celular' : S.depto === 'financeiro' ? 'dinheiro' : 'decl', 16), h('span', { class: 'txt' }, DEPTOS[S.depto].curto), h('span', { class: 'ch txt' }, '⇅'));
  const side = h('aside', { class: 'side' }, logo, dep, ...topo, h('div', { class: 'sscroll' }, ...navs), h('div', { class: 'sbottom' }, me));
  const busca = h('button', { class: 'srch', onclick: abrirBusca, title: 'Buscar (Ctrl+K)' }, icon('search', 15), h('span', null, 'Buscar no apura.'), h('kbd', null, 'Ctrl K'));
  const main = h('div', { class: 'main' }, h('div', { class: 'topbar' }, h('button', { type: 'button', class: 'mlogo', id: 'mlogo', 'aria-label': 'Abrir o menu', onclick: (e) => { e.stopPropagation(); abrirGaveta(!document.getElementById('app')?.classList.contains('gaveta')); } }, h('span', { class: 'mham', 'aria-hidden': 'true' }, icon('menu', 15)), h('b', { 'aria-hidden': 'true' }, 'a', h('i', null, '.'))), h('div', { class: 'crumb', id: 'crumb' }), busca), h('div', { class: 'content' }, faixaAvisos(), h('div', { id: 'content' })), h('div', { class: 'verrod', id: 'versao-rodape' }, 'apura. ' + VERSAO));
  // Área do Cliente no celular (app do contador): barra de abas embaixo e o menu como gaveta
  let abas = null;
  const abaG = (k, ic, t, ir, on) => h('button', { type: 'button', class: on ? 'on' : '', id: 'tab-' + k, onclick: ir }, h('span', { class: 'tbi' }, icon(ic, 19), h('span', { class: 'badge hide', id: 'badge-tab-' + k })), h('span', null, t));
  if (S.depto !== 'cliente') {
    // celular: os atalhos mais usados ficam embaixo; o resto do menu abre tocando no "a." ou arrastando da borda
    if (modo === 'escritorio') {
      // celular: os 4 atalhos mais usados de cada departamento (o resto fica no menu lateral)
      const TAB_ESC = { monit: ['painel', 'entradas', 'captura', 'empresas'], fiscal: ['painel', 'empresas', 'agenda', 'calendario'] };
      const ne = { ...navEsc(), calendario: NAV_ESC.calendario }; const ks = (TAB_ESC[S.depto] || Object.keys(navEsc()).filter((k) => !['preench'].includes(k))).filter((k) => ne[k]).slice(0, 4);
      abas = h('nav', { class: 'ctabs', 'aria-label': 'Navegação' }, ...ks.map((k) => abaG(k, ne[k].ic, ne[k].curto || ne[k].nome, () => irEsc(k === 'agenda' ? (S.ultAgenda || 'pendencias') : k), navAtivoEsc() === k)));
    } else {
      const TAB_EMP = { financeiro: ['fin_painel', 'fin_pagar', 'fin_receber', 'fin_fluxo'], fiscal: ['resumo', 'sped', 'icms', 'piscofins'], dp: ['resumo', 'funcionarios', 'ponto', 'escala'], compras: ['resumo', 'simulador', 'precos', 'precovenda'], monit: ['resumo', 'arquivo', 'certidoesEmp'] };
      if (S.depto === 'fiscal' && regimeDe(S.empresa) === 'simples') TAB_EMP.fiscal = ['resumo', 'simples', 'sped', 'nfse'];
      const ks = (TAB_EMP[S.depto] || ['resumo']).filter((k) => VIEWS[k]);
      abas = h('nav', { class: 'ctabs', 'aria-label': 'Navegação' }, ...ks.map((k) => abaG(k, VIEWS[k].ic, VIEWS[k].curto || VIEWS[k].nome, () => (bloqueado(k) ? avisoBloqueio() : irPara(k)), navAtivoEmp() === k)));
    }
  }
  if (S.depto === 'cliente' && modo === 'escritorio') {
    const aba = (k, ic, t, ir) => h('button', { type: 'button', class: navAtivoEsc() === k ? 'on' : '', id: 'tab-' + k, onclick: ir }, h('span', { class: 'tbi' }, icon(ic, 19), h('span', { class: 'badge hide', id: 'badge-tab-' + k })), h('span', null, t));
    abas = h('nav', { class: 'ctabs', 'aria-label': 'Navegação' },
      aba('cli_inicio', 'grid', 'Início', () => irEsc('cli_inicio')), aba('cli_clientes', 'users', 'Clientes', () => irEsc('cli_clientes')), aba('cli_pedidos', 'nfse', 'Pedidos', () => irEsc('cli_pedidos')), aba('cli_msgs', 'msg', 'Mensagens', () => irEsc('cli_msgs')));
  }
  const veu = h('div', { class: 'cveu', onclick: () => document.getElementById('app')?.classList.remove('gaveta') });
  side.addEventListener('click', (e) => { if (e.target.closest('a[id^="nav-"]:not(.grp)')) document.getElementById('app')?.classList.remove('gaveta'); });
  root.replaceChildren(h('div', { id: 'app', class: abas ? 'cli-mob' : '' }, side, main, abas, abas ? veu : null));
}
// celular: menu lateral (gaveta) pelo "a." do topo ou arrastando o dedo a partir da borda esquerda
function abrirGaveta(abre) { const app = document.getElementById('app'); if (!app?.classList.contains('cli-mob') || innerWidth > 760) return; document.body.classList.remove('menu-mini'); app.classList.toggle('gaveta', abre); }
(() => {
  let x0 = null, y0 = 0, borda = false;
  document.addEventListener('touchstart', (e) => {
    const app = document.getElementById('app'); x0 = null;
    if (!app?.classList.contains('cli-mob') || innerWidth > 760 || e.touches.length !== 1 || document.querySelector('.overlay, .ca-folha')) return;
    const t = e.touches[0]; borda = t.clientX <= 24;
    if (borda || app.classList.contains('gaveta')) { x0 = t.clientX; y0 = t.clientY; }
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (x0 == null) return; const t = e.changedTouches[0]; const dx = t.clientX - x0; const dy = Math.abs(t.clientY - y0); x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < dy * 1.5) return;
    const aberta = document.getElementById('app')?.classList.contains('gaveta');
    if (dx > 0 && borda && !aberta) abrirGaveta(true); else if (dx < 0 && aberta) abrirGaveta(false);
  }, { passive: true });
})();
function crumb(...partes) {
  const c = document.getElementById('crumb'); if (!c) return;
  const noPainel = !S.empresa && S.viewEsc === 'painel';
  const inicio = noPainel ? h('b', null, nomeEscritorio()) : h('a', { class: 'c0', id: 'crumb-esc', title: 'Voltar ao escritório', onclick: () => abrirEscritorio('painel') }, S.empresa ? h('span', { class: 'cseta' }, '← ') : null, h('b', null, nomeEscritorio()));
  c.replaceChildren(inicio, ...partes.flatMap((p, i) => [h('span', { class: 'sep' }, '/'), i === partes.length - 1 ? h('span', { class: 'at' }, p) : p])); }
// seletor de competência (mesmo lugar em todas as telas)
// seletor de competência: botão + calendário de meses (abre deslizando; setas trocam o ano)
const MES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
function seletorComp(aoMudar) {
  const base = compPadrao(); const min = compSoma(base, -18); const max = compSoma(base, 6);
  const rot = () => compLonga(S.comp).replace('/', ' / ');
  const bt = h('button', { type: 'button', class: 'compsel comppick', 'aria-label': 'Competência', 'aria-haspopup': 'true', 'data-menu': '1' }, rot());
  const wrap = h('span', { class: 'compwrap' }, bt);
  bt.onclick = (ev) => {
    ev.stopPropagation();
    const aberto = wrap.querySelector('.dropdown:not(.saindo)'); fecharMenus(); if (aberto) return;
    let ano = Number(S.comp.slice(0, 4));
    const grade = h('div', { class: 'cdg' }); const titulo = h('b');
    const ant = h('button', { type: 'button', 'aria-label': 'Ano anterior' }, icon('chev', 14));
    const prox = h('button', { type: 'button', 'aria-label': 'Próximo ano', style: { transform: 'rotate(180deg)' } }, icon('chev', 14));
    const desenha = (dir) => {
      titulo.textContent = String(ano);
      ant.disabled = `${ano - 1}-12` < min; prox.disabled = `${ano + 1}-01` > max;
      grade.replaceChildren(...MES_CURTO.map((m, k) => {
        const c = `${ano}-${String(k + 1).padStart(2, '0')}`;
        return h('button', { type: 'button', class: (c === S.comp ? 'on' : '') + (c === base ? ' hoje' : ''), disabled: c < min || c > max, title: compLonga(c),
          onclick: () => { fecharMenus(); if (c === S.comp) return; S.comp = c; bt.textContent = rot(); aoMudar(); } }, m);
      }));
      grade.className = 'cdg' + (dir ? ' ' + dir : '');
    };
    ant.onclick = () => { ano--; desenha('esq'); }; prox.onclick = () => { ano++; desenha('dir'); };
    desenha('');
    wrap.append(h('div', { class: 'dropdown compdd', role: 'dialog', onclick: (e) => e.stopPropagation() }, h('div', { class: 'cdh' }, ant, titulo, prox), grade));
  };
  return wrap;
}
function cabecalho(titulo, sub, acoes = [], dataTopo) {
  return h('div', { class: 'phead' }, h('div', null, dataTopo ? h('div', { class: 'pdata' }, icon('pend', 14), dataTopo) : null, h('h1', null, titulo), sub ? h('div', { class: 'sub' }, sub) : null),
    h('div', { class: 'pacts' }, ...acoes.filter(Boolean)));
}
// menu do escritório: trocar, criar, renomear, excluir
function menuEscritorio(ancora) {
  if (document.querySelector('.dropdown:not(.saindo)')) { fecharMenus(); return; }
  const cont = (id) => S.todasEmpresas.filter((e) => (e.meuEscritorio || null) === id).length;
  const op = (id, nome) => h('div', { class: 'di' + ((S.escritorio || null) === id ? ' on' : ''), onclick: async () => { fecharMenus(); S.escritorio = id; try { sessionStorage.setItem('apura.esc', id || ''); } catch { /* */ } await carregarEmpresas(); abrirEscritorio('painel'); } },
    h('span', null, nome), h('span', { class: 'small muted' }, String(cont(id))));
  const dd = h('div', { class: 'dropdown', role: 'menu', onclick: (e) => e.stopPropagation() },
    h('div', { class: 'small muted', style: { padding: '8px 12px 4px' } }, 'Escritórios'),
    op(null, S.escritorios.length ? 'Todos os escritórios' : 'Geral'), ...S.escritorios.map((x) => op(x.id, x.nome)), h('div', { class: 'sep' }),
    S.depto === 'fiscal' ? h('div', { class: 'di', id: 'esc-preench', onclick: () => { fecharMenus(); irEsc('preench'); } }, 'Preenchimento para geração de declarações') : null, S.depto === 'fiscal' ? h('div', { class: 'sep' }) : null,
    S.escritorio ? h('div', { class: 'di', id: 'esc-compartilhar', onclick: () => { fecharMenus(); abrirPainelEscritorio(); } }, h('span', null, 'Compartilhar escritório e permissões'), S.poderesEsc?.[S.escritorio]?.compartilhado ? h('span', { class: 'small muted' }, '⇄') : null) : null,
    h('div', { class: 'di', id: 'esc-entrar', onclick: () => { fecharMenus(); entrarComCodigo(); } }, 'Entrar com código'),
    h('div', { class: 'sep' }),
    h('div', { class: 'di so-pc', id: 'esc-novo', onclick: () => { fecharMenus(); editarEscritorio(null); } }, '+ Novo escritório'),
    S.escritorio && souDonoEsc(S.escritorio) ? h('div', { class: 'di so-pc', onclick: () => { fecharMenus(); editarEscritorio(S.escritorios.find((x) => x.id === S.escritorio)); } }, 'Renomear ou excluir este escritório') : null);
  const r = ancora.getBoundingClientRect(); dd.style.position = 'fixed'; dd.style.left = r.left + 'px'; dd.style.top = (r.bottom + 6) + 'px'; dd.style.right = 'auto'; dd.style.width = Math.max(240, r.width) + 'px';
  document.body.appendChild(dd);
}
// troca rápida: matriz e filiais da mesma empresa, mantendo o módulo e a competência
function grupoDe(e) {
  const todas = S.todasEmpresas || S.empresas || [];
  const raiz = ehFilial(e) && e.perfil_fiscal?.matriz_id ? (todas.find((x) => x.id === e.perfil_fiscal.matriz_id) || e) : e;
  return todas.filter((x) => x.cnpj.slice(0, 8) === raiz.cnpj.slice(0, 8)).sort((a, b) => ehMatriz(b) - ehMatriz(a) || a.cnpj.localeCompare(b.cnpj));
}
function menuEstabelecimentos(ancora) {
  if (document.querySelector('.dropdown:not(.saindo)')) { fecharMenus(); return; }
  const e = S.empresa; const g = grupoDe(e);
  const lista = h('div', { class: 'estl' });
  const rot = (x) => (ehMatriz(x) ? 'Matriz' : `Filial ${x.cnpj.slice(8, 12)}`);
  const desenhaL = (q = '') => {
    const qd = q.replace(/\D/g, ''); const ql = q.trim().toLowerCase();
    const f = g.filter((x) => !ql || rot(x).toLowerCase().includes(ql) || (x.estabelecimento || '').toLowerCase().includes(ql) || (qd && x.cnpj.includes(qd))).sort((a, b) => ehFav(b) - ehFav(a));
    const nFav = f.filter(ehFav).length;
    lista.replaceChildren(...f.slice(0, 200).flatMap((x, i) => [i === nFav && nFav ? h('div', { class: 'sep' }) : null, h('div', { class: 'di' + (x.id === e.id ? ' on' : ''), onclick: () => { fecharMenus(); if (x.id !== e.id) abrirEmpresa(x.id, S.view); } },
      h('span', null, h('b', null, rot(x)), h('small', { class: 'muted', style: { display: 'block' } }, `CNPJ ${fmtCNPJ(x.cnpj)}`)), x.id === e.id ? h('span', { class: 'small muted' }, 'aberta') : null, g.length > 1 ? estrela(x, () => desenhaL(busca?.value || '')) : null)]).filter(Boolean),
      ...(f.length ? [] : [h('div', { class: 'small muted', style: { padding: '8px 12px' } }, 'Nenhum estabelecimento encontrado.')]));
  };
  const busca = g.length > 6 ? h('input', { class: 'input', placeholder: 'Filial ou CNPJ', style: { margin: '4px 10px 6px', width: 'calc(100% - 20px)' }, oninput: (ev) => desenhaL(ev.target.value) }) : null;
  const dd = h('div', { class: 'dropdown', role: 'menu', id: 'menu-estab', onclick: (ev) => ev.stopPropagation() },
    h('div', { class: 'small muted', style: { padding: '8px 12px 4px' } }, e.razao), g.length > 1 ? h('div', { class: 'small muted', style: { padding: '0 12px 6px' } }, 'Toque na estrela para deixar as que você mais usa em cima.') : null, g.length > 1 ? null : h('div', { class: 'small muted', style: { padding: '0 12px 8px' } }, 'Esta empresa não tem filiais cadastradas.'), busca, lista);
  desenhaL();
  const r = ancora.getBoundingClientRect(); dd.style.position = 'fixed'; dd.style.left = r.left + 'px'; dd.style.top = (r.bottom + 6) + 'px'; dd.style.right = 'auto'; dd.style.width = Math.max(260, r.width) + 'px'; dd.style.maxHeight = '60vh'; dd.style.overflow = 'auto';
  document.body.appendChild(dd); busca?.focus();
}
const souDonoEsc = (id) => { const x = S.escritorios.find((e) => e.id === id); return !x?.owner || !S.eu || x.owner === S.eu || x.owner === 'demo'; };
async function irParaEscritorio(id) { S.escritorio = id || null; try { sessionStorage.setItem('apura.esc', S.escritorio || ''); } catch { /* */ } await carregarEmpresas(); abrirEscritorio(S.viewEsc === 'empresas' ? 'empresas' : 'painel'); }
async function abrirPainelEscritorio() {
  const esc = S.escritorios.find((x) => x.id === S.escritorio); if (!esc) return;
  await painelEscritorio({ S, esc,
    recarregar: async (saiu) => { if (saiu) S.escritorio = null; await carregarEmpresas(); abrirEscritorio(S.viewEsc || 'painel'); },
    renomear: async (nome) => {
      if (!nome) { editarEscritorio(esc); return; }
      try { await S.store.salvarEscritorio({ id: esc.id, nome }); await carregarEmpresas(); abrirEscritorio(S.viewEsc || 'painel'); toast(`Escritório agora se chama ${nome}.`); } catch (e) { toast(e.message); }
    } });
}
function editarEscritorio(x) {
  const nome = h('input', { class: 'input', value: x?.nome || '', placeholder: 'Nome do escritório' });
  const cnpjEsc = h('input', { class: 'input', id: 'esc-cnpj', value: x?.cnpj ? fmtCNPJ(x.cnpj) : '', placeholder: '00.000.000/0000-00', inputmode: 'numeric' });
  const fechar = abrirModal(x ? 'Escritório' : 'Novo escritório', [h('p', { class: 'small muted', style: { marginBottom: '10px' } }, 'Organize as empresas por escritório. Sem escritório, tudo fica em “Geral”.'), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Nome'), nome), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'CNPJ do escritório'), cnpjEsc, h('small', { class: 'muted' }, 'Opcional. Sai abaixo do nome, no cabeçalho dos relatórios.'))],
    [...(x ? [['Excluir', async () => {
      if (!(await confirmar({ titulo: 'Excluir este escritório?', texto: 'As empresas dele não são apagadas: voltam para “Geral”.', ok: 'Excluir', perigo: true }))) return;
      try { await S.store.excluirEscritorio(x.id); S.escritorio = null; fechar(); await carregarEmpresas(); logosEsc.clear(); if (document.getElementById('home')) { S.escolheuEsc = false; telaInicio(); } else abrirEscritorio('painel'); toast('Escritório excluído.'); } catch (e) { toast(e.message); }
    }]] : []), ['Salvar', async () => {
      if (!nome.value.trim()) { nome.focus(); return; }
      const cn = cnpjEsc.value.replace(/\D/g, '');
      if (cn && cn.length !== 14) { toast('CNPJ do escritório incompleto.'); cnpjEsc.focus(); return; }
      const dadosEsc = { id: x?.id, nome: nome.value.trim(), ...(cn || x?.cnpj ? { cnpj: cn } : {}) };
      try { const s = await S.store.salvarEscritorio(dadosEsc).catch((e) => { if (/cnpj/i.test(e.message || '')) throw new Error('Para guardar o CNPJ do escritório, rode o schema_v30.sql no Supabase.'); throw e; }); fechar(); const naCad = !!document.querySelector('#home.cadastro'); S.escritorio = s.id; await carregarEmpresas(); if (document.getElementById('home')) { S.escolheuEsc = true; try { sessionStorage.setItem('apura.esc', s.id); } catch { /* */ } naCad ? telaCadastro() : telaInicio(); } else abrirEscritorio('painel'); toast('Escritório salvo.'); } catch (e) { toast(e.message); }
    }, 'primary']]);
  setTimeout(() => nome.focus(), 50);
}

// ============================== ESCRITÓRIO ==============================
async function abrirEscritorio(view = 'painel') {
  // Área do Cliente tem as telas dela; os outros departamentos não abrem as telas da Área do Cliente
  if (S.depto === 'cliente' && !S.escritorio && (S.escritorios || []).length === 1) { S.escritorio = S.escritorios[0].id; try { sessionStorage.setItem('apura.esc', S.escritorio); } catch { /* */ } await carregarEmpresas(); }
  if (S.depto === 'cliente' && !NAV_ESC[view]?.cli) view = 'cli_inicio';
  if (S.depto === 'cliente' && ABAS_CLI[view]) view = ultCli[view] || ABAS_CLI[view][0][0]; // grupo com abas (Documentos, Cobranças, Clientes): abre a aba
  if (S.depto === 'cliente' && !S.escritorio) view = 'cli_inicio'; // vários escritórios: primeiro os cartões para escolher
  else if (S.depto !== 'cliente' && NAV_ESC[view]?.cli) view = 'painel';
  if (view === 'agenda') view = S.ultAgenda || 'pendencias'; // atalho "Agenda" (tela inicial): abre a última aba da Agenda
  if (!NAV_ESC[view]) view = 'painel';
  S.empresa = null; S.viewEsc = view;
  casca('escritorio');
  await desenhaEsc();
}
// recolhe os grupos (empresas com filiais e os grupos do menu lateral): cada entrada começa do zero
function recolherTudo() { try { for (const k of ['apura.grupos', 'apura.gruposF', 'apura.decl', 'apura.icmsg', 'apura.pcg', 'apura.rdecl', 'apura.rnfse', 'apura.dpconv', 'apura.navsec']) sessionStorage.removeItem(k); } catch { /* */ } }
function irEsc(k) { if (ABAS_CLI[k] && NAV_ESC[k]?.grupo) k = ultCli[k] || ABAS_CLI[k][0][0]; { const g = NAV_ESC[k]?.sub; if (ABAS_CLI[g]?.some(([x]) => x === k)) ultCli[g] = k; } if (k === 'empresas') recolherTudo(); if (k === 'agenda') k = S.ultAgenda || 'pendencias'; S.viewEsc = k; if (NAV_ESC[k]?.sub === 'agenda') S.ultAgenda = k; const at = navAtivoEsc(); document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.id === 'nav-' + at)); document.querySelectorAll('.ctabs button[id^="tab-cli_"]').forEach((b) => b.classList.toggle('on', b.id === 'tab-' + at)); desenhaEsc(); }
async function desenhaEsc() {
  const c = document.getElementById('content'); if (!c) return;
  { const lugar = { depto: S.depto, esc: S.escritorio || null, viewEsc: S.viewEsc }; marcarLugar(`esc:${lugar.depto}:${lugar.esc || ''}:${lugar.viewEsc}`, () => voltarPara(lugar)); }
  const sub = NAV_ESC[S.viewEsc].sub;
  crumb(...(sub ? [NAV_ESC[sub].nome, NAV_ESC[S.viewEsc].nome] : [NAV_ESC[S.viewEsc].nome]));
  const chave = 'esc:' + S.depto + ':' + S.viewEsc + ':' + S.comp; preparar(c, chave);
  try {
    if (NAV_ESC[S.viewEsc]?.cli) {
      const vc = { cli_inicio: viewCliInicio, cli_acessos: viewCliAcessos, cli_marca: viewCliMarca, cli_msgs: viewCliMsgs, cli_pedidos: viewCliPedidos, cli_clientes: viewCliClientes, cli_empresa: viewCliEmpresa }[S.viewEsc];
      const arg = { S, cabecalho, irEsc, recarregar: () => desenhaEsc() };
      let el = await (vc ? vc(arg) : viewCliItens({ ...arg, tipo: NAV_CLI[S.viewEsc] }));
      const grp = ABAS_CLI[NAV_ESC[S.viewEsc].sub] || ABAS_CLI[S.viewEsc]; if (grp?.some(([x]) => x === S.viewEsc)) el = h('div', null, abas(grp, S.viewEsc, (k) => irEsc(k)), el);
      mostrar(c, chave, el); S.atualizarAvisosCli(); return;
    }
    const D = await carregarDados(); S.D = D;
    const atrAtv = D.pend.filter((it) => it.tipo === 'atividade' && it.u.k === 'atrasada').length;
    const urg = D.pend.filter((it) => ['atrasada', 'hoje', 'breve'].includes(it.u.k) && it.u.cor === 'red').length;
    badge('agenda', urg + atrAtv, urg ? 'amber' : 'red');
    const v = { painel: viewPainel, empresas: viewEmpresas, atividades: viewAtividades, calendario: viewCalendario, pendencias: viewPendEsc, preench: () => viewPreenchimento({ S, cabecalho }), biblioteca: () => viewBiblioteca({ S, cabecalho }),
      av_sped: () => viewConsertar({ S, cabecalho, tipo: 'fiscal', avulso: true, voltar: () => irEsc('avulsos') }), av_contrib: () => viewConsertar({ S, cabecalho, tipo: 'contrib', avulso: true, voltar: () => irEsc('avulsos') }),
      av_nfse: () => viewFerramenta({ S, cabecalho, ferramenta: 'nfse', irEsc }), av_fronteira: () => viewFronteiraAvulsa({ S, cabecalho, voltar: () => irEsc('avulsos') }), av_auditoria: () => viewFerramenta({ S, cabecalho, ferramenta: 'auditoria', irEsc }), av_simulador: () => viewFerramenta({ S, cabecalho, ferramenta: 'simulador', irEsc }),
      avulsos: () => viewAvulsos({ S, cabecalho, irEsc }), captura: () => viewCaptura({ S, cabecalho, abrirEmpresa, seletorComp: () => seletorComp(desenhaEsc) }),
      certidoes: () => viewCertidoes({ S, cabecalho, abrirEmpresa }), entradas: () => viewEntradasEsc({ S, cabecalho, abrirEmpresa, lista: carteira(S.D, { abrir: (e) => abrirEmpresa(e.id, 'arquivo'), titulo: 'Escolha a empresa' }) }), fornecedores: () => viewFornecedores({ S, cabecalho }) , radar: () => viewRadar({ S, cabecalho, abrirEmpresa, irEsc, seletorComp: () => seletorComp(desenhaEsc) }) }[S.depto === 'monit' && S.viewEsc === 'painel' ? 'radar' : S.viewEsc];
    let el = await v(D);
    if (NAV_ESC[S.viewEsc]?.sub === 'agenda') el = h('div', null, abas([['pendencias', 'Pendências'], ['calendario', 'Calendário'], ['atividades', 'Atividades']], S.viewEsc, (k) => irEsc(k)), el);
    const avn = S.escritorio ? avisoNivel(S.escritorio) : null; if (avn) el = h('div', null, avn, el);
    mostrar(c, chave, el);
  } catch (err) { ultimaTela = ''; clear(c).appendChild(h('div', { class: 'msg err' }, err.message)); }
}
// abas no topo das telas agrupadas (Agenda e Cadastro)
function abas(lista, atual, ir) { return h('div', { class: 'abas' }, ...lista.map(([k, t]) => h('button', { type: 'button', id: 'tab-' + k, class: atual === k ? 'on' : '', onclick: () => { if (k !== atual) ir(k); } }, t))); }
// avisos do lado do escritório: a cada minuto, enquanto o apura. estiver aberto (no PC ou no celular)
let vigiaCli = null; const ultimoCli = new Map();
function vigiarClientes() {
  clearInterval(vigiaCli);
  if (S.store?.demo || !(S.escritorios || []).length || !S.store?.cliResumo) return;
  const rodar = async () => {
    for (const esc of S.escritorios || []) {
      let r; try { r = await S.store.cliResumo(esc.id); } catch { continue; }
      const nv = r.novas || {};
      const cont = { pagas: (nv.guia || 0) + (nv.honorario || 0), pedidos: (nv.pedido || 0) + (nv.nota || 0) + (nv.certidao || 0), respostas: nv.solicitacao || 0, msgs: r.mensagens || 0 };
      const ant = ultimoCli.get(esc.id); ultimoCli.set(esc.id, cont);
      if (!ant) continue;
      const txt = [cont.pedidos > ant.pedidos ? `${cont.pedidos - ant.pedidos} pedido(s) novo(s)` : '', cont.pagas > ant.pagas ? `${cont.pagas - ant.pagas} guia(s) paga(s)` : '', cont.respostas > ant.respostas ? `${cont.respostas - ant.respostas} resposta(s)` : '', cont.msgs > ant.msgs ? `${cont.msgs - ant.msgs} mensagem(ns)` : ''].filter(Boolean).join(' · ');
      if (txt) { avisar(`${esc.nome} · Área do Cliente`, txt); S.atualizarAvisosCli?.(); }
    }
  };
  rodar(); vigiaCli = setInterval(rodar, 60000);
}
async function avisar(titulo, corpo) {
  toast(`${titulo}: ${corpo}`);
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg) reg.showNotification(titulo, { body: corpo, icon: '/assets/apura-192.png', badge: '/assets/apura-192.png', data: { url: '/' } }); else new Notification(titulo, { body: corpo, icon: '/assets/apura-192.png' });
  } catch { /* sem notificação do sistema: fica o aviso na tela */ }
}
S.pedirNotificacoes = async () => {
  if (typeof Notification === 'undefined') { toast('Este navegador não mostra notificações.'); return 'nao'; }
  const p = await Notification.requestPermission();
  if (p === 'granted') avisar('apura.', 'Notificações ligadas neste aparelho.'); else toast('Notificações bloqueadas. Libere nas configurações do navegador.');
  return p;
};
// Área do Cliente: números no menu (pagas, pedidos, respostas e mensagens novas)
// Área do Cliente: escolher o escritório pelos cartões (celular e computador)
S.escolherEscritorio = async (id, vista = 'cli_inicio') => { S.escritorio = id; try { sessionStorage.setItem('apura.esc', id || ''); } catch { /* */ } await carregarEmpresas(); abrirEscritorio(vista); };
S.atualizarAvisosCli = async () => {
  if (S.depto !== 'cliente' || !S.escritorio || !S.store?.cliResumo) return;
  try { const r = await S.store.cliResumo(S.escritorio); const nv = r.novas || {};
    badge('cli_guias', nv.guia || 0, 'green'); badge('cli_honor', nv.honorario || 0, 'green'); badge('cli_pedidos', r.pedidos || 0, 'amber'); badge('cli_solic', nv.solicitacao || 0, 'green'); badge('cli_docs', nv.solicitacao || 0, 'green'); badge('cli_cobr', nv.honorario || 0, 'green'); badge('cli_msgs', r.mensagens || 0, 'amber');
  } catch { /* sem aviso */ }
};
function badge(id, n, cor) { for (const b of [document.getElementById('badge-' + id), document.getElementById('badge-tab-' + id)]) { if (!b) continue; b.textContent = n; b.className = 'badge ' + (cor || '') + (n ? '' : ' hide'); } }

// abrir o lugar certo a partir de um item da agenda
async function irItem(it) {
  if (!it.emp) { irEsc('atividades'); return; }
  if (it.acao === 'orfa') { resolverOrfa(it); return; }
  if (it.acao === 'fatura') { S.abrirFatura = it.g?.apuracao_id || null; S.comp = it.comp; await abrirEmpresa(it.emp.id, 'fronteira'); return; }
  if (it.acao === 'sped') { S.comp = it.comp; await abrirEmpresa(it.emp.id, 'sped'); return; }
  if (it.acao === 'pagar') { S.comp = it.comp; await abrirEmpresa(it.emp.id, 'resumo'); return; }
  if (it.acao === 'certificado') { await abrirEmpresa(it.emp.id, 'config'); return; }
  if (it.acao === 'funcionarios') { await abrirEmpresa(it.emp.id, 'funcionarios'); return; }
  if (it.acao === 'convencoes') { await abrirEmpresa(it.emp.id, 'convencoes'); return; }
  if (it.acao === 'captura') { abrirEscritorio('captura'); return; }
  if (it.acao === 'certidoes') { await abrirEmpresa(it.emp.id, 'certidoesEmp'); return; }
  // atividade de outro mês: abre o Resumo naquela competência, onde fica a linha dela em Atividades
  if (it.acao === 'atividade' && it.comp && it.comp !== S.comp) { S.comp = it.comp; await abrirEmpresa(it.emp.id, 'resumo'); focarPendencia(it.id); return; }
  // prazo sem tela própria (obrigação, guia, aviso): abre o Resumo da empresa e leva até a linha dele nas Pendências, onde fica o Concluir
  if (!(S.empresa?.id === it.emp.id && S.view === 'resumo')) await abrirEmpresa(it.emp.id, 'resumo');
  focarPendencia(it.id);
}
function focarPendencia(id, tentativas = 20) {
  const el = [...document.querySelectorAll('#content .pit[data-pid], #content .aitem[data-pid]')].find((x) => x.dataset.pid === String(id));
  if (!el) { if (tentativas > 0) setTimeout(() => focarPendencia(id, tentativas - 1), 100); return; }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('foco'); void el.offsetWidth; el.classList.add('foco');
  setTimeout(() => el.classList.remove('foco'), 2200);
}
// comentário obrigatório ao concluir (ou marcar "não se aplica"); as respostas que você mais usa vêm primeiro
const COMENT_PADRAO = ['Guia emitida', 'Declaração transmitida', 'Enviado ao cliente', 'Pago', 'Sem movimento'];
function comentarConclusao(it, status) {
  return new Promise((ok) => {
    let feito = false; const fim = (v) => { if (feito) return; feito = true; ok(v); };
    const mem = lembrado('coment', {}); const meus = Object.entries(mem[it.a.titulo] || {}).sort((x, y) => y[1] - x[1]).map(([t]) => t);
    const rapidas = [...new Set([...meus, ...COMENT_PADRAO])].slice(0, 6);
    const msg = h('div', { class: 'msg err slim hide' });
    const txt = h('textarea', { class: 'input', rows: 2, maxlength: 300, placeholder: status === 'feita' ? 'O que foi feito' : 'Por que não se aplica', oninput: () => atual() });
    const atual = () => { const v = txt.value.trim(); document.querySelectorAll('.modal.cmt .acts .btn:not(:first-child)').forEach((b) => { if (b.textContent !== 'Sem fato gerador') b.disabled = !v; }); if (v) msg.classList.add('hide'); };
    const vai = (st) => {
      const v = txt.value.trim();
      if (!v) { msg.className = 'msg err slim'; msg.textContent = 'Escreva um comentário para concluir.'; txt.focus(); return; }
      const m = lembrado('coment', {}); const t = (m[it.a.titulo] ||= {}); t[v] = (t[v] || 0) + 1;
      const top = Object.entries(t).sort((x, y) => y[1] - x[1]).slice(0, 20); m[it.a.titulo] = Object.fromEntries(top); lembrar('coment', m);
      fechar(); fim({ status: st, comentario: v });
    };
    const fechar = abrirModal(status === 'feita' ? 'Concluir atividade' : 'Não se aplica', [
      h('p', { class: 'small muted', style: { margin: '-4px 0 12px' } }, [it.a.titulo, it.emp ? nomeCurto(it.emp) : null, compLabel(it.comp)].filter(Boolean).join(' · ')),
      h('label', { class: 'lbl' }, 'Comentário'),
      h('div', { class: 'chips', style: { margin: '4px 0 8px' } }, ...rapidas.map((t) => h('button', { type: 'button', class: 'chip', onclick: () => { txt.value = t; atual(); txt.focus(); } }, t))),
      txt, msg],
    status === 'feita' ? [['Não se aplica', () => vai('nao_se_aplica'), 'ghost'],
      ...(it.ob?.semMov && !it.semFato ? [['Sem fato gerador', () => { fechar(); fim({ status: 'sem_fato', comentario: 'Sem fato gerador' }); }, 'ghost']] : []),
      ['Concluir', () => vai('feita'), 'primary']] : [['Confirmar', () => vai('nao_se_aplica'), 'primary']]);
    const ov = [...document.querySelectorAll('.overlay')].pop(); ov?.querySelector('.modal')?.classList.add('cmt');
    atual(); setTimeout(() => txt.focus(), 50);
    txt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) vai(status); });
    const obs = new MutationObserver(() => { if (!document.body.contains(ov)) { obs.disconnect(); fim(null); } }); obs.observe(document.body, { childList: true });
  });
}
// concluir / reabrir atividade; marcar guia paga
async function concluirItem(it, status = 'feita') {
  try {
    if (it.tipo === 'atividade') {
      if (it.feita) { await S.store.desmarcarFeita(it.feita.id); toast('Atividade reaberta.'); }
      else {
        const r = await comentarConclusao(it, status); if (!r) return;
        await S.store.marcarFeita({ atividade_id: it.a.id, empresa_id: it.emp?.id || null, competencia: it.comp + '-01', status: r.status, comentario: r.comentario, feito_nome: S.perfil?.nome || '' });
        if (it.emp) await S.store.registrar(it.emp.id, 'geral', r.status === 'feita' ? 'Atividade concluída' : 'Atividade: não se aplica', { texto: `${it.a.titulo} · ${compLabel(it.comp)} · ${r.comentario}` });
        toast(r.status === 'feita' ? 'Atividade concluída.' : 'Marcada como “não se aplica”.'); }
    } else if (it.tipo === 'obrigacao') {
      const ff = { ...(it.emp.perfil_fiscal?.obrig_feitas || {}) }; const ch = it.ob.id + '|' + it.ob.ref;
      if (it.feita) delete ff[ch];
      else {
        const r = await comentarConclusao(it, status); if (!r) return;
        const quem = { feito_nome: S.perfil?.nome || '', em: new Date().toISOString() };
        if (r.status === 'sem_fato') {
          // 1º mês sem fato gerador: entrega "sem movimento"; 2º mês seguido: pode esconder até voltar a ter movimento
          const ant = ff[it.ob.id + '|' + compSoma(it.ob.ref, -1)];
          if (ant?.semFato || ant?.status === 'sem_fato') {
            const esconde = await confirmar({ titulo: 'Esconder até ter movimento?', texto: `${it.titulo} ficou sem fato gerador no mês anterior também. A entrega “sem movimento” do primeiro mês já vale para os seguintes${it.ob.repeteJaneiro ? ' (a EFD-Reinf volta todo janeiro para repetir o “sem movimento”)' : ''}. Quer esconder do calendário até você reativar no cadastro da empresa?`, ok: 'Esconder' });
            ff[ch] = { status: 'nao_se_aplica', comentario: esconde ? 'Sem fato gerador · dispensada até ter movimento' : 'Sem fato gerador', semFato: true, ...quem };
            if (esconde) it.esconder = true;
          } else ff[ch] = { status: 'sem_fato', comentario: 'Sem fato gerador · entregar sem movimento', semFato: true, ...quem };
        } else ff[ch] = { status: r.status, comentario: r.comentario, ...(it.semFato ? { semFato: true } : {}), ...quem };
        await S.store.registrar(it.emp.id, 'geral', r.status === 'sem_fato' ? 'Obrigação sem fato gerador' : 'Obrigação concluída', { texto: `${it.titulo} · ${compLabel(it.comp)} · ${ff[ch].comentario}` });
      }
      const pf = { ...(it.emp.perfil_fiscal || {}), obrig_feitas: ff };
      if (it.esconder) pf.sem_mov = { ...(pf.sem_mov || {}), [it.ob.id]: compSoma(it.ob.ref, 1) }; await S.store.salvarEmpresa({ id: it.emp.id, perfil_fiscal: pf }); it.emp.perfil_fiscal = pf;
      const ref = S.todasEmpresas.find((x) => x.id === it.emp.id); if (ref) ref.perfil_fiscal = pf;
      toast(it.feita ? 'Obrigação reaberta.' : ff[ch]?.status === 'sem_fato' ? 'Marcada: sem fato gerador. Falta entregar a declaração “sem movimento”.' : it.esconder ? 'Escondida até ter movimento. Para reativar: cadastro da empresa.' : 'Obrigação concluída.');
    } else if (it.acao === 'pagar') {
      if (it.g.modulo === 'fronteira') await S.store.salvarGuia({ id: it.g.id, dados: { ...(it.g.dados || {}), pago: true } });
      else await S.store.salvarGuia({ id: it.g.id, status: 'concluida' });
      await S.store.registrar(it.emp.id, it.g.modulo, 'Guia marcada como paga', { texto: `${it.titulo} · ${fmtMoeda(it.valor)}` }); toast('Marcada como paga.');
    }
  } catch (e) { toast(e.message); }
  if (S.empresa) desenhaView(); else desenhaEsc();
}
function botaoItem(it, primario) {
  if (it.tipo === 'atividade' || it.tipo === 'obrigacao') return h('button', { class: 'btn sm so-pc ' + (it.feita ? 'ghost' : primario ? 'primary' : 'ghost'), onclick: (e) => { e.stopPropagation(); concluirItem(it); } }, it.feita ? 'Reabrir' : '✓ Concluir');
  if (it.acao === 'cliente') return h('button', { class: 'btn ghost sm', onclick: (e) => { e.stopPropagation(); S.cliEmp = it.emp?.id; if (it.emp?.meuEscritorio) { S.escritorio = it.emp.meuEscritorio; try { sessionStorage.setItem('apura.esc', S.escritorio); } catch { /* */ } } entrarDepto('cliente', 'cli_empresa'); } }, 'Abrir');
  if (it.acao === 'orfa') return h('button', { class: 'btn ghost sm', onclick: (e) => { e.stopPropagation(); resolverOrfa(it); } }, 'Resolver');
  if (it.acao === 'pagar' && !it.feita) return h('button', { class: 'btn ghost sm so-pc', onclick: (e) => { e.stopPropagation(); concluirItem(it); } }, 'Marcar paga');
  return h('button', { class: 'btn sm ' + (primario ? 'primary' : 'ghost'), onclick: (e) => { e.stopPropagation(); irItem(it); } }, it.acao === 'fatura' ? (it.aguardando ? 'Acompanhar' : 'Abrir fatura') : it.acao === 'sped' ? 'Abrir SPED' : it.acao === 'certificado' ? 'Renovar' : it.acao === 'funcionarios' ? (it.tipo === 'rescisao' ? 'Ver rescisão' : 'Ver férias') : it.acao === 'captura' ? 'Baixar .zip' : it.acao === 'convencoes' ? 'Ver convenção' : it.acao === 'certidoes' ? 'Ver certidões' : 'Abrir');
}
// guia que ficou sem a fatura (fatura excluída): refazer ou excluir a guia
function resolverOrfa(it) {
  const g = it.g;
  const fechar = abrirModal('Guia sem fatura', [
    h('p', null, `Esta guia não tem fatura no apura: a fatura foi excluída ou não foi importada.`),
    h('div', { class: 'orfa' }, h('div', null, h('small', null, 'Receita'), h('b', null, g.receita)), g.numero ? h('div', null, h('small', null, 'Guia'), h('b', { class: 'num' }, g.numero)) : null,
      h('div', null, h('small', null, 'Valor'), h('b', { class: 'num' }, fmtMoeda(it.valor))), g.vencimento ? h('div', null, h('small', null, 'Prazo'), h('b', null, fmtData(g.vencimento))) : null),
    h('p', { class: 'small muted' }, 'Ao importar a fatura de novo e concluir, esta guia é atualizada com o resultado novo.')].filter(Boolean),
  [['Excluir guia', async () => {
    try { await S.store.excluirGuia(g.id); await S.store.registrar(it.emp.id, 'fronteira', 'Guia excluída', { texto: `Receita ${g.receita}${g.numero ? ' · guia ' + g.numero : ''} · ${fmtMoeda(it.valor)}` }); fechar(); toast('Guia excluída.'); }
    catch (e) { toast(e.message); return; }
    if (S.empresa) desenhaView(); else desenhaEsc();
  }, 'danger'], ['Importar fatura', async () => { fechar(); S.abrirFatura = 'nova'; S.comp = it.comp; await abrirEmpresa(it.emp.id, 'fronteira'); }, 'primary']]);
}
const diaTxt = (it) => (it.venc ? fmtData(it.venc).slice(0, 5) : '—');

// ---------------------------------------------------------------- Visão geral
function viewPainel(D) {
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const acoes = [seletorComp(desenhaEsc), h('button', { class: 'btn ghost so-pc', id: 'btn-atv', onclick: () => editarAtividade(null) }, '+ Adicionar atividade'), h('button', { class: 'btn ghost', id: 'btn-relatorio', onclick: () => abrirRelatorio({ S }) }, icon('doc', 15), 'Relatório')];
  const ocsMes = D.ocs.filter((o) => o.comp === S.comp);
  const urg = D.pend.filter((it) => it.u.cor === 'red').length;
  const matriz = D.emps.filter(ehMatriz).length;
  const kp = (ic, cor, t, v, sub) => h('div', { class: 'k3' }, h('div', { class: 't' }, h('span', { class: 'ic ' + cor }, icon(ic, 15)), t), h('div', { class: 'v num' }, v), h('small', null, sub));
  return h('div', null,
    cabecalho(nomeDepto('Painel do escritório', 'Painel da Controladoria', 'Painel do Departamento Pessoal'), null, acoes, hoje[0].toUpperCase() + hoje.slice(1)),
    carrossel(D),
    h('div', { class: 'kp' },
      kp('conf', 'blue', 'Empresas', String(D.emps.length), `${matriz} matri${matriz === 1 ? 'z' : 'zes'} e ${D.emps.length - matriz} filia${D.emps.length - matriz === 1 ? 'l' : 'is'}`),
      kp('alerta', urg ? 'amber' : 'green', 'Pendências urgentes', String(urg), 'Atrasadas ou vencendo em até 3 dias'),
      kp('tarefa', 'green', 'Atividades do mês', ocsMes.length ? `${ocsMes.filter((o) => o.feita).length} de ${ocsMes.length}` : '—', ocsMes.length ? `concluídas em ${compLonga(S.comp).split('/')[0]}` : 'Nenhuma atividade cadastrada')),
    h('div', { class: 'two' }, fechamentoMes(D), agendaSemana(D)),
    S.depto === 'fiscal' ? blocoImpostos({ S, D, abrirEmpresa: (id, v) => abrirEmpresa(id, v) }) : null);
}
// Visão geral: como está o fechamento do mês (as empresas ficam no menu Empresas)
function fechamentoMes(D) {
  const box = h('div', { class: 'card fmes' });
  const fs = D.emps.map((e) => ({ e, f: fechamentoDe(e, D.res, D), sit: situacaoEmpresa(e, D) }));
  const ok = fs.filter((x) => x.f.completo || x.f.travada).length; const tot = fs.length;
  // “Empresas com pendências” usa a mesma regra da aba “Com pendência” do menu Empresas, para o número bater com a lista
  const pend = fs.filter((x) => ['red', 'amber', 'blue'].includes(x.sit[1]));
  const atr = pend.filter((x) => x.sit[1] === 'red').length;
  const mes = compLonga(S.comp).split('/')[0];
  const abrir = (aba) => { lembrar('abaCart', aba); irEsc('empresas'); };
  const item = (id, ic, cor, titulo, num, sub, aba) => h('div', { class: 'fmbig', id, tabindex: '0', role: 'button', onclick: () => abrir(aba), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(aba); } },
    h('div', { class: 'fmic ' + cor }, icon(ic, 18)), h('div', { class: 'cn' }, h('b', null, titulo), h('small', null, sub)), h('strong', { class: 'num' }, String(num)), h('span', { class: 'fmseta' }, '›'));
  // a Controladoria não tem módulos de fechamento: mostra só as empresas e as pendências dela
  const semFech = ['compras', 'financeiro', 'monit'].includes(S.depto);
  box.append(h('div', { class: 'ch2' }, h('h3', null, semFech ? `Empresas ${S.depto === 'financeiro' ? 'no Financeiro' : S.depto === 'monit' ? 'no Monitoramento' : 'da Controladoria'}` : `Fechamento de ${mes.toLowerCase()}`)));
  if (!tot) box.append(h('div', { class: 'small muted', style: { padding: '14px 4px' } }, 'Nenhuma empresa neste escritório ainda.'));
  else box.append(
    item('fm-todas', 'conf', 'blue', 'Todas as empresas', tot, semFech ? `${tot} empresa${tot === 1 ? '' : 's'} ${S.depto === 'financeiro' ? 'no Financeiro' : S.depto === 'monit' ? 'no Monitoramento' : 'na Controladoria'}` : ok === tot ? `Fechamento de ${mes.toLowerCase()} concluído em todas ✓` : `${ok} de ${tot} com o fechamento de ${mes.toLowerCase()} concluído`, 'todas'),
    item('fm-pend', pend.length ? 'alerta' : 'tarefa', pend.length ? (atr ? 'red' : 'amber') : 'green', 'Empresas com pendências', pend.length,
      !pend.length ? 'Nenhuma pendência ✓' : atr ? `${atr} com prazo vencido (qualquer mês)` : 'Nenhum prazo vencido', 'pend'));
  if (S.depto === 'fiscal') {
    const hoje = new Date(); const venc = (D.certs || []).map((c) => ({ c, e: D.emps.find((e) => e.id === c.empresa_id), d: Math.ceil((new Date(c.validade + 'T23:59:59') - hoje) / 864e5) })).filter((x) => x.e && x.d <= 30).sort((a, b) => a.d - b.d);
    if (venc.length) {
      box.append(h('div', { class: 'fmsub' }, 'Certificados digitais'));
      for (const x of venc.slice(0, 3)) box.append(h('div', { class: 'fmrow', tabindex: '0', role: 'button', onclick: () => abrirEmpresa(x.e.id, 'config') },
        h('div', { class: 'mm' }, icon('cert', 14)), h('div', { class: 'cn' }, h('b', { class: 'pn' }, nomeCurto(x.e)), h('small', { class: 'pn' }, x.d < 0 ? `Venceu em ${fmtData(x.c.validade)}` : `Vence em ${fmtData(x.c.validade)}`)),
        h('span', { class: 'pill ' + (x.d < 0 ? 'red' : 'amber') }, x.d < 0 ? 'vencido' : `${x.d} dia${x.d === 1 ? '' : 's'}`)));
    }
  }
  return box;
}
// faixa do topo: um item por vez, do mais urgente ao menos urgente, trocando sozinho
// emp: dentro da empresa, a faixa mostra só os prazos dela e o botão leva até o prazo na tela
function carrossel(D, emp) {
  const l = D.pend.filter((it) => !it.aguardando && (!emp || it.emp?.id === emp.id)).slice(0, 8);
  const fech = D.emps.map((e) => fechamentoDe(e, D.res, D)).filter((f) => f.completo || f.travada).length;
  const box = h('div', { class: 'car', id: 'carrossel' });
  if (!l.length) {
    box.classList.add('verde');
    box.append(h('div', { class: 'k' }, `${compLonga(S.comp).toUpperCase()} · TUDO EM DIA`), h('h2', null, 'Nenhuma pendência urgente ✓'),
      h('p', null, emp ? 'Nenhum prazo em aberto para esta empresa.' : S.depto !== 'fiscal' ? `${D.emps.length} empresa${D.emps.length === 1 ? '' : 's'} em ${DEPTOS[S.depto].nome}.` : `${fech} de ${D.emps.length} empresa${D.emps.length === 1 ? '' : 's'} com o mês fechado.`), h('div', { class: 'deco' }));
    return box;
  }
  let i = 0, t = null, pausa = false;
  const slide = h('div', { class: 'slide' });
  const pg = h('div', { class: 'pg' }, ...l.map((_, k) => h('i', { onclick: () => ir(k) })));
  const cnt = h('div', { class: 'cnt' });
  const prog = h('div', { class: 'prog' });
  const ir = (k) => { i = (k + l.length) % l.length; mostra(); reinicia(); };
  const mostra = () => {
    const it = l[i]; const u = it.u;
    box.className = 'car ' + (u.cor === 'red' ? 'vermelho' : u.cor === 'amber' ? 'ambar' : 'azul');
    const tag = u.k === 'atrasada' ? `ATRASADA · ${-it.dias} DIA${it.dias === -1 ? '' : 'S'}` : u.k === 'hoje' ? 'VENCE HOJE' : it.venc ? `VENCE EM ${it.dias} DIA${it.dias === 1 ? '' : 'S'}` : 'A FAZER';
    const big = it.venc ? (it.dias < 0 ? `${it.dias}d` : it.dias === 0 ? 'hoje' : `${it.dias}d`) : '';
    slide.replaceChildren(h('div', { class: 'big' }, big), h('div', { class: 'k' }, i === 0 ? '⚑ MAIS URGENTE' : `PRÓXIMA · ${i + 1}`, h('span', { class: 'tg' }, tag)),
      h('h2', null, it.titulo), h('p', null, [emp ? '' : nomeCurto(it.emp), it.venc ? `vence ${fmtData(it.venc)}` : '', it.valor ? fmtMoeda(it.valor) : '', it.tipo === 'atividade' ? (it.a.repete === 'unica' ? 'atividade' : 'atividade mensal') : ''].filter(Boolean).join('  ·  ')),
      h('div', { class: 'bts' }, it.tipo === 'atividade' ? h('button', { class: 'bt so-pc', onclick: () => concluirItem(it) }, '✓ Concluir') : null,
        h('button', { class: it.tipo === 'atividade' ? 'bt o' : 'bt', onclick: () => irItem(it) }, it.acao === 'fatura' ? 'Abrir fatura' : emp ? 'Ir até o prazo' : it.emp ? 'Abrir empresa' : 'Ver atividades')));
    slide.classList.remove('entra'); void slide.offsetWidth; slide.classList.add('entra');
    [...pg.children].forEach((x, k) => x.classList.toggle('on', k === i));
    cnt.textContent = l.length > 1 ? `${i + 1} de ${l.length}` : '';
  };
  const reinicia = () => { clearInterval(t); prog.classList.remove('anda'); void prog.offsetWidth; if (l.length > 1 && !pausa) { prog.classList.add('anda'); t = setInterval(() => { if (!document.body.contains(box)) { clearInterval(t); return; } i = (i + 1) % l.length; mostra(); prog.classList.remove('anda'); void prog.offsetWidth; prog.classList.add('anda'); }, 6000); } };
  box.addEventListener('mouseenter', () => { pausa = true; clearInterval(t); prog.classList.remove('anda'); });
  box.addEventListener('mouseleave', () => { pausa = false; reinicia(); });
  box.append(...[slide, l.length > 1 ? h('div', { class: 'nav2' }, h('span', { onclick: () => ir(i - 1) }, '‹'), h('span', { onclick: () => ir(i + 1) }, '›')) : null, l.length > 1 ? pg : null, cnt, prog].filter(Boolean));
  mostra(); reinicia();
  return box;
}
// carteira: matriz com filiais abaixo (seta), situação de cada CNPJ
function carteira(D, { limite, completa, abrir = (e) => abrirEmpresa(e.id), titulo = '' } = {}) {
  let aba = lembrado('abaCart', 'todas'); let q = ''; let uf = '';
  let abertos = new Set(); try { abertos = new Set(JSON.parse(sessionStorage.getItem('apura.grupos') || '[]')); } catch { /* */ }
  // todos os grupos começam recolhidos; abrem ao clicar (ao voltar para Empresas, recolhem de novo)
  const aberto = (g) => abertos.has(g.k);
  const box = h('div', { class: 'card cart' });
  const corpo = h('div');
  const desenha = () => {
    const passa = (e) => {
      const [, cor] = situacaoEmpresa(e, D);
      if (aba === 'pend' && !(cor === 'red' || cor === 'amber' || cor === 'blue')) return false;
      if (aba === 'dia' && !(cor === 'green')) return false;
      if (aba === 'comp' && !e.compartilhada) return false;
      if (uf && (e.uf || '').toUpperCase() !== uf) return false;
      const qq = q.trim().toLowerCase(); const qd = qq.replace(/\D/g, '');
      return !qq || e.razao.toLowerCase().includes(qq) || (e.estabelecimento || '').toLowerCase().includes(qq) || (qd.length > 2 && e.cnpj.includes(qd));
    };
    const porId = new Map(D.emps.map((e) => [e.id, e]));
    const chaveGrupo = (e) => { const m = ehFilial(e) && e.perfil_fiscal?.matriz_id ? porId.get(e.perfil_fiscal.matriz_id) : null; return (m || e).cnpj.slice(0, 8); };
    const grupos = new Map(); for (const e of D.emps) { const k = chaveGrupo(e); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e); }
    const grs = [...grupos.entries()].map(([k, lst]) => { const ord = [...lst].sort((a, b) => ehMatriz(b) - ehMatriz(a) || a.cnpj.localeCompare(b.cnpj)); const cab = ord.find(ehMatriz) || ord[0]; return { k, cab, filhas: ord.filter((e) => e !== cab) }; })
      .sort((a, b) => [a.cab, ...a.filhas].some(ehFav) * -1 - [b.cab, ...b.filhas].some(ehFav) * -1 || a.cab.razao.localeCompare(b.cab.razao));
    const linha = (e, { filial, filhos, raiz, ctx }) => {
      const [sit, cor] = situacaoEmpresa(e, D); const ab = abertos.has(raiz);
      const f = completa ? fechamentoDe(e, D.res, D) : null;
      return h('div', { class: 'crow' + (filial ? ' fil' : '') + (ctx ? ' ctx' : ''), tabindex: '0', role: 'button', onclick: () => abrir(e), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(e); } },
        filial ? h('span', { class: 'ram' }, '└') : filhos ? h('button', { class: 'eseta' + (ab ? ' on' : ''), title: ab ? 'Fechar filiais' : 'Abrir filiais', onclick: (ev) => { ev.stopPropagation(); ab ? abertos.delete(raiz) : abertos.add(raiz); try { sessionStorage.setItem('apura.grupos', JSON.stringify([...abertos])); } catch { /* */ } desenha(); } }, '▸') : h('span', { class: 'eseta vazio' }),
        estrela(e, desenha), h('div', { class: 'mm' + (filial ? ' l' : '') }, iniciais(e.razao)),
        h('div', { class: 'cn' }, h('b', { class: 'pn' }, filial ? (e.estabelecimento || 'Filial ' + e.cnpj.slice(8, 12)) : e.razao, e.compartilhada ? h('span', { class: 'shr' }, ' ⇄ compartilhada') : null, !S.escritorio && !filial && e.meuEscritorio ? h('span', { class: 'esctag' }, S.escritorios?.find((x) => x.id === e.meuEscritorio)?.nome || 'Escritório') : null),
          h('small', { class: 'pn' }, [filial ? 'Filial' : (e.estabelecimento || (ehMatriz(e) ? 'Matriz' : 'Filial')), fmtCNPJ(e.cnpj), filhos ? `${filhos} filia${filhos === 1 ? 'l' : 'is'}` : ''].filter(Boolean).join(' · '))),
        completa ? h('span', { class: 'ci small muted pn' }, [e.uf, rotulosTipo(e.tipos).join(', '), e.regime].filter(Boolean).join(' · ')) : null,
        completa ? h('span', { class: 'fdots', title: f.itens.map((x) => `${x.nome}: ${x.ok ? 'fechado' : 'pendente'}`).join(' · ') }, ...f.itens.map((x) => h('i', { class: x.ok ? 'ok' : '' }, SIGLA_MOD[x.mod] || x.nome))) : null,
        completa && S.depto === 'fiscal' ? certPill(e, D) : null,
        h('span', { class: 'pill ' + cor }, sit));
    };
    // empresas com filiais: o nome da empresa é o título do grupo; matriz e filiais aparecem embaixo, no mesmo nível
    const rotEst = (e) => (ehMatriz(e) ? 'Matriz' : `Filial ${e.cnpj.slice(8, 12)}`);
    const est = (e, raiz) => {
      const [sit, cor] = situacaoEmpresa(e, D);
      const f = completa ? fechamentoDe(e, D.res, D) : null;
      return h('div', { class: 'crow est', tabindex: '0', role: 'button', 'data-grupo': raiz, onclick: () => abrir(e), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(e); } },
        estrela(e, desenha),
        h('div', { class: 'cn' }, h('b', { class: 'pn' }, rotEst(e), h('span', { class: 'estc' }, ` · CNPJ ${fmtCNPJ(e.cnpj)}`), e.compartilhada ? h('span', { class: 'shr' }, ' ⇄ compartilhada') : null),
          e.estabelecimento && !/^(matriz|filial\b)/i.test(e.estabelecimento) ? h('small', { class: 'pn' }, e.estabelecimento) : null),
        completa ? h('span', { class: 'fdots', title: f.itens.map((x) => `${x.nome}: ${x.ok ? 'fechado' : 'pendente'}`).join(' · ') }, ...f.itens.map((x) => h('i', { class: x.ok ? 'ok' : '' }, SIGLA_MOD[x.mod] || x.nome))) : null,
        completa && S.depto === 'fiscal' ? certPill(e, D) : null,
        h('span', { class: 'pill ' + cor }, sit));
    };
    const cabGrupo = (g, membros) => {
      const ab = aberto(g) || filtro;
      const sits = membros.map((e) => situacaoEmpresa(e, D)); const its = D.pend.filter((it) => membros.some((e) => e.id === it.emp?.id));
      const atr = its.filter((it) => it.u.k === 'atrasada' && it.u.cor === 'red').length; const pend = its.filter((it) => !it.aguardando).length;
      const [sit, cor] = atr ? [`${atr} atrasada${atr > 1 ? 's' : ''}`, 'red'] : pend ? [`${pend} pendência${pend > 1 ? 's' : ''}`, 'amber'] : sits.every(([, c]) => c === 'green') ? ['Em dia', 'green'] : ['Revisão enviada', 'blue'];
      // abre e fecha no lugar: só as linhas do grupo entram ou saem (o resto da lista não pisca)
      const alterna = (ev) => {
        if (filtro) return;
        const agora = !abertos.has(g.k); agora ? abertos.add(g.k) : abertos.delete(g.k);
        try { sessionStorage.setItem('apura.grupos', JSON.stringify([...abertos])); } catch { /* */ }
        const cab = ev?.currentTarget; if (!cab || !cab.isConnected) { desenha(); return; }
        cab.setAttribute('aria-expanded', String(agora)); cab.querySelector('.eseta')?.classList.toggle('on', agora);
        if (agora) { const novas = membros.map((e) => est(e, g.k)); novas.forEach((r, k) => { r.classList.add('abre'); r.style.setProperty('--i', String(k)); }); cab.after(...novas); }
        else corpo.querySelectorAll(`.crow.est[data-grupo="${g.k}"]`).forEach((r) => r.remove());
      };
      const nEst = 1 + g.filhas.length;
      return h('div', { class: 'crow grp', tabindex: '0', role: 'button', 'aria-expanded': String(ab), onclick: alterna, onkeydown: (ev) => { if (ev.key === 'Enter') alterna(ev); } },
        h('span', { class: 'eseta' + (ab ? ' on' : '') }, '▸'),
        // vaga da estrela: o nome do grupo começa no mesmo lugar que o das outras empresas
        h('span', { class: 'fav fav-vago', 'aria-hidden': 'true' }),
        h('div', { class: 'mm' }, iniciais(g.cab.razao)),
        h('div', { class: 'cn' }, h('b', { class: 'pn' }, g.cab.razao), h('small', { class: 'pn' }, `${nEst} estabelecimentos · matriz e ${g.filhas.length} filia${g.filhas.length === 1 ? 'l' : 'is'}`)),
        h('span', { class: 'pill ' + cor }, sit));
    };
    const filtro = aba !== 'todas' || !!q.trim() || !!uf;
    const linhas = [];
    for (const g of grs) {
      const membros = [g.cab, ...g.filhas].sort((a, b) => ehFav(b) - ehFav(a));
      const passam = membros.filter(passa);
      if (!passam.length) continue;
      if (!g.filhas.length) { linhas.push(linha(g.cab, { raiz: g.k })); continue; }
      linhas.push(cabGrupo(g, membros));
      if (filtro) for (const e of passam) linhas.push(est(e, g.k));
      else if (aberto(g)) for (const e of membros) linhas.push(est(e, g.k));
    }
    const lim = limite && linhas.length > limite ? linhas.slice(0, limite) : linhas;
    corpo.replaceChildren(...[h('div', { class: 'thd' }, h('span', null, 'Empresa / CNPJ'), h('span', null, 'Situação')), ...(lim.length ? lim : [h('div', { class: 'small muted', style: { padding: '18px 4px' } }, D.emps.length ? 'Nenhuma empresa neste filtro.' : 'Nenhuma empresa neste escritório ainda.')]),
      limite && linhas.length > limite ? h('a', { class: 'mais', onclick: () => irEsc('empresas') }, `Ver todas (${D.emps.length})`) : null].filter(Boolean));
  };
  // filtro por UF: aparece quando as empresas são de mais de um estado; as UFs entram sozinhas conforme surgem
  function selUF() {
    const ufs = [...new Set(D.emps.map((e) => (e.uf || '').toUpperCase()).filter(Boolean))].sort();
    if (ufs.length < 2) return null;
    return h('select', { class: 'input ufsel', id: 'filtro-uf', title: 'Filtrar por UF', onchange: (e) => { uf = e.target.value; desenha(); } }, h('option', { value: '' }, 'Todas as UF'), ...ufs.map((u) => h('option', { value: u }, u)));
  }
  const tabs = h('div', { class: 'tabs' }, ...[['todas', 'Todas'], ['pend', 'Com pendência'], ['dia', 'Em dia'], ['comp', 'Compartilhadas']].map(([k, t]) => h('button', { class: aba === k ? 'on' : '', onclick: (e) => { aba = k; lembrar('abaCart', k); [...e.target.parentElement.children].forEach((b) => b.classList.toggle('on', b === e.target)); desenha(); } }, t)));
  box.append(h('div', { class: 'ch2' + (completa ? ' so-filtros' : '') }, completa ? h('span', { class: 'small muted' }, `${D.emps.length} empresa${D.emps.length === 1 ? '' : 's'}`) : h('h3', null, titulo || 'Carteira de empresas'),
    completa || titulo ? h('div', { class: 'cfil' }, selUF(), h('label', { class: 'search' }, icon('search', 15), h('input', { placeholder: 'Nome ou CNPJ', id: titulo ? 'cart-busca' : null, oninput: (e) => { q = e.target.value; desenha(); } }))) : h('a', { onclick: () => irEsc('empresas') }, 'Ver todas')), tabs, corpo);
  desenha();
  return box;
}
function agendaSemana(D) {
  const box = h('div', { class: 'card agenda' });
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const ini = new Date(hoje); ini.setDate(hoje.getDate() - hoje.getDay());
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let sel = null;
  const lista = h('div');
  const comVenc = D.todos.filter((it) => it.venc && !it.info);
  const desenha = () => {
    const proximos = sel ? comVenc.filter((it) => it.venc === sel) : D.pend.filter((it) => it.venc && it.dias >= -30).slice(0, 4);
    lista.replaceChildren(...(proximos.length ? proximos.map((it) => h('div', { class: 'ev', onclick: () => irItem(it) },
      h('span', { class: 'd ' + (it.feita ? 'green' : it.u.cor) }, it.venc.slice(8, 10)), h('div', { style: { minWidth: 0 } }, h('b', { class: 'pn' }, it.titulo, it.tipo === 'atividade' ? h('span', { class: 'tagat' }, 'atividade') : null), h('small', { class: 'pn' }, nomeCurto(it.emp))))) :
      [h('div', { class: 'small muted', style: { padding: '12px 0' } }, sel ? 'Nada vence neste dia.' : 'Nenhum vencimento pendente.')]));
    sem.replaceChildren(...Array.from({ length: 7 }, (_, k) => { const d = new Date(ini); d.setDate(ini.getDate() + k); const s = iso(d);
      const its = comVenc.filter((it) => it.venc === s && pendente(it)); const cor = its.some((it) => it.u.cor === 'red') ? 'red' : its.length ? 'amber' : '';
      return h('button', { class: (s === iso(hoje) ? 'hoje ' : '') + (sel === s ? 'on' : ''), onclick: () => { sel = sel === s ? null : s; desenha(); } }, 'DSTQQSS'[k], h('b', null, String(d.getDate())), cor ? h('i', { class: cor }) : h('i', { class: 'vazio' })); }));
  };
  const sem = h('div', { class: 'wk' });
  const mes = hoje.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  box.append(h('div', { class: 'ch2' }, h('h3', null, nomeDepto('Agenda fiscal', 'Agenda da Controladoria', 'Agenda do DP')), h('a', { onclick: () => irEsc('calendario') }, 'Abrir calendário')), h('b', { class: 'mesl' }, mes[0].toUpperCase() + mes.slice(1)), sem, lista);
  desenha();
  return box;
}

// ---------------------------------------------------------------- Empresas
function viewEmpresas(D) {
  return h('div', null, cabecalho('Empresas', S.escritorio ? `Empresas do escritório ${nomeEscritorio()}` : 'Todas as empresas de todos os escritórios',
    [seletorComp(desenhaEsc), h('button', { class: 'btn ghost so-pc', id: 'btn-cadastro', title: 'Cadastrar, editar ou excluir empresas', onclick: () => telaCadastro() }, '✎ Editar cadastro')]),
  carteira(D, { completa: true }));
}
function novaEmpresa() {
  casca('escritorio'); crumb('Empresas', 'Cadastrar empresa');
  const c = document.getElementById('content');
  clear(c).appendChild(formEmpresa({ store: S.store, depto: S.depto, empresas: S.todasEmpresas, empresa: null, escritorios: S.escritorios, escritorioPadrao: S.escritorio,
    aoSalvar: async (e) => { await carregarEmpresas(); if (!S.empresas.some((x) => x.id === e.id)) { S.escritorio = e.escritorio_id || null; await carregarEmpresas(); } abrirEmpresa(e.id, 'resumo'); }, aoCancelar: () => abrirEscritorio('empresas') }));
}
function entrarComCodigo() {
  const inp = h('input', { class: 'input num', id: 'cod-entrar', placeholder: 'APR-XXXX-XXXX ou ESC-XXXX-XXXX', style: { textTransform: 'uppercase', letterSpacing: '.06em', fontSize: '16px' } });
  const msg = h('div', { class: 'msg slim hide' });
  const fechar = abrirModal('Entrar com código', [h('p', { class: 'small muted', style: { marginBottom: '12px' } }, `Código de empresa (APR): a empresa entra no escritório ${nomeEscritorio()}. Código de escritório (ESC): você entra no escritório de quem convidou e escolhe quais empresas suas levar.`), msg, inp],
    [['Entrar', async () => {
      const cod = inp.value.trim().toUpperCase();
      try {
        if (cod.startsWith('ESC')) {
          await entrarNoEscritorio({ S, codigo: cod, depois: async (escId) => { await carregarEmpresas(); await irParaEscritorio(escId); } });
          fechar(); return;
        }
        const r = await S.store.usarCodigo(cod, S.escritorio); fechar(); await carregarEmpresas(); toast(`Você agora tem acesso a ${r.razao}.`); abrirEmpresa(r.empresa_id, 'resumo');
      } catch (e) { msg.className = 'msg err slim'; msg.textContent = e.message; }
    }, 'primary']]);
  setTimeout(() => inp.focus(), 50);
}

// ---------------------------------------------------------------- Atividades
// obrigações mais comuns; só vem com prazo o que é igual para todos (o resto muda por estado, município ou dia útil)
const MODELOS_ATV = [
  { t: 'DAS', dia: 20, off: 1, util: 'postergar', alcance: { tipo: 'regime', regimes: ['Simples Nacional'] }, obs: 'LC 123/2006, art. 21' },
  { t: 'EFD-Reinf', dia: 15, off: 1 },
  { t: 'DCTFWeb' }, { t: 'EFD ICMS/IPI' }, { t: 'EFD-Contribuições' }, { t: 'ICMS ST' }, { t: 'DIFAL' }, { t: 'ISS' },
];
// DP: só os nomes (prazo e dia útil você confirma ao cadastrar)
const MODELOS_ATV_DP = [{ t: 'Folha de pagamento' }, { t: 'FGTS Digital' }, { t: 'eSocial' }, { t: 'DCTFWeb' }, { t: 'Férias' }, { t: 'Admissão' }, { t: 'Rescisão' }];
const REGIMES = ['Lucro Real', 'Lucro Presumido', 'Simples Nacional', 'Outro'];
function viewAtividades(D) {
  let aba = lembrado('abaAtv', 'mes');
  const corpo = h('div');
  const ocs = ordenar(itensDeAtividades(D.ocs));
  const doMes = ocs.filter((o) => o.comp === S.comp);
  const atrasadas = ocs.filter((o) => !o.feita && o.u.k === 'atrasada');
  const feitas = doMes.filter((o) => o.feita);
  const desenha = () => {
    if (aba === 'todas') {
      corpo.replaceChildren(D.atividades.length ? h('div', null, ...D.atividades.map((a) => h('div', { class: 'aitem def' },
        h('div', { class: 'ad' }, h('b', null, a.titulo), h('small', null, descreverAlcance(a, D))), h('span', { class: 'rep' }, descreverRepeticao(a)),
        h('div', { class: 'aact' }, h('button', { class: 'btn ghost sm so-pc', onclick: () => editarAtividade(a) }, 'Editar'))))) : vazioAtv());
      return;
    }
    const l = aba === 'mes' ? doMes : aba === 'atr' ? atrasadas : feitas;
    corpo.replaceChildren(l.length ? h('div', null, ...l.map((o) => {
      const u = o.u;
      return h('div', { class: 'aitem' + (o.feita ? ' done' : '') },
        h('button', { class: 'ck' + (o.feita ? ' ok' : ''), title: o.feita ? 'Reabrir' : 'Concluir', onclick: () => concluirItem(o) }, o.feita ? '✓' : ''),
        h('div', { class: 'adt ' + (u.cor === 'red' && !o.feita ? 'red' : '') }, diaTxt(o), h('small', null, o.feita ? (o.feita.status === 'nao_se_aplica' ? 'não se aplica' : 'feita') : o.dias < 0 ? 'atrasada' : o.dias === 0 ? 'hoje' : `${o.dias} dia${o.dias === 1 ? '' : 's'}`)),
        h('div', { class: 'ad' }, h('b', null, o.a.titulo), h('small', null, nomeCurto(o.emp) + (o.feita?.feito_nome ? ` · concluída por ${o.feita.feito_nome}` : '') + (o.feita?.comentario ? ` · ${o.feita.comentario}` : '') + (o.a.observacao ? ` · ${o.a.observacao}` : ''))),
        h('span', { class: 'rep' }, descreverRepeticao(o.a)),
        h('span', { class: 'pill ' + (o.feita ? 'green' : u.cor) }, o.feita ? (o.feita.status === 'nao_se_aplica' ? 'Não se aplica' : 'Concluída') : u.nome),
        h('div', { class: 'aact so-pc' }, o.feita ? null : h('button', { class: 'lnk forte', onclick: () => concluirItem(o) }, 'Concluir'),
          o.feita ? null : h('button', { class: 'lnk', title: 'Não se aplica neste mês', onclick: () => concluirItem(o, 'nao_se_aplica') }, 'n/a')));
    })) : vazioAtv());
  };
  const vazioAtv = () => h('div', { class: 'allok', style: { padding: '30px' } }, D.atividades.length ? 'Nada nesta lista.' : 'Nenhuma atividade ainda. Use “+ Adicionar atividade” para criar lembretes que se repetem.');
  const tabs = h('div', { class: 'tabs' }, ...[['mes', `Do mês (${doMes.length})`], ['atr', `Atrasadas (${atrasadas.length})`], ['feitas', `Concluídas (${feitas.length})`], ['todas', `Cadastradas (${D.atividades.length})`]].map(([k, t]) =>
    h('button', { class: aba === k ? 'on' : '', onclick: (e) => { aba = k; lembrar('abaAtv', k); [...e.target.parentElement.children].forEach((b) => b.classList.toggle('on', b === e.target)); desenha(); } }, t)));
  desenha();
  return h('div', null, cabecalho('Atividades', 'Lembretes que se repetem, ligados ao calendário.', [seletorComp(desenhaEsc), h('button', { class: 'btn primary so-pc', id: 'btn-atv', onclick: () => editarAtividade(null) }, '+ Adicionar atividade')]),
    h('div', { class: 'card lstatv' }, tabs, corpo));
}
function descreverRepeticao(a) {
  if (a.repete === 'unica') return a.data_unica ? `uma vez · ${fmtData(a.data_unica)}` : 'uma vez';
  return `↻ todo mês · dia ${a.dia}${(a.mes_offset ?? 1) === 1 ? ' do mês seguinte' : (a.mes_offset ?? 1) === 0 ? ' do mesmo mês' : ` (+${a.mes_offset} meses)`}`;
}
function descreverAlcance(a, D) {
  const al = a.alcance || {};
  if (al.tipo === 'nenhuma') return 'Sem empresa (do escritório)';
  if (al.tipo === 'todas') return 'Todas as empresas do escritório';
  if (al.tipo === 'regime') return 'Empresas do regime: ' + (al.regimes || []).join(', ');
  const nomes = (al.empresas || []).map((id) => (S.todasEmpresas || []).find((e) => e.id === id)).filter(Boolean).map(nomeCurto);
  return nomes.join(' · ') || 'Nenhuma empresa';
}
function editarAtividade(a0, empresaFixa) {
  const ult = lembrado('atv', {}); let utilSel = null;
  const a = a0 ? JSON.parse(JSON.stringify(a0)) : { titulo: '', alcance: empresaFixa ? { tipo: 'uma', empresas: [empresaFixa], regimes: [] } : { tipo: ult.tipo || 'varias', empresas: [], regimes: ult.regimes || [] },
    repete: ult.repete || 'mensal', dia: null, mes_offset: ult.mes_offset ?? 1, data_unica: null, antecedencia: ult.antecedencia ?? 3, dia_util: ult.dia_util || 'antecipar', observacao: '', escritorio_id: S.escritorio || null };
  const emps = S.empresas.length ? S.empresas : (S.todasEmpresas || []);
  const obs = h('input', { class: 'input', value: a.observacao || '', placeholder: 'Opcional', oninput: (e) => { a.observacao = e.target.value; } });
  const titulo = h('input', { class: 'input', value: a.titulo, placeholder: 'Nome da atividade', oninput: (e) => { a.titulo = e.target.value; } });
  // os modelos que você mais usa vêm primeiro
  const usos = lembrado('usoModelos', {}); for (const x of (S.D?.atividades || [])) usos[x.titulo] = (usos[x.titulo] || 0) + 1;
  const mods = [...(S.depto === 'dp' ? MODELOS_ATV_DP : MODELOS_ATV)].sort((x, y) => (usos[y.t] || 0) - (usos[x.t] || 0));
  const aplicaModelo = (m) => {
    a.titulo = m.t; titulo.value = m.t;
    if (m.dia) { a.dia = m.dia; a.mes_offset = m.off ?? 1; a.repete = 'mensal'; if (m.util) { a.dia_util = m.util; if (utilSel) utilSel.value = m.util; } }
    if (m.alcance && !empresaFixa) a.alcance = { ...a.alcance, ...JSON.parse(JSON.stringify(m.alcance)), empresas: a.alcance.empresas };
    if (m.obs && !a.observacao) { a.observacao = m.obs; obs.value = m.obs; }
    desAlc(); desRep(); prev();
  };
  const modelos = h('div', { class: 'chips' }, ...mods.map((m) => h('button', { type: 'button', class: 'chip' + (a.titulo === m.t ? ' on' : ''), title: m.dia ? `vence dia ${m.dia} do mês seguinte` : 'prazo a preencher', onclick: (e) => { aplicaModelo(m); [...modelos.children].forEach((b) => b.classList.toggle('on', b === e.target)); } }, m.t)),
    h('button', { type: 'button', class: 'chip', onclick: (e) => { a.titulo = ''; titulo.value = ''; titulo.focus(); [...modelos.children].forEach((b) => b.classList.toggle('on', b === e.target)); } }, 'Outra'));
  const alcBox = h('div');
  const desAlc = () => {
    const t = a.alcance.tipo;
    const tipos = h('div', { class: 'chips', style: { marginTop: 0 } }, ...[['uma', 'Só uma'], ['varias', 'Escolher'], ['todas', 'Todas'], ['regime', 'Por regime'], ['nenhuma', 'Sem empresa']].map(([k, n]) =>
      h('button', { type: 'button', class: 'chip' + (t === k ? ' on' : ''), onclick: () => { a.alcance.tipo = k; if (k === 'uma') a.alcance.empresas = a.alcance.empresas.slice(0, 1); desAlc(); } }, n)));
    let det = null;
    if (t === 'uma') { const s = h('select', { class: 'input', onchange: (e) => { a.alcance.empresas = [e.target.value]; } }, h('option', { value: '' }, 'Escolha a empresa'), ...emps.map((e) => h('option', { value: e.id, selected: a.alcance.empresas[0] === e.id }, nomeCurto(e)))); det = s; }
    else if (t === 'varias') det = h('div', { class: 'rchk' }, ...emps.map((e) => h('label', { class: 'chk' + (a.alcance.empresas.includes(e.id) ? ' on' : '') }, h('input', { type: 'checkbox', checked: a.alcance.empresas.includes(e.id), onchange: (ev) => { a.alcance.empresas = ev.target.checked ? [...a.alcance.empresas, e.id] : a.alcance.empresas.filter((x) => x !== e.id); ev.target.parentElement.classList.toggle('on', ev.target.checked); } }), nomeCurto(e))));
    else if (t === 'regime') det = h('div', { class: 'chips' }, ...REGIMES.map((r) => h('button', { type: 'button', class: 'chip' + ((a.alcance.regimes || []).includes(r) ? ' on' : ''), onclick: (e) => { a.alcance.regimes = (a.alcance.regimes || []).includes(r) ? a.alcance.regimes.filter((x) => x !== r) : [...(a.alcance.regimes || []), r]; e.target.classList.toggle('on'); prev(); } }, r)),
      h('span', { class: 'small muted' }, 'inclui as empresas cadastradas depois'));
    else if (t === 'todas') det = h('div', { class: 'small muted' }, `Todas as ${emps.length} empresas de ${nomeEscritorio()}, inclusive as cadastradas depois.`);
    else det = h('div', { class: 'small muted' }, 'Lembrete do escritório, sem empresa (ex.: enviar relatório aos clientes).');
    alcBox.replaceChildren(tipos, h('div', { style: { marginTop: '8px' } }, det));
  };
  desAlc();
  const sel = (op, v, on) => { const s = h('select', { class: 'input', onchange: (e) => { on(e.target.value); prev(); } }, ...op.map(([k, t]) => h('option', { value: k }, t))); s.value = String(v); return s; };
  const repBox = h('div');
  const desRep = () => {
    const rep = h('div', { class: 'seg' }, ...[['mensal', 'Todo mês'], ['unica', 'Uma vez só']].map(([k, t]) => h('button', { type: 'button', class: a.repete === k ? 'on' : '', onclick: () => { a.repete = k; desRep(); prev(); } }, t)));
    const quando = a.repete === 'mensal'
      ? h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Vence no dia'), h('input', { class: 'input num', type: 'number', min: '1', max: '31', placeholder: 'dia', value: a.dia ?? '', oninput: (e) => { const v = parseInt(e.target.value, 10); a.dia = v >= 1 && v <= 31 ? v : null; prev(); } })),
        h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'De qual mês'), sel([[0, 'Mesmo mês da competência'], [1, 'Mês seguinte à competência'], [2, '2 meses depois']], a.mes_offset ?? 1, (v) => { a.mes_offset = Number(v); })))
      : h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Data'), h('input', { class: 'input', type: 'date', value: a.data_unica || '', oninput: (e) => { a.data_unica = e.target.value || null; prev(); } }));
    repBox.replaceChildren(h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Repete'), rep), quando);
  };
  desRep();
  const previa = h('div', { class: 'prev' });
  const prev = () => {
    if (a.repete === 'unica') { previa.textContent = a.data_unica ? `Uma vez: vence ${fmtData(ajustarDiaUtil(a.data_unica, a.dia_util))}${ajustarDiaUtil(a.data_unica, a.dia_util) !== a.data_unica ? ' (ajustado: dia não útil)' : ''}.` : 'Escolha a data.'; return; }
    if (!a.dia) { previa.textContent = 'Informe o dia do vencimento.'; return; }
    previa.textContent = 'Próximas: ' + [0, 1, 2].map((n) => { const c = compSoma(S.comp, n); const v = vencimentoAtividade({ ...a, repete: 'mensal' }, c); return `${compLabel(c)} → ${fmtData(v).slice(0, 5)}`; }).join(' · ') + '  (sábado e domingo ajustados)';
  };
  const fechar = abrirModal(a0 ? 'Editar atividade' : 'Adicionar atividade', [
    h('p', { class: 'small muted', style: { margin: '-4px 0 12px' } }, 'O apura. cria a atividade em cada mês e lembra você antes do vencimento.'),
    h('div', { style: { maxHeight: '64vh', overflow: 'auto', paddingRight: '4px' } },
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Atividade'), titulo), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Modelos prontos'), modelos),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Empresas'), alcBox), repBox,
      h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Se cair em dia não útil'), (utilSel = sel([['antecipar', 'Antecipar'], ['postergar', 'Adiar para o próximo dia útil'], ['manter', 'Manter a data']], a.dia_util, (v) => { a.dia_util = v; }))),
        h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Lembrar antes'), sel([[0, 'No dia'], [1, '1 dia antes'], [3, '3 dias antes'], [5, '5 dias antes'], [7, '7 dias antes']], a.antecedencia ?? 3, (v) => { a.antecedencia = Number(v); }))),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Observação'), obs), previa)],
  [...(a0 ? [['Excluir', async () => {
    if (!(await confirmar({ titulo: 'Excluir esta atividade?', texto: 'Ela deixa de aparecer em todos os meses. Os registros já concluídos também serão removidos.', ok: 'Excluir', perigo: true }))) return;
    try { await S.store.excluirAtividade(a0.id); fechar(); toast('Atividade excluída.'); S.empresa ? desenhaView() : desenhaEsc(); } catch (e) { toast(e.message); }
  }]] : []), ['Salvar atividade', async () => {
    if (!a.titulo.trim()) { titulo.focus(); toast('Dê um nome à atividade.'); return; }
    const t = a.alcance.tipo;
    if ((t === 'uma' || t === 'varias') && !a.alcance.empresas.filter(Boolean).length) { toast('Escolha pelo menos uma empresa.'); return; }
    if (t === 'regime' && !(a.alcance.regimes || []).length) { toast('Escolha pelo menos um regime.'); return; }
    if (a.repete === 'unica' && !a.data_unica) { toast('Escolha a data.'); return; }
    if (a.repete === 'mensal' && !a.dia) { toast('Informe o dia do vencimento.'); return; }
    if (!a0) { lembrar('atv', { tipo: empresaFixa ? (ult.tipo || 'varias') : a.alcance.tipo, regimes: a.alcance.regimes, repete: a.repete, mes_offset: a.mes_offset, antecedencia: a.antecedencia, dia_util: a.dia_util });
      const u2 = lembrado('usoModelos', {}); u2[a.titulo.trim()] = (u2[a.titulo.trim()] || 0) + 1; lembrar('usoModelos', u2); }
    try { await S.store.salvarAtividade({ ...a, titulo: a.titulo.trim(), alcance: { ...a.alcance, depto: a.alcance.depto || S.depto, empresas: a.alcance.empresas.filter(Boolean) } }); fechar(); toast('Atividade salva.'); S.empresa ? desenhaView() : desenhaEsc(); } catch (e) { toast(e.message); }
  }, 'primary']], true);
  prev();
}

// ---------------------------------------------------------------- Calendário
function viewCalendario(D, empFixa = null) {
  const hoje = new Date();
  let mes = S.calMes || `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  let filtro = lembrado('filtroCal', 'tudo'), empF = empFixa || '', sel = null;
  // celular: os dias mostram só bolinhas; já abre com a lista de hoje embaixo
  if (innerWidth <= 760 && mes === `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`) sel = `${mes}-${String(hoje.getDate()).padStart(2, '0')}`;
  const ef = empFixa ? D.emps.find((x) => x.id === empFixa) || S.empresa : null;
  const ferias = (a) => (ef ? feriadosDoAno(a, ef.uf, ef.perfil_fiscal?.cidade) : feriadosDoAno(a, (S.empresas?.[0]?.uf) || 'PB', ''));
  const feriadoDe = (s) => ferias(Number(s.slice(0, 4))).find((f) => f.data === s);
  const grade = h('div', { class: 'mg' }); const lado = h('div', { class: 'card dp' });
  // Área do Cliente: guias enviadas, prazos das solicitações e validade das certidões também entram no calendário
  let doCli = [];
  const itens = () => [...D.todos, ...doCli].filter((it) => it.venc && (filtro === 'tudo' || (filtro === 'guias' ? it.tipo !== 'atividade' : it.tipo === 'atividade')) && (!empF || it.emp?.id === empF));
  const desenha = () => {
    const [y, m] = mes.split('-').map(Number); const ini = new Date(y, m - 1, 1); ini.setDate(1 - ini.getDay());
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const hojeIso = iso(new Date()); const l = itens();
    const cels = Array.from({ length: 42 }, (_, k) => { const d = new Date(ini); d.setDate(ini.getDate() + k); return d; });
    const ult = cels.findLastIndex((d) => d.getMonth() === m - 1); const linhas = Math.ceil((ult + 1) / 7);
    const nomeMes = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    grade.replaceChildren(h('div', { class: 'hd' }, h('button', { class: 'ar', onclick: () => { mes = compSoma(mes, -1); S.calMes = mes; sel = null; desenha(); } }, '‹'), h('button', { class: 'ar', onclick: () => { mes = compSoma(mes, 1); S.calMes = mes; sel = null; desenha(); } }, '›'),
      h('b', null, nomeMes[0].toUpperCase() + nomeMes.slice(1)), h('button', { class: 'btn ghost sm', onclick: () => { mes = hojeIso.slice(0, 7); S.calMes = mes; sel = hojeIso; desenha(); } }, 'Hoje'),
      h('span', { class: 'leg' }, h('span', { class: 'ch3 red' }, 'até 3 dias / atrasada'), h('span', { class: 'ch3 amber' }, 'esta semana'), h('span', { class: 'ch3 blue' }, 'próximas'), h('span', { class: 'ch3 green' }, 'concluída'))),
    h('div', { class: 'grd' }, ...['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => h('div', { class: 'wd' }, d)),
      ...cels.slice(0, linhas * 7).map((d, k) => { const s = iso(d); const its = l.filter((it) => it.venc === s);
        return h('div', { class: 'c' + (d.getMonth() !== m - 1 ? ' o' : '') + (k % 7 === 0 || k % 7 === 6 ? ' we' : '') + (s === hojeIso ? ' h' : '') + (sel === s ? ' s' : ''), onclick: () => { sel = s; desenha(); } },
          h('span', { class: 'n' }, String(d.getDate())), feriadoDe(s) ? h('span', { class: 'ch3 fer' + (feriadoDe(s).tipo === 'facultativo' ? ' fac' : ''), title: feriadoDe(s).nome }, feriadoDe(s).nome) : null, ...its.slice(0, 3).map((it) => h('span', { class: 'ch3 ' + (it.feita ? 'green done' : it.info ? 'gray' : it.u.cor), title: `${it.titulo} · ${nomeCurto(it.emp)}` }, `${it.titulo} · ${it.emp ? (it.emp.estabelecimento || it.emp.razao.split(' ')[0]) : 'escritório'}`)),
          its.length > 3 ? h('span', { class: 'ch3 mais' }, `+${its.length - 3}`) : null); })));
    const doDia = sel ? l.filter((it) => it.venc === sel) : [];
    const dsel = sel ? new Date(sel + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
    lado.replaceChildren(...(sel ? [h('h3', null, dsel[0].toUpperCase() + dsel.slice(1)), feriadoDe(sel) ? h('div', { class: 'msg info slim', style: { margin: '6px 0' } }, `${feriadoDe(sel).tipo === 'facultativo' ? 'Ponto facultativo' : 'Feriado ' + feriadoDe(sel).tipo}: ${feriadoDe(sel).nome}`) : null, h('div', { class: 'sub2' }, doDia.length ? `${doDia.length} vencimento${doDia.length === 1 ? '' : 's'}` : 'Nada vence neste dia.'),
      ...doDia.map((it) => h('div', { class: 'dpi' }, h('span', { class: 'pill ' + (it.feita ? 'green' : it.info ? 'gray' : it.u.cor) }, it.feita ? 'Concluída' : it.info ? 'Sem divergência' : it.u.nome), h('b', null, it.titulo), h('small', null, `${nomeCurto(it.emp)}${it.comp ? ' · ' + compLabel(it.comp) : ''}${it.feita?.comentario ? ' · ' + it.feita.comentario : ''}`),
        h('div', { class: 'ft' }, it.valor ? h('b', { class: 'num' }, fmtMoeda(it.valor)) : h('span'), botaoItem(it))))] : [h('h3', null, 'Escolha um dia'), h('div', { class: 'sub2' }, 'Clique em um dia para ver os vencimentos dele.')]));
  };
  const tabs = h('div', { class: 'tabs box' }, ...[['tudo', 'Tudo'], ['guias', 'Guias'], ['atv', 'Atividades']].map(([k, t]) => h('button', { class: filtro === k ? 'on' : '', onclick: (e) => { filtro = k; lembrar('filtroCal', k); [...e.target.parentElement.children].forEach((b) => b.classList.toggle('on', b === e.target)); desenha(); } }, t)));
  const empSel = empFixa ? null : h('select', { class: 'compsel', onchange: (e) => { empF = e.target.value; desenha(); } }, h('option', { value: '' }, 'Todas as empresas'), ...D.emps.map((e) => h('option', { value: e.id }, nomeCurto(e))));
  desenha();
  if (S.store.cliItensEsc) {
    const hj = new Date().toISOString().slice(0, 10); const em3 = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10); const em7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const cor = (v, ok) => (ok ? { cor: 'green', nome: 'Concluída' } : v < hj ? { cor: 'red', nome: 'Atrasada' } : v <= em3 ? { cor: 'red', nome: 'Até 3 dias' } : v <= em7 ? { cor: 'amber', nome: 'Esta semana' } : { cor: 'blue', nome: 'Próxima' });
    S.store.cliItensEsc([...new Set(D.emps.map((e) => e.meuEscritorio).filter(Boolean))], empFixa).then((l) => {
      const emps = Object.fromEntries(D.emps.map((e) => [e.id, e]));
      doCli = l.filter((i) => i.venc && emps[i.empresa_id] && ['guia', 'honorario', 'solicitacao', 'certidao'].includes(i.tipo)).map((i) => {
        const ok = i.tipo === 'certidao' ? false : ['pago', 'respondido', 'concluido'].includes(i.status);
        const pre = i.tipo === 'solicitacao' ? 'Cliente envia: ' : i.tipo === 'certidao' ? 'Certidão vence: ' : 'Guia ao cliente: ';
        return { id: 'cli-' + i.id, tipo: 'cliente', titulo: pre + i.titulo, venc: i.venc, emp: emps[i.empresa_id], valor: i.tipo === 'certidao' ? null : i.valor, comp: i.comp, feita: ok ? { comentario: i.status === 'pago' ? 'paga pelo cliente' : 'enviado pelo cliente' } : null, u: cor(i.venc, ok), acao: 'cliente', cli: i };
      });
      if (doCli.length) desenha();
    }).catch(() => {});
  }
  const subCal = ef ? `Vencimentos, atividades e feriados de ${nomeCurto(ef)}${ef.perfil_fiscal?.cidade ? ' · ' + ef.perfil_fiscal.cidade + '/' + ef.uf : ''}.${ef.perfil_fiscal?.cidade && !temMunicipais(ef.uf, ef.perfil_fiscal.cidade) ? ' Feriados municipais desta cidade ainda não estão na base do apura.' : ''}${!ef.perfil_fiscal?.cidade ? ' Informe o município no cadastro para ver os feriados municipais.' : ''}` : 'Vencimentos de guias e atividades.';
  return h('div', null, cabecalho(ef ? 'Calendário da empresa' : 'Calendário', subCal, [tabs, empSel, h('button', { class: 'btn ghost so-pc', onclick: () => editarAtividade(null) }, '+ Adicionar atividade')]), h('div', { class: 'calw' }, grade, lado));
}

// ---------------------------------------------------------------- Pendências do escritório
function viewPendEsc(D) {
  const grupos = [['Atrasadas', (it) => it.u.k === 'atrasada'], ['Hoje e próximos 3 dias', (it) => it.u.k === 'hoje' || it.u.k === 'breve'], ['Esta semana', (it) => it.u.k === 'semana'], ['Sem data', (it) => it.u.k === 'semdata'], ['Próximas', (it) => it.u.k === 'prox'], ['Aguardando SEFAZ', (it) => it.aguardando]];
  const blocos = grupos.map(([t, f]) => { const l = D.pend.filter(f); if (!l.length) return null;
    return h('div', { class: 'pgrp' }, h('div', { class: 'pgt' }, t, h('span', null, String(l.length))), ...l.map((it) => listaItem(it, true))); }).filter(Boolean);
  return h('div', null, cabecalho('Pendências', `Tudo o que falta em ${compLonga(S.comp)}, de todas as empresas, do mais urgente para o menos urgente.`, [seletorComp(desenhaEsc)]),
    faixaOutros(D), blocos.length ? h('div', { class: 'card' }, ...blocos) : h('div', { class: 'card allok' }, h('div', { class: 'big' }, '✓'), h('b', { style: { color: 'var(--txt)' } }, 'Nada pendente nesta competência')));
}
function listaItem(it, mostrarEmp) {
  const u = it.u;
  return h('div', { class: 'pit', 'data-pid': it.id, onclick: () => irItem(it) },
    h('i', { class: 'dot ' + (it.feita ? 'green' : u.cor) }),
    h('div', { class: 'pdt' + (u.cor === 'red' && !it.feita ? ' red' : '') }, diaTxt(it), h('small', null, it.feita ? 'feita' : it.aguardando ? (it.desde ? 'desde ' + fmtData(it.desde).slice(0, 5) : '') : it.venc ? (it.dias < 0 ? `${-it.dias}d atrás` : it.dias === 0 ? 'hoje' : `${it.dias} dia${it.dias === 1 ? '' : 's'}`) : '')),
    h('div', { class: 'ptx' }, h('b', null, it.titulo, it.tipo === 'atividade' ? h('span', { class: 'tagat' }, 'atividade') : null, it.comp !== S.comp ? h('span', { class: 'tagat outro' }, compLabel(it.comp)) : null),
      h('small', null, [mostrarEmp ? nomeCurto(it.emp) : null, it.sub2].filter(Boolean).join(' · '))),
    h('div', { class: 'pvl num' }, it.valor ? fmtMoeda(it.valor) : ''), botaoItem(it, u.cor === 'red'));
}
function faixaOutros(D, emp) {
  const l = D.outros.filter((it) => !emp || it.emp?.id === emp.id);
  if (!l.length) return null;
  return h('div', { class: 'atr lista' }, icon('alerta', 16), h('div', { style: { flex: 1 } }, h('b', null, `${l.length} prazo${l.length > 1 ? 's' : ''} de outro mês`),
    h('ul', null, ...l.slice(0, 3).map((it) => h('li', { class: 'vai', title: 'Ir até o prazo nas Pendências', onclick: () => irItem(it) }, h('a', null, it.titulo), ` · ${compLabel(it.comp)}${emp ? '' : ' · ' + nomeCurto(it.emp)} · ${it.dias < 0 ? 'venceu' : 'vence'} ${fmtData(it.venc).slice(0, 5)}`)),
      l.length > 3 ? h('li', { class: 'muted' }, `e mais ${l.length - 3}`) : null)));
}

// ============================== EMPRESA ==============================
async function abrirEmpresa(id, view = 'resumo') {
  S.empresa = (S.todasEmpresas || []).find((e) => e.id === id);
  if (!S.empresa) { await carregarEmpresas(); S.empresa = S.todasEmpresas.find((e) => e.id === id); }
  if (!S.empresa) { await abrirEscritorio('painel'); return; }
  if ((S.empresa.meuEscritorio || null) !== (S.escritorio || null)) { S.escritorio = S.empresa.meuEscritorio || null; await carregarEmpresas(); S.empresa = S.todasEmpresas.find((e) => e.id === id); }
  if (view === 'cadastro') view = S.ultCad || 'config';
  if (bloqueado(view)) view = 'resumo';
  recolherTudo(); // menu lateral recolhido (o grupo do módulo aberto continua aceso)
  S.view = view;
  casca('empresa');
  await desenhaView();
}
// troca de conteúdo sem piscar: tela nova → esqueleto (só se demorar) e entrada suave;
// mesma tela redesenhada → o conteúdo atual fica (inerte) até o novo ficar pronto
let ultimaTela = '';
function preparar(c, chave) {
  if (chave === ultimaTela && c.firstElementChild) {
    c.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    for (const el of c.children) el.inert = true;
    return;
  }
  clear(c).appendChild(esqueleto());
}
function mostrar(c, chave, el) {
  const nova = chave !== ultimaTela; const top = c.scrollTop;
  clear(c).appendChild(el); ultimaTela = chave;
  // depois que a tela entrou, redesenhos (clicar, filtrar, abrir grupo) não repetem a animação de entrada
  clearTimeout(tAssentar);
  if (nova) { c.classList.remove('assentado'); c.scrollTop = 0; entrada(c, chave); tAssentar = setTimeout(() => { if (ultimaTela === chave) c.classList.add('assentado'); }, 1400); }
  else { c.classList.add('assentado'); c.scrollTop = top; }
}
let tAssentar = 0;
function irPara(k) { if (k === 'cadastro') k = S.ultCad || 'config'; if (bloqueado(k)) { avisoBloqueio(); return; } S.view = k; if (CAD.includes(k)) S.ultCad = k; const at = navAtivoEmp(); document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.id === 'nav-' + at)); const g = document.getElementById('nav-' + at)?.closest('.navgrp'); if (g && !g.classList.contains('aberto')) g.querySelector('.navsec.tg')?.click(); desenhaView(); }
async function desenhaView() {
  const c = document.getElementById('content'); if (!c) return;
  { const lugar = { depto: S.depto, id: S.empresa.id, view: S.view }; marcarLugar(`emp:${lugar.depto}:${lugar.id}:${lugar.view}`, () => voltarPara(lugar)); }
  crumb(h('a', { onclick: () => abrirEscritorio('empresas') }, 'Empresas'), S.view === 'resumo' ? nomeCurto(S.empresa) : h('a', { onclick: () => irPara('resumo') }, nomeCurto(S.empresa)), ...(CAD.includes(S.view) ? ['Cadastro'] : []), VIEWS[S.view].nome);
  const chave = 'emp:' + S.depto + ':' + S.empresa.id + ':' + S.view + ':' + S.comp; preparar(c, chave);
  try {
    const D = await carregarDados(); S.D = D;
    const urg = D.pend.filter((it) => it.emp?.id === S.empresa.id && it.u.cor === 'red').length; badge('resumo', urg, 'red');
    const v = { ...viewsFin({ S, cabecalho, irPara }), horas: () => viewHoras({ S, cabecalho }), escala: () => viewEscala({ S, cabecalho }), agendaEmp: () => viewCalendario(D, S.empresa.id), folha: () => viewIntegracaoFolha({ S, cabecalho }), convencoes: () => viewConvencoes({ S, cabecalho }), regrasdp: () => viewRegrasDp({ S, cabecalho }), arquivo: () => viewArquivoNotas({ S, cabecalho }), simples: () => viewSimplesNacional({ S, cabecalho }), ponto: viewPonto, funcionarios: () => viewFuncionarios({ S, cabecalho: (t, sb, ac = []) => cabecalho(t, sb, [h('button', { class: 'btn ghost sm', id: 'fu-modelo', title: 'Planilha modelo para importar', onclick: baixarModeloFuncionarios }, 'Modelo da planilha'), ...ac]) }), simulador: () => viewSimulador({ S, cabecalho }), precos: () => viewPrecos({ S, cabecalho }), precovenda: () => viewPrecoVenda({ S, cabecalho }), resumo: () => (S.depto === 'financeiro' ? viewsFin({ S, cabecalho, irPara }).fin_painel() : S.depto === 'dp' ? viewResumoDp() : S.depto === 'compras' ? viewResumoCompras({ S, cabecalho, irPara }) : S.depto === 'monit' ? viewResumoMonit({ S, cabecalho, emp: S.empresa, irPara, irEsc: abrirEscritorio, seletorComp: () => seletorComp(desenhaView) }) : viewResumo(D)), certidoesEmp: () => viewCertidoes({ S, cabecalho, emp: S.empresa }), fronteira: viewFronteira, sped: viewSped, contrib: viewContrib, piscofins: () => viewPisCofins({ S, cabecalho }), icms: () => viewGuiasIcms({ S, cabecalho, abrirEmpresa }), auditoria: viewAuditoria, nfse: viewNfse, historico: viewHistorico, config: viewConfig, regime: () => viewRegime({ S, abrir: (id2, vw) => abrirEmpresa(id2, vw) }) }[S.view];
    let el = VIEWS[S.view]?.construcao ? telaConstrucao(S.view) : await v();
    if (CAD.includes(S.view)) el = h('div', null, abas([['config', 'Perfil da empresa'], ...(S.depto === 'fiscal' ? [['regime', 'Regime especial']] : []), ['historico', 'Histórico']], S.view, (k) => irPara(k)), el);
    const avn = avisoNivel(S.empresa.meuEscritorio); if (avn) el = h('div', null, avn, el);
    mostrar(c, chave, el);
    document.getElementById('topcomp')?.remove();
    // seletor de competência sempre no mesmo lugar: no topo da tela, à direita do título (um só por tela)
    if (['fronteira', 'sped', 'contrib', 'piscofins', 'icms', 'auditoria', 'nfse', 'simples', 'ponto', 'horas', 'historico', 'regime', 'config', 'arquivo'].includes(S.view) && !c.querySelector('.phead .compwrap')) {
      const sc = seletorComp(desenhaView); sc.id = 'topcomp'; const pacts = c.querySelector('.phead .pacts');
      if (pacts) pacts.prepend(sc); else document.querySelector('#app .topbar .srch')?.before(sc);
    }
  } catch (err) { ultimaTela = ''; clear(c).appendChild(h('div', { class: 'msg err' }, err.message)); }
}
// Controladoria: módulos em construção (Custos e Resultado)
const CONSTRUCAO = {
  custo: ['Quanto custou e quanto lucrou cada venda', 'Informe a venda e o apura. mostra o custo real do produto vendido, os impostos, as despesas da venda, a margem de contribuição e o lucro líquido.', [
    'Venda: produto, quantidade, valor, data, canal (balcão, delivery, marketplace) e forma de pagamento — digitada, por planilha ou pelos XMLs das NF-e de saída',
    'Custo do produto automático — revenda: custo real médio das compras (frete, ICMS, ST e crédito); fabricação: ficha técnica com insumos, embalagem, mão de obra direta, custos indiretos e perdas',
    'Impostos sobre a venda pelo regime da empresa: Simples (alíquota efetiva do anexo) ou Presumido/Real (ICMS, PIS, COFINS, IPI, ST e DIFAL)',
    'Despesas variáveis: comissão, taxa do cartão, Pix ou marketplace, frete de entrega, embalagem e devoluções',
    'Margem de contribuição em R$ e % e lucro líquido depois das despesas fixas rateadas (aluguel, folha administrativa, contas do mês)',
    'Preço mínimo sem prejuízo e preço sugerido para a margem desejada (markup)',
    'Alerta de venda no prejuízo ou abaixo da margem meta',
    'Relatórios: lucro por produto, por canal e por cliente, curva ABC e demonstrativo em PDF e Excel']],
  margem: ['O que dá e o que tira lucro', 'Margem de contribuição de cada produto, com o custo da composição e o preço praticado.', ['Margem por produto e por linha', 'Produtos que vendem abaixo do custo', 'Ranking de contribuição para o resultado']],
  equilibrio: ['Quanto precisa vender para pagar as contas', 'Ponto de equilíbrio do mês a partir dos custos fixos e da margem média.', ['Ponto de equilíbrio em reais e em unidades', 'Margem de segurança do mês', 'Simulação de cenários']],
  dre: ['O resultado do mês, sem esperar o balanço', 'DRE gerencial com receitas, impostos, custos e despesas.', ['Receita, impostos e custos do mês', 'Comparação com o mês anterior', 'Resultado por empresa do grupo']],
};
function telaConstrucao(k) {
  const [titulo, texto, itens] = CONSTRUCAO[k];
  return h('div', null, cabecalho(VIEWS[k].titulo || VIEWS[k].nome, k === 'custo' ? 'Custos' : 'Resultado'),
    h('div', { class: 'card construcao' }, h('span', { class: 'pill amber' }, 'Em construção'), h('h2', null, titulo), h('p', { class: 'muted' }, texto),
      h('ul', null, ...itens.map((x) => h('li', null, x))), h('p', { class: 'small muted' }, 'Este módulo da Controladoria ainda está sendo construído. Os módulos de Compras já estão disponíveis.')));
}
// resumo do CNPJ: valores desta empresa, fechamento, pendências e atividades
// DP: Auditoria de ponto (Secullum)
const viewPonto = () => telaPonto({ S, cabecalho: (t, sb, ac = []) => cabecalho(t, sb, [seletorComp(desenhaView), ...ac]), abrir: (id, view) => abrirEmpresa(id, view) });
// checklist mensal do DP: o que falta para fechar o mês desta empresa (cada item leva à tela certa)
function checklistDp(e) {
  const lista = h('div', { class: 'dpchk' }, h('div', { class: 'small muted' }, 'Carregando…'));
  const card = h('div', { class: 'card', id: 'dp-checklist', style: { marginTop: '16px' } }, h('div', { class: 'chead' }, h('div', null, h('h3', null, `Checklist de ${compLonga(S.comp)}`), h('div', { class: 'small muted' }, 'O que falta para fechar o mês do DP desta empresa'))), lista);
  const hoje = new Date().toISOString().slice(0, 10);
  Promise.all([S.store.faturas(e.id, S.comp + '-01').catch(() => []), S.store.funcionarios?.(e.id).catch(() => []) || [], S.store.convencoes?.(e.id).catch(() => []) || [], S.store.sindicatos?.(e.id).catch(() => []) || []]).then(([fs, fu, cs, ss]) => {
    const a = fs.find((x) => x.dados?.modulo === 'ponto'); const d = a?.dados || {};
    const pag = (d.oc || []).filter((o) => o.status === 'pendente' && (o.fila || 'pagamento') === 'pagamento').length;
    const at = (fu || []).filter((f) => f.situacao !== 'demitido'); const st = at.map((f) => situacaoFerias(f).status);
    const venc = st.filter((x) => x === 'vencida').length; const v30 = st.filter((x) => x === 'vence30').length;
    const vig = (cs || []).filter((c) => c.vigencia_fim && c.vigencia_fim >= hoje).sort((x, y) => String(y.vigencia_fim).localeCompare(String(x.vigencia_fim)))[0];
    const diasConv = vig ? Math.round((new Date(vig.vigencia_fim) - new Date(hoje)) / 864e5) : null;
    const res = (fu || []).filter((f) => f.situacao === 'demitido' && f.rescisao?.resultado && !f.rescisao.paga).length;
    const itens = [
      [!!(d.cartoes || []).length, 'Cartões de ponto importados', (d.cartoes || []).length ? `${new Set(d.cartoes.map((c) => c.nome)).size} funcionário(s)` : 'importe os cartões do fechamento', 'ponto'],
      [!!a && !pag, 'Pendências que mudam o pagamento resolvidas', !a ? '—' : pag ? `${pag} em aberto` : 'nenhuma em aberto', 'ponto'],
      [a?.status === 'concluida', 'Fechamento do ponto validado', a?.status === 'concluida' ? `por ${d.validacao?.quem || '—'}` : 'valide e libere a planilha', 'ponto'],
      [!!(d.integracoes || []).length, 'Arquivo gerado para a folha', (d.integracoes || []).length ? d.integracoes[d.integracoes.length - 1].arquivo : 'gere depois de validar', 'ponto'],
      [!venc && !v30, 'Férias sem vencimento próximo', venc ? `${venc} vencida(s)` : v30 ? `${v30} para começar em até 30 dias` : at.length ? 'em dia' : 'sem funcionários cadastrados', 'funcionarios'],
      [!res, 'Rescisões pagas', res ? `${res} a pagar` : 'nenhuma pendente', 'funcionarios'],
      [!!(vig && diasConv > 30), 'Convenção coletiva vigente', !ss?.length && !vig ? 'cadastre o sindicato' : !vig ? 'sem convenção vigente' : diasConv <= 90 ? `vence em ${diasConv} dia(s)` : `até ${fmtData(vig.vigencia_fim)}`, 'convencoes'],
    ];
    const ok = itens.filter((x) => x[0]).length;
    card.querySelector('.chead').append(h('span', { class: 'pill ' + (ok === itens.length ? 'green' : 'amber') }, `${ok} de ${itens.length}`));
    lista.replaceChildren(...itens.map(([feito, t, sub, v]) => h('div', { class: 'dpchk-i clic' + (feito ? ' ok' : ''), onclick: () => irPara(v) }, h('span', { class: 'dpchk-m' }, feito ? '✓' : ''), h('div', null, h('b', null, t), h('div', { class: 'small muted' }, sub)))));
  }).catch(() => lista.replaceChildren(h('div', { class: 'small muted' }, 'Não foi possível montar o checklist agora.')));
  return card;
}
function viewResumoDp() {
  const e = S.empresa;
  const box = h('div', { class: 'card clic', id: 'dp-ponto', onclick: () => irPara('ponto') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Auditoria de ponto'), h('div', { class: 'small muted' }, `Fechamento de ${compLonga(S.comp)} (21 a 20)`)), h('span', { class: 'pill gray' }, 'Carregando…')));
  S.store.faturas(e.id, S.comp + '-01').then((l) => {
    const a = l.find((x) => x.dados?.modulo === 'ponto'); const r = a?.resultado || {};
    const [t, c] = !a ? ['Não iniciado', 'gray'] : a.status === 'concluida' ? ['Liberado', 'green'] : r.impeditivas ? [`${r.impeditivas} impeditiva(s)`, 'red'] : ['Em auditoria', 'amber'];
    box.querySelector('.pill').replaceWith(h('span', { class: 'pill ' + c }, t));
    if (a) box.append(h('div', { class: 'small', style: { marginTop: '8px' } }, `${r.funcionarios || 0} funcionário(s) · indenizações ${fmtMoeda(r.indenizacoes || 0)}`));
  }).catch(() => {});
  const fu = h('div', { class: 'card clic', id: 'dp-func', onclick: () => irPara('funcionarios') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Funcionários e férias'), h('div', { class: 'small muted' }, 'Cadastro, férias com alerta e rescisões')), h('span', { class: 'pill gray' }, 'Carregando…')));
  S.store.funcionarios?.(e.id).then((l) => {
    const at = l.filter((f) => f.situacao !== 'demitido'); const st = at.map((f) => situacaoFerias(f).status);
    const venc = st.filter((x) => x === 'vencida').length; const v60 = st.filter((x) => x === 'vence30' || x === 'vence60').length;
    const res = l.filter((f) => f.situacao === 'demitido' && f.rescisao?.resultado && !f.rescisao.paga).length;
    fu.querySelector('.pill').replaceWith(h('span', { class: 'pill ' + (venc || res ? 'red' : v60 ? 'amber' : at.length ? 'green' : 'gray') }, venc ? `${venc} férias vencida(s)` : res ? `${res} rescisão(ões) a pagar` : v60 ? `${v60} férias a programar` : at.length ? 'Em dia' : 'Sem cadastro'));
    fu.append(h('div', { class: 'small', style: { marginTop: '8px' } }, `${at.length} ativo(s) · ${v60} com férias para começar em até 60 dias · ${res} rescisão(ões) a pagar`));
  }).catch((err) => { fu.querySelector('.pill').replaceWith(h('span', { class: 'pill amber' }, 'Rode o SQL v17')); fu.append(h('div', { class: 'small muted', style: { marginTop: '8px' } }, err.message)); });
  const cv = h('div', { class: 'card clic', id: 'dp-conv', onclick: () => irPara('convencoes') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Convenção coletiva'), h('div', { class: 'small muted' }, 'Sindicatos e consulta diária no Mediador')), h('span', { class: 'pill gray' }, 'Carregando…')));
  Promise.all([S.store.sindicatos?.(e.id) || [], S.store.convencoes?.(e.id) || []]).then(([ss, cs]) => {
    const hoje = new Date().toISOString().slice(0, 10);
    const vig = cs.filter((c) => c.vigencia_fim && c.vigencia_fim >= hoje).sort((a, b) => String(a.vigencia_fim).localeCompare(String(b.vigencia_fim)))[0];
    const [t, c] = !ss.length ? ['Sem sindicato', 'gray'] : vig ? ['Vigente', 'green'] : ['Sem convenção vigente', 'amber'];
    cv.querySelector('.pill').replaceWith(h('span', { class: 'pill ' + c }, t));
    cv.append(h('div', { class: 'small', style: { marginTop: '8px' } }, ss.length ? `${ss.length} sindicato${ss.length === 1 ? '' : 's'}${vig ? ' · vale até ' + fmtData(vig.vigencia_fim) : ''}` : 'Cadastre o sindicato para o apura. acompanhar.'));
  }).catch(() => { cv.querySelector('.pill').replaceWith(h('span', { class: 'pill gray' }, 'Abrir')); });
  const ig = h('div', { class: 'card clic', id: 'dp-integ', onclick: () => irPara('folha') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Integração com a folha'), h('div', { class: 'small muted' }, 'Leva os eventos do ponto para o sistema da folha')), h('span', { class: 'pill gray' }, 'Abrir')));
  return h('div', null, cabecalho(e.estabelecimento && !ehMatriz(e) ? e.estabelecimento : e.razao, `${ehMatriz(e) ? 'Matriz' : 'Filial'} · CNPJ ${fmtCNPJ(e.cnpj)} · Departamento Pessoal`, [seletorComp(desenhaView)]), h('div', { class: 'two' }, fu, box), h('div', { class: 'two', style: { marginTop: '16px' } }, cv, ig), checklistDp(e));
}
async function viewResumo(D) {
  const e = S.empresa;
  const gs0 = D.guias.filter((g) => g.empresa_id === e.id && String(g.competencia).slice(0, 7) === S.comp);
  const gs = gs0.filter((g) => !g.semFatura);
  const contestar = gs.filter((g) => g.modulo === 'fronteira' && g.status === 'aberta').reduce((t, g) => t + Number(g.valor_contestavel || 0), 0);
  const nCont = gs.filter((g) => g.modulo === 'fronteira' && g.status === 'aberta' && Number(g.valor_contestavel) > 0.05);
  const pagar = gs.filter((g) => g.modulo === 'fronteira' || (g.modulo === 'nfse' && g.status === 'aberta')).reduce((t, g) => t + aPagarGuia(g), 0);
  const meusTodos = D.pend.filter((it) => it.emp?.id === e.id);
  const meus = meusTodos.filter((it) => it.tipo !== 'atividade');
  const venc = meusTodos.filter((it) => it.u.k === 'atrasada' && it.u.cor === 'red');
  const prazo = nCont.map((g) => g.vencimento).filter(Boolean).sort()[0];
  const val = (t, v, sub, cor) => h('div', { class: 'val' }, h('small', null, t), h('div', { class: 'v num ' + (cor || '') }, v), h('small', null, sub));
  const ocsEmp = ordenar(itensDeAtividades(D.ocs.filter((o) => o.emp?.id === e.id && o.comp === S.comp)));
  const acoes = [seletorComp(desenhaView), h('button', { class: 'btn ghost', id: 'btn-compartilhar', onclick: () => compartilhar(e) }, '⇄ ' + (e.compartilhada ? 'Compartilhamento' : 'Compartilhar')),
    soServicos(e) ? h('button', { class: 'btn primary', onclick: () => irPara('nfse') }, 'Abrir NFS-e') : h('button', { class: 'btn primary', onclick: () => irPara('fronteira') }, 'Abrir Fronteira')];
  return h('div', null,
    cabecalho(nomeCurto(e), [ehMatriz(e) ? 'Matriz' : 'Filial', 'CNPJ ' + fmtCNPJ(e.cnpj), e.uf, rotulosTipo(e.tipos).join(', '), e.regime].filter(Boolean).join(' · '), acoes),
    carrossel(D, e),
    faixaOutros(D, e),
    h('div', { class: 'ent' },
      val('A contestar · Fronteira', contestar > 0.005 ? fmtMoeda(contestar) : '—', nCont.length ? `${nCont.length} guia${nCont.length > 1 ? 's' : ''}${prazo ? ' · prazo ' + fmtData(prazo).slice(0, 5) : ''}` : 'Nada a contestar', contestar > 0.005 ? 'amber' : ''),
      val('A pagar', pagar > 0.005 ? fmtMoeda(pagar) : '—', (() => { const ant = compSoma(S.comp, -1); const pa = D.guias.filter((g) => g.empresa_id === e.id && !g.semFatura && String(g.competencia).slice(0, 7) === ant && (g.modulo === 'fronteira' || g.modulo === 'nfse')).reduce((t, g) => t + aPagarGuia(g), 0); if (!(pa > 0.005) || !(pagar > 0.005)) return 'Guias desta competência'; const v = (pagar - pa) / pa * 100; return `${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(0)}% em relação a ${compLabel(ant)}`; })(), ''),
      val('Vencidos', venc.length ? String(venc.length) : '—', venc.length ? venc.map((x) => x.titulo).slice(0, 2).join(' · ') : 'Nada vencido', venc.length ? 'red' : '')),
    cardFechamento(fechamentoDe(e, D.res, D)),
    await cardCruzamentos({ S, emp: e, comp: S.comp, abrir: irPara }),
    cartaoNotasFiscal({ S, emp: e, irMonit: async (id) => { await entrarDepto('monit', 'painel'); await abrirEmpresa(id, 'resumo'); } }),
    h('div', { class: 'two r' },
      h('div', { class: 'card' }, h('div', { class: 'ch2' }, h('h3', null, 'Pendências')), ...(meus.length ? meus.map((it) => listaItem(it, false)) : [h('div', { class: 'allok', style: { padding: '24px' } }, h('div', { class: 'big' }, '✓'), 'Nada pendente para este CNPJ.')])),
      h('div', { class: 'card' }, h('div', { class: 'ch2' }, h('h3', null, 'Atividades'), h('a', { class: 'so-pc', onclick: () => editarAtividade(null, e.id) }, '+ Adicionar')),
        ...(ocsEmp.length ? ocsEmp.map((o) => h('div', { class: 'aitem mini' + (o.feita ? ' done' : ''), 'data-pid': o.id }, h('button', { class: 'ck' + (o.feita ? ' ok' : ''), onclick: () => concluirItem(o) }, o.feita ? '✓' : ''),
          h('div', { class: 'ad' }, h('b', null, o.a.titulo), h('small', null, `vence ${fmtData(o.venc)}${o.feita?.feito_nome ? ' · feita por ' + o.feita.feito_nome : ''}${o.feita?.comentario ? ' · ' + o.feita.comentario : ''}`)), h('span', { class: 'pill ' + (o.feita ? 'green' : o.u.cor) }, o.feita ? 'Concluída' : o.u.nome))) : [h('div', { class: 'small muted', style: { padding: '10px 0' } }, 'Nenhuma atividade para este CNPJ nesta competência.')]))));
}
// compartilhar a empresa (dono) ou ver/sair (convidado)
async function compartilhar(e) {
  const lista = h('div', { class: 'mem' }, h('div', { class: 'spin', style: { margin: '10px auto' } }));
  const carregaMembros = async () => {
    const ms = await S.store.membros(e.id).catch(() => []);
    lista.replaceChildren(h('b', { style: { fontSize: '13px' } }, 'Com acesso'), ...ms.map((m) => h('div', { class: 'r' }, h('span', { class: 'avatar sm' }, iniciais(m.nome || m.email)),
      h('div', null, h('b', null, m.nome || m.email || 'Usuário'), h('small', null, m.desde ? ` · desde ${fmtData(String(m.desde).slice(0, 10))}` : ' · usuário')),
      !m.dono && !e.compartilhada ? h('a', { onclick: async () => { if (!(await confirmar({ titulo: 'Remover o acesso?', texto: `${m.nome || 'Esta pessoa'} deixa de ver esta empresa.`, ok: 'Remover', perigo: true }))) return; try { await S.store.removerMembro(e.id, m.user_id); await S.store.registrar(e.id, 'geral', 'Acesso removido', { texto: m.nome || m.email || '' }); carregaMembros(); } catch (err) { toast(err.message); } } }, 'Remover acesso') : null)));
  };
  if (e.compartilhada) {
    const escSel = h('select', { class: 'input' }, h('option', { value: '' }, 'Geral'), ...(S.escritorios || []).map((x) => h('option', { value: x.id, selected: x.id === e.meuEscritorio }, x.nome)));
    const fechar = abrirModal('Empresa compartilhada com você', [h('p', null, 'Vocês trabalham juntos nesta empresa. O histórico mostra quem fez cada coisa.'), lista,
      h('div', { class: 'field', style: { marginTop: '14px' } }, h('label', { class: 'lbl' }, 'Mostrar no escritório'), escSel)],
    [['Sair desta empresa', async () => { if (!(await confirmar({ titulo: 'Sair desta empresa?', texto: 'Você deixa de ver esta empresa. Para voltar, precisa de um novo código de quem compartilhou.', ok: 'Sair', perigo: true }))) return; await S.store.sairEmpresa(e.id); fechar(); await carregarEmpresas(); abrirEscritorio('painel'); }],
      ['Salvar', async () => { await S.store.salvarParticipacao(e.id, escSel.value || null); fechar(); await carregarEmpresas(); abrirEmpresa(e.id, 'resumo'); toast('Salvo.'); }, 'primary']]);
    void fechar; carregaMembros(); return;
  }
  const codBox = h('div', { class: 'code' }, h('b', null, '…'), h('span'));
  const gerar = async () => {
    codBox.replaceChildren(h('b', null, 'gerando…'));
    try {
      const c = await S.store.gerarCodigo(e.id);
      codBox.replaceChildren(h('b', { id: 'codigo-comp' }, c), h('button', { class: 'btn ghost sm', onclick: async () => { try { await navigator.clipboard.writeText(c); toast('Código copiado.'); } catch { toast('Copie o código manualmente.'); } } }, 'Copiar'));
      await S.store.registrar(e.id, 'geral', 'Código de compartilhamento gerado', { texto: 'válido por 24 horas' });
    } catch (err) { codBox.replaceChildren(h('span', { class: 'small', style: { color: 'var(--red)' } }, err.message)); }
  };
  abrirModal('Compartilhar empresa', [h('p', null, 'Envie este código para quem vai trabalhar com você nesta empresa. A pessoa abre ', h('b', null, 'Empresas › Entrar com código'), ' e passa a ver tudo desta empresa: faturas, classificações, regime especial, atividades e histórico.'),
    codBox, h('p', { class: 'small' }, 'Vale por 24 horas e uma vez só. Suas outras empresas continuam invisíveis.'), lista], [['Gerar novo código', gerar, 'primary']]);
  gerar(); carregaMembros();
}

async function telaMestre() {
  S.empresa = null;
  casca('escritorio'); crumb('Área Mestre');
  document.querySelectorAll('.nav a').forEach((a) => a.classList.remove('on'));
  const c = document.getElementById('content'); clear(c).appendChild(h('div', { class: 'spin', style: { margin: '40px auto' } }));
  const eu = S.store.demo ? 'demo' : (await S.real.sessao())?.user?.id;
  clear(c).appendChild(await viewMestre({ store: S.store, eu }));
}

function cardFechamento(f) {
  const marcarSem = async (m) => {
    if (!(await confirmar({ titulo: `${NOME_MOD[m]} sem movimento?`, texto: `Registra que não há ${NOME_MOD[m]} a fazer em ${compLonga(S.comp)}.`, ok: 'Sem movimento' }))) return;
    await S.store.salvarApuracao({ empresa_id: S.empresa.id, competencia: S.comp + '-01', modo: 'manual', status: 'concluida', dados: { modulo: m, semMovimento: true }, resultado: { semMovimento: true } });
    await S.store.registrar(S.empresa.id, m, 'Sem movimento na competência', { texto: compLonga(S.comp) }); desenhaView();
  };
  const travar = async (sim) => {
    if (sim && !f.completo && !(await confirmar({ titulo: 'Fechar mesmo com módulos pendentes?', texto: 'Ainda há módulos sem conclusão. Fechar trava importações e conclusões nesta competência.', ok: 'Fechar competência' }))) return;
    const travas = new Set(S.empresa.travas || []); if (sim) travas.add(S.comp); else travas.delete(S.comp);
    try {
      const salvo = await S.store.salvarEmpresa({ ...S.empresa, travas: [...travas].sort() });
      if (!('travas' in salvo) && sim) { toast('Execute o SQL da versão 1.5 (schema_v4.sql) no Supabase para fechar competências.'); return; }
      await S.store.registrar(S.empresa.id, 'geral', sim ? 'Competência fechada' : 'Competência reaberta', { texto: compLonga(S.comp) });
      await carregarEmpresas(); S.empresa = S.todasEmpresas.find((x) => x.id === S.empresa.id); toast(sim ? 'Competência fechada.' : 'Competência reaberta.'); desenhaView();
      if (sim && await confirmar({ titulo: 'Gerar o pacote de fechamento?', texto: `Um PDF único de ${compLonga(S.comp)} com o demonstrativo de cada módulo, para mandar ao cliente.`, ok: 'Gerar pacote', cancelar: 'Agora não' })) pacoteFechamento({ S, emp: S.empresa, comp: S.comp, itens: f.itens });
    } catch (e) { toast(e.message); }
  };
  return h('div', { class: 'card fech' },
    h('div', { class: 'fh' }, h('b', null, `Fechamento de ${compLabel(S.comp)}`),
      f.travada ? h('span', { class: 'pill green' }, '🔒 Fechada') : h('span', { class: 'pill ' + (f.completo ? 'green' : 'amber') }, f.completo ? 'Tudo concluído' : `${f.itens.filter((x) => x.ok).length} de ${f.itens.length}`)),
    h('div', { class: 'fl' }, ...f.itens.map((x) => h('div', { class: 'fi ' + (x.ok ? 'ok' : '') },
      h('span', { class: 'fck' }, x.ok ? '✓' : ''), h('a', { class: 'fnome', onclick: () => x.mod !== 'atividades' && irPara(x.viaPc ? 'piscofins' : x.mod) }, x.nome, x.semMov ? h('span', { class: 'small muted' }, ' · sem movimento') : x.viaPc ? h('span', { class: 'small green-t' }, ' · gerado pelo PIS e COFINS') : x.andamento ? h('span', { class: 'small amber-t' }, ' · em andamento') : x.ok ? h('span', { class: 'small green-t' }, ' · concluído') : null, x.extra ? h('span', { class: 'small muted' }, ' · ' + x.extra) : null),
      !x.ok && !x.andamento && !f.travada && x.mod !== 'atividades' ? h('a', { class: 'small so-pc mutelink', title: 'Registrar que não há nada a fazer neste módulo', onclick: () => marcarSem(x.mod) }, 'marcar sem movimento') : null))),
    h('div', { class: 'so-pc fbtns' }, h('button', { class: 'btn ghost sm', id: 'btn-pacote', onclick: () => pacoteFechamento({ S, emp: S.empresa, comp: S.comp, itens: f.itens }) }, icon('doc', 14), 'Pacote de fechamento'), f.travada ? h('button', { class: 'btn ghost sm', id: 'btn-destravar', onclick: () => travar(false) }, 'Destravar') : h('button', { class: 'btn ' + (f.completo ? 'primary' : 'ghost') + ' sm', id: 'btn-fechar', onclick: () => travar(true) }, 'Fechar competência')));
}

const viewFronteira = () => telaFronteira({ S, abrir: (id, view) => abrirEmpresa(id, view) });
const viewSped = () => telaSped({ S, abrir: (id, view) => abrirEmpresa(id, view), cabecalho });
const viewNfse = () => telaNfse({ S, abrir: (id, view) => abrirEmpresa(id, view), cabecalho: (t, sb, ac = []) => cabecalho(t, sb, [seletorComp(desenhaView), ...ac]) });
const viewAuditoria = () => telaAuditoria({ S, abrir: (id, view) => abrirEmpresa(id, view), cabecalho, seletorComp: () => seletorComp(desenhaView) });
const viewContrib = () => telaContrib({ S, abrir: (id, view) => abrirEmpresa(id, view), cabecalho });

async function viewHistorico() {
  const [regs, ms] = await Promise.all([S.store.historico(S.empresa.id), S.store.membros(S.empresa.id).catch(() => [])]);
  const quem = (id) => ms.find((m) => m.user_id === id)?.nome || (id === S.eu || !id ? S.perfil?.nome : 'Outro usuário') || '';
  const nomeMod = { fronteira: 'Fronteira', sped: 'SPED Fiscal', contrib: 'SPED Contribuições', auditoria: 'Auditoria', nfse: 'NFS-e', geral: 'Geral' };
  let filtro = 'todos';
  const corpo = h('div');
  const seg = h('div', { class: 'seg' });
  const desenha = () => {
    seg.replaceChildren(...[['todos', 'Todos'], ['fronteira', 'Fronteira'], ['sped', 'SPED Fiscal'], ['contrib', 'Contribuições'], ['auditoria', 'Auditoria'], ['nfse', 'NFS-e'], ['geral', 'Geral']].map(([k, r]) =>
      h('button', { class: filtro === k ? 'on' : '', onclick: () => { filtro = k; desenha(); } }, r)));
    const lst = regs.filter((r) => filtro === 'todos' || r.modulo === filtro);
    const IC = { fronteira: 'front', sped: 'sped', contrib: 'contrib', nfse: 'nfse', auditoria: 'audit', geral: 'grid' };
    const porDia = new Map(); for (const r of lst) { const d = String(r.criado_em).slice(0, 10); if (!porDia.has(d)) porDia.set(d, []); porDia.get(d).push(r); }
    corpo.replaceChildren(lst.length
      ? h('div', { class: 'htl' }, ...[...porDia.entries()].map(([d, rs], i) => h('div', { class: 'htd', style: { animationDelay: Math.min(i, 10) * 40 + 'ms' } }, h('div', { class: 'htdia' }, fmtData(d)),
        ...rs.map((r) => h('div', { class: 'hti' }, h('span', { class: 'htic' }, icon(IC[r.modulo] || 'grid', 15)), h('div', { class: 'htt' }, h('b', null, r.acao), r.detalhe?.texto ? h('small', null, r.detalhe.texto) : null),
          h('div', { class: 'htq' }, h('span', { class: 'pill' }, nomeMod[r.modulo] || r.modulo), h('small', null, `${quem(r.owner)} · ${new Date(r.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`)))))))
      : h('div', { class: 'vazio2' }, icon('hist', 28), h('b', null, 'Nenhum registro neste filtro.'), h('p', null, 'Tudo o que for feito nos módulos aparece aqui, com quem fez e quando.')));
  };
  desenha();
  return h('div', null,
    h('div', { class: 'head' }, h('div', null, h('h1', null, 'Histórico de decisões'), h('div', { class: 'sub' }, S.empresa.compartilhada || ms.length > 1 ? 'Todos com acesso a esta empresa veem este histórico. Os registros não podem ser alterados nem apagados.' : 'Só você vê este histórico. Os registros não podem ser alterados nem apagados.')), seg),
    corpo);
}

async function viewConfig() {
  const regimes = await S.store.regimes([S.empresa.id]).catch(() => []);
  const form = formEmpresa({ store: S.store, depto: S.depto, empresas: S.todasEmpresas, empresa: S.empresa, regimes, abrirRegime: () => irPara('regime'), escritorios: S.empresa.compartilhada ? [] : S.escritorios,
    aoSalvar: async (e) => { limparCacheFiscal(); await carregarEmpresas(); abrirEmpresa(e.id, 'config'); },
    aoExcluir: S.empresa.compartilhada ? null : async () => { await carregarEmpresas(); await abrirEscritorio('empresas'); } });
  return h('div', null, form, await cardRegras());
}
const NOME_CLASSE = { revenda: 'Revenda', insumo: 'Insumo', embalagem: 'Embalagem', uso: 'Uso e consumo', ativo: 'Imobilizado', fora: 'Não entra' };
async function cardRegras() {
  const box = h('div', { class: 'card', style: { marginTop: '18px', maxWidth: '860px' } });
  let lista = [];
  try { lista = await S.store.aprendidos([S.empresa.id]); } catch { return box; }
  const desenha = () => {
    const regras = lista.filter((a) => a.chave.startsWith('regra:'));
    const produtos = lista.filter((a) => !a.chave.startsWith('regra:') && a.chave.includes('|d:'));
    box.replaceChildren(...[h('h3', null, 'Classificação do Fronteira'),
      h('div', { class: 'small muted', style: { margin: '-6px 0 14px' } }, `${produtos.length} ${produtos.length === 1 ? 'produto lembrado' : 'produtos lembrados'} para sugerir nas próximas importações. Matriz e filiais (mesma raiz de CNPJ) usam a mesma memória.`),
      regras.length ? h('div', { class: 'glist' }, ...regras.map((r) => h('div', { class: 'gl' },
        h('div', null, h('b', null, r.chave.startsWith('regra:ncm:') ? `NCM ${r.chave.slice(10)}` : (r.descricao || '').replace(/^Regra: fornecedor /, 'Fornecedor ') || r.chave.slice(11)),
          h('div', { class: 'small muted' }, 'Sempre sugerir: ' + (NOME_CLASSE[r.classificacao] || r.classificacao))),
        h('button', { class: 'btn ghost xs', onclick: async () => { await S.store.excluirAprendido(r.id); lista = lista.filter((x) => x !== r); desenha(); toast('Regra apagada.'); } }, 'Apagar'))))
        : h('div', { class: 'small muted' }, 'Nenhuma regra ainda. No Fronteira, use “Por NCM” ou “Por fornecedor” e marque “virar regra”.'),
      produtos.length ? h('div', { class: 'acts-end', style: { marginTop: '12px' } }, h('button', { class: 'btn ghost sm', onclick: async () => {
        if (!(await confirmar({ titulo: 'Esquecer os produtos lembrados?', texto: `As ${produtos.length} classificações memorizadas desta empresa deixam de ser sugeridas. As regras continuam.`, ok: 'Esquecer', perigo: true }))) return;
        for (const p of lista.filter((a) => !a.chave.startsWith('regra:'))) await S.store.excluirAprendido(p.id);
        lista = lista.filter((a) => a.chave.startsWith('regra:')); desenha(); toast('Memória de produtos apagada.');
      } }, 'Esquecer produtos lembrados')) : null].filter(Boolean));
  };
  desenha(); return box;
}

// ============================== BUSCA (Ctrl+K) ==============================
const normB = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function abrirBusca() {
  if (!S.store || document.querySelector('.cmdk')) return;
  const inp = h('input', { placeholder: 'Empresa, CNPJ, módulo, regra, produto ou ação…', 'aria-label': 'Buscar' });
  if (S.empresa) S.store.precos(S.empresa.id).then((l) => { S.buscaProdutos = agruparPrecos(l).slice(0, 300); }).catch(() => {});
  const res = h('div', { class: 'res' });
  let sel = 0, itens = [];
  const fechar = () => { ov.remove(); };
  const todos = () => {
    const l = [];
    for (const e of (S.todasEmpresas || [])) l.push({ t: e.razao, s: [e.estabelecimento, fmtCNPJ(e.cnpj)].filter(Boolean).join(' · '), k: 'Empresa', chave: e.razao + ' ' + e.cnpj + ' ' + (e.estabelecimento || ''), ir: () => abrirEmpresa(e.id) });
    for (const r of REGRAS) l.push({ t: r.titulo, s: `${r.tributo} · ${r.base}`, k: 'Regra', chave: r.titulo + ' ' + r.base + ' ' + r.texto, ir: () => abrirEscritorio('biblioteca') });
    for (const p of (S.buscaProdutos || [])) l.push({ t: p.nome, s: `${p.fornecedor} · ${fmtMoeda(p.ultimo)}`, k: 'Produto', chave: p.nome + ' ' + p.fornecedor + ' ' + (p.ncm || ''), ir: async () => { S.depto = 'compras'; aplicarTema('compras'); await abrirEmpresa(S.empresa.id, 'precos'); } });
    if (S.empresa) for (const v of ['resumo', 'fronteira', 'sped', 'contrib', 'auditoria', 'nfse', 'config', 'regime', 'historico']) l.push({ t: VIEWS[v].nome, s: S.empresa.razao, k: 'Módulo', chave: VIEWS[v].nome, ir: () => irPara(v) });
    for (const [v, d] of Object.entries(NAV_ESC)) l.push({ t: d.nome, s: 'Escritório ' + nomeEscritorio(), k: 'Escritório', chave: d.nome + ' painel inicio', ir: () => abrirEscritorio(v) });
    l.push({ t: 'Adicionar atividade', s: 'Lembrete que se repete', k: 'Ação', chave: 'adicionar atividade lembrete tarefa', ir: () => editarAtividade(null) });
    l.push({ t: 'Entrar com código', s: 'Empresa compartilhada por outro usuário', k: 'Ação', chave: 'entrar codigo compartilhar', ir: () => entrarComCodigo() });
    l.push({ t: 'Gerar relatório', s: 'PDF por período, empresa e módulo', k: 'Ação', chave: 'gerar relatorio pdf', ir: () => abrirRelatorio({ S }) });
    l.push({ t: 'Cadastrar empresa', s: 'Nova empresa', k: 'Ação', chave: 'cadastrar nova empresa', ir: () => novaEmpresa() });
    l.push({ t: 'Falar com o suporte', s: 'Dúvidas e sugestões', k: 'Ação', chave: 'suporte ajuda', ir: () => abrirSuporte(S.store, contextoAtual()) });
    return l;
  };
  const desenha = () => {
    const q = normB(inp.value.trim()); const qd = q.replace(/\D/g, '');
    itens = todos().filter((x) => !q || normB(x.chave).includes(q) || (qd.length >= 3 && x.chave.includes(qd))).slice(0, 9);
    sel = Math.min(sel, Math.max(0, itens.length - 1));
    res.replaceChildren(...(itens.length ? itens.map((x, i) => h('div', { class: i === sel ? 'on' : '', onmouseenter: () => { sel = i; desenha(); }, onclick: () => { fechar(); x.ir(); } },
      h('span', { class: 'tag' }, x.k), h('div', { style: { minWidth: 0 } }, h('b', null, x.t), h('div', { class: 'small muted pn' }, x.s)))) : [h('div', { class: 'small muted', style: { padding: '16px 20px' } }, 'Nada encontrado.')]));
  };
  inp.addEventListener('input', () => { sel = 0; desenha(); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(itens.length - 1, sel + 1); desenha(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); desenha(); e.preventDefault(); }
    else if (e.key === 'Enter' && itens[sel]) { fechar(); itens[sel].ir(); }
    else if (e.key === 'Escape') fechar();
  });
  const ov = h('div', { class: 'overlay top', onclick: (e) => { if (e.target === ov) fechar(); } }, h('div', { class: 'modal cmdk', role: 'dialog' }, h('div', { class: 'q' }, icon('search', 18), inp), res));
  document.body.appendChild(ov); desenha(); inp.focus();
}
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); abrirBusca(); } });

// ============================== SAIR POR INATIVIDADE ==============================
const celularOuApp = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || matchMedia('(pointer: coarse)').matches; } catch { return false; } };
const LIMITE_INATIVO = 30 * 60 * 1000;
let ultimoUso = Date.now();
['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { ultimoUso = Date.now(); }, { passive: true, capture: true }));
setInterval(async () => {
  if (!S.store || S.store.demo || Date.now() - ultimoUso < LIMITE_INATIVO) return;
  // 1.31: no celular (e no app instalado) fica sempre conectado: o aparelho já tem a trava dele, e sair desligava as notificações
  if (celularOuApp()) return;
  ultimoUso = Date.now();
  try { sessionStorage.removeItem('apura.demo'); } catch { /* */ }
  S.store = null; aplicarFaixaDemo(); document.querySelectorAll('.overlay').forEach((o) => o.remove());
  try { await S.real.sair(); } catch { /* */ }
  telaLogin({ info: 'Você saiu por inatividade (30 minutos sem uso). Entre de novo para continuar.' });
}, 30000);

// ============================== CELULAR: só consulta ==============================
function modoCelular() { document.body.classList.toggle('celular', innerWidth < 760); }
addEventListener('resize', modoCelular); modoCelular();

iniciarMovimento();
iniciar();
// só nos testes automáticos de tela (não existe no uso normal)
if (window.__teste) window.__apura = { S, abrirEscritorio, abrirEmpresa, entrarDepto };
export { S };
