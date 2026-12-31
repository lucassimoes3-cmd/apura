// apura. — Área do Cliente, lado do escritório: atendimento dos pedidos do cliente (pedidos, notas, certidões),
// a página de cada cliente (tudo da empresa, envio individual e a agenda de guias previstas).
import { h, icon, fmtCNPJ, toast } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { caminhoCli, abrirArquivoCli } from './cliente.js';
import { TIPOS, formItem, avisoWhats, empsDoEsc, gerarFixas } from './clienteItens.js';
import { resumoNota, sitTxt, CERTIDOES } from './clienteServicos.js';
import { pushParaCliente } from '../push.js';
import { lerXmlNota } from '../fiscal/notaXml.js';
import { cartoesFaturamento } from './clienteFaturamento.js';
import { lerNfseXml, gzipB64, gunzipB64, brl as brlF } from '../fiscal/faturamento.js';
import { lerZip } from '../fiscal/leitura.js';
import { danfseOficial } from '../fiscal/danfseOficial.js';
import { imprimirSozinho } from './clienteServicos.js';
import { atenderNfse, ehNfseApp, editarModelo } from './clienteNfse.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;
const hojeISO = () => new Date().toISOString().slice(0, 10);
const COR = { ab: 'warn', ok: 'ok', venc: 'err', esp: '' };
const chipSit = (it) => { const [t, c] = sitTxt(it); return h('span', { class: 'chip ' + (COR[c] || '') }, t); };
const NOME_TIPO = { pedido: 'Pedido', nota: 'Emissão de nota', certidao: 'Certidão' };

// ------------------------------------------------------------------ pedidos dos clientes (atendimento)
const est = { tipo: 'todos', sit: null, q: '' };
// prazo de resposta: há quanto tempo o pedido espera (âmbar depois de 24 h, vermelho depois de 48 h)
export const idade = (i) => {
  if (!i.do_cliente || !['aberto', 'andamento'].includes(i.status) || !i.criado_em) return null;
  const hs = (Date.now() - new Date(i.criado_em).getTime()) / 36e5;
  const t = hs < 1 ? 'agora' : hs < 24 ? `há ${Math.floor(hs)} h` : `há ${Math.floor(hs / 24)} dia${hs >= 48 ? 's' : ''}`;
  return h('div', { class: 'cli-idade ' + (hs >= 48 ? 'r' : hs >= 24 ? 'a' : ''), title: 'Tempo esperando resposta' }, t);
};
export async function viewCliPedidos({ S, cabecalho, recarregar }) {
  if (!S.escritorio) return h('div', null, cabecalho('Pedidos dos clientes', 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório')));
  let itens;
  try { itens = (await Promise.all(['pedido', 'nota', 'certidao'].map((t) => S.store.cliItens(S.escritorio, t)))).flat().sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))); }
  catch (e) { return h('div', null, cabecalho('Pedidos dos clientes', 'Área do Cliente'), h('div', { class: 'msg erro' }, e.message)); }
  const novos = new Set(itens.filter((i) => i.novo).map((i) => i.id));
  if (novos.size) S.store.cliEscVer?.(S.escritorio, ['pedido', 'nota', 'certidao']).then(() => S.atualizarAvisosCli?.());
  const corpo = h('div');
  const paraAutorizar = (i) => ehNfseApp(i) && i.status === 'aberto' && !i.dados?.devolvido && !i.dados?.autorizado;
  const nAut = () => itens.filter(paraAutorizar).length;
  const aberto = (i) => ['aberto', 'andamento'].includes(i.status) && i.do_cliente;
  const SIT = { autorizar: paraAutorizar, abertos: aberto, concluidos: (i) => i.status === 'concluido', todos: () => true };
  // abre em "Para autorizar" quando há nota esperando; senão, em "Em aberto"
  if (!est.sit) est.sit = nAut() ? 'autorizar' : 'abertos';
  const passa = (i) => SIT[est.sit](i) && (est.tipo === 'todos' || i.tipo === est.tipo)
    && (!est.q || `${i.titulo} ${i.razao || ''} ${i.cnpj || ''}`.toLowerCase().includes(est.q.toLowerCase()));
  const desenha = () => {
    const l = itens.filter(passa);
    const n = (k) => (k === 'autorizar' ? nAut() : k === 'abertos' ? itens.filter(aberto).length : 0);
    rc(corpo,
      h('div', { class: 'cli-fl' }, ...[['autorizar', 'Para autorizar'], ['abertos', 'Em aberto'], ['concluidos', 'Concluídos'], ['todos', 'Todos']].map(([k, t]) => h('button', { type: 'button', class: 'chip' + (est.sit === k ? ' on' : ''), id: 'cli-pa-' + k, onclick: () => { est.sit = k; desenha(); } }, t, n(k) ? h('span', { class: 'cli-qtd' }, String(n(k))) : null)),
        h('select', { class: 'input cli-fl-tipo', id: 'cli-pa-tipo', 'aria-label': 'Tipo de pedido', onchange: (e) => { est.tipo = e.target.value; desenha(); } }, ...[['todos', 'Todos os tipos'], ['nota', 'Notas fiscais'], ['certidao', 'Certidões'], ['pedido', 'Pedidos']].map(([k, t]) => h('option', { value: k, selected: est.tipo === k }, t)))),
      l.length ? h('div', { class: 'card cli-tab' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Pedido'), h('th', null, 'Empresa'), h('th', null, 'Pedido em'), h('th', null, 'Situação'), h('th', null, ''))),
        h('tbody', null, ...l.map((i) => h('tr', { class: 'cli-lin' + (novos.has(i.id) ? ' cli-novo' : ''), 'data-id': i.id },
          h('td', null, h('b', null, i.titulo), novos.has(i.id) ? h('span', { class: 'cli-nv' }, 'novo') : null, h('div', { class: 'small muted' }, `${NOME_TIPO[i.tipo]}${i.do_cliente ? ' · pedido pelo cliente' : ' · enviada pelo escritório'}${i.tipo === 'nota' && i.dados?.total ? ' · ' + brl(i.dados.total) : ''}`)),
          h('td', null, i.razao ? nomeEmp(i) : '—', h('div', { class: 'small muted' }, i.cnpj ? fmtCNPJ(i.cnpj) : '')),
          h('td', { class: 'nowrap' }, dmy(i.criado_em), idade(i)),
          h('td', null, chipSit(i)),
          h('td', { class: 'r nowrap' },
            i.status === 'concluido' && i.tipo === 'nota' && !i.dados?.acao && i.arquivo ? h('button', { class: 'btn ghost sm', title: 'Ver o PDF da nota', onclick: () => abrirArquivoCli(S.store, i.arquivo, i.arquivo_nome, true) }, 'PDF') : null,
            i.status === 'concluido' && i.tipo === 'nota' && !i.dados?.acao && i.dados?.xml?.a ? h('button', { class: 'btn ghost sm', title: 'Baixar o XML da nota', onclick: () => abrirArquivoCli(S.store, i.dados.xml.a, i.dados.xml.n || 'nota.xml') }, 'XML') : null,
            h('button', { class: 'btn ghost sm', onclick: () => atender({ S, it: i, depois: recarregar }) }, i.status === 'concluido' ? 'Ver' : 'Atender')))))))
        : h('div', { class: 'vazio2' }, icon('enviar', 26), h('b', null, itens.length ? 'Nada neste filtro' : 'Nenhum pedido ainda'), h('p', null, itens.length ? 'Troque o filtro acima.' : 'Quando o cliente pedir uma nota, uma certidão ou outro serviço pelo app, aparece aqui.')));
  };
  desenha();
  const emps = empsDoEsc(S);
  return h('div', null, cabecalho('Pedidos dos clientes', 'Notas de serviço, certidões e pedidos feitos pelo app', [
    h('input', { class: 'input cli-busca', placeholder: 'Buscar', value: est.q, oninput: (e) => { est.q = e.target.value; desenha(); } }),
    h('button', { class: 'btn primary', id: 'cli-enviar', onclick: () => {
      const fechar = abrirModal('Enviar ao cliente', [h('div', { class: 'cli-tipos' },
        h('button', { class: 'cli-tipo', id: 'cli-nota-nova', onclick: () => { fechar(); enviarNota({ S, emps, depois: recarregar }); } }, icon('nfse', 18), h('span', null, 'Nota fiscal de serviço')),
        h('button', { class: 'cli-tipo', id: 'cli-cert-nova', onclick: () => { fechar(); formItem({ S, tipo: 'certidao', emps, depois: recarregar }); } }, icon('cert', 18), h('span', null, 'Certidão')))]);
    } }, '+ Enviar ao cliente')]), corpo);
}

