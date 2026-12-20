// apura. — Área do Cliente (etapa 1): marca do escritório, acessos dos clientes e o app do cliente (celular)
import { h, icon, iniciais, fmtCNPJ, toast, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { SUPABASE_URL } from '../config.js';

export const PALETAS = {
  azul: { nome: 'Azul apuraweb', topo: '#14213D', destaque: '#1E5AB8' },
  preto: { nome: 'Preto e cinza', topo: '#141414', destaque: '#5E5E5E' },
  amarelo: { nome: 'Cinza e amarelo', topo: '#3D3D42', destaque: '#D99A00' },
};
const pal = (k) => PALETAS[k] || PALETAS.azul;
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;

// ------------------------------------------------------------------ app do cliente (o mesmo desenho na prévia e no celular)
// dados: { pagar: [], enviar: [], recebidos: [], comunicados: [] } — na etapa 1 o escritório ainda não envia nada
export function appCliente({ marca, escritorio, empresas, empresaId, nome, dados = null, preview = false, aoTrocar, aoSair, instalar }) {
  const P = pal(marca?.paleta);
  const emp = empresas.find((e) => e.id === empresaId) || empresas[0] || null;
  const D = dados || { pagar: [], enviar: [], recebidos: [], comunicados: [], mensagens: 0 };
  let aba = 'inicio';
  const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const aberto = D.pagar.filter((g) => g.status !== 'pago');
  const hoje = new Date().toISOString().slice(0, 10);
  const em7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const soma = (l) => l.reduce((t, g) => t + (Number(g.valor) || 0), 0);
  const vazio = (t) => h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, t));
  const folha = (titulo, ic, corpo) => {
    const ov = h('div', { class: 'ca-folha', role: 'dialog', 'aria-label': titulo },
      h('div', { class: 'ca-fcab' }, h('b', null, icon(ic, 18), ' ', titulo), h('button', { class: 'ca-x', type: 'button', 'aria-label': 'Fechar', onclick: () => ov.remove() }, '×')),
      h('div', { class: 'ca-fcorpo' }, corpo));
    corpoApp.appendChild(ov);
  };
  const listaGuias = (l) => (l.length ? h('div', null, ...l.map((g) => h('div', { class: 'ca-card ca-guia' },
    h('div', { class: 'ca-gl' }, h('b', null, g.nome), h('span', { class: 'ca-pill ' + (g.status === 'pago' ? 'ok' : 'ab') }, g.status === 'pago' ? 'Pago' : 'Em aberto')),
    h('div', { class: 'ca-gl ca-mut' }, h('span', null, `Venc. ${g.venc.split('-').reverse().join('/')} · Comp. ${g.comp}`), h('b', { class: 'ca-val' }, brl(g.valor))),
    g.hist ? h('div', { class: 'ca-hist' }, ...g.hist.map((x) => h('span', null, '✓ ', x))) : null)))
    : vazio('Nenhuma guia por aqui ainda.'));
  const atalho = (k, ic, t, n, abrir) => h('button', { class: 'ca-at', type: 'button', id: 'ca-' + k, onclick: abrir }, h('span', { class: 'ca-ati' }, icon(ic, 20)), n ? h('span', { class: 'ca-n' }, String(n)) : h('span', { class: 'ca-n z' }, '0'), h('span', null, t));
  const linha = (k, ic, t, n, abrir) => h('button', { class: 'ca-li', type: 'button', id: 'ca-' + k, onclick: abrir }, icon(ic, 20), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null, h('span', { class: 'ca-seta' }, '›'));
  const abrirPagar = () => folha('A pagar', 'pagar', listaGuias(D.pagar));
  const abrirEnviar = () => folha('A enviar', 'enviar', D.enviar.length ? h('div', null, ...D.enviar.map((x) => h('div', { class: 'ca-card' }, h('b', null, x.nome), h('div', { class: 'ca-mut' }, `Prazo ${x.prazo}`)))) : vazio('Seu escritório não pediu nenhum documento.'));
  const abrirReceb = () => folha('Recebidos', 'caixa', D.recebidos.length ? h('div', null, ...D.recebidos.map((x) => h('div', { class: 'ca-card' }, h('b', null, x.nome), h('div', { class: 'ca-mut' }, x.data)))) : vazio('Nenhuma declaração ou recibo recebido ainda.'));
  const abrirMsg = () => folha('Mensagens', 'msg', vazio('Nenhuma mensagem ainda.'));
  const abrirArq = () => folha('Arquivo permanente', 'arquivo', vazio('Os documentos da empresa (contrato social, alvarás, certidões) aparecem aqui.'));
  const abrirParc = () => folha('Parcelamentos', 'parcela', vazio('Nenhum parcelamento cadastrado.'));
  const corpoApp = h('div', { class: 'ca-corpo' });
  const navInf = h('div', { class: 'ca-nav' });
  const desenha = () => {
    const ini = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-card ca-total' }, h('small', { class: 'ca-mut' }, 'Pagamentos em aberto'), h('strong', { id: 'ca-aberto' }, brl(soma(aberto))),
        h('div', { class: 'ca-tres' },
          h('div', null, h('small', { class: 'ca-mut' }, 'Próximos 7 dias'), h('b', null, brl(soma(aberto.filter((g) => g.venc > hoje && g.venc <= em7))).replace('R$ ', ''))),
          h('div', null, h('small', { class: 'ca-mut' }, 'Hoje'), h('b', null, brl(soma(aberto.filter((g) => g.venc === hoje))).replace('R$ ', ''))),
          h('div', null, h('small', { class: 'ca-mut' }, 'Vencido'), h('b', { class: 'ca-venc' }, brl(soma(aberto.filter((g) => g.venc < hoje))).replace('R$ ', ''))))),
      h('div', { class: 'ca-ats' }, atalho('pagar', 'pagar', 'A pagar', aberto.length, abrirPagar), atalho('enviar', 'enviar', 'A enviar', D.enviar.length, abrirEnviar), atalho('recebidos', 'caixa', 'Recebidos', D.recebidos.filter((x) => !x.visto).length, abrirReceb)),
      h('div', { class: 'ca-sec' }, 'Comunicados'),
      D.comunicados.length ? h('div', { class: 'ca-com' }, ...D.comunicados.map((c) => h('div', { class: 'ca-card' }, icon('msg', 16), h('b', null, c.titulo), h('small', { class: 'ca-mut' }, c.data)))) : h('div', { class: 'ca-card ca-mut ca-semcom' }, 'Nenhum comunicado do escritório.'),
      h('div', { class: 'ca-lista' }, linha('mensagens', 'msg', 'Mensagens', D.mensagens, abrirMsg), linha('arquivo', 'arquivo', 'Arquivo permanente', 0, abrirArq), linha('parcelamentos', 'parcela', 'Parcelamentos', 0, abrirParc)));
    const menu = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-sec' }, 'Meu contador'),
      h('div', { class: 'ca-lista' }, linha('m-pagar', 'pagar', 'A pagar', 0, abrirPagar), linha('m-enviar', 'enviar', 'A enviar', 0, abrirEnviar), linha('m-receb', 'caixa', 'Recebidos', 0, abrirReceb), linha('m-msg', 'msg', 'Mensagens', 0, abrirMsg), linha('m-arq', 'arquivo', 'Arquivo permanente', 0, abrirArq), linha('m-parc', 'parcela', 'Parcelamentos', 0, abrirParc)),
      h('div', { class: 'ca-sec' }, 'Meu usuário'),
      h('div', { class: 'ca-lista' },
        h('div', { class: 'ca-li ca-eu' }, h('span', { class: 'ca-av' }, iniciais(nome)), h('span', null, h('b', null, nome || ''), h('small', { class: 'ca-mut' }, escritorio || ''))),
        instalar ? linha('instalar', 'celular', 'Instalar no celular', 0, instalar) : null,
        aoSair ? linha('sair', 'sair', 'Sair', 0, aoSair) : null));
    corpoApp.replaceChildren(aba === 'inicio' ? ini : menu);
    navInf.replaceChildren(...[['inicio', 'conf', 'Contador'], ['menu', 'grid', 'Menu']].map(([k, ic, t]) => h('button', { type: 'button', class: aba === k ? 'on' : '', id: 'ca-aba-' + k, onclick: () => { aba = k; desenha(); } }, icon(ic, 18), h('span', null, t))));
  };
  desenha();
  const topo = h('header', { class: 'ca-topo' },
    h('div', { class: 'ca-marca' }, marca?.logo ? h('img', { class: 'ca-logo', src: marca.logo, alt: escritorio || 'Logo do escritório' }) : h('span', { class: 'ca-mono' }, iniciais(escritorio)), h('b', null, escritorio || 'Seu escritório')),
    emp ? h('button', { class: 'ca-emp', type: 'button', id: 'ca-emp', onclick: () => { if (empresas.length > 1 && aoTrocar) aoTrocar(); } },
      h('span', null, h('b', null, nomeEmp(emp)), h('small', null, fmtCNPJ(emp.cnpj))), empresas.length > 1 ? h('span', { class: 'ca-troca' }, '⇅') : null) : null);
  const app = h('div', { class: 'ca-app' + (preview ? ' preview' : '') }, topo, corpoApp, navInf, h('div', { class: 'ca-by' }, 'by ', h('b', null, 'apuraweb')));
  app.style.setProperty('--ca-topo', P.topo); app.style.setProperty('--ca-dest', P.destaque);
  return app;
}

