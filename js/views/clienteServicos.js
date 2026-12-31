// apura. — Área do Cliente: serviços do app do cliente (agenda, certidões, pedidos, emissão de nota,
// comunicados, honorários, meus dados) e o resumo de um pedido de nota (usado também pelo escritório).
import { h, icon, toast, confirmar } from '../ui.js';
import { feriadosDoAno } from '../feriados.js';

import { linhaNota } from '../fiscal/notaXml.js';
import { calcular, TRIB_ISS, RET_ISS, RETENCOES, MOTIVOS_CANC } from '../fiscal/nfseModelo.js';
import { formNfseApp } from './clienteNfseForm.js';
import { danfseOficial } from '../fiscal/danfseOficial.js';
// PDF da NFS-e (DANFSe) montado a partir do XML, quando a Sefin não devolveu o PDF: abre para imprimir ou salvar em PDF
// consulta pública da NFS-e no portal nacional (o mesmo endereço do QR Code do DANFSe)
export const urlConsultaNfse = (chave) => `https://www.nfse.gov.br/ConsultaPublica?tpc=1&chave=${encodeURIComponent(String(chave || '').replace(/[^0-9A-Z]/gi, ''))}`;
async function pdfDoXml(api, xmlA, titulo) {
  if (!api?.textoArq) { toast('Na prévia o PDF não é gerado.'); return; }
  try { const xml = await api.textoArq(xmlA); imprimirSozinho(await danfseOficial(xml), titulo || 'NFS-e'); } catch (e) { toast(e.message || 'Não foi possível montar o PDF.'); }
}
// imprime o documento numa página à parte (moldura invisível): no PDF sai só a nota, sem nada do app por trás
export function imprimirSozinho(doc, titulo) {
  // 1.31: a nota sai sempre com a chave de acesso como nome do arquivo, igual à oficial
  if (doc?.dataset?.chave) titulo = doc.dataset.chave;
  document.getElementById('ca-print')?.remove();
  const f = h('iframe', { id: 'ca-print', title: titulo, 'aria-hidden': 'true', tabindex: '-1', style: { position: 'fixed', left: '-10000px', top: '0', width: '800px', height: '1100px', border: '0' } });
  document.body.appendChild(f);
  const d = f.contentDocument;
  d.open(); d.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="color-scheme" content="only light"><style>:root{color-scheme:only light}</style><title></title><link rel="stylesheet" href="/css/app.css"><style>html,body{background:#fff;margin:0;color-scheme:only light}.danfe{width:auto}</style></head><body></body></html>'); d.close();
  d.title = titulo; d.body.appendChild(d.adoptNode(doc));
  const antes = document.title; document.title = titulo;
  const vai = () => { Promise.race([d.fonts?.ready, new Promise((r) => setTimeout(r, 3000))]).finally(() => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } finally { document.title = antes; } }, 60)); };
  const css = d.querySelector('link'); if (css.sheet) vai(); else { css.onload = vai; css.onerror = vai; }
}
const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const compTxt = (c) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '');
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const hojeISO = () => new Date().toISOString().slice(0, 10);
const docFmt = (d) => { const x = String(d || '').replace(/\D/g, ''); return x.length === 14 ? x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : x.length === 11 ? x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : String(d || ''); };
const n2 = (v) => { const x = Number(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };

export const PRAZO_GUIAS = 'O prazo para envio das guias é de 2 a 3 dias úteis antes do vencimento.';
export const PRAZO_CERT = 'O prazo para envio é de até 3 dias úteis.';
export const CERTIDOES = [
  { k: 'federal', nome: 'Certidão negativa federal', sub: 'Receita Federal e PGFN' },
  { k: 'estadual', nome: 'Certidão negativa estadual', sub: 'Secretaria da Fazenda do estado' },
  { k: 'municipal', nome: 'Certidão negativa municipal', sub: 'Prefeitura' },
  { k: 'fgts', nome: 'Certificado de regularidade do FGTS', sub: 'CRF · Caixa' },
  { k: 'trabalhista', nome: 'Certidão negativa de débitos trabalhistas', sub: 'CNDT · Tribunal Superior do Trabalho' },
];
export const ASSUNTOS = ['Certificado digital', 'Alteração contratual', 'Declaração ou documento', 'Dúvida', 'Abertura de filial', 'Admissão ou demissão', 'Outro'];
export const SIT_PEDIDO = { aberto: ['Solicitação enviada', 'ab'], andamento: ['Em andamento', 'ab'], concluido: ['Concluído', 'ok'], respondido: ['Respondido', 'ok'] };
// NFS-e pelo app: aguarda o escritório autorizar → em emissão → pronta; devolvida volta ao cliente com o motivo
const sitNota = (s, d = {}) => (d.cancelada ? ['Cancelada', 'venc'] : d.acao === 'cancelar' ? (s === 'concluido' ? ['Nota cancelada', 'ok'] : s === 'respondido' ? ['Cancelamento não autorizado', 'venc'] : ['Cancelamento pedido', 'ab'])
  : d.devolvido ? ['Devolvida para ajuste', 'venc'] : s === 'concluido' ? ['Sua nota está pronta', 'ok'] : s === 'andamento' ? ['Em emissão', 'ab'] : d.v === 2 ? ['Aguardando o escritório autorizar', 'ab'] : ['Solicitação enviada', 'ab']);
export const sitTxt = (it) => (it.tipo === 'nota' ? sitNota(it.status, it.dados || {}) : it.tipo === 'certidao' && it.status === 'concluido' ? ['Certidão enviada', 'ok'] : SIT_PEDIDO[it.status] || ['', '']);

// ------------------------------------------------------------------ ajudas de tela
const pill = ([t, c]) => h('span', { class: 'ca-pill ' + c }, t);
// rótulo com a interrogação que explica o campo
function rot(t, ajuda, obrig = false) {
  const txt = h('small', { class: 'ca-ajtxt', hidden: true }, ajuda);
  const b = ajuda ? h('button', { type: 'button', class: 'ca-aj', 'aria-label': 'O que é ' + t, title: ajuda, onclick: () => { txt.hidden = !txt.hidden; } }, '?') : null;
  return h('div', { class: 'ca-rot' }, h('label', null, t, obrig ? h('span', { class: 'ca-ob' }, ' *') : null), b, txt);
}
const campo = (t, ajuda, el, obrig) => h('div', { class: 'ca-cp' }, rot(t, ajuda, obrig), el);
const inp = (st, k, extra = {}) => h('input', { class: 'ca-in', value: st[k] ?? '', oninput: (e) => { st[k] = e.target.value; }, ...extra });
const sel = (st, k, ops, extra = {}) => h('select', { class: 'ca-in', onchange: (e) => { st[k] = e.target.value; extra.depois?.(); }, id: extra.id }, ...ops.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(st[k] ?? '') === v }, t); }));

// anexos com câmera: arquivos e fotos (mostra a lista)
export function anexos(lista, { rotulo = 'Anexar arquivo', camera = true, aceita = '' } = {}) {
  const box = h('div', { class: 'ca-anx' });
  const desenha = () => rc(box, ...lista.map((f, i) => h('span', { class: 'ca-anxi' }, icon('clipe', 13), ' ', f.name, h('button', { type: 'button', class: 'ca-anxx', 'aria-label': 'Tirar ' + f.name, onclick: () => { lista.splice(i, 1); desenha(); } }, '×'))));
  desenha();
  const pegar = (cap) => { const i = h('input', { type: 'file', accept: cap ? 'image/*' : aceita, multiple: !cap, style: { display: 'none' }, onchange: () => { for (const f of i.files || []) { if (f.size > 20 * 1024 * 1024) { toast(`${f.name} passa de 20 MB.`); continue; } lista.push(f); } i.remove(); desenha(); } }); if (cap) i.setAttribute('capture', 'environment'); document.body.appendChild(i); i.click(); };
  return h('div', { class: 'ca-anxw' }, h('div', { class: 'ca-anxb' }, h('button', { type: 'button', class: 'ca-bt', onclick: () => pegar(false) }, icon('clipe', 15), ' ', rotulo), camera ? h('button', { type: 'button', class: 'ca-bt', onclick: () => pegar(true) }, icon('camera', 15), ' Tirar foto') : null), box);
}

