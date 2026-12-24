// apura. — Edge Function "apura-convite": o escritório convida o cliente pelo próprio apura.
// Quem pede precisa poder convidar este acesso (o banco confere com o login dele, em apura_cliente_convite_dados).
// A chave secreta do projeto NÃO fica no site nem no GitHub: o Supabase entrega sozinho para esta função
// (variável SUPABASE_SERVICE_ROLE_KEY), e ela nunca sai do servidor nem volta na resposta.
//   modo "link":  gera o link do convite para mandar pelo WhatsApp (nenhum e-mail sai)
//   modo "email": o Supabase manda o e-mail de convite
// Cliente que já tem login: o link (ou o e-mail) é o de criar uma nova senha.
// 1.28.0 — usuários do apura. (só o Mestre): acao "usuarios" (lista), "convidar" (e-mail ou link), "bloquear" e "desbloquear".
// 1.28.1 — acao "excluir": só apaga quem não tem nenhum dado no apura. (empresas, apurações, escritório...); quem tem dados, só bloqueia.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL') || '';
const CHAVE_PUB = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const CHAVE_SERVIDOR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
// só estes endereços podem receber o cliente depois do convite
const ORIGENS = [/^https:\/\/(www\.)?apuraweb\.com\.br$/, /^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.netlify\.app$/, /^https:\/\/[a-z0-9-]+\.netlify\.app$/, /^http:\/\/localhost(:\d+)?$/];
const jaExiste = (m: string) => /already|registered|exists/i.test(m || '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return resp({ erro: 'Entre no apura. para convidar.' }, 401);
    if (!CHAVE_SERVIDOR) return resp({ erro: 'A função do convite está sem a chave do servidor (o Supabase coloca sozinho: publique de novo a função).' }, 500);
    const b = await req.json().catch(() => ({}));
    if (['usuarios', 'convidar', 'bloquear', 'desbloquear', 'excluir'].includes(b.acao)) return await usuarios(auth, b);
    const aid = String(b.acesso_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(aid)) return resp({ erro: 'Acesso inválido.' }, 400);
    const modo = b.modo === 'email' ? 'email' : 'link';
    const origem = ORIGENS.some((r) => r.test(String(b.origem || ''))) ? String(b.origem) : 'https://apuraweb.com.br';

    // 1) com o login de quem pediu: ele pode convidar este acesso? (o banco responde ou recusa)
    const eu = createClient(URL_SB, CHAVE_PUB, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: d, error: e1 } = await eu.rpc('apura_cliente_convite_dados', { aid });
    if (e1 || !d?.email) return resp({ erro: e1?.message || 'Sem permissão para convidar este cliente.' }, 403);
    const pagina = `${origem}/cliente${d.endereco ? '/' + d.endereco : ''}`;

    // 2) com a chave do servidor (só aqui dentro): cria o convite
    const adm = createClient(URL_SB, CHAVE_SERVIDOR, { auth: { persistSession: false, autoRefreshToken: false } });
    if (modo === 'email') {
      const { error } = await adm.auth.admin.inviteUserByEmail(d.email, { redirectTo: pagina, data: { nome: d.nome } });
      if (!error) return resp({ ok: true, modo, tipo: 'convite' });
      if (!jaExiste(error.message)) return resp({ erro: 'O Supabase não enviou o e-mail: ' + error.message }, 400);
      const { error: e2 } = await eu.auth.resetPasswordForEmail(d.email, { redirectTo: pagina });
      if (e2) return resp({ erro: 'O Supabase não enviou o e-mail: ' + e2.message }, 400);
      return resp({ ok: true, modo, tipo: 'senha' });
    }
    // link: o cliente abre a página do escritório e só então o convite é usado (a prévia do WhatsApp não gasta o link)
    let tipo = 'invite';
    let { data: g, error } = await adm.auth.admin.generateLink({ type: 'invite', email: d.email, options: { redirectTo: pagina, data: { nome: d.nome } } });
    if (error && jaExiste(error.message)) { tipo = 'recovery'; ({ data: g, error } = await adm.auth.admin.generateLink({ type: 'recovery', email: d.email, options: { redirectTo: pagina } })); }
    if (error || !g?.properties?.hashed_token) return resp({ erro: 'Não consegui gerar o convite: ' + (error?.message || 'sem resposta') }, 400);
    // link curto (apuraweb.com.br/c/XXXXXXXX): guarda o convite e devolve só o código
    const t = tipo === 'invite' ? 'c' : 's';
    let link = `${pagina}?convite=${encodeURIComponent(g.properties.hashed_token)}&t=${t}`;
    const ALF = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let aviso = '';
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      const r = crypto.getRandomValues(new Uint8Array(8)); const codigo = Array.from(r, (x) => ALF[x % ALF.length]).join('');
      const { error: e3 } = await adm.from('cliente_convites').insert({ codigo, token_hash: g.properties.hashed_token, tipo: t, endereco: d.endereco || '' });
      if (!e3) { link = `${origem}/c/${codigo}`; break; }
      if (!/duplicate|unique/i.test(e3.message || '')) { aviso = /cliente_convites|relation|does not exist|schema cache/i.test(e3.message || '') ? 'Link comprido: falta rodar o schema_v24.sql no Supabase.' : 'Link comprido: ' + e3.message; break; }
    }
    return resp({ ok: true, modo, tipo: tipo === 'invite' ? 'convite' : 'senha', link, aviso, email: d.email, nome: d.nome, escritorio: d.escritorio });
  } catch (e) {
    return resp({ erro: 'Falha no convite: ' + ((e as Error)?.message || e) }, 500);
  }
});

