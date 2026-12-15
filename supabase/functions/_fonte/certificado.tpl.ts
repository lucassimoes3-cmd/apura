// apura. — Edge Function "apura-certificado": recebe o .pfx e a senha UMA vez, confere e guarda criptografado.
// O navegador nunca recebe o certificado de volta. Montado a partir de supabase/functions/_fonte.
import forge from 'npm:node-forge@1.3.1';
import { createClient } from 'npm:@supabase/supabase-js@2';
// @@BASE@@

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization') || '';
    const sb = cliente(auth);
    const { data: u } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    if (!u?.user) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
    const b = await req.json();
    if (b.acao === 'remover') { const { error } = await sb.rpc('apura_cert_remover', { p_empresa: b.empresa_id }); if (error) throw new Error(error.message); return resp({ ok: true }); }
    const { data: emp, error: e1 } = await sb.from('empresas').select('id,cnpj').eq('id', b.empresa_id).single();
    if (e1 || !emp) return resp({ erro: 'Empresa não encontrada ou sem acesso.' }, 404);
    const info = lerPfx(b.pfx_b64, b.senha);
    if (info.cnpj && info.cnpj.slice(0, 8) !== String(emp.cnpj).slice(0, 8)) return resp({ erro: `Este certificado é do CNPJ ${fmtCnpj(info.cnpj)}, de outra empresa.` }, 400);
    if (new Date(info.validade + 'T23:59:59') < new Date()) return resp({ erro: `Este certificado venceu em ${info.validade.split('-').reverse().join('/')}.` }, 400);
    const dado = await cifrar(JSON.stringify({ pfx: b.pfx_b64, senha: b.senha }));
    const meta = { titular: info.titular, cnpj: info.cnpj, validade: info.validade };
    const { error } = await sb.rpc('apura_cert_salvar', { p_empresa: emp.id, p_meta: meta, p_dado: dado });
    if (error) throw new Error(error.message);
    return resp({ ok: true, ...meta });
  } catch (e) { return resp({ erro: e?.message || String(e) }, 400); }
});
