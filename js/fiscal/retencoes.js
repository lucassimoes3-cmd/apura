// apura. — retenções na fonte por tipo de serviço (subitem da LC 116/2003) e varredura das NFS-e tomadas
// Tabela de referência para SUGESTÃO: confira sempre o contrato, o regime do prestador e a lei municipal.
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// subitem → { nat: natureza do rendimento (EFD-Reinf, Tabela 01, grupo 15), ir: alíquota do IRRF %, csrf: PIS/COFINS/CSLL 4,65%, inss: 11% (cessão de mão de obra/empreitada) }
// IRRF 1,5%: serviços profissionais (RIR/2018, art. 714) · IRRF 1%: limpeza, conservação, segurança, vigilância e locação de mão de obra (art. 716)
// CSRF 4,65%: Lei 10.833/2003, art. 30 · INSS 11%: Lei 8.212/1991, art. 31
export const TABELA_SERVICOS = {
  '1.01': { nat: '15032', ir: 1.5, csrf: true, nome: 'Análise e desenvolvimento de sistemas' },
  '1.02': { nat: '15032', ir: 1.5, csrf: true, nome: 'Programação' },
  '1.03': { nat: '15099', ir: 0, csrf: true, nome: 'Processamento de dados e hospedagem' },
  '1.04': { nat: '15032', ir: 1.5, csrf: true, nome: 'Elaboração de programas de computador' },
  '1.05': { nat: '15099', ir: 0, csrf: true, nome: 'Licenciamento de programas' },
  '1.06': { nat: '15008', ir: 1.5, csrf: true, nome: 'Assessoria e consultoria em informática' },
  '1.07': { nat: '15099', ir: 0, csrf: true, nome: 'Suporte técnico em informática' },
  '1.08': { nat: '15099', ir: 0, csrf: true, nome: 'Planejamento e manutenção de páginas eletrônicas' },
  '4.01': { nat: '15026', ir: 1.5, csrf: true, nome: 'Medicina' },
  '4.02': { nat: '15005', ir: 1.5, csrf: true, nome: 'Análises clínicas e exames' },
  '4.08': { nat: '15039', ir: 1.5, csrf: true, nome: 'Terapia ocupacional, fisioterapia e fonoaudiologia' },
  '4.10': { nat: '15027', ir: 1.5, csrf: true, nome: 'Nutrição' },
  '4.12': { nat: '15028', ir: 1.5, csrf: true, nome: 'Odontologia' },
  '4.16': { nat: '15034', ir: 1.5, csrf: true, nome: 'Psicologia' },
  '5.01': { nat: '15042', ir: 1.5, csrf: true, nome: 'Medicina veterinária' },
  '7.01': { nat: '15019', ir: 1.5, csrf: true, nome: 'Engenharia, arquitetura e urbanismo' },
  '7.02': { inss: true, iss: true, nome: 'Execução de obras (empreitada)' },
  '7.04': { inss: true, iss: true, nome: 'Demolição' },
  '7.05': { inss: true, iss: true, nome: 'Reparação e reforma de edifícios' },
  '7.10': { nat: '15043', ir: 1, csrf: true, inss: true, iss: true, nome: 'Limpeza e conservação de imóveis' },
  '7.11': { nat: '15044', ir: 1, csrf: true, inss: true, nome: 'Decoração e jardinagem' },
  '7.12': { iss: true, nome: 'Controle e tratamento de efluentes' },
  '7.13': { nat: '15043', ir: 1, csrf: true, inss: true, nome: 'Dedetização e higienização' },
  '7.16': { iss: true, nome: 'Florestamento e reflorestamento' },
  '7.17': { iss: true, inss: true, nome: 'Escoramento e contenção' },
  '7.19': { iss: true, inss: true, nome: 'Acompanhamento e fiscalização de obras' },
  '8.01': { nat: '15020', ir: 1.5, csrf: true, nome: 'Ensino regular' },
  '8.02': { nat: '15020', ir: 1.5, csrf: true, nome: 'Treinamento e instrução' },
  '11.02': { nat: '15045', ir: 1, csrf: true, inss: true, iss: true, nome: 'Vigilância e segurança' },
  '11.04': { inss: true, nome: 'Carga, descarga e armazenagem' },
  '14.01': { nat: '15044', ir: 1, csrf: true, nome: 'Manutenção e conservação de máquinas e equipamentos' },
  '14.02': { nat: '15044', ir: 1, csrf: true, nome: 'Assistência técnica' },
  '14.06': { nat: '15044', ir: 1, csrf: true, nome: 'Instalação e montagem de equipamentos' },
  '17.01': { nat: '15008', ir: 1.5, csrf: true, nome: 'Assessoria e consultoria' },
  '17.02': { nat: '15099', ir: 0, csrf: true, nome: 'Apoio administrativo' },
  '17.05': { nat: '15046', ir: 1, csrf: true, inss: true, iss: true, nome: 'Fornecimento de mão de obra' },
  '17.06': { nat: '15099', ir: 0, csrf: false, nome: 'Propaganda e publicidade' },
  '17.09': { nat: '15011', ir: 1.5, csrf: true, nome: 'Perícias, laudos e análises técnicas' },
  '17.10': { iss: true, nome: 'Planejamento e organização de eventos' },
  '17.12': { nat: '15003', ir: 1.5, csrf: true, nome: 'Administração de bens e negócios' },
  '17.13': { nat: '15025', ir: 1.5, csrf: true, nome: 'Leilão' },
  '17.14': { nat: '15004', ir: 1.5, csrf: true, nome: 'Advocacia' },
  '17.16': { nat: '15010', ir: 1.5, csrf: true, nome: 'Auditoria' },
  '17.19': { nat: '15015', ir: 1.5, csrf: true, nome: 'Contabilidade' },
  '17.20': { nat: '15017', ir: 1.5, csrf: true, nome: 'Consultoria econômica ou financeira' },
  '17.21': { nat: '15021', ir: 1.5, csrf: true, nome: 'Estatística' },
  '32.01': { nat: '15016', ir: 1.5, csrf: true, nome: 'Desenho técnico' },
  '35.01': { nat: '15037', ir: 1.5, csrf: true, nome: 'Relações públicas' },
  '3.05': { iss: true, nome: 'Cessão de andaimes e estruturas' },
  '7.09': { iss: true, nome: 'Coleta e tratamento de resíduos' },
};
// ISS retido pelo tomador pessoa jurídica (LC 116/2003, art. 6º, §2º, II) — o município pode ampliar a lista
export const ISS_TOMADOR = ['3.05', '7.02', '7.04', '7.05', '7.09', '7.10', '7.12', '7.16', '7.17', '7.19', '11.02', '17.05', '17.10'];
export const CODIGOS = {
  ir: { darf: '1708', reinf: '170806', nome: 'IRRF' }, csrf: { darf: '5952', reinf: '595207', nome: 'PIS/COFINS/CSLL' },
};
export const NATUREZAS = {
  15003: 'Administração de bens ou negócios', 15004: 'Advocacia', 15005: 'Análise clínica laboratorial', 15008: 'Assessoria e consultoria técnica', 15010: 'Auditoria', 15011: 'Avaliação e perícia',
  15015: 'Contabilidade', 15016: 'Desenho técnico', 15017: 'Economia', 15019: 'Engenharia', 15020: 'Ensino e treinamento', 15021: 'Estatística', 15025: 'Leilão', 15026: 'Medicina',
  15027: 'Nutrição e dietética', 15028: 'Odontologia', 15032: 'Programação', 15034: 'Psicologia e psicanálise', 15037: 'Relações públicas', 15039: 'Terapia ocupacional', 15042: 'Veterinária',
  15043: 'Limpeza', 15044: 'Conservação/manutenção', 15045: 'Segurança, vigilância e transporte de valores', 15046: 'Locação de mão de obra', 15099: 'Demais serviços técnicos e administrativos',
};
const fmt = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Para uma NFS-e tomada: o que deveria ter sido retido e não foi
export function varrerNota(x, ctx = {}) {
  const t = TABELA_SERVICOS[x.subitem]; const out = [];
  const sn = x.prest.sn && x.prest.sn !== 'Não optante'; const mei = x.prest.sn === 'MEI';
  const base = x.vServ || 0;
  if (!t || base <= 0) return out;
  if (t.ir && !sn) { const v = r2(base * t.ir / 100); if (!x.irrf && v > 10) out.push({ trib: 'IRRF', valor: v, aliq: t.ir, base: `RIR/2018, art. ${t.ir === 1 ? '716' : '714'} · DARF 1708`, nat: t.nat }); }
  const csrfFeita = (x.csrf || 0) + (x.pis || 0) + (x.cofins || 0) + (x.csll || 0);
  if (t.csrf && !sn) { const v = r2(base * 0.0465); if (!csrfFeita && v > 10) out.push({ trib: 'PIS/COFINS/CSLL', valor: v, aliq: 4.65, base: 'Lei 10.833/2003, art. 30 · DARF 5952', nat: t.nat }); }
  if (t.inss && !mei && !x.inss) {
    // Simples: só os serviços do Anexo IV (construção, limpeza, vigilância) sofrem retenção — LC 123/2006, art. 18, §5º-C
    if (!sn || ['7.02', '7.04', '7.05', '7.10', '7.13', '11.02', '7.17', '7.19'].includes(x.subitem)) out.push({ trib: 'INSS', valor: r2(base * 0.11), aliq: 11, base: 'Lei 8.212/1991, art. 31 (cessão de mão de obra / empreitada)' + (sn ? ' · Simples Anexo IV' : ''), confira: true });
  }
  if (ISS_TOMADOR.includes(x.subitem) && !x.issRetido && x.tribISS !== 'Exportação' && x.vISS > 0) out.push({ trib: 'ISS', valor: x.vISS, aliq: x.aliq, base: 'LC 116/2003, art. 6º, §2º, II (confira a lei do município)' });
  return out;
}
export function varredura(notas, ctx = {}) {
  return notas.filter((x) => x.tipo === 'tomada').map((x) => ({ x, falta: varrerNota(x, ctx) })).filter((r) => r.falta.length);
}
// Linhas da EFD-Reinf a partir das tomadas: R-2010 (INSS retido) e R-4020 (IRRF e PIS/COFINS/CSLL)
export function linhasReinf(notas) {
  const tom = notas.filter((x) => x.tipo === 'tomada');
  const r2010 = tom.filter((x) => x.inss > 0).map((x) => ({ cnpj: x.prest.cnpj, nome: x.prest.nome, numero: x.numero, emissao: x.emissao, bruto: x.vServ, base: x.vServ, inss: x.inss, subitem: x.subitem }));
  const r4020 = tom.filter((x) => x.irrf > 0 || ((x.csrf ?? 0) || x.pis + x.cofins + x.csll) > 0).map((x) => {
    const t = TABELA_SERVICOS[x.subitem];
    return { cnpj: x.prest.cnpj, nome: x.prest.nome, numero: x.numero, data: x.emissao, rendimento: x.vServ, irrf: x.irrf, csrf: r2((x.csrf ?? 0) || x.pis + x.cofins + x.csll), nat: t?.nat || '', natNome: t?.nat ? NATUREZAS[t.nat] || '' : '', subitem: x.subitem };
  });
  return { r2010, r4020 };
}
export { fmt };