// detalhe e resposta de um pedido
export function atender({ S, it, depois, extra = null, concluirExtra = null, direto = false }) {
  // NFS-e pedida pelo app (conferir, corrigir, autorizar) e pedido de cancelamento têm o próprio atendimento
  if (!direto && ehNfseApp(it)) { atenderNfse({ S, it, depois, atenderPadrao: (o) => atender({ ...o, direto: true }) }); return; }
  const d = it.dados || {};
  const ehCert = d.assunto === 'Certificado digital';
  const cofreBox = h('div');
  if (ehCert && it.status !== 'concluido' && S.store.cliCert) S.store.cliCert(it.empresa_id).then((c) => {
    if (!c?.arquivo) { rc(cofreBox, h('div', { class: 'small muted' }, 'Nenhum certificado guardado para esta empresa. Anexe abaixo (e guarde no cofre, em Clientes › empresa, para a próxima vez).')); return; }
    rc(cofreBox, h('div', { class: 'cli-cofre' }, icon('lock', 16), h('span', null, h('b', null, 'Certificado guardado no cofre'), h('small', { class: 'muted' }, `${c.arquivo_nome || 'certificado'}${c.validade ? ' · válido até ' + dmy(c.validade) : ''}`)),
      h('button', { class: 'btn primary', id: 'cli-at-cofre', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; err.textContent = '';
        try {
          const para = caminhoCli(S.escritorio, it.empresa_id, c.arquivo_nome || 'certificado.pfx');
          await S.store.cliCopiar(c.arquivo, para);
          const p = { id: it.id, tipo: it.tipo, empresa_id: it.empresa_id, titulo: it.titulo, texto: it.texto || '', comp: '', venc: c.validade || '', valor: '', dados: { ...d, resposta: st.resposta.trim(), senhaCert: c.senha || '' }, arquivo: para, arquivo_nome: c.arquivo_nome || 'certificado.pfx', status: 'concluido' };
          await S.store.cliSalvarItem(S.escritorio, p);
          pushParaCliente(S, p, S.escritorio, true);
          fechar(); depois?.(); if (st.notificar) avisoWhats(S, { ...p, valor: null }); else toast('Certificado enviado.');
        } catch (er) { err.textContent = er.message; b.disabled = false; }
      } }, 'Enviar o certificado guardado')));
  }).catch(() => {});
  const st = { pdf: null, xml: null, outros: [], venc: it.venc || '', resposta: d.resposta || '', notificar: true, senhaCert: d.senhaCert || '' };
  const err = h('div', { class: 'small', style: { color: '#B42318', minHeight: '16px' }, id: 'cli-at-err' });
  const arqBt = (id, rot, aceita, k) => { const nome = h('span', { class: 'small' }, '—'); const fi = h('input', { type: 'file', id, accept: aceita, style: { display: 'none' }, onchange: (e) => { const f = e.target.files?.[0]; if (f) { st[k] = f; nome.textContent = f.name; } } }); return h('div', { class: 'cli-arq' }, h('label', { class: 'btn ghost sm', for: id }, rot), nome, fi); };
  const anexosCli = (d.anexos || []).length ? h('div', { class: 'cli-anxs' }, h('small', { class: 'muted' }, 'Anexos do cliente'), ...d.anexos.map((f) => h('button', { class: 'btn ghost sm', onclick: () => abrirArquivoCli(S.store, f.a, f.n) }, '📎 ', f.n, f.compra ? ' (nota de compra)' : ''))) : null;
  const entregue = [it.arquivo ? { a: it.arquivo, n: it.arquivo_nome } : null, d.xml?.a ? { a: d.xml.a, n: d.xml.n } : null, ...(d.entregas || [])].filter(Boolean);
  const salvar = async (status, b) => {
    err.textContent = '';
    const concluir = status === 'concluido';
    if (concluir && it.tipo === 'nota' && !d.acao && !st.pdf && !it.arquivo) { err.textContent = 'Anexe o PDF da nota (DANFE ou DANFSe).'; return; }
    if (concluir && it.tipo === 'certidao' && !st.pdf && !it.arquivo) { err.textContent = 'Anexe o PDF da certidão.'; return; }
    if (concluir && it.tipo === 'certidao' && !st.venc) { err.textContent = 'Informe a validade da certidão.'; return; }
    if (concluir && it.tipo === 'pedido' && !st.pdf && !st.resposta.trim() && !it.arquivo) { err.textContent = 'Escreva a resposta ou anexe um arquivo.'; return; }
    if (concluir && ehCert && !st.venc) { err.textContent = 'Informe a validade do certificado.'; return; }
    if (concluir && ehCert && (!st.pdf && !it.arquivo)) { err.textContent = 'Anexe o arquivo do certificado (.pfx ou .p12). Se for A3, anexe o comprovante e escreva a orientação.'; return; }
    b.disabled = true;
    try {
      const up = (f) => S.store.cliUpload(caminhoCli(S.escritorio, it.empresa_id, f.name), f);
      const dados = { ...d, resposta: st.resposta.trim(), ...(ehCert && st.senhaCert ? { senhaCert: st.senhaCert } : {}) };
      let arquivo = it.arquivo || ''; let arquivoNome = it.arquivo_nome || '';
      if (st.pdf) { arquivo = await up(st.pdf); arquivoNome = st.pdf.name; }
      if (st.xml) {
        dados.xml = { a: await up(st.xml), n: st.xml.name };
        // número, emissão e valor da nota emitida (lidos do XML) para a lista de notas do cliente
        if (it.tipo === 'nota') try { const x = lerXmlNota(await st.xml.text()); dados.nf = { num: x.num, serie: x.serie || '', emissao: x.emissao, chave: x.chave, total: x.total }; } catch { /* XML sem leitura: segue sem número */ }
      }
      for (const f of st.outros) (dados.entregas ||= []).push({ a: await up(f), n: f.name });
      const p = { id: it.id, tipo: it.tipo, empresa_id: it.empresa_id, titulo: it.titulo, texto: it.texto || '', comp: it.comp || '', venc: it.tipo === 'certidao' || ehCert ? st.venc : it.venc || '', valor: it.valor ?? '', dados, arquivo, arquivo_nome: arquivoNome, status };
      await S.store.cliSalvarItem(S.escritorio, p);
      if (status === 'concluido' && it.status !== 'concluido') { pushParaCliente(S, p, S.escritorio, true); await concluirExtra?.(); }
      fechar(); depois?.();
      if (st.notificar && status !== it.status) avisoWhats(S, { ...p, valor: null }); else toast('Salvo.');
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  const concluido = it.status === 'concluido';
  const partes = [
    h('div', { class: 'cli-dcab' }, h('div', null, h('b', null, it.titulo), h('div', { class: 'small muted' }, `${it.razao ? nomeEmp(it) + ' · ' : ''}${it.cnpj ? fmtCNPJ(it.cnpj) + ' · ' : ''}pedido em ${dmy(it.criado_em)}`)), chipSit(it)),
    it.tipo === 'nota' ? h('div', { class: 'cli-dped' }, resumoNota(d)) : it.tipo === 'certidao' ? h('p', null, `Modelo: ${(CERTIDOES.find((c) => c.k === d.modelo) || {}).nome || it.titulo}`) : it.texto ? h('div', { class: 'cli-ptxt' }, it.texto) : null,
    ehCert ? cofreBox : null,
    extra,
    anexosCli,
    entregue.length ? h('div', { class: 'cli-anxs' }, h('small', { class: 'muted' }, 'Já entregue ao cliente'), ...entregue.map((f) => h('button', { class: 'btn ghost sm', onclick: () => abrirArquivoCli(S.store, f.a, f.n) }, '📄 ', f.n))) : null,
    h('div', { class: 'cli-resp2' }, h('b', null, concluido ? 'Atualizar a entrega' : 'Responder ao cliente'),
      it.tipo === 'nota' ? h('div', { class: 'cli-f2' }, h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'PDF da nota (DANFE / DANFSe)'), arqBt('cli-at-pdf', 'Escolher PDF', 'application/pdf', 'pdf')), h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'XML da nota'), arqBt('cli-at-xml', 'Escolher XML', '.xml,application/xml,text/xml', 'xml')))
        : h('div', { class: 'cli-f2' }, h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, it.tipo === 'certidao' ? 'PDF da certidão' : ehCert ? 'Arquivo do certificado (.pfx)' : 'Arquivo (opcional)'), arqBt('cli-at-pdf', 'Escolher arquivo', it.tipo === 'certidao' ? 'application/pdf' : '', 'pdf')),
          it.tipo === 'certidao' ? h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'Validade'), h('input', { class: 'input', type: 'date', id: 'cli-at-venc', value: st.venc, oninput: (e) => { st.venc = e.target.value; } })) : null,
          ehCert ? h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'Validade do certificado'), h('input', { class: 'input', type: 'date', id: 'cli-at-validade', value: st.venc, oninput: (e) => { st.venc = e.target.value; } })) : null,
          ehCert ? h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'Senha do certificado'), h('input', { class: 'input', type: 'password', id: 'cli-at-senha', autocomplete: 'new-password', value: st.senhaCert, oninput: (e) => { st.senhaCert = e.target.value; } }), h('small', { class: 'muted' }, 'Só o cliente desta empresa e a equipe do escritório veem.')) : null),
      h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'Mensagem para o cliente (opcional)'), h('textarea', { class: 'input', rows: 2, id: 'cli-at-resp', oninput: (e) => { st.resposta = e.target.value; } }, st.resposta)),
      h('label', { class: 'cli-at cli-notif' }, h('input', { type: 'checkbox', id: 'cli-at-notif', checked: true, onchange: (e) => { st.notificar = e.target.checked; } }), h('span', null, icon('msg', 14), ' Notificar o cliente pelo WhatsApp'))),
    err,
    h('div', { class: 'cli-facts' },
      it.do_cliente && it.status === 'aberto' ? h('button', { class: 'btn ghost', id: 'cli-at-andamento', onclick: (e) => salvar('andamento', e.currentTarget) }, it.tipo === 'nota' ? 'Marcar “Em emissão”' : 'Marcar “Em andamento”') : h('span'),
      h('button', { class: 'btn primary', id: 'cli-at-concluir', onclick: (e) => salvar('concluido', e.currentTarget) }, concluido ? 'Salvar' : it.tipo === 'nota' ? 'Concluir: nota pronta' : 'Concluir e enviar')),
  ];
  const fechar = abrirModal(NOME_TIPO[it.tipo], [h('div', { class: 'cli-form cli-atend' }, ...partes)], [], it.tipo === 'nota');
}

