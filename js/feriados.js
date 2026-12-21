// apura. — feriados (nacionais, estaduais e municipais) e o alvará/taxa de funcionamento anual de cada município.
// Nacionais: lei federal (as datas móveis saem da Páscoa). Estaduais e municipais: base inicial do apura.,
// sempre com o aviso "confira" — o escritório pode ajustar o alvará no cadastro da empresa.

const sem = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const p2 = (n) => String(n).padStart(2, '0');
// Páscoa (algoritmo de Meeus)
function pascoa(Y) {
  const a = Y % 19, b = Math.floor(Y / 100), c = Y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(Date.UTC(Y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1));
}
const mais = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

const NACIONAIS = [['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'], ['09-07', 'Independência do Brasil'], ['10-12', 'Nossa Senhora Aparecida'],
  ['11-02', 'Finados'], ['11-15', 'Proclamação da República'], ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra'], ['12-25', 'Natal']];
export const ESTADUAIS = {
  AC: [['06-15', 'Aniversário do Acre'], ['08-06', 'Início da Revolução Acreana']], AL: [['06-24', 'São João'], ['06-29', 'São Pedro'], ['09-16', 'Emancipação de Alagoas']],
  AM: [['09-05', 'Elevação do Amazonas a província']], AP: [['09-13', 'Criação do Território do Amapá']], BA: [['07-02', 'Independência da Bahia']],
  CE: [['03-25', 'Data Magna do Ceará']], MA: [['07-28', 'Adesão do Maranhão à Independência']], MS: [['10-11', 'Criação do Estado']], PA: [['08-15', 'Adesão do Pará à Independência']],
  PB: [['08-05', 'Fundação do Estado da Paraíba']], PE: [['03-06', 'Revolução Pernambucana (Data Magna)']], PI: [['10-19', 'Dia do Piauí']], PR: [['12-19', 'Emancipação do Paraná']],
  RJ: [['04-23', 'São Jorge']], RN: [['10-03', 'Mártires de Cunhaú e Uruaçu']], RO: [['01-04', 'Criação do Estado']], RR: [['10-05', 'Criação do Estado']],
  RS: [['09-20', 'Revolução Farroupilha']], SE: [['07-08', 'Emancipação de Sergipe']], SP: [['07-09', 'Revolução Constitucionalista']], TO: [['10-05', 'Criação do Estado']],
};
// municípios: feriados próprios (a Páscoa entra por 'corpus' quando o município decreta Corpus Christi como feriado)
export const MUNICIPAIS = {
  'PB:JOAO PESSOA': { datas: [['08-05', 'Nossa Senhora das Neves (padroeira)']], corpus: true },
  'BA:SALVADOR': { datas: [['06-24', 'São João'], ['12-08', 'Nossa Senhora da Conceição da Praia']], corpus: false },
  'PE:RECIFE': { datas: [['06-24', 'São João'], ['07-16', 'Nossa Senhora do Carmo'], ['12-08', 'Nossa Senhora da Conceição']], corpus: false },
};
// alvará / taxa de funcionamento anual (prazo do pagamento)
export const ALVARAS = {
  'BA:SALVADOR': { nome: 'TFF · Taxa de Fiscalização do Funcionamento', mes: 6, dia: 30, obs: 'Cota única ou 1ª parcela até 30/06; 2ª até 31/07; 3ª até 31/08 (calendário de 2026). A Prefeitura pode mudar as datas todo ano: confira no site da Sefaz Salvador.' },
};
export const chaveCidade = (uf, cidade) => `${sem(uf)}:${sem(cidade)}`;
export const alvaraConhecido = (uf, cidade) => ALVARAS[chaveCidade(uf, cidade)] || null;

/** feriados do ano: [{ data: 'AAAA-MM-DD', nome, tipo: 'nacional'|'estadual'|'municipal'|'facultativo' }] */
export function feriadosDoAno(ano, uf = '', cidade = '') {
  const P = pascoa(ano);
  const out = NACIONAIS.map(([md, nome]) => ({ data: `${ano}-${md}`, nome, tipo: 'nacional' }));
  out.push({ data: mais(P, -2), nome: 'Sexta-feira Santa', tipo: 'nacional' });
  out.push({ data: mais(P, -48), nome: 'Carnaval (ponto facultativo)', tipo: 'facultativo' }, { data: mais(P, -47), nome: 'Carnaval (ponto facultativo)', tipo: 'facultativo' });
  const mun = MUNICIPAIS[chaveCidade(uf, cidade)];
  out.push({ data: mais(P, 60), nome: mun?.corpus ? 'Corpus Christi' : 'Corpus Christi (ponto facultativo)', tipo: mun?.corpus ? 'municipal' : 'facultativo' });
  for (const [md, nome] of ESTADUAIS[sem(uf)] || []) out.push({ data: `${ano}-${md}`, nome, tipo: 'estadual' });
  for (const [md, nome] of mun?.datas || []) out.push({ data: `${ano}-${md}`, nome, tipo: 'municipal' });
  // um dia, um nome (estadual e municipal no mesmo dia viram um só)
  const porDia = new Map();
  for (const f of out.sort((a, b) => a.data.localeCompare(b.data))) { const x = porDia.get(f.data); if (x) { if (!x.nome.includes(f.nome)) x.nome += ' · ' + f.nome; if (x.tipo === 'facultativo') x.tipo = f.tipo; } else porDia.set(f.data, { ...f }); }
  return [...porDia.values()];
}
export const temMunicipais = (uf, cidade) => !!MUNICIPAIS[chaveCidade(uf, cidade)];
export const p2d = p2;
