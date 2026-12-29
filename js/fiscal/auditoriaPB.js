// apura. — Auditoria da EFD ICMS/IPI (Paraíba): códigos das regras, confiança, modo de correção e as regras extras
// (identificação das chaves, CFOP pela ótica do declarante, C190 agrupado, E110 × analíticos, E200/E210, E300,
// bloco 1 / 1010 / 1601, energia (C500), comunicação (D500), CT-e (D100), prazo de retificação).
// Princípios (manual de auditoria do apura.): nunca inventar documento, chave ou valor; só corrige sozinho o que é
// determinístico e reversível; o resto ou você aprova, ou se corrige na origem.

const num = (s) => (s === undefined || s === null || s === '' ? 0 : Number(String(s).replace(',', '.')) || 0);
const cents = (s) => Math.round(num(s) * 100);
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const dig = (s) => String(s || '').replace(/\D/g, '');
const UF = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };

export const MODO = { auto: 'Automática', assistido: 'Você aprova', bloqueado: 'Corrigir na origem' };
export const CONF = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
// capítulos do manual (código → assunto)
export const CAPITULO = { EST: 'Estrutura', CAD: 'Cadastros', DOC: 'Documentos', ITM: 'Itens e CFOP', TRI: 'Tributação e créditos', ESP: 'Operações especiais',
  OUT: 'Demais documentos', APU: 'Apuração', CIA: 'CIAP', INV: 'Inventário', PRO: 'Produção', INF: 'Bloco 1', PEN: 'Penalidades' };

// tipo de correção → modo (as que só reorganizam o arquivo são automáticas; as que mudam crédito/débito, você aprova)
const FIX_AUTO = new Set(['recontar', 'remover0200', 'reagruparC190', 'ind1010']);
export const modoDoFix = (fix) => (!fix ? 'bloqueado' : FIX_AUTO.has(fix.tipo) ? 'auto' : 'assistido');

// regras que já existiam: título → [código, confiança]
const ANTIGAS = [
  [/^SPED de outra empresa/, 'EST-01', 'alta'], [/9999/, 'EST-03', 'alta'], [/x990\/9900/, 'EST-03', 'alta'],
  [/0150/, 'CAD-01', 'alta'], [/CNPJ de participante/, 'CAD-01', 'alta'], [/0200 sem uso/, 'CAD-02', 'alta'], [/sem NCM/, 'CAD-02', 'alta'],
  [/cancelada com valores/, 'DOC-01', 'alta'], [/C170\) não fecha|C100 diferente/, 'DOC-03', 'alta'],
  [/uso e consumo/, 'TRI-02', 'media'], [/ativo imobilizado/, 'CIA-01', 'media'], [/acima da alíquota interestadual|Alíquota interestadual acima/, 'TRI-02', 'alta'],
  [/transferência/, 'ESP-01', 'media'], [/CSOSN/, 'TRI-01', 'alta'], [/CST \d\d$|Saída tributada sem ICMS|CST 00 e ICMS zero/, 'TRI-01', 'media'],
  [/CFOP de mercadoria com ST/, 'TRI-03', 'media'], [/XML|não escriturada|escriturada como normal/, 'DOC-01', 'alta'],
  [/Saldo do E110/, 'APU-01', 'alta'], [/E111|E116/, 'APU-02', 'alta'], [/2,4%/, 'ESP-03', 'alta'], [/garantido/, 'APU-02', 'baixa'],
  [/inventário/, 'INV-01', 'media'], [/CIAP/, 'CIA-01', 'media'],
];
export function classificar(a) {
  if (!a.cod) { const m = ANTIGAS.find(([rx]) => rx.test(a.titulo)); a.cod = m ? m[1] : 'OUT-00'; a.conf ||= m ? m[2] : 'media'; }
  a.conf ||= 'media'; a.modo = modoDoFix(a.fix);
  a.corrige = a.modo === 'bloqueado' ? 'origem' : 'sozinho';
  return a;
}

// registros válidos do leiaute (para apontar registro desconhecido sem descartar)
const VALIDOS = new Set(('0000 0001 0002 0005 0015 0100 0150 0175 0190 0200 0205 0206 0210 0220 0221 0300 0305 0400 0450 0460 0500 0600 0990 ' +
  'B001 B020 B025 B030 B035 B350 B420 B440 B460 B470 B500 B510 B990 ' +
  'C001 C100 C101 C105 C110 C111 C112 C113 C114 C115 C116 C120 C130 C140 C141 C160 C165 C170 C171 C172 C173 C174 C175 C176 C177 C178 C179 C180 C181 C185 C186 C190 C191 C195 C197 ' +
  'C300 C310 C320 C321 C330 C350 C370 C380 C390 C400 C405 C410 C420 C425 C430 C460 C465 C470 C480 C490 C495 C500 C510 C590 C591 C595 C597 C600 C601 C610 C690 C700 C790 C791 ' +
  'C800 C810 C815 C850 C855 C857 C860 C870 C880 C890 C895 C897 C990 ' +
  'D001 D100 D101 D110 D120 D130 D140 D150 D160 D161 D162 D170 D180 D190 D195 D197 D300 D301 D310 D350 D355 D360 D365 D370 D390 D400 D410 D411 D420 ' +
  'D500 D510 D530 D590 D600 D610 D690 D695 D696 D697 D700 D730 D731 D735 D737 D750 D760 D761 D990 ' +
  'E001 E100 E110 E111 E112 E113 E115 E116 E200 E210 E220 E230 E240 E250 E300 E310 E311 E312 E313 E316 E500 E510 E520 E530 E531 E990 ' +
  'G001 G110 G125 G126 G130 G140 G990 H001 H005 H010 H020 H030 H990 ' +
  'K001 K010 K100 K200 K210 K215 K220 K230 K235 K250 K255 K260 K265 K270 K275 K280 K290 K291 K292 K300 K301 K302 K990 ' +
  '1001 1010 1100 1105 1110 1200 1210 1250 1255 1300 1310 1320 1350 1360 1370 1390 1391 1400 1500 1510 1600 1601 1700 1710 1800 1900 1910 1920 1921 1922 1923 1925 1926 1960 1970 1975 1980 1990 ' +
  '9001 9900 9990 9999').split(' '));