// ------------------------------------------------------------------ o cliente logado (tela inteira, celular primeiro)
export function telaClienteApp({ root, acessos, sair }) {
  let ai = 0; let ei = 0;
  try { const g = JSON.parse(localStorage.getItem('apura.cli.sel') || 'null'); if (g) { ai = Math.min(g.a || 0, acessos.length - 1); ei = g.e || 0; } } catch { /* */ }
  // instalável: manifesto e ícone só na área do cliente
  if (!document.querySelector('link[rel=manifest]')) {
    document.head.append(h('link', { rel: 'manifest', href: '/cliente.webmanifest' }), h('link', { rel: 'apple-touch-icon', href: '/assets/apple-touch-icon.png' }),
      h('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }), h('meta', { name: 'apple-mobile-web-app-title', content: 'Meu contador' }));
  }
  let pedido = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e; });
  const instalar = async () => {
    if (pedido) { pedido.prompt(); try { await pedido.userChoice; } catch { /* */ } pedido = null; return; }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    abrirModal('Instalar no celular', [h('div', { class: 'ca-inst' },
      h('p', null, ios ? 'No iPhone, abra este endereço no Safari, toque em Compartilhar (o quadrado com a seta) e depois em “Adicionar à Tela de Início”.' : 'No Android, abra o menu do Chrome (os três pontinhos) e toque em “Instalar app” ou “Adicionar à tela inicial”.'),
      h('p', { class: 'small muted' }, 'O ícone fica na tela do celular e abre direto na sua área do cliente.'))]);
  };
  const desenha = () => {
    const a = acessos[ai]; if (ei >= a.empresas.length) ei = 0;
    const P = pal(a.paleta);
    let meta = document.querySelector('meta[name=theme-color]'); if (!meta) { meta = h('meta', { name: 'theme-color' }); document.head.appendChild(meta); } meta.setAttribute('content', P.topo);
    document.body.className = 'cliente';
    root.replaceChildren(h('div', { class: 'ca-tela' }, appCliente({ marca: { logo: a.logo, paleta: a.paleta }, escritorio: a.escritorio, empresas: a.empresas, empresaId: a.empresas[ei]?.id, nome: a.nome, aoSair: sair, instalar,
      aoTrocar: () => trocar() })));
  };
  const trocar = () => {
    const ops = acessos.flatMap((a, x) => a.empresas.map((e, y) => [x, y, a, e]));
    const fechar = abrirModal('Escolher a empresa', [h('div', { class: 'ca-escolha' }, ...ops.map(([x, y, a, e]) => h('button', { type: 'button', class: 'ca-op' + (x === ai && y === ei ? ' on' : ''), onclick: () => { ai = x; ei = y; try { localStorage.setItem('apura.cli.sel', JSON.stringify({ a: ai, e: ei })); } catch { /* */ } fechar(); desenha(); } },
      h('b', null, nomeEmp(e)), h('small', null, `${fmtCNPJ(e.cnpj)}${acessos.length > 1 ? ' · ' + a.escritorio : ''}`))))]);
  };
  desenha();
}