// ------------------------------------------------------------------ agenda de vencimentos
const ultimoDia = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
export function montarAgenda(D, hoje = hojeISO()) {
  const [a0, m0] = hoje.split('-').map(Number);
  const meses = [0, 1].map((k) => { const m = ((m0 - 1 + k) % 12) + 1; const a = a0 + Math.floor((m0 - 1 + k) / 12); return { a, m, iso: `${a}-${String(m).padStart(2, '0')}` }; });
  const guias = [...(D.pagar || [])];
  const usadas = new Set();
  const out = meses.map((M) => ({ ...M, nome: `${MESES[M.m - 1]} de ${M.a}`, itens: [] }));
  for (const M of out) {
    for (const p of D.agenda || []) {
      const dia = `${M.iso}-${String(Math.min(p.dia, ultimoDia(M.a, M.m))).padStart(2, '0')}`;
      // pedido fixo do escritório (todo mês): o cliente vê o prazo de envio
      if (String(p.chave).startsWith('SOL-')) {
        const so = (D.enviar || []).find((x) => x.dados?.rec === p.chave && String(x.comp || x.venc || '').slice(0, 7) === M.iso);
        M.itens.push({ data: so?.venc || dia, titulo: `Enviar: ${p.titulo}`, valor: null, sit: so && so.status !== 'aberto' ? ['Enviado', 'ok'] : ['A enviar', 'ab'], obs: 'Pedido fixo do escritório, todo mês', solic: so || null });
        continue;
      }
      const g = guias.find((x) => !usadas.has(x.id) && (x.dados?.chave === p.chave || (p.chave === 'HONOR' && x.tipo === 'honorario')) && String(x.venc || '').slice(0, 7) === M.iso);
      if (g) { usadas.add(g.id); M.itens.push({ data: g.venc, titulo: g.titulo, valor: g.valor, sit: g.status === 'pago' ? ['Paga', 'ok'] : g.venc < hoje ? ['Vencida', 'venc'] : ['Em aberto', 'ab'], guia: g }); }
      else M.itens.push({ data: dia, titulo: p.titulo, valor: null, sit: p.chave === 'HONOR' ? ['A lançar', 'esp'] : ['Aguardando envio', 'esp'], prevista: true, honor: p.chave === 'HONOR' });
    }
    for (const g of guias) if (!usadas.has(g.id) && String(g.venc || '').slice(0, 7) === M.iso) { usadas.add(g.id); M.itens.push({ data: g.venc, titulo: g.titulo, valor: g.valor, sit: g.status === 'pago' ? ['Paga', 'ok'] : g.venc < hoje ? ['Vencida', 'venc'] : ['Em aberto', 'ab'], guia: g }); }
    for (const p of D.parcelamentos || []) if (String(p.venc || '').slice(0, 7) === M.iso) M.itens.push({ data: p.venc, titulo: p.titulo, valor: p.valor, sit: ['Parcela', 'ab'] });
    const E = D.empresa || {};
    for (const f of feriadosDoAno(M.a, E.uf || '', E.cidade || '')) if (f.data.slice(0, 7) === M.iso) M.itens.push({ data: f.data, titulo: f.nome, sit: [f.tipo === 'facultativo' ? 'Ponto facultativo' : `Feriado ${f.tipo}`, 'fer'], feriado: true });
    const cv = D.certificado?.validade;
    if (cv) {
      const ren = new Date(cv + 'T12:00:00'); ren.setDate(ren.getDate() - 30); const ri = ren.toISOString().slice(0, 10);
      if (cv.slice(0, 7) === M.iso) M.itens.push({ data: cv, titulo: 'Certificado digital vence', sit: ['Certificado', 'venc'], obs: 'Peça a renovação ao escritório' });
      if (ri.slice(0, 7) === M.iso) M.itens.push({ data: ri, titulo: 'Renovar certificado digital', sit: ['Faltam 30 dias', 'ab'], obs: 'Toque em Certificado digital para pedir a renovação' });
    }
    const al = E.alvara; if (al?.mes && al?.dia && Number(al.mes) === M.m) M.itens.push({ data: `${M.iso}-${String(Math.min(Number(al.dia), ultimoDia(M.a, M.m))).padStart(2, '0')}`, titulo: `Alvará · ${al.nome || 'taxa de funcionamento'}`, sit: ['Prazo anual', 'ab'], obs: al.obs || '' });
    M.itens.sort((x, y) => String(x.data).localeCompare(String(y.data)));
  }
  return out;
}
// vencimentos de hoje até 2 dias (para o número no atalho "Agenda")
export function proximos2dias(D) {
  const hoje = hojeISO(); const lim = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  return montarAgenda(D).flatMap((M) => M.itens).filter((x) => !x.feriado && x.sit[1] !== 'ok' && x.data >= hoje && x.data <= lim).length;
}
export function telaAgenda(ctx) {
  const { D, abrirGuia } = ctx;
  const ms = montarAgenda(D);
  const hoje = hojeISO();
  return h('div', { class: 'ca-ag' },
    h('div', { class: 'ca-aviso' }, icon('clock', 16), h('span', null, PRAZO_GUIAS)),
    D.empresa && !D.empresa.cidade ? h('small', { class: 'ca-mut' }, 'Feriados nacionais e do estado. Os municipais aparecem quando o escritório informar a cidade da empresa.') : null,
    ...ms.map((M) => h('div', null, h('div', { class: 'ca-sec' }, M.nome),
      M.itens.length ? h('div', { class: 'ca-card ca-agl' }, ...M.itens.map((x) => h('button', { type: 'button', class: 'ca-agi' + (x.feriado ? ' fer' : '') + (x.data < hoje && x.sit[1] !== 'ok' ? ' passou' : ''), onclick: () => (x.guia && abrirGuia ? abrirGuia(x.guia) : null) },
        h('span', { class: 'ca-agd' }, h('b', null, String(x.data).slice(8, 10)), h('small', null, MESES[Number(String(x.data).slice(5, 7)) - 1].slice(0, 3))),
        h('span', { class: 'ca-agt' }, h('b', null, x.titulo), x.prevista ? h('small', { class: 'ca-mut' }, x.honor ? 'Vencimento do honorário' : 'O escritório ainda vai enviar esta guia') : x.valor != null ? h('small', { class: 'ca-mut' }, brl(x.valor)) : x.obs ? h('small', { class: 'ca-mut' }, x.obs) : null),
        pill(x.sit))))
        : h('div', { class: 'ca-card ca-mut' }, 'Nenhum vencimento neste mês.'))));
}

// ------------------------------------------------------------------ certidões
export function telaCertidoes(ctx) {
  const { D, api, recarregar, preview } = ctx;
  const hoje = hojeISO();
  const box = h('div', { class: 'ca-certs' });
  const ultima = (k) => (D.certidoes || []).filter((c) => (c.dados?.modelo || '') === k).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))[0] || null;
  const linha = (c) => {
    const u = ultima(c.k);
    const pedida = u && u.do_cliente && u.status !== 'concluido';
    const valida = u && u.arquivo && u.status === 'concluido' && (!u.venc || u.venc >= hoje);
    const sit = pedida ? ['Solicitada', 'ab'] : valida ? [u.venc ? `Válida até ${dmy(u.venc)}` : 'Enviada', 'ok'] : u && u.arquivo ? ['Vencida', 'venc'] : null;
    const pedir = async (b) => {
      if (!api) return; b.disabled = true;
      try { await api.pedir({ tipo: 'certidao', titulo: c.nome, texto: '', dados: { modelo: c.k } }, []); toast('Certidão solicitada. ' + PRAZO_CERT); recarregar?.(); } catch (e) { toast(e.message); b.disabled = false; }
    };
    return h('div', { class: 'ca-card ca-cert' },
      h('div', { class: 'ca-gl' }, h('span', null, h('b', null, c.nome), h('small', { class: 'ca-mut' }, c.sub)), sit ? pill(sit) : null),
      pedida ? h('small', { class: 'ca-mut' }, `Pedida em ${dmy(u.criado_em)}. ${PRAZO_CERT}`) : null,
      h('div', { class: 'ca-bts' },
        u && u.arquivo ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.ver(u) }, icon('doc', 14), ' Ver') : null,
        u && u.arquivo ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.baixar(u) }, icon('baixar', 14), ' Baixar') : null,
        pedida ? null : h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-cert-' + c.k, disabled: preview, onclick: (e) => pedir(e.currentTarget) }, valida ? 'Pedir atualizada' : 'Solicitar')));
  };
  rc(box, h('div', { class: 'ca-aviso' }, icon('clock', 16), h('span', null, 'Toque em Solicitar e o escritório emite para você. ' + PRAZO_CERT)), ...CERTIDOES.map(linha));
  return box;
}

