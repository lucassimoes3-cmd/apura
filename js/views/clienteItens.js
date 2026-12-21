// apura. — Área do Cliente (etapa 2), lado do escritório: guias, honorários, comunicados, solicitações,
// recebidos, arquivo permanente, parcelamentos e mensagens. Aviso semiautomático no WhatsApp.
import { h, icon, fmtCNPJ, toast, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { caminhoCli, abrirArquivoCli } from './cliente.js';
// troca o conteúdo ignorando os vazios (replaceChildren escreveria “null”)
const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));

const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dm = (d) => (d ? String(d).slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '');
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const compTxt = (c) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '');
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;
const hojeISO = () => new Date().toISOString().slice(0, 10);

export const TIPOS = {
  guia: { nome: 'Guias', um: 'guia', art: 'uma', ic: 'pagar', mes: true, campos: ['empresa', 'titulo', 'comp', 'venc', 'valor', 'arquivo', 'texto'], rotVenc: 'Vencimento',
    sug: ['DAS · Simples Nacional', 'DARF DCTFWeb', 'ICMS 1101', 'ICMS Fronteira', 'ICMS ST', 'FGTS Digital', 'ISS', 'DARF PIS 6912-01', 'DARF COFINS 5856-01', 'DARF IRPJ', 'DARF CSLL', 'DARF IRRF', 'GPS'] },
  honorario: { nome: 'Honorários', um: 'honorário', art: 'um', ic: 'pagar', mes: true, campos: ['empresa', 'titulo', 'comp', 'venc', 'valor', 'arquivo'], titulo0: 'Honorário mensal', rotVenc: 'Vencimento', rotArq: 'Boleto (opcional)' },
  comunicado: { nome: 'Comunicados', um: 'comunicado', art: 'um', ic: 'msg', campos: ['titulo', 'texto', 'destino', 'arquivo'], rotArq: 'Anexo (opcional)' },
  solicitacao: { nome: 'Solicitações', um: 'pedido', art: 'um', ic: 'enviar', campos: ['empresa', 'titulo', 'texto', 'venc', 'arquivo'], rotVenc: 'Prazo', rotArq: 'Modelo ou anexo (opcional)',
    sug: ['Extrato bancário do mês', 'Notas fiscais de entrada', 'Folha de ponto', 'Relatório de vendas', 'Comprovantes de despesas', 'Contrato de aluguel'] },
  recebido: { nome: 'Recebidos', um: 'documento', art: 'um', ic: 'caixa', campos: ['empresa', 'titulo', 'comp', 'arquivo', 'texto'], arqObrig: true,
    sug: ['PGDAS · Declaração', 'PGDAS · Recibo de entrega', 'DCTFWeb · Recibo de entrega', 'SPED Fiscal · Recibo', 'EFD-Contribuições · Recibo', 'DEFIS', 'ECF', 'ECD', 'DIRF', 'Balancete', 'Folha de pagamento'] },
  arquivo: { nome: 'Arquivo permanente', um: 'documento', art: 'um', ic: 'arquivo', campos: ['empresa', 'titulo', 'venc', 'arquivo', 'texto'], arqObrig: true, rotVenc: 'Validade (opcional)',
    sug: ['Contrato social', 'Alteração contratual', 'Cartão CNPJ', 'Alvará de funcionamento', 'Certidão negativa federal', 'Certidão negativa estadual', 'Certidão negativa municipal', 'Inscrição estadual', 'Procuração'] },
  parcelamento: { nome: 'Parcelamentos', um: 'parcelamento', art: 'um', ic: 'parcela', campos: ['empresa', 'titulo', 'parc', 'valor', 'venc', 'arquivo', 'texto'], rotVenc: 'Próximo vencimento', rotValor: 'Valor da parcela', rotArq: 'Termo ou guia (opcional)' },
};
export const NAV_CLI = { cli_guias: 'guia', cli_honor: 'honorario', cli_comun: 'comunicado', cli_solic: 'solicitacao', cli_receb: 'recebido', cli_arq: 'arquivo', cli_parc: 'parcelamento' };

// marca e acessos do escritório (para o nome no aviso e os números de WhatsApp)
async function contexto(S) {
  const [marca, acessos] = await Promise.all([S.store.clienteMarca(S.escritorio).catch(() => ({})), S.store.clienteAcessos(S.escritorio).catch(() => [])]);
  const esc = (S.escritorios || []).find((x) => x.id === S.escritorio);
  return { nomeApp: marca?.nome || esc?.nome || 'Seu escritório', acessos };
}

