// apura. — Área do Cliente (etapa 2), lado do escritório: guias, honorários, comunicados, solicitações,
// recebidos, arquivo permanente, parcelamentos e mensagens. Aviso semiautomático no WhatsApp.
import { h, icon, fmtCNPJ, toast, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { caminhoCli, abrirArquivoCli } from './cliente.js';
import { lerGuia, empresaDaGuia } from '../fiscal/guias.js';
import { CERTIDOES } from './clienteServicos.js';
import { pushParaCliente, pushMsgCliente } from '../push.js';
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
  certidao: { nome: 'Certidões', um: 'certidão', art: 'uma', ic: 'cert', campos: ['empresa', 'titulo', 'venc', 'arquivo', 'texto'], arqObrig: true, rotVenc: 'Validade', sug: CERTIDOES.map((c) => c.nome) },
  parcelamento: { nome: 'Parcelamentos', um: 'parcelamento', art: 'um', ic: 'parcela', campos: ['empresa', 'titulo', 'parc', 'valor', 'venc', 'arquivo', 'texto'], rotVenc: 'Próximo vencimento', rotValor: 'Valor da parcela', rotArq: 'Termo ou guia (opcional)' },
  holerite: { nome: 'Holerites', um: 'holerite', art: 'um', ic: 'doc', mes: true, campos: ['empresa', 'titulo', 'comp', 'arquivo', 'texto'], arqObrig: true, rotArq: 'Holerite (PDF)',
    sug: ['Holerites do mês', 'Holerite · adiantamento', 'Recibo de férias', 'Holerite · 13º salário', 'Informe de rendimentos', 'Resumo da folha'] },
  processo: { nome: 'Processos', um: 'processo', art: 'um', ic: 'tarefa', campos: ['empresa', 'titulo', 'etapas', 'texto', 'arquivo'], rotArq: 'Documento (opcional)',
    sug: ['Abertura de empresa', 'Alteração contratual', 'Baixa de empresa', 'Alvará de funcionamento', 'Licença sanitária', 'Parcelamento', 'Restituição', 'Defesa de auto de infração', 'Transferência de endereço'] }
};
export const NAV_CLI = { cli_holer: 'holerite', cli_proc: 'processo', cli_cert: 'certidao', cli_guias: 'guia', cli_honor: 'honorario', cli_comun: 'comunicado', cli_solic: 'solicitacao', cli_receb: 'recebido', cli_arq: 'arquivo', cli_parc: 'parcelamento' };

// marca e acessos do escritório (para o nome no aviso, o endereço do app e os números de WhatsApp)
async function contexto(S, esc = S.escritorio) {
  const [marca, acessos] = await Promise.all([S.store.clienteMarca(esc).catch(() => ({})), S.store.clienteAcessos(esc).catch(() => [])]);
  const e = (S.escritorios || []).find((x) => x.id === esc);
  return { nomeApp: marca?.nome || e?.nome || 'Seu escritório', url: `${location.origin}/cliente${marca?.endereco ? '/' + marca.endereco : ''}`, acessos };
}