// chave de acesso (NF-e, NFC-e, CT-e): 44 dígitos e dígito verificador módulo 11
export function chaveValida(ch) {
  ch = dig(ch); if (ch.length !== 44) return false;
  let s = 0, p = 2; for (let i = 42; i >= 0; i--) { s += Number(ch[i]) * p; p = p === 9 ? 2 : p + 1; }
  const r = s % 11; const dv = r < 2 ? 0 : 11 - r; return dv === Number(ch[43]);
}

// 1010: indicador → registro(s) que ele obriga
const IND1010 = [[2, 'IND_EXP', ['1100'], 'exportação'], [3, 'IND_CCRF', ['1200'], 'créditos fiscais (1200)'], [4, 'IND_COMB', ['1300'], 'combustíveis'], [5, 'IND_USINA', ['1390'], 'usina de açúcar/álcool'],
  [6, 'IND_VA', ['1400'], 'valores agregados'], [7, 'IND_EE', ['1500'], 'energia elétrica'], [8, 'IND_CART', ['1601', '1600'], 'pagamentos eletrônicos (cartão)'], [9, 'IND_FORM', ['1700'], 'documentos fiscais utilizados'],
  [10, 'IND_AER', ['1800'], 'transporte aéreo'], [11, 'IND_GIAF1', ['1960'], 'GIAF 1'], [12, 'IND_GIAF3', ['1970'], 'GIAF 3'], [13, 'IND_GIAF4', ['1980'], 'GIAF 4'], [14, 'IND_REST_RESSARC_COMPL_ICMS', ['1250'], 'restituição/ressarcimento/complementação']];

// analíticos que entram no E110 (posição do CFOP e do VL_ICMS no registro)
const ANALIT = { C190: [3, 7], C320: [3, 7], C390: [3, 7], C490: [3, 7], C590: [3, 7], C690: [3, 7], C790: [3, 7], C850: [3, 7], C890: [3, 7], D190: [3, 7], D590: [3, 7], D690: [3, 7], D696: [3, 7], D300: [8, 17], D390: [3, 10], D410: [9, 15] };
const CRED_REGS = new Set(['C190', 'C590', 'D190', 'D590']);
const PAI_SIT = { C100: 6, C500: 6, D100: 6, D500: 6 };   // registros-pai com COD_SIT (posição)
const NOVO_GRUPO = /^(C300|C350|C400|C405|C600|C700|C800|C860|D300|D350|D400|D600|D695|D700|D750)$/;

/** prazo de retificação livre na PB: último dia do 3º mês seguinte ao período (Decreto 30.478/2009, art. 13, II) */
export function prazoRetificacao(ini) {
  if (!ini) return null; const [a, m] = ini.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + 4, 0)); return d.toISOString().slice(0, 10);
}

/**
 * Regras extras. `add(sev, grupo, titulo, o)` é o mesmo do auditarSped; o recebe cod/conf além do de sempre.
 */