// ------------------------------------------------------------------ clientes (uma página por empresa)
const estC = { q: '' };
export async function viewCliClientes({ S, cabecalho, irEsc }) {
  if (!S.escritorio) return h('div', null, cabecalho('Clientes', 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório')));
  const emps = empsDoEsc(S);
  const [acessos, guias, pedidos] = await Promise.all([S.store.clienteAcessos(S.escritorio).catch(() => []), S.store.cliItens(S.escritorio, 'guia', null).catch(() => []), Promise.all(['pedido', 'nota', 'certidao'].map((t) => S.store.cliItens(S.escritorio, t).catch(() => []))).then((l) => l.flat())]);
  const hoje = hojeISO();
  const corpo = h('div');
  const desenha = () => {
    const l = emps.filter((e) => !estC.q || `${nomeEmp(e)} ${e.cnpj}`.toLowerCase().includes(estC.q.toLowerCase()) || String(e.cnpj).includes(estC.q.replace(/\D/g, '') || '#'));
    rc(corpo, l.length ? h('div', { class: 'card cli-tab' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, h('th', null, 'Empresa'), h('th', null, 'Clientes com acesso'), h('th', { class: 'r' }, 'Guias em aberto'), h('th', null, 'Pedidos'), h('th', null, ''))),
      h('tbody', null, ...l.map((e) => {
        const ac = acessos.filter((a) => a.ativo !== false && (a.empresas || []).includes(e.id));
        const ab = guias.filter((g) => g.empresa_id === e.id && g.status === 'aberto');
        const venc = ab.filter((g) => g.venc && g.venc < hoje).length;
        const ped = pedidos.filter((p) => p.empresa_id === e.id && p.do_cliente && ['aberto', 'andamento'].includes(p.status)).length;
        return h('tr', { class: 'cli-lin cli-clk', onclick: () => { S.cliEmp = e.id; irEsc('cli_empresa'); } },
          h('td', null, h('b', null, nomeEmp(e)), h('div', { class: 'small muted' }, fmtCNPJ(e.cnpj))),
          h('td', null, ac.length ? ac.map((a) => a.nome).join(', ') : h('span', { class: 'muted' }, 'nenhum')),
          h('td', { class: 'r nowrap' }, ab.length ? `${ab.length} · ${brl(ab.reduce((t, g) => t + (Number(g.valor) || 0), 0))}` : '—', venc ? h('div', { class: 'small err' }, `${venc} vencida${venc > 1 ? 's' : ''}`) : null),
          h('td', null, ped ? h('span', { class: 'chip warn' }, `${ped} em aberto`) : h('span', { class: 'muted' }, '—')),
          h('td', { class: 'r' }, h('span', { class: 'cli-ir' }, '→')));
      })))) : h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Nenhuma empresa'), h('p', null, emps.length ? 'Nada encontrado na busca.' : 'Cadastre as empresas do escritório para usar a Área do Cliente.')));
  };
  desenha();
  return h('div', null, cabecalho('Clientes', 'Uma página por empresa: guias, pedidos, documentos e a agenda de guias previstas', [h('input', { class: 'input cli-busca', placeholder: 'Buscar empresa ou CNPJ', value: estC.q, oninput: (ev) => { estC.q = ev.target.value; desenha(); } })]), corpo);
}

// guias que costumam vir todo mês (o cliente vê "aguardando envio" na agenda)
export const PREVISTAS = [
  { chave: 'DAS', titulo: 'DAS · Simples Nacional', dia: 20 }, { chave: 'DCTFWEB', titulo: 'DARF DCTFWeb', dia: 20 }, { chave: 'FGTS', titulo: 'FGTS Digital', dia: 20 },
  { chave: 'DARF-6912', titulo: 'DARF PIS 6912', dia: 25 }, { chave: 'DARF-5856', titulo: 'DARF COFINS 5856', dia: 25 }, { chave: 'DARF-8109', titulo: 'DARF PIS 8109', dia: 25 }, { chave: 'DARF-2172', titulo: 'DARF COFINS 2172', dia: 25 },
  { chave: 'ICMS-1101', titulo: 'ICMS 1101 · Normal', dia: 15 }, { chave: 'ISS', titulo: 'ISS', dia: 10 }, { chave: 'DAS-PARC', titulo: 'DAS · Parcelamento', dia: 30 }, { chave: 'ICMS-PARC', titulo: 'ICMS · Parcelamento', dia: 25 },
];
export async function viewCliEmpresa({ S, cabecalho, irEsc, recarregar }) {
  const emps = empsDoEsc(S);
  const e = emps.find((x) => x.id === S.cliEmp);
  if (!e) { setTimeout(() => irEsc('cli_clientes'), 0); return h('div'); }
  const [itens, acessos, agenda] = await Promise.all([S.store.cliItensEmp(e.id).catch((er) => { toast(er.message); return []; }), S.store.clienteAcessos(S.escritorio).catch(() => []), S.store.cliAgenda(S.escritorio).catch(() => [])]);
  const ag = agenda.filter((a) => a.empresa_id === e.id);
  const ac = acessos.filter((a) => a.ativo !== false && (a.empresas || []).includes(e.id));
  const hoje = hojeISO();
  const grupo = (titulo, l, vazio, linha) => h('div', { class: 'card cli-card' }, h('h3', null, titulo, l.length ? h('small', { class: 'muted' }, ` · ${l.length}`) : null), l.length ? h('div', { class: 'cli-elist' }, ...l.slice(0, 12).map(linha)) : h('p', { class: 'small muted' }, vazio));
  const lin = (i, dir) => h('div', { class: 'cli-eli' + (i.novo ? ' cli-novo' : '') }, h('span', null, h('b', null, i.titulo), h('small', { class: 'muted' }, ` ${dir}`)), h('span', { class: 'cli-elr' },
    i.arquivo ? h('button', { class: 'btn ghost sm', title: 'Baixar', onclick: () => abrirArquivoCli(S.store, i.arquivo, i.arquivo_nome) }, icon('baixar', 13)) : null,
    ['pedido', 'nota', 'certidao'].includes(i.tipo) && i.do_cliente ? h('button', { class: 'btn ghost sm', onclick: () => atender({ S, it: { ...i, razao: e.razao, estabelecimento: e.estabelecimento, cnpj: e.cnpj }, depois: recarregar }) }, i.status === 'concluido' ? 'Ver' : 'Atender')
      : h('button', { class: 'btn ghost sm', onclick: () => formItem({ S, tipo: i.tipo, emps, item: { ...i, razao: e.razao }, depois: recarregar }) }, 'Alterar')));
  const sitG = (g) => (g.status === 'pago' ? h('span', { class: 'chip ok' }, 'Pago') : g.venc && g.venc < hoje ? h('span', { class: 'chip err' }, 'Vencida') : h('span', { class: 'chip warn' }, g.visto_em ? 'Em aberto' : 'Não vista'));
  const guias = itens.filter((i) => ['guia', 'honorario'].includes(i.tipo));
  // agenda de guias previstas
  const agBox = h('div');
  const pintaAg = () => {
    const agG = ag.filter((a) => !String(a.chave).startsWith('SOL-'));
    const usadas = new Set(ag.map((a) => a.chave));
    const sugHist = [...new Map(guias.filter((g) => g.tipo === 'guia' && g.dados?.chave && !usadas.has(g.dados.chave)).map((g) => [g.dados.chave, { chave: g.dados.chave, titulo: g.titulo.replace(/ · parcela .*/, ''), dia: Number(String(g.venc || '').slice(8, 10)) || 20 }])).values()];
    const nova = { chave: '', titulo: '', dia: 20 };
    const selC = h('select', { class: 'input cli-ins', id: 'cli-ag-chave', onchange: (ev) => { const p = PREVISTAS.find((x) => x.chave === ev.target.value); if (p) { nova.chave = p.chave; nova.titulo = p.titulo; nova.dia = p.dia; inDia.value = p.dia; } } }, h('option', { value: '' }, 'Escolha a guia'), ...PREVISTAS.filter((p) => !usadas.has(p.chave)).map((p) => h('option', { value: p.chave }, p.titulo)));
    const inDia = h('input', { class: 'input cli-ins', type: 'number', min: 1, max: 31, value: 20, id: 'cli-ag-dia', style: { width: '70px' }, oninput: (ev) => { nova.dia = Number(ev.target.value); } });
    const add = async (p) => { if (!p.chave) { toast('Escolha a guia.'); return; } if (!(p.dia >= 1 && p.dia <= 31)) { toast('Dia de 1 a 31.'); return; } try { await S.store.cliAgendaSalvar(S.escritorio, { empresa_id: e.id, ...p }); const x = ag.find((y) => y.chave === p.chave); if (x) Object.assign(x, p); else ag.push({ id: 'n' + Date.now(), ...p }); const l = await S.store.cliAgenda(S.escritorio).catch(() => null); if (l) { ag.length = 0; ag.push(...l.filter((a) => a.empresa_id === e.id)); } pintaAg(); toast('Incluída na agenda do cliente.'); } catch (er) { toast(er.message); } };
    rc(agBox,
      agG.length ? h('div', { class: 'cli-elist' }, ...agG.sort((a, b) => a.dia - b.dia).map((a) => h('div', { class: 'cli-eli' }, h('span', null, h('b', null, `Dia ${a.dia}`), ` · ${a.titulo}`), h('button', { class: 'btn ghost sm', title: 'Tirar da agenda', onclick: async () => { try { await S.store.cliAgendaExcluir(a.id); ag.splice(ag.indexOf(a), 1); pintaAg(); } catch (er) { toast(er.message); } } }, '×'))))
        : h('p', { class: 'small muted' }, 'Nenhuma guia prevista. Inclua as guias que esta empresa paga todo mês: o cliente vê “aguardando envio” na agenda até a guia chegar.'),
      sugHist.length ? h('div', { class: 'cli-sugs' }, h('small', { class: 'muted' }, 'Pelas guias já enviadas: '), ...sugHist.map((p) => h('button', { class: 'chip', onclick: () => add(p) }, `+ ${p.titulo} (dia ${p.dia})`))) : null,
      h('div', { class: 'cli-agadd' }, selC, h('span', { class: 'small muted' }, 'dia'), inDia, h('button', { class: 'btn ghost sm', id: 'cli-ag-add', onclick: () => add({ ...nova, dia: Number(inDia.value) }) }, 'Incluir')));
  };
  pintaAg();
  // honorário: dia de pagamento (entra na agenda do cliente todo mês)
  const honBox = h('div');
  const pintaHon = () => {
    const x = ag.find((a) => a.chave === 'HONOR');
    const dia = h('input', { class: 'input cli-ins', type: 'number', min: 1, max: 31, id: 'cli-hon-dia', value: x?.dia || '', placeholder: 'dia', style: { width: '80px' } });
    rc(honBox, h('div', { class: 'cli-agadd' }, h('span', { class: 'small' }, 'Vence todo dia'), dia,
      h('button', { class: 'btn ghost sm', id: 'cli-hon-ok', onclick: async () => { const d2 = Number(dia.value); if (!(d2 >= 1 && d2 <= 31)) { toast('Dia de 1 a 31.'); return; } try { await S.store.cliAgendaSalvar(S.escritorio, { empresa_id: e.id, chave: 'HONOR', titulo: 'Honorário mensal', dia: d2 }); try { await S.store.salvarEmpresa({ ...e, perfil_fiscal: { ...(e.perfil_fiscal || {}), honor_dia: d2 } }); e.perfil_fiscal = { ...(e.perfil_fiscal || {}), honor_dia: d2 }; } catch { /* */ } const l = await S.store.cliAgenda(S.escritorio).catch(() => null); if (l) { ag.length = 0; ag.push(...l.filter((a) => a.empresa_id === e.id)); } pintaHon(); pintaAg(); toast('Dia do honorário salvo: aparece na agenda do cliente e no aviso do app.'); } catch (er) { toast(er.message); } } }, 'Salvar'),
      x ? h('button', { class: 'btn ghost sm', onclick: async () => { try { await S.store.cliAgendaExcluir(x.id); ag.splice(ag.indexOf(x), 1); try { const pf = { ...(e.perfil_fiscal || {}) }; delete pf.honor_dia; await S.store.salvarEmpresa({ ...e, perfil_fiscal: pf }); e.perfil_fiscal = pf; } catch { /* */ } pintaHon(); pintaAg(); } catch (er) { toast(er.message); } } }, 'Tirar') : null),
      h('small', { class: 'muted' }, 'O cliente vê na agenda e recebe um aviso no app 3 dias antes. O valor vem do honorário lançado no mês.'));
  };
  pintaHon();
  // pedidos fixos: todo mês o cliente recebe o pedido (extrato, notas, folha…) com o prazo
  const fixBox = h('div');
  const pintaFix = () => {
    const l = ag.filter((a) => String(a.chave).startsWith('SOL-')).sort((a, b) => a.dia - b.dia);
    const tit = h('input', { class: 'input cli-ins', id: 'cli-fix-tit', placeholder: 'Ex.: Extrato bancário do mês', maxlength: 80, style: { flex: '1 1 180px' } });
    const dia = h('input', { class: 'input cli-ins', type: 'number', min: 1, max: 31, value: 5, id: 'cli-fix-dia', style: { width: '70px' } });
    const add = async (b) => {
      const t = tit.value.trim(); const d2 = Number(dia.value);
      if (t.length < 3) { toast('Escreva o que o cliente deve enviar.'); return; } if (!(d2 >= 1 && d2 <= 31)) { toast('Dia de 1 a 31.'); return; }
      b.disabled = true;
      try {
        const chave = 'SOL-' + Math.random().toString(36).slice(2, 8).toUpperCase();
        await S.store.cliAgendaSalvar(S.escritorio, { empresa_id: e.id, chave, titulo: t, dia: d2 });
        const l2 = await S.store.cliAgenda(S.escritorio).catch(() => null); if (l2) { ag.length = 0; ag.push(...l2.filter((a) => a.empresa_id === e.id)); }
        try { sessionStorage.removeItem(`apura.cli.fixas.${S.escritorio}.${hoje.slice(0, 7)}`); } catch { /* */ }
        const n = await gerarFixas(S).catch(() => 0);
        toast(n ? 'Pedido fixo criado. O deste mês já foi para o cliente.' : 'Pedido fixo criado.'); if (n) recarregar?.(); else pintaFix();
      } catch (er) { toast(er.message); b.disabled = false; }
    };
    rc(fixBox,
      l.length ? h('div', { class: 'cli-elist' }, ...l.map((a) => h('div', { class: 'cli-eli' }, h('span', null, h('b', null, `Todo dia ${a.dia}`), ` · ${a.titulo}`), h('button', { class: 'btn ghost sm', title: 'Parar de pedir', onclick: async () => { try { await S.store.cliAgendaExcluir(a.id); ag.splice(ag.indexOf(a), 1); pintaFix(); } catch (er) { toast(er.message); } } }, '×'))))
        : h('p', { class: 'small muted' }, 'Nada fixo ainda. O que o cliente envia todo mês (extrato, notas de compra, folha de ponto) entra aqui: o pedido sai sozinho no começo de cada mês.'),
      h('div', { class: 'cli-agadd' }, tit, h('span', { class: 'small muted' }, 'até o dia'), dia, h('button', { class: 'btn ghost sm', id: 'cli-fix-add', onclick: (ev) => add(ev.currentTarget) }, 'Incluir')));
  };
  pintaFix();
  // cofre do certificado: guardado só para a equipe; sai para o cliente quando ele pedir (com um clique seu)
  const certBox = h('div');
  const pintaCert = async () => {
    let c = null; try { c = await S.store.cliCert(e.id); } catch (er) { rc(certBox, h('small', { class: 'muted' }, er.message)); return; }
    // o certificado do cadastro (usado na emissão e na captura) aparece aqui só para consulta: ele fica no servidor e não sai
    let k = null; try { k = (await S.store.certificados?.([e.id, e.perfil_fiscal?.matriz_id].filter(Boolean)) || []).sort((a2, b2) => (a2.empresa_id === e.id ? -1 : b2.empresa_id === e.id ? 1 : 0))[0] || null; } catch { /* sem consulta */ }
    const doCad = k ? h('div', { class: 'cli-certcad', id: 'cli-cert-cad' }, h('b', null, (k.validade < hojeISO() ? '⚠ ' : '✓ ') + 'Certificado do cadastro' + (k.empresa_id !== e.id ? ' (da matriz)' : '') + (k.origem === 'cliente' ? ' · enviado pelo cliente' : '')),
        h('span', null, `${k.titular || '—'} · válido até ${dmy(k.validade)}`), h('small', { class: 'muted' }, 'Emite NFS-e e captura notas. Guardado no servidor, criptografado.'))
      : h('div', { class: 'cli-certcad vazio', id: 'cli-cert-cad' }, h('small', { class: 'muted' }, 'Ainda sem certificado: a NFS-e não sai pelo apura. Guarde o arquivo .pfx abaixo.'));
    const st2 = { arq: null, senha: c?.senha || '' };
    const nome = h('span', { class: 'small' }, c?.arquivo_nome || 'Nenhum arquivo');
    const fi = h('input', { type: 'file', id: 'cli-cofre-arq', accept: '.pfx,.p12,application/x-pkcs12', style: { display: 'none' }, onchange: (ev) => { const f = ev.target.files?.[0]; if (f) { st2.arq = f; nome.textContent = f.name; } } });
    const hoje = hojeISO(); const em30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    // certificado enviado pelo cliente: liberar por empresa e aprovar antes de usar
    let pend = null; try { pend = await S.store.certPendente?.(e.id); } catch { /* sem o schema_v33 */ }
    const pf = e.perfil_fiscal || {};
    const libera = h('label', { class: 'cli-certlib small', id: 'cli-cert-lib' }, h('input', { type: 'checkbox', id: 'cli-cert-permitir', checked: !!pf.cert_cliente, onchange: async (ev) => {
      const v = ev.target.checked; ev.target.disabled = true;
      try { const novo = { ...(e.perfil_fiscal || {}), cert_cliente: v }; await S.store.salvarEmpresa({ ...e, perfil_fiscal: novo }); e.perfil_fiscal = novo; const o = (S.empresas || []).find((x) => x.id === e.id); if (o) o.perfil_fiscal = novo;
        await S.store.registrar?.(e.id, 'cliente', v ? 'Cliente liberado para enviar o certificado digital pelo app' : 'Envio do certificado pelo app desligado').catch(() => {}); toast(v ? 'O cliente já pode enviar o certificado pelo app.' : 'Envio pelo app desligado.'); }
      catch (er) { toast(er.message); ev.target.checked = !v; }
      ev.target.disabled = false;
    } }), ' Permitir que o cliente envie o certificado pelo app (ele digita a senha; você não vê)');
    const pendBox = pend ? h('div', { class: 'cli-certpend', id: 'cli-cert-pend' }, h('b', null, 'Certificado enviado pelo cliente: aguardando sua aprovação'),
      h('span', null, `${pend.titular || '—'}${pend.cnpj ? ' · CNPJ ' + fmtCNPJ(pend.cnpj) : ''} · válido até ${dmy(pend.validade)} · enviado em ${dmy(pend.enviado_em)}`),
      h('small', { class: 'muted' }, k ? 'Ao aprovar, ele substitui o certificado atual do cadastro e passa a ser usado na emissão de NFS-e e na captura.' : 'Ao aprovar, ele passa a ser usado na emissão de NFS-e e na captura.'),
      h('div', { class: 'cli-agadd' },
        h('button', { class: 'btn primary sm', id: 'cli-cert-aprovar', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true;
          try { const r = await S.store.certAprovar(e.id); await S.store.registrar?.(e.id, 'cliente', 'Certificado digital enviado pelo cliente aprovado', { texto: `${r.titular || ''} · válido até ${dmy(r.validade)}` }).catch(() => {}); toast('Certificado aprovado e em uso.'); pintaCert(); }
          catch (er) { toast(er.message); b.disabled = false; } } }, 'Aprovar e usar'),
        h('button', { class: 'btn ghost sm', id: 'cli-cert-recusar', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true;
          try { await S.store.certRecusar(e.id); await S.store.registrar?.(e.id, 'cliente', 'Certificado digital enviado pelo cliente recusado').catch(() => {}); toast('Certificado recusado.'); pintaCert(); }
          catch (er) { toast(er.message); b.disabled = false; } } }, 'Recusar'))) : null;
    // 1.31: um certificado só. O arquivo vai para o cadastro (emissão de NFS-e e captura; o servidor lê a validade e
    // confere o CNPJ) e a cópia fica no cofre para entregar ao cliente quando ele pedir
    const temCad = !!k && k.empresa_id === e.id;
    const guardarNosDois = async (bytes, arqNome, arqBlob, senhaTxt) => {
      const r = await S.store.enviarCertificado(e.id, bytes, senhaTxt);
      const val = String(r.validade || '').slice(0, 10);
      let arquivo = c?.arquivo || ''; let arquivoNome = c?.arquivo_nome || '';
      if (arqBlob) { arquivo = await S.store.cliUpload(caminhoCli(S.escritorio, 'cofre', arqNome).replace(`${S.escritorio}/cofre/`, `${S.escritorio}/cofre/${e.id}/`), arqBlob); arquivoNome = arqNome; }
      await S.store.cliCertSalvar(e.id, { arquivo, arquivo_nome: arquivoNome, senha: senhaTxt, validade: val });
      try { const novo = { ...(e.perfil_fiscal || {}), cert_validade: val }; await S.store.salvarEmpresa({ ...e, perfil_fiscal: novo }); e.perfil_fiscal = novo; } catch { /* só o calendário do escritório fica sem a data */ }
      await S.store.registrar?.(e.id, 'geral', 'Certificado digital enviado', { texto: `válido até ${dmy(val)}` }).catch(() => {});
      return { ...r, validade: val };
    };
    const usarCofre = c && c.arquivo && !temCad ? h('div', { class: 'cli-certpend', id: 'cli-cofre-usar-box' }, h('b', null, 'O certificado do cofre ainda não emite NFS-e'),
      h('small', null, 'Ele está só guardado para o cliente. Com um clique ele vai também para o cadastro da empresa (o apura. lê a validade e confere o CNPJ).'),
      h('div', { class: 'cli-agadd' }, h('button', { class: 'btn primary sm', id: 'cli-cofre-usar', onclick: async (ev) => {
        const b = ev.currentTarget; if (!c.senha) { toast('Digite a senha do certificado abaixo e toque em "Guardar certificado".'); return; }
        b.disabled = true;
        try { const bytes = await S.store.cliBytes(c.arquivo); const r = await guardarNosDois(bytes, c.arquivo_nome, null, c.senha); toast(`Pronto: o certificado já emite NFS-e. Válido até ${dmy(r.validade)}.`); pintaCert(); }
        catch (er) { toast(er.message); b.disabled = false; } } }, 'Usar também para emitir NFS-e'))) : null;
    const validade = c?.validade || (temCad ? k.validade : '');
    rc(certBox, pendBox, doCad, usarCofre, S.store.certPendente ? libera : null,
      validade ? h('div', { class: 'small ' + (validade < hoje ? 'err' : validade <= em30 ? 'warn' : 'ok'), id: 'cli-cofre-val' }, validade < hoje ? `Vencido em ${dmy(validade)}` : `Válido até ${dmy(validade)}`) : null,
      h('div', { class: 'cli-arq' }, h('label', { class: 'btn ghost sm', for: 'cli-cofre-arq' }, c ? 'Trocar arquivo' : 'Escolher .pfx'), nome, fi),
      h('div', { class: 'cli-f2' }, h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, 'Senha'), h('input', { class: 'input', type: 'password', id: 'cli-cofre-senha', autocomplete: 'new-password', value: st2.senha, oninput: (ev) => { st2.senha = ev.target.value; } }))),
      h('div', { class: 'cli-agadd' }, h('button', { class: 'btn primary sm', id: 'cli-cofre-ok', onclick: async (ev) => {
        const b = ev.currentTarget;
        if (!st2.arq && !c) { toast('Escolha o arquivo .pfx do certificado.'); return; }
        if (!st2.senha) { toast('Informe a senha do certificado.'); return; }
        b.disabled = true;
        try {
          if (st2.arq) { const r = await guardarNosDois(new Uint8Array(await st2.arq.arrayBuffer()), st2.arq.name, st2.arq, st2.senha); toast(`Certificado de ${r.titular || 'empresa'} guardado: já emite NFS-e e fica no cofre. Válido até ${dmy(r.validade)}.`); }
          else { await S.store.cliCertSalvar(e.id, { ...c, senha: st2.senha }); toast('Senha atualizada.'); }
          pintaCert();
        } catch (er) { toast(er.message); b.disabled = false; }
      } }, 'Guardar certificado'), c ? h('button', { class: 'btn ghost sm', onclick: () => abrirArquivoCli(S.store, c.arquivo, c.arquivo_nome) }, 'Baixar') : null),
      h('small', { class: 'muted' }, 'Serve para emitir NFS-e e fica guardado para o cliente pedir. O apura. lê a validade do arquivo e recusa certificado de outra empresa.'));
  };
  pintaCert();
  // 1.31: notas emitidas (do apura., da captura e as antigas enviadas por você) e o faturamento da empresa
  const fatBox = h('div', { class: 'cli-fat', id: 'cli-fat' }, h('small', { class: 'muted' }, 'Carregando…'));
  const pintaFat = async () => {
    let dados = null; let notas = [];
    try { [dados, notas] = await Promise.all([S.store.faturamento(e.id), S.store.nfseEmitidas(e.id)]); }
    catch (er) { rc(fatBox, h('small', { class: 'muted' }, er.message)); return; }
    const { cards } = cartoesFaturamento(dados, { escritorio: true });
    const arq = h('input', { type: 'file', multiple: true, accept: '.xml,.zip,application/zip,text/xml', id: 'cli-fat-arq', style: { display: 'none' }, onchange: () => importar(arq.files) });
    rc(fatBox, ...cards.slice(0, 3),
      h('div', { class: 'cli-fat-acts' },
        h('label', { class: 'btn ghost sm', for: 'cli-fat-arq', id: 'cli-fat-importar' }, icon('upload', 14), ' Importar notas antigas (XML ou .zip)'), arq,
        h('button', { class: 'btn ghost sm', id: 'cli-fat-buscar', onclick: (ev) => buscar(ev.currentTarget) }, icon('search', 14), ' Buscar no Ambiente Nacional'),
        h('button', { class: 'btn ghost sm', id: 'cli-fat-ver', onclick: () => verNotas(notas), disabled: !notas.length }, `Ver notas (${notas.length})`)),
      h('small', { class: 'muted' }, 'Entram no faturamento as NFS-e em que a empresa é a prestadora: as emitidas pelo apura., as que a captura baixa do Ambiente Nacional e as que você importar. O cliente vê as notas e o faturamento no app.'));
  };
  const importar = async (files) => {
    const lidas = []; let ignoradas = 0;
    try {
      for (const f of files || []) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const textos = /\.zip$/i.test(f.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b) ? (await lerZip(bytes)).filter((z) => /\.xml$/i.test(z.nome)).map((z) => new TextDecoder().decode(z.bytes)) : [new TextDecoder().decode(bytes)];
        for (const t of textos) { const n = lerNfseXml(t); if (!n || !n.chave) { ignoradas++; continue; } lidas.push({ ...n, xml_gz: await gzipB64(t) }); }
      }
      if (!lidas.length) { toast(ignoradas ? 'Nenhuma NFS-e do padrão nacional nesses arquivos.' : 'Escolha os XMLs ou o .zip das notas.'); return; }
      const tot = { novas: 0, repetidas: 0, outras: 0 };
      for (let i = 0; i < lidas.length; i += 150) { const r = await S.store.nfseImportar(e.id, lidas.slice(i, i + 150)); for (const k in tot) tot[k] += r?.[k] || 0; }
      await S.store.registrar?.(e.id, 'cliente', 'Notas de serviço antigas importadas', { texto: `${tot.novas} nova(s)` }).catch(() => {});
      toast(`${tot.novas} nota(s) importada(s)${tot.repetidas ? ` · ${tot.repetidas} já estavam aqui` : ''}${tot.outras ? ` · ${tot.outras} de outra empresa (não entraram)` : ''}${ignoradas ? ` · ${ignoradas} arquivo(s) sem NFS-e` : ''}.`);
      pintaFat();
    } catch (er) { toast(er.message); }
  };
  const buscar = async (b) => {
    b.disabled = true; const t0 = b.textContent; b.textContent = 'Buscando…';
    try { let total = 0; let erro = ''; let lotes = 0;
      // 1.31: busca em lote — chama de novo até o Ambiente Nacional não ter mais notas (empresa com muitas notas)
      for (let i = 0; i < 300; i++) {
        const r = await S.store.capturar(e.id, ['nfse']); lotes++;
        total += (r.conta?.nfse_prest || 0);
        if ((r.falhas || []).includes('nfse') || (r.mensagens || []).some((m) => /recus|erro|falh|400|403|cadeia|certificado/i.test(m))) { erro = (r.mensagens || []).join(' · '); break; }
        if (!(r.mais || []).includes('nfse')) break;
        toast(`Buscando no Ambiente Nacional… ${total} nota(s) até agora. Pode continuar usando o apura.`);
      }
      toast(erro ? `Não deu para buscar no Ambiente Nacional: ${erro.replace(/^NFS-e:\s*/, '')}${total ? ` (${total} nota(s) já trazida(s))` : ''}` : total ? `${total} nota(s) emitida(s) trazida(s) do Ambiente Nacional.` : 'Nenhuma nota emitida nova no Ambiente Nacional.'); pintaFat(); }
    catch (er) { toast(er.message); }
    b.disabled = false; b.textContent = t0;
  };
  const verNotas = (notas) => {
    const ORI = { apura: 'apura.', captura: 'Ambiente Nacional', importada: 'importada' };
    const pdf = async (n) => { try { const r = await S.store.nfseXmlEsc(e.id, n.chave); const x = r?.xml_gz ? await gunzipB64(r.xml_gz) : r?.xml_path ? new TextDecoder().decode(await S.store.cliBytes(r.xml_path)) : null; if (!x) throw new Error('O XML desta nota não está guardado.'); imprimirSozinho(await danfseOficial(x), `NFS-e ${n.numero || ''}`); } catch (er) { toast(er.message); } };
    abrirModal(`Notas emitidas · ${nomeEmp(e)}`, [h('div', { class: 'tcard' }, h('table', { class: 'tbl', id: 'cli-fat-notas' },
      h('thead', null, h('tr', null, ...['Nº', 'Emissão', 'Competência', 'Tomador', 'Valor', 'Origem', ''].map((t) => h('th', null, t)))),
      h('tbody', null, ...notas.map((n) => h('tr', null, h('td', null, n.numero || '—'), h('td', null, dmy(n.emissao)), h('td', null, n.competencia ? n.competencia.split('-').reverse().join('/') : '—'),
        h('td', null, n.tomador_nome || n.tomador_doc || '—'), h('td', { class: 'nowrap' }, n.situacao === 'cancelada' ? h('s', null, brlF(n.valor)) : brlF(n.valor), n.situacao === 'cancelada' ? h('span', { class: 'chip err', style: { marginLeft: '6px' } }, 'cancelada') : null),
        h('td', { class: 'small muted' }, ORI[n.origem] || n.origem), h('td', { class: 'r' }, h('button', { class: 'btn ghost sm', onclick: () => pdf(n) }, 'PDF'))))))) ], [], true);
  };
  pintaFat();
  return h('div', null,
    cabecalho(nomeEmp(e), `CNPJ ${fmtCNPJ(e.cnpj)} · ${ac.length ? 'clientes: ' + ac.map((a) => a.nome).join(', ') : 'nenhum cliente com acesso ainda'}`, [
      h('button', { class: 'btn ghost', onclick: () => irEsc('cli_clientes') }, '← Clientes'),
      h('button', { class: 'btn ghost', id: 'cli-e-nfse', onclick: () => editarModelo({ S, e: (S.empresas || []).find((x) => x.id === e.id) || e, depois: recarregar }) }, 'Modelo da NFS-e'),
      h('button', { class: 'btn ghost', id: 'cli-e-doc', onclick: () => escolherTipo({ S, e, emps, depois: recarregar }) }, '+ Enviar outro'),
      h('button', { class: 'btn primary', id: 'cli-e-guia', onclick: () => formItem({ S, tipo: 'guia', emps, fixa: e, depois: recarregar }) }, '+ Enviar guia')]),
    h('div', { class: 'cli-egrid' },
      h('div', null,
        grupo('Guias e honorários', guias, 'Nenhuma guia enviada ainda.', (g) => h('div', { class: 'cli-eli' + (g.novo ? ' cli-novo' : '') }, h('span', null, h('b', null, g.titulo), h('small', { class: 'muted' }, ` vence ${dmy(g.venc)} · ${brl(g.valor)}`)), h('span', { class: 'cli-elr' }, sitG(g), g.resposta_arquivo ? h('button', { class: 'btn ghost sm', onclick: () => abrirArquivoCli(S.store, g.resposta_arquivo, g.resposta_nome) }, 'Comprovante') : null, h('button', { class: 'btn ghost sm', onclick: () => formItem({ S, tipo: g.tipo, emps, item: { ...g, razao: e.razao }, depois: recarregar }) }, 'Alterar')))),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Notas emitidas e faturamento'), fatBox),
        grupo('Pedidos, notas e certidões', itens.filter((i) => ['pedido', 'nota', 'certidao'].includes(i.tipo)), 'Nenhum pedido.', (i) => h('div', { class: 'cli-eli' + (i.novo ? ' cli-novo' : '') }, h('span', null, h('b', null, i.titulo), ' ', chipSit(i)), h('span', { class: 'cli-elr' }, h('button', { class: 'btn ghost sm', onclick: () => atender({ S, it: { ...i, razao: e.razao, estabelecimento: e.estabelecimento, cnpj: e.cnpj }, depois: recarregar }) }, i.status === 'concluido' ? 'Ver' : 'Atender'))))),
      h('div', null,
        h('div', { class: 'card cli-card' }, h('h3', null, 'Honorário'), honBox),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Certificado digital (cofre)'), certBox),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Agenda de guias previstas'), agBox),
        h('div', { class: 'card cli-card' }, h('h3', null, 'Pedidos fixos todo mês'), fixBox),
        grupo('Documentos', itens.filter((i) => ['recebido', 'arquivo', 'solicitacao', 'parcelamento'].includes(i.tipo)), 'Nenhum documento.', (i) => lin(i, `${TIPOS[i.tipo]?.um || ''} · ${dmy(i.criado_em)}`)))));
}
function escolherTipo({ S, e, emps, depois }) {
  const fechar = abrirModal('Enviar para ' + nomeEmp(e), [h('div', { class: 'cli-tipos' }, ...['recebido', 'certidao', 'arquivo', 'solicitacao', 'honorario', 'parcelamento'].map((t) => h('button', { class: 'cli-tipo', onclick: () => { fechar(); formItem({ S, tipo: t, emps, fixa: e, depois }); } }, icon(TIPOS[t].ic, 18), h('span', null, { recebido: 'Documento ou recibo', certidao: 'Certidão', arquivo: 'Arquivo permanente', solicitacao: 'Pedir documento', honorario: 'Honorário', parcelamento: 'Parcelamento' }[t]))))]);
}