// ------------------------------------------------------------------ aviso no WhatsApp (semiautomático: abre com a mensagem pronta)
const linkWhats = (num, txt) => { let n = String(num || '').replace(/\D/g, ''); if (n.length <= 11) n = '55' + n; return `https://wa.me/${n}?text=${encodeURIComponent(txt)}`; };
const ABRIR = { holerite: 'holerites', processo: 'processos', guia: 'pagar', honorario: 'pagar', comunicado: 'comunicados', solicitacao: 'enviar', recebido: 'recebidos', nota: 'notas', pedido: 'pedidos', certidao: 'certidoes' };
const extraDe = (it) => [it.valor != null && it.valor !== '' && it.tipo !== 'parcelamento' ? brl(it.valor) : '', it.venc && ['guia', 'honorario'].includes(it.tipo) ? `vence ${dmy(it.venc)}` : '', it.venc && it.tipo === 'solicitacao' ? `prazo ${dmy(it.venc)}` : '', it.venc && it.tipo === 'certidao' ? `válida até ${dmy(it.venc)}` : ''].filter(Boolean).join(' · ');
const semEsquema = (l) => String(l).replace(/^https?:\/\//, '');
// detalhes em linha própria: "Valor: R$ 544,50 · Vencimento: 22/12/2026"
const detalheDe = (it) => {
  const v = it.valor != null && it.valor !== '' ? brl(it.valor) : it.dados?.total ? brl(it.dados.total) : '';
  if (['guia', 'honorario'].includes(it.tipo)) return [v ? `Valor: ${v}` : '', it.venc ? `Vencimento: ${dmy(it.venc)}` : ''].filter(Boolean).join(' · ');
  if (it.tipo === 'parcelamento') return [v ? `Parcela: ${v}` : '', it.venc ? `Próximo vencimento: ${dmy(it.venc)}` : ''].filter(Boolean).join(' · ');
  if (it.tipo === 'solicitacao' && it.venc) return `Prazo para envio: ${dmy(it.venc)}`;
  if (it.tipo === 'certidao' && it.venc) return `Válida até: ${dmy(it.venc)}`;
  if (it.tipo === 'nota' && v) return `Valor: ${v}`;
  return '';
};
export function textoAviso(c, it) {
  const link = semEsquema(`${c.url}${ABRIR[it.tipo] ? '?abrir=' + ABRIR[it.tipo] : ''}`);
  const frase = {
    guia: 'Nova guia disponível', honorario: 'Novo honorário disponível', comunicado: 'Novo comunicado', solicitacao: 'O escritório precisa de um documento',
    holerite: 'Holerite disponível', processo: it.status === 'concluido' ? 'Seu processo foi concluído' : 'Seu processo andou',
    recebido: 'Novo documento disponível', arquivo: 'Documento guardado no seu arquivo', parcelamento: 'Parcelamento cadastrado', certidao: 'Certidão disponível',
    nota: it.status === 'concluido' ? 'Sua nota fiscal está pronta' : 'Sua nota fiscal está em emissão',
    pedido: it.status === 'concluido' ? 'Seu pedido foi concluído' : 'Seu pedido está em andamento',
  }[it.tipo] || 'Novidade no aplicativo';
  const det = detalheDe(it);
  return `*${c.nomeApp}*\n${frase}: *${it.titulo}*${det ? '\n' + det : ''}\n\nAcesse: ${link}`;
}
// prévia como no WhatsApp: *texto* em negrito
export const comoWhats = (t) => String(t).split(/(\*[^*\n]+\*)/g).filter(Boolean).map((p) => (/^\*[^*]+\*$/.test(p) ? h('b', null, p.slice(1, -1)) : p));
const alvoDe = (c, it) => c.acessos.filter((a) => a.ativo !== false && (it.tipo === 'comunicado' ? !it.destino?.length || it.destino.includes(a.id) : (a.empresas || []).includes(it.empresa_id)));
export function textoLembrete(c, it) {
  const hoje = hojeISO(); const am = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const quando = it.venc < hoje ? `venceu em ${dmy(it.venc)}` : it.venc === hoje ? 'vence hoje' : it.venc === am ? `vence amanhã (${dmy(it.venc)})` : `vence em ${dmy(it.venc)}`;
  return `*${c.nomeApp}*\nLembrete: *${it.titulo}* ${quando}.${it.valor != null ? `\nValor: ${brl(it.valor)}` : ''}\n\nAcesse: ${semEsquema(c.url)}?abrir=pagar`;
}
export async function avisoWhats(S, it, ctx = null, esc = S.escritorio, lembrete = false) {
  const c = ctx || await contexto(S, esc);
  const alvo = alvoDe(c, it);
  const comNum = alvo.filter((a) => (a.whatsapp || '').length >= 10);
  const txt = lembrete ? textoLembrete(c, it) : textoAviso(c, it);
  abrirModal('Avisar no WhatsApp', [h('div', { class: 'cli-wz' },
    h('div', { class: 'cli-wzmsg' }, ...comoWhats(txt)),
    comNum.length ? h('div', { class: 'cli-wzl' }, ...comNum.map((a) => h('a', { class: 'btn primary cli-wzb', href: linkWhats(a.whatsapp, txt), target: '_blank', rel: 'noopener', id: 'wz-' + a.id }, icon('msg', 15), ` Enviar para ${a.nome}`)))
      : h('p', { class: 'small muted' }, alvo.length ? 'Os clientes desta empresa ainda não têm WhatsApp cadastrado. Cadastre em Acessos dos clientes.' : 'Nenhum cliente com acesso a esta empresa ainda. Cadastre em Acessos dos clientes.'),
    h('p', { class: 'small muted' }, 'O WhatsApp abre com a mensagem pronta: é só apertar Enviar.'))]);
}
// lote: uma mensagem por cliente, com todas as guias dele
export async function avisoLote(S, itens, esc = S.escritorio) {
  const c = await contexto(S, esc);
  const porAcesso = new Map();
  for (const it of itens) for (const a of alvoDe(c, it)) { if (!porAcesso.has(a.id)) porAcesso.set(a.id, { a, l: [] }); porAcesso.get(a.id).l.push(it); }
  const linhas = [...porAcesso.values()];
  const texto = (l) => (l.length === 1 ? textoAviso(c, l[0]) : `*${c.nomeApp}*\nNovas guias disponíveis:\n${l.map((it) => `• *${it.titulo}* — ${brl(it.valor)} · venc. ${dmy(it.venc)}`).join('\n')}\n\nAcesse: ${semEsquema(c.url)}?abrir=pagar`);
  abrirModal('Avisar os clientes no WhatsApp', [h('div', { class: 'cli-wz' },
    linhas.length ? h('div', { class: 'cli-wzl' }, ...linhas.map(({ a, l }) => (String(a.whatsapp || '').length >= 10
      ? h('a', { class: 'btn primary cli-wzb', href: linkWhats(a.whatsapp, texto(l)), target: '_blank', rel: 'noopener', id: 'wz-' + a.id, onclick: (e) => e.currentTarget.classList.add('feito') }, icon('msg', 15), ` ${a.nome} · ${l.length} guia${l.length > 1 ? 's' : ''}`)
      : h('div', { class: 'small muted' }, `${a.nome}: sem WhatsApp cadastrado (${l.length} guia${l.length > 1 ? 's' : ''}).`))))
      : h('p', { class: 'small muted' }, 'Nenhum cliente com acesso a estas empresas ainda.'),
    h('p', { class: 'small muted' }, 'Cada botão abre o WhatsApp com a mensagem pronta daquele cliente. Envie um por um.'))]);
}

// ------------------------------------------------------------------ lista de itens de um tipo
const estado = { comp: null, filtro: 'todos', q: '' };
const VER_TIPOS = { guia: ['guia'], honorario: ['honorario'], solicitacao: ['solicitacao'] };
// pedidos fixos (todo mês): cria a solicitação do mês quando o escritório abre a Área do Cliente
export async function gerarFixas(S, esc = S.escritorio) {
  if (!esc || !S.store.cliAgenda) return 0;
  const comp = new Date().toISOString().slice(0, 7);
  const marca = `apura.cli.fixas.${esc}.${comp}`;
  try { if (sessionStorage.getItem(marca)) return 0; } catch { /* */ }
  const fixas = (await S.store.cliAgenda(esc).catch(() => [])).filter((a) => String(a.chave).startsWith('SOL-'));
  if (!fixas.length) { try { sessionStorage.setItem(marca, '1'); } catch { /* */ } return 0; }
  const ja = await S.store.cliItens(esc, 'solicitacao').catch(() => null);
  if (!ja) return 0;
  const hojeD = new Date().getDate();
  const prox = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); })();
  const ultDe = (c) => { const [a, m] = c.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); };
  let n = 0;
  for (const f of fixas) {
    // o prazo deste mês já passou: o pedido sai para o mês que vem
    const alvo = f.dia >= hojeD ? comp : prox;
    if (ja.some((i) => i.empresa_id === f.empresa_id && i.dados?.rec === f.chave && (i.comp === alvo || String(i.venc || '').slice(0, 7) === alvo))) continue;
    const p = { tipo: 'solicitacao', empresa_id: f.empresa_id, titulo: f.titulo, texto: 'Pedido fixo do mês.', comp: alvo, venc: `${alvo}-${String(Math.min(f.dia, ultDe(alvo))).padStart(2, '0')}`, valor: '', dados: { rec: f.chave }, arquivo: '', arquivo_nome: '' };
    try { const id = await S.store.cliSalvarItem(esc, p); pushParaCliente(S, { ...p, id }, esc); n++; } catch { /* tenta de novo na próxima abertura */ return n; }
  }
  try { sessionStorage.setItem(marca, '1'); } catch { /* */ }
  return n;
}
export const empsDoEsc = (S, esc = S.escritorio) => (S.todasEmpresas || []).filter((e) => (e.meuEscritorio || null) === esc).sort((a, b) => a.razao.localeCompare(b.razao) || String(a.cnpj).localeCompare(String(b.cnpj)));
// lote enviado há pouco: dá para desfazer por 5 minutos
const LOTE_MIN = 5;
const loteAtual = () => { try { const l = JSON.parse(sessionStorage.getItem('apura.cli.lote') || 'null'); return l && Date.now() - l.em < LOTE_MIN * 60000 ? l : null; } catch { return null; } };
// comunicado: lista de quem ainda não leu, com aviso no celular só para essas pessoas
function quemNaoLeu(S, it, L) {
  const fechar = abrirModal(`Quem não leu · ${it.titulo}`, [h('p', { class: 'small muted' }, `${L.lidos} de ${L.total} cliente${L.total === 1 ? '' : 's'} já leram.`),
    h('div', { class: 'cli-naoleu' }, ...L.nao_leram.map((a) => h('div', { class: 'cli-nl' }, icon('users', 14), h('span', null, a.nome))))],
  [['Avisar no celular de novo', async () => { pushParaCliente(S, { ...it, destino: L.nao_leram.map((a) => a.id) }, S.escritorio); fechar(); toast(`Aviso reenviado para ${L.nao_leram.length} cliente${L.nao_leram.length === 1 ? '' : 's'}.`); }, 'primary']]);
}
export async function viewCliItens({ S, cabecalho, tipo, recarregar }) {
  const T = TIPOS[tipo];
  if (!S.escritorio) return h('div', null, cabecalho(T.nome, 'Área do Cliente'), h('div', { class: 'vazio2' }, icon('conf', 26), h('b', null, 'Escolha um escritório'), h('p', null, 'Escolha o escritório no topo do menu ao lado.')));
  if (estado.tipo !== tipo) { estado.tipo = tipo; estado.filtro = 'todos'; estado.q = ''; }
  const comp = estado.comp || S.comp;
  let itens;
  try { itens = await S.store.cliItens(S.escritorio, tipo, T.mes ? comp : null); } catch (e) { return h('div', null, cabecalho(T.nome, 'Área do Cliente'), h('div', { class: 'msg erro' }, e.message)); }
  if (VER_TIPOS[tipo] && itens.some((i) => i.novo)) S.store.cliEscVer?.(S.escritorio, VER_TIPOS[tipo]).then(() => S.atualizarAvisosCli?.());
  const emps = empsDoEsc(S);
  const hoje = hojeISO();
  // comunicados: quantos clientes leram (e quem ainda não leu)
  const leitura = tipo === 'comunicado' && S.store.cliComLeitura ? Object.fromEntries((await S.store.cliComLeitura(S.escritorio).catch(() => [])).map((x) => [x.id, x])) : {};
  const sit = (i) => {
    if (tipo === 'comunicado' && leitura[i.id]) { const L = leitura[i.id]; return [L.total ? `Lido por ${L.lidos} de ${L.total}` : 'Sem clientes com acesso', L.total && L.lidos >= L.total ? 'ok' : 'warn']; }
    if (['guia', 'honorario'].includes(tipo)) return i.status === 'pago' ? ['Pago', 'ok'] : i.venc && i.venc < hoje ? ['Vencida', 'err'] : !i.visto_em ? ['Não vista', 'warn'] : ['Em aberto', 'warn'];
    if (tipo === 'solicitacao') return i.status === 'respondido' ? ['Respondida', 'ok'] : i.status === 'concluido' ? ['Concluída', 'ok'] : i.venc && i.venc < hoje ? ['Atrasada', 'err'] : ['Aguardando', 'warn'];
    if (tipo === 'parcelamento') { const t = Number(i.dados?.parcelas) || 0, p = Number(i.dados?.pagas) || 0; return t && p >= t ? ['Quitado', 'ok'] : [`${p} de ${t || '?'}`, '']; }
    if (tipo === 'certidao') return i.venc && i.venc < hoje ? ['Vencida', 'err'] : i.vistos ? ['Vista', 'ok'] : ['Não vista', 'warn'];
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
    const lote = tipo === 'guia' ? loteAtual() : null;
    rc(corpo,
      lote ? h('div', { class: 'cli-lotebar', id: 'cli-lotebar' }, h('span', null, `Lote de ${lote.ids.length} guia${lote.ids.length > 1 ? 's' : ''} enviado às ${new Date(lote.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Dá para desfazer até ${new Date(lote.em + LOTE_MIN * 60000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`),
        h('button', { class: 'btn ghost sm', id: 'cli-desfazer', onclick: async (e) => {
          if (!(await confirmar({ titulo: 'Desfazer o lote?', texto: `As ${lote.ids.length} guias somem do app dos clientes, junto com os PDFs.${itens.some((i) => lote.ids.includes(i.id) && i.visto_em) ? ' Atenção: algum cliente já abriu uma delas.' : ''}`, ok: 'Desfazer', perigo: true }))) return;
          e.target.disabled = true; let n = 0; for (const id of lote.ids) { try { await S.store.cliExcluirItem(id); n++; } catch { /* já excluída */ } }
          try { sessionStorage.removeItem('apura.cli.lote'); } catch { /* */ } toast(`${n} guia${n === 1 ? '' : 's'} desfeita${n === 1 ? '' : 's'}.`); recarregar();
        } }, 'Desfazer')) : null,
      FILTROS ? h('div', { class: 'cli-fl' }, ...FILTROS.map(([k, t]) => h('button', { type: 'button', class: 'chip' + (estado.filtro === k ? ' on' : ''), onclick: () => { estado.filtro = k; desenha(); } }, t))) : null,
      l.length ? h('div', { class: 'card cli-tab' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, T.um[0].toUpperCase() + T.um.slice(1)), h('th', null, ['guia', 'honorario', 'parcelamento'].includes(tipo) ? 'Valor' : tipo === 'solicitacao' ? 'Prazo' : tipo === 'certidao' ? 'Validade' : 'Data'), h('th', null, 'Histórico'), h('th', null, 'Situação'), h('th', null, ''))),
        h('tbody', null, ...l.map((i) => { const [st, cor] = sit(i); return h('tr', { class: 'cli-lin' + (i.novo ? ' cli-novo' : ''), 'data-id': i.id },
          h('td', null, h('b', null, i.titulo), i.novo ? h('span', { class: 'cli-nv' }, i.status === 'pago' ? 'pagou agora' : 'novo') : null, h('div', { class: 'small muted' }, tipo === 'comunicado' ? (i.destino?.length ? `${i.destino.length} cliente${i.destino.length > 1 ? 's' : ''}` : 'Todos os clientes') : `${i.razao ? nomeEmp(i) : ''}${i.venc && ['guia', 'honorario'].includes(tipo) ? ` · vence ${dmy(i.venc)}` : ''}${i.comp && !T.mes ? ` · comp. ${compTxt(i.comp)}` : ''}`)),
          h('td', { class: 'nowrap' }, ['guia', 'honorario', 'parcelamento'].includes(tipo) ? (i.valor != null ? brl(i.valor) : '—') : ['solicitacao', 'certidao'].includes(tipo) ? (i.venc ? dmy(i.venc) : '—') : tipo === 'arquivo' && i.venc ? `vale até ${dmy(i.venc)}` : dmy(i.criado_em)),
          h('td', null, hist(i), i.resposta_texto ? h('div', { class: 'small cli-resp' }, `“${i.resposta_texto}”`) : null),
          h('td', null, h('span', { class: 'chip ' + cor }, st), tipo === 'comunicado' && leitura[i.id]?.nao_leram?.length ? h('button', { class: 'btn ghost xs', style: { display: 'block', marginTop: '6px' }, id: 'cli-naoleram-' + i.id, onclick: () => quemNaoLeu(S, i, leitura[i.id]) }, 'Quem não leu') : null),
          h('td', { class: 'r' },
            i.arquivo ? h('button', { class: 'btn ghost sm', title: 'Baixar o arquivo enviado', onclick: () => abrirArquivoCli(S.store, i.arquivo, i.arquivo_nome) }, icon('baixar', 14)) : h('span', { class: 'btn ghost sm cli-vago', 'aria-hidden': 'true' }, icon('baixar', 14)),
            i.resposta_arquivo ? h('button', { class: 'btn ghost sm cli-comp', title: tipo === 'solicitacao' ? 'Baixar o que o cliente enviou' : 'Baixar o comprovante', onclick: () => abrirArquivoCli(S.store, i.resposta_arquivo, i.resposta_nome) }, tipo === 'solicitacao' ? 'Resposta' : 'Comprovante') : null,
            h('button', { class: 'btn ghost sm', title: 'Avisar no WhatsApp', onclick: () => avisoWhats(S, i) }, icon('msg', 14)),
            h('button', { class: 'btn ghost sm', onclick: () => formItem({ S, tipo, emps, item: i, depois: recarregar }) }, 'Alterar'))); }))),
        tot != null ? h('div', { class: 'cli-tot' }, h('span', null, `${l.length} ${l.length === 1 ? T.um : T.nome.toLowerCase()}`), h('b', null, brl(tot))) : null)
        : h('div', { class: 'vazio2' }, icon(T.ic, 26), h('b', null, itens.length ? 'Nada neste filtro' : `Nenhum${T.art === 'uma' ? 'a' : ''} ${T.um} ${T.mes ? 'nesta competência' : 'ainda'}`), h('p', null, itens.length ? 'Troque o filtro acima.' : `Clique em “+ ${botao}” para enviar ao cliente.`)));
  };
  const botao = { holerite: 'Enviar holerite', processo: 'Novo processo', guia: 'Enviar guia', honorario: 'Lançar honorário', comunicado: 'Novo comunicado', solicitacao: 'Pedir documento', recebido: 'Enviar documento', arquivo: 'Guardar documento', parcelamento: 'Novo parcelamento', certidao: 'Enviar certidão' }[tipo];
  const acoes = [
    T.mes ? h('input', { type: 'month', class: 'input cli-mes', value: comp, id: 'cli-comp', onchange: (e) => { if (e.target.value) { estado.comp = e.target.value; recarregar(); } } }) : null,
    h('input', { class: 'input cli-busca', placeholder: 'Buscar', value: estado.q, oninput: (e) => { estado.q = e.target.value; desenha(); } }),
    tipo === 'honorario' ? h('button', { class: 'btn ghost', id: 'cli-repetir', onclick: () => repetirHonorarios({ S, comp, depois: recarregar }) }, 'Repetir do mês anterior') : null,
    tipo === 'guia' ? h('button', { class: 'btn ghost', id: 'cli-lote', onclick: () => enviarLote({ S, emps, depois: recarregar }) }, icon('upload', 14), ' Enviar em lote') : null,
    h('button', { class: 'btn primary', id: 'cli-novo-item', onclick: () => formItem({ S, tipo, emps, depois: recarregar }) }, '+ ' + botao)];
  desenha();
  const sub = { guia: 'Guias de impostos para os clientes pagarem. O apura. lê o PDF e confere a empresa e o valor.', honorario: 'Honorários do escritório: aparecem em “A pagar” para o cliente', comunicado: 'Avisos para todos os clientes ou só os escolhidos', solicitacao: 'O que você pede ao cliente: ele responde pelo app com o arquivo', recebido: 'Declarações e recibos entregues: Simples, Presumido e Real', arquivo: 'Documentos permanentes de cada empresa', parcelamento: 'Parcelamentos da Receita, PGFN, Estado, Município e outros', certidao: 'Certidões negativas de cada empresa, com a validade' }[tipo];
  return h('div', null, cabecalho(T.nome, sub, acoes.filter(Boolean)), corpo);
}