// ------------------------------------------------------------------ escritório: telas do departamento Área do Cliente
function precisaEscritorio(S, cabecalho, titulo) {
  if (S.escritorio) return null;
  return h('div', null, cabecalho(titulo, 'Área do Cliente'),
    h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório'), h('p', null, 'A marca e os acessos dos clientes são de cada escritório. Escolha o escritório no topo do menu ao lado.')));
}
const prontoPrevia = { pagar: [{ nome: 'DAS · Simples Nacional', venc: '2026-12-22', comp: '11/2026', valor: 544.5, status: 'aberto', hist: ['Enviado 15/12', 'Visto 16/12'] }, { nome: 'Honorário mensal', venc: '2026-12-10', comp: '11/2026', valor: 740, status: 'pago', hist: ['Enviado', 'Visto', 'Comprovante'] }],
  enviar: [{ nome: 'Extrato bancário de novembro', prazo: '05/01/2027' }], recebidos: [{ nome: 'PGDAS · Recibo de entrega', data: '07/12/2026' }, { nome: 'DCTFWeb · Recibo de entrega', data: '07/12/2026', visto: true }],
  comunicados: [{ titulo: 'Recesso de fim de ano', data: '18/12/2026' }], mensagens: 2 };

export async function viewCliInicio({ S, cabecalho, irEsc }) {
  const sem = precisaEscritorio(S, cabecalho, 'Área do Cliente'); if (sem) return sem;
  const [marca, acessos] = await Promise.all([S.store.clienteMarca(S.escritorio), S.store.clienteAcessos(S.escritorio)]);
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio);
  const ativos = acessos.filter((a) => a.ativo !== false);
  const passo = (ok, t, sub, k) => h('button', { type: 'button', class: 'cli-passo' + (ok ? ' ok' : ''), onclick: () => irEsc(k) }, h('span', { class: 'cli-ck' }, ok ? '✓' : ''), h('span', null, h('b', null, t), h('small', null, sub)), h('span', { class: 'cli-ir' }, '→'));
  return h('div', null,
    cabecalho('Área do Cliente', `O app do escritório ${esc?.nome || ''} para os seus clientes · guias, comunicados e documentos pelo celular`),
    h('div', { class: 'cli-grid' },
      h('div', null,
        h('div', { class: 'card cli-card' }, h('h3', null, 'Para começar'),
          passo(!!marca.logo, 'Marca do escritório', marca.logo ? `Logo enviada · paleta ${pal(marca.paleta).nome}` : 'Envie a logo e escolha as cores', 'cli_marca'),
          passo(ativos.length > 0, 'Acessos dos clientes', ativos.length ? `${ativos.length} acesso${ativos.length > 1 ? 's' : ''} · ${ativos.filter((a) => a.vinculado).length} já entraram` : 'Cadastre quem vai entrar e quais empresas vê', 'cli_acessos')),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Como o cliente entra'),
          h('ol', { class: 'cli-ol' },
            h('li', null, 'Você cadastra o acesso com o e-mail do cliente e as empresas que ele vê.'),
            h('li', null, 'O cliente recebe o convite por e-mail, cria a senha e entra em ', h('b', null, 'apuraweb.com.br/cliente'), '.'),
            h('li', null, 'No celular, ele instala pelo navegador: o ícone fica na tela inicial.'))),
        h('div', { class: 'msg info slim' }, h('b', null, 'Próximas etapas. '), 'Guias e honorários em “A pagar” com o histórico (enviado, recebido, visto), comunicados, mensagens, solicitações, recebidos, arquivo permanente e parcelamentos.')),
      h('div', { class: 'cli-prev' }, h('small', { class: 'muted' }, 'Prévia do app do cliente · dados de exemplo'),
        h('div', { class: 'cli-cel' }, appCliente({ marca, escritorio: esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true })))));
}