// ------------------------------------------------------------------ enviar uma nota emitida (sem pedido do cliente)
// o PDF e o XML ficam em Notas fiscais do cliente; o XML preenche número, para quem, valor e o conteúdo (usado no "Copiar Nota:")
export function enviarNota({ S, emps, fixa = null, depois }) {
  const st = { emp: fixa?.id || (emps.length === 1 ? emps[0].id : ''), pdf: null, xml: null, x: null, notificar: true };
  const err = h('small', { class: 'cli-err', id: 'cli-nn-err' });
  const leitura = h('div', { id: 'cli-nn-leit' });
  const nomeArqEl = { pdf: h('small', { class: 'muted' }), xml: h('small', { class: 'muted' }) };
  const pintaLeitura = () => {
    if (!st.x) { rc(leitura, st.xml ? h('div', { class: 'msg warn slim' }, 'Não consegui ler este XML. A nota vai sem número e valor.') : h('p', { class: 'small muted' }, 'Com o XML, o apura. preenche o número, para quem foi, o valor e os produtos ou serviço. O cliente também pode copiar a nota depois.')); return; }
    const x = st.x;
    const empX = emps.find((e) => e.id === st.emp);
    rc(leitura, h('div', { class: 'cli-nnres' },
      h('div', null, h('small', { class: 'muted' }, x.tipo === 'nfse' ? 'NFS-e' : 'NF-e'), h('b', null, `Nº ${Number(x.num || 0).toLocaleString('pt-BR')}`)),
      h('div', null, h('small', { class: 'muted' }, x.tipo === 'nfse' ? 'Tomador' : 'Destinatário'), h('b', null, x.dest.nome || '—'), h('small', { class: 'muted' }, x.dest.doc ? fmtCNPJ(x.dest.doc) : '')),
      h('div', null, h('small', { class: 'muted' }, 'Valor'), h('b', null, brl(x.total))),
      h('div', null, h('small', { class: 'muted' }, 'Emissão'), h('b', null, dmy(x.emissao)))),
      empX && x.emit && x.emit !== String(empX.cnpj || '').replace(/\D/g, '') ? h('div', { class: 'msg err slim', id: 'cli-nn-trava' }, 'Este XML é de outra empresa (emitente diferente). Confira antes de enviar.') : null);
  };
  const arq = (k, accept, rot) => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' }, id: 'cli-nn-' + k, onchange: async () => {
      const f = inp.files?.[0]; if (!f) return; st[k] = f; nomeArqEl[k].textContent = '📎 ' + f.name;
      if (k === 'xml') { try { const t = await f.text(); st.x = lerXmlNota(t); } catch { st.x = null; } pintaLeitura(); }
    } });
    return h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, rot), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => inp.click() }, icon('upload', 14), ' Escolher'), inp, nomeArqEl[k]);
  };
  const selEmp = h('select', { class: 'input', id: 'cli-nn-emp', disabled: !!fixa, onchange: (e) => { st.emp = e.target.value; pintaLeitura(); } }, h('option', { value: '' }, 'Escolha a empresa…'), ...emps.map((e) => h('option', { value: e.id, selected: e.id === st.emp }, `${e.razao}${e.estabelecimento && e.estabelecimento !== 'Matriz' ? ' · ' + e.estabelecimento : ''}`)));
  pintaLeitura();
  const enviar = async (b) => {
    err.textContent = '';
    if (!st.emp) { err.textContent = 'Escolha a empresa.'; return; }
    if (!st.pdf && !st.xml) { err.textContent = 'Anexe o PDF da nota (e o XML, se tiver).'; return; }
    const empX = emps.find((e) => e.id === st.emp);
    if (st.x?.emit && empX?.cnpj && st.x.emit !== String(empX.cnpj).replace(/\D/g, '')) { err.textContent = 'O XML é de outra empresa. Escolha a empresa certa ou troque o arquivo.'; return; }
    b.disabled = true;
    try {
      const up = (f) => S.store.cliUpload(caminhoCli(S.escritorio, st.emp, f.name), f);
      const x = st.x;
      const dados = x ? { tipo: x.tipo, dest: x.dest, total: x.total, ...(x.tipo === 'nfe' ? { natureza: x.natureza, itens: x.itens } : { servico: x.servico, valor: x.total, local: x.local }), nf: { num: x.num, serie: x.serie || '', emissao: x.emissao, chave: x.chave, total: x.total }, enviada: true } : { enviada: true };
      let arquivo = ''; let arquivoNome = '';
      if (st.pdf) { arquivo = await up(st.pdf); arquivoNome = st.pdf.name; }
      if (st.xml) dados.xml = { a: await up(st.xml), n: st.xml.name };
      const titulo = x ? `${x.tipo === 'nfse' ? 'NFS-e' : 'NF-e'} ${x.num ? 'nº ' + x.num + ' ' : ''}para ${x.dest.nome || 'cliente'}`.slice(0, 160) : (st.pdf?.name || 'Nota fiscal').replace(/\.pdf$/i, '');
      const p = { tipo: 'nota', empresa_id: st.emp, titulo, texto: x ? brl(x.total) : '', comp: (x?.emissao || '').slice(0, 7), venc: '', valor: '', dados, arquivo, arquivo_nome: arquivoNome, status: 'concluido' };
      const id = await S.store.cliSalvarItem(S.escritorio, p);
      pushParaCliente(S, { ...p, id }, S.escritorio, true);
      fechar(); depois?.();
      if (st.notificar) avisoWhats(S, { ...p, id, valor: null }); else toast('Nota enviada ao cliente.');
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  const fechar = abrirModal('Enviar nota ao cliente', [h('div', { class: 'cli-form' },
    h('div', { class: 'cli-fc' }, h('label', { class: 'lbl', for: 'cli-nn-emp' }, 'Empresa'), selEmp),
    h('div', { class: 'cli-f2' }, arq('pdf', 'application/pdf', 'PDF da nota (DANFE / DANFSe)'), arq('xml', '.xml,application/xml,text/xml', 'XML da nota')),
    leitura,
    h('label', { class: 'cli-chk' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { st.notificar = e.target.checked; } }), ' Avisar o cliente pelo WhatsApp depois de enviar'),
    err)], [['Enviar ao cliente', (e) => enviar(e.currentTarget), 'primary']]);
}