export function regrasPB(sp, emp, P, add, { xmls = [], hoje = new Date().toISOString().slice(0, 10) } = {}) {
  const L = sp.L; const tem = (reg) => L.some((r) => r[1] === reg);
  const periodo = (sp.ini || '').slice(5, 7) + (sp.ini || '').slice(0, 4);   // MMAAAA

  // ---- EST-02: registro fora do leiaute (identifica, não descarta)
  const desconh = [...new Set(L.filter((r) => r[1] && !VALIDOS.has(r[1])).map((r) => r[1]))];
  if (desconh.length) add('atencao', 'Estrutura', 'Registro que não está no leiaute', { cod: 'EST-02', conf: 'media', reg: desconh.slice(0, 8).join(', '), atual: `${desconh.length} tipo(s) desconhecido(s)`, certo: 'Conferir a versão do leiaute; o apura. mantém o registro no arquivo', base: 'Guia Prático da EFD ICMS/IPI' });

  // ---- DOC-01 / DOC-02: chaves (NF-e e CT-e)
  const vistas = new Map();
  for (const d of sp.docs) {
    const r = d.r; const ch = r[9]; const nota = { numero: String(Number(r[8])), chave: ch, data: sp.dt(r[10]), part: sp.part[r[4]]?.nome || r[4], dir: r[2] === '0' ? 'entrada' : 'saida' };
    if (!ch) continue;
    if (['55', '65'].includes(r[5])) {
      if (!chaveValida(ch)) add('erro', 'Documentos', 'Chave de acesso inválida', { cod: 'DOC-02', conf: 'alta', nota, reg: 'C100', atual: ch, certo: 'Chave de 44 dígitos com dígito verificador correto (conferir no XML)', base: 'Guia Prático, C100; Ajuste SINIEF 07/2005' });
      else if (ch.slice(20, 22) !== r[5]) add('erro', 'Documentos', 'Modelo do C100 diferente do modelo da chave', { cod: 'DOC-02', conf: 'alta', nota, reg: 'C100', atual: `C100 modelo ${r[5]}`, certo: `Chave modelo ${ch.slice(20, 22)}` });
      else if (r[8] && Number(ch.slice(25, 34)) !== Number(r[8])) add('erro', 'Documentos', 'Número do C100 diferente do número da chave', { cod: 'DOC-02', conf: 'alta', nota, reg: 'C100', atual: `NUM_DOC ${r[8]}`, certo: `Chave nº ${Number(ch.slice(25, 34))}` });
    }
    const k = ch + '|' + r[2];
    if (vistas.has(k)) add('erro', 'Documentos', 'Nota escriturada duas vezes (mesma chave)', { cod: 'DOC-01', conf: 'alta', nota, reg: 'C100', atual: `Linhas ${vistas.get(k) + 1} e ${d.i + 1}`, certo: 'Uma escrituração por chave e direção', base: 'Guia Prático, C100', impacto: r[2] === '0' ? num(r[22]) : 0 });
    else vistas.set(k, d.i);
  }

  // ---- ITM-02 (CFOP pela ótica do declarante) e ITM-03 (C190 agrupado)
  for (const d of sp.docs) {
    if (['02', '03', '04', '05'].includes(d.r[6])) continue;
    const entrada = d.r[2] === '0'; const nota = { numero: String(Number(d.r[8])), chave: d.r[9], data: sp.dt(d.r[10]), part: sp.part[d.r[4]]?.nome || d.r[4], dir: entrada ? 'entrada' : 'saida' };
    const cfops = [...d.c170.map((i) => L[i][11]), ...d.c190.map((i) => L[i][3])].filter(Boolean);
    const errados = [...new Set(cfops.filter((c) => (entrada ? /^[567]/ : /^[123]/).test(c)))];
    if (errados.length) add('erro', 'Itens e CFOP', entrada ? 'CFOP de saída em nota de entrada' : 'CFOP de entrada em nota de saída', { cod: 'ITM-02', conf: 'alta', nota, reg: 'C170/C190', atual: `CFOP ${errados.join(', ')}`, certo: entrada ? 'Entradas usam CFOP 1, 2 ou 3 (ótica de quem escritura)' : 'Saídas usam CFOP 5, 6 ou 7', base: 'Tabela de CFOP; Guia Prático, C170/C190' });
    const comb = new Map();
    for (const i of d.c190) { const k = `${L[i][2]}|${L[i][3]}|${num(L[i][4])}`; comb.set(k, (comb.get(k) || 0) + 1); }
    const dup = [...comb].filter(([, n]) => n > 1);
    if (dup.length) add('erro', 'Itens e CFOP', 'C190 repetido para a mesma combinação (CST + CFOP + alíquota)', { cod: 'ITM-03', conf: 'alta', nota, reg: 'C190', atual: dup.map(([k]) => k.replace(/\|/g, ' · ')).join('; '), certo: 'Uma linha por combinação, com os valores somados', base: 'Guia Prático, C190', fix: { tipo: 'reagruparC190', i: d.i } });
    // TRI-03: compra para revenda com ST (x403) com crédito do ICMS próprio
    if (entrada) for (const i of d.c170) { const x = L[i]; if (/^[12]403$/.test(x[11]) && num(x[15]) > 0) add('atencao', 'Tributação e créditos', 'Crédito de ICMS em compra para revenda com ST', { cod: 'TRI-03', conf: 'media', nota, item: { n: x[2], desc: x[4] || sp.prod[x[3]]?.desc || '', ncm: sp.prod[x[3]]?.ncm || '', cfop: x[11] }, reg: 'C170', atual: `CFOP ${x[11]} · crédito ${num(x[15]).toFixed(2)}`, certo: 'Na revenda com ST encerrada, a saída não tem débito: conferir se o crédito cabe', base: 'LC 87/1996; RICMS/PB, ST', impacto: num(x[15]) }); }
  }

  // ---- APU-01: E110 × analíticos (fórmula do Guia; sem extemporâneos 01/07, sem 5605 no débito e 1605 no crédito)
  const e = L.find((r) => r[1] === 'E110');
  if (e) {
    let deb = 0, cred = 0, sit = '', usados = new Set();
    for (const r of L) {
      const reg = r[1]; if (!reg) continue;
      if (PAI_SIT[reg]) { sit = r[PAI_SIT[reg]]; continue; }
      if (NOVO_GRUPO.test(reg)) { sit = ''; }
      const pos = ANALIT[reg]; if (!pos) continue;
      if (sit === '01' || sit === '07') continue;
      const cfop = r[pos[0]] || ''; const v = cents(r[pos[1]]); usados.add(reg);
      if (/^[567]/.test(cfop) && cfop !== '5605') deb += v;
      if (cfop === '1605') deb += v;
      if (CRED_REGS.has(reg) && ((/^[123]/.test(cfop) && cfop !== '1605') || cfop === '5605')) cred += v;
    }
    const raros = [...usados].filter((x) => ['D300', 'D390', 'D410'].includes(x));
    if (deb !== cents(e[2])) add('erro', 'Apuração', 'Débitos do E110 diferentes da soma dos documentos', { cod: 'APU-01', conf: raros.length ? 'media' : 'alta', reg: 'E110 campo 02', atual: (cents(e[2]) / 100).toFixed(2), certo: (deb / 100).toFixed(2), base: 'Guia Prático, E110 (VL_TOT_DEBITOS)', impacto: Math.max(0, (deb - cents(e[2])) / 100), fix: { tipo: 'totaisE110', campo: 2, valor: deb } });
    if (cred !== cents(e[6])) add('erro', 'Apuração', 'Créditos do E110 diferentes da soma dos documentos', { cod: 'APU-01', conf: 'alta', reg: 'E110 campo 06', atual: (cents(e[6]) / 100).toFixed(2), certo: (cred / 100).toFixed(2), base: 'Guia Prático, E110 (VL_TOT_CREDITOS)', impacto: Math.max(0, (cents(e[6]) - cred) / 100), fix: { tipo: 'totaisE110', campo: 6, valor: cred } });
  }
  // ---- APU-02: E111 (formato do código) e E116 (mês de referência)
  for (const r of L.filter((x) => x[1] === 'E111')) if (!/^[A-Z]{2}[0-9][0-9]\d{4}$/.test(r[2] || '') || !'0123456789'.includes(r[2][2]) || Number(r[2][3]) > 5) add('erro', 'Apuração', 'Código de ajuste (E111) fora do formato', { cod: 'APU-02', conf: 'alta', reg: 'E111', atual: r[2] || 'vazio', certo: 'UF + tipo (0 a 9) + natureza (0 a 5) + 4 dígitos, da tabela 5.1.1 da PB', base: 'Ato COTEPE/ICMS 44/2018, tabela 5.1.1' });
  for (const r of L.filter((x) => x[1] === 'E116')) if (r[10] && r[10] !== periodo) add('atencao', 'Apuração', 'Mês de referência do E116 diferente do período', { cod: 'APU-02', conf: 'media', reg: 'E116', atual: r[10], certo: periodo, base: 'Guia Prático, E116 (MES_REF)' });

  // ---- APU-03: E200/E210 (ST por UF)
  const ufsE200 = new Map();
  L.forEach((r, i) => {
    if (r[1] === 'E200') { if (ufsE200.has(r[2])) add('erro', 'Apuração', 'Duas apurações de ST (E200) para a mesma UF', { cod: 'APU-03', conf: 'alta', reg: 'E200', atual: r[2], certo: 'Um E200 por UF e período' }); ufsE200.set(r[2], i); }
    if (r[1] !== 'E210') return;
    const credito = cents(r[3]) + cents(r[4]) + cents(r[5]) + cents(r[6]) + cents(r[7]); const debito = cents(r[8]) + cents(r[9]) + cents(r[10]);
    const sld = debito - credito; const dev = Math.max(0, sld); const rec = Math.max(0, dev - cents(r[12])); const transp = Math.max(0, credito - debito);
    if (cents(r[11]) !== dev || cents(r[13]) !== rec || cents(r[14]) !== transp) add('erro', 'Apuração', 'Saldo da apuração de ST (E210) não fecha', { cod: 'APU-03', conf: 'alta', reg: 'E210', atual: `devedor ${num(r[11]).toFixed(2)} · a recolher ${num(r[13]).toFixed(2)} · a transportar ${num(r[14]).toFixed(2)}`, certo: `devedor ${(dev / 100).toFixed(2)} · a recolher ${(rec / 100).toFixed(2)} · a transportar ${(transp / 100).toFixed(2)}`, base: 'Guia Prático, E210' });
    const temE250 = (() => { for (let j = i + 1; j < L.length && /^E2[1-5]/.test(L[j][1] || ''); j++) if (L[j][1] === 'E250') return true; return false; })();
    if (rec + cents(r[15]) > 0 && !temE250) add('erro', 'Apuração', 'ST a recolher sem obrigação (E250)', { cod: 'APU-03', conf: 'alta', reg: 'E250', certo: 'Informar o E250 com vencimento e código de receita', base: 'Guia Prático, E250' });
  });
  // ---- APU-04: DIFAL/FCP (C101 → E300 da UF de destino)
  const ufDifal = new Set();
  for (const d of sp.docs) for (const i of d.filhos) if (L[i][1] === 'C101' && (num(L[i][3]) + num(L[i][4])) > 0) { const uf = UF[String(sp.part[d.r[4]]?.cod_mun || '').slice(0, 2)]; if (uf) ufDifal.add(uf); }
  const ufsE300 = new Set(L.filter((r) => r[1] === 'E300').map((r) => r[2]));
  const faltaDifal = [...ufDifal].filter((u) => !ufsE300.has(u));
  if (faltaDifal.length) add('erro', 'Apuração', 'DIFAL/FCP sem apuração (E300) da UF de destino', { cod: 'APU-04', conf: 'media', reg: 'E300', atual: `Notas com C101 para ${faltaDifal.join(', ')}`, certo: 'Um E300/E310 para cada UF de destino', base: 'Guia Prático, E300; LC 190/2022' });
  if (P.ipi && !tem('E500')) add('atencao', 'Apuração', 'Empresa com IPI sem apuração do IPI (E500)', { cod: 'APU-04', conf: 'media', reg: 'E500', certo: 'Industrial ou equiparado apresenta o E500/E520 (conferir o perfil 0000 IND_ATIV)', base: 'Guia Prático, E500; RIPI' });

  // ---- OUT-02 / OUT-04: energia (C500/C590) e comunicação (D500/D590)
  let pai = null;
  for (const r of L) {
    if (['C500', 'D500', 'D100'].includes(r[1])) { pai = r; continue; }
    if (!pai || !/^(C590|D590|D190)$/.test(r[1] || '')) { if (r[1] && !/^(C5|D5|D1)/.test(r[1])) pai = null; continue; }
    if (pai[2] !== '0' || num(r[7]) <= 0) continue;
    const doc = { numero: String(Number(pai[1] === 'C500' ? pai[10] : pai[9])), part: sp.part[pai[4]]?.nome || pai[4], data: sp.dt(pai[1] === 'D500' ? pai[10] : pai[11]), dir: 'entrada' };
    if (r[1] === 'C590' && !P.ind) add('erro', 'Demais documentos', 'Crédito de energia elétrica em estabelecimento não industrial', { cod: 'OUT-02', conf: 'media', nota: doc, reg: 'C590', atual: `Crédito ${num(r[7]).toFixed(2)} · CFOP ${r[3]}`, certo: 'Sem crédito (só no processo industrial, na geração de energia ou na proporção da exportação)', base: 'LC 87/1996, art. 33, II', impacto: num(r[7]) });
    if (r[1] === 'D590' && !/telecom|comunica/i.test(P.seg)) add('erro', 'Demais documentos', 'Crédito de ICMS em serviço de comunicação', { cod: 'OUT-04', conf: 'media', nota: doc, reg: 'D590', atual: `Crédito ${num(r[7]).toFixed(2)}`, certo: 'Sem crédito (só para quem presta comunicação ou na proporção da exportação)', base: 'LC 87/1996, art. 33, IV', impacto: num(r[7]) });
    if (r[1] === 'D190' && (P.simples || P.soServ)) add('erro', 'Demais documentos', 'Crédito de ICMS de frete (CT-e) em empresa sem direito', { cod: 'OUT-03', conf: 'media', nota: doc, reg: 'D190', atual: `Crédito ${num(r[7]).toFixed(2)}`, certo: 'Sem crédito: a empresa não apura ICMS pelo regime normal ou só presta serviço', base: 'LC 87/1996, art. 20; LC 123/2006, art. 23', impacto: num(r[7]) });
  }
  // CT-e: chave e duplicidade
  const cte = new Map();
  for (const r of L.filter((x) => x[1] === 'D100')) {
    const ch = r[10]; if (!ch || ['02', '03', '04', '05'].includes(r[6])) continue;
    const doc = { numero: String(Number(r[9])), chave: ch, part: sp.part[r[4]]?.nome || r[4], data: sp.dt(r[11]), dir: r[2] === '0' ? 'entrada' : 'saida' };
    if (['57', '67'].includes(r[5]) && !chaveValida(ch)) add('erro', 'Demais documentos', 'Chave do CT-e inválida', { cod: 'DOC-02', conf: 'alta', nota: doc, reg: 'D100', atual: ch, certo: 'Chave de 44 dígitos com dígito verificador correto' });
    if (cte.has(ch + r[2])) add('erro', 'Demais documentos', 'CT-e escriturado duas vezes', { cod: 'OUT-03', conf: 'alta', nota: doc, reg: 'D100', certo: 'Uma escrituração por chave', impacto: r[2] === '0' ? num(r[20]) : 0 });
    cte.set(ch + r[2], 1);
  }

  // ---- INF-01: 1010 coerente com os registros do bloco 1
  const r1010 = L.find((r) => r[1] === '1010');
  const temBloco1 = L.some((r) => r[1] === '1001');
  if (temBloco1 && !r1010) add('erro', 'Bloco 1', 'Bloco 1 sem o registro 1010', { cod: 'INF-01', conf: 'alta', reg: '1010', certo: 'O 1010 é obrigatório para todos', base: 'Guia Prático, 1010' });
  if (r1010) {
    for (const [pos, campo, regs, nome] of IND1010) {
      const ind = (r1010[pos] || '').toUpperCase(); const ha = regs.some(tem);
      if (ind === 'S' && !ha) add('erro', 'Bloco 1', `1010 marca ${nome}, mas o registro ${regs[0]} não veio`, { cod: 'INF-01', conf: 'alta', reg: `1010 ${campo}`, atual: 'S', certo: `Informar o ${regs[0]}. Não troque para "N" só para passar: isso esconde a obrigação`, base: 'Guia Prático, 1010' });
      if (ind !== 'S' && ha) add('erro', 'Bloco 1', `Registro ${regs.find(tem)} presente com o 1010 marcado "N"`, { cod: 'INF-01', conf: 'alta', reg: `1010 ${campo}`, atual: ind || 'vazio', certo: 'S', base: 'Guia Prático, 1010', fix: { tipo: 'ind1010', pos } });
    }
    // INF-03: 1601 na PB (cartão, Pix, TED/DOC por instituição de pagamento)
    const ehCpf = (cod) => { const p = L.find((x) => x[1] === '0150' && x[2] === cod); return p && !p[5] && p[6]; };
    const vendeConsumidor = sp.docs.some((d) => d.r[2] === '1' && !['02', '03', '04', '05'].includes(d.r[6]) && (d.r[5] === '65' || (d.r[4] && ehCpf(d.r[4]))));
    if ((sp.uf || P.uf) === 'PB' && (r1010[8] || '').toUpperCase() !== 'S' && vendeConsumidor && sp.ini >= '2024-01-01')
      add('atencao', 'Bloco 1', 'Venda a consumidor sem o 1601 (pagamentos eletrônicos)', { cod: 'INF-03', conf: 'baixa', reg: '1010 IND_CART / 1601', atual: 'IND_CART = N', certo: 'Se recebeu por cartão (débito, crédito, de loja) ou intermediador, marcar S e informar o 1601 por instituição. Pix e transferência bancária não entram', base: 'SEFAZ-PB, FAQ da EFD (P40); Portaria 00008/2023 não dispensa o 1601' });
    // INF-02: exportação sem 1100; combustível sem 1300
    if (sp.docs.some((d) => d.r[2] === '1' && d.c190.some((i) => /^7/.test(L[i][3]))) && (r1010[2] || '').toUpperCase() !== 'S') add('atencao', 'Bloco 1', 'Saída para o exterior com o 1010 sem exportação', { cod: 'INF-02', conf: 'media', reg: '1010 IND_EXP', atual: 'N', certo: 'Exportação direta: informar o 1100 (e marcar S)', base: 'Guia Prático, 1100' });
  }
  if (!temBloco1) add('erro', 'Bloco 1', 'Arquivo sem o bloco 1', { cod: 'INF-01', conf: 'alta', reg: '1001', certo: 'Bloco 1 com o 1010', base: 'Guia Prático' });

  // ---- DOC-01: sem XML a completude é inconclusiva
  if (!xmls.length && sp.docs.length) add('sugestao', 'Documentos', 'Completude das notas não verificada (sem XML)', { cod: 'DOC-01', conf: 'baixa', certo: 'Solte os XMLs do mês junto com o TXT para achar notas fora do arquivo, canceladas e divergentes', base: 'Decreto PB 30.478/2009; Lei 6.379/1996, art. 81-A' });

  // ---- prazo de retificação (informativo)
  const lim = prazoRetificacao(sp.ini);
  if (lim && hoje > lim) add('sugestao', 'Estrutura', 'Fora do prazo de retificação livre', { cod: 'EST-04', conf: 'alta', atual: `Prazo livre até ${lim.split('-').reverse().join('/')}`, certo: 'Retificar agora só com autorização da SEFAZ-PB (arquivo substituto integral, nunca complementar)', base: 'Decreto PB 30.478/2009, art. 13, II e III' });
}

