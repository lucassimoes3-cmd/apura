// apura. — consulta de convenções coletivas no Mediador (Ministério do Trabalho)
// "consultar": o usuário pede na tela do DP (com o login dele; só vê e grava o que o acesso ao DP da empresa permite).
// "auto": o agendamento do banco chama de manhã com o segredo; cada CNPJ de sindicato é consultado uma vez por rodada.
// Quando o site do Mediador não responde ou muda, a situação fica "fora do ar" e o apura. avisa na tela.
import { consultarMediador, situacao } from '../../supabase/functions/_fonte/mediador.js';

const SB_URL = 'https://pwtwbhizfgkxmiwzjjgc.supabase.co';
const SB_KEY = 'sb_publishable_4SAkaYM0xdq62QVo8ygfZA_BWSyC4Un';
const ORCAMENTO_MS = 7500; // o Netlify encerra a chamada em ~10 s
const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function rpc(nome, args, auth) {
  const h = { apikey: SB_KEY, 'Content-Type': 'application/json' }; if (auth) h.Authorization = auth;
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: h, body: JSON.stringify(args) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) throw new Error(j?.message || `Banco respondeu ${r.status}.`);
  return j;
}
async function ler(caminho, auth) {
  const r = await fetch(`${SB_URL}/rest/v1/${caminho}`, { headers: { apikey: SB_KEY, Authorization: auth } });
  if (!r.ok) throw new Error(`Banco respondeu ${r.status}.`);
  return r.json();
}

async function consultarUm(cnpj, uf, conhecidos, ms) {
  const r = await consultarMediador(cnpj, { uf, ms });
  if (!r.ok) return { status: 'fora_do_ar', texto: `Não consegui consultar agora: ${r.motivo}. Confira pelo PDF ou tente mais tarde.`, achados: [] };
  const s = situacao(r.registros, conhecidos);
  return { ...s, achados: r.registros.slice(0, 30) };
}

// pedido do usuário: um sindicato, ou todos os da empresa
async function doUsuario(b, auth, t0) {
  const emp = String(b.empresa_id || ''); if (!/^[0-9a-f-]{36}$/i.test(emp)) throw new Error('Empresa inválida.');
  let filtro = `empresa_id=eq.${emp}`;
  if (b.sindicato_id) { if (!/^[0-9a-f-]{36}$/i.test(String(b.sindicato_id))) throw new Error('Sindicato inválido.'); filtro += `&id=eq.${b.sindicato_id}`; }
  const sinds = await ler(`convencoes_sindicatos?select=id,cnpj,uf&${filtro}`, auth);
  if (!sinds.length) throw new Error('Nenhum sindicato cadastrado (ou sem acesso ao DP desta empresa).');
  const convs = await ler(`convencoes?select=sindicato_cnpj,registro&empresa_id=eq.${emp}`, auth);
  const out = [];
  const porCnpj = new Map();
  for (const s of sinds) {
    const resta = ORCAMENTO_MS - (Date.now() - t0);
    if (resta < 2500) { out.push({ id: s.id, pulado: true }); continue; }
    let r = porCnpj.get(s.cnpj);
    if (!r) {
      const conhecidos = convs.filter((c) => c.sindicato_cnpj === s.cnpj && c.registro).map((c) => c.registro);
      r = await consultarUm(s.cnpj, s.uf, conhecidos, Math.min(7000, resta - 800)); porCnpj.set(s.cnpj, r);
    }
    await rpc('apura_conv_resultado', { p_segredo: null, p_id: s.id, p_status: r.status, p_texto: r.texto, p_achados: r.achados }, auth);
    out.push({ id: s.id, status: r.status, texto: r.texto, achados: r.achados });
  }
  return { ok: true, resultado: out };
}

// agendamento: pega a fila, agrupa por CNPJ e consulta enquanto houver tempo
async function automatico(segredo, t0) {
  const fila = await rpc('apura_conv_fila', { p_segredo: segredo, p_qtd: 30 }) || [];
  const grupos = new Map();
  for (const f of fila) { if (!grupos.has(f.cnpj)) grupos.set(f.cnpj, []); grupos.get(f.cnpj).push(f); }
  let feitos = 0; let fora = 0;
  for (const [cnpj, itens] of grupos) {
    const resta = ORCAMENTO_MS - (Date.now() - t0);
    if (resta < 3000) break;
    const r0 = await consultarMediador(cnpj, { uf: itens[0].uf, ms: Math.min(7000, resta - 800) });
    for (const it of itens) {
      const r = r0.ok ? { ...situacao(r0.registros, Array.isArray(it.conhecidos) ? it.conhecidos : []), achados: r0.registros.slice(0, 30) }
        : { status: 'fora_do_ar', texto: `Não consegui consultar hoje: ${r0.motivo}. Confira pelo PDF.`, achados: [] };
      await rpc('apura_conv_resultado', { p_segredo: segredo, p_id: it.id, p_status: r.status, p_texto: r.texto, p_achados: r.achados }, null).catch(() => null);
      feitos++; if (!r0.ok) fora++;
    }
    // site fora do ar: não insiste com os outros CNPJs nesta rodada
    if (!r0.ok) break;
  }
  return { feitos, fora, fila: fila.length };
}

export default async (req) => {
  const t0 = Date.now();
  if (req.method !== 'POST') return resp({ erro: 'Use POST.' }, 405);
  const b = await req.json().catch(() => ({}));
  const segredo = req.headers.get('x-apura-cron');
  const auth = req.headers.get('authorization') || '';
  try {
    if (segredo) return resp({ ok: true, automatico: true, ...(await automatico(segredo, t0)) });
    if (!/^Bearer\s+\S+/.test(auth)) return resp({ erro: 'Sessão expirada: entre de novo no apura.' }, 401);
    if (b.acao === 'consultar') return resp(await doUsuario(b, auth, t0));
    return resp({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) { return resp({ erro: String(e?.message || e) }, 400); }
};
