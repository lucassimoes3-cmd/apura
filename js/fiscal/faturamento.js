// apura. — faturamento da empresa (app do cliente e escritório): mês a mês, 12 meses, régua do Simples e do MEI.
// Cada mês usa, nesta ordem: a receita da apuração do Simples já fechada pelo escritório; a soma das NFS-e emitidas;
// o histórico informado no módulo do Simples. É uma estimativa: o valor oficial é o do DAS.
import { ANEXOS, aliquotaDe } from './simples.js';

export const LIMITE_MEI = 81000;
export const LIMITE_SIMPLES = 4800000;
export const SUBLIMITE = 3600000;
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
export const compDe = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const somaMes = (comp, n) => { const [a, m] = comp.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return compDe(d); };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (comp, curto = false) => { const [a, m] = comp.split('-').map(Number); const n = MESES[m - 1] || ''; return curto ? `${n.slice(0, 3)}/${String(a).slice(2)}` : `${n} de ${a}`; };

/** valor de cada mês e de onde veio */
export function valorDoMes(dados, comp) {
  const ap = dados?.apurado?.[comp]; if (typeof ap === 'number') return { valor: r2(ap), fonte: 'apurado', notas: dados?.nfse?.[comp]?.notas || 0 };
  const nf = dados?.nfse?.[comp]; if (nf && Number(nf.total) > 0) return { valor: r2(nf.total), fonte: 'notas', notas: nf.notas || 0 };
  const hi = dados?.historico?.[comp]; if (hi !== undefined && hi !== null && hi !== '') return { valor: r2(hi), fonte: 'informado', notas: 0 };
  return { valor: 0, fonte: 'vazio', notas: 0 };
}

/** resumo para a tela: mês atual, 12 meses, ano, faixa do Simples ou régua do MEI e os alertas */
export function resumoFaturamento(dados, hoje = new Date()) {
  const comp = compDe(hoje);
  const regime = String(dados?.regime || '');
  const mei = /mei/i.test(regime);
  const anexo = String(dados?.anexo || 'III').replace('*', '') in ANEXOS ? String(dados?.anexo || 'III').replace('*', '') : 'III';
  const inicio = String(dados?.inicio || '').slice(0, 7);
  const meses = []; for (let i = 11; i >= 0; i--) { const c = somaMes(comp, -i); meses.push({ comp: c, ...valorDoMes(dados, c), antes: inicio && c < inicio }); }
  const mes = meses[meses.length - 1];
  // RBT12 do mês atual: os 12 meses anteriores (o mês atual não entra)
  let rbt12 = 0; let mesesValidos = 0; for (let i = 1; i <= 12; i++) { const c = somaMes(comp, -i); if (inicio && c < inicio) continue; mesesValidos++; rbt12 += valorDoMes(dados, c).valor; }
  const proporcional = inicio && mesesValidos < 12;
  if (proporcional) rbt12 = mesesValidos ? rbt12 / mesesValidos * 12 : mes.valor * 12;
  rbt12 = r2(rbt12);
  // os 12 meses que valerão no mês que vem (incluem o atual)
  const prox12 = r2(meses.reduce((s, m) => s + (m.antes ? 0 : m.valor), 0));
  const ano = r2(meses.filter((m) => m.comp.slice(0, 4) === comp.slice(0, 4)).reduce((s, m) => s + m.valor, 0));
  const ano4 = comp.slice(0, 4); const anoN = Number(ano4);
  const alertas = [];
  let simples = null; let reguaMei = null;
  if (mei) {
    // limite do MEI: R$ 81 mil no ano (proporcional a R$ 6.750 por mês no ano da abertura)
    const mesesAno = inicio && inicio.slice(0, 4) === ano4 ? 13 - Number(inicio.slice(5, 7)) : 12;
    const limite = mesesAno < 12 ? 6750 * mesesAno : LIMITE_MEI;
    reguaMei = { limite, usado: ano, falta: r2(Math.max(0, limite - ano)), pct: Math.min(1.25, ano / limite), excesso20: r2(limite * 1.2) };
    if (ano > limite * 1.2) alertas.push({ nivel: 'alto', texto: `O faturamento do ano passou 20% do limite do MEI. O desenquadramento é retroativo a janeiro: fale com o escritório agora.` });
    else if (ano > limite) alertas.push({ nivel: 'alto', texto: `O faturamento do ano passou o limite do MEI (${brl(limite)}). Até 20% acima, a empresa sai do MEI a partir de janeiro do ano que vem: fale com o escritório.` });
    else if (ano > limite * 0.8) alertas.push({ nivel: 'medio', texto: `Atenção: faltam ${brl(limite - ano)} para o limite do MEI neste ano.` });
  } else {
    const agora = aliquotaDe(anexo, rbt12 || mes.valor * 12, anoN);
    const depois = aliquotaDe(anexo, prox12, anoN);
    const fx = ANEXOS[anexo].faixas; const ini = agora.faixa > 1 ? fx[agora.faixa - 2][0] : 0;
    simples = { anexo, nomeAnexo: ANEXOS[anexo].nome, rbt12, prox12, faixa: agora.faixa, teto: agora.teto, inicioFaixa: ini, efetiva: r2(agora.efetiva * 100), efetivaProx: r2(depois.efetiva * 100), faixaProx: depois.faixa,
      falta: r2(Math.max(0, agora.teto - prox12)), pct: agora.teto > ini ? Math.min(1, Math.max(0, (prox12 - ini) / (agora.teto - ini))) : 0, proporcional: !!proporcional };
    if (prox12 > LIMITE_SIMPLES) alertas.push({ nivel: 'alto', texto: `Os últimos 12 meses passaram de R$ 4,8 milhões, o limite do Simples Nacional: fale com o escritório.` });
    else if (prox12 > SUBLIMITE && rbt12 <= SUBLIMITE) alertas.push({ nivel: 'alto', texto: `Os últimos 12 meses passaram do sublimite de R$ 3,6 milhões: o ISS e o ICMS passam a ser pagos fora do DAS. Fale com o escritório.` });
    if (depois.faixa > agora.faixa) alertas.push({ nivel: 'medio', texto: `No mês que vem a empresa muda para a ${depois.faixa}ª faixa do Simples: a alíquota efetiva estimada vai de ${pct(agora.efetiva * 100)} para ${pct(depois.efetiva * 100)}.` });
    else if (simples.falta > 0 && simples.falta < agora.teto * 0.1) alertas.push({ nivel: 'baixo', texto: `Faltam ${brl(simples.falta)} nos 12 meses para a empresa mudar de faixa no Simples (a alíquota sobe).` });
  }
  return { comp, mes, meses, rbt12, prox12, ano, mei, simples, reguaMei, alertas };
}
export const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';