// ------------------------------------------------------------------ leitura do PDF da guia (comum ao envio um a um e em lote)
async function lerPdfGuia(f) {
  const L = await import('../fiscal/leitura.js');
  return lerGuia(await L.textoDoPdf(new Uint8Array(await f.arrayBuffer())));
}
// dados que ficam junto da guia (o cliente copia o código; a agenda reconhece a guia)
const dadosDaLeitura = (g) => ({ modelo: g.modelo, chave: g.chave, linha: g.linha || '', pix: g.pixCopia || '', cnpj: g.cnpj || '', ie: g.ie || '', codigos: g.codigos.map((c) => c.cod), parcela: g.parcela || '' });
const NIVEL = { ok: ['Conferida', 'ok'], conferir: ['Conferir', 'warn'], travada: ['Travada', 'err'] };
function caixaLeitura(g, emp, extra = []) {
  const it = (ok, t) => h('li', { class: ok === true ? 'ok' : ok === false ? 'err' : 'warn' }, ok === true ? '✓ ' : ok === false ? '✕ ' : '! ', t);
  return h('div', { class: 'cli-leit', id: 'cli-leit' }, h('b', null, `Leitura do PDF · ${g.nomeModelo}`), h('ul', null,
    it(emp.nivel === 'ok' ? true : emp.nivel === 'travada' ? false : null, g.cnpj ? `CNPJ ${fmtCNPJ(g.cnpj)}${emp.empresa ? ' → ' + nomeEmp(emp.empresa) : ''}${emp.motivo ? '. ' + emp.motivo : ''}` : g.ie ? `Inscrição Estadual ${g.ie}${emp.empresa ? ' → ' + nomeEmp(emp.empresa) : ''}${emp.motivo ? '. ' + emp.motivo : ''}` : emp.motivo),
    g.barras ? it(g.barras.ok && !g.problemas.length, g.barras.ok ? `Valor ${brl(g.valor)} conferido com o código de barras` : 'Código de barras com dígito errado') : it(null, g.modelo === 'gfd' ? 'FGTS Digital: pago por Pix, sem código de barras. Confira o valor.' : 'Sem código de barras: confira o valor'),
    ...g.problemas.filter((p) => !/código de barras tem dígito/.test(p)).map((p) => it(false, p)),
    ...g.avisos.map((a) => it(null, a)), ...extra));
}