// ------------------------------------------------------------------ aviso no WhatsApp (semiautomático: abre com a mensagem pronta)
const linkWhats = (num, txt) => { let n = String(num || '').replace(/\D/g, ''); if (n.length <= 11) n = '55' + n; return `https://wa.me/${n}?text=${encodeURIComponent(txt)}`; };
function textoAviso(nomeApp, it) {
  const T = TIPOS[it.tipo];
  const extra = [it.valor != null && it.valor !== '' && it.tipo !== 'parcelamento' ? brl(it.valor) : '', it.venc && ['guia', 'honorario'].includes(it.tipo) ? `vence ${dmy(it.venc)}` : '', it.venc && it.tipo === 'solicitacao' ? `prazo ${dmy(it.venc)}` : ''].filter(Boolean).join(' · ');
  const verbo = it.tipo === 'solicitacao' ? `pediu ${T.art} documento` : `acabou de enviar ${T.art} ${T.um}`;
  return `${nomeApp} ${verbo}: ${it.titulo}${extra ? ` (${extra})` : ''}. Aperte no link para acessar: ${location.origin}/cliente`;
}
export async function avisoWhats(S, it, ctx = null) {
  const c = ctx || await contexto(S);
  const alvo = c.acessos.filter((a) => a.ativo !== false && (it.tipo === 'comunicado' ? !it.destino?.length || it.destino.includes(a.id) : (a.empresas || []).includes(it.empresa_id)));
  const comNum = alvo.filter((a) => (a.whatsapp || '').length >= 10);
  const txt = textoAviso(c.nomeApp, it);
  abrirModal('Avisar no WhatsApp', [h('div', { class: 'cli-wz' },
    h('div', { class: 'cli-wzmsg' }, txt),
    comNum.length ? h('div', { class: 'cli-wzl' }, ...comNum.map((a) => h('a', { class: 'btn primary cli-wzb', href: linkWhats(a.whatsapp, txt), target: '_blank', rel: 'noopener', id: 'wz-' + a.id }, icon('msg', 15), ` Enviar para ${a.nome}`)))
      : h('p', { class: 'small muted' }, alvo.length ? 'Os clientes desta empresa ainda não têm WhatsApp cadastrado. Cadastre em Acessos dos clientes.' : 'Nenhum cliente com acesso a esta empresa ainda. Cadastre em Acessos dos clientes.'),
    h('p', { class: 'small muted' }, 'O WhatsApp abre com a mensagem pronta: é só apertar Enviar.'))]);
}