// ------------------------------------------------------------------ pedidos ao escritório
export function listaPedidos(ctx, tipos, vazioTxt) {
  const { D } = ctx;
  const l = (D.pedidosTodos || []).filter((x) => tipos.includes(x.tipo));
  if (!l.length) return h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, vazioTxt));
  return h('div', null, ...l.map((x) => h('button', { type: 'button', class: 'ca-card ca-ped', onclick: () => ctx.abrirPedido(x) },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo, !x.visto ? h('span', { class: 'ca-novo' }, 'novo') : null), pill(sitTxt(x))),
    h('small', { class: 'ca-mut' }, `Pedido em ${dmy(x.criado_em)}${x.texto ? ' · ' + String(x.texto).slice(0, 60) : ''}`),
    x.status === 'concluido' && x.arquivo ? h('small', { class: 'ca-okt' }, '✓ Arquivo do escritório disponível') : null)));
}
// notas fiscais do cliente: as pedidas pelo app e as enviadas pelo escritório, com número, para quem, valor e data
export function listaNotas(ctx) {
  const { D, api } = ctx;
  const todas = D.notas || [];
  if (!todas.length) return h('div', { class: 'ca-vazio' }, icon('caixa', 22), h('p', null, 'Peça a emissão de uma nota: o escritório emite e ela fica guardada aqui, com o PDF e o XML.'));
  const lista = h('div', { class: 'ca-notas' });
  const pinta = (q = '') => {
    const t = q.trim().toLowerCase(); const td = t.replace(/\D/g, '');
    const l = todas.filter((x) => { if (!t) return true; const L = linhaNota(x); return [L.numero, L.quem, x.titulo, x.dados?.dest?.doc].join(' ').toLowerCase().includes(t) || (td && (String(x.dados?.nf?.num || '').includes(td) || String(x.dados?.dest?.doc || '').includes(td))); });
    rc(lista, ...(l.length ? l.map((x) => {
      const L = linhaNota(x); const d = x.dados || {};
      const pdf = x.status === 'concluido' && x.arquivo ? { a: x.arquivo, n: x.arquivo_nome || 'nota.pdf' } : null;
      const xml = x.status === 'concluido' && d.xml?.a ? { a: d.xml.a, n: d.xml.n || 'nota.xml' } : null;
      return h('div', { class: 'ca-card ca-nota', id: 'ca-nota-' + x.id },
        h('button', { type: 'button', class: 'ca-notab', onclick: () => ctx.abrirPedido(x) },
          h('span', { class: 'ca-notat' }, h('b', null, L.numero || L.tipo), L.numero ? h('small', { class: 'ca-mut' }, L.tipo) : null, !x.visto && !d.enviada ? h('span', { class: 'ca-novo' }, 'novo') : null, d.nf?.amb === 2 ? h('span', { class: 'ca-teste' }, 'TESTE') : null),
          h('span', { class: 'ca-notaq' }, L.quem || x.titulo),
          h('span', { class: 'ca-notav' }, h('b', null, L.valor), h('small', { class: 'ca-mut' }, L.data))),
        x.status !== 'concluido' || d.cancelada || d.acao ? h('div', { class: 'ca-notas-st' }, pill(sitTxt(x))) : (pdf || xml) ? h('div', { class: 'ca-bts' },
          pdf ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.verArq(pdf.a, pdf.n) }, icon('nfse', 14), ' PDF')
            : xml && d.tipo === 'nfse' ? h('button', { type: 'button', class: 'ca-bt', id: 'ca-nota-pdf-' + x.id, onclick: () => pdfDoXml(api, xml.a, `NFS-e ${d.nf?.num || ''} ${L.quem || ''}`.trim()) }, icon('nfse', 14), ' PDF') : null,
          xml ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.baixarArq(xml.a, xml.n) }, icon('baixar', 14), ' XML') : null) : null);
    }) : [h('p', { class: 'ca-mut', style: { textAlign: 'center', padding: '18px 0' } }, 'Nenhuma nota com essa busca.')]));
  };
  pinta();
  return h('div', null, todas.length > 4 ? h('input', { class: 'ca-in ca-busca', id: 'ca-notas-busca', type: 'search', placeholder: 'Buscar por número ou cliente', oninput: (e) => pinta(e.target.value) }) : null, lista);
}
export function detalhePedido(ctx, x) {
  const { api } = ctx;
  const d = x.dados || {};
  const arqs = [x.arquivo ? { a: x.arquivo, n: x.arquivo_nome, prin: true } : null, d.xml?.a ? { a: d.xml.a, n: d.xml.n || 'nota.xml' } : null, ...(d.entregas || [])].filter(Boolean);
  return h('div', { class: 'ca-form' },
    h('div', { class: 'ca-gl' }, h('b', null, x.titulo), pill(sitTxt(x))),
    d.enviada ? h('small', { class: 'ca-mut' }, `Enviada pelo escritório em ${dmy(x.criado_em)}`) : d.devolvido ? null : h('div', { class: 'ca-pass' }, ...['Solicitação enviada', x.tipo === 'nota' ? 'Em emissão' : 'Em andamento', x.tipo === 'nota' ? 'Nota pronta' : 'Concluído'].map((t, i) => h('span', { class: (['aberto', 'andamento', 'concluido'].indexOf(x.status === 'respondido' ? 'concluido' : x.status) >= i) ? 'ok' : '' }, h('i', null, String(i + 1)), t))),
    x.status === 'concluido' && arqs.length ? h('div', { class: 'ca-card ca-pronto' }, h('b', null, x.tipo === 'nota' ? 'Sua nota está pronta' : 'Arquivos do escritório'),
      !x.arquivo && d.xml?.a && d.tipo === 'nfse' && !d.acao ? h('div', { class: 'ca-gl' }, h('span', null, '📄 ', d.nf?.amb === 2 ? 'PDF da nota (teste)' : 'PDF da nota (DANFSe)'), h('span', { class: 'ca-bts' },
        h('button', { type: 'button', class: 'ca-bt', id: 'ca-det-pdf', onclick: () => pdfDoXml(api, d.xml.a, `NFS-e ${d.nf?.num || ''}${d.nf?.amb === 2 ? ' TESTE' : ''}`) }, 'Ver / salvar PDF'))) : null,
      d.tipo === 'nfse' && !d.acao && d.nf?.chave && d.nf?.amb !== 2 ? h('div', { class: 'ca-gl', id: 'ca-det-portal' }, h('span', null, '🔎 ', 'Conferir no portal nacional'), h('span', { class: 'ca-bts' },
        h('a', { class: 'ca-bt', id: 'ca-det-portal-a', href: urlConsultaNfse(d.nf.chave), target: '_blank', rel: 'noopener' }, 'Abrir'))) : null,
      ...arqs.map((f) => h('div', { class: 'ca-gl' }, h('span', null, '📄 ', f.n || 'arquivo'), h('span', { class: 'ca-bts' },
        /\.pdf$/i.test(f.n || '') ? h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.verArq(f.a, f.n) }, 'Ver / imprimir') : null,
        h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.baixarArq(f.a, f.n) }, icon('baixar', 14), ' Baixar'))))) : null,
    d.resposta || x.resposta_texto ? h('div', { class: 'ca-card' }, h('small', { class: 'ca-mut' }, 'Resposta do escritório'), h('p', { class: 'ca-pre' }, d.resposta || x.resposta_texto)) : null,
    d.senhaCert && x.status === 'concluido' ? (() => { const v = h('b', { class: 'ca-senha' }, '••••••••'); return h('div', { class: 'ca-card' }, h('small', { class: 'ca-mut' }, 'Senha do certificado'), h('div', { class: 'ca-gl' }, v, h('span', { class: 'ca-bts' }, h('button', { type: 'button', class: 'ca-bt', onclick: (e) => { const ab = v.textContent.startsWith('•'); v.textContent = ab ? d.senhaCert : '••••••••'; e.currentTarget.textContent = ab ? 'Ocultar' : 'Mostrar'; } }, 'Mostrar'), h('button', { type: 'button', class: 'ca-bt', onclick: async () => { try { await navigator.clipboard.writeText(d.senhaCert); toast('Senha copiada.'); } catch { toast('Não consegui copiar.'); } } }, 'Copiar'))), h('small', { class: 'ca-mut' }, 'Guarde a senha em lugar seguro. Não mande por mensagem.')); })() : null,
    x.tipo === 'nota' && d.devolvido && !d.acao ? h('div', { class: 'ca-card ca-dev', id: 'ca-dev' }, h('b', null, 'O escritório devolveu este pedido'), h('p', { class: 'ca-pre' }, d.devolvido.motivo || ''),
      ctx.reenviarNota ? h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-reenviar', onclick: () => ctx.reenviarNota(d) }, 'Corrigir e enviar de novo') : null) : null,
    x.tipo === 'nota' && d.tipo === 'nfse' && x.status === 'concluido' && !d.acao && !d.cancelada && ctx.pedirCancelamento ? h('button', { type: 'button', class: 'ca-bt ca-bt-canc', id: 'ca-cancelar', onclick: () => ctx.pedirCancelamento(x) }, 'Pedir cancelamento desta nota') : null,
    x.tipo === 'nota' ? (d.dest?.nome || d.dest?.doc || d.v === 2 || d.acao ? resumoNota(d) : null) : x.texto ? h('div', { class: 'ca-card' }, h('small', { class: 'ca-mut' }, 'O que você pediu'), h('p', { class: 'ca-pre' }, x.texto)) : null,
    (d.anexos || []).length ? h('div', { class: 'ca-card' }, h('small', { class: 'ca-mut' }, 'Seus anexos'), ...d.anexos.map((f) => h('button', { type: 'button', class: 'ca-bt', onclick: () => api?.baixarArq(f.a, f.n) }, icon('clipe', 14), ' ', f.n))) : null);
}