// ---------------------------------------------------------------- correções novas (sobre as linhas já editadas)
export function aplicarPB(linhas, sel) {
  const reag = sel.some((a) => a.fix?.tipo === 'reagruparC190'); const inds = sel.filter((a) => a.fix?.tipo === 'ind1010').map((a) => a.fix.pos);
  let out = linhas;
  if (reag) {
    // soma os C190 repetidos (mesma CST + CFOP + alíquota) dentro de cada nota; valores 5 a 11 somados, COD_OBS do primeiro
    out = []; let grupo = null;
    for (const r of linhas) {
      if (r[1] === 'C100') grupo = new Map();
      else if (r[1] && !r[1].startsWith('C1')) grupo = null;
      if (r[1] === 'C190' && grupo) {
        const k = `${r[2]}|${r[3]}|${num(r[4])}`;
        if (grupo.has(k)) { const a = grupo.get(k); for (let c = 5; c <= 11; c++) if (r[c] !== '' || a[c] !== '') a[c] = fmtC(cents(a[c]) + cents(r[c])); continue; }
        grupo.set(k, r);
      }
      out.push(r);
    }
  }
  if (inds.length) { const r = out.find((x) => x[1] === '1010'); if (r) for (const p of inds) r[p] = 'S'; }
  const e = out.find((x) => x[1] === 'E110');
  if (e) for (const a of sel.filter((x) => x.fix?.tipo === 'totaisE110')) e[a.fix.campo] = fmtC(a.fix.valor);
  return out;
}
const fmtC = (c) => { const neg = c < 0; c = Math.abs(Math.round(c)); return (neg ? '-' : '') + Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0'); };

// ================================================================ etapa 2: CIAP (G), inventário (H), produção (K), benefícios
export function regrasPB2(sp, emp, P, add, { regimes = [] } = {}) {
  const L = sp.L; const tem = (reg) => L.some((r) => r[1] === reg);
  const prod = new Map(L.filter((r) => r[1] === '0200').map((r) => [r[2], r]));

  // ---- CIA-01 / CIA-02: G110 e G125
  const g110 = L.find((r) => r[1] === 'G110');
  if (g110) {
    const g125 = L.filter((r) => r[1] === 'G125');
    const somParc = g125.reduce((t, r) => t + cents(r[10]), 0);
    if (somParc !== cents(g110[5])) add('erro', 'CIAP', 'Soma das parcelas do CIAP (G110) diferente dos bens (G125)', { cod: 'CIA-01', conf: 'alta', reg: 'G110 SOM_PARC', atual: (cents(g110[5]) / 100).toFixed(2), certo: (somParc / 100).toFixed(2), base: 'Guia Prático, G110' });
    const vt = num(g110[7]); const ind = vt > 0 ? Math.round(num(g110[6]) / vt * 1e8) / 1e8 : 0;
    if (vt > 0 && Math.abs(num(g110[8]) - ind) > 0.0001) add('erro', 'CIAP', 'Índice de participação das saídas (G110) não confere', { cod: 'CIA-01', conf: 'alta', reg: 'G110 IND_PER_SAI', atual: num(g110[8]).toFixed(4).replace('.', ','), certo: `${ind.toFixed(4).replace('.', ',')} (saídas tributadas e exportação ÷ saídas totais)`, base: 'LC 87/1996, art. 20, §5º, III; Guia Prático, G110' });
    if (num(g110[8]) > 1) add('erro', 'CIAP', 'Índice de participação maior que 1', { cod: 'CIA-01', conf: 'alta', reg: 'G110', atual: String(num(g110[8])), certo: 'Entre 0 e 1' });
    const apr = Math.round(num(g110[5]) * num(g110[8]) * 100);
    if (Math.abs(apr - cents(g110[9])) > 1) add('erro', 'CIAP', 'ICMS apropriado do CIAP não confere (parcelas × índice)', { cod: 'CIA-01', conf: 'alta', reg: 'G110 ICMS_APROP', atual: num(g110[9]).toFixed(2), certo: (apr / 100).toFixed(2), base: 'LC 87/1996, art. 20, §5º; Guia Prático, G110', impacto: Math.max(0, (cents(g110[9]) - apr) / 100) });
    for (const r of g125) {
      const tot = cents(r[5]) + cents(r[6]) + cents(r[7]) + cents(r[8]);
      if (tot > 0 && cents(r[10]) > Math.ceil(tot / 48) + 1) add('erro', 'CIAP', 'Parcela do bem maior que 1/48', { cod: 'CIA-01', conf: 'alta', reg: 'G125', atual: `${r[2]} · parcela ${num(r[10]).toFixed(2)}`, certo: `Até ${(Math.round(tot / 48) / 100).toFixed(2)} (1/48 de ${(tot / 100).toFixed(2)})`, base: 'LC 87/1996, art. 20, §5º, I', impacto: (cents(r[10]) - Math.round(tot / 48)) / 100 });
      if (Number(r[9]) > 48) add('erro', 'CIAP', 'Bem com mais de 48 parcelas', { cod: 'CIA-02', conf: 'alta', reg: 'G125', atual: `${r[2]} · parcela ${r[9]}`, certo: 'O crédito acaba na 48ª parcela', base: 'LC 87/1996, art. 20, §5º' });
    }
    // a parcela apropriada precisa chegar na apuração (E111 de outros créditos), uma vez só
    const aprTot = cents(g110[9]) + cents(g110[10]);
    const e111cred = L.filter((r) => r[1] === 'E111' && r[2]?.[2] === '0' && r[2]?.[3] === '2').map((r) => cents(r[4]));
    if (aprTot > 0 && !e111cred.some((v) => Math.abs(v - aprTot) <= 1)) add('atencao', 'CIAP', 'Crédito do CIAP não aparece na apuração (E111)', { cod: 'CIA-01', conf: 'media', reg: 'G110 × E111', atual: `CIAP apropriado ${(aprTot / 100).toFixed(2)}`, certo: 'Lançar o valor em E111 de outros créditos com o código da PB, uma vez só', base: 'Guia Prático, G110 e E111' });
  }

  // ---- INV-01 / INV-02 / INV-03: H005 / H010 / H020
  let h005 = null, somaH = 0, negativos = [], zerados = [];
  const fechaH = () => { if (h005 && cents(h005[3]) !== somaH) add('erro', 'Inventário', 'Valor total do inventário (H005) diferente da soma dos itens', { cod: 'INV-01', conf: 'alta', reg: 'H005', atual: num(h005[3]).toFixed(2), certo: (somaH / 100).toFixed(2), base: 'Guia Prático, H005' }); };
  for (let i = 0; i < L.length; i++) {
    const r = L[i];
    if (r[1] === 'H005') { fechaH(); h005 = r; somaH = 0;
      if (['02', '03', '04', '05'].includes(r[4])) { let ok = false; for (let j = i + 1; j < L.length && /^H0[12]/.test(L[j][1] || ''); j++) if (L[j][1] === 'H020') ok = true; if (!ok) add('erro', 'Inventário', 'Inventário por mudança de tributação/baixa sem o H020', { cod: 'INV-02', conf: 'alta', reg: 'H005/H020', atual: `Motivo ${r[4]}`, certo: 'Informar o H020 (base e ICMS do item)', base: 'Guia Prático, H020' }); }
      continue; }
    if (r[1] !== 'H010') continue;
    somaH += cents(r[6]);
    const p = prod.get(r[2]); const desc = p?.[3] || r[2];
    if (!p) add('erro', 'Inventário', 'Item do inventário sem cadastro no 0200', { cod: 'INV-01', conf: 'alta', reg: 'H010', atual: r[2], certo: 'Cadastrar o item no 0200' });
    if (num(r[4]) < 0) negativos.push(`${desc} (${r[4]})`);
    if (num(r[4]) > 0 && num(r[5]) <= 0) zerados.push(desc);
    if (Math.abs(Math.round(num(r[4]) * num(r[5]) * 100) - cents(r[6])) > Math.max(2, cents(r[6]) * 0.0001)) add('atencao', 'Inventário', 'Valor do item do inventário diferente de quantidade × unitário', { cod: 'INV-01', conf: 'media', reg: 'H010', atual: `${desc}: ${r[4]} × ${r[5]} = ${num(r[6]).toFixed(2)}`, certo: (num(r[4]) * num(r[5])).toFixed(2) });
    if (['1', '2'].includes(r[7]) && !r[8]) add('erro', 'Inventário', 'Mercadoria de/em terceiros sem o participante', { cod: 'INV-01', conf: 'alta', reg: 'H010', atual: `${desc} · propriedade ${r[7]}`, certo: 'Informar o COD_PART de quem tem/é dono da mercadoria' });
    if (p && p[6] && r[3] && p[6] !== r[3] && !L.some((x) => x[1] === '0220' && x[2] === r[3])) add('atencao', 'Inventário', 'Unidade do inventário diferente do cadastro, sem conversão', { cod: 'INV-03', conf: 'media', reg: 'H010/0220', atual: `${desc}: ${r[3]} (cadastro ${p[6]})`, certo: 'Usar a unidade do 0200 ou informar a conversão (0220)' });
  }
  fechaH();
  if (negativos.length) add('erro', 'Inventário', 'Estoque negativo no inventário', { cod: 'INV-03', conf: 'alta', reg: 'H010', atual: negativos.slice(0, 5).join(' · ') + (negativos.length > 5 ? ` e mais ${negativos.length - 5}` : ''), certo: 'Investigar entrada não lançada, unidade errada ou duplicidade. Nunca inventar entrada para zerar', base: 'Guia Prático, H010; Lei PB 6.379/1996, art. 3º' });
  if (zerados.length) add('atencao', 'Inventário', 'Item com quantidade e custo zero no inventário', { cod: 'INV-03', conf: 'media', reg: 'H010', atual: zerados.slice(0, 5).join(' · ') + (zerados.length > 5 ? ` e mais ${zerados.length - 5}` : ''), certo: 'Informar o custo do item' });

  // ---- PRO-01 / PRO-02: bloco K
  const k100 = L.filter((r) => r[1] === 'K100'); const k200 = L.filter((r) => r[1] === 'K200');
  if (P.simples && (k100.length || k200.length)) add('atencao', 'Produção', 'Bloco K preenchido em empresa do Simples', { cod: 'PRO-01', conf: 'media', reg: 'K100', certo: 'O Simples em regra é dispensado do bloco K; conferir', base: 'Guia Prático, bloco K' });
  if (P.ind && !P.simples && !k100.length && (L.find((r) => r[1] === '0000')?.[15] === '0')) add('sugestao', 'Produção', 'Indústria sem bloco K', { cod: 'PRO-01', conf: 'baixa', reg: 'K001', certo: 'Confirmar se a empresa está no cronograma do bloco K (por faturamento e CNAE) ou dispensada', base: 'Guia Prático, bloco K; Decreto PB 30.478/2009' });
  for (const r of k100) if (sp.dt(r[2]) < sp.ini || sp.dt(r[3]) > sp.fim) add('erro', 'Produção', 'Período do K100 fora do período do arquivo', { cod: 'PRO-01', conf: 'alta', reg: 'K100', atual: `${sp.dt(r[2])} a ${sp.dt(r[3])}`, certo: `Dentro de ${sp.ini} a ${sp.fim}` });
  const fimK = k100.length ? k100[k100.length - 1][3] : null;
  const negK = k200.filter((r) => num(r[4]) < 0);
  if (negK.length) add('erro', 'Produção', 'Estoque escriturado negativo (K200)', { cod: 'INV-03', conf: 'alta', reg: 'K200', atual: negK.slice(0, 5).map((r) => `${prod.get(r[3])?.[3] || r[3]} (${r[4]})`).join(' · '), certo: 'Estoque final não pode ser negativo: falta entrada, produção ou a unidade está errada', base: 'Guia Prático, K200' });
  if (fimK) for (const r of k200) if (r[2] !== fimK) { add('erro', 'Produção', 'Data do estoque (K200) diferente do fim do período do K100', { cod: 'PRO-01', conf: 'alta', reg: 'K200', atual: sp.dt(r[2]), certo: sp.dt(fimK), base: 'Guia Prático, K200' }); break; }
  for (const r of L.filter((x) => x[1] === 'K235' || x[1] === 'K255')) if (!prod.has(r[3])) { add('erro', 'Produção', 'Insumo consumido sem cadastro no 0200', { cod: 'PRO-02', conf: 'alta', reg: r[1], atual: r[3], certo: 'Cadastrar o insumo no 0200' }); break; }

  // ---- ESP-03: termo de benefício (TARE, FAIN…) vencido no período
  for (const g of regimes) {
    if (!g.fim || g.fim >= sp.fim || (g.inicio && g.inicio > sp.fim)) continue;
    const usa = L.some((r) => r[1] === 'E111' && r[2]?.[2] === '0' && ['2', '3', '5'].includes(r[2][3]));
    add(usa ? 'erro' : 'atencao', 'Operações especiais', `${g.tipo || 'Regime especial'} vencido no período`, { cod: 'ESP-03', conf: usa ? 'media' : 'baixa', reg: 'E111', atual: `${g.tipo || 'Termo'} ${g.numero || ''} vigente até ${String(g.fim).split('-').reverse().join('/')}`.trim(), certo: usa ? 'Conferir se os créditos, estornos ou deduções do E111 ainda dependem do termo; renovar ou retirar o benefício' : 'Renovar o termo antes de usar o benefício', base: 'Termo individual; RICMS/PB' });
  }
}

// ================================================================ exposição estimada a multas (PB) — alerta, não multa lançada
// UFR-PB por mês (Portarias SEFAZ-PB). Mês sem valor conhecido usa o último anterior, marcado como referência.
const UFR = { '2026-01': 71.44, '2026-02': 71.67, '2026-03': 71.91, '2026-04': 72.41, '2026-05': 73.05, '2026-06': 73.54, '2026-07': 73.96, '2026-08': 74.08, '2026-10': 74.13, '2026-11': 74.50 };
export function ufrDe(comp) {
  if (UFR[comp]) return { valor: UFR[comp], exato: true, mes: comp };
  const k = Object.keys(UFR).filter((m) => m <= comp).sort().pop() || Object.keys(UFR).sort()[0];
  return { valor: UFR[k], exato: false, mes: k };
}
export function penalidadesPB(achados, sp) {
  const comp = (sp.ini || '').slice(0, 7); const u = ufrDe(comp); const teto = 400 * u.valor;
  const omit = achados.filter((a) => /não escriturada$/.test(a.titulo)); const div = achados.filter((a) => /diferente do XML/.test(a.titulo));
  const soma = (l) => r2(l.reduce((t, a) => t + (a.valorDoc || 0) * 0.05, 0));
  const linhas = [];
  if (omit.length) { const v = soma(omit); linhas.push({ hip: 'Documento fiscal não informado na EFD', qtd: omit.length, calculo: '5% do valor de cada documento', bruto: v, valor: Math.min(v, teto), teto: v > teto, base: 'Lei 6.379/1996, art. 81-A, V, “a” (teto de 400 UFR-PB por período)' }); }
  if (div.length) { const v = soma(div); linhas.push({ hip: 'Documento com divergência de valores', qtd: div.length, calculo: '5% do documento (conferir se a base é só a diferença)', bruto: v, valor: Math.min(v, teto), teto: v > teto, base: 'Lei 6.379/1996, art. 81-A, V, “a.1” (teto de 400 UFR-PB por período)' }); }
  return { linhas, total: r2(linhas.reduce((t, l) => t + l.valor, 0)), ufr: u, teto: r2(teto),
    avisos: ['Estimativa, não multa lançada. Depende de auto de infração, reduções e defesa.',
      'Federal (Lei 8.218/1991, art. 12) não é somado automaticamente: examinar competência e reduções.',
      'Retificar não garante afastar a multa acessória; aceitação no PVA não impede autuação (CTN, arts. 113, 136 e 138).'] };
}