// ------------------------------------------------------------------ lista de itens de um tipo
const estado = { comp: null, filtro: 'todos', q: '' };
export async function viewCliItens({ S, cabecalho, tipo, recarregar }) {
  const T = TIPOS[tipo];
  if (!S.escritorio) return h('div', null, cabecalho(T.nome, 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório'), h('p', null, 'Escolha o escritório no topo do menu ao lado.')));
  if (estado.tipo !== tipo) { estado.tipo = tipo; estado.filtro = 'todos'; estado.q = ''; }
  const comp = estado.comp || S.comp;
  let itens;
  try { itens = await S.store.cliItens(S.escritorio, tipo, T.mes ? comp : null); } catch (e) { return h('div', null, cabecalho(T.nome, 'Área do Cliente'), h('div', { class: 'msg erro' }, e.message)); }
  const emps = (S.todasEmpresas || []).filter((e) => (e.meuEscritorio || null) === S.escritorio).sort((a, b) => a.razao.localeCompare(b.razao) || String(a.cnpj).localeCompare(String(b.cnpj)));
  const hoje = hojeISO();
  const sit = (i) => {
    if (['guia', 'honorario'].includes(tipo)) return i.status === 'pago' ? ['Pago', 'ok'] : i.venc && i.venc < hoje ? ['Vencida', 'err'] : !i.visto_em ? ['Não vista', 'warn'] : ['Em aberto', 'warn'];
    if (tipo === 'solicitacao') return i.status === 'respondido' ? ['Respondida', 'ok'] : i.status === 'concluido' ? ['Concluída', 'ok'] : i.venc && i.venc < hoje ? ['Atrasada', 'err'] : ['Aguardando', 'warn'];
    if (tipo === 'parcelamento') { const t = Number(i.dados?.parcelas) || 0, p = Number(i.dados?.pagas) || 0; return t && p >= t ? ['Quitado', 'ok'] : [`${p} de ${t || '?'}`, '']; }
    return i.vistos ? [tipo === 'comunicado' ? `Lido por ${i.vistos}` : 'Visto', 'ok'] : ['Não visto', 'warn'];
  };
  const FILTROS = ['guia', 'honorario'].includes(tipo) ? [['todos', 'Todas'], ['naovistas', 'Não vistas'], ['aberto', 'Em aberto'], ['pago', 'Pagas'], ['vencidas', 'Vencidas']]
    : tipo === 'solicitacao' ? [['todos', 'Todas'], ['aberto', 'Aguardando'], ['respondido', 'Respondidas'], ['concluido', 'Concluídas']] : null;
  const passa = (i) => {
    const f = estado.filtro;
    if (f === 'naovistas' && (i.visto_em || i.status === 'pago')) return false;
    if (f === 'vencidas' && !(i.status === 'aberto' && i.venc && i.venc < hoje)) return false;
    if (['aberto', 'pago', 'respondido', 'concluido'].includes(f) && i.status !== f) return false;
    const q = estado.q.toLowerCase();
    return !q || `${i.titulo} ${i.razao || ''} ${i.estabelecimento || ''} ${i.cnpj || ''}`.toLowerCase().includes(q);
  };
  const corpo = h('div');
  const hist = (i) => h('div', { class: 'cli-hs' },
    h('span', { class: 'ok' }, `✓ Enviado ${dm(i.criado_em)}`),
    tipo === 'comunicado' ? null : h('span', { class: i.visto_em ? 'ok' : 'no' }, i.visto_em ? `✓ Visto ${dm(i.visto_em)}` : '○ Visto'),
    ['guia', 'honorario'].includes(tipo) ? h('span', { class: i.status === 'pago' ? 'ok' : 'no' }, i.status === 'pago' ? `✓ Pago ${dm(i.pago_em)}` : '○ Pago') : null,
    tipo === 'solicitacao' ? h('span', { class: i.status !== 'aberto' ? 'ok' : 'no' }, i.respondido_em ? `✓ Respondida ${dm(i.respondido_em)}` : '○ Respondida') : null);
  const desenha = () => {
    const l = itens.filter(passa);
    const tot = ['guia', 'honorario'].includes(tipo) ? l.reduce((t, i) => t + (Number(i.valor) || 0), 0) : null;
    rc(corpo, 
      FILTROS ? h('div', { class: 'cli-fl' }, ...FILTROS.map(([k, t]) => h('button', { type: 'button', class: 'chip' + (estado.filtro === k ? ' on' : ''), onclick: () => { estado.filtro = k; desenha(); } }, t))) : null,
      l.length ? h('div', { class: 'card cli-tab' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, T.um[0].toUpperCase() + T.um.slice(1)), h('th', null, ['guia', 'honorario', 'parcelamento'].includes(tipo) ? 'Valor' : tipo === 'solicitacao' ? 'Prazo' : 'Data'), h('th', null, 'Histórico'), h('th', null, 'Situação'), h('th', null, ''))),
        h('tbody', null, ...l.map((i) => { const [st, cor] = sit(i); return h('tr', { class: 'cli-lin', 'data-id': i.id },
          h('td', null, h('b', null, i.titulo), h('div', { class: 'small muted' }, tipo === 'comunicado' ? (i.destino?.length ? `${i.destino.length} cliente${i.destino.length > 1 ? 's' : ''}` : 'Todos os clientes') : `${i.razao ? nomeEmp(i) : ''}${i.venc && ['guia', 'honorario'].includes(tipo) ? ` · vence ${dmy(i.venc)}` : ''}${i.comp && !T.mes ? ` · comp. ${compTxt(i.comp)}` : ''}`)),
          h('td', { class: 'nowrap' }, ['guia', 'honorario', 'parcelamento'].includes(tipo) ? (i.valor != null ? brl(i.valor) : '—') : tipo === 'solicitacao' ? (i.venc ? dmy(i.venc) : '—') : tipo === 'arquivo' && i.venc ? `vale até ${dmy(i.venc)}` : dmy(i.criado_em)),
          h('td', null, hist(i), i.resposta_texto ? h('div', { class: 'small cli-resp' }, `“${i.resposta_texto}”`) : null),
          h('td', null, h('span', { class: 'chip ' + cor }, st)),
          h('td', { class: 'r' },
            i.arquivo ? h('button', { class: 'btn ghost sm', title: 'Baixar o arquivo enviado', onclick: () => abrirArquivoCli(S.store, i.arquivo, i.arquivo_nome) }, icon('baixar', 14)) : null,
            i.resposta_arquivo ? h('button', { class: 'btn ghost sm cli-comp', title: tipo === 'solicitacao' ? 'Baixar o que o cliente enviou' : 'Baixar o comprovante', onclick: () => abrirArquivoCli(S.store, i.resposta_arquivo, i.resposta_nome) }, tipo === 'solicitacao' ? 'Resposta' : 'Comprovante') : null,
            h('button', { class: 'btn ghost sm', title: 'Avisar no WhatsApp', onclick: () => avisoWhats(S, i) }, icon('msg', 14)),
            h('button', { class: 'btn ghost sm', onclick: () => formItem({ S, tipo, emps, item: i, depois: recarregar }) }, 'Alterar'))); }))),
        tot != null ? h('div', { class: 'cli-tot' }, h('span', null, `${l.length} ${l.length === 1 ? T.um : T.nome.toLowerCase()}`), h('b', null, brl(tot))) : null)
        : h('div', { class: 'vazio2' }, icon(T.ic, 26), h('b', null, itens.length ? 'Nada neste filtro' : `Nenhum${T.art === 'uma' ? 'a' : ''} ${T.um} ${T.mes ? 'nesta competência' : 'ainda'}`), h('p', null, itens.length ? 'Troque o filtro acima.' : `Clique em “+ ${botao}” para enviar ao cliente.`)));
  };
  const botao = { guia: 'Enviar guia', honorario: 'Lançar honorário', comunicado: 'Novo comunicado', solicitacao: 'Pedir documento', recebido: 'Enviar documento', arquivo: 'Guardar documento', parcelamento: 'Novo parcelamento' }[tipo];
  const acoes = [
    T.mes ? h('input', { type: 'month', class: 'input cli-mes', value: comp, id: 'cli-comp', onchange: (e) => { if (e.target.value) { estado.comp = e.target.value; recarregar(); } } }) : null,
    h('input', { class: 'input cli-busca', placeholder: 'Buscar', value: estado.q, oninput: (e) => { estado.q = e.target.value; desenha(); } }),
    tipo === 'honorario' ? h('button', { class: 'btn ghost', id: 'cli-repetir', onclick: () => repetirHonorarios({ S, comp, depois: recarregar }) }, 'Repetir do mês anterior') : null,
    h('button', { class: 'btn primary', id: 'cli-novo-item', onclick: () => formItem({ S, tipo, emps, depois: recarregar }) }, '+ ' + botao)];
  desenha();
  const sub = { guia: 'Guias de impostos para os clientes pagarem, com o histórico de cada uma', honorario: 'Honorários do escritório: aparecem em “A pagar” para o cliente', comunicado: 'Avisos para todos os clientes ou só os escolhidos', solicitacao: 'O que você pede ao cliente: ele responde pelo app com o arquivo', recebido: 'Declarações e recibos entregues: Simples, Presumido e Real', arquivo: 'Documentos permanentes de cada empresa', parcelamento: 'Parcelamentos da Receita, PGFN, Estado, Município e outros' }[tipo];
  return h('div', null, cabecalho(T.nome, sub, acoes.filter(Boolean)), corpo);
}

