// apura. — notificações no celular e no computador (Web Push). O celular se inscreve uma vez;
// depois, cada envio passa pela função apura-push, que manda só para quem o banco permitir.
const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const ab64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const pushSuportado = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
export const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushEstado = () => (!pushSuportado() ? (ehIphone() && !instalado() ? 'instalar' : 'sem') : Notification.permission === 'granted' ? 'ligado' : Notification.permission === 'denied' ? 'bloqueado' : 'pedir');

// liga as notificações neste aparelho (precisa de um toque da pessoa)
export async function ativarPush(store, papel = 'cliente') {
  if (!pushSuportado()) throw new Error(ehIphone() && !instalado() ? 'No iPhone, as notificações funcionam com o app instalado na Tela de Início.' : 'Este navegador não recebe notificações.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notificações não permitidas. Libere nos ajustes do celular, em Notificações.');
  // nada fica esperando para sempre: cada etapa tem limite de tempo e devolve o motivo
  const limite = (pr, seg, msg) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), seg * 1000))]);
  const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'));
  await limite(navigator.serviceWorker.ready, 10, 'O celular não terminou de preparar o app. Feche o app, abra de novo pelo ícone e tente outra vez.');
  const r = await limite(store.pushChave(), 15, 'O servidor não respondeu. Confira a internet e tente de novo.');
  if (!r?.publica) throw new Error(r?.erro || 'As notificações ainda não estão ligadas no servidor do escritório.');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    try { sub = await limite(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(r.publica) }), 15, 'O celular não liberou o registro das notificações. Tente de novo.'); }
    catch (e) { throw new Error(/liberou/.test(e.message) ? e.message : 'O celular não aceitou o registro das notificações. Feche o app, abra de novo pelo ícone e tente outra vez.'); }
  }
  await limite(store.pushSalvar(sub.endpoint, ab64(sub.getKey('p256dh')), ab64(sub.getKey('auth')), papel), 15, 'O servidor não respondeu. Tente de novo.');
  return true;
}
// manda a notificação sem travar a tela (se falhar, o resto segue normal)
export function notificar(store, msg) { try { store?.pushEnviar?.(msg)?.catch?.(() => {}); } catch { /* sem notificação */ } }

// ---------------------------------------------------------------- textos das notificações (curtos e profissionais)
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dm = (d) => (d ? String(d).slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '');
const ABRE = { holerite: 'holerites', processo: 'processos', guia: 'pagar', honorario: 'pagar', parcelamento: 'pagar', comunicado: 'comunicados', solicitacao: 'enviar', recebido: 'recebidos', arquivo: 'recebidos', certidao: 'certidoes', nota: 'notas', pedido: 'pedidos' };
// escritório → cliente (item novo ou pedido concluído)
export function pushParaCliente(S, it, esc = S.escritorio, concluido = false) {
  const nomeEsc = (S.escritorios || []).find((x) => x.id === esc)?.nome || 'Seu escritório';
  const v = it.valor != null && it.valor !== '' ? ` · ${brl(it.valor)}` : '';
  const corpo = concluido
    ? { nota: `Sua nota fiscal está pronta: ${it.titulo}`, certidao: `Sua certidão está disponível: ${it.titulo}`, pedido: `Seu pedido foi concluído: ${it.titulo}` }[it.tipo] || `Atualização: ${it.titulo}`
    : { holerite: `Holerite disponível: ${it.titulo}`, processo: `Seu processo andou: ${it.titulo}`, guia: `Nova guia disponível: ${it.titulo}${v}${it.venc ? ' · vence ' + dm(it.venc) : ''}`, honorario: `Honorário disponível${v}${it.venc ? ' · vence ' + dm(it.venc) : ''}`, comunicado: it.titulo, solicitacao: `O escritório pediu: ${it.titulo}${it.venc ? ' · até ' + dm(it.venc) : ''}`, recebido: `Novo documento: ${it.titulo}`, arquivo: `Documento guardado: ${it.titulo}`, certidao: `Certidão disponível: ${it.titulo}`, parcelamento: `Parcelamento: ${it.titulo}` }[it.tipo] || it.titulo;
  const ehCom = it.tipo === 'comunicado';
  notificar(S.store, { emp: ehCom ? null : it.empresa_id, esc: ehCom ? esc : null, destino: ehCom && it.destino?.length ? it.destino : null, titulo: nomeEsc, corpo, url: `/cliente?abrir=${ABRE[it.tipo] || ''}`, tag: `${it.tipo}-${it.id || ''}` });
}
// cliente → escritório (o contador recebe no celular e no computador)
export function pushParaEscritorio(store, empId, empNome, corpo, abrir = 'pedidos') {
  notificar(store, { emp: empId, titulo: empNome || 'Área do Cliente', corpo, url: '/cliente', urlContador: `/contador?abrir=${abrir}&emp=${empId}`, tag: `esc-${empId}-${abrir}` });
}
// mensagem do escritório no chat
export function pushMsgCliente(S, empId, texto, esc = S.escritorio) {
  const nomeEsc = (S.escritorios || []).find((x) => x.id === esc)?.nome || 'Seu escritório';
  notificar(S.store, { emp: empId, titulo: nomeEsc, corpo: texto ? `Nova mensagem: ${String(texto).slice(0, 120)}` : 'Você recebeu um arquivo do escritório.', url: '/cliente?abrir=mensagens', tag: `msg-${empId}` });
}