// pedido de cancelamento de uma NFS-e emitida: o escritório autoriza (o cancelamento vai à Sefin pelo escritório)
export function formCancelamento(ctx, x) {
  const { api, recarregar, fechar } = ctx;
  const nfd = x.dados?.nf || {}; const st = { motivo: '1', texto: '' };
  const err = h('small', { class: 'ca-err', id: 'ca-canc-err' });
  return h('div', { class: 'ca-form' },
    h('div', { class: 'ca-card' }, h('b', null, nfd.num ? `NFS-e nº ${nfd.num}` : x.titulo), h('small', { class: 'ca-mut' }, [x.dados?.tomador?.nome, x.dados?.total != null ? brl(x.dados.total) : ''].filter(Boolean).join(' · '))),
    campo('Motivo', 'O motivo vai no pedido de cancelamento da nota.', sel(st, 'motivo', MOTIVOS_CANC, { id: 'ca-canc-mot' }), true),
    campo('Explique', 'Uma frase basta: o que aconteceu.', h('textarea', { class: 'ca-ta', id: 'ca-canc-txt', rows: 3, oninput: (e) => { st.texto = e.target.value; } }), true),
    h('small', { class: 'ca-mut' }, 'O escritório confere e autoriza o cancelamento. Algumas prefeituras só permitem cancelar dentro de um prazo.'),
    err,
    h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-canc-ok', onclick: async (e) => {
      if (st.texto.trim().length < 15) { err.textContent = 'Explique o motivo em pelo menos 15 letras.'; return; }
      const b = e.currentTarget; b.disabled = true;
      const motivoTxt = (MOTIVOS_CANC.find((m) => m[0] === st.motivo) || [])[1];
      try {
        await api.pedir({ tipo: 'nota', titulo: `Cancelar NFS-e${nfd.num ? ' nº ' + nfd.num : ''}`.slice(0, 160), texto: st.texto.trim(),
          dados: { tipo: 'nfse', acao: 'cancelar', cMotivo: st.motivo, motivoTxt, motivo: st.texto.trim(), ref: { id: x.id, num: nfd.num || '', chave: nfd.chave || '', amb: nfd.amb || null, quem: x.dados?.tomador?.nome || '', total: x.dados?.total ?? null } } }, []);
        toast('Pedido de cancelamento enviado ao escritório.'); fechar?.(); recarregar?.();
      } catch (er) { err.textContent = er.message; b.disabled = false; }
    } }, 'Pedir o cancelamento'));
}
export function formPedido(ctx) {
  const { api, recarregar, fechar } = ctx;
  const fixo = ctx.assunto || null; // pedido do DP (assunto já escolhido e texto-modelo)
  const st = { assunto: fixo || ASSUNTOS[0], texto: ctx.textoInicial || '' };
  const arqs = [];
  const err = h('small', { class: 'ca-err' });
  const enviar = async (b) => {
    if (st.texto.trim().length < 5) { err.textContent = 'Conte em poucas palavras o que você precisa.'; return; }
    b.disabled = true;
    try { await api.pedir({ tipo: 'pedido', titulo: st.assunto, texto: st.texto.trim(), dados: { assunto: st.assunto } }, arqs); toast('Pedido enviado ao escritório.'); fechar?.(); recarregar?.(); } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  return h('div', { class: 'ca-form' },
    fixo ? null : campo('Assunto', 'Escolha o tipo de pedido. Se não achar, use “Outro”.', sel(st, 'assunto', ASSUNTOS, { id: 'ca-ped-assunto' })),
    campo('O que você precisa', 'Explique com detalhes: o escritório responde por aqui.', h('textarea', { class: 'ca-ta', id: 'ca-ped-txt', rows: fixo ? 6 : 4, placeholder: 'Ex.: preciso de uma declaração de faturamento dos últimos 12 meses', oninput: (e) => { st.texto = e.target.value; err.textContent = ''; } }, st.texto), true),
    campo('Anexos', 'Documentos ou fotos que ajudem o escritório.', anexos(arqs)),
    err, h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-ped-ok', onclick: (e) => enviar(e.currentTarget) }, 'Enviar pedido'));
}

// ------------------------------------------------------------------ certificado digital
// o cliente envia o próprio certificado A1 (se o escritório liberou): vai direto ao servidor, criptografado
function meuCertificado(ctx) {
  const { api, recarregar, fechar } = ctx;
  const cc = ctx.D?.certCliente; if (!cc || !api?.certEnviar) return null;
  const err = h('small', { class: 'ca-err', id: 'ca-mc-err' });
  const remover = h('button', { type: 'button', class: 'ca-bt ca-bt-canc', id: 'ca-mc-remover', onclick: async (e) => {
    const b = e.currentTarget;
    if (!(await confirmar({ titulo: 'Remover seu certificado?', texto: 'A emissão automática das suas notas fica parada até um novo certificado ser enviado.', ok: 'Remover', perigo: true }))) return;
    b.disabled = true;
    try { await api.certRemover(); toast('Certificado removido.'); fechar?.(); recarregar?.(); } catch (er) { err.textContent = er.message; b.disabled = false; }
  } }, 'Remover meu certificado');
  if (cc.pendente) return h('div', { class: 'ca-card ca-mc', id: 'ca-mc-pend' }, h('b', null, 'Certificado enviado: aguardando o escritório aprovar'),
    h('small', { class: 'ca-mut' }, `${cc.pendente.titular || ''} · válido até ${dmy(cc.pendente.validade)} · enviado em ${dmy(cc.pendente.enviado_em)}`), err, remover);
  if (cc.ativo?.do_cliente) return h('div', { class: 'ca-card ca-mc', id: 'ca-mc-ativo' }, h('b', null, 'Seu certificado está em uso'),
    h('small', { class: 'ca-mut' }, `${cc.ativo.titular || ''} · válido até ${dmy(cc.ativo.validade)}. O escritório usa para emitir suas notas de serviço.`), err, remover);
  if (!cc.permitir) return null;
  const st = { arq: null, senha: '', aceite: false };
  const nome = h('span', { class: 'ca-mut' }, 'Nenhum arquivo');
  const fi = h('input', { type: 'file', id: 'ca-mc-arq', accept: '.pfx,.p12,application/x-pkcs12', style: { display: 'none' }, onchange: (e) => { st.arq = e.target.files?.[0] || null; nome.textContent = st.arq?.name || 'Nenhum arquivo'; } });
  return h('div', { class: 'ca-card ca-mc', id: 'ca-mc-enviar' },
    h('b', null, 'Enviar meu certificado digital'),
    h('small', { class: 'ca-mut' }, 'Para o escritório emitir suas notas de serviço sem você precisar passar a senha. O arquivo vai direto para o servidor, guardado com criptografia: ninguém consegue baixar nem ver a senha.'),
    h('div', { class: 'ca-gl' }, h('label', { class: 'ca-bt', for: 'ca-mc-arq' }, 'Escolher arquivo .pfx'), nome, fi),
    campo('Senha do certificado', '', h('input', { class: 'ca-in', type: 'password', id: 'ca-mc-senha', autocomplete: 'new-password', oninput: (e) => { st.senha = e.target.value; } }), true),
    h('label', { class: 'ca-mc-aceite' }, h('input', { type: 'checkbox', id: 'ca-mc-aceite', onchange: (e) => { st.aceite = e.target.checked; } }), h('span', null, 'Autorizo o escritório a emitir notas fiscais de serviço em nome da minha empresa com este certificado.')),
    err,
    h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-mc-ok', onclick: async (e) => {
      err.textContent = '';
      if (!st.arq) { err.textContent = 'Escolha o arquivo .pfx do certificado A1.'; return; }
      if (!st.senha) { err.textContent = 'Digite a senha do certificado.'; return; }
      if (!st.aceite) { err.textContent = 'Marque a autorização para continuar.'; return; }
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Enviando e conferindo…';
      try { await api.certEnviar(st.arq, st.senha); toast('Certificado enviado. O escritório vai aprovar.'); fechar?.(); recarregar?.(); }
      catch (er) { err.textContent = er.message; b.disabled = false; b.textContent = 'Enviar certificado'; }
    } }, 'Enviar certificado'));
}
export function formCertificado(ctx) {
  const { api, recarregar, fechar } = ctx;
  const st = { modelo: 'A1 (arquivo)', titular: 'Da empresa (e-CNPJ)', obs: '' };
  const err = h('small', { class: 'ca-err' });
  const cv = ctx.D?.certificado?.validade; const hoje = hojeISO(); const em30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  return h('div', { class: 'ca-form' },
    meuCertificado(ctx),
    ctx.D?.certCliente?.permitir || ctx.D?.certCliente?.pendente || ctx.D?.certCliente?.ativo?.do_cliente ? h('div', { class: 'ca-sec' }, 'Ou peça um certificado ao escritório') : null,
    cv ? h('div', { class: 'ca-card ca-certv' }, h('small', { class: 'ca-mut' }, 'Seu certificado digital'), h('div', { class: 'ca-gl' }, h('b', null, cv < hoje ? `Venceu em ${dmy(cv)}` : `Válido até ${dmy(cv)}`), h('span', { class: 'ca-pill ' + (cv < hoje ? 'venc' : cv <= em30 ? 'ab' : 'ok') }, cv < hoje ? 'Vencido' : cv <= em30 ? 'Renovar' : 'Em dia'))) : null,
    h('div', { class: 'ca-aviso' }, icon('cert', 16), h('span', null, 'O escritório providencia o certificado e envia o arquivo e a senha aqui no app, só para você.')),
    campo('Tipo', 'A1 é um arquivo instalado no computador (vale 1 ano). A3 fica num cartão ou token (vale até 3 anos).', sel(st, 'modelo', ['A1 (arquivo)', 'A3 (cartão ou token)', 'Não sei'], { id: 'ca-cd-modelo' })),
    campo('Para quem', 'e-CNPJ é o certificado da empresa. e-CPF é o certificado de uma pessoa (sócio).', sel(st, 'titular', ['Da empresa (e-CNPJ)', 'De um sócio (e-CPF)'], { id: 'ca-cd-titular' })),
    campo('Observação', 'Ex.: o certificado atual vence em março; prefiro atendimento por vídeo.', h('textarea', { class: 'ca-ta', rows: 2, id: 'ca-cd-obs', oninput: (e) => { st.obs = e.target.value; } })),
    err, h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-cd-ok', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await api.pedir({ tipo: 'pedido', titulo: 'Certificado digital', texto: [st.modelo, st.titular, st.obs.trim()].filter(Boolean).join(' · '), dados: { assunto: 'Certificado digital', certificado: { modelo: st.modelo, titular: st.titular } } }, []); toast('Pedido de certificado enviado ao escritório.'); fechar?.(); recarregar?.(); } catch (er) { err.textContent = er.message; b.disabled = false; } } }, (cv && cv <= em30) ? 'Pedir renovação' : 'Solicitar certificado'));
}

// ------------------------------------------------------------------ solicitação de emissão de nota
const AJ = {
  doc: 'CNPJ (empresa) ou CPF (pessoa física) de quem vai receber a nota.',
  nome: 'Nome completo ou razão social, como está no cadastro da Receita.',
  ie: 'Inscrição Estadual do comprador. Só se ele for contribuinte do ICMS. Se não tiver, deixe em branco ou escreva ISENTO.',
  end: 'Rua, número, bairro, cidade, UF e CEP de quem recebe a nota.',
  email: 'E-mail para onde a nota pode ser enviada.',
  fone: 'Telefone de contato de quem recebe a nota.',
  nat: 'O motivo da nota: venda, devolução, remessa para conserto, bonificação, transferência…',
  cf: 'Marque “Sim” se quem compra vai usar o produto e não vai revender (ex.: pessoa física, uso e consumo).',
  ref: 'Na devolução, a chave de 44 números da nota que está sendo devolvida.',
  itens: 'Cada produto da nota: descrição, quantidade, unidade (UN, KG, CX…) e valor de cada unidade.',
  compra: 'Envie o XML (ou o PDF) da nota de compra: o apura. lista os produtos para você escolher, e o escritório sabe exatamente qual produto é.',
  frete: 'Quem paga o transporte: você (vendedor), o comprador, ou sem frete (o comprador retira).',
  transp: 'Nome e CNPJ da transportadora, se houver.',
  vol: 'Quantidade de volumes (caixas, fardos…) e o tipo.',
  peso: 'Peso bruto total da mercadoria, em quilos.',
  pag: 'Como o comprador vai pagar.',
  cond: 'À vista ou a prazo. A prazo: em quantas parcelas e o primeiro vencimento.',
  obs: 'O que deve sair escrito nas observações da nota (ex.: número do pedido do cliente).',
  anx: 'Pedido de compra, contrato, fotos ou qualquer documento que ajude.',
  tom: 'CNPJ ou CPF de quem contratou o serviço (o tomador).',
  serv: 'O que foi feito, do jeito que deve sair escrito na nota.',
  valor: 'Valor total do serviço, antes de qualquer desconto de imposto.',
  local: 'Cidade onde o serviço foi feito. Define para qual prefeitura vai o ISS.',
  ret: 'Algumas empresas descontam impostos ao pagar (ISS, INSS, IR, PIS, COFINS, CSLL). Se não souber, marque “Não sei”: o escritório confere.',
  quando: 'Mês em que o serviço foi feito.',
};
export function formNota(ctx) {
  const { api, recarregar, fechar } = ctx;
  const st = { tipo: 'nfse', doc: '', nome: '', ie: '', end: '', email: '', fone: '', natureza: 'Venda', consumidor: 'Não', chaveRef: '', freteQuem: 'Sem frete', transp: '', transpDoc: '', vol: '', esp: '', peso: '',
    forma: 'Pix', cond: 'À vista', parc: '', venc1: '', obs: '', servico: '', valor: '', local: '', ret: 'Não', quando: hojeISO().slice(0, 7) };
  const itens = [{ d: '', q: '1', u: 'UN', v: '' }];
  const compras = []; const arqs = [];
  if (ctx.reenviar?.v === 2) st.tipo = 'nfse';
  const err = h('small', { class: 'ca-err', id: 'ca-nota-err' });
  const corpo = h('div', { class: 'ca-form' });
  const tabItens = h('div', { class: 'ca-itens' });
  const tot = h('b', { id: 'ca-nota-tot' });
  const somar = () => { tot.textContent = brl(itens.reduce((t, i) => t + n2(i.q) * n2(i.v), 0)); };
  const desenhaItens = () => {
    rc(tabItens, ...itens.map((it, i) => h('div', { class: 'ca-item' },
      h('input', { class: 'ca-in ca-id', placeholder: 'Descrição do produto', value: it.d, 'aria-label': 'Descrição', oninput: (e) => { it.d = e.target.value; } }),
      h('div', { class: 'ca-iq' },
        h('input', { class: 'ca-in', inputmode: 'decimal', placeholder: 'Qtd.', value: it.q, 'aria-label': 'Quantidade', oninput: (e) => { it.q = e.target.value; somar(); } }),
        h('input', { class: 'ca-in', placeholder: 'Un.', value: it.u, maxlength: 6, 'aria-label': 'Unidade', oninput: (e) => { it.u = e.target.value.toUpperCase(); } }),
        h('input', { class: 'ca-in', inputmode: 'decimal', placeholder: it.ref ? `compra ${brl(it.ref)}` : 'Valor unit.', value: it.v, 'aria-label': 'Valor unitário', oninput: (e) => { it.v = e.target.value; somar(); } }),
        itens.length > 1 ? h('button', { type: 'button', class: 'ca-anxx', 'aria-label': 'Tirar produto', onclick: () => { itens.splice(i, 1); desenhaItens(); } }, '×') : null),
      it.ncm ? h('small', { class: 'ca-mut' }, `NCM ${it.ncm} · da nota de compra`) : null)));
    somar();
  };
  // nota de compra: XML lista os produtos; PDF tenta ler o DANFE
  const escolhaCompra = h('div');
  const importarCompra = () => {
    const i = h('input', { type: 'file', accept: '.xml,application/xml,text/xml,application/pdf', style: { display: 'none' }, onchange: async () => {
      const f = i.files?.[0]; i.remove(); if (!f) return;
      compras.push(f);
      try {
        const L = await import('../fiscal/leitura.js');
        let prods = [];
        if (/\.xml$/i.test(f.name) || /xml/.test(f.type)) prods = L.lerXmlNFe(await f.text(), f.name).itens;
        else { const pg = await L.textoDoPdf(new Uint8Array(await f.arrayBuffer())); prods = (L.lerDanfe(pg, f.name)[0]?.itens) || []; }
        if (!prods.length) { toast('Nota anexada. Não consegui listar os produtos: escreva abaixo.'); return; }
        const marc = new Set();
        rc(escolhaCompra, h('div', { class: 'ca-card ca-compra' }, h('b', null, `Produtos da nota de compra (${prods.length})`), h('small', { class: 'ca-mut' }, 'Marque os que vão na nota de venda.'),
          ...prods.map((p, k) => h('label', { class: 'ca-chk' }, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? marc.add(k) : marc.delete(k)) }), h('span', null, p.xProd, h('small', { class: 'ca-mut' }, ` · ${p.qCom} ${p.uCom}${p.vProd && p.qCom ? ' · ' + brl(p.vProd / p.qCom) + '/un' : ''}`)))),
          h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-compra-ok', onclick: () => {
            const novos = [...marc].map((k) => prods[k]).map((p) => ({ d: p.xProd, q: String(p.qCom || 1).replace('.', ','), u: (p.uCom || 'UN').toUpperCase(), v: '', ref: p.vProd && p.qCom ? p.vProd / p.qCom : null, ncm: p.ncm || '' }));
            if (!novos.length) { toast('Marque pelo menos um produto.'); return; }
            if (itens.length === 1 && !itens[0].d) itens.splice(0, 1);
            itens.push(...novos); rc(escolhaCompra); desenhaItens();
          } }, 'Usar os marcados')));
      } catch (e) { toast('Nota anexada. ' + (e.message || 'Não consegui ler a nota.')); }
    } });
    document.body.appendChild(i); i.click();
  };
  // Copiar Nota: as últimas notas (com os dados de quem recebeu) preenchem o formulário; data e anexos não vão
  const copiaveis = (ctx.D?.notas || []).filter((x) => x.dados?.dest?.nome || x.dados?.dest?.doc).slice(0, 5);
  let copiada = null;
  const copiar = (x) => {
    const d = x.dados || {}; const de = d.dest || {};
    Object.assign(st, { tipo: d.tipo === 'nfse' ? 'nfse' : 'nfe', doc: docFmt(de.doc || ''), nome: de.nome || '', ie: de.ie || '', end: de.end || '', email: de.email || '', fone: de.fone || '', obs: d.obs || '', chaveRef: '', venc1: '', quando: hojeISO().slice(0, 7) });
    if (st.tipo === 'nfe') {
      Object.assign(st, { natureza: d.natureza && ['Venda', 'Devolução', 'Remessa para conserto', 'Remessa em bonificação', 'Transferência'].includes(d.natureza) ? d.natureza : (d.natureza ? 'Outra' : 'Venda'), consumidor: d.consumidor || 'Não',
        freteQuem: d.frete?.quem || 'Sem frete', transp: d.frete?.transp || '', transpDoc: d.frete?.doc || '', vol: d.frete?.vol || '', esp: d.frete?.esp || '', peso: d.frete?.peso || '',
        forma: d.pag?.forma || 'Pix', cond: d.pag?.cond || 'À vista', parc: d.pag?.parc || '' });
      if (st.natureza === 'Devolução') st.natureza = 'Venda';
      const its = (d.itens || []).map((i) => ({ d: i.d || '', q: String(i.q ?? 1).replace('.', ','), u: i.u || 'UN', v: i.v ? String(i.v).replace('.', ',') : '', ncm: i.ncm || '' }));
      itens.splice(0, itens.length, ...(its.length ? its : [{ d: '', q: '1', u: 'UN', v: '' }]));
    } else Object.assign(st, { servico: d.servico || '', valor: d.valor != null ? String(d.valor).replace('.', ',') : (d.total != null ? String(d.total).replace('.', ',') : ''), local: d.local || '', ret: d.ret || 'Não' });
    copiada = x.id; desenha(); toast('Dados copiados. Confira o valor e envie.');
  };
  const blocoCopiar = () => (copiaveis.length ? h('div', { class: 'ca-copiar', id: 'ca-copiar' }, h('div', { class: 'ca-sec' }, 'Copiar Nota:'),
    ...copiaveis.map((x) => { const L = linhaNota(x); return h('button', { type: 'button', class: 'ca-copn' + (copiada === x.id ? ' on' : ''), id: 'ca-copn-' + x.id, onclick: () => copiar(x) },
      h('span', null, h('b', null, L.numero || L.tipo), ` · ${L.quem}`), h('small', { class: 'ca-mut' }, [L.valor, L.data].filter(Boolean).join(' · '))); })) : null);
  let nfBox = null;
  const desenha = () => {
    const nfe = st.tipo === 'nfe';
    // Só NFS-e pelo app (NF-e não é emitida por aqui); pedidos antigos de NF-e abrem sem abas
    const abas = null;
    // NFS-e: formulário em três etapas, com o modelo do escritório (clienteNfseForm.js)
    if (!nfe) { nfBox ||= formNfseApp({ ...ctx }); rc(corpo, abas, nfBox); return; }
    rc(corpo,
      blocoCopiar(),
      abas,
      ...(nfe ? [h('div', { class: 'ca-sec' }, 'Para quem é a nota'),
        campo('CNPJ ou CPF', AJ.doc, inp(st, 'doc', { id: 'ca-n-doc', inputmode: 'numeric', placeholder: '00.000.000/0000-00' }), true),
        campo('Nome ou razão social', AJ.nome, inp(st, 'nome', { id: 'ca-n-nome', maxlength: 120 }), true),
        campo('Inscrição estadual', AJ.ie, inp(st, 'ie', { id: 'ca-n-ie' })),
        campo('Endereço completo', AJ.end, inp(st, 'end', { id: 'ca-n-end', placeholder: 'Rua, número, bairro, cidade/UF, CEP' }), true),
        h('div', { class: 'ca-2' }, campo('E-mail', AJ.email, inp(st, 'email', { id: 'ca-n-email', type: 'email' })), campo('Telefone', AJ.fone, inp(st, 'fone', { id: 'ca-n-fone', inputmode: 'tel' })))] : []),
      ...(nfe ? [
        h('div', { class: 'ca-sec' }, 'Operação'),
        h('div', { class: 'ca-2' }, campo('Natureza da operação', AJ.nat, sel(st, 'natureza', ['Venda', 'Devolução', 'Remessa para conserto', 'Remessa em bonificação', 'Transferência', 'Outra'], { id: 'ca-n-nat', depois: desenha })),
          campo('Consumidor final?', AJ.cf, sel(st, 'consumidor', ['Não', 'Sim'], { id: 'ca-n-cf' }))),
        st.natureza === 'Devolução' ? campo('Chave da nota devolvida', AJ.ref, inp(st, 'chaveRef', { id: 'ca-n-ref', inputmode: 'numeric', maxlength: 54 }), true) : null,
        h('div', { class: 'ca-sec' }, 'Produtos'),
        h('div', { class: 'ca-cp' }, rot('Importar nota de compra', AJ.compra), h('button', { type: 'button', class: 'ca-bt', id: 'ca-n-compra', onclick: importarCompra }, icon('upload', 14), ' Importar nota de compra (XML ou PDF)'), compras.length ? h('small', { class: 'ca-mut' }, compras.map((f) => f.name).join(' · ')) : null, escolhaCompra),
        h('div', { class: 'ca-cp' }, rot('Itens da nota', AJ.itens, true), tabItens, h('div', { class: 'ca-gl' }, h('button', { type: 'button', class: 'ca-bt', id: 'ca-n-mais', onclick: () => { itens.push({ d: '', q: '1', u: 'UN', v: '' }); desenhaItens(); } }, '+ Produto'), h('span', null, 'Total ', tot))),
        h('div', { class: 'ca-sec' }, 'Frete'),
        campo('Quem paga o frete', AJ.frete, sel(st, 'freteQuem', ['Sem frete', 'Por conta do vendedor (eu)', 'Por conta do comprador', 'Por conta de terceiros'], { id: 'ca-n-frete', depois: desenha })),
        st.freteQuem !== 'Sem frete' ? h('div', null,
          h('div', { class: 'ca-2' }, campo('Transportadora', AJ.transp, inp(st, 'transp', { id: 'ca-n-transp' })), campo('CNPJ da transportadora', AJ.transp, inp(st, 'transpDoc', { inputmode: 'numeric' }))),
          h('div', { class: 'ca-2' }, campo('Volumes', AJ.vol, inp(st, 'vol', { inputmode: 'numeric', placeholder: 'Ex.: 3' })), campo('Tipo de volume', AJ.vol, inp(st, 'esp', { placeholder: 'Ex.: caixas' }))),
          campo('Peso bruto (kg)', AJ.peso, inp(st, 'peso', { inputmode: 'decimal' }))) : null,
        h('div', { class: 'ca-sec' }, 'Pagamento'),
        h('div', { class: 'ca-2' }, campo('Forma de pagamento', AJ.pag, sel(st, 'forma', ['Pix', 'Dinheiro', 'Boleto', 'Cartão de crédito', 'Cartão de débito', 'Transferência', 'Sem pagamento'], { id: 'ca-n-forma' })),
          campo('Condição', AJ.cond, sel(st, 'cond', ['À vista', 'A prazo'], { id: 'ca-n-cond', depois: desenha }))),
        st.cond === 'A prazo' ? h('div', { class: 'ca-2' }, campo('Parcelas', AJ.cond, inp(st, 'parc', { inputmode: 'numeric', placeholder: 'Ex.: 3' }), true), campo('1º vencimento', AJ.cond, inp(st, 'venc1', { type: 'date' }))) : null,
      ] : []),
      h('div', { class: 'ca-sec' }, 'Mais informações'),
      campo('Observações da nota', AJ.obs, h('textarea', { class: 'ca-ta', rows: 2, id: 'ca-n-obs', oninput: (e) => { st.obs = e.target.value; } }, st.obs)),
      campo('Anexos', AJ.anx, anexos(arqs)),
      err,
      h('button', { type: 'button', class: 'ca-bt pri lg', id: 'ca-nota-ok', onclick: (e) => enviar(e.currentTarget) }, nfe ? 'Enviar solicitação' : 'Enviar para o escritório autorizar'));
    if (nfe) desenhaItens();
  };
  const enviar = async (b) => {
    const doc = st.doc.replace(/\D/g, '');
    const falta = [];
    if (st.tipo === 'nfe') {
      if (![11, 14].includes(doc.length)) falta.push('CNPJ ou CPF');
      if (st.nome.trim().length < 3) falta.push('nome');
      if (st.end.trim().length < 8) falta.push('endereço');
    }
    if (st.tipo === 'nfe') {
      const ok = itens.filter((i) => i.d.trim() && n2(i.q) > 0 && n2(i.v) > 0);
      if (!ok.length || ok.length !== itens.filter((i) => i.d.trim() || i.v).length) falta.push('produtos (descrição, quantidade e valor)');
      if (st.natureza === 'Devolução' && st.chaveRef.replace(/\D/g, '').length !== 44) falta.push('chave da nota devolvida');
      if (st.cond === 'A prazo' && !(Number(st.parc) > 0)) falta.push('número de parcelas');
    }
    if (falta.length) { err.textContent = 'Falta preencher: ' + falta.join(', ') + '.'; return; }
    const nfe = st.tipo === 'nfe';
    const total = nfe ? itens.reduce((t, i) => t + n2(i.q) * n2(i.v), 0) : n2(st.valor);
    const dados = { tipo: st.tipo, dest: { doc, nome: st.nome.trim(), ie: st.ie.trim(), end: st.end.trim(), email: st.email.trim(), fone: st.fone.trim() }, obs: st.obs.trim(), total: Math.round(total * 100) / 100,
      ...(nfe ? { natureza: st.natureza, consumidor: st.consumidor, chaveRef: st.chaveRef.replace(/\D/g, ''), itens: itens.filter((i) => i.d.trim()).map((i) => ({ d: i.d.trim(), q: n2(i.q), u: i.u || 'UN', v: n2(i.v), ncm: i.ncm || '' })),
        frete: { quem: st.freteQuem, transp: st.transp.trim(), doc: st.transpDoc.replace(/\D/g, ''), vol: st.vol, esp: st.esp, peso: st.peso }, pag: { forma: st.forma, cond: st.cond, parc: st.parc, venc1: st.venc1 } }
        : { servico: st.servico.trim(), valor: n2(st.valor), local: st.local.trim(), ret: st.ret, quando: st.quando }) };
    b.disabled = true;
    try {
      await api.pedir({ tipo: 'nota', titulo: `${nfe ? 'NF-e' : 'NFS-e'} para ${st.nome.trim()}`.slice(0, 160), texto: brl(total), dados }, [...compras.map((f) => Object.assign(f, { compra: true })), ...arqs]);
      toast('Solicitação enviada. Você recebe aviso quando a nota estiver pronta.'); fechar?.(); recarregar?.();
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  desenha();
  return corpo;
}
// resumo do pedido de nota (o cliente e o escritório veem o mesmo)
export function resumoNota(d = {}) {
  const l = (t, v) => (v ? h('div', { class: 'ca-rl' }, h('small', null, t), h('span', null, v)) : null);
  if (d.acao === 'cancelar') {
    return h('div', { class: 'ca-card ca-resn' }, h('b', null, 'Pedido de cancelamento de NFS-e'), l('Nota', [d.ref?.num ? 'Nº ' + d.ref.num : '', d.ref?.quem].filter(Boolean).join(' · ')), l('Valor', d.ref?.total != null ? brl(d.ref.total) : ''),
      l('Motivo', [d.motivoTxt, d.motivo].filter(Boolean).join(' · ')), d.devolvido ? l('Resposta do escritório', d.devolvido.motivo) : null);
  }
  if (d.v === 2) {
    const t = d.tomador || {}; const sv = d.servico || {}; const tr = d.trib || {}; const c = calcular(d);
    const rets = RETENCOES.filter(([k]) => Number(String(tr.ret?.[k] || '').replace(',', '.')) > 0).map(([k, n]) => `${n} ${tr.ret[k]}% (${brl(c.ret[k])})`);
    return h('div', { class: 'ca-card ca-resn' },
      h('b', null, 'NFS-e · nota de serviço'),
      l('Tomador', [t.nome, docFmt(t.doc)].filter(Boolean).join(' · ')),
      l('Endereço', [[t.logradouro, t.numero].filter(Boolean).join(', '), t.bairro, [t.cidade, t.uf].filter(Boolean).join('/'), t.cep ? 'CEP ' + t.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') : ''].filter(Boolean).join(' · ')),
      l('Contato', [t.email, t.fone].filter(Boolean).join(' · ')),
      l('Serviço', [sv.nome, sv.cTribNac ? 'cód. ' + sv.cTribNac : '', sv.cNBS ? 'NBS ' + sv.cNBS : ''].filter(Boolean).join(' · ')),
      l('Descrição', sv.descricao), l('Data e local', [dmy(d.data), sv.local].filter(Boolean).join(' · ')),
      l('ISS', [(TRIB_ISS.find((x) => x[0] === tr.tribISS) || [])[1], (RET_ISS.find((x) => x[0] === tr.retISS) || [])[1], tr.aliqISS ? tr.aliqISS + '%' : ''].filter(Boolean).join(' · ')),
      rets.length ? l('Retenções', rets.join(' · ')) : null,
      l('Valor do serviço', brl(c.servico)), c.desconto ? l('Desconto', brl(c.desconto)) : null, c.totRet ? l('Líquido', brl(c.liquido)) : null,
      l('Observações', d.obs), d.devolvido ? l('Motivo da devolução', d.devolvido.motivo) : null);
  }
  const nfe = d.tipo !== 'nfse';
  return h('div', { class: 'ca-card ca-resn' },
    h('b', null, nfe ? 'NF-e · nota de comércio (produto)' : 'NFS-e · nota de serviço'),
    l(nfe ? 'Destinatário' : 'Tomador', [d.dest?.nome, docFmt(d.dest?.doc)].filter(Boolean).join(' · ')),
    l('Inscrição estadual', d.dest?.ie), l('Endereço', d.dest?.end), l('Contato', [d.dest?.email, d.dest?.fone].filter(Boolean).join(' · ')),
    ...(nfe ? [
      l('Natureza da operação', d.natureza), l('Consumidor final', d.consumidor), l('Nota devolvida', d.chaveRef),
      (d.itens || []).length ? h('table', { class: 'ca-tit' }, h('thead', null, h('tr', null, h('th', null, 'Produto'), h('th', null, 'Qtd.'), h('th', null, 'Un.'), h('th', null, 'Unit.'), h('th', null, 'Total'))),
        h('tbody', null, ...d.itens.map((i) => h('tr', null, h('td', null, i.d, i.ncm ? h('small', { class: 'ca-mut' }, ` NCM ${i.ncm}`) : null), h('td', null, String(i.q).replace('.', ',')), h('td', null, i.u), h('td', null, brl(i.v)), h('td', null, brl(i.q * i.v)))))) : null,
      l('Frete', [d.frete?.quem, d.frete?.transp, d.frete?.doc ? docFmt(d.frete.doc) : '', d.frete?.vol ? `${d.frete.vol} ${d.frete.esp || 'volumes'}` : '', d.frete?.peso ? `${d.frete.peso} kg` : ''].filter(Boolean).join(' · ')),
      l('Pagamento', [d.pag?.forma, d.pag?.cond, d.pag?.parc ? `${d.pag.parc}x` : '', d.pag?.venc1 ? `1º venc. ${dmy(d.pag.venc1)}` : ''].filter(Boolean).join(' · ')),
    ] : [l('Serviço', d.servico), l('Mês do serviço', compTxt(d.quando)), l('Local da prestação', d.local), l('Retenção de impostos', d.ret)]),
    l('Valor total', d.total != null ? brl(d.total) : ''), l('Observações', d.obs));
}

// ------------------------------------------------------------------ comunicados, honorários e meus dados
export function telaComunicados(ctx) {
  const { D, api, abrirCom } = ctx;
  const nv = D.comunicados.filter((c) => !c.visto);
  return h('div', null,
    nv.length ? h('div', { class: 'ca-gl ca-topo2' }, h('small', { class: 'ca-mut' }, `${nv.length} não lido${nv.length > 1 ? 's' : ''}`), h('button', { type: 'button', class: 'ca-lnk', id: 'ca-com-todos', onclick: (e) => { api?.ver(nv.map((c) => c.id)); for (const c of nv) c.visto = true; e.currentTarget.parentNode.remove(); ctx.redesenhar?.(); } }, 'Marcar todos como lidos')) : null,
    D.comunicados.length ? h('div', { class: 'ca-com' }, ...D.comunicados.map((c) => h('button', { type: 'button', class: 'ca-card' + (c.visto ? '' : ' nv'), onclick: () => abrirCom(c) }, icon('msg', 16), h('b', null, c.titulo), h('small', { class: 'ca-mut' }, dmy(c.criado_em)))))
      : h('div', { class: 'ca-vazio' }, icon('msg', 22), h('p', null, 'Nenhum comunicado do escritório.')));
}
export function telaHonorarios(ctx) {
  const { D, cartao } = ctx;
  const l = (D.pagar || []).filter((g) => g.tipo === 'honorario');
  const pixTopo = D.pix ? h('div', { class: 'ca-card ca-pixc' }, h('small', { class: 'ca-mut' }, 'Pix do escritório'), h('div', { class: 'ca-gl' }, h('b', { class: 'ca-pixk' }, D.pix), h('button', { type: 'button', class: 'ca-bt pri', onclick: async () => { try { await navigator.clipboard.writeText(D.pix); toast('Chave Pix copiada. Cole no app do banco.'); } catch { toast(D.pix); } } }, 'Copiar Pix'))) : null;
  if (!l.length) return h('div', null, pixTopo, h('div', { class: 'ca-vazio' }, icon('pagar', 22), h('p', null, 'Nenhum honorário lançado ainda.')));
  const porAno = {};
  for (const g of l) (porAno[String(g.comp || g.venc || '').slice(0, 4) || '—'] ||= []).push(g);
  return h('div', null, pixTopo, ...Object.keys(porAno).sort().reverse().map((a) => {
    const gs = porAno[a].sort((x, y) => String(y.comp || y.venc).localeCompare(String(x.comp || x.venc)));
    const pago = gs.filter((g) => g.status === 'pago').reduce((t, g) => t + (Number(g.valor) || 0), 0);
    return h('div', null, h('div', { class: 'ca-gl ca-sec' }, h('span', null, a), h('span', null, `pago ${brl(pago)}`)), ...gs.map(cartao));
  }));
}
export function telaMeusDados(ctx) {
  const { api, nome } = ctx;
  const st = { nome: nome || '', s1: '', s2: '' };
  const e1 = h('small', { class: 'ca-err' }); const e2 = h('small', { class: 'ca-err' });
  return h('div', { class: 'ca-form' },
    h('div', { class: 'ca-card ca-form' }, h('b', null, 'Como você quer ser chamado'), inp(st, 'nome', { id: 'ca-md-nome', maxlength: 40 }), e1,
      h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-md-nome-ok', onclick: async (e) => { if (st.nome.trim().length < 2) { e1.textContent = 'Escreva seu nome.'; return; } e.currentTarget.disabled = true; try { await api.salvarNome(st.nome.trim()); toast('Nome salvo.'); } catch (er) { e1.textContent = er.message; } e.currentTarget.disabled = false; } }, 'Salvar nome')),
    h('div', { class: 'ca-card ca-form' }, h('b', null, 'Trocar a senha'),
      inp(st, 's1', { type: 'password', id: 'ca-md-s1', placeholder: 'Nova senha (mínimo 8 caracteres)', autocomplete: 'new-password' }),
      inp(st, 's2', { type: 'password', id: 'ca-md-s2', placeholder: 'Repita a nova senha', autocomplete: 'new-password' }), e2,
      h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-md-senha-ok', onclick: async (e) => { if (st.s1.length < 8) { e2.textContent = 'A senha precisa de pelo menos 8 caracteres.'; return; } if (st.s1 !== st.s2) { e2.textContent = 'As duas senhas não são iguais.'; return; } e.currentTarget.disabled = true; try { await api.trocarSenha(st.s1); toast('Senha trocada.'); st.s1 = st.s2 = ''; document.getElementById('ca-md-s1').value = ''; document.getElementById('ca-md-s2').value = ''; } catch (er) { e2.textContent = er.message; } e.currentTarget.disabled = false; } }, 'Trocar senha')));
}