// ------------------------------------------------------------------ formulário (novo ou alterar)
function formItem({ S, tipo, emps, item = null, depois }) {
  const T = TIPOS[tipo];
  const st = item ? { ...item, dados: { ...(item.dados || {}) }, destino: item.destino ? [...item.destino] : [] } : { tipo, titulo: T.titulo0 || '', texto: '', comp: T.campos.includes('comp') ? (estado.comp || S.comp || '') : '', venc: '', valor: '', dados: {}, arquivo: '', arquivo_nome: '', destino: [], empresa_id: emps.length === 1 ? emps[0].id : '' };
  let novoArq = null;
  const err = h('div', { class: 'small', id: 'cli-item-err', style: { color: '#B42318', minHeight: '16px' } });
  const campo = (rot, el) => h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, rot), el);
  const inp = (k, extra = {}) => h('input', { class: 'input', value: st[k] ?? '', oninput: (e) => { st[k] = e.target.value; err.textContent = ''; }, ...extra });
  const partes = [];
  let acessos = [];
  const destBox = h('div', { class: 'cli-emps' });
  for (const c of T.campos) {
    if (c === 'empresa') {
      partes.push(campo('Empresa', h('select', { class: 'input', id: 'cli-it-emp', onchange: (e) => { st.empresa_id = e.target.value; } }, h('option', { value: '' }, 'Escolha a empresa'), ...emps.map((e) => h('option', { value: e.id, selected: st.empresa_id === e.id }, `${nomeEmp(e)} · ${fmtCNPJ(e.cnpj)}`)))));
    } else if (c === 'titulo') {
      const dl = T.sug ? h('datalist', { id: 'cli-sug-' + tipo }, ...T.sug.map((x) => h('option', { value: x }))) : null;
      partes.push(campo(tipo === 'comunicado' ? 'Título' : tipo === 'parcelamento' ? 'Descrição (órgão e número)' : 'Nome', h('div', null, inp('titulo', { id: 'cli-it-titulo', list: dl ? 'cli-sug-' + tipo : null, maxlength: 160, placeholder: T.sug ? 'Escolha ou escreva' : '' }), dl)));
    } else if (c === 'comp') partes.push(campo('Competência', inp('comp', { type: 'month', id: 'cli-it-comp' })));
    else if (c === 'venc') partes.push(campo(T.rotVenc || 'Vencimento', inp('venc', { type: 'date', id: 'cli-it-venc' })));
    else if (c === 'valor') partes.push(campo(T.rotValor || 'Valor (R$)', inp('valor', { type: 'number', step: '0.01', min: '0', id: 'cli-it-valor', placeholder: '0,00' })));
    else if (c === 'texto') partes.push(campo(tipo === 'comunicado' ? 'Mensagem' : 'Observação (o cliente vê)', h('textarea', { class: 'input', id: 'cli-it-texto', rows: tipo === 'comunicado' ? 4 : 2, oninput: (e) => { st.texto = e.target.value; } }, st.texto || '')));
    else if (c === 'parc') {
      partes.push(h('div', { class: 'cli-f3' },
        campo('Órgão', h('select', { class: 'input', id: 'cli-it-orgao', onchange: (e) => { st.dados.orgao = e.target.value; } }, ...['Receita Federal', 'PGFN', 'Estado', 'Município', 'Outro'].map((o) => h('option', { value: o, selected: (st.dados.orgao || 'Receita Federal') === o }, o)))),
        campo('Total de parcelas', h('input', { class: 'input', type: 'number', min: '1', id: 'cli-it-parcelas', value: st.dados.parcelas || '', oninput: (e) => { st.dados.parcelas = Number(e.target.value) || ''; } })),
        campo('Parcelas pagas', h('input', { class: 'input', type: 'number', min: '0', id: 'cli-it-pagas', value: st.dados.pagas || 0, oninput: (e) => { st.dados.pagas = Number(e.target.value) || 0; } }))));
      st.dados.orgao ||= 'Receita Federal';
    } else if (c === 'destino') {
      const todos = h('label', { class: 'cli-at' }, h('input', { type: 'radio', name: 'cli-dest', id: 'cli-dest-todos', checked: !st.destino.length, onchange: () => { st.destino = []; destBox.style.display = 'none'; } }), h('span', null, 'Todos os clientes do escritório'));
      const alguns = h('label', { class: 'cli-at' }, h('input', { type: 'radio', name: 'cli-dest', id: 'cli-dest-alguns', checked: !!st.destino.length, onchange: () => { destBox.style.display = ''; } }), h('span', null, 'Escolher clientes'));
      destBox.style.display = st.destino.length ? '' : 'none';
      partes.push(campo('Para quem', h('div', null, todos, alguns, destBox)));
      S.store.clienteAcessos(S.escritorio).then((l) => { acessos = l.filter((a) => a.ativo !== false); rc(destBox, ...(acessos.length ? acessos.map((a) => h('label', { class: 'cli-emp' }, h('input', { type: 'checkbox', checked: st.destino.includes(a.id), onchange: (e) => { if (e.target.checked) st.destino.push(a.id); else st.destino = st.destino.filter((x) => x !== a.id); } }), h('span', null, h('b', null, a.nome), h('small', { class: 'muted' }, a.email)))) : [h('small', { class: 'muted' }, 'Nenhum cliente com acesso ainda.')])); }).catch(() => {});
    } else if (c === 'arquivo') {
      const rot = h('span', { class: 'small' }, st.arquivo_nome || 'Nenhum arquivo');
      const fi = h('input', { type: 'file', id: 'cli-it-arq', accept: 'application/pdf,image/*,.xml,.zip,.txt,.xlsx,.docx', style: { display: 'none' }, onchange: (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 20 * 1024 * 1024) { err.textContent = 'O arquivo passa de 20 MB.'; return; } novoArq = f; rot.textContent = f.name; err.textContent = ''; } });
      partes.push(campo(T.rotArq || (T.arqObrig ? 'Arquivo' : 'Arquivo (PDF da guia)'), h('div', { class: 'cli-arq' }, h('label', { class: 'btn ghost sm', for: 'cli-it-arq' }, st.arquivo ? 'Trocar arquivo' : 'Escolher arquivo'), rot, fi)));
    }
  }
  if (item && ['guia', 'honorario'].includes(tipo)) partes.push(h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-pago', checked: st.status === 'pago', onchange: (e) => { st.status = e.target.checked ? 'pago' : 'aberto'; } }), h('span', null, 'Marcar como paga (o cliente pagou e avisou por fora)')));
  if (item && tipo === 'solicitacao' && st.status !== 'concluido') partes.push(h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-concl', onchange: (e) => { st.status = e.target.checked ? 'concluido' : item.status; } }), h('span', null, 'Marcar como concluída (já recebi tudo)')));
  const salvar = async (b) => {
    if (T.campos.includes('empresa') && !st.empresa_id) { err.textContent = 'Escolha a empresa.'; return; }
    if (!String(st.titulo || '').trim()) { err.textContent = 'Escreva o nome.'; return; }
    if (tipo === 'comunicado' && !String(st.texto || '').trim()) { err.textContent = 'Escreva a mensagem.'; return; }
    if (['guia', 'honorario'].includes(tipo) && (!st.venc || st.valor === '' || st.valor == null)) { err.textContent = 'Informe o vencimento e o valor.'; return; }
    if (T.arqObrig && !st.arquivo && !novoArq) { err.textContent = 'Escolha o arquivo.'; return; }
    if (tipo === 'comunicado' && document.getElementById('cli-dest-alguns')?.checked && !st.destino.length) { err.textContent = 'Marque pelo menos um cliente.'; return; }
    b.disabled = true;
    try {
      const antigo = item?.arquivo || '';
      if (novoArq) { st.arquivo = await S.store.cliUpload(caminhoCli(S.escritorio, tipo === 'comunicado' ? null : st.empresa_id, novoArq.name), novoArq); st.arquivo_nome = novoArq.name; }
      const p = { id: item?.id || null, tipo, empresa_id: st.empresa_id || null, titulo: st.titulo, texto: st.texto || '', comp: st.comp || '', venc: st.venc || '', valor: st.valor === '' || st.valor == null ? '' : String(st.valor), dados: st.dados, arquivo: st.arquivo || '', arquivo_nome: st.arquivo_nome || '', destino: tipo === 'comunicado' ? st.destino : null };
      if (item && st.status && st.status !== item.status) p.status = st.status;
      const id = await S.store.cliSalvarItem(S.escritorio, p);
      if (novoArq && antigo && antigo !== st.arquivo) { /* o arquivo anterior fica guardado até a exclusão do item */ }
      fechar(); depois?.();
      if (!item) avisoWhats(S, { ...p, id, valor: p.valor === '' ? null : Number(p.valor) }); else toast('Alterado.');
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  const excluir = async () => {
    if (!(await confirmar({ titulo: `Excluir ${T.art === 'uma' ? 'esta' : 'este'} ${T.um}?`, texto: `“${item.titulo}” some do app do cliente, junto com o arquivo e o comprovante. Não dá para desfazer.`, ok: 'Excluir', perigo: true }))) return;
    try { await S.store.cliExcluirItem(item.id); fechar(); depois?.(); toast('Excluído.'); } catch (e) { err.textContent = e.message; }
  };
  const bOk = h('button', { class: 'btn primary', id: 'cli-it-ok', onclick: () => salvar(bOk) }, item ? 'Salvar' : 'Enviar ao cliente');
  const fechar = abrirModal(item ? `Alterar ${T.um}` : { guia: 'Enviar guia', honorario: 'Lançar honorário', comunicado: 'Novo comunicado', solicitacao: 'Pedir documento', recebido: 'Enviar documento', arquivo: 'Guardar documento', parcelamento: 'Novo parcelamento' }[tipo],
    [h('div', { class: 'cli-form' }, ...partes, err, h('div', { class: 'cli-facts' }, item ? h('button', { class: 'btn ghost dexcl', onclick: excluir }, 'Excluir') : h('span'), bOk))]);
}

// honorários: copia os do mês anterior para esta competência (com o vencimento um mês depois)
async function repetirHonorarios({ S, comp, depois }) {
  const [a, m] = comp.split('-').map(Number);
  const ant = `${m === 1 ? a - 1 : a}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const [velhos, atuais] = await Promise.all([S.store.cliItens(S.escritorio, 'honorario', ant), S.store.cliItens(S.escritorio, 'honorario', comp)]);
  const faltam = velhos.filter((v) => !atuais.some((x) => x.empresa_id === v.empresa_id));
  if (!faltam.length) { toast(velhos.length ? 'Os honorários desta competência já estão lançados.' : `Nenhum honorário em ${compTxt(ant)} para repetir.`); return; }
  const mais1 = (d) => { if (!d) return ''; const [y, mm, dd] = d.split('-').map(Number); const n = new Date(Date.UTC(y, mm, 1)); const ult = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).getUTCDate(); return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(dd, ult)).padStart(2, '0')}`; };
  if (!(await confirmar({ titulo: `Lançar ${faltam.length} honorário${faltam.length > 1 ? 's' : ''}?`, texto: `Copia os honorários de ${compTxt(ant)} para ${compTxt(comp)}, com o mesmo valor e o vencimento um mês depois. O boleto não é copiado.`, ok: 'Lançar' }))) return;
  for (const v of faltam) await S.store.cliSalvarItem(S.escritorio, { tipo: 'honorario', empresa_id: v.empresa_id, titulo: v.titulo, texto: '', comp, venc: mais1(v.venc), valor: String(v.valor ?? ''), dados: {}, arquivo: '', arquivo_nome: '' });
  toast(`${faltam.length} honorário${faltam.length > 1 ? 's' : ''} lançado${faltam.length > 1 ? 's' : ''}.`); depois?.();
}

// ------------------------------------------------------------------ mensagens (escritório)
export async function viewCliMsgs({ S, cabecalho, recarregar }) {
  if (!S.escritorio) return h('div', null, cabecalho('Mensagens', 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório')));
  let conv;
  try { conv = await S.store.cliConversas(S.escritorio); } catch (e) { return h('div', null, cabecalho('Mensagens', 'Área do Cliente'), h('div', { class: 'msg erro' }, e.message)); }
  const emps = (S.todasEmpresas || []).filter((e) => (e.meuEscritorio || null) === S.escritorio).sort((a, b) => a.razao.localeCompare(b.razao));
  let atual = estado.msgEmp && (conv.some((c) => c.empresa_id === estado.msgEmp) || emps.some((e) => e.id === estado.msgEmp)) ? estado.msgEmp : conv[0]?.empresa_id || null;
  const lista = h('div', { class: 'cli-convs' });
  const painel = h('div', { class: 'cli-chatp' });
  const desenhaLista = () => rc(lista, 
    h('select', { class: 'input', id: 'cli-msg-nova', onchange: (e) => { if (e.target.value) { atual = e.target.value; estado.msgEmp = atual; desenhaLista(); abrir(); } } }, h('option', { value: '' }, '+ Nova conversa com…'), ...emps.map((e) => h('option', { value: e.id }, nomeEmp(e)))),
    ...conv.map((c) => h('button', { type: 'button', class: 'cli-conv' + (c.empresa_id === atual ? ' on' : ''), onclick: () => { atual = c.empresa_id; estado.msgEmp = atual; desenhaLista(); abrir(); } },
      h('span', null, h('b', null, nomeEmp(c)), h('small', { class: 'muted' }, c.texto || '📎 arquivo')), c.nao_lidas ? h('span', { class: 'cli-nl' }, String(c.nao_lidas)) : null)),
    conv.length ? null : h('p', { class: 'small muted' }, 'Nenhuma conversa ainda.'));
  const abrir = async () => {
    if (!atual) { rc(painel, h('div', { class: 'vazio2' }, icon('msg', 26), h('b', null, 'Escolha uma conversa'), h('p', null, 'Ou comece uma nova pela lista ao lado.'))); return; }
    const e = emps.find((x) => x.id === atual) || conv.find((x) => x.empresa_id === atual);
    const hist = h('div', { class: 'cli-chat', id: 'cli-chat' }, h('small', { class: 'muted' }, 'Carregando…'));
    let arq = null;
    const txt = h('input', { class: 'input', id: 'cli-msg-txt', placeholder: 'Escreva para o cliente', onkeydown: (ev) => { if (ev.key === 'Enter') enviar(); } });
    const fi = h('input', { type: 'file', id: 'cli-msg-arq', style: { display: 'none' }, onchange: (ev) => { arq = ev.target.files?.[0] || null; bAnexo.textContent = arq ? '📎 ' + arq.name : '📎'; } });
    const bAnexo = h('label', { class: 'btn ghost', for: 'cli-msg-arq' }, '📎');
    const carregar = async () => {
      const ms = await S.store.cliMsgs(atual);
      rc(hist, ...(ms.length ? ms.map((m) => h('div', { class: 'cli-bal' + (m.do_cliente ? '' : ' eu') }, h('small', null, `${m.autor_nome || (m.do_cliente ? 'Cliente' : 'Escritório')} · ${new Date(m.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`),
        m.texto ? h('span', null, m.texto) : null, m.arquivo ? h('button', { class: 'btn ghost sm', onclick: () => abrirArquivoCli(S.store, m.arquivo, m.arquivo_nome) }, '📎 ', m.arquivo_nome || 'arquivo') : null)) : [h('p', { class: 'small muted' }, 'Nenhuma mensagem ainda.')]));
      hist.scrollTop = hist.scrollHeight;
      const c = conv.find((x) => x.empresa_id === atual); if (c && c.nao_lidas) { c.nao_lidas = 0; desenhaLista(); }
    };
    const enviar = async () => {
      const t = txt.value.trim(); if (!t && !arq) return; bEnv.disabled = true;
      try {
        const c = arq ? await S.store.cliUpload(caminhoCli(S.escritorio, atual, arq.name), arq) : '';
        await S.store.cliEnviarMsg(atual, t, c, arq?.name || ''); txt.value = ''; arq = null; bAnexo.textContent = '📎';
        if (!conv.some((x) => x.empresa_id === atual)) { conv = await S.store.cliConversas(S.escritorio); desenhaLista(); }
        await carregar();
      } catch (er) { toast(er.message); } finally { bEnv.disabled = false; }
    };
    const bEnv = h('button', { class: 'btn primary', id: 'cli-msg-env', onclick: enviar }, 'Enviar');
    rc(painel, h('div', { class: 'cli-chatcab' }, h('b', null, e ? nomeEmp(e) : ''), e?.cnpj ? h('small', { class: 'muted' }, fmtCNPJ(e.cnpj)) : null,
      h('button', { class: 'btn ghost sm', style: { marginLeft: 'auto' }, onclick: () => carregar() }, 'Atualizar')), hist, h('div', { class: 'cli-envia' }, bAnexo, fi, txt, bEnv));
    try { await carregar(); } catch (er) { rc(hist, h('div', { class: 'msg erro' }, er.message)); }
  };
  desenhaLista(); abrir();
  void recarregar;
  return h('div', null, cabecalho('Mensagens', 'Conversas com os clientes, por empresa'), h('div', { class: 'cli-msgs card' }, lista, painel));
}

// ------------------------------------------------------------------ pendências (visão geral)
export async function pendenciasCli(S, irEsc) {
  let r;
  try { r = await S.store.cliResumo(S.escritorio); } catch (e) { return h('div', { class: 'msg info slim' }, e.message); }
  const caixa = (n, t, sub, k, cor) => h('button', { type: 'button', class: 'cli-pend' + (n ? ' ' + cor : ''), onclick: () => irEsc(k) }, h('strong', null, String(n)), h('span', null, h('b', null, t), h('small', null, sub)));
  return h('div', { class: 'cli-pends' },
    caixa(r.nao_vistas, 'Guias não vistas', 'o cliente ainda não abriu', 'cli_guias', 'warn'),
    caixa(r.vencendo + r.vencidas, 'Vencendo ou vencidas', 'em aberto, até 3 dias', 'cli_guias', r.vencidas ? 'err' : 'warn'),
    caixa(r.respondidas, 'Respostas recebidas', `${r.solicitacoes} pedido${r.solicitacoes === 1 ? '' : 's'} aguardando`, 'cli_solic', 'ok'),
    caixa(r.mensagens, 'Mensagens novas', 'dos clientes', 'cli_msgs', 'ok'));
}
