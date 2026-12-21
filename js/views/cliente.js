// apura. — Área do Cliente (etapa 1): marca do escritório, acessos dos clientes e o app do cliente (celular)
import { h, icon, iniciais, fmtCNPJ, toast, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { SUPABASE_URL } from '../config.js';
import { pendenciasCli } from './clienteItens.js';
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
export function montarDados(itens = [], msgsNaoLidas = 0) {
  const t = (k) => itens.filter((i) => i.tipo === k);
  return { pagar: [...t('guia'), ...t('honorario')].sort((a, b) => String(b.venc || '').localeCompare(String(a.venc || ''))), enviar: t('solicitacao'), recebidos: t('recebido'), comunicados: t('comunicado'), arquivo: t('arquivo'), parcelamentos: t('parcelamento'), mensagens: msgsNaoLidas };
}
// api (cliente logado): { baixar(item, resposta?), pagar(item, file), responder(item, texto, file), ver(ids), msgs(), enviarMsg(texto, file) }
export function appCliente({ marca, escritorio, empresas, empresaId, nome, dados = null, preview = false, aoTrocar, aoSair, instalar, api = null, recarregar, pc = false }) {
  const P = pal(marca?.paleta);
  const emp = empresas.find((e) => e.id === empresaId) || empresas[0] || null;
  const D = dados || montarDados();
  let aba = 'inicio';
  const aberto = D.pagar.filter((g) => g.status !== 'pago');
  const hoje = new Date().toISOString().slice(0, 10);
  const em7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const soma = (l) => l.reduce((t, g) => t + (Number(g.valor) || 0), 0);
  const vazio = (t) => h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, t));
  const ver = (l) => { const ids = l.filter((x) => !x.visto).map((x) => x.id); if (api && ids.length) { api.ver(ids).catch(() => {}); for (const x of l) x.visto = true; } };
  const folha = (titulo, ic, corpo) => {
    const ov = h('div', { class: 'ca-folha', role: 'dialog', 'aria-label': titulo },
      h('div', { class: 'ca-fcab' }, h('b', null, icon(ic, 18), ' ', titulo), h('button', { class: 'ca-x', type: 'button', 'aria-label': 'Fechar', onclick: () => { ov.remove(); desenha(); } }, '×')),
      h('div', { class: 'ca-fcorpo' }, corpo));
    corpoApp.appendChild(ov);
    return ov;
  };
  const acao = async (b, f, ok) => { b.disabled = true; try { await f(); if (ok) toast(ok); recarregar?.(); } catch (e) { toast(e.message || 'Não deu certo. Tente de novo.'); b.disabled = false; } };
  const escolherArquivo = (aceita = '') => new Promise((res) => { const i = h('input', { type: 'file', accept: aceita, style: { display: 'none' }, onchange: () => { res(i.files?.[0] || null); i.remove(); } }); document.body.appendChild(i); i.click(); });
  const bBaixar = (it, resp = false) => h('button', { type: 'button', class: 'ca-bt', onclick: () => (api ? api.baixar(it, resp) : null) }, icon('baixar', 14), resp ? ' Comprovante' : ' Baixar');
  const novo = (it) => (!it.visto && !preview ? h('span', { class: 'ca-novo' }, 'novo') : null);
  const cartaoGuia = (g) => h('div', { class: 'ca-card ca-guia' },
    h('div', { class: 'ca-gl' }, h('b', null, g.titulo, novo(g)), h('span', { class: 'ca-pill ' + (g.status === 'pago' ? 'ok' : g.venc && g.venc < hoje ? 'venc' : 'ab') }, g.status === 'pago' ? 'Pago' : g.venc && g.venc < hoje ? 'Vencida' : 'Em aberto')),
    h('div', { class: 'ca-gl ca-mut' }, h('span', null, [g.venc ? `Venc. ${dmy(g.venc)}` : '', g.comp ? `Comp. ${compTxt(g.comp)}` : ''].filter(Boolean).join(' · ')), g.valor != null ? h('b', { class: 'ca-val' }, brl(g.valor)) : null),
    g.texto ? h('div', { class: 'ca-mut' }, g.texto) : null,
    g.hist ? h('div', { class: 'ca-hist' }, ...g.hist.map((x) => h('span', null, '✓ ', x))) : null,
    h('div', { class: 'ca-bts' }, g.arquivo || preview ? bBaixar(g) : null,
      g.status !== 'pago' ? h('button', { type: 'button', class: 'ca-bt pri', onclick: () => pagar(g) }, '✓ Marcar como paga') : g.resposta_nome ? bBaixar(g, true) : h('small', { class: 'ca-mut' }, g.pago_em ? `Paga em ${dmy(g.pago_em)}` : '')));
  const pagar = (g) => {
    if (!api) return;
    let arq = null;
    folha('Marcar como paga', 'pagar', h('div', { class: 'ca-form' },
      h('p', null, h('b', null, g.titulo), ` · ${g.valor != null ? brl(g.valor) : ''}`),
      h('p', { class: 'ca-mut' }, 'Se tiver o comprovante, anexe: o escritório recebe junto.'),
      h('button', { type: 'button', class: 'ca-bt', id: 'ca-pg-anexo', onclick: async (ev) => { const f = await escolherArquivo('application/pdf,image/*'); if (f) { arq = f; ev.target.textContent = '📎 ' + f.name; } } }, '📎 Anexar comprovante (opcional)'),
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-pg-ok', onclick: (ev) => acao(ev.currentTarget, () => api.pagar(g, arq), 'Guia marcada como paga.') }, 'Confirmar pagamento')));
  };
  const responder = (it) => {
    let arq = null;
    const txt = h('textarea', { class: 'ca-ta', id: 'ca-resp-txt', rows: 3, placeholder: 'Escreva uma resposta (opcional)' });
    folha('Responder', 'enviar', h('div', { class: 'ca-form' },
      h('p', null, h('b', null, it.titulo)), it.texto ? h('p', { class: 'ca-mut' }, it.texto) : null,
      h('button', { type: 'button', class: 'ca-bt', id: 'ca-resp-anexo', onclick: async (ev) => { const f = await escolherArquivo(); if (f) { arq = f; ev.target.textContent = '📎 ' + f.name; } } }, '📎 Anexar arquivo'),
      txt,
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-resp-ok', onclick: (ev) => { if (!arq && !txt.value.trim()) { toast('Anexe um arquivo ou escreva uma resposta.'); return; } acao(ev.currentTarget, () => api.responder(it, txt.value.trim(), arq), 'Enviado para o escritório.'); } }, 'Enviar ao escritório')));
  };
  const listaGuias = (l) => (l.length ? h('div', null, ...l.map(cartaoGuia)) : vazio('Nenhuma guia por aqui ainda.'));
  const listaDocs = (l, txt) => (l.length ? h('div', null, ...l.map((x) => h('div', { class: 'ca-card' },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo, novo(x)), h('small', { class: 'ca-mut' }, x.tipo === 'arquivo' && x.venc ? `Validade ${dmy(x.venc)}` : dmy(x.criado_em))),
    x.comp ? h('div', { class: 'ca-mut' }, `Competência ${compTxt(x.comp)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null,
    x.arquivo ? h('div', { class: 'ca-bts' }, bBaixar(x)) : null))) : vazio(txt));
  const atalho = (k, ic, t, n, abrir) => h('button', { class: 'ca-at', type: 'button', id: 'ca-' + k, onclick: abrir }, h('span', { class: 'ca-ati' }, icon(ic, 20)), n ? h('span', { class: 'ca-n' }, String(n)) : h('span', { class: 'ca-n z' }, '0'), h('span', null, t));
  const linha = (k, ic, t, n, abrir) => h('button', { class: 'ca-li', type: 'button', id: 'ca-' + k, onclick: abrir }, icon(ic, 20), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null, h('span', { class: 'ca-seta' }, '›'));
  const abrirPagar = () => { folha('A pagar', 'pagar', listaGuias(D.pagar)); ver(D.pagar); };
  const abrirEnviar = () => folha('A enviar', 'enviar', D.enviar.length ? h('div', null, ...D.enviar.map((x) => h('div', { class: 'ca-card' },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo, novo(x)), h('span', { class: 'ca-pill ' + (x.status === 'aberto' ? 'ab' : 'ok') }, x.status === 'aberto' ? 'Pendente' : x.status === 'respondido' ? 'Enviado' : 'Concluído')),
    x.venc ? h('div', { class: 'ca-mut' }, `Prazo ${dmy(x.venc)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null,
    h('div', { class: 'ca-bts' }, x.arquivo ? bBaixar(x) : null, x.status === 'aberto' ? h('button', { type: 'button', class: 'ca-bt pri', onclick: () => (api ? responder(x) : null) }, 'Responder') : h('small', { class: 'ca-mut' }, x.respondido_em ? `Enviado em ${dmy(x.respondido_em)}` : ''))))) : vazio('Seu escritório não pediu nenhum documento.'), ver(D.enviar));
  const abrirReceb = () => { folha('Recebidos', 'caixa', listaDocs(D.recebidos, 'Nenhuma declaração ou recibo recebido ainda.')); ver(D.recebidos); };
  const abrirArq = () => { folha('Arquivo permanente', 'arquivo', listaDocs(D.arquivo, 'Os documentos da empresa (contrato social, alvarás, certidões) aparecem aqui.')); ver(D.arquivo); };
  const abrirParc = () => { folha('Parcelamentos', 'parcela', D.parcelamentos.length ? h('div', null, ...D.parcelamentos.map((x) => { const tot = Number(x.dados?.parcelas) || 0; const pg = Math.min(tot, Number(x.dados?.pagas) || 0);
    return h('div', { class: 'ca-card' }, h('div', { class: 'ca-gl' }, h('b', null, x.titulo), h('small', { class: 'ca-mut' }, x.dados?.orgao || '')),
      tot ? h('div', { class: 'ca-barra' }, h('i', { style: { width: `${Math.round((pg / tot) * 100)}%` } })) : null,
      h('div', { class: 'ca-gl ca-mut' }, h('span', null, tot ? `${pg} de ${tot} parcelas pagas` : ''), x.valor != null ? h('b', { class: 'ca-val' }, `${brl(x.valor)} / mês`) : null),
      x.venc ? h('div', { class: 'ca-mut' }, `Próximo vencimento ${dmy(x.venc)}`) : null, x.texto ? h('div', { class: 'ca-mut' }, x.texto) : null, x.arquivo ? h('div', { class: 'ca-bts' }, bBaixar(x)) : null); })) : vazio('Nenhum parcelamento cadastrado.')); ver(D.parcelamentos); };
  const abrirCom = (c) => { folha('Comunicado', 'msg', h('div', { class: 'ca-card ca-comtxt' }, h('b', null, c.titulo), h('small', { class: 'ca-mut' }, dmy(c.criado_em)), h('p', null, c.texto || ''), c.arquivo ? h('div', { class: 'ca-bts' }, bBaixar(c)) : null)); ver([c]); };
  const abrirMsg = async () => {
    if (!api) { folha('Mensagens', 'msg', vazio('As conversas com o escritório aparecem aqui.')); return; }
    const lista = h('div', { class: 'ca-chat', id: 'ca-chat' }, h('small', { class: 'ca-mut' }, 'Carregando…'));
    let arq = null;
    const txt = h('input', { class: 'ca-in', id: 'ca-msg-txt', placeholder: 'Escreva uma mensagem', onkeydown: (e) => { if (e.key === 'Enter') enviar(); } });
    const bAnexo = h('button', { type: 'button', class: 'ca-bt', 'aria-label': 'Anexar arquivo', onclick: async () => { const f = await escolherArquivo(); if (f) { arq = f; bAnexo.textContent = '📎✓'; } } }, '📎');
    const carregar = async () => { try { const ms = await api.msgs(); rc(lista, ...(ms.length ? ms.map((m) => h('div', { class: 'ca-bal' + (m.do_cliente ? ' eu' : '') }, m.do_cliente ? null : h('small', null, m.autor_nome || 'Escritório'), m.texto ? h('span', null, m.texto) : null, m.arquivo ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api.baixar({ arquivo: m.arquivo, arquivo_nome: m.arquivo_nome }) }, '📎 ', m.arquivo_nome || 'arquivo') : null, h('small', { class: 'ca-hora' }, new Date(m.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })))) : [vazio('Nenhuma mensagem ainda. Escreva para o escritório.')])); lista.scrollTop = lista.scrollHeight; D.mensagens = 0; } catch (e) { rc(lista, h('small', { class: 'ca-mut' }, e.message)); } };
    const enviar = async () => { const t = txt.value.trim(); if (!t && !arq) return; bEnv.disabled = true; try { await api.enviarMsg(t, arq); txt.value = ''; arq = null; bAnexo.textContent = '📎'; await carregar(); } catch (e) { toast(e.message); } finally { bEnv.disabled = false; } };
    const bEnv = h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-msg-env', onclick: enviar }, 'Enviar');
    folha('Mensagens', 'msg', h('div', { class: 'ca-chatbox' }, lista, h('div', { class: 'ca-envia' }, bAnexo, txt, bEnv)));
    carregar();
  };
  // PC: tudo numa tela só, compacto (valores em linha, guias à esquerda, comunicados e documentos à direita)
  const inicioPc = () => {
    const kp = (t, v, cls = '') => h('div', { class: 'ca-kpc ' + cls }, h('small', null, t), h('b', null, brl(v)));
    const linhaG = (g) => h('div', { class: 'ca-pcl' }, h('span', null, h('b', null, g.titulo, novo(g)), h('small', { class: 'ca-mut' }, [g.venc ? `vence ${dmy(g.venc)}` : '', g.comp ? `comp. ${compTxt(g.comp)}` : ''].filter(Boolean).join(' · '))),
      h('b', { class: 'ca-val' }, g.valor != null ? brl(g.valor) : ''), h('span', { class: 'ca-pill ' + (g.status === 'pago' ? 'ok' : g.venc && g.venc < hoje ? 'venc' : 'ab') }, g.status === 'pago' ? 'Pago' : g.venc && g.venc < hoje ? 'Vencida' : 'Em aberto'),
      h('span', { class: 'ca-pcb' }, g.arquivo || preview ? bBaixar(g) : null, g.status !== 'pago' ? h('button', { type: 'button', class: 'ca-bt pri', onclick: () => pagar(g) }, '✓ Paga') : null));
    const caixa = (t, abrir, corpo) => h('div', { class: 'ca-card ca-pcx' }, h('div', { class: 'ca-gl' }, h('b', null, t), abrir ? h('button', { type: 'button', class: 'ca-lnk', onclick: abrir }, 'Ver tudo ›') : null), corpo);
    const pend = D.enviar.filter((x) => x.status === 'aberto');
    return h('div', { class: 'ca-pag ca-pcpag' },
      h('div', { class: 'ca-kpis' }, kp('Em aberto', soma(aberto), 'dest'), kp('Próximos 7 dias', soma(aberto.filter((g) => g.venc > hoje && g.venc <= em7))), kp('Hoje', soma(aberto.filter((g) => g.venc === hoje))), kp('Vencido', soma(aberto.filter((g) => g.venc && g.venc < hoje)), 'venc')),
      h('div', { class: 'ca-pcg' },
        caixa('A pagar', abrirPagar, D.pagar.length ? h('div', null, ...[...aberto, ...D.pagar.filter((g) => g.status === 'pago')].slice(0, 8).map(linhaG)) : vazio('Nenhuma guia por aqui ainda.')),
        h('div', { class: 'ca-pccol' },
          caixa('Comunicados', null, D.comunicados.length ? h('div', { class: 'ca-com' }, ...D.comunicados.slice(0, 4).map((c) => h('button', { type: 'button', class: 'ca-card' + (c.visto ? '' : ' nv'), onclick: () => abrirCom(c) }, icon('msg', 16), h('b', null, c.titulo), h('small', { class: 'ca-mut' }, dmy(c.criado_em))))) : h('small', { class: 'ca-mut' }, 'Nenhum comunicado do escritório.')),
          caixa('A enviar', abrirEnviar, pend.length ? h('div', null, ...pend.slice(0, 4).map((x) => h('div', { class: 'ca-pcl s' }, h('span', null, h('b', null, x.titulo), h('small', { class: 'ca-mut' }, x.venc ? `prazo ${dmy(x.venc)}` : '')), h('button', { type: 'button', class: 'ca-bt pri', onclick: () => (api ? responder(x) : null) }, 'Responder')))) : h('small', { class: 'ca-mut' }, 'Nada pendente.')),
          caixa('Recebidos', abrirReceb, D.recebidos.length ? h('div', null, ...D.recebidos.slice(0, 4).map((x) => h('div', { class: 'ca-pcl s' }, h('span', null, h('b', null, x.titulo, novo(x)), h('small', { class: 'ca-mut' }, dmy(x.criado_em))), x.arquivo ? bBaixar(x) : null))) : h('small', { class: 'ca-mut' }, 'Nenhum documento ainda.')))));
  };
  const corpoApp = h('div', { class: 'ca-corpo' });
  const navInf = h('div', { class: 'ca-nav' });
  const desenha = () => {
    const naoVistos = (l) => l.filter((x) => !x.visto).length;
    const ini = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-card ca-total' }, h('small', { class: 'ca-mut' }, 'Pagamentos em aberto'), h('strong', { id: 'ca-aberto' }, brl(soma(aberto))),
        h('div', { class: 'ca-tres' },
          h('div', null, h('small', { class: 'ca-mut' }, 'Próximos 7 dias'), h('b', null, brl(soma(aberto.filter((g) => g.venc > hoje && g.venc <= em7))).replace('R$ ', ''))),
          h('div', null, h('small', { class: 'ca-mut' }, 'Hoje'), h('b', null, brl(soma(aberto.filter((g) => g.venc === hoje))).replace('R$ ', ''))),
          h('div', null, h('small', { class: 'ca-mut' }, 'Vencido'), h('b', { class: 'ca-venc' }, brl(soma(aberto.filter((g) => g.venc && g.venc < hoje))).replace('R$ ', ''))))),
      h('div', { class: 'ca-ats' }, atalho('pagar', 'pagar', 'A pagar', aberto.length, abrirPagar), atalho('enviar', 'enviar', 'A enviar', D.enviar.filter((x) => x.status === 'aberto').length, abrirEnviar), atalho('recebidos', 'caixa', 'Recebidos', naoVistos(D.recebidos), abrirReceb)),
      h('div', { class: 'ca-sec' }, 'Comunicados'),
      D.comunicados.length ? h('div', { class: 'ca-com' }, ...D.comunicados.slice(0, 4).map((c) => h('button', { type: 'button', class: 'ca-card' + (c.visto ? '' : ' nv'), onclick: () => abrirCom(c) }, icon('msg', 16), h('b', null, c.titulo), h('small', { class: 'ca-mut' }, dmy(c.criado_em))))) : h('div', { class: 'ca-card ca-mut ca-semcom' }, 'Nenhum comunicado do escritório.'),
      h('div', { class: 'ca-lista' }, linha('mensagens', 'msg', 'Mensagens', D.mensagens, abrirMsg), linha('arquivo', 'arquivo', 'Arquivo permanente', naoVistos(D.arquivo), abrirArq), linha('parcelamentos', 'parcela', 'Parcelamentos', 0, abrirParc)));
    const menu = h('div', { class: 'ca-pag' },
      h('div', { class: 'ca-sec' }, 'Meu contador'),
      h('div', { class: 'ca-lista' }, linha('m-pagar', 'pagar', 'A pagar', 0, abrirPagar), linha('m-enviar', 'enviar', 'A enviar', 0, abrirEnviar), linha('m-receb', 'caixa', 'Recebidos', 0, abrirReceb), linha('m-msg', 'msg', 'Mensagens', 0, abrirMsg), linha('m-arq', 'arquivo', 'Arquivo permanente', 0, abrirArq), linha('m-parc', 'parcela', 'Parcelamentos', 0, abrirParc)),
      h('div', { class: 'ca-sec' }, 'Meu usuário'),
      h('div', { class: 'ca-lista' },
        h('div', { class: 'ca-li ca-eu' }, h('span', { class: 'ca-av' }, iniciais(nome)), h('span', null, h('b', null, nome || ''), h('small', { class: 'ca-mut' }, escritorio || ''))),
        instalar ? linha('instalar', 'celular', 'Instalar no celular', 0, instalar) : null,
        aoSair ? linha('sair', 'sair', 'Sair', 0, aoSair) : null));
    if (pc) { rc(corpoApp, inicioPc()); return; }
    rc(corpoApp, aba === 'inicio' ? ini : menu);
    rc(navInf, ...[['inicio', 'conf', 'Contador'], ['menu', 'grid', 'Menu']].map(([k, ic, t]) => h('button', { type: 'button', class: aba === k ? 'on' : '', id: 'ca-aba-' + k, onclick: () => { aba = k; desenha(); } }, icon(ic, 18), h('span', null, t))));
  };
  desenha();
  const topo = h('header', { class: 'ca-topo' },
    h('div', { class: 'ca-marca' }, marca?.logo ? h('img', { class: 'ca-logo', src: marca.logo, alt: escritorio || 'Logo do escritório' }) : h('span', { class: 'ca-mono' }, iniciais(escritorio)), h('b', null, escritorio || 'Seu escritório')),
    emp ? h('button', { class: 'ca-emp', type: 'button', id: 'ca-emp', onclick: () => { if (empresas.length > 1 && aoTrocar) aoTrocar(); } },
      h('span', null, h('b', null, nomeEmp(emp)), h('small', null, fmtCNPJ(emp.cnpj))), empresas.length > 1 ? h('span', { class: 'ca-troca' }, '⇅') : null) : null);
  if (pc) {
    const item = (k, ic, t, n, abrir) => h('button', { type: 'button', class: 'ca-sn' + (k === 'inicio' ? ' on' : ''), id: 'ca-pc-' + k, onclick: abrir }, icon(ic, 18), h('span', null, t), n ? h('span', { class: 'ca-n' }, String(n)) : null);
    const side = h('aside', { class: 'ca-side' },
      h('div', { class: 'ca-marca' }, marca?.logo ? h('img', { class: 'ca-logo', src: marca.logo, alt: escritorio || 'Logo do escritório' }) : h('span', { class: 'ca-mono' }, iniciais(escritorio)), h('b', null, escritorio || 'Seu escritório')),
      h('nav', null, item('inicio', 'grid', 'Início', 0, () => desenha()), item('pagar', 'pagar', 'A pagar', aberto.length, abrirPagar), item('enviar', 'enviar', 'A enviar', D.enviar.filter((x) => x.status === 'aberto').length, abrirEnviar), item('recebidos', 'caixa', 'Recebidos', D.recebidos.filter((x) => !x.visto).length, abrirReceb),
        item('mensagens', 'msg', 'Mensagens', D.mensagens, abrirMsg), item('arquivo', 'arquivo', 'Arquivo permanente', 0, abrirArq), item('parcelamentos', 'parcela', 'Parcelamentos', 0, abrirParc)),
      h('div', { class: 'ca-sfim' }, h('div', { class: 'ca-eu2' }, h('span', { class: 'ca-av' }, iniciais(nome)), h('span', null, h('b', null, nome || ''), h('small', null, 'Cliente'))),
        aoSair ? h('button', { type: 'button', class: 'ca-sn', id: 'ca-sair', onclick: aoSair }, icon('sair', 18), h('span', null, 'Sair')) : null, h('div', { class: 'ca-by' }, 'by ', h('b', null, 'apuraweb'))));
    const topoPc = h('header', { class: 'ca-ptopo' }, h('h2', null, `Olá, ${String(nome || '').split(' ')[0]}`),
      emp ? h('button', { class: 'ca-emp', type: 'button', id: 'ca-emp', onclick: () => { if (empresas.length > 1 && aoTrocar) aoTrocar(); } }, h('span', null, h('b', null, nomeEmp(emp)), h('small', null, fmtCNPJ(emp.cnpj))), empresas.length > 1 ? h('span', { class: 'ca-troca' }, '⇅') : null) : null);
    const appPc = h('div', { class: 'ca-app ca-pc' }, side, h('main', { class: 'ca-main' }, topoPc, corpoApp));
    appPc.style.setProperty('--ca-topo', P.topo); appPc.style.setProperty('--ca-dest', P.destaque);
    return appPc;
  }
  const app = h('div', { class: 'ca-app' + (preview ? ' preview' : '') }, topo, corpoApp, navInf, h('div', { class: 'ca-by' }, 'by ', h('b', null, 'apuraweb')));
  app.style.setProperty('--ca-topo', P.topo); app.style.setProperty('--ca-dest', P.destaque);
  return app;
}

