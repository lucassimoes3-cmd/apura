// apura. — Edge Function "apura-lembrete": lembrete de guia não paga no celular do cliente.
// Quem chama é o próprio banco, todo dia às 9h (pg_cron, criado pelo schema_v27.sql), mandando um segredo
// que só o banco guarda (tabela push_cron). Por isso esta função é publicada com "Verify JWT" DESLIGADO.
// Avisa: guias e honorários em aberto que vencem amanhã e os que vencem hoje (um aviso por guia por dia).
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const resp = (o: unknown, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL') || '';
const CHAVE_SERVIDOR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const brl = (v: unknown) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const diaSP = (mais = 0) => new Date(Date.now() - 3 * 3600e3 + mais * 864e5).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
    if (!CHAVE_SERVIDOR) return resp({ erro: 'Sem a chave do servidor (publique de novo a função).' }, 500);
    const b = await req.json().catch(() => ({}));
    const adm = createClient(URL_SB, CHAVE_SERVIDOR, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: cr } = await adm.from('push_cron').select('segredo').eq('id', 1).maybeSingle();
    if (!cr?.segredo || typeof b.segredo !== 'string' || b.segredo !== cr.segredo) return resp({ erro: 'Não autorizado.' }, 401);
    const { data: k } = await adm.from('push_chaves').select('publica, privada').eq('id', 1).maybeSingle();
    if (!k?.publica) return resp({ ok: true, enviadas: 0, aviso: 'As notificações ainda não foram ativadas por ninguém.' });
    webpush.setVapidDetails('mailto:contato@apuraweb.com.br', k.publica, k.privada);

    const hoje = diaSP(0); const amanha = diaSP(1);
    const { data: guias } = await adm.from('cliente_itens').select('id, escritorio_id, empresa_id, titulo, venc, valor')
      .in('tipo', ['guia', 'honorario']).eq('status', 'aberto').in('venc', [hoje, amanha]);
    let enviadas = 0;
    for (const g of guias || []) {
      // um aviso por guia por dia
      const { error: dup } = await adm.from('push_lembretes').insert({ item_id: g.id, dia: hoje });
      if (dup) continue;
      // só os clientes desta empresa (o mesmo cuidado de sempre: nunca a guia de uma empresa para outra)
      const { data: acs } = await adm.from('cliente_acessos').select('user_id').eq('escritorio_id', g.escritorio_id).eq('ativo', true).contains('empresas', [g.empresa_id]).not('user_id', 'is', null);
      const users = [...new Set((acs || []).map((a) => a.user_id))];
      if (!users.length) continue;
      const { data: subs } = await adm.from('push_inscricoes').select('endpoint, p256dh, auth').in('user_id', users).eq('papel', 'cliente');
      const quando = g.venc === hoje ? 'vence hoje' : 'vence amanhã';
      const carga = JSON.stringify({ titulo: `Guia ${quando}`, corpo: `${String(g.titulo).slice(0, 80)}${g.valor != null ? ' · ' + brl(g.valor) : ''}. Se já pagou, marque como paga no app.`, url: `/cliente?abrir=pagar&emp=${g.empresa_id}` });
      for (const s of subs || []) {
        try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 43200, urgency: 'normal' }); enviadas++; }
        catch (e) { const st = (e as { statusCode?: number })?.statusCode; if (st === 404 || st === 410) await adm.from('push_inscricoes').delete().eq('endpoint', s.endpoint); }
      }
    }
    return resp({ ok: true, enviadas });
  } catch (e) {
    return resp({ erro: 'Falha no lembrete: ' + ((e as Error)?.message || e) }, 500);
  }
});
