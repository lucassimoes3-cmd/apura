// apura. — Edge Function "apura-push": notificações no celular (cliente e contador), mesmo com o app fechado.
// As chaves das notificações (VAPID) são criadas aqui na primeira vez e guardadas no banco (tabela push_chaves),
// que só o servidor lê. Ninguém copia nem digita chave nenhuma.
//   acao "chave":  devolve a chave pública (o celular precisa dela para se inscrever)
//   acao "enviar": manda a notificação para quem o banco disser (apura_push_destinos, com o login de quem pediu)
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o: unknown, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL') || '';
const CHAVE_PUB = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const CHAVE_SERVIDOR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const limpa = (t: unknown, n: number) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function chaves(adm: ReturnType<typeof createClient>) {
  const { data } = await adm.from('push_chaves').select('publica, privada').eq('id', 1).maybeSingle();
  if (data?.publica) return data;
  const k = webpush.generateVAPIDKeys();
  const { error } = await adm.from('push_chaves').insert({ id: 1, publica: k.publicKey, privada: k.privateKey });
  if (error) { const { data: d2 } = await adm.from('push_chaves').select('publica, privada').eq('id', 1).maybeSingle(); if (d2?.publica) return d2; throw new Error(error.message); }
  return { publica: k.publicKey, privada: k.privateKey };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return resp({ erro: 'Entre no app para usar as notificações.' }, 401);
    if (!CHAVE_SERVIDOR) return resp({ erro: 'A função das notificações está sem a chave do servidor (publique de novo a função).' }, 500);
    const b = await req.json().catch(() => ({}));
    const adm = createClient(URL_SB, CHAVE_SERVIDOR, { auth: { persistSession: false, autoRefreshToken: false } });
    const k = await chaves(adm);
    if (b.acao === 'chave') return resp({ ok: true, publica: k.publica });

    // quem recebe: o banco decide, com o login de quem pediu
    const eu = createClient(URL_SB, CHAVE_PUB, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const uuid = (x: unknown) => (/^[0-9a-f-]{36}$/i.test(String(x || '')) ? String(x) : null);
    const destino = Array.isArray(b.destino) ? b.destino.map(uuid).filter(Boolean) : null;
    const { data: lista, error } = await eu.rpc('apura_push_destinos', { p_emp: uuid(b.emp), p_esc: uuid(b.esc), p_destino: destino && destino.length ? destino : null });
    if (error) return resp({ erro: error.message }, 403);
    webpush.setVapidDetails('mailto:contato@apuraweb.com.br', k.publica, k.privada);
    const urlOk = (u: string) => (/^\/[\w\-/?=&.%]*$/.test(u) ? u : '/');
    let enviadas = 0;
    for (const s of (lista || []) as { endpoint: string; p256dh: string; auth: string; papel: string }[]) {
      const carga = JSON.stringify({ titulo: limpa(s.papel === 'contador' ? (b.tituloContador || b.titulo) : b.titulo, 80), corpo: limpa(b.corpo, 180), url: urlOk(String(s.papel === 'contador' ? (b.urlContador || '/contador') : (b.url || '/cliente'))), tag: limpa(b.tag, 60) });
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 86400, urgency: 'normal' }); enviadas++; }
      catch (e) { const st = (e as { statusCode?: number })?.statusCode; if (st === 404 || st === 410) await adm.from('push_inscricoes').delete().eq('endpoint', s.endpoint); }
    }
    return resp({ ok: true, enviadas });
  } catch (e) {
    return resp({ erro: 'Falha na notificação: ' + ((e as Error)?.message || e) }, 500);
  }
});