// ------------------------------------------------------------------ o cliente logado (tela inteira, celular primeiro)
const nomeArq = (n) => String(n || 'arquivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
export const caminhoCli = (esc, emp, nome, cli = false) => `${esc}/${emp || 'geral'}/${cli ? 'cli/' : ''}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}-${nomeArq(nome)}`;
// abre o arquivo numa aba nova (a aba abre antes do link, senão o celular bloqueia)
export async function abrirArquivoCli(store, caminho, nome) {
  const w = window.open('', '_blank');
  try { const url = await store.cliLink(caminho, nome); if (w) w.location.href = url; else location.href = url; } catch (e) { if (w) w.close(); toast(e.message); }
}
export function telaClienteApp({ root, S, acessos, sair }) {
  const mqPc = matchMedia('(min-width: 900px)');
  let ai = 0; let ei = 0;
  try { const g = JSON.parse(localStorage.getItem('apura.cli.sel') || 'null'); if (g) { ai = Math.min(g.a || 0, acessos.length - 1); ei = g.e || 0; } } catch { /* */ }
  // instalável: manifesto e ícone só na área do cliente
  if (!document.querySelector('link[rel=manifest]')) {
    document.head.append(h('link', { rel: 'manifest', href: '/cliente.webmanifest' }), h('link', { rel: 'apple-touch-icon', href: '/assets/cliente-180.png' }),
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
  const st = S?.store;
  const desenha = async () => {
    const a = acessos[ai]; if (ei >= a.empresas.length) ei = 0;
    const emp = a.empresas[ei];
    const P = pal(a.paleta);
    let meta = document.querySelector('meta[name=theme-color]'); if (!meta) { meta = h('meta', { name: 'theme-color' }); document.head.appendChild(meta); } meta.setAttribute('content', P.topo);
    document.body.className = 'cliente';
    document.title = a.escritorio || 'Área do cliente';
    let dados = null;
    if (st?.cliMeus && emp) { try { const m = await st.cliMeus(emp.id); dados = montarDados(m.itens, m.msgs_nao_lidas); } catch { dados = null; } }
    const up = async (f) => (f ? st.cliUpload(caminhoCli(a.escritorio_id, emp.id, f.name, true), f) : '');
    const api = st?.cliMeus && emp ? {
      baixar: (it, resp) => abrirArquivoCli(st, resp ? it.resposta_arquivo : it.arquivo, resp ? it.resposta_nome : it.arquivo_nome),
      ver: (ids) => st.cliVer(ids),
      pagar: async (it, f) => { const c = await up(f); await st.cliPagar(it.id, c, f?.name || ''); },
      responder: async (it, t, f) => { const c = await up(f); await st.cliResponder(it.id, t, c, f?.name || ''); },
      msgs: () => st.cliMsgs(emp.id),
      enviarMsg: async (t, f) => { const c = await up(f); await st.cliEnviarMsg(emp.id, t, c, f?.name || ''); },
    } : null;
    try { if (a.endereco) localStorage.setItem('apura.cli.end', a.endereco); } catch { /* */ }
    const chamar = S?.perfil?.chamar || a.nome;
    rc(root, h('div', { class: 'ca-tela' + (mqPc.matches ? ' pc' : '') }, appCliente({ marca: { logo: a.logo, paleta: a.paleta }, escritorio: a.escritorio, empresas: a.empresas, empresaId: emp?.id, nome: chamar, dados, api, recarregar: desenha, aoSair: sair, instalar, pc: mqPc.matches,
      aoTrocar: () => trocar() })));
  };
  const trocar = () => {
    const ops = acessos.flatMap((a, x) => a.empresas.map((e, y) => [x, y, a, e]));
    const fechar = abrirModal('Escolher a empresa', [h('div', { class: 'ca-escolha' }, ...ops.map(([x, y, a, e]) => h('button', { type: 'button', class: 'ca-op' + (x === ai && y === ei ? ' on' : ''), onclick: () => { ai = x; ei = y; try { localStorage.setItem('apura.cli.sel', JSON.stringify({ a: ai, e: ei })); } catch { /* */ } fechar(); desenha(); } },
      h('b', null, nomeEmp(e)), h('small', null, `${fmtCNPJ(e.cnpj)}${acessos.length > 1 ? ' · ' + a.escritorio : ''}`))))]);
  };
  mqPc.addEventListener?.('change', () => desenha());
  // primeiro acesso: como o cliente quer ser chamado
  if (S?.real && !S.perfil?.chamar) perguntarNomeCli({ root, S, acessos, depois: desenha }); else desenha();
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
    h('h2', null, 'Boas-vindas!'), h('p', { class: 'ca-mut' }, 'Como você quer ser chamado?'), inp, err, bt, h('div', { class: 'ca-by' }, 'by ', h('b', null, 'apuraweb'))));
  tela.style.setProperty('--ca-topo', P.topo); tela.style.setProperty('--ca-dest', P.destaque);
  document.body.className = 'cliente';
  rc(root, tela); setTimeout(() => inp.focus(), 50);
}

// ------------------------------------------------------------------ escritório: telas do departamento Área do Cliente
function precisaEscritorio(S, cabecalho, titulo) {
  if (S.escritorio) return null;
  return h('div', null, cabecalho(titulo, 'Área do Cliente'),
    h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório'), h('p', null, 'A marca e os acessos dos clientes são de cada escritório. Escolha o escritório no topo do menu ao lado.')));
}
const prontoPrevia = montarDados([
  { id: 'p1', tipo: 'guia', titulo: 'DAS · Simples Nacional', venc: '2026-12-22', comp: '2026-11', valor: 544.5, status: 'aberto', visto: true, hist: ['Enviado 15/12', 'Visto 16/12'] },
  { id: 'p2', tipo: 'honorario', titulo: 'Honorário mensal', venc: '2026-12-10', comp: '2026-11', valor: 740, status: 'pago', visto: true, hist: ['Enviado', 'Visto', 'Comprovante'] },
  { id: 'p3', tipo: 'solicitacao', titulo: 'Extrato bancário de novembro', venc: '2027-01-05', status: 'aberto', visto: true },
  { id: 'p4', tipo: 'recebido', titulo: 'PGDAS · Recibo de entrega', criado_em: '2026-12-07', visto: false },
  { id: 'p5', tipo: 'comunicado', titulo: 'Recesso de fim de ano', criado_em: '2026-12-18', visto: false }], 2);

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
        h('div', { class: 'card cli-card' }, h('h3', null, 'Acompanhamento'), await pendenciasCli(S, irEsc))),
      h('div', { class: 'cli-prev' }, h('small', { class: 'muted' }, 'Prévia do app do cliente · dados de exemplo'),
        h('div', { class: 'cli-cel' }, appCliente({ marca, escritorio: esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true })))));
}