// ------------------------------------------------------------------ formulário (novo ou alterar)
// pre: dados já preenchidos (guias dos módulos); fixa: empresa travada (página do cliente); esc: escritório (padrão: o aberto)
export function formItem({ S, tipo, emps, item = null, depois, pre = null, fixa = null, esc = S.escritorio }) {
  const T = TIPOS[tipo];
  const st = item ? { ...item, dados: { ...(item.dados || {}) }, destino: item.destino ? [...item.destino] : [] }
    : { tipo, titulo: T.titulo0 || '', texto: '', comp: T.campos.includes('comp') ? (estado.comp || S.comp || '') : '', venc: '', valor: '', dados: {}, arquivo: '', arquivo_nome: '', destino: [], empresa_id: fixa?.id || (emps.length === 1 ? emps[0].id : ''), ...(pre || {}) };
  let novoArq = null;
  let leitura = null; let conferido = false; let forcar = false;
  const err = h('div', { class: 'small', id: 'cli-item-err', style: { color: '#B42318', minHeight: '16px' } });
  const campo = (rot, el) => h('div', { class: 'cli-fc' }, h('label', { class: 'lbl' }, rot), el);
  const els = {};
  const inp = (k, extra = {}) => (els[k] = h('input', { class: 'input', value: st[k] ?? '', oninput: (e) => { st[k] = e.target.value; err.textContent = ''; }, ...extra }));
  const partes = [];
  let acessos = [];
  const destBox = h('div', { class: 'cli-emps' });
  const leitBox = h('div');
  const esperado = st.dados?.esperado || null;
  const pintaLeitura = () => {
    if (!leitura) { rc(leitBox); return; }
    const extra = [];
    if (esperado && leitura.g.valor != null && Math.abs(leitura.g.valor - esperado.valor) > 0.009) extra.push(h('li', { class: 'err' }, `✕ O valor da guia (${brl(leitura.g.valor)}) é diferente do apurado no apura. (${brl(esperado.valor)}).`));
    else if (esperado && leitura.g.valor != null) extra.push(h('li', { class: 'ok' }, `✓ Valor igual ao apurado no apura. (${brl(esperado.valor)})`));
    if (esperado?.codigos?.length && leitura.g.codigos.length && !esperado.codigos.some((c) => leitura.g.codigos.some((x) => x.cod === String(c)))) extra.push(h('li', { class: 'err' }, `✕ O código da guia (${leitura.g.codigos.map((c) => c.cod).join(', ')}) não é o esperado (${esperado.codigos.join(', ')}).`));
    const precisaConf = leitura.emp.nivel === 'conferir' || (!leitura.g.cnpj && !leitura.g.ie);
    const difModulo = extra.some((x) => x.classList.contains('err'));
    rc(leitBox, caixaLeitura(leitura.g, leitura.emp, extra),
      precisaConf && leitura.emp.nivel !== 'travada' ? h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-conferi', checked: conferido, onchange: (e) => { conferido = e.target.checked; } }), h('span', null, 'Conferi: esta guia é mesmo desta empresa')) : null,
      difModulo ? h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-forcar', checked: forcar, onchange: (e) => { forcar = e.target.checked; } }), h('span', null, 'Enviar mesmo assim (conferi a diferença)')) : null);
  };
  const lerArquivo = async (f) => {
    if (tipo !== 'guia' || !/pdf$/i.test(f.type || f.name)) return;
    rc(leitBox, h('div', { class: 'small muted' }, 'Lendo o PDF…'));
    try {
      const g = await lerPdfGuia(f);
      const fx = fixa || (st.empresa_id && (pre?.empresa_id || item) ? emps.find((e) => e.id === st.empresa_id) : null);
      const emp = empresaDaGuia(g, fixa ? [fixa, ...emps.filter((e) => e.id !== fixa.id)] : emps, fx);
      leitura = { g, emp }; conferido = false; forcar = false;
      if (emp.empresa && emp.nivel !== 'travada' && !fixa) { st.empresa_id = emp.empresa.id; if (els.empresa) els.empresa.value = emp.empresa.id; }
      if (!pre && !item) { st.titulo = g.titulo; if (els.titulo) els.titulo.value = g.titulo; }
      if (g.comp && (!st.comp || !pre)) { st.comp = g.comp; if (els.comp) els.comp.value = g.comp; }
      if (g.venc) { st.venc = g.venc; if (els.venc) els.venc.value = g.venc; }
      if (g.valor != null) { st.valor = String(g.valor); if (els.valor) { els.valor.value = g.valor; els.valor.readOnly = !!g.barras?.ok; } }
      st.dados = { ...st.dados, ...dadosDaLeitura(g) };
      pintaLeitura();
    } catch (e) { leitura = null; rc(leitBox, h('div', { class: 'small muted' }, 'Não consegui ler este PDF (' + (e.message || e) + '). Preencha à mão e confira a empresa.')); }
  };
  for (const c of T.campos) {
    if (c === 'empresa') {
      const travaEmp = !!fixa || !!(item && item.arquivo);
      els.empresa = h('select', { class: 'input', id: 'cli-it-emp', disabled: travaEmp, title: item && item.arquivo ? 'Para mandar para outra empresa, exclua e envie de novo' : '', onchange: (e) => { st.empresa_id = e.target.value; if (leitura) { leitura.emp = empresaDaGuia(leitura.g, emps, emps.find((x) => x.id === st.empresa_id) || null); pintaLeitura(); } } }, h('option', { value: '' }, 'Escolha a empresa'), ...emps.map((e) => h('option', { value: e.id, selected: st.empresa_id === e.id }, `${nomeEmp(e)} · ${fmtCNPJ(e.cnpj)}`)));
      partes.push(campo('Empresa', h('div', null, els.empresa, item && item.arquivo ? h('small', { class: 'muted' }, 'A empresa não muda depois do envio. Se foi para a empresa errada, exclua e envie de novo.') : null)));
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
    } else if (c === 'etapas') {
      // acompanhamento do processo: etapas que o cliente vê com o andamento
      if (!Array.isArray(st.dados.etapas) || !st.dados.etapas.length) st.dados.etapas = ['Documentos recebidos', 'Protocolado no órgão', 'Em análise', 'Concluído'].map((n) => ({ n, ok: false, data: '' }));
      const box = h('div', { class: 'cli-etapas', id: 'cli-it-etapas' });
      const pinta = () => rc(box, ...st.dados.etapas.map((e, k) => h('div', { class: 'cli-etapa' + (e.ok ? ' ok' : '') },
        h('input', { type: 'checkbox', checked: e.ok, 'aria-label': 'Etapa feita', onchange: (ev) => { e.ok = ev.target.checked; e.data = e.ok ? (e.data || hojeISO()) : ''; pinta(); } }),
        h('input', { class: 'input', value: e.n, maxlength: 80, oninput: (ev) => { e.n = ev.target.value; } }),
        h('small', { class: 'muted' }, e.ok && e.data ? dmy(e.data) : ''),
        h('button', { type: 'button', class: 'btn ghost sm', title: 'Tirar esta etapa', onclick: () => { st.dados.etapas.splice(k, 1); pinta(); } }, '×'))),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'cli-it-etapa-mais', onclick: () => { st.dados.etapas.push({ n: '', ok: false, data: '' }); pinta(); } }, '+ Etapa'));
      pinta();
      partes.push(campo('Etapas (o cliente acompanha pelo app)', box));
    } else if (c === 'destino') {
      const todos = h('label', { class: 'cli-at' }, h('input', { type: 'radio', name: 'cli-dest', id: 'cli-dest-todos', checked: !st.destino.length, onchange: () => { st.destino = []; destBox.style.display = 'none'; } }), h('span', null, 'Todos os clientes do escritório'));
      const alguns = h('label', { class: 'cli-at' }, h('input', { type: 'radio', name: 'cli-dest', id: 'cli-dest-alguns', checked: !!st.destino.length, onchange: () => { destBox.style.display = ''; } }), h('span', null, 'Escolher clientes'));
      destBox.style.display = st.destino.length ? '' : 'none';
      partes.push(campo('Para quem', h('div', null, todos, alguns, destBox)));
      S.store.clienteAcessos(esc).then((l) => { acessos = l.filter((a) => a.ativo !== false); rc(destBox, ...(acessos.length ? acessos.map((a) => h('label', { class: 'cli-emp' }, h('input', { type: 'checkbox', checked: st.destino.includes(a.id), onchange: (e) => { if (e.target.checked) st.destino.push(a.id); else st.destino = st.destino.filter((x) => x !== a.id); } }), h('span', null, h('b', null, a.nome), h('small', { class: 'muted' }, a.email)))) : [h('small', { class: 'muted' }, 'Nenhum cliente com acesso ainda.')])); }).catch(() => {});
    } else if (c === 'arquivo') {
      const rot = h('span', { class: 'small' }, st.arquivo_nome || 'Nenhum arquivo');
      const fi = h('input', { type: 'file', id: 'cli-it-arq', accept: tipo === 'guia' ? 'application/pdf,image/*' : 'application/pdf,image/*,.xml,.zip,.txt,.xlsx,.docx', style: { display: 'none' }, onchange: (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 20 * 1024 * 1024) { err.textContent = 'O arquivo passa de 20 MB.'; return; } novoArq = f; rot.textContent = f.name; err.textContent = ''; lerArquivo(f); } });
      partes.push(campo(T.rotArq || (T.arqObrig ? 'Arquivo' : 'Arquivo (PDF da guia)'), h('div', { class: 'cli-arq' }, h('label', { class: 'btn ghost sm', for: 'cli-it-arq' }, st.arquivo ? 'Trocar arquivo' : 'Escolher arquivo'), rot, fi)));
      if (tipo === 'guia') partes.push(leitBox);
    }
  }
  if (esperado) partes.unshift(h('div', { class: 'cli-esp' }, icon('chart', 15), h('span', null, `Apurado no apura.: ${brl(esperado.valor)}${esperado.codigos?.length ? ' · código ' + esperado.codigos.join(', ') : ''}. Anexe o PDF da guia: o apura. confere o valor e o código.`)));
  if (item && ['guia', 'honorario'].includes(tipo)) partes.push(h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-pago', checked: st.status === 'pago', onchange: (e) => { st.status = e.target.checked ? 'pago' : 'aberto'; } }), h('span', null, 'Marcar como paga (o cliente pagou e avisou por fora)')));
  if (item && tipo === 'solicitacao' && st.status !== 'concluido') partes.push(h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-it-concl', onchange: (e) => { st.status = e.target.checked ? 'concluido' : item.status; } }), h('span', null, 'Marcar como concluída (já recebi tudo)')));
  let notificar = !item;
  partes.push(h('label', { class: 'cli-at cli-notif' }, h('input', { type: 'checkbox', id: 'cli-it-notif', checked: notificar, onchange: (e) => { notificar = e.target.checked; } }), h('span', null, icon('msg', 14), ' Notificar o cliente pelo WhatsApp (mensagem pronta)')));
  const salvar = async (b) => {
    if (T.campos.includes('empresa') && !st.empresa_id) { err.textContent = 'Escolha a empresa.'; return; }
    if (!String(st.titulo || '').trim()) { err.textContent = 'Escreva o nome.'; return; }
    if (tipo === 'comunicado' && !String(st.texto || '').trim()) { err.textContent = 'Escreva a mensagem.'; return; }
    if (['guia', 'honorario'].includes(tipo) && (!st.venc || st.valor === '' || st.valor == null)) { err.textContent = 'Informe o vencimento e o valor.'; return; }
    if (T.arqObrig && !st.arquivo && !novoArq) { err.textContent = 'Escolha o arquivo.'; return; }
    if (tipo === 'certidao' && !st.venc) { err.textContent = 'Informe a validade da certidão.'; return; }
    if (tipo === 'comunicado' && document.getElementById('cli-dest-alguns')?.checked && !st.destino.length) { err.textContent = 'Marque pelo menos um cliente.'; return; }
    if (leitura) {
      if (leitura.emp.nivel === 'travada' && (leitura.g.cnpj || leitura.g.ie)) { err.textContent = 'Envio travado: ' + leitura.emp.motivo; return; }
      if (leitura.g.problemas.some((p) => /bate|dígito/.test(p))) { err.textContent = 'Envio travado: ' + leitura.g.problemas[0]; return; }
      if ((leitura.emp.nivel === 'conferir' || (!leitura.g.cnpj && !leitura.g.ie)) && !conferido) { err.textContent = 'Confira a empresa e marque “Conferi”.'; return; }
      if (leitura.emp.empresa && leitura.emp.nivel !== 'travada' && st.empresa_id !== leitura.emp.empresa.id && (leitura.g.cnpj || leitura.g.ie)) { err.textContent = `O PDF é de ${nomeEmp(leitura.emp.empresa)}: escolha essa empresa ou troque o PDF.`; return; }
      if (leitBox.querySelector('li.err') && !forcar && leitBox.querySelector('#cli-it-forcar')) { err.textContent = 'O valor ou o código é diferente do apurado: confira e marque “Enviar mesmo assim”.'; return; }
    }
    b.disabled = true;
    try {
      const antigo = item?.arquivo || '';
      if (novoArq) { st.arquivo = await S.store.cliUpload(caminhoCli(esc, tipo === 'comunicado' ? null : st.empresa_id, novoArq.name), novoArq); st.arquivo_nome = novoArq.name; }
      const dados = { ...st.dados }; delete dados.esperado; if (esperado) dados.apurado = esperado.valor; if (tipo === 'honorario') dados.chave = 'HONOR';
      const p = { id: item?.id || null, tipo, empresa_id: st.empresa_id || null, titulo: st.titulo, texto: st.texto || '', comp: st.comp || '', venc: st.venc || '', valor: st.valor === '' || st.valor == null ? '' : String(st.valor), dados, arquivo: st.arquivo || '', arquivo_nome: st.arquivo_nome || '', destino: tipo === 'comunicado' ? st.destino : null };
      if (tipo === 'certidao' && !item) p.status = 'concluido';
      if (tipo === 'processo') { p.dados.etapas = (p.dados.etapas || []).filter((e) => String(e.n || '').trim()); p.status = p.dados.etapas.length && p.dados.etapas.every((e) => e.ok) ? 'concluido' : 'aberto'; }
      if (item && st.status && st.status !== item.status) p.status = st.status;
      const id = await S.store.cliSalvarItem(esc, p);
      void antigo;
      if (!item) pushParaCliente(S, { ...p, id }, esc);
      fechar(); depois?.();
      if (notificar) avisoWhats(S, { ...p, id, valor: p.valor === '' ? null : Number(p.valor) }, null, esc); else toast(item ? 'Alterado.' : 'Enviado ao cliente.');
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  const excluir = async () => {
    if (!(await confirmar({ titulo: `Excluir ${T.art === 'uma' ? 'esta' : 'este'} ${T.um}?`, texto: `“${item.titulo}” some do app do cliente, junto com o arquivo e o comprovante. Não dá para desfazer.`, ok: 'Excluir', perigo: true }))) return;
    try { await S.store.cliExcluirItem(item.id); fechar(); depois?.(); toast('Excluído.'); } catch (e) { err.textContent = e.message; }
  };
  const bOk = h('button', { class: 'btn primary', id: 'cli-it-ok', onclick: () => salvar(bOk) }, item ? 'Salvar' : 'Enviar ao cliente');
  const fechar = abrirModal(item ? `Alterar ${T.um}` : { holerite: 'Enviar holerite', processo: 'Novo processo', guia: fixa ? `Enviar guia · ${nomeEmp(fixa)}` : 'Enviar guia', honorario: 'Lançar honorário', comunicado: 'Novo comunicado', solicitacao: 'Pedir documento', recebido: 'Enviar documento', arquivo: 'Guardar documento', parcelamento: 'Novo parcelamento', certidao: 'Enviar certidão' }[tipo],
    [h('div', { class: 'cli-form' }, ...partes, err, h('div', { class: 'cli-facts' }, item ? h('button', { class: 'btn ghost dexcl', onclick: excluir }, 'Excluir') : h('span'), bOk))]);
}

// guias dos módulos (PIS/COFINS, ICMS, retenções…): abre o envio já preenchido; o PDF é conferido com o apurado
export function enviarGuiaModulo(S, { empresa, titulo, comp, venc, valor, codigos = [] }) {
  const esc = empresa.meuEscritorio || null;
  if (!esc) { toast('Esta empresa não está em um escritório: a Área do Cliente é de cada escritório.'); return; }
  const emps = empsDoEsc(S, esc);
  formItem({ S, tipo: 'guia', emps, esc, depois: () => toast('Guia enviada ao cliente.'), pre: { empresa_id: empresa.id, titulo, comp: comp || '', venc: venc || '', valor: valor != null ? String(Math.round(valor * 100) / 100) : '', dados: { esperado: { valor: Math.round((Number(valor) || 0) * 100) / 100, codigos: codigos.map(String) } } } });
}

// ------------------------------------------------------------------ envio em lote
async function enviarLote({ S, emps, depois, esc = S.escritorio }) {
  const linhas = [];
  let notificar = true;
  const lista = h('div', { class: 'cli-lote' });
  const pe = h('div', { class: 'cli-lotep' });
  const fi = h('input', { type: 'file', id: 'cli-lote-arq', multiple: true, accept: 'application/pdf', style: { display: 'none' }, onchange: (e) => { adicionar([...(e.target.files || [])]); e.target.value = ''; } });
  const zona = h('label', { class: 'cli-drop', for: 'cli-lote-arq', ondragover: (e) => { e.preventDefault(); zona.classList.add('on'); }, ondragleave: () => zona.classList.remove('on'), ondrop: (e) => { e.preventDefault(); zona.classList.remove('on'); adicionar([...(e.dataTransfer?.files || [])].filter((f) => /pdf$/i.test(f.type || f.name))); } },
    icon('upload', 22), h('b', null, 'Escolha ou arraste os PDFs das guias'), h('small', null, 'DAS, DARF, DCTFWeb, parcelamentos, DAR, DAM/ISS, FGTS. A empresa sai do CNPJ dentro do PDF, nunca do nome do arquivo.'));
  const existentes = new Map();
  const jaEnviada = async (L) => {
    const comps = [...new Set([L.comp, L.g.comp].filter(Boolean))];
    for (const c of comps) if (!existentes.has(c)) existentes.set(c, await S.store.cliItens(esc, 'guia', c).catch(() => []));
    return comps.flatMap((c) => existentes.get(c)).find((i) => i.empresa_id === L.empId && ((L.g.linha && i.dados?.linha === L.g.linha) || (Math.abs((Number(i.valor) || 0) - (L.g.valor || 0)) < 0.01 && i.venc === L.g.venc && (i.dados?.chave || '') === L.g.chave)));
  };
  const avaliar = async (L) => {
    const e = empresaDaGuia(L.g, emps);
    L.empId = L.escolhida || e.empresa?.id || ''; L.nivel = e.nivel; L.motivo = e.motivo;
    if (L.escolhida && !L.g.cnpj && !L.g.ie) { L.nivel = 'conferir'; L.motivo = 'Empresa escolhida à mão: confira.'; }
    if (L.g.problemas.length) { L.nivel = 'travada'; L.motivo = L.g.problemas[0]; }
    if (!L.g.venc || L.g.valor == null) { L.nivel = 'travada'; L.motivo = L.motivo || 'Faltou o vencimento ou o valor.'; }
    const dup = linhas.find((x) => x !== L && x.g.linha && x.g.linha === L.g.linha && linhas.indexOf(x) < linhas.indexOf(L));
    if (dup) { L.nivel = 'travada'; L.motivo = `PDF repetido (igual a ${dup.f.name}).`; }
    else if (L.nivel !== 'travada' && L.empId) { const j = await jaEnviada(L); if (j) { L.nivel = 'conferir'; L.motivo = `Parece já enviada em ${dmy(j.criado_em)} (${j.titulo}).`; } }
    L.incluir = L.nivel === 'ok' || (L.nivel === 'conferir' && L.conferi);
  };
  const adicionar = async (fs) => {
    for (const f of fs) {
      if (linhas.some((x) => x.f.name === f.name && x.f.size === f.size)) continue;
      const L = { f, g: null, lendo: true, conferi: false, incluir: false }; linhas.push(L); desenha();
      try { L.g = await lerPdfGuia(f); L.titulo = L.g.titulo; L.comp = L.g.comp; await avaliar(L); }
      catch (e) { L.g = { problemas: ['Não consegui ler este PDF: ' + (e.message || e)], avisos: [], codigos: [] }; L.nivel = 'travada'; L.motivo = L.g.problemas[0]; }
      L.lendo = false; desenha();
    }
  };
  const desenha = () => {
    const okN = linhas.filter((L) => L.incluir).length;
    rc(lista, ...(linhas.length ? [h('table', { class: 'tbl cli-lotet' },
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Guia'), h('th', null, 'Empresa'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Vencimento'), h('th', null, 'Situação'))),
      h('tbody', null, ...linhas.map((L, i) => {
        if (L.lendo) return h('tr', null, h('td'), h('td', { colspan: 5 }, h('span', { class: 'small muted' }, `Lendo ${L.f.name}…`)));
        const [st, cor] = NIVEL[L.nivel] || NIVEL.travada;
        const e = emps.find((x) => x.id === L.empId);
        const podeEscolher = L.g && !L.g.cnpj && !L.g.ie && !L.g.problemas?.length;
        return h('tr', { class: 'cli-lote-' + L.nivel, 'data-i': i },
          h('td', null, h('input', { type: 'checkbox', class: 'cli-lote-inc', checked: L.incluir, disabled: L.nivel === 'travada' || (L.nivel === 'conferir' && !L.conferi), onchange: (ev) => { L.incluir = ev.target.checked; desenha(); } })),
          h('td', null, h('input', { class: 'input cli-ins', value: L.titulo || '', 'aria-label': 'Nome da guia', oninput: (ev) => { L.titulo = ev.target.value; } }), h('div', { class: 'small muted' }, `${L.f.name}${L.comp ? ' · comp. ' + compTxt(L.comp) : ''}`)),
          h('td', null, podeEscolher ? h('select', { class: 'input cli-ins cli-lote-emp', onchange: async (ev) => { L.escolhida = ev.target.value || null; await avaliar(L); desenha(); } }, h('option', { value: '' }, 'Escolha a empresa'), ...emps.map((x) => h('option', { value: x.id, selected: L.empId === x.id }, `${nomeEmp(x)} · ${fmtCNPJ(x.cnpj)}`)))
            : e ? h('span', null, h('b', null, nomeEmp(e)), h('div', { class: 'small muted' }, fmtCNPJ(e.cnpj))) : h('span', { class: 'small muted' }, L.g?.cnpj ? `CNPJ ${fmtCNPJ(L.g.cnpj)}` : '—')),
          h('td', { class: 'r nowrap' }, L.g?.valor != null ? brl(L.g.valor) : '—', L.g?.barras?.ok ? h('div', { class: 'small ok' }, '✓ código de barras') : null),
          h('td', { class: 'nowrap' }, L.g?.venc ? dmy(L.g.venc) : '—'),
          h('td', null, h('span', { class: 'chip ' + cor }, st), L.motivo ? h('div', { class: 'small cli-lote-mot' }, L.motivo) : null, L.g?.avisos?.length ? h('div', { class: 'small muted' }, L.g.avisos.join(' ')) : null,
            L.nivel === 'conferir' ? h('label', { class: 'cli-at cli-atp' }, h('input', { type: 'checkbox', class: 'cli-lote-conf', checked: L.conferi, onchange: (ev) => { L.conferi = ev.target.checked; L.incluir = L.conferi; desenha(); } }), h('span', null, 'Conferi')) : null));
      })))] : []));
    rc(pe, h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'cli-lote-notif', checked: notificar, onchange: (ev) => { notificar = ev.target.checked; } }), h('span', null, 'Notificar os clientes pelo WhatsApp')),
      h('span', { class: 'small muted' }, linhas.length ? `${okN} de ${linhas.length} prontas para enviar${linhas.some((L) => L.nivel === 'travada') ? ' · as travadas não saem' : ''}` : ''),
      h('button', { class: 'btn primary', id: 'cli-lote-ok', disabled: !okN, onclick: (ev) => enviar(ev.currentTarget) }, okN ? `Enviar ${okN} guia${okN > 1 ? 's' : ''}` : 'Enviar'));
  };
  const enviar = async (b) => {
    const sel = linhas.filter((L) => L.incluir && L.nivel !== 'travada' && L.empId);
    if (!sel.length) return;
    const porEmp = {}; for (const L of sel) porEmp[L.empId] = (porEmp[L.empId] || 0) + 1;
    if (!(await confirmar({ titulo: `Enviar ${sel.length} guia${sel.length > 1 ? 's' : ''}?`, texto: Object.entries(porEmp).map(([id, n]) => { const e = emps.find((x) => x.id === id); return `${n} para ${e ? nomeEmp(e) + ' (' + fmtCNPJ(e.cnpj) + ')' : id}`; }).join(' · '), ok: 'Enviar' }))) return;
    b.disabled = true; b.textContent = 'Enviando…';
    const feitas = [];
    for (const L of sel) {
      try {
        const arq = await S.store.cliUpload(caminhoCli(esc, L.empId, L.f.name), L.f);
        const p = { tipo: 'guia', empresa_id: L.empId, titulo: (L.titulo || L.g.titulo).trim(), texto: '', comp: L.comp || L.g.comp || '', venc: L.g.venc, valor: String(L.g.valor), dados: dadosDaLeitura(L.g), arquivo: arq, arquivo_nome: L.f.name };
        const id = await S.store.cliSalvarItem(esc, p);
        feitas.push({ ...p, id, valor: L.g.valor }); L.enviada = true; pushParaCliente(S, { ...p, id }, esc);
      } catch (e) { L.nivel = 'travada'; L.motivo = 'Não enviada: ' + e.message; L.incluir = false; }
    }
    try { sessionStorage.setItem('apura.cli.lote', JSON.stringify({ ids: feitas.map((x) => x.id), em: Date.now() })); } catch { /* */ }
    const falhas = sel.length - feitas.length;
    fechar(); depois?.();
    toast(`${feitas.length} guia${feitas.length === 1 ? '' : 's'} enviada${feitas.length === 1 ? '' : 's'}.${falhas ? ` ${falhas} não ${falhas === 1 ? 'foi' : 'foram'}.` : ''} Dá para desfazer por ${LOTE_MIN} minutos.`);
    if (notificar && feitas.length) avisoLote(S, feitas, esc);
  };
  desenha();
  const fechar = abrirModal('Enviar guias em lote', [h('div', { class: 'cli-lotew' }, zona, fi, lista, pe)], [], true);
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
  for (const v of faltam) await S.store.cliSalvarItem(S.escritorio, { tipo: 'honorario', empresa_id: v.empresa_id, titulo: v.titulo, texto: '', comp, venc: mais1(v.venc), valor: String(v.valor ?? ''), dados: { chave: 'HONOR' }, arquivo: '', arquivo_nome: '' });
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
        await S.store.cliEnviarMsg(atual, t, c, arq?.name || ''); pushMsgCliente(S, atual, t); txt.value = ''; arq = null; bAnexo.textContent = '📎';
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
  const nv = r.novas || {};
  const caixa = (n, t, sub, k, cor) => h('button', { type: 'button', class: 'cli-pend' + (n ? ' ' + cor : ''), onclick: () => irEsc(k) }, h('strong', null, String(n)), h('span', null, h('b', null, t), h('small', null, sub)));
  return h('div', { class: 'cli-pends' },
    caixa((nv.guia || 0) + (nv.honorario || 0), 'Pagas pelo cliente', 'novidade: o cliente marcou como paga', 'cli_guias', 'ok'),
    caixa(r.pedidos || 0, 'Pedidos dos clientes', `${(nv.nota || 0) + (nv.certidao || 0) + (nv.pedido || 0)} novo(s): notas, certidões e outros`, 'cli_pedidos', 'warn'),
    caixa(r.nao_vistas, 'Guias não vistas', 'o cliente ainda não abriu', 'cli_guias', 'warn'),
    caixa(r.vencendo + r.vencidas, 'Vencendo ou vencidas', 'em aberto, até 3 dias', 'cli_guias', r.vencidas ? 'err' : 'warn'),
    caixa(r.respondidas, 'Respostas recebidas', `${r.solicitacoes} pedido${r.solicitacoes === 1 ? '' : 's'} aguardando`, 'cli_solic', 'ok'),
    caixa(r.mensagens, 'Mensagens novas', 'dos clientes', 'cli_msgs', 'ok'));
}