export async function viewCliMarca({ S, cabecalho, irEsc }) {
  const sem = precisaEscritorio(S, cabecalho, 'Marca do escritório'); if (sem) return sem;
  const atual = await S.store.clienteMarca(S.escritorio);
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio);
  const st = { logo: atual.logo || '', paleta: atual.paleta || 'azul' };
  const prev = h('div', { class: 'cli-cel' });
  const opcoes = h('div', { class: 'cli-pals' });
  const fotoBox = h('div');
  const err = h('div', { class: 'small', style: { color: '#B42318', minHeight: '16px' } });
  const desenha = () => {
    prev.replaceChildren(appCliente({ marca: st, escritorio: esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true }));
    opcoes.replaceChildren(...Object.entries(PALETAS).map(([k, p]) => h('button', { type: 'button', class: 'cli-pal' + (st.paleta === k ? ' on' : ''), id: 'pal-' + k, onclick: () => { st.paleta = k; desenha(); } },
      h('span', { class: 'cli-sw' }, h('i', { style: { background: p.topo } }), h('i', { style: { background: p.destaque } })), h('span', null, p.nome), st.paleta === k ? h('span', { class: 'cli-okp' }, '✓') : null)));
    fotoBox.replaceChildren(h('div', { class: 'cli-logo' },
      st.logo ? h('img', { src: st.logo, alt: 'Logo do escritório' }) : h('span', { class: 'cli-semlogo' }, iniciais(esc?.nome)),
      h('div', null, h('b', null, st.logo ? 'Logo do escritório' : 'Nenhuma logo enviada'), h('small', { class: 'muted' }, 'PNG, JPG ou WebP. Ela é reduzida para caber no topo do app.'),
        h('div', { class: 'cli-lacts' }, h('label', { class: 'btn ghost sm', for: 'cli-logo-in' }, st.logo ? 'Trocar logo' : 'Enviar logo'), st.logo ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { st.logo = ''; desenha(); } }, 'Tirar logo') : null))));
  };
  const input = h('input', { type: 'file', id: 'cli-logo-in', accept: 'image/png,image/jpeg,image/webp', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; err.textContent = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { err.textContent = 'A imagem passa de 5 MB. Envie uma menor.'; return; }
    try { st.logo = await reduzirLogo(f); desenha(); } catch { err.textContent = 'Não consegui ler essa imagem. Envie um PNG ou JPG.'; }
  } });
  desenha();
  const salvar = async (b) => { b.disabled = true; try { await S.store.salvarClienteMarca(S.escritorio, st.logo, st.paleta); toast('Marca salva. O app dos clientes já mostra a nova marca.'); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
  const bSalvar = h('button', { class: 'btn primary', id: 'cli-marca-salvar', onclick: () => salvar(bSalvar) }, 'Salvar marca');
  return h('div', null,
    cabecalho('Marca do escritório', 'O que o cliente vê no topo do app. O desenho do app é o mesmo para todos.', [bSalvar]),
    h('div', { class: 'cli-grid' },
      h('div', null,
        h('div', { class: 'card cli-card' }, h('h3', null, 'Logo'), fotoBox, input, err),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Paleta de cores'), opcoes),
        h('div', { class: 'small muted' }, 'No rodapé do app aparece sempre “by apuraweb”, pequeno.')),
      h('div', { class: 'cli-prev' }, h('small', { class: 'muted' }, 'Prévia · dados de exemplo'), prev)));
}
// logo reduzida no navegador (no máximo 360 × 120), guardada como PNG
function reduzirLogo(f) {
  return new Promise((ok, falha) => {
    const rd = new FileReader();
    rd.onerror = () => falha(new Error('imagem'));
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 360 / img.width, 120 / img.height);
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/png'));
      };
      img.onerror = () => falha(new Error('imagem'));
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
  });
}