export async function viewCliMarca({ S, cabecalho, irEsc }) {
  const sem = precisaEscritorio(S, cabecalho, 'Marca do escritório'); if (sem) return sem;
  const atual = await S.store.clienteMarca(S.escritorio);
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio);
  const st = { logo: atual.logo || '', paleta: atual.paleta || 'azul', nome: atual.nome || '', endereco: atual.endereco || '' };
  const prev = h('div', { class: 'cli-cel' });
  const opcoes = h('div', { class: 'cli-pals' });
  const fotoBox = h('div');
  const err = h('div', { class: 'small', style: { color: '#B42318', minHeight: '16px' } });
  const desenha = () => {
    rc(prev, appCliente({ marca: st, escritorio: st.nome || esc?.nome, empresas: [{ id: 'x', razao: 'PADARIA EXEMPLO LTDA', estabelecimento: '', cnpj: '11222333000144' }], empresaId: 'x', nome: 'Cliente Exemplo', dados: prontoPrevia, preview: true }));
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
  const salvar = async (b) => { b.disabled = true; try { await S.store.salvarClienteMarca(S.escritorio, st.logo, st.paleta); if (S.store.cliMarcaNome && st.nome !== (atual.nome || '')) await S.store.cliMarcaNome(S.escritorio, st.nome); if (S.store.cliEndereco && st.endereco !== (atual.endereco || '')) { await S.store.cliEndereco(S.escritorio, st.endereco); atual.endereco = st.endereco; } atual.nome = st.nome; toast('Marca salva. O app dos clientes já mostra a nova marca.'); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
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
          a.vinculado ? null : h('button', { class: 'btn ghost sm', onclick: () => passoConvite({ S, a }) }, 'Convite')));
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
    h('label', { class: 'lbl' }, 'WhatsApp (com DDD)'), inp('whatsapp', '(83) 99999-0000', { id: 'cli-whats', inputmode: 'tel', value: foneTxt(st.whatsapp) }),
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