// ------------------------------------------------------------------ cobrar hoje: em aberto, vencendo em até 2 dias (ou vencidas)
export async function cobrarHoje(S) {
  const hoje = hojeISO(); const lim = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  let l = [];
  try { l = (await Promise.all(['guia', 'honorario'].map((t) => S.store.cliItens(S.escritorio, t, null)))).flat(); } catch { return null; }
  l = l.filter((i) => i.status === 'aberto' && i.venc && i.venc <= lim && i.venc >= new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10)).sort((a, b) => String(a.venc).localeCompare(String(b.venc)));
  if (!l.length) return h('p', { class: 'small muted' }, 'Nada vencendo nos próximos 2 dias. Tudo em dia.');
  return h('div', { class: 'cli-cobrar' }, ...l.map((i) => h('div', { class: 'cli-cob' + (!i.visto_em ? ' nv' : '') },
    h('span', null, h('b', null, i.titulo), h('small', { class: 'muted' }, `${i.razao ? nomeEmp(i) + ' · ' : ''}${brl(i.valor)} · ${i.venc < hoje ? 'venceu' : i.venc === hoje ? 'vence hoje' : 'vence'} ${dmy(i.venc)}${!i.visto_em ? ' · o cliente ainda não abriu' : ''}`)),
    h('button', { class: 'btn ghost sm', onclick: () => avisoWhats(S, i, null, S.escritorio, true) }, icon('msg', 14), ' Lembrar'))));
}