export async function viewCliAcessos({ S, cabecalho, irEsc, recarregar }) {
  const sem = precisaEscritorio(S, cabecalho, 'Acessos dos clientes'); if (sem) return sem;
  const acessos = await S.store.clienteAcessos(S.escritorio);
  const emps = (S.todasEmpresas || []).filter((e) => (e.meuEscritorio || null) === S.escritorio).sort((a, b) => a.razao.localeCompare(b.razao) || String(a.cnpj).localeCompare(String(b.cnpj)));
  const porId = Object.fromEntries(emps.map((e) => [e.id, e]));
  const novo = h('button', { class: 'btn primary', id: 'cli-novo', onclick: () => formAcesso({ S, emps, depois: recarregar }) }, '+ Novo acesso');
  const lista = acessos.length ? h('div', { class: 'card cli-tab' }, h('table', { class: 'tbl' },
    h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', null, 'Empresas que vê'), h('th', null, 'Situação'), h('th', null, ''))),
    h('tbody', null, ...acessos.map((a) => {
      const es = a.empresas.map((id) => porId[id]).filter(Boolean);
      return h('tr', { class: 'cli-lin' },
        h('td', null, h('b', null, a.nome), h('div', { class: 'small muted' }, a.email)),
        h('td', null, es.length ? `${nomeEmp(es[0])}${es.length > 1 ? ` + ${es.length - 1}` : ''}` : h('span', { class: 'muted' }, '—')),
        h('td', null, a.ativo === false ? h('span', { class: 'chip' }, 'Pausado') : a.vinculado ? h('span', { class: 'chip ok' }, 'Já entrou') : h('span', { class: 'chip warn' }, 'Convite pendente')),
        h('td', { class: 'r' }, h('button', { class: 'btn ghost sm', onclick: () => formAcesso({ S, emps, a, depois: recarregar }) }, 'Alterar'),
          a.vinculado ? null : h('button', { class: 'btn ghost sm', onclick: () => passoConvite({ S, a }) }, 'Convite')));
    }))))
    : h('div', { class: 'vazio2' }, icon('users', 26), h('b', null, 'Nenhum acesso ainda'), h('p', null, 'Cadastre o primeiro cliente: o nome, o e-mail e quais empresas do escritório ele vê.'));
  return h('div', null, cabecalho('Acessos dos clientes', 'Quem entra na área do cliente e quais empresas cada um vê', [novo]), lista,
    h('div', { class: 'small muted', style: { marginTop: '12px' } }, 'O cliente vê só as empresas marcadas para ele. Quem cria e altera acessos: o dono do escritório e quem pode convidar pessoas.'));
}
function formAcesso({ S, emps, a = null, depois }) {
  const st = { id: a?.id || null, nome: a?.nome || '', email: a?.email || '', empresas: new Set(a?.empresas || []), ativo: a ? a.ativo !== false : true };
  let q = '';
  const err = h('div', { class: 'small', id: 'cli-err', style: { color: '#B42318', minHeight: '16px' } });
  const box = h('div', { class: 'cli-emps' });
  const cont = h('small', { class: 'muted' });
  const desenhaEmps = () => {
    const l = emps.filter((e) => !q || nomeEmp(e).toLowerCase().includes(q) || String(e.cnpj).includes(q.replace(/\D/g, '') || '#'));
    box.replaceChildren(...l.map((e) => h('label', { class: 'cli-emp' }, h('input', { type: 'checkbox', checked: st.empresas.has(e.id), onchange: (ev) => { ev.target.checked ? st.empresas.add(e.id) : st.empresas.delete(e.id); cont.textContent = `${st.empresas.size} marcada${st.empresas.size === 1 ? '' : 's'}`; } }),
      h('span', null, h('b', null, nomeEmp(e)), h('small', { class: 'muted' }, fmtCNPJ(e.cnpj))))), l.length ? null : h('small', { class: 'muted' }, 'Nenhuma empresa encontrada.'));
    cont.textContent = `${st.empresas.size} marcada${st.empresas.size === 1 ? '' : 's'}`;
  };
  desenhaEmps();
  const inp = (k, ph, extra = {}) => h('input', { class: 'input', value: st[k], placeholder: ph, oninput: (e) => { st[k] = e.target.value; err.textContent = ''; }, ...extra });
  const marcarTodas = () => { const l = emps.filter((e) => !q || nomeEmp(e).toLowerCase().includes(q)); const todas = l.every((e) => st.empresas.has(e.id)); for (const e of l) todas ? st.empresas.delete(e.id) : st.empresas.add(e.id); desenhaEmps(); };
  const salvar = async () => {
    if (st.nome.trim().length < 2) { err.textContent = 'Escreva o nome do cliente.'; return; }
    if (!emailOk(st.email)) { err.textContent = 'Escreva um e-mail válido.'; return; }
    if (!st.empresas.size) { err.textContent = 'Marque pelo menos uma empresa.'; return; }
    try {
      const id = await S.store.salvarClienteAcesso(S.escritorio, { ...st, empresas: [...st.empresas] });
      fechar(); depois?.();
      if (!a || a.email !== st.email.trim().toLowerCase()) passoConvite({ S, a: { id, nome: st.nome.trim(), email: st.email.trim().toLowerCase() } }); else toast('Acesso alterado.');
    } catch (e) { err.textContent = e.message; }
  };
  const remover = async () => {
    if (!(await confirmar({ titulo: 'Remover este acesso?', texto: `${a.nome} deixa de entrar na área do cliente. O login dele continua existindo, mas não vê mais nenhuma empresa deste escritório.`, ok: 'Remover acesso', perigo: true }))) return;
    try { await S.store.removerClienteAcesso(a.id); fechar(); depois?.(); toast('Acesso removido.'); } catch (e) { err.textContent = e.message; }
  };
  const fechar = abrirModal(a ? 'Alterar acesso' : 'Novo acesso de cliente', [h('div', { class: 'cli-form' },
    h('label', { class: 'lbl' }, 'Nome'), inp('nome', 'Ex.: João da Silva', { id: 'cli-nome', maxlength: 80 }),
    h('label', { class: 'lbl' }, 'E-mail'), inp('email', 'email@cliente.com.br', { id: 'cli-email', type: 'email', autocomplete: 'off' }),
    h('div', { class: 'cli-eh' }, h('label', { class: 'lbl' }, 'Empresas que ele vê'), cont, h('button', { type: 'button', class: 'btn ghost sm', onclick: marcarTodas }, 'Marcar todas')),
    emps.length > 6 ? h('input', { class: 'input', placeholder: 'Buscar empresa ou CNPJ', oninput: (e) => { q = e.target.value.trim().toLowerCase(); desenhaEmps(); } }) : null,
    box,
    a ? h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: !st.ativo, onchange: (e) => { st.ativo = !e.target.checked; } }), h('span', null, 'Pausar este acesso (o cliente não vê nada enquanto estiver pausado)')) : null,
    err)], [...(a ? [['Remover acesso', remover, 'ghost dexcl']] : []), [a ? 'Salvar' : 'Cadastrar acesso', salvar, 'primary']]);
}
// o login do cliente é liberado pelo convite por e-mail (Supabase); o acesso se liga ao login pelo e-mail
function passoConvite({ S, a }) {
  const ref = (() => { try { const h0 = new URL(SUPABASE_URL).hostname; return h0.endsWith('.supabase.co') ? h0.split('.')[0] : ''; } catch { return ''; } })();
  const copiar = async () => { try { await navigator.clipboard.writeText(a.email); toast('E-mail copiado.'); } catch { toast(a.email); } };
  abrirModal('Enviar o convite', [h('div', { class: 'cli-conv' },
    h('p', null, h('b', null, `Acesso de ${a.nome} cadastrado. `), 'Falta liberar o login dele: o convite vai por e-mail e ele cria a própria senha.'),
    h('div', { class: 'cli-mail' }, h('code', null, a.email), h('button', { type: 'button', class: 'btn ghost sm', onclick: copiar }, 'Copiar')),
    S.admin
      ? h('ol', { class: 'cli-ol' }, h('li', null, 'Abra o Supabase em Authentication › Users.'), h('li', null, 'Clique em “Invite user”, cole o e-mail e envie.'), h('li', null, 'Quando o cliente criar a senha e entrar, ele cai direto na área do cliente.'))
      : h('p', null, 'Peça ao administrador do apura. para enviar o convite para este e-mail. Quando o cliente criar a senha e entrar, ele cai direto na área do cliente.'),
    h('p', { class: 'small muted' }, 'O login do cliente só vê as empresas marcadas para ele.'))],
  S.admin && ref ? [['Abrir o Supabase', () => window.open(`https://supabase.com/dashboard/project/${ref}/auth/users`, '_blank', 'noopener'), 'primary']] : []);
}