// ------------------------------------------------------------ XML de NFS-e (notas antigas enviadas pelo escritório)
const tag = (x, n) => { const m = String(x).match(new RegExp(`<(?:\\w+:)?${n}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${n}>`)); return m ? m[1] : ''; };
const txt = (s) => String(s || '').replace(/<[^>]+>/g, '').trim();
const ent = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
/** lê uma NFS-e do padrão nacional (o arquivo XML da nota) */
export function lerNfseXml(x) {
  if (!/<(?:\w+:)?infNFSe\b/.test(x)) return null;
  const inf = tag(x, 'infNFSe'); const dps = tag(inf, 'infDPS') || inf;
  const chave = (String(x).match(/Id="NFS([0-9A-Za-z]{50})"/) || [])[1] || '';
  const prest = txt(tag(tag(dps, 'prest'), 'CNPJ')) || txt(tag(tag(dps, 'prest'), 'CPF')) || txt(tag(tag(inf, 'emit'), 'CNPJ'));
  const toma = tag(dps, 'toma');
  const dh = txt(tag(dps, 'dhEmi')) || txt(tag(inf, 'dhProc'));
  const comp = txt(tag(dps, 'dCompet')) || dh;
  const valor = Number(txt(tag(tag(dps, 'vServPrest'), 'vServ')) || txt(tag(inf, 'vLiq')) || 0);
  return { chave, numero: txt(tag(inf, 'nNFSe')), prest: prest.replace(/\D/g, ''), emissao: dh.slice(0, 10), competencia: comp.slice(0, 7),
    tomador_doc: (txt(tag(toma, 'CNPJ')) || txt(tag(toma, 'CPF'))).replace(/\D/g, ''), tomador_nome: ent(txt(tag(toma, 'xNome'))), valor, situacao: 'ok' };
}
export async function gzipB64(texto) {
  const buf = new Uint8Array(await new Response(new Blob([texto]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode.apply(null, buf.subarray(i, i + 8192)); return btoa(s);
}
export async function gunzipB64(b64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
}
