// ---- comum às funções do apura. (CORS, resposta, cofre do certificado, leitura do .pfx)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-apura-cron, x-region', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { ...CORS, 'Content-Type': 'application/json' } });
const URL_SB = Deno.env.get('SUPABASE_URL');
const CHAVE_PUB = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || '@@CHAVE_PUBLICA@@';
const cliente = (auth) => createClient(URL_SB, CHAVE_PUB, { global: { headers: auth ? { Authorization: auth } : {} }, auth: { persistSession: false, autoRefreshToken: false } });
const fmtCnpj = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const deb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// cofre: AES-GCM com a chave guardada em Edge Functions › Secrets (APURA_CERT_KEY)
async function chaveCofre() {
  const seg = Deno.env.get('APURA_CERT_KEY');
  if (!seg || seg.length < 16) throw new Error('Falta configurar o segredo APURA_CERT_KEY no Supabase (Edge Functions › Secrets).');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seg));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function cifrar(texto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveCofre(), new TextEncoder().encode(texto)));
  const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return b64(out);
}
async function decifrar(dado) {
  const u = deb64(dado);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, await chaveCofre(), u.subarray(12)));
}
// .pfx → chave, certificado, titular, CNPJ e validade
function lerPfx(pfxB64, senha) {
  let p12;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(pfxB64)), String(senha || '')); }
  catch (e) { throw new Error(/MAC|password|senha/i.test(String(e?.message)) ? 'Senha do certificado incorreta.' : 'Não foi possível abrir o certificado (' + (e?.message || e) + ').'); }
  const O = forge.pki.oids;
  const kb = (p12.getBags({ bagType: O.pkcs8ShroudedKeyBag })[O.pkcs8ShroudedKeyBag] || [])[0] || (p12.getBags({ bagType: O.keyBag })[O.keyBag] || [])[0];
  const certs = (p12.getBags({ bagType: O.certBag })[O.certBag] || []).map((b) => b.cert).filter(Boolean);
  if (!kb?.key || !certs.length) throw new Error('O arquivo não contém a chave e o certificado (use o .pfx do certificado A1).');
  const key = kb.key;
  const cert = certs.find((c) => c.publicKey?.n && c.publicKey.n.equals(key.n)) || certs[0];
  const cn = cert.subject.getField('CN')?.value || '';
  const cnpj = (cn.match(/(\d{14})/) || [])[1] || '';
  return { key, cert, chain: certs.filter((c) => c !== cert), titular: cn.split(':')[0].trim(), cnpj, validade: cert.validity.notAfter.toISOString().slice(0, 10) };
}