// ------------------------------------------------------------------ usuários do apura. (só o Mestre)
async function usuarios(auth: string, b: Record<string, unknown>) {
  const eu = createClient(URL_SB, CHAVE_PUB, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: admin, error: e0 } = await eu.rpc('apura_is_admin');
  if (e0 || admin !== true) return resp({ erro: 'Só o usuário Mestre pode administrar os usuários.' }, 403);
  const { data: quem } = await eu.auth.getUser();
  const adm = createClient(URL_SB, CHAVE_SERVIDOR, { auth: { persistSession: false, autoRefreshToken: false } });
  const origem = ORIGENS.some((r) => r.test(String(b.origem || ''))) ? String(b.origem) : 'https://apuraweb.com.br';
  if (b.acao === 'usuarios') {
    const todos: Record<string, unknown>[] = [];
    for (let pag = 1; pag <= 20; pag++) { const { data, error } = await adm.auth.admin.listUsers({ page: pag, perPage: 200 }); if (error) return resp({ erro: error.message }, 400); todos.push(...(data?.users || [])); if ((data?.users || []).length < 200) break; }
    // clientes da Área do Cliente ficam de fora: aqui são só os usuários do apura.
    const { data: cli } = await adm.from('cliente_acessos').select('user_id, email');
    const ehCli = new Set((cli || []).map((c) => c.user_id).filter(Boolean)); const emCli = new Set((cli || []).map((c) => String(c.email || '').toLowerCase()));
    const { data: perfis } = await adm.from('perfis').select('id, nome');
    const nomes = Object.fromEntries((perfis || []).map((p) => [p.id, p.nome]));
    const lista = todos.filter((u: any) => !ehCli.has(u.id) && !emCli.has(String(u.email || '').toLowerCase())).map((u: any) => ({
      id: u.id, email: u.email, nome: nomes[u.id] || u.user_metadata?.nome || '', criado_em: u.created_at, ultimo_acesso: u.last_sign_in_at || null,
      pendente: !u.last_sign_in_at && !u.email_confirmed_at, bloqueado: !!(u.banned_until && new Date(u.banned_until) > new Date()), eu: u.id === quem?.user?.id }));
    return resp({ ok: true, usuarios: lista });
  }
  if (b.acao === 'bloquear' || b.acao === 'desbloquear') {
    const id = String(b.id || ''); if (!/^[0-9a-f-]{36}$/i.test(id)) return resp({ erro: 'Usuário inválido.' }, 400);
    if (id === quem?.user?.id) return resp({ erro: 'Você não pode bloquear o seu próprio acesso.' }, 400);
    const { error } = await adm.auth.admin.updateUserById(id, { ban_duration: b.acao === 'bloquear' ? '876000h' : 'none' } as any);
    if (error) return resp({ erro: error.message }, 400);
    return resp({ ok: true });
  }
  if (b.acao === 'excluir') {
    const id = String(b.id || ''); if (!/^[0-9a-f-]{36}$/i.test(id)) return resp({ erro: 'Usuário inválido.' }, 400);
    if (id === quem?.user?.id) return resp({ erro: 'Você não pode excluir o seu próprio acesso.' }, 400);
    // tabelas que seriam apagadas junto com o usuário: se houver qualquer linha, não exclui (use Bloquear)
    const DADOS: [string, string][] = [['admins', 'user_id'], ['empresas', 'owner'], ['escritorios', 'owner'], ['apuracoes', 'owner'], ['guias', 'owner'], ['historico', 'owner'],
      ['notas_transferidas', 'owner'], ['produtos_aprendidos', 'owner'], ['precos', 'owner'], ['avulsos', 'owner'], ['regimes', 'owner'], ['atividades', 'owner'],
      ['atividades_feitas', 'owner'], ['preenchimentos', 'owner'], ['auditorias', 'owner'], ['chamados', 'owner'], ['empresa_membros', 'user_id'], ['escritorio_membros', 'user_id'], ['escritorio_acessos', 'user_id']];
    for (const [tab, col] of DADOS) {
      const { count, error } = await adm.from(tab).select('*', { count: 'exact', head: true }).eq(col, id);
      if (error) { if (/does not exist|schema cache|relation/i.test(error.message || '')) continue; return resp({ erro: 'Não consegui conferir os dados do usuário: ' + error.message }, 400); }
      if ((count || 0) > 0) return resp({ erro: tab === 'admins' ? 'Este usuário é Mestre e não pode ser excluído.' : 'Este usuário já tem dados no apura. (empresas, apurações ou escritório). Para não apagar nada por engano, ele não pode ser excluído: use Bloquear.', temDados: true }, 400);
    }
    const { error } = await adm.auth.admin.deleteUser(id);
    if (error) return resp({ erro: 'O Supabase não excluiu: ' + error.message }, 400);
    return resp({ ok: true });
  }
  // convidar: por e-mail (o Supabase manda) ou por link curto para o WhatsApp
  const email = String(b.email || '').trim().toLowerCase(); const nome = String(b.nome || '').trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resp({ erro: 'E-mail inválido.' }, 400);
  if (b.modo === 'email') {
    const { error } = await adm.auth.admin.inviteUserByEmail(email, { redirectTo: origem + '/', data: { nome } });
    if (!error) return resp({ ok: true, modo: 'email', tipo: 'convite' });
    if (!jaExiste(error.message)) return resp({ erro: 'O Supabase não enviou o e-mail: ' + error.message }, 400);
    const { error: e2 } = await eu.auth.resetPasswordForEmail(email, { redirectTo: origem + '/' });
    if (e2) return resp({ erro: 'O Supabase não enviou o e-mail: ' + e2.message }, 400);
    return resp({ ok: true, modo: 'email', tipo: 'senha' });
  }
  let tipo = 'invite';
  let { data: g, error } = await adm.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: origem + '/', data: { nome } } });
  if (error && jaExiste(error.message)) { tipo = 'recovery'; ({ data: g, error } = await adm.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: origem + '/' } })); }
  if (error || !g?.properties?.hashed_token) return resp({ erro: 'Não consegui gerar o convite: ' + (error?.message || 'sem resposta') }, 400);
  const t = tipo === 'invite' ? 'c' : 's';
  const ALF = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const r = crypto.getRandomValues(new Uint8Array(8)); const codigo = Array.from(r, (x) => ALF[x % ALF.length]).join('');
    // endereço "@apura": o link curto abre o apura. (e não a Área do Cliente)
    const { error: e3 } = await adm.from('cliente_convites').insert({ codigo, token_hash: g.properties.hashed_token, tipo: t, endereco: '@apura' });
    if (!e3) return resp({ ok: true, modo: 'link', tipo: tipo === 'invite' ? 'convite' : 'senha', link: `${origem}/c/${codigo}`, email, nome });
    if (!/duplicate|unique/i.test(e3.message || '')) break;
  }
  return resp({ ok: true, modo: 'link', tipo: tipo === 'invite' ? 'convite' : 'senha', link: `${origem}/?convite=${encodeURIComponent(g.properties.hashed_token)}&t=${t}`, email, nome });
}
