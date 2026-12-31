// apura. — Área do Cliente (etapa 1): marca do escritório, acessos dos clientes e o app do cliente (celular)
import { h, icon, iniciais, fmtCNPJ, toast, confirmar } from '../ui.js';
import { telaFaturamento, historicoNotas } from './clienteFaturamento.js';
import { gunzipB64, resumoFaturamento } from '../fiscal/faturamento.js';
import { abrirModal } from './fronteira.js';
import { pendenciasCli, cobrarHoje, gerarFixas } from './clienteItens.js';
import { pushParaEscritorio, pushEstado, instalado, ativarPush } from '../push.js';
import { tutorialInstalar } from './clienteTutorial.js';
import { simularSimples, ANEXOS } from '../fiscal/simples.js';
import { anexos, montarAgenda, telaAgenda, telaCertidoes, listaPedidos, listaNotas, detalhePedido, formPedido, formNota, formCancelamento, formCertificado, proximos2dias, telaComunicados, telaHonorarios, telaMeusDados, sitTxt } from './clienteServicos.js';
// troca o conteúdo ignorando os vazios (replaceChildren escreveria “null”)
const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));

export const PALETAS = {
  azul: { nome: 'Azul apuraweb', topo: '#14213D', destaque: '#1E5AB8' },
  preto: { nome: 'Preto e cinza', topo: '#141414', destaque: '#5E5E5E' },
  amarelo: { nome: 'Cinza e amarelo', topo: '#3D3D42', destaque: '#D99A00' },
};
const pal = (k) => PALETAS[k] || PALETAS.azul;
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;
const slug = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const foneTxt = (w) => { const d = String(w || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; };

// ------------------------------------------------------------------ app do cliente (o mesmo desenho na prévia e no celular)
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const compTxt = (c) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '');
// separa os itens da empresa nas caixas do app
export function montarDados(itens = [], msgsNaoLidas = 0, agenda = [], empresa = null) {
  const t = (k) => itens.filter((i) => i.tipo === k);
  return { pagar: [...t('guia'), ...t('honorario')].sort((a, b) => String(b.venc || '').localeCompare(String(a.venc || ''))), enviar: t('solicitacao'), recebidos: t('recebido'), comunicados: t('comunicado'), arquivo: t('arquivo'), parcelamentos: t('parcelamento'),
    certidoes: t('certidao'), holerites: t('holerite').sort((a, b) => String(b.comp || b.criado_em).localeCompare(String(a.comp || a.criado_em))), processos: t('processo'), notas: t('nota').sort((a, b) => String(b.dados?.nf?.emissao || b.criado_em || '').localeCompare(String(a.dados?.nf?.emissao || a.criado_em || ''))), pedidosTodos: itens.filter((i) => i.do_cliente && ['pedido', 'nota', 'certidao'].includes(i.tipo)).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))), agenda, empresa, mensagens: msgsNaoLidas };
}
// fora do horário de atendimento? devolve o texto do horário (ex.: "seg a sex, 08:00 às 18:00")
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export function foraDoHorario(hz, agora = new Date()) {
  if (!hz || !hz.ini || !hz.fim || !Array.isArray(hz.dias) || !hz.dias.length) return '';
  const hm = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  const ds = [...hz.dias].sort();
  const seq = ds.every((d, i) => i === 0 || d === ds[i - 1] + 1);
  const txt = `${ds.length > 2 && seq ? DIAS[ds[0]] + ' a ' + DIAS[ds[ds.length - 1]] : ds.map((d) => DIAS[d]).join(', ')}, ${hz.ini} às ${hz.fim}`;
  return hz.dias.includes(agora.getDay()) && hm >= hz.ini && hm < hz.fim ? '' : txt;
}
const copiar = async (txt, ok) => { try { await navigator.clipboard.writeText(txt); toast(ok); } catch { toast(txt); } };
// api (cliente logado): { baixar(item, resposta?), ver(ids), abrir(item), verArq, baixarArq, pagar, responder, pedir, msgs, enviarMsg, salvarNome, trocarSenha }
export function appCliente({ marca, escritorio, empresas, empresaId, nome, dados = null, preview = false, aoTrocar, aoSair, instalar, notificacoes = null, api = null, recarregar, pc = false, abrirInicial = null }) {
  const bAtu = () => h('button', { type: 'button', class: 'ca-atu', id: 'ca-atualizar', title: 'Atualizar', 'aria-label': 'Atualizar', onclick: () => recarregar?.() }, '↻');
  const P = pal(marca?.paleta);
  const emp = empresas.find((e) => e.id === empresaId) || empresas[0] || null;
  const D = dados || montarDados();
  // três abas, sempre abrindo no Contador (o do meio); troca tocando embaixo ou deslizando o dedo para o lado
  const ABAS = [['docs', 'doc', 'Documentos'], ['contador', 'conf', 'Contador'], ['esc', 'grid', 'Escritório']];
  let aba = 'contador'; let dirAba = '';
  const irAba = (k) => { if (k === aba) return; const de = ABAS.findIndex((a) => a[0] === aba); const pa = ABAS.findIndex((a) => a[0] === k); dirAba = pa > de ? 'dir' : 'esq'; aba = k; desenha(); corpoApp.scrollTop = 0; window.scrollTo?.(0, 0); };
  const aberto = D.pagar.filter((g) => g.status !== 'pago');
  const hoje = new Date().toISOString().slice(0, 10);
  const em7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const soma = (l) => l.reduce((t, g) => t + (Number(g.valor) || 0), 0);
  const vazio = (t) => h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, t));
  const ver = (l) => { const ids = l.filter((x) => !x.visto).map((x) => x.id); if (api && ids.length) { api.ver(ids).catch(() => {}); for (const x of l) x.visto = true; } };
  const folha = (titulo, ic, corpo, acaoTopo = null) => {
    const ov = h('div', { class: 'ca-folha', role: 'dialog', 'aria-label': titulo },
      h('div', { class: 'ca-fcab' }, h('b', null, icon(ic, 18), ' ', titulo), acaoTopo, h('button', { class: 'ca-x', type: 'button', 'aria-label': 'Fechar', onclick: () => { if (ov._hist && history.state?.caFolha) history.back(); else { ov.remove(); desenha(); } } }, '×')),
      h('div', { class: 'ca-fcorpo' }, corpo));
    corpoApp.appendChild(ov);
    // voltar deslizando o dedo a partir da borda esquerda (como no iPhone)
    let x0 = null, y0 = 0, dx = 0;
    ov.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t.clientX > 28) { x0 = null; return; } x0 = t.clientX; y0 = t.clientY; dx = 0; ov.style.transition = 'none'; }, { passive: true });
    ov.addEventListener('touchmove', (e) => { if (x0 == null) return; const t = e.touches[0]; dx = Math.max(0, t.clientX - x0); if (Math.abs(t.clientY - y0) > dx * 1.2 && dx < 20) { x0 = null; ov.style.transform = ''; return; } ov.style.transform = `translateX(${dx}px)`; }, { passive: true });
    ov.addEventListener('touchend', () => { if (x0 == null) return; x0 = null; ov.style.transition = 'transform .22s ease'; if (dx > 90) { ov.style.transform = 'translateX(100%)'; setTimeout(() => ov.querySelector('.ca-x')?.click(), 180); } else ov.style.transform = ''; }, { passive: true });
    ov.fechar = () => { ov.remove(); desenha(); };
    ov._fechar = ov.fechar;
    if (!preview) { try { history.pushState({ caFolha: true }, ''); ov._hist = true; } catch { /* */ } }
    return ov;
  };
  const acao = async (b, f, ok) => { b.disabled = true; try { await f(); if (ok) toast(ok); recarregar?.(); } catch (e) { toast(e.message || 'Não deu certo. Tente de novo.'); b.disabled = false; } };
  const escolherArquivo = (aceita = '', camera = false) => new Promise((res) => { const i = h('input', { type: 'file', accept: camera ? 'image/*' : aceita, style: { display: 'none' }, onchange: () => { res(i.files?.[0] || null); i.remove(); } }); if (camera) i.setAttribute('capture', 'environment'); document.body.appendChild(i); i.click(); });
  const bBaixar = (it, resp = false) => h('button', { type: 'button', class: 'ca-bt', onclick: () => (api ? api.baixar(it, resp) : null) }, icon('baixar', 14), resp ? ' Comprovante' : ' Baixar');
  const bVer = (it) => (/\.pdf$/i.test(it.arquivo_nome || '') || !it.arquivo_nome ? h('button', { type: 'button', class: 'ca-bt', onclick: () => (api ? api.abrir(it) : null) }, icon('doc', 14), ' Ver') : null);
  const novo = (it) => (!it.visto && !preview ? h('span', { class: 'ca-novo' }, 'novo') : null);
  const sitG = (g) => (g.status === 'pago' ? ['Pago', 'ok'] : g.venc && g.venc < hoje ? ['Vencida', 'venc'] : ['Em aberto', 'ab']);
  const cartaoGuia = (g) => h('div', { class: 'ca-card ca-guia' },
    h('div', { class: 'ca-gl' }, h('b', null, g.titulo, novo(g)), h('span', { class: 'ca-pill ' + sitG(g)[1] }, sitG(g)[0])),
    h('div', { class: 'ca-gl ca-mut' }, h('span', null, [g.venc ? `Venc. ${dmy(g.venc)}` : '', g.comp ? `Comp. ${compTxt(g.comp)}` : ''].filter(Boolean).join(' · ')), g.valor != null ? h('b', { class: 'ca-val' }, brl(g.valor)) : null),
    g.texto ? h('div', { class: 'ca-mut' }, g.texto) : null,
    g.status !== 'pago' && g.venc && g.venc < hoje && g.tipo === 'guia' ? h('div', { class: 'ca-vencida' }, h('span', null, h('b', null, 'Esta guia venceu.'), ' Pague com a guia atualizada, com juros e multa do dia.'),
      h('button', { type: 'button', class: 'ca-bt pri', onclick: (ev) => pedirAtualizada(ev.currentTarget, g) }, 'Pedir guia atualizada')) : null,
    g.hist ? h('div', { class: 'ca-hist' }, ...g.hist.map((x) => h('span', null, '✓ ', x))) : null,
    h('div', { class: 'ca-bts' }, g.arquivo ? bVer(g) : null, g.arquivo || preview ? bBaixar(g) : null,
      g.status !== 'pago' && g.dados?.linha ? h('button', { type: 'button', class: 'ca-bt', onclick: () => copiar(g.dados.linha.replace(/\D/g, ''), 'Código de barras copiado. Cole no app do banco.') }, '▥ Copiar código') : null,
      g.status !== 'pago' && g.dados?.pix ? h('button', { type: 'button', class: 'ca-bt', onclick: () => copiar(g.dados.pix, 'Pix copiado. Cole no app do banco (Pix Copia e Cola).') }, '◈ Copiar Pix') : null,
      g.status !== 'pago' && g.tipo === 'honorario' && D.pix ? h('button', { type: 'button', class: 'ca-bt', onclick: () => copiar(D.pix, 'Chave Pix do escritório copiada. Cole no app do banco.') }, '◈ Copiar Pix') : null,
      g.status !== 'pago' ? h('button', { type: 'button', class: 'ca-bt pri', onclick: () => pagar(g) }, '✓ Marcar como paga') : g.resposta_nome ? bBaixar(g, true) : h('small', { class: 'ca-mut' }, g.pago_em ? `Paga em ${dmy(g.pago_em)}` : '')));
  const pedirAtualizada = (b, g) => { if (!api) { toast('Na prévia o pedido não é enviado.'); return; } acao(b, () => api.pedir({ tipo: 'pedido', titulo: `Guia atualizada: ${g.titulo}`, texto: `Venceu em ${dmy(g.venc)}${g.valor != null ? ' · valor original ' + brl(g.valor) : ''}. Preciso da guia recalculada.`, dados: { assunto: 'Guia atualizada', guia: g.id } }, []), 'Pedido enviado. O escritório manda a guia atualizada.'); };
  const pagar = (g) => {
    if (!api) return;
    let arq = null;
    const ov = folha('Marcar como paga', 'pagar', h('div', { class: 'ca-form' },
      h('p', null, h('b', null, g.titulo), ` · ${g.valor != null ? brl(g.valor) : ''}`),
      h('p', { class: 'ca-mut' }, 'Se tiver o comprovante, anexe: o escritório recebe junto.'),
      h('div', { class: 'ca-anxb' }, h('button', { type: 'button', class: 'ca-bt', id: 'ca-pg-anexo', onclick: async (ev) => { const b = ev.currentTarget; const f = await escolherArquivo('application/pdf,image/*'); if (f) { arq = f; b.replaceChildren(icon('clipe', 15), ' ' + f.name); } } }, icon('clipe', 15), ' Anexar comprovante'),
        h('button', { type: 'button', class: 'ca-bt', onclick: async (ev) => { const b = ev.currentTarget; const f = await escolherArquivo('', true); if (f) { arq = f; b.replaceChildren(icon('camera', 15), ' ' + f.name); } } }, icon('camera', 15), ' Tirar foto')),
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-pg-ok', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { await api.pagar(g, arq); ov.querySelector('.ca-fcorpo').replaceChildren(h('div', { class: 'ca-pago' }, h('span', { class: 'ca-ok-anim' }, '✓'), h('b', null, 'Pagamento registrado'), h('small', { class: 'ca-mut' }, 'O escritório já foi avisado.'))); setTimeout(() => recarregar?.(), 1300); } catch (e) { toast(e.message || 'Não deu certo. Tente de novo.'); b.disabled = false; } } }, 'Confirmar pagamento')));
    void ov;
  };
  const responder = (it) => {
    const arqs = [];
    const txt = h('textarea', { class: 'ca-ta', id: 'ca-resp-txt', rows: 3, placeholder: 'Escreva uma resposta (opcional)' });
    folha('Responder', 'enviar', h('div', { class: 'ca-form' },
      h('p', null, h('b', null, it.titulo)), it.texto ? h('p', { class: 'ca-mut' }, it.texto) : null,
      anexos(arqs, { rotulo: 'Anexar arquivo' }),
      txt,
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-resp-ok', onclick: (ev) => { if (!arqs.length && !txt.value.trim()) { toast('Anexe um arquivo ou escreva uma resposta.'); return; } acao(ev.currentTarget, () => api.responder(it, txt.value.trim(), arqs), 'Enviado para o escritório.'); } }, 'Enviar ao escritório')));
  };
  // filtros (A pagar e Recebidos)
  const comFiltro = (ops, lista, desenhaLista) => {
    let f = ops[0][0];
    const corpo = h('div');
    const chips = h('div', { class: 'ca-chips' });
    const pinta = () => { rc(chips, ...ops.map(([k, t, teste]) => h('button', { type: 'button', class: 'ca-chip' + (f === k ? ' on' : ''), onclick: () => { f = k; pinta(); } }, t, ` ${lista.filter(teste).length}`))); rc(corpo, desenhaLista(lista.filter(ops.find((o) => o[0] === f)[2]))); };
    pinta();
    return h('div', null, chips, corpo);
  };
  const listaGuias = (l) => (l.length ? h('div', null, ...l.map(cartaoGuia)) : vazio('Nada por aqui.'));
  const listaDocs = (l, txt) => (l.length ? h('div', null, ...l.map((x) => h('div', { class: 'ca-card' },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo, novo(x)), h('small', { class: 'ca-mut' }, x.tipo === 'arquivo' && x.venc ? `Validade ${dmy(x.venc)}` : dmy(x.criado_em))),
    x.comp ? h('div', { class: 'ca-mut' }, `Competência ${compTxt(x.comp)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null,
    x.arquivo ? h('div', { class: 'ca-bts' }, bVer(x), bBaixar(x)) : null))) : vazio(txt));
  const atalho = (k, ic, t, n, abrir) => h('button', { class: 'ca-at', type: 'button', id: 'ca-' + k, onclick: abrir }, h('span', { class: 'ca-ati' }, icon(ic, 20)), n ? h('span', { class: 'ca-n' }, String(n)) : null, h('span', null, t));
  const servico = (k, ic, t, sub, abrir, n = 0) => h('button', { class: 'ca-sv', type: 'button', id: 'ca-sv-' + k, onclick: abrir }, h('span', { class: 'ca-ati' }, icon(ic, 19)), h('span', null, h('b', null, t), h('small', null, sub)), n ? h('span', { class: 'ca-n' }, String(n)) : null);
  const linha = (k, ic, t, n, abrir) => h('button', { class: 'ca-li', type: 'button', id: 'ca-' + k, onclick: abrir }, icon(ic, 20), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null, h('span', { class: 'ca-seta' }, '›'));
  const subs = (...l) => h('div', { class: 'ca-subs' }, ...l.filter(Boolean).map(([k, ic, t, f, n]) => h('button', { type: 'button', class: 'ca-sub', id: 'ca-sub-' + k, onclick: f }, icon(ic, 16), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null)));
  const abrirPagar = () => { folha('A pagar', 'pagar', h('div', null, subs(['hon', 'tag', 'Honorários', () => abrirHon()], ['parc', 'parcela', 'Parcelamentos', () => abrirParc()], ['agenda', 'pend', 'Agenda', () => abrirAgenda()]), comFiltro([['aberto', 'Em aberto', (g) => g.status !== 'pago'], ['vencidos', 'Vencidos', (g) => g.status !== 'pago' && g.venc && g.venc < hoje], ['pagos', 'Pagos', (g) => g.status === 'pago'], ['todos', 'Todos', () => true]], D.pagar, listaGuias))); ver(D.pagar); };
  const abrirEnviar = () => folha('A enviar', 'enviar', D.enviar.length ? h('div', null, ...D.enviar.map((x) => h('div', { class: 'ca-card' },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo, novo(x)), h('span', { class: 'ca-pill ' + (x.status === 'aberto' ? 'ab' : 'ok') }, x.status === 'aberto' ? 'Pendente' : x.status === 'respondido' ? 'Enviado' : 'Concluído')),
    x.venc ? h('div', { class: 'ca-mut' }, `Prazo ${dmy(x.venc)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null,
    h('div', { class: 'ca-bts' }, x.arquivo ? bBaixar(x) : null, x.status === 'aberto' ? h('button', { type: 'button', class: 'ca-bt pri', onclick: () => (api ? responder(x) : null) }, 'Responder') : h('small', { class: 'ca-mut' }, x.respondido_em ? `Enviado em ${dmy(x.respondido_em)}` : ''))))) : vazio('Seu escritório não pediu nenhum documento.'), ver(D.enviar));
  const abrirReceb = () => { folha('Recebidos', 'caixa', comFiltro([['todos', 'Todos', () => true], ['nao', 'Não visualizados', (x) => !x.visto], ['sim', 'Visualizados', (x) => x.visto]], D.recebidos, (l) => listaDocs(l, 'Nada neste filtro.'))); setTimeout(() => ver(D.recebidos), 1500); };
  const abrirArq = () => { folha('Arquivo permanente', 'arquivo', listaDocs(D.arquivo, 'Os documentos da empresa (contrato social, alvarás, certidões) aparecem aqui.')); ver(D.arquivo); };
  const abrirParc = () => { folha('Parcelamentos', 'parcela', D.parcelamentos.length ? h('div', null, ...D.parcelamentos.map((x) => { const tot = Number(x.dados?.parcelas) || 0; const pg = Math.min(tot, Number(x.dados?.pagas) || 0);
    return h('div', { class: 'ca-card' }, h('div', { class: 'ca-gl' }, h('b', null, x.titulo), h('small', { class: 'ca-mut' }, x.dados?.orgao || '')),
      tot ? h('div', { class: 'ca-barra' }, h('i', { style: { width: `${Math.round((pg / tot) * 100)}%` } })) : null,
      h('div', { class: 'ca-gl ca-mut' }, h('span', null, tot ? `${pg} de ${tot} parcelas pagas` : ''), x.valor != null ? h('b', { class: 'ca-val' }, `${brl(x.valor)} / mês`) : null),
      x.venc ? h('div', { class: 'ca-mut' }, `Próximo vencimento ${dmy(x.venc)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null, x.arquivo ? h('div', { class: 'ca-bts' }, bVer(x), bBaixar(x)) : null); })) : vazio('Nenhum parcelamento cadastrado.')); ver(D.parcelamentos); };
  const abrirCom = (c) => { folha('Comunicado', 'msg', h('div', { class: 'ca-card ca-comtxt' }, h('b', null, c.titulo), h('small', { class: 'ca-mut' }, dmy(c.criado_em)), h('p', null, c.texto || ''), c.arquivo ? h('div', { class: 'ca-bts' }, bVer(c), bBaixar(c)) : null)); ver([c]); };
  // serviços
  const ctx = { D, api, preview, nome, recarregar: () => recarregar?.(), abrirCom, cartao: cartaoGuia, redesenhar: () => {}, abrirGuia: (g) => folha(g.titulo, 'pagar', cartaoGuia(g)) };
  ctx.abrirPedido = (x) => { folha(x.tipo === 'nota' ? 'Nota fiscal' : x.tipo === 'certidao' ? 'Certidão' : 'Pedido', x.tipo === 'nota' ? 'nfse' : 'enviar', detalhePedido(ctx, x)); ver([x]); };
  const abrirAgenda = () => folha('Agenda de vencimentos', 'pend', telaAgenda(ctx));
  const abrirCert = () => { folha('Certidões', 'cert', telaCertidoes(ctx)); ver(D.certidoes); };
  const abrirNovoPedido = () => { const ov = folha('Fazer um pedido', 'enviar', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(api ? formPedido({ ...ctx, fechar: () => ov.remove() }) : vazio('Na prévia o pedido não é enviado.')); };
  const abrirCertDig = () => { const ov = folha('Certificado digital', 'cert', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(api ? formCertificado({ ...ctx, fechar: () => ov.remove() }) : vazio('Na prévia o pedido não é enviado.')); };
  const abrirNovaNota = () => { const ov = folha('Solicitar NFS-e', 'nfse', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(h('p', { class: 'ca-nfsub' }, 'Nota Fiscal de Serviço eletrônica'), api ? formNota({ ...ctx, fechar: () => ov.remove() }) : vazio('Na prévia a solicitação não é enviada.')); };
  // NFS-e devolvida pelo escritório: abre o formulário já preenchido; nota pronta: pedido de cancelamento
  ctx.reenviarNota = (d) => { const ov = folha('Corrigir e enviar de novo', 'nfse', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(api ? formNota({ ...ctx, reenviar: d, fechar: () => ov.remove() }) : vazio('Na prévia a solicitação não é enviada.')); };
  ctx.pedirCancelamento = (x) => { const ov = folha('Cancelar nota', 'nfse', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(api ? formCancelamento({ ...ctx, fechar: () => ov.remove() }, x) : vazio('Na prévia o pedido não é enviado.')); };
  const abrirPedidos = () => folha('Pedidos', 'enviar', listaPedidos(ctx, ['pedido', 'certidao', 'nota'], 'Você ainda não fez nenhum pedido.'), h('button', { type: 'button', class: 'ca-bt pri ca-fnovo', id: 'ca-ped-novo', onclick: abrirNovoPedido }, '+ Novo'));
  const abrirNotas = () => folha('Notas fiscais', 'nfse', h('div', null, listaNotas(ctx), historicoNotas(ctx)), h('button', { type: 'button', class: 'ca-bt pri ca-fnovo', id: 'ca-nota-nova', onclick: abrirNovaNota }, '+ Solicitar'));
  const abrirComs = () => { const ov = folha('Comunicados', 'msg', h('div')); const pinta = () => ov.querySelector('.ca-fcorpo').replaceChildren(telaComunicados({ ...ctx, redesenhar: pinta })); pinta(); };
  const abrirHon = () => { folha('Honorários', 'tag', telaHonorarios(ctx)); };
  const abrirDados = () => folha('Meus dados', 'users', api ? telaMeusDados(ctx) : vazio('Na prévia os dados não mudam.'));
  const abrirMsg = async () => {
    const bComs = () => h('button', { type: 'button', class: 'ca-lnk ca-fcoms', id: 'ca-msg-coms', onclick: () => abrirComs() }, comNovosF() ? `Comunicados (${comNovosF()})` : 'Comunicados');
    if (!api) { folha('Mensagens', 'msg', vazio('As conversas com o escritório aparecem aqui.'), bComs()); return; }
    const lista = h('div', { class: 'ca-chat', id: 'ca-chat' }, h('small', { class: 'ca-mut' }, 'Carregando…'));
    let arq = null;
    const txt = h('input', { class: 'ca-in', id: 'ca-msg-txt', placeholder: 'Mensagem', onkeydown: (e) => { if (e.key === 'Enter') enviar(); } });
    const bAnexo = h('button', { type: 'button', class: 'ca-bt', 'aria-label': 'Anexar arquivo', onclick: async () => { const f = await escolherArquivo(); if (f) { arq = f; bAnexo.classList.add('ok'); } } }, icon('clipe', 18));
    const bFoto = h('button', { type: 'button', class: 'ca-bt', 'aria-label': 'Tirar foto', onclick: async () => { const f = await escolherArquivo('', true); if (f) { arq = f; bFoto.classList.add('ok'); } } }, icon('camera', 18));
    const carregar = async () => { try { const ms = await api.msgs(); rc(lista, ...(ms.length ? ms.map((m) => h('div', { class: 'ca-bal' + (m.do_cliente ? ' eu' : '') }, m.do_cliente ? null : h('small', null, m.autor_nome || 'Escritório'), m.texto ? h('span', null, m.texto) : null, m.arquivo ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api.baixar({ arquivo: m.arquivo, arquivo_nome: m.arquivo_nome }) }, icon('clipe', 14), ' ', m.arquivo_nome || 'arquivo') : null, h('small', { class: 'ca-hora' }, new Date(m.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })))) : [vazio('Nenhuma mensagem ainda. Escreva para o escritório.')])); lista.scrollTop = lista.scrollHeight; D.mensagens = 0; } catch (e) { rc(lista, h('small', { class: 'ca-mut' }, e.message)); } };
    const enviar = async () => { const t = txt.value.trim(); if (!t && !arq) return; bEnv.disabled = true; try { await api.enviarMsg(t, arq); txt.value = ''; arq = null; bAnexo.classList.remove('ok'); bFoto.classList.remove('ok'); await carregar(); } catch (e) { toast(e.message); } finally { bEnv.disabled = false; } };
    const bEnv = h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-msg-env', onclick: enviar }, 'Enviar');
    const fora = foraDoHorario(marca?.horario);
    folha('Mensagens', 'msg', h('div', { class: 'ca-chatbox' }, fora ? h('div', { class: 'ca-aviso ca-fora' }, icon('clock', 16), h('span', null, `Estamos fora do horário de atendimento (${fora}). Sua mensagem fica registrada e respondemos no próximo horário.`)) : null, lista, h('div', { class: 'ca-envia' }, bAnexo, bFoto, txt, bEnv)), bComs());
    carregar();
  };
  // Holerites e DP: holerites enviados pelo escritório e os pedidos do DP (ponto, férias, admissão, rescisão)
  const abrirHolerites = () => {
    const pedirDP = (assunto, texto) => { const ov = folha(assunto, 'enviar', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(api ? formPedido({ ...ctx, assunto, textoInicial: texto, fechar: () => ov.remove() }) : vazio('Na prévia o pedido não é enviado.')); };
    const porComp = {}; for (const x of D.holerites) (porComp[x.comp || ''] ||= []).push(x);
    folha('Holerites e DP', 'doc', h('div', null,
      h('div', { class: 'ca-sec' }, 'Pedir ao DP'),
      h('div', { class: 'ca-svs' }, servico('dp-ponto', 'clock', 'Enviar ponto', 'folha de ponto do mês', () => pedirDP('Envio da folha de ponto', 'Segue a folha de ponto do mês.')),
        servico('dp-ferias', 'pend', 'Férias', 'programar férias', () => pedirDP('Férias de funcionário', 'Funcionário: \nInício das férias: \nQuantidade de dias: ')),
        servico('dp-adm', 'users', 'Admissão', 'contratar alguém', () => pedirDP('Admissão de funcionário', 'Nome: \nCargo: \nSalário: \nData de início: ')),
        servico('dp-resc', 'sair', 'Rescisão', 'desligar alguém', () => pedirDP('Rescisão de funcionário', 'Funcionário: \nÚltimo dia de trabalho: \nTipo (pedido de demissão, dispensa sem justa causa…): '))),
      h('div', { class: 'ca-sec' }, 'Holerites'),
      D.holerites.length ? h('div', null, ...Object.keys(porComp).sort().reverse().map((c) => h('div', { class: 'ca-grupo' }, h('small', { class: 'ca-mut ca-gtit' }, c ? `Competência ${compTxt(c)}` : 'Outros'), listaDocs(porComp[c], '')))) : vazio('Os holerites que o escritório enviar aparecem aqui, separados por mês.')));
    ver(D.holerites);
  };
  // Processos: cada um com as etapas e o andamento
  const abrirProcessos = () => {
    folha('Processos', 'tarefa', D.processos.length ? h('div', null, ...D.processos.map((x) => {
      const et = Array.isArray(x.dados?.etapas) ? x.dados.etapas : []; const feitas = et.filter((e) => e.ok).length;
      return h('div', { class: 'ca-card ca-proc' }, h('div', { class: 'ca-gl' }, h('b', null, x.titulo, novo(x)), h('span', { class: 'ca-pill ' + (x.status === 'concluido' ? 'ok' : 'ab') }, x.status === 'concluido' ? 'Concluído' : 'Em andamento')),
        et.length ? h('div', { class: 'ca-barra' }, h('i', { style: { width: `${Math.round((feitas / et.length) * 100)}%` } })) : null,
        et.length ? h('ol', { class: 'ca-etapas' }, ...et.map((e, k) => h('li', { class: e.ok ? 'ok' : k === feitas ? 'at' : '' }, h('span', { class: 'ca-epto' }, e.ok ? '✓' : String(k + 1)), h('span', null, e.n, e.ok && e.data ? h('small', { class: 'ca-mut' }, ` · ${dmy(e.data)}`) : null)))) : null,
        x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null, x.arquivo ? h('div', { class: 'ca-bts' }, bVer(x), bBaixar(x)) : null);
    })) : vazio('Quando o escritório cuidar de um processo da sua empresa (abertura, alteração, alvará…), você acompanha cada etapa aqui.'));
    ver(D.processos);
  };
  // Simulador do Simples Nacional (só para empresas do Simples)
  const abrirFaturamento = () => folha('Faturamento', 'chart', telaFaturamento(ctx, { simulador: () => abrirSimulador() }));
  const abrirSimulador = () => { const ov = folha('Simulador do Simples', 'chart', h('div')); ov.querySelector('.ca-fcorpo').replaceChildren(telaSimulador()); };
  // Indique o escritório (sem benefício: só a indicação)
  const abrirIndique = () => {
    const txt = `Conheço um escritório de contabilidade de confiança: ${escritorio || 'o meu escritório'}. Se precisar, recomendo.`;
    const compartilhar = async () => { try { if (navigator.share) { await navigator.share({ text: txt }); return; } } catch { return; } location.href = 'https://wa.me/?text=' + encodeURIComponent(txt); };
    folha('Indique o escritório', 'users', h('div', { class: 'ca-indique' }, h('span', { class: 'ca-ind-ic' }, icon('users', 28)),
      h('b', null, 'Gosta do nosso trabalho?'), h('p', { class: 'ca-mut' }, 'Indique o escritório a um amigo empresário. Toque abaixo para enviar uma mensagem pronta.'),
      h('div', { class: 'ca-card ca-ind-msg' }, txt),
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-indicar', onclick: compartilhar }, 'Indicar agora')));
  };
  const telaSimulador = () => {
    const st = { anexo: 'I', rbt12: '', mes: '', folha: '' };
    const res = h('div', { class: 'ca-simres' });
    const num = (v) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0;
    const calc = () => {
      if (!num(st.mes) && !num(st.rbt12)) { rc(res, h('small', { class: 'ca-mut' }, 'Preencha a receita para ver o cálculo.')); return; }
      const r = simularSimples({ anexo: st.anexo, rbt12: num(st.rbt12), receitaMes: num(st.mes), folha12: st.anexo === 'V' && st.folha !== '' ? num(st.folha) : null });
      rc(res, h('div', { class: 'ca-card ca-total' }, h('small', { class: 'ca-mut' }, 'DAS estimado do mês'), h('strong', { id: 'ca-sim-das' }, brl(r.das)),
        h('div', { class: 'ca-tres' }, h('div', null, h('small', { class: 'ca-mut' }, 'Alíquota efetiva'), h('b', { id: 'ca-sim-aliq' }, r.efetiva.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%')),
          h('div', null, h('small', { class: 'ca-mut' }, 'Faixa'), h('b', null, `${r.faixa}ª`)), h('div', null, h('small', { class: 'ca-mut' }, 'Anexo'), h('b', null, r.anexo)))),
        r.fatorR != null ? h('div', { class: 'ca-aviso' }, icon('chart', 16), h('span', null, `Fator R de ${(r.fatorR * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%: ${r.anexo === 'III' ? 'como passou de 28%, a empresa paga pelo Anexo III (mais barato).' : 'abaixo de 28%, continua no Anexo V.'}`)) : null,
        r.acimaLimite ? h('div', { class: 'ca-aviso ca-fora' }, icon('alerta', 16), h('span', null, 'A receita passou de R$ 4,8 milhões: a empresa sai do Simples. Fale com o escritório.')) : r.sublimite ? h('div', { class: 'ca-aviso ca-fora' }, icon('alerta', 16), h('span', null, 'Acima de R$ 3,6 milhões o ICMS e o ISS passam a ser pagos fora do DAS. Fale com o escritório.')) : null,
        h('small', { class: 'ca-mut' }, 'É uma estimativa pelas tabelas do Simples Nacional. O valor oficial é o do DAS que o escritório envia.'));
    };
    const ent = (k, rot, dica) => h('label', { class: 'ca-campo' }, h('b', null, rot), dica ? h('small', { class: 'ca-mut' }, dica) : null, h('input', { class: 'ca-in', inputmode: 'decimal', id: 'ca-sim-' + k, placeholder: '0,00', oninput: (e) => { st[k] = e.target.value; calc(); } }));
    const folhaBox = h('div', { style: { display: 'none' } }, ent('folha', 'Folha dos últimos 12 meses (R$)', 'Salários, pró-labore e encargos. Serve para o Fator R.'));
    const selAnexo = h('select', { class: 'ca-in', id: 'ca-sim-anexo', onchange: (e) => { st.anexo = e.target.value; folhaBox.style.display = st.anexo === 'V' ? '' : 'none'; calc(); } }, ...Object.entries(ANEXOS).map(([k, a]) => h('option', { value: k }, a.nome)));
    calc();
    return h('div', { class: 'ca-form' }, h('label', { class: 'ca-campo' }, h('b', null, 'Atividade'), selAnexo),
      ent('mes', 'Receita deste mês (R$)', 'Quanto a empresa vendeu ou faturou no mês.'), ent('rbt12', 'Receita dos últimos 12 meses (R$)', 'Soma das vendas dos 12 meses anteriores.'), folhaBox, res);
  };
  const abrirSobre = () => folha('Sobre o escritório', 'conf', h('div', { class: 'ca-card ca-sobre' }, h('b', null, escritorio || ''), h('p', null, marca?.boas_vindas || '')));
  const proxG = [...aberto].filter((g) => g.venc && g.venc >= hoje).sort((a, b) => a.venc.localeCompare(b.venc))[0] || null;
  const pedAbertos = D.pedidosTodos.filter((x) => x.status !== 'concluido').length;
  const pedNovos = D.pedidosTodos.filter((x) => !x.visto).length;
  const comNovos = D.comunicados.filter((c) => !c.visto).length;
  const aguard = montarAgenda(D).flatMap((M) => M.itens).filter((x) => x.prevista && !x.honor && x.data >= hoje && x.data <= em7).length;
  const prox2 = proximos2dias(D);
  const em3 = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  const honAviso = montarAgenda(D).flatMap((M) => M.itens).find((x) => (x.honor || x.guia?.tipo === 'honorario') && x.sit[1] !== 'ok' && x.data >= hoje && x.data <= em3);
  // PC: tudo numa tela só, compacto (valores em linha, guias à esquerda, comunicados e documentos à direita)
  const comNovosF = () => D.comunicados.filter((c) => !c.visto).length;
  // Documentos: tudo o que é arquivo num lugar só
  const abrirDocs = () => folha('Documentos', 'doc', h('div', { class: 'ca-svs' },
    servico('doc-receb', 'caixa', 'Recebidos', 'declarações e recibos', abrirReceb, D.recebidos.filter((x) => !x.visto).length),
    servico('doc-enviar', 'enviar', 'A enviar', 'o escritório pediu', abrirEnviar, D.enviar.filter((x) => x.status === 'aberto').length),
    servico('doc-cert', 'cert', 'Certidões', 'pedir e baixar', abrirCert, D.certidoes.filter((x) => !x.visto).length),
    servico('doc-holer', 'doc', 'Holerites e DP', 'folha e pedidos', abrirHolerites, D.holerites.filter((x) => !x.visto).length),
    servico('doc-proc', 'tarefa', 'Processos', 'acompanhe aqui', abrirProcessos, D.processos.filter((x) => !x.visto).length),
    servico('doc-arq', 'arquivo', 'Arquivo', 'contrato, alvará…', abrirArq, D.arquivo.filter((x) => !x.visto).length),
    servico('doc-certdig', 'lock', 'Certificado digital', 'pedir ao escritório', abrirCertDig)));
  // resumo do topo, em português: tudo em dia ou quanto há em aberto
  const resumo = (cls) => {
    const venc = aberto.filter((g) => g.venc && g.venc < hoje);
    return h('button', { type: 'button', class: 'ca-resumo ' + cls, id: 'ca-resumo', onclick: () => (proxG ? ctx.abrirGuia(proxG) : abrirPagar()) },
      h('span', { class: 'ca-rs-t' }, h('small', null, aberto.length ? `${aberto.length} guia${aberto.length > 1 ? 's' : ''} em aberto` : 'Tudo em dia'),
        h('strong', { id: 'ca-aberto' }, aberto.length ? brl(soma(aberto)) : 'Nenhuma guia em aberto'),
        venc.length ? h('span', { class: 'ca-rs-venc' }, `${brl(soma(venc))} vencido`) : null),
      proxG ? h('span', { class: 'ca-rs-prox', id: 'ca-prox' }, h('small', null, 'Próximo vencimento'), h('b', null, `${proxG.titulo} · ${proxG.venc === hoje ? 'hoje' : dmy(proxG.venc).slice(0, 5)}`)) : null);
  };
  const avisos = () => [
    honAviso ? h('button', { type: 'button', class: 'ca-card ca-agav ca-honav', id: 'ca-honav', onclick: () => (honAviso.guia ? ctx.abrirGuia(honAviso.guia) : abrirHon()) }, icon('tag', 16), h('span', null, `Seu honorário vence ${honAviso.data === hoje ? 'hoje' : 'em ' + dmy(honAviso.data)}${honAviso.guia?.valor != null ? ' · ' + brl(honAviso.guia.valor) : ''}. `, h('u', null, D.pix ? 'Pagar com Pix' : 'Ver'))) : null,
    aguard ? h('button', { type: 'button', class: 'ca-card ca-agav', id: 'ca-agav', onclick: abrirAgenda }, icon('clock', 16), h('span', null, `${aguard} guia${aguard > 1 ? 's' : ''} vence${aguard > 1 ? 'm' : ''} nos próximos dias e ainda não chegou. `, h('u', null, 'Ver agenda'))) : null];
  // as três ações principais
  const acao3 = (k, ic, t, sub, f, n = 0) => h('button', { type: 'button', class: 'ca-acao', id: 'ca-sv-' + k, onclick: f }, h('span', { class: 'ca-acao-ic' }, icon(ic, 20)), h('span', null, h('b', null, t), h('small', null, sub)), n ? h('span', { class: 'ca-n' }, String(n)) : null);
  const acoes = () => h('div', { class: 'ca-acoes' }, acao3('nota', 'nfse', 'Solicitar NFS-e', 'nota fiscal de serviço', abrirNovaNota), acao3('pedido', 'enviar', 'Fazer um pedido', 'ao escritório', abrirNovoPedido), acao3('msg', 'msg', 'Falar com o escritório', 'mensagens', abrirMsg, D.mensagens));
  // atividade: o que aconteceu por último, numa lista só (o que pede ação vem primeiro)
  const atividade = () => {
    const L = [];
    for (const x of D.enviar.filter((y) => y.status === 'aberto')) L.push({ p: 0, d: x.criado_em, ic: 'enviar', t: x.titulo, sub: `O escritório pediu${x.venc ? ' · prazo ' + dmy(x.venc) : ''}`, pill: ['Pendente', 'ab'], nv: !x.visto, f: () => (api ? responder(x) : abrirEnviar()) });
    for (const g of D.pagar.slice(0, 12)) L.push({ p: 1, d: g.criado_em || g.venc, ic: g.tipo === 'honorario' ? 'tag' : 'pagar', t: g.titulo, sub: [g.venc ? 'vence ' + dmy(g.venc) : '', g.valor != null ? brl(g.valor) : ''].filter(Boolean).join(' · '), pill: sitG(g), nv: !g.visto, f: () => ctx.abrirGuia(g) });
    for (const x of D.pedidosTodos.slice(0, 12)) L.push({ p: 1, d: x.respondido_em || x.criado_em, ic: x.tipo === 'nota' ? 'nfse' : x.tipo === 'certidao' ? 'cert' : 'enviar', t: x.titulo, sub: (x.tipo === 'nota' ? 'Nota fiscal' : x.tipo === 'certidao' ? 'Certidão' : 'Pedido') + ' · ' + dmy(x.criado_em), pill: sitTxt(x), nv: !x.visto, f: () => ctx.abrirPedido(x) });
    for (const x of D.notas.filter((y) => !y.do_cliente).slice(0, 6)) L.push({ p: 1, d: x.criado_em, ic: 'nfse', t: x.titulo, sub: 'Nota fiscal · ' + dmy(x.criado_em), nv: !x.visto, f: () => abrirNotas() });
    for (const x of D.recebidos.slice(0, 6)) L.push({ p: 1, d: x.criado_em, ic: 'caixa', t: x.titulo, sub: 'Documento recebido · ' + dmy(x.criado_em), nv: !x.visto, f: () => abrirReceb() });
    L.sort((a, b) => a.p - b.p || String(b.d || '').localeCompare(String(a.d || '')));
    // 1.31: na tela inicial só as 3 primeiras; "Ver todas" abre a lista inteira
    const linha = (x) => h('button', { type: 'button', class: 'ca-ativ-l' + (x.nv && !preview ? ' nv' : ''), onclick: x.f },
      h('span', { class: 'ca-ativ-ic' }, icon(x.ic, 16)), h('span', { class: 'ca-ativ-tx' }, h('b', null, x.t), h('small', null, x.sub)),
      x.pill ? h('span', { class: 'ca-pill ' + x.pill[1] }, x.pill[0]) : null);
    const verTodas = () => folha('Atividade', 'pend', h('div', { class: 'ca-card ca-ativ' }, ...L.slice(0, 40).map(linha)));
    return h('div', { class: 'ca-card ca-ativ', id: 'ca-ativ' }, h('div', { class: 'ca-ativ-cab' }, h('b', null, 'Atividade'), L.length > 3 ? h('button', { type: 'button', class: 'ca-lnk ca-vertodas', id: 'ca-ativ-todas', onclick: verTodas }, `Ver todas (${L.length})`) : null),
      L.length ? h('div', null, ...L.slice(0, 3).map(linha))
        : h('p', { class: 'ca-mut ca-ativ-vz' }, 'Nada por aqui ainda. Quando o escritório enviar guias, notas ou documentos, eles aparecem aqui.'));
  };
  // alerta de faturamento na tela inicial (troca de faixa do Simples, limite do MEI): busca uma vez por abertura do app
  let fatCache = null;
  const alertaFat = () => {
    const box = h('div', { id: 'ca-fat-alerta' });
    if (preview || !api?.faturamento) return box;
    (fatCache ||= api.faturamento().then((d) => resumoFaturamento(d)).catch(() => null)).then((R) => {
      const a = R?.alertas?.[0]; if (!a) return;
      box.replaceChildren(h('button', { type: 'button', class: 'fat-alerta ' + a.nivel, onclick: () => abrirFaturamento() }, icon('alerta', 16), h('span', null, a.texto, ' ', h('b', null, 'Ver faturamento'))));
    });
    return box;
  };
  // comunicados do escritório: os 2 mais recentes, e "Ver todos"
  const comunicadosIni = () => {
    const l = D.comunicados || []; if (!l.length) return null;
    return h('div', { class: 'ca-card ca-ativ', id: 'ca-coms-ini' }, h('div', { class: 'ca-ativ-cab' }, h('b', null, 'Comunicados'), l.length > 2 ? h('button', { type: 'button', class: 'ca-lnk ca-vertodas', id: 'ca-coms-todos', onclick: () => abrirComs() }, `Ver todos (${l.length})`) : null),
      h('div', null, ...l.slice(0, 2).map((c) => h('button', { type: 'button', class: 'ca-ativ-l' + (!c.visto && !preview ? ' nv' : ''), onclick: () => abrirCom(c) },
        h('span', { class: 'ca-ativ-ic' }, icon('sino', 16)), h('span', { class: 'ca-ativ-tx' }, h('b', null, c.titulo), h('small', null, 'Comunicado · ' + dmy(c.criado_em)))))));
  };
  const inicioPc = () => h('div', { class: 'ca-pag ca-pcpag ca-novo-ini' }, resumo('pc'), ...avisos(), alertaFat(), acoes(), atividade(), comunicadosIni());
  let topoRef = null;
  const corpoApp = h('div', { class: 'ca-corpo' });
  const navInf = h('div', { class: 'ca-nav' });
  const desenha = () => {
    const naoVistos = (l) => l.filter((x) => !x.visto).length;
    const ini = h('div', { class: 'ca-pag ca-novo-ini' }, resumo('cel ca-sobe'), ...avisos(), alertaFat(), acoes(), atividade(), comunicadosIni());
    // aba Documentos: pagamentos e arquivos, no mesmo desenho dos serviços (ícone, título e subtítulo)
    const n = (x) => x || 0;
    const docs = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-sec' }, 'Pagamentos'),
      h('div', { class: 'ca-svs' }, servico('d-guias', 'pagar', 'Guias', aberto.length ? `${aberto.length} em aberto` : 'tudo em dia', abrirPagar, naoVistos(D.pagar.filter((g) => g.tipo === 'guia'))),
        servico('d-hon', 'tag', 'Honorários', 'do escritório', abrirHon), servico('d-parc', 'parcela', 'Parcelamentos', D.parcelamentos.length ? `${D.parcelamentos.length} ativo${D.parcelamentos.length > 1 ? 's' : ''}` : 'nenhum', abrirParc),
        servico('d-agenda', 'pend', 'Agenda', 'vencimentos', abrirAgenda, prox2)),
      h('div', { class: 'ca-sec' }, 'Arquivos'),
      h('div', { class: 'ca-svs' }, servico('d-notas', 'nfse', 'Notas fiscais', 'emitidas e pedidas', abrirNotas, n(D.notas.filter((x) => !x.visto).length)),
        servico('d-cert', 'cert', 'Certidões', 'pedir e baixar', abrirCert, n(D.certidoes.filter((x) => !x.visto).length)),
        servico('d-holer', 'doc', 'Holerites e DP', 'folha e pedidos', abrirHolerites, naoVistos(D.holerites)),
        servico('d-receb', 'caixa', 'Recebidos', 'declarações e recibos', abrirReceb, naoVistos(D.recebidos)),
        servico('d-arq', 'arquivo', 'Arquivo', 'contrato, alvará…', abrirArq, naoVistos(D.arquivo)),
        servico('d-certdig', 'lock', 'Certificado', 'certificado digital', abrirCertDig)));
    // aba Escritório: conversa, pedidos, processos e a conta
    const simples = /simples/i.test(D.empresa?.regime || emp?.regime || '');
    const esc = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-sec' }, 'Escritório'),
      h('div', { class: 'ca-svs' }, servico('e-msg', 'msg', 'Mensagens', 'falar com o escritório', abrirMsg, D.mensagens),
        servico('e-ped', 'enviar', 'Meus pedidos', pedAbertos ? `${pedAbertos} em andamento` : 'fazer um pedido', abrirPedidos, pedNovos),
        servico('e-proc', 'tarefa', 'Processos', D.processos.length ? `${D.processos.filter((x) => x.status !== 'concluido').length} em andamento` : 'acompanhe aqui', abrirProcessos, naoVistos(D.processos)),
        servico('e-com', 'sino', 'Comunicados', 'avisos do escritório', abrirComs, comNovos),
        servico('e-fat', 'chart', 'Faturamento', simples ? 'mês, 12 meses e faixa' : 'mês e limite do ano', abrirFaturamento),
        servico('e-indique', 'users', 'Indique', 'o escritório', abrirIndique)),
      h('div', { class: 'ca-sec' }, 'Minha conta'),
      h('div', { class: 'ca-lista' },
        h('div', { class: 'ca-li ca-eu' }, h('span', { class: 'ca-av' }, iniciais(nome)), h('span', null, h('b', null, nome || ''), h('small', { class: 'ca-mut' }, escritorio || ''))),
        linha('m-dados', 'users', 'Meus dados', 0, abrirDados),
        marca?.boas_vindas ? linha('m-sobre', 'conf', 'Sobre o escritório', 0, abrirSobre) : null,
        notificacoes ? linha('notif', 'sino', 'Notificações', 0, notificacoes) : null,
        instalar ? linha('instalar', 'celular', 'Instalar no celular', 0, instalar) : null,
        aoSair ? linha('sair', 'sair', 'Sair', 0, aoSair) : null));
    if (pc) { rc(corpoApp, inicioPc()); return; }
    const pagina = { docs, contador: ini, esc }[aba];
    if (dirAba) pagina.classList.add('ca-entra-' + dirAba);
    rc(corpoApp, pagina);
    topoRef?.classList.toggle('ini', aba === 'contador');
    rc(navInf, ...ABAS.map(([k, ic, t]) => h('button', { type: 'button', class: aba === k ? 'on' : '', id: 'ca-aba-' + k, onclick: () => irAba(k) }, icon(ic, 18), h('span', null, t))));
    dirAba = '';
  };
  desenha();
  const ABRIR = { certificado: abrirCertDig, pagar: abrirPagar, agenda: abrirAgenda, certidoes: abrirCert, pedidos: abrirPedidos, notas: abrirNotas, comunicados: abrirComs, mensagens: abrirMsg, recebidos: abrirReceb, enviar: abrirEnviar };
  if (abrirInicial && ABRIR[abrirInicial]) setTimeout(() => ABRIR[abrirInicial](), 0);
  const hr = new Date().getHours();
  const ola = `${hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite'}${nome ? ', ' + String(nome).split(' ')[0] : ''}`;
  const topo = h('header', { class: 'ca-topo ini' },
    h('div', { class: 'ca-marca' }, marca?.logo ? h('img', { class: 'ca-logo', src: marca.logo, alt: escritorio || 'Logo do escritório' }) : h('span', { class: 'ca-mono' }, iniciais(escritorio)), h('b', null, escritorio || 'Seu escritório'), preview ? null : bAtu()),
    h('div', { class: 'ca-ola' }, ola),
    emp ? h('button', { class: 'ca-emp', type: 'button', id: 'ca-emp', onclick: () => { if (empresas.length > 1 && aoTrocar) aoTrocar(); } },
      h('span', null, h('b', null, nomeEmp(emp)), h('small', null, fmtCNPJ(emp.cnpj))), empresas.length > 1 ? h('span', { class: 'ca-troca' }, '⇅') : null) : null);
  topoRef = topo;
  if (pc) {
    const naoVistosPc = (l) => (l || []).filter((x) => !x.visto).length; const simples = /simples/i.test(D.empresa?.regime || emp?.regime || '');
    // só o item aberto fica marcado (ao fechar a tela, volta o Início)
    const item = (k, ic, t, n, abrir) => h('button', { type: 'button', class: 'ca-sn' + (k === 'inicio' ? ' on' : ''), id: 'ca-pc-' + k, onclick: (ev) => { ev.currentTarget.closest('.ca-side')?.querySelectorAll('.ca-sn').forEach((b) => b.classList.toggle('on', b === ev.currentTarget)); abrir(); } }, icon(ic, 18), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null);
    const side = h('aside', { class: 'ca-side' },
      h('div', { class: 'ca-marca' }, marca?.logo ? h('img', { class: 'ca-logo', src: marca.logo, alt: escritorio || 'Logo do escritório' }) : h('span', { class: 'ca-mono' }, iniciais(escritorio)), h('b', null, escritorio || 'Seu escritório')),
      h('nav', null, item('inicio', 'grid', 'Início', 0, () => desenha()), item('pagar', 'pagar', 'A pagar', aberto.length, abrirPagar), item('notas', 'nfse', 'Notas fiscais', D.notas.filter((x) => !x.visto).length, abrirNotas),
        item('pedidos', 'enviar', 'Pedidos', pedNovos, abrirPedidos), item('documentos', 'doc', 'Documentos', D.recebidos.filter((x) => !x.visto).length + D.enviar.filter((x) => x.status === 'aberto').length, abrirDocs),
        item('mensagens', 'msg', 'Mensagens', D.mensagens || 0, abrirMsg),
        h('div', { class: 'ca-snsec' }, 'Escritório'),
        item('comunicados', 'sino', 'Comunicados', comNovos, abrirComs), item('processos', 'tarefa', 'Processos', naoVistosPc(D.processos), abrirProcessos),
        item('faturamento', 'chart', 'Faturamento', 0, abrirFaturamento), item('indique', 'users', 'Indique o escritório', 0, abrirIndique)),
      h('div', { class: 'ca-sfim' }, h('button', { type: 'button', class: 'ca-eu2', id: 'ca-pc-dados', onclick: abrirDados, title: 'Meus dados' }, h('span', { class: 'ca-av' }, iniciais(nome)), h('span', null, h('b', null, nome || ''), h('small', null, 'Meus dados'))),
        aoSair ? h('button', { type: 'button', class: 'ca-sn', id: 'ca-sair', onclick: aoSair }, icon('sair', 18), h('span', null, 'Sair')) : null, h('div', { class: 'ca-by' }, 'by ', h('b', null, h('span', { class: 'ca-by-a' }, 'a'), 'puraweb'))));
    const topoPc = h('header', { class: 'ca-ptopo' }, h('h2', null, `Olá, ${String(nome || '').split(' ')[0]}`, preview ? null : bAtu()),
      emp ? h('button', { class: 'ca-emp', type: 'button', id: 'ca-emp', onclick: () => { if (empresas.length > 1 && aoTrocar) aoTrocar(); } }, h('span', null, h('b', null, nomeEmp(emp)), h('small', null, fmtCNPJ(emp.cnpj))), empresas.length > 1 ? h('span', { class: 'ca-troca' }, '⇅') : null) : null);
    const appPc = h('div', { class: 'ca-app ca-pc' }, side, h('main', { class: 'ca-main' }, topoPc, corpoApp));
    appPc.style.setProperty('--ca-topo', P.topo); appPc.style.setProperty('--ca-dest', P.destaque);
    return appPc;
  }
  // trocar de aba deslizando o dedo para o lado (fora das janelas abertas e dos campos)
  let sx = null, sy = 0;
  corpoApp.addEventListener('touchstart', (e) => { if (e.target.closest('.ca-folha, input, textarea, select, .ca-chips')) { sx = null; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  corpoApp.addEventListener('touchend', (e) => {
    if (sx == null) return; const t = e.changedTouches[0]; const dx = t.clientX - sx; const dy = t.clientY - sy; sx = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6 || corpoApp.querySelector('.ca-folha')) return;
    const i = ABAS.findIndex((a) => a[0] === aba); const j = i + (dx < 0 ? 1 : -1);
    if (ABAS[j]) { try { navigator.vibrate?.(6); } catch { /* */ } irAba(ABAS[j][0]); }
  }, { passive: true });
  const app = h('div', { class: 'ca-app' + (preview ? ' preview' : '') }, topo, corpoApp, navInf, h('div', { class: 'ca-by' }, 'by ', h('b', null, h('span', { class: 'ca-by-a' }, 'a'), 'puraweb')));
  // boas-vindas do escritório: aparece uma vez, no primeiro acesso deste aparelho
  if (!preview && marca?.boas_vindas) { const k = 'apura.cli.bv.' + (escritorio || ''); try { if (!localStorage.getItem(k)) { localStorage.setItem(k, '1'); setTimeout(() => abrirSobre(), 600); } } catch { /* */ } }
  app.style.setProperty('--ca-topo', P.topo); app.style.setProperty('--ca-dest', P.destaque);
  return app;
}

// ------------------------------------------------------------------ o cliente logado (tela inteira, celular primeiro)
const nomeArq = (n) => String(n || 'arquivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
export const caminhoCli = (esc, emp, nome, cli = false) => `${esc}/${emp || 'geral'}/${cli ? 'cli/' : ''}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}-${nomeArq(nome)}`;
// abre o arquivo numa aba nova (a aba abre antes do link, senão o celular bloqueia)
export async function abrirArquivoCli(store, caminho, nome, verSemBaixar = false) {
  const w = window.open('', '_blank');
  try { const url = await store.cliLink(caminho, verSemBaixar ? null : nome); if (w) w.location.href = url; else location.href = url; } catch (e) { if (w) w.close(); toast(e.message); }
}
export function telaClienteApp({ root, S, acessos, sair }) {
  const st = S?.store;
  const mqPc = matchMedia('(min-width: 900px)');
  let ai = 0; let ei = 0;
  try { const g = JSON.parse(localStorage.getItem('apura.cli.sel') || 'null'); if (g) { ai = Math.min(g.a || 0, acessos.length - 1); ei = g.e || 0; } } catch { /* */ }
  // instalável: manifesto e ícone só na área do cliente
  { let m = document.querySelector('link[rel=manifest]'); if (!m) { m = h('link', { rel: 'manifest' }); document.head.appendChild(m); } m.setAttribute('href', '/cliente.webmanifest');
    let t = document.querySelector('link[rel=apple-touch-icon]'); if (!t) { t = h('link', { rel: 'apple-touch-icon' }); document.head.appendChild(t); } t.setAttribute('href', '/assets/cliente-180.png');
    if (!document.querySelector('meta[name=apple-mobile-web-app-title]')) document.head.append(h('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }), h('meta', { name: 'apple-mobile-web-app-title', content: 'Meu contador' })); }
  let pedido = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e; });
  // passo a passo (iPhone ou Android) e, no fim, as notificações
  const pedidoInstalar = (fazer = false) => { if (!fazer) return !!pedido; if (!pedido) return false; return (async () => { pedido.prompt(); let ok = false; try { ok = (await pedido.userChoice)?.outcome === 'accepted'; } catch { /* */ } pedido = null; return ok; })(); };
  const tutorial = () => { const a = acessos[ai] || acessos[0]; tutorialInstalar({ root, P: pal(a?.paleta), store: st, pedidoInstalar }); };
  const instalar = () => tutorial();
  // voltar do celular: fecha a tela aberta (em vez de sair do app)
  addEventListener('popstate', () => { const fs = root.querySelectorAll('.ca-folha'); const f = fs[fs.length - 1]; if (f?._fechar) f._fechar(); });
  // puxar para baixo para atualizar
  const ptr = h('div', { class: 'ca-ptr', 'aria-hidden': 'true' }, h('span', null, '↻'));
  document.body.appendChild(ptr);
  let y0 = null;
  root.addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && !root.querySelector('.ca-folha') ? e.touches[0].clientY : null; }, { passive: true });
  root.addEventListener('touchmove', (e) => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 8) { ptr.style.height = `${Math.min(dy / 2.2, 64)}px`; ptr.classList.toggle('pronto', dy > 130); } }, { passive: true });
  root.addEventListener('touchend', () => { if (y0 == null) return; const ir = ptr.classList.contains('pronto'); ptr.style.height = '0'; ptr.classList.remove('pronto'); y0 = null; if (ir) desenha(); }, { passive: true });
  const desenha = async () => {
    document.body.classList.add('ca-atualizando');
    try { await desenha0(); } finally { document.body.classList.remove('ca-atualizando'); }
  };
  const chamarCli = () => String(S?.perfil?.chamar || acessos[ai]?.nome || 'Cliente').split(' ')[0];
  const desenha0 = async () => {
    const a = acessos[ai]; if (ei >= a.empresas.length) ei = 0;
    const emp = a.empresas[ei];
    const P = pal(a.paleta);
    let meta = document.querySelector('meta[name=theme-color]'); if (!meta) { meta = h('meta', { name: 'theme-color' }); document.head.appendChild(meta); } meta.setAttribute('content', P.topo);
    document.body.className = 'cliente';
    document.title = a.escritorio || 'Área do cliente';
    let dados = null;
    if (st?.cliMeus && emp) { try { const m = await st.cliMeus(emp.id); dados = montarDados(m.itens, m.msgs_nao_lidas, m.agenda || [], m.empresa || null); dados.pix = m.pix || ''; dados.certificado = m.certificado || null; dados.certCliente = m.cert_cliente || null; } catch { dados = null; } }
    const avE = (corpo, abrir) => { if (emp) pushParaEscritorio(st, emp.id, `${chamarCli()} · ${emp.razao}`, corpo, abrir); };
    const up = async (f) => (f ? st.cliUpload(caminhoCli(a.escritorio_id, emp.id, f.name, true), f) : '');
    const api = st?.cliMeus && emp ? {
      baixar: (it, resp) => abrirArquivoCli(st, resp ? it.resposta_arquivo : it.arquivo, resp ? it.resposta_nome : it.arquivo_nome),
      abrir: (it) => abrirArquivoCli(st, it.arquivo, it.arquivo_nome, true),
      verArq: (c, n) => abrirArquivoCli(st, c, n, true),
      baixarArq: (c, n) => abrirArquivoCli(st, c, n),
      textoArq: async (c) => new TextDecoder().decode(await st.cliBytes(c)),
      ver: (ids) => st.cliVer(ids),
      // certificado digital enviado pelo próprio cliente (vai direto ao servidor; ninguém baixa nem vê a senha)
      certEnviar: async (f, senha) => {
        const r = await st.certClienteEnviar(emp.id, new Uint8Array(await f.arrayBuffer()), senha);
        await st.cliPedir(emp.id, { tipo: 'pedido', titulo: 'Certificado digital enviado para aprovação', texto: `${r.titular || 'Certificado'} · válido até ${String(r.validade || '').split('-').reverse().join('/')}. Aprove em Clientes e acessos › empresa › Certificado digital.`, dados: { assunto: 'Certificado digital', cert: 'enviado', anexos: [] } }).catch(() => {});
        avE('Certificado digital enviado para aprovação', 'pedidos'); return r;
      },
      certRemover: async () => {
        await st.certClienteRemover(emp.id);
        await st.cliPedir(emp.id, { tipo: 'pedido', titulo: 'Certificado digital removido pelo cliente', texto: 'O cliente removeu o certificado digital que ele mesmo enviou. A emissão automática de NFS-e fica parada até um novo certificado.', dados: { assunto: 'Certificado digital', cert: 'removido', anexos: [] } }).catch(() => {});
        avE('Certificado digital removido pelo cliente', 'pedidos');
      },
      pagar: async (it, f) => { const c = await up(f); await st.cliPagar(it.id, c, f?.name || ''); avE(`Guia paga: ${it.titulo}${f ? ' · com comprovante' : ''}`, 'guias'); },
      responder: async (it, t, fs = []) => {
        const l = Array.isArray(fs) ? fs : fs ? [fs] : [];
        const c = await up(l[0]); await st.cliResponder(it.id, t, c, l[0]?.name || ''); avE(`Documento enviado: ${it.titulo}`, 'solic');
        for (const f of l.slice(1)) { const c2 = await up(f); await st.cliEnviarMsg(emp.id, `Também para “${it.titulo}”`, c2, f.name); }
      },
      nfseAuto: st.nfseAuto ? (item) => st.nfseAuto(emp.id, item) : null,
      faturamento: st.cliFaturamento ? () => st.cliFaturamento(emp.id) : null,
      nfseXml: async (chave) => { const r = await st.cliNfseXml(emp.id, chave); if (r?.xml_gz) return gunzipB64(r.xml_gz); if (r?.xml_path) return new TextDecoder().decode(await st.cliBytes(r.xml_path)); throw new Error('O XML desta nota não está guardado.'); },
      pedir: async (p, fs = [], op = {}) => { const anexos = []; for (const f of fs) anexos.push({ a: await up(f), n: f.name, ...(f.compra ? { compra: true } : {}) }); const novo = await st.cliPedir(emp.id, { ...p, dados: { ...(p.dados || {}), anexos } }); if (op.semAviso) return novo; avE(`${p.tipo === 'nota' ? 'Pedido de nota fiscal' : p.tipo === 'certidao' ? 'Pedido de certidão' : 'Novo pedido'}: ${p.titulo}`, 'pedidos'); return novo; },
      msgs: () => st.cliMsgs(emp.id),
      enviarMsg: async (t, f) => { const c = await up(f); await st.cliEnviarMsg(emp.id, t, c, f?.name || ''); avE(t ? `Mensagem: ${t.slice(0, 120)}` : `Enviou um arquivo: ${f?.name || ''}`, 'msgs'); },
      salvarNome: async (n) => { await S.real.salvarChamar(n); S.perfil = { ...(S.perfil || {}), chamar: n }; },
      trocarSenha: (s1) => S.real.definirSenha(s1),
    } : null;
    ultimo = Date.now();
    try { if (a.endereco) localStorage.setItem('apura.cli.end', a.endereco); } catch { /* */ }
    const chamar = S?.perfil?.chamar || a.nome;
    rc(root, h('div', { class: 'ca-tela' + (mqPc.matches ? ' pc' : '') }, appCliente({ marca: { logo: a.logo, paleta: a.paleta, horario: a.horario, boas_vindas: a.boas_vindas || '' }, escritorio: a.escritorio, empresas: a.empresas, empresaId: emp?.id, nome: chamar, dados, api, recarregar: desenha, aoSair: sair, instalar: instalado() ? null : instalar, notificacoes: () => tutorialInstalar({ root, P: pal(a.paleta), store: st, pedidoInstalar }), pc: mqPc.matches,
      aoTrocar: () => trocar(), abrirInicial: abrirLink })));
    abrirLink = null;
  };
  const trocar = () => {
    const ops = acessos.flatMap((a, x) => a.empresas.map((e, y) => [x, y, a, e]));
    const fechar = abrirModal('Escolher a empresa', [h('div', { class: 'ca-escolha' }, ...ops.map(([x, y, a, e]) => h('button', { type: 'button', class: 'ca-op' + (x === ai && y === ei ? ' on' : ''), onclick: () => { ai = x; ei = y; try { localStorage.setItem('apura.cli.sel', JSON.stringify({ a: ai, e: ei })); } catch { /* */ } fechar(); desenha(); } },
      h('b', null, nomeEmp(e)), h('small', null, `${fmtCNPJ(e.cnpj)}${acessos.length > 1 ? ' · ' + a.escritorio : ''}`))))]);
  };
  // celular × computador: redesenha só fora da impressão e sem tela aberta por cima (o Chrome mede a página no tamanho
  // do papel ao imprimir; antes isso redesenhava o app e fechava a nota aberta)
  let imprimindo = false; let pc0 = mqPc.matches;
  addEventListener('beforeprint', () => { imprimindo = true; });
  addEventListener('afterprint', () => { imprimindo = false; setTimeout(() => { if (mqPc.matches !== pc0 && !root.querySelector('.ca-folha')) { pc0 = mqPc.matches; desenha(); } }, 300); });
  mqPc.addEventListener?.('change', () => { if (imprimindo || matchMedia('print').matches || root.querySelector('.ca-folha') || mqPc.matches === pc0) return; pc0 = mqPc.matches; desenha(); });
  // volta ao app (celular): atualiza sozinho, se nenhuma tela estiver aberta por cima
  let ultimo = Date.now();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - ultimo > 30000 && !root.querySelector('.ca-folha')) desenha(); });
  // link do aviso (…/cliente/escritorio?abrir=notas) abre direto na tela certa
  let abrirLink = (() => { try { return new URLSearchParams(location.search).get('abrir'); } catch { return null; } })();
  // primeiro acesso: como o cliente quer ser chamado
  // primeira vez no celular: passo a passo para instalar e ligar as notificações (uma vez só)
  const jaViu = () => { try { return localStorage.getItem('apura.cli.tutorial') === '1'; } catch { return true; } };
  const depoisNome = async () => { await desenha(); if (!jaViu() && !mqPc.matches && !(instalado() && pushEstado() === 'ligado') && !window.__teste) tutorial(); };
  if (S?.real && !S.perfil?.chamar) perguntarNomeCli({ root, S, acessos, depois: depoisNome }); else { desenha(); if (S?.real && !jaViu() && instalado() && pushEstado() === 'pedir' && !window.__teste) setTimeout(tutorial, 900); }
}
function perguntarNomeCli({ root, S, acessos, depois }) {
  const a = acessos[0]; const P = pal(a.paleta);
  const inp = h('input', { class: 'ca-in', id: 'ca-nome', maxlength: 40, value: String(a.nome || '').split(' ')[0], placeholder: 'Seu nome ou apelido' });
  const err = h('small', { class: 'ca-mut', style: { color: '#B42318', minHeight: '16px' } });
  const ok = async () => {
    const v = inp.value.trim(); if (v.length < 2) { err.textContent = 'Escreva como quer ser chamado.'; return; }
    bt.disabled = true; try { await S.real.salvarChamar(v); S.perfil = { ...(S.perfil || {}), chamar: v }; } catch { /* segue mesmo sem salvar */ } depois();
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
  const bt = h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-nome-ok', onclick: ok }, 'Continuar');
  const tela = h('div', { class: 'ca-boas' }, h('div', { class: 'ca-boasc' },
    h('div', { class: 'ca-marca' }, a.logo ? h('img', { class: 'ca-logo', src: a.logo, alt: a.escritorio }) : h('span', { class: 'ca-mono' }, iniciais(a.escritorio)), h('b', null, a.escritorio)),
    h('h2', null, 'Boas-vindas!'), h('p', { class: 'ca-mut' }, 'Como você quer ser chamado?'), inp, err, bt, h('div', { class: 'ca-by' }, 'by ', h('b', null, h('span', { class: 'ca-by-a' }, 'a'), 'puraweb'))));
  tela.style.setProperty('--ca-topo', P.topo); tela.style.setProperty('--ca-dest', P.destaque);
  document.body.className = 'cliente';
  rc(root, tela); setTimeout(() => inp.focus(), 50);
}

// ------------------------------------------------------------------ escritório: telas do departamento Área do Cliente
function precisaEscritorio(S, cabecalho, titulo) {
  if (S.escritorio) return null;
  const escs = S.escritorios || [];
  if (!escs.length) return h('div', null, cabecalho(titulo, 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Nenhum escritório ainda'), h('p', null, 'A Área do Cliente é de cada escritório. Crie o seu escritório no menu do escritório e cadastre as empresas.')));
  // um cartão por escritório, com o que há de novo em cada um
  const cartoes = escs.map((e) => {
    const info = h('small', { class: 'muted' }, 'Carregando…');
    const qtd = (S.todasEmpresas || []).filter((x) => x.meuEscritorio === e.id).length;
    S.store.cliResumo?.(e.id).then((r) => { const nv = Object.values(r?.novas || {}).reduce((t, n) => t + (Number(n) || 0), 0); const l = [r?.pedidos ? `${r.pedidos} pedido${r.pedidos > 1 ? 's' : ''}` : '', r?.mensagens ? `${r.mensagens} mensage${r.mensagens > 1 ? 'ns' : 'm'}` : '', nv ? `${nv} novidade${nv > 1 ? 's' : ''}` : ''].filter(Boolean); info.textContent = l.length ? l.join(' · ') : 'Tudo em dia'; info.className = l.length ? 'cli-escnv' : 'muted'; }).catch(() => { info.textContent = ''; });
    return h('button', { type: 'button', class: 'cli-esc', id: 'cli-esc-' + e.id, onclick: () => S.escolherEscritorio?.(e.id) }, h('span', { class: 'cli-escm' }, iniciais(e.nome)), h('span', null, h('b', null, e.nome), h('small', { class: 'muted' }, `${qtd} empresa${qtd === 1 ? '' : 's'}`), info), h('span', { class: 'cli-ir' }, '›'));
  });
  return h('div', null, cabecalho('Área do Cliente', 'Escolha o escritório para atender os clientes dele'), h('div', { class: 'cli-escs' }, ...cartoes));
}
const prontoPrevia = montarDados([
  { id: 'p1', tipo: 'guia', titulo: 'DAS · Simples Nacional', venc: '2026-12-22', comp: '2026-11', valor: 544.5, status: 'aberto', visto: true, hist: ['Enviado 15/12', 'Visto 16/12'] },
  { id: 'p2', tipo: 'honorario', titulo: 'Honorário mensal', venc: '2026-12-10', comp: '2026-11', valor: 740, status: 'pago', visto: true, hist: ['Enviado', 'Visto', 'Comprovante'] },
  { id: 'p3', tipo: 'solicitacao', titulo: 'Extrato bancário de novembro', venc: '2027-01-05', status: 'aberto', visto: true },
  { id: 'p4', tipo: 'recebido', titulo: 'PGDAS · Recibo de entrega', criado_em: '2026-12-07', visto: false },
  { id: 'p5', tipo: 'comunicado', titulo: 'Recesso de fim de ano', criado_em: '2026-12-18', visto: false }], 2);

export async function viewCliInicio({ S, cabecalho, irEsc }) {
  const sem = precisaEscritorio(S, cabecalho, 'Área do Cliente'); if (sem) return sem;
  const fixas = await gerarFixas(S).catch(() => 0); if (fixas) toast(`${fixas} pedido${fixas > 1 ? 's' : ''} fixo${fixas > 1 ? 's' : ''} do mês enviado${fixas > 1 ? 's' : ''} aos clientes.`);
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
            h('li', null, 'Você manda o convite pelo WhatsApp ou por e-mail, daqui mesmo. O cliente toca no link e cria a senha.'),
            h('li', null, 'No celular, ele instala pelo navegador: o ícone fica na tela inicial.'))),
        h('div', { class: 'card cli-card' }, h('div', { class: 'cli-ch' }, h('h3', null, 'Acompanhamento'),
          pushEstado() !== 'sem' && pushEstado() !== 'instalar' ? h('button', { class: 'btn ghost sm', id: 'cli-notif-on', title: 'Pedidos, mensagens e guias pagas chegam como notificação, no computador e no celular', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await ativarPush(S.store, 'contador'); b.textContent = '✓ Avisos ativados'; toast('Avisos ativados neste aparelho.'); } catch (er) { if (S.pedirNotificacoes && (await S.pedirNotificacoes()) === 'granted') { b.textContent = '✓ Avisos com o apura. aberto'; toast(er.message); } else { toast(er.message); b.disabled = false; } } } }, pushEstado() === 'ligado' ? '🔔 Avisos neste aparelho' : '🔔 Avisar neste aparelho') : null),
          await pendenciasCli(S, irEsc)),
        h('div', { class: 'card cli-card', id: 'cli-cobrar' }, h('h3', null, 'Cobrar hoje'), h('p', { class: 'small muted', style: { margin: '-4px 0 8px' } }, 'Guias e honorários em aberto que vencem em até 2 dias. O botão abre o WhatsApp com o lembrete pronto.'), await cobrarHoje(S))),
      h('div', { class: 'cli-prev' }, h('small', { class: 'muted' }, 'Prévia do app do cliente · dados de exemplo'),
        celPrevia(appCliente({ marca, escritorio: esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true })))));
}

// 1.31: a prévia roda dentro de uma "tela de celular" de verdade (iframe com a largura do aparelho),
// assim valem as mesmas regras do app no celular: nada cortado, sem barras e com o menu de baixo fixo
function celPrevia(inicial) {
  const fr = h('iframe', { class: 'cli-cel-fr', title: 'Prévia do app do cliente', tabindex: '-1',
    srcdoc: '<!doctype html><html lang="pt-BR" class="ca-modoapp"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/app.css"><style>html,body{margin:0;min-height:100%;background:#F3F4F7;scrollbar-width:none}body::-webkit-scrollbar{display:none}.ca-tela{min-height:100vh}</style></head><body></body></html>' });
  const cel = h('div', { class: 'cli-cel' }, fr);
  let atual = inicial || null; let pronto = false;
  const colocar = () => { const d = fr.contentDocument; if (!d?.body || !atual) return; d.body.replaceChildren(d.adoptNode(h('div', { class: 'ca-tela' }, atual))); };
  fr.addEventListener('load', () => { pronto = true; colocar(); });
  cel.mostrar = (node) => { atual = node; if (pronto) colocar(); };
  return cel;
}

export async function viewCliMarca({ S, cabecalho, irEsc }) {
  const sem = precisaEscritorio(S, cabecalho, 'Marca do escritório'); if (sem) return sem;
  const atual = await S.store.clienteMarca(S.escritorio);
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio);
  const st = { logo: atual.logo || '', paleta: atual.paleta || 'azul', nome: atual.nome || '', endereco: atual.endereco || '', pix: atual.pix || '', boas_vindas: atual.boas_vindas || '' };
  const hor = { ini: '08:00', fim: '18:00', dias: [1, 2, 3, 4, 5], ...(atual.horario || {}) };
  const horAntes = JSON.stringify(atual.horario || {});
  const prev = celPrevia();
  const opcoes = h('div', { class: 'cli-pals' });
  const fotoBox = h('div');
  const err = h('div', { class: 'small', style: { color: '#B42318', minHeight: '16px' } });
  const desenha = () => {
    prev.mostrar(appCliente({ marca: st, escritorio: st.nome || esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true }));
    rc(opcoes, ...Object.entries(PALETAS).map(([k, p]) => h('button', { type: 'button', class: 'cli-pal' + (st.paleta === k ? ' on' : ''), id: 'pal-' + k, onclick: () => { st.paleta = k; desenha(); } },
      h('span', { class: 'cli-sw' }, h('i', { style: { background: p.topo } }), h('i', { style: { background: p.destaque } })), h('span', null, p.nome), st.paleta === k ? h('span', { class: 'cli-okp' }, '✓') : null)));
    rc(fotoBox, h('div', { class: 'cli-logo' },
      st.logo ? h('img', { src: st.logo, alt: 'Logo do escritório' }) : h('span', { class: 'cli-semlogo' }, iniciais(esc?.nome)),
      h('div', null, h('b', null, st.logo ? 'Logo do escritório' : 'Nenhuma logo enviada'), h('small', { class: 'muted' }, 'PNG, JPG ou WebP. Ela é reduzida para caber no topo do app.'),
        h('div', { class: 'cli-lacts' }, h('label', { class: 'btn ghost sm', for: 'cli-logo-in' }, st.logo ? 'Trocar logo' : 'Enviar logo'), st.logo ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { st.logo = ''; desenha(); } }, 'Tirar logo') : null))));
  };
  const input = h('input', { type: 'file', id: 'cli-logo-in', accept: 'image/png,image/jpeg,image/webp', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; err.textContent = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { err.textContent = 'A imagem passa de 5 MB. Envie uma menor.'; return; }
    try { st.logo = await reduzirLogo(f); desenha(); } catch { err.textContent = 'Não consegui ler essa imagem. Envie um PNG ou JPG.'; }
  } });
  let tNome = null; const nomeT = () => { clearTimeout(tNome); tNome = setTimeout(desenha, 250); };
  desenha();
  const salvar = async (b) => { b.disabled = true; try { await S.store.salvarClienteMarca(S.escritorio, st.logo, st.paleta); if (S.store.cliMarcaNome && st.nome !== (atual.nome || '')) await S.store.cliMarcaNome(S.escritorio, st.nome); if (S.store.cliEndereco && st.endereco !== (atual.endereco || '')) { await S.store.cliEndereco(S.escritorio, st.endereco); atual.endereco = st.endereco; } if (S.store.cliMarcaHorario && JSON.stringify(hor) !== horAntes) await S.store.cliMarcaHorario(S.escritorio, hor); if (S.store.cliMarcaPix && st.pix !== (atual.pix || '')) { await S.store.cliMarcaPix(S.escritorio, st.pix); atual.pix = st.pix; } if (S.store.salvarBoasVindas && st.boas_vindas !== (atual.boas_vindas || '')) { await S.store.salvarBoasVindas(S.escritorio, st.boas_vindas); atual.boas_vindas = st.boas_vindas; } atual.nome = st.nome; toast('Marca salva. O app dos clientes já mostra a nova marca.'); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
  const bSalvar = h('button', { class: 'btn primary', id: 'cli-marca-salvar', onclick: () => salvar(bSalvar) }, 'Salvar marca');
  return h('div', null,
    cabecalho('Marca do escritório', 'O que o cliente vê no topo do app. O desenho do app é o mesmo para todos.', [bSalvar]),
    h('div', { class: 'cli-grid' },
      h('div', null,
        h('div', { class: 'card cli-card' }, h('h3', null, 'Nome no app'), h('input', { class: 'input', id: 'cli-nome-app', maxlength: 80, value: st.nome, placeholder: esc?.nome || 'Ex.: BS Contabilidade', oninput: (e) => { st.nome = e.target.value; nomeT(); } }),
          h('small', { class: 'muted' }, 'Aparece no topo do app e no aviso do WhatsApp (“… acabou de enviar uma guia”). Vazio: usa o nome do escritório.')),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Endereço do app'),
          h('div', { class: 'cli-end' }, h('span', { class: 'muted' }, `${location.host || 'apuraweb.com.br'}/cliente/`), h('input', { class: 'input', id: 'cli-endereco', maxlength: 40, value: st.endereco, placeholder: slug(st.nome || esc?.nome || ''), oninput: (e) => { e.target.value = e.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''); st.endereco = e.target.value; } }),
            h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => { const e = st.endereco || ''; if (!e) { toast('Escreva o endereço e salve a marca.'); return; } try { await navigator.clipboard.writeText(`${location.origin}/cliente/${e}`); toast('Link copiado.'); } catch { toast(`${location.origin}/cliente/${e}`); } } }, 'Copiar link')),
          h('small', { class: 'muted' }, 'Mande este link aos clientes: o login já abre com a logo, as cores e o nome do escritório. Só letras minúsculas, números e hífen.')),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Pix do escritório'), h('input', { class: 'input', id: 'cli-pix', maxlength: 140, value: st.pix, placeholder: 'CNPJ, e-mail, telefone ou chave aleatória', oninput: (e) => { st.pix = e.target.value.trim(); } }),
          h('small', { class: 'muted' }, 'Aparece nos honorários do app: o cliente toca em “Copiar Pix” e paga pelo banco.')),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Mensagem de boas-vindas'), h('textarea', { class: 'input', id: 'cli-boasvindas', rows: 4, maxlength: 1500, placeholder: 'Ex.: Seja bem-vindo! Aqui você recebe suas guias, pede notas e fala com a gente. Atendemos de segunda a sexta, das 8h às 18h.', oninput: (e) => { st.boas_vindas = e.target.value; } }, st.boas_vindas),
          h('small', { class: 'muted' }, 'O cliente vê no primeiro acesso e depois em Escritório › Sobre o escritório.')),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Horário de atendimento'),
          h('div', { class: 'cli-dias' }, ...['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d, k) => h('label', { class: 'cli-dia' }, h('input', { type: 'checkbox', checked: hor.dias.includes(k), onchange: (e) => { hor.dias = e.target.checked ? [...new Set([...hor.dias, k])].sort() : hor.dias.filter((x) => x !== k); } }), h('span', null, d)))),
          h('div', { class: 'cli-agadd' }, h('span', { class: 'small' }, 'das'), h('input', { class: 'input cli-ins', type: 'time', id: 'cli-h-ini', value: hor.ini, style: { width: '110px' }, oninput: (e) => { hor.ini = e.target.value; } }), h('span', { class: 'small' }, 'às'), h('input', { class: 'input cli-ins', type: 'time', id: 'cli-h-fim', value: hor.fim, style: { width: '110px' }, oninput: (e) => { hor.fim = e.target.value; } })),
          h('small', { class: 'muted' }, 'Fora do horário, o cliente vê nas mensagens que o escritório responde no próximo horário de atendimento.')),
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
        h('td', null, h('b', null, a.nome), h('div', { class: 'small muted' }, a.email + (a.whatsapp ? ` · WhatsApp ${foneTxt(a.whatsapp)}` : ''))),
        h('td', null, es.length ? `${nomeEmp(es[0])}${es.length > 1 ? ` + ${es.length - 1}` : ''}` : h('span', { class: 'muted' }, '—')),
        h('td', null, a.ativo === false ? h('span', { class: 'chip' }, 'Pausado') : a.vinculado ? h('span', { class: 'chip ok' }, 'Já entrou') : h('span', { class: 'chip warn' }, 'Convite pendente')),
        h('td', { class: 'r' }, h('button', { class: 'btn ghost sm', onclick: () => formAcesso({ S, emps, a, depois: recarregar }) }, 'Alterar'),
          a.ativo === false ? null : h('button', { class: 'btn ghost sm', id: 'cli-conv-' + a.id, onclick: () => passoConvite({ S, a, novo: true }) }, a.vinculado ? 'Nova senha' : 'Convite')));
    }))))
    : h('div', { class: 'vazio2' }, icon('users', 26), h('b', null, 'Nenhum acesso ainda'), h('p', null, 'Cadastre o primeiro cliente: o nome, o e-mail e quais empresas do escritório ele vê.'));
  return h('div', null, cabecalho('Acessos dos clientes', 'Quem entra na área do cliente e quais empresas cada um vê', [novo]), lista,
    h('div', { class: 'small muted', style: { marginTop: '12px' } }, 'O cliente vê só as empresas marcadas para ele. Quem cria e altera acessos: o dono do escritório e quem pode convidar pessoas.'));
}
function formAcesso({ S, emps, a = null, depois }) {
  const st = { id: a?.id || null, nome: a?.nome || '', email: a?.email || '', whatsapp: a?.whatsapp || '', empresas: new Set(a?.empresas || []), ativo: a ? a.ativo !== false : true };
  let q = '';
  const err = h('div', { class: 'small', id: 'cli-err', style: { color: '#B42318', minHeight: '16px' } });
  const box = h('div', { class: 'cli-emps' });
  const cont = h('small', { class: 'muted' });
  const desenhaEmps = () => {
    const l = emps.filter((e) => !q || nomeEmp(e).toLowerCase().includes(q) || String(e.cnpj).includes(q.replace(/\D/g, '') || '#'));
    rc(box, ...l.map((e) => h('label', { class: 'cli-emp' }, h('input', { type: 'checkbox', checked: st.empresas.has(e.id), onchange: (ev) => { ev.target.checked ? st.empresas.add(e.id) : st.empresas.delete(e.id); cont.textContent = `${st.empresas.size} marcada${st.empresas.size === 1 ? '' : 's'}`; } }),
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
    const wz = String(st.whatsapp || '').replace(/\D/g, '');
    if (wz && (wz.length < 10 || wz.length > 13)) { err.textContent = 'WhatsApp inválido: use DDD + número, ex.: (83) 99999-0000.'; return; }
    try {
      const id = await S.store.salvarClienteAcesso(S.escritorio, { ...st, empresas: [...st.empresas] });
      if (S.store.cliWhats && wz !== (a?.whatsapp || '')) await S.store.cliWhats(id, wz).catch((e) => toast(e.message));
      fechar(); depois?.();
      if (!a || a.email !== st.email.trim().toLowerCase()) passoConvite({ S, a: { id, nome: st.nome.trim(), email: st.email.trim().toLowerCase(), whatsapp: wz }, novo: true }); else toast('Acesso alterado.');
    } catch (e) { err.textContent = e.message; }
  };
  const remover = async () => {
    if (!(await confirmar({ titulo: 'Remover este acesso?', texto: `${a.nome} deixa de entrar na área do cliente. O login dele continua existindo, mas não vê mais nenhuma empresa deste escritório.`, ok: 'Remover acesso', perigo: true }))) return;
    try { await S.store.removerClienteAcesso(a.id); fechar(); depois?.(); toast('Acesso removido.'); } catch (e) { err.textContent = e.message; }
  };
  const fechar = abrirModal(a ? 'Alterar acesso' : 'Novo acesso de cliente', [h('div', { class: 'cli-form' },
    h('label', { class: 'lbl' }, 'Nome'), inp('nome', 'Ex.: João da Silva', { id: 'cli-nome', maxlength: 80 }),
    h('label', { class: 'lbl' }, 'E-mail'), inp('email', 'email@cliente.com.br', { id: 'cli-email', type: 'email', autocomplete: 'off' }),
    h('label', { class: 'lbl' }, 'WhatsApp (com DDD)'), inp('whatsapp', '(83) 99999-0000', { id: 'cli-whats', inputmode: 'tel', value: foneTxt(st.whatsapp) }),
    h('div', { class: 'cli-eh' }, h('label', { class: 'lbl' }, 'Empresas que ele vê'), cont, h('button', { type: 'button', class: 'btn ghost sm', onclick: marcarTodas }, 'Marcar todas')),
    emps.length > 6 ? h('input', { class: 'input', placeholder: 'Buscar empresa ou CNPJ', oninput: (e) => { q = e.target.value.trim().toLowerCase(); desenhaEmps(); } }) : null,
    box,
    a ? h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', checked: !st.ativo, onchange: (e) => { st.ativo = !e.target.checked; } }), h('span', null, 'Pausar este acesso (o cliente não vê nada enquanto estiver pausado)')) : null,
    err)], [...(a ? [['Remover acesso', remover, 'ghost dexcl']] : []), [a ? 'Salvar' : 'Cadastrar acesso', salvar, 'primary']]);
}
// convite pelo próprio apura.: link no WhatsApp (recomendado) ou e-mail do Supabase
const linkWz = (num, txt) => { let n = String(num || '').replace(/\D/g, ''); if (n && n.length <= 11) n = '55' + n; return `https://wa.me/${n}?text=${encodeURIComponent(txt)}`; };
// 1.31: cliente que já tem login no apura. (por outro escritório): o acesso já está liberado; só avisar, sem convite
async function passoConvite({ S, a, novo = false }) {
  if (novo && !a.vinculado && S.store.cliTemLogin) { const tem = await S.store.cliTemLogin(a.id).catch(() => null); if (tem) { avisoLiberado({ S, a }); return; } }
  passoConvite0({ S, a });
}
function avisoLiberado({ S, a }) {
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio)?.nome || 'Seu escritório de contabilidade';
  const primeiro = String(a.nome || '').trim().split(/\s+/)[0] || '';
  const msg = h('div', { class: 'small', id: 'cli-lib-msg', style: { minHeight: '18px', color: '#1E7B3C' } });
  const texto = (end) => `Olá, ${primeiro}!\n\nA *${esc}* liberou as suas empresas no aplicativo do escritório.\nÉ só abrir o app com o seu login de sempre${end ? `: ${end}` : ''}.`;
  const endereco = async () => { try { const m = await S.store.clienteMarca(S.escritorio); return m?.endereco ? `apuraweb.com.br/cliente/${m.endereco}` : 'apuraweb.com.br/cliente'; } catch { return 'apuraweb.com.br/cliente'; } };
  const temWz = String(a.whatsapp || '').replace(/\D/g, '').length >= 10;
  const fechar = abrirModal('Acesso liberado', [h('div', { class: 'cli-convite', id: 'cli-liberado' },
    h('p', null, h('b', null, `${a.nome} já tem login no apura. `), 'As empresas marcadas já estão liberadas: na próxima vez que ele abrir o app, elas aparecem. Não precisa de convite nem de senha nova.'),
    h('div', { class: 'cli-convbts' },
      temWz ? h('button', { type: 'button', class: 'btn primary', id: 'cli-lib-wz', onclick: async () => { const w = window.open('', '_blank'); const u = linkWz(a.whatsapp, texto(await endereco())); if (w) w.location.href = u; else location.href = u; msg.textContent = 'WhatsApp aberto com o aviso pronto: é só apertar Enviar.'; } }, icon('msg', 15), ' Avisar no WhatsApp') : null,
      h('button', { type: 'button', class: 'btn ghost', id: 'cli-lib-copiar', onclick: async () => { try { await navigator.clipboard.writeText(texto(await endereco())); msg.textContent = 'Aviso copiado. Cole no WhatsApp ou onde preferir.'; } catch { msg.textContent = texto(''); } } }, 'Copiar aviso')),
    msg,
    h('p', { class: 'small muted' }, temWz ? 'O aviso vai sem link: o cliente entra com o login que já usa.' : 'Cadastre o WhatsApp do cliente no acesso para avisar pelo WhatsApp.'),
    h('button', { type: 'button', class: 'lnk small', id: 'cli-lib-senha', onclick: () => { fechar?.(); passoConvite0({ S, a: { ...a, vinculado: true } }); } }, 'Ele esqueceu a senha? Mandar link para criar outra'))]);
}
function passoConvite0({ S, a }) {
  const msg = h('div', { class: 'small', id: 'cli-conv-msg', style: { minHeight: '18px' } });
  const ja = !!a.vinculado;
  let link = null; let esc = '';
  const gerar = async () => { if (link) return link; const r = await S.store.convidarCliente(a.id, 'link'); link = r.link; esc = r.escritorio || ''; const av = r.aviso || (/[?&]convite=/.test(link) ? 'Link comprido: a função apura-convite no Supabase ainda é a antiga. Cole a versão nova (passo a passo da 1.25.2).' : ''); if (av) setTimeout(() => { aviso.textContent = av; }, 0); return link; };
  const aviso = h('p', { class: 'small', style: { color: '#9A5B00' }, id: 'cli-conv-aviso' });
  const semEsquema = (l) => String(l).replace(/^https?:\/\//, '');
  const texto = (l) => {
    const primeiro = String(a.nome || '').trim().split(/\s+/)[0] || '';
    const esc2 = esc || 'Seu escritório de contabilidade';
    return ja
      ? `Olá, ${primeiro}!\n\nA *${esc2}* enviou um link para você criar uma nova senha de acesso ao aplicativo do escritório.\n\n*Crie sua nova senha:*\n${semEsquema(l)}\nO link é pessoal e pode ser usado uma única vez.`
      : `Olá, ${primeiro}!\n\nA *${esc2}* liberou o seu acesso ao aplicativo do escritório.\nPor ele você acompanha guias e documentos, faz suas solicitações e conversa com o escritório, direto pelo celular.\n\n*Crie sua senha:*\n${semEsquema(l)}\nO link é pessoal e pode ser usado uma única vez.`;
  };
  const erro = (e) => { msg.style.color = '#B42318'; msg.textContent = e.message || String(e); };
  const ok = (t) => { msg.style.color = '#1E7B3C'; msg.textContent = t; };
  const porWhats = async (b) => {
    const w = window.open('', '_blank'); b.disabled = true;
    try { const l = await gerar(); const u = linkWz(a.whatsapp, texto(l)); if (w) w.location.href = u; else location.href = u; ok('WhatsApp aberto com o convite pronto: é só apertar Enviar.'); }
    catch (e) { if (w) w.close(); erro(e); } finally { b.disabled = false; }
  };
  const copiarLink = async (b) => { b.disabled = true; try { const l = await gerar(); try { await navigator.clipboard.writeText(texto(l)); ok('Convite copiado. Cole no WhatsApp ou onde preferir.'); } catch { ok(l); } } catch (e) { erro(e); } finally { b.disabled = false; } };
  const porEmail = async (b) => { b.disabled = true; try { const r = await S.store.convidarCliente(a.id, 'email'); ok(r.tipo === 'senha' ? `E-mail para criar nova senha enviado para ${a.email}.` : `Convite enviado para ${a.email}.`); } catch (e) { erro(e); } finally { b.disabled = false; } };
  const temWz = String(a.whatsapp || '').replace(/\D/g, '').length >= 10;
  abrirModal(ja ? 'Nova senha do cliente' : 'Enviar o convite', [h('div', { class: 'cli-convite' },
    h('p', null, h('b', null, ja ? `${a.nome} já tem acesso. ` : `Acesso de ${a.nome} cadastrado. `), ja ? 'Se ele esqueceu a senha, mande um link para criar outra.' : 'Agora mande o convite: o cliente toca no link e cria a própria senha.'),
    h('div', { class: 'cli-convbts' },
      temWz ? h('button', { type: 'button', class: 'btn primary', id: 'cli-conv-wz', onclick: (e) => porWhats(e.currentTarget) }, icon('msg', 15), ' Enviar pelo WhatsApp') : null,
      h('button', { type: 'button', class: 'btn ghost', id: 'cli-conv-copiar', onclick: (e) => copiarLink(e.currentTarget) }, 'Copiar convite'),
      h('button', { type: 'button', class: 'btn ghost', id: 'cli-conv-email', onclick: (e) => porEmail(e.currentTarget) }, 'Enviar por e-mail')),
    msg, aviso,
    h('p', { class: 'small muted' }, temWz ? 'Pelo WhatsApp a mensagem já sai pronta, com o link do convite.' : 'Cadastre o WhatsApp do cliente no acesso para mandar o convite pelo WhatsApp.'),
    h('p', { class: 'small muted' }, 'O link vale por tempo limitado e só funciona uma vez. Se expirar, gere outro aqui. O login do cliente só vê as empresas marcadas para ele.'))]);
}
