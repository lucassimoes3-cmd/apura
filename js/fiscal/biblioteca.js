// apura. — Biblioteca fiscal: os manuais por segmento viram regras com base legal, vigência e nível.
// Nível: 'auto' (aplica sozinho), 'cond' (sugere e pergunta), 'bloq' (não mexe e explica).
// Toda regra nova entra como sugestão; só vira automática depois de aprovada no Mestre (parametros.biblioteca_aprovadas).

import { feriadosDoAno } from '../feriados.js';

export const NIVEIS = { auto: 'Automático', cond: 'Condicional', bloq: 'Bloqueio' };
export const TRIBUTOS = ['ICMS', 'ST', 'PIS/COFINS', 'IRPJ/CSLL', 'IPI', 'ISS', 'IBS/CBS', 'SPED'];

// ------------------------------------------------------------ segmentos
// base: segmento geral que o específico complementa (o específico prevalece quando tem regra própria)
export const SEGMENTOS = [
  { id: 'comercio', nome: 'Comércio geral', grupo: 'Comércio', manual: 'Manual_Geral_Comercio_Paraiba_2026.pdf', cor: '#1F4B8F',
    resumo: ['Varejo, atacado e e-commerce: entradas, saídas e apuração estadual e federal.', 'A finalidade da compra decide o CFOP e o crédito: revenda (1102/2102), ST (1403/2403), uso e consumo (1556/2556), ativo (1551/2551).', 'Alíquota interna modal da PB: 20% desde 2024; cesta básica relacionada a 18% (não é redução de base).', 'O CST do XML é dado de origem: na EFD vale a ótica de quem escritura.'] },
  { id: 'supermercado', base: 'comercio', nome: 'Supermercados e mercadinhos', grupo: 'Comércio', manual: 'Manual_Supermercados_Mercadinhos_Paraiba_2026.pdf', cor: '#1E8A55',
    resumo: ['Varejo com açougue, hortifruti, padaria interna, bebidas e utilidades.', 'ICMS-ST e PIS/COFINS monofásico são eixos independentes.', 'Cesta básica a 18% (art. 11, XIII, Lei 6.379/96): não gerar CST 20 por isso.', 'Hortifruti e alguns alimentos podem ser isentos; não liberar isenção pelo nome comercial.'] },
  { id: 'farmacia', base: 'comercio', nome: 'Farmácias e drogarias', grupo: 'Comércio', manual: 'Manual_Farmacias_Drogarias_Paraiba_2026.pdf', cor: '#2E7DD7',
    resumo: ['Medicamentos com ST pelo Decreto 38.023/2017 e base pelo PMC quando aplicável.', 'PIS/COFINS monofásico (Lei 10.147/2000): revenda com alíquota zero (CST 04).', 'Perfumaria e higiene não herdam a regra de medicamento sem conferir o NCM.', 'Manipulação tem regras próprias.'] },
  { id: 'autopecas', base: 'comercio', nome: 'Autopeças', grupo: 'Comércio', manual: 'Manual_Autopecas_Paraiba_2026.pdf', cor: '#E0A12B',
    resumo: ['ST de autopeças depende da lista estadual e da aplicação automotiva (Convênio 142/18 e RICMS/PB art. 390).', 'Monofásico federal de autopeças (Lei 10.485/2002) é independente da ST.', 'Exceção PB/SP do CEST 01.015.00: incluída em 01/01/2026 e revogada a partir de 01/10/2026.', 'Ferramentas, acessórios e produtos de limpeza não são automaticamente ST nem monofásicos.'] },
  { id: 'restaurante', base: 'comercio', nome: 'Restaurantes, bares e lanchonetes', grupo: 'Comércio', manual: 'Manual_Fiscal_Restaurantes_Paraiba_2026.pdf', cor: '#D64545',
    resumo: ['Carga de 2,4% do ICMS no fornecimento de refeições (Decreto 33.657/2012), confirmada até 31/12/2026.', 'No 2,4%: estorno de débito (PB030005) e de crédito (PB010007) na apuração; créditos vedados, inclusive ativo, energia e uso e consumo.', 'Bebidas ST ficam fora do benefício; bebidas frias revendidas podem ter PIS/COFINS a alíquota zero (Lei 13.097/2015, art. 28).', 'Taxa de serviço e gorjeta: separar e informar; não é receita quando repassada aos empregados.'] },
  { id: 'industria', nome: 'Indústria geral', grupo: 'Indústria', manual: 'Manual_Geral_Industrias_Paraiba_2026.pdf', cor: '#4C5B73',
    resumo: ['Núcleo comum das indústrias: matéria-prima, embalagem e intermediário (1101/2101) dão crédito quando documentados.', 'Uso e consumo sem crédito em 2026 (LC 87/96, art. 33, I); ativo pelo CIAP em 48 parcelas.', 'Insumo com ST de outra UF: exceção do Decreto 38.928/2018, art. 9º, III, quando não comercializa o mesmo item.', 'IPI, PIS/COFINS e crédito são eixos separados.'] },
  { id: 'sorvetes', base: 'industria', nome: 'Indústria de sorvetes e açaí', grupo: 'Indústria', manual: 'Manual_Industria_Sorvetes_Acai_Paraiba_2026.pdf', cor: '#C2569B',
    resumo: ['Sorvete e picolé: NCM 2105.00, CEST 23.001.00 quando enquadrado.', 'Preparado para máquina: CEST 23.002.00 só quando for realmente preparado para sorvete.', 'Polpa de açaí não é automaticamente sorvete.', 'Leite, açúcar, polpa, pote e tampa incorporados ao produto: 1101/2101.'] },
  { id: 'concreto', base: 'industria', nome: 'Indústria de concreto', grupo: 'Indústria', manual: 'Manual_Industria_Concreto_Paraiba_2026.pdf', cor: '#7A8699',
    resumo: ['A primeira decisão é a natureza: venda de mercadoria ou concreto por empreitada (Súmula 167 do STJ).', 'Cimento (2523, CEST 05.001.00) tem ST interestadual própria (Decreto 34.801/2014).', 'Insumo com ST: exceção do art. 9º, III, do Decreto 38.928/2018 só com prova da aplicação industrial.'] },
  { id: 'plasticos', base: 'industria', nome: 'Indústria de plásticos', grupo: 'Indústria', manual: 'Manual_Industria_Plasticos_Paraiba_2026.pdf', cor: '#0E8F8F',
    resumo: ['Regime especial com carga mensal de 1% (Decreto 40.212/2020) só com TARE e vigência.', 'Separar resíduos (3915) de resina recuperada.', 'Industrialização por encomenda tem CFOP próprio (5901/5902/5124); não converter remessa em compra.'] },
  { id: 'maquinas', base: 'industria', nome: 'Indústria de máquinas e equipamentos', grupo: 'Indústria', manual: 'Manual_Industria_Maquinas_Equipamentos_Paraiba_2026.pdf', cor: '#8A5A2B',
    resumo: ['Redução de base pelo Convênio 52/91 apenas para os itens dos anexos.', 'Energia e frete podem gerar crédito industrial quando vinculados à produção.', 'Separar perda normal de produção de baixa extraordinária (estorno).'] },
  { id: 'construcao', nome: 'Construção civil e incorporação', grupo: 'Construção', manual: 'Manual_Construcao_Civil_RET_Paraiba_2026.pdf', cor: '#B7700B',
    resumo: ['RET da incorporação: 4% sobre a receita mensal recebida (1% no interesse social), Lei 10.931/2004, art. 4º.', 'Receitas do RET e receitas comuns em controles separados.', 'Construção por empreitada é ISS (LC 116, item 7.02); materiais produzidos fora do local podem ser ICMS.'] },
  // 1.31: segmentos genéricos — sem manual próprio; os de comércio e indústria herdam as regras do segmento geral
  { id: 'atacado', base: 'comercio', nome: 'Atacado e distribuição', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'materiais', base: 'comercio', nome: 'Materiais de construção', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'vestuario', base: 'comercio', nome: 'Roupas, calçados e acessórios', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'eletronicos', base: 'comercio', nome: 'Eletrônicos, informática e celulares', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'moveis_loja', base: 'comercio', nome: 'Móveis e eletrodomésticos', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'cosmeticos', base: 'comercio', nome: 'Cosméticos e perfumaria', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'bebidas', base: 'comercio', nome: 'Bebidas e distribuidora', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'petshop', base: 'comercio', nome: 'Pet shop e agropecuária', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'combustiveis', base: 'comercio', nome: 'Postos de combustível', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'ecommerce', base: 'comercio', nome: 'Loja virtual (e-commerce)', grupo: 'Comércio', generico: true, cor: '#1F4B8F', resumo: ['Segue as regras do Comércio geral (sem manual próprio): confira a ST e o monofásico pelo NCM de cada produto.'] },
  { id: 'ind_alimentos', base: 'industria', nome: 'Alimentos e bebidas', grupo: 'Indústria', generico: true, cor: '#4C5B73', resumo: ['Segue as regras da Indústria geral (sem manual próprio): matéria-prima, embalagem e intermediário dão crédito quando documentados.'] },
  { id: 'ind_confeccao', base: 'industria', nome: 'Confecção e têxtil', grupo: 'Indústria', generico: true, cor: '#4C5B73', resumo: ['Segue as regras da Indústria geral (sem manual próprio): matéria-prima, embalagem e intermediário dão crédito quando documentados.'] },
  { id: 'ind_moveis', base: 'industria', nome: 'Móveis e madeira', grupo: 'Indústria', generico: true, cor: '#4C5B73', resumo: ['Segue as regras da Indústria geral (sem manual próprio): matéria-prima, embalagem e intermediário dão crédito quando documentados.'] },
  { id: 'ind_grafica', base: 'industria', nome: 'Gráfica e embalagens', grupo: 'Indústria', generico: true, cor: '#4C5B73', resumo: ['Segue as regras da Indústria geral (sem manual próprio): matéria-prima, embalagem e intermediário dão crédito quando documentados.'] },
  { id: 'ind_metal', base: 'industria', nome: 'Metalúrgica e serralheria', grupo: 'Indústria', generico: true, cor: '#4C5B73', resumo: ['Segue as regras da Indústria geral (sem manual próprio): matéria-prima, embalagem e intermediário dão crédito quando documentados.'] },
  { id: 'servicos', nome: 'Serviços em geral', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'liberais', nome: 'Escritórios e profissionais liberais (contabilidade, advocacia, consultoria)', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'saude_clinica', nome: 'Clínicas e consultórios médicos', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'fisioterapia', nome: 'Fisioterapia, enfermagem e home care', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'odontologia', nome: 'Odontologia', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'psicologia', nome: 'Psicologia, nutrição e terapias', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'laboratorio', nome: 'Laboratórios e exames de imagem', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'educacao', nome: 'Educação (escolas e cursos)', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'tecnologia', nome: 'Tecnologia e software', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'transporte', nome: 'Transporte e logística', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Frete intermunicipal e interestadual paga ICMS (não ISS): confira o CT-e. Transporte dentro do município é ISS.'] },
  { id: 'beleza', nome: 'Beleza e estética', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'academia', nome: 'Academias', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'hotelaria', nome: 'Hotéis, pousadas e turismo', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Serviço paga ISS ao município (LC 116/2003): o apura. não aplica regras automáticas de ICMS. No Simples, confira o Anexo III ou V e o fator R.'] },
  { id: 'oficina', nome: 'Oficinas e manutenção', grupo: 'Serviços', generico: true, cor: '#5B6B8C', resumo: ['Mão de obra é ISS (LC 116, item 14.01); as peças vendidas na mesma nota seguem as regras do comércio.'] },
  { id: 'rural', nome: 'Produtor rural e agronegócio', grupo: 'Outros', generico: true, cor: '#6B7180', resumo: ['Sem manual próprio: confira as regras de ICMS do produtor rural e a contribuição sobre a receita da produção.'] },
  { id: 'entidade', nome: 'Associações e entidades sem fins lucrativos', grupo: 'Outros', generico: true, cor: '#6B7180', resumo: ['Sem manual próprio: confira imunidade ou isenção e as obrigações acessórias da entidade.'] },
  { id: 'outro', nome: 'Outro segmento', grupo: 'Outros', generico: true, cor: '#6B7180', resumo: ['Sem regras automáticas: o apura. usa só as regras gerais do regime da empresa.'] },
];
// FAIN e TARE: não é segmento, vale por cima de qualquer um
export const REGIME_ESPECIAL = { id: 'fain_tare', nome: 'FAIN, TARE e regimes especiais', manual: 'Manual_FAIN_TARE_Paraiba_2026.pdf', cor: '#6E56CF',
  resumo: ['FAIN é incentivo do empreendimento, não alíquota de produto; TARE formaliza condições e nem todo TARE é FAIN.', 'Teto de 74,25% sobre o ICMS normal mensal; não acumula com outro benefício.', 'Produto novo (mudança nos 4 primeiros dígitos do NCM) não entra automaticamente.', 'Sem ato, vigência ou evidência: bloqueio.'] };

export const GRUPOS_SEG = ['Comércio', 'Indústria', 'Construção', 'Serviços', 'Outros'];
export const segmento = (id) => SEGMENTOS.find((s) => s.id === id) || null;
export const cadeia = (id) => { const s = segmento(id); return s ? (s.base ? [s.base, s.id] : [s.id]) : []; };

// ------------------------------------------------------------ perguntas do cadastro (por segmento)
export const PERGUNTAS = {
  comum: [
    { id: 'regime_pc', texto: 'Regime do PIS/COFINS', tipo: 'opcoes', opcoes: [['cumulativo', 'Cumulativo (Presumido)'], ['nao_cumulativo', 'Não cumulativo (Real)'], ['simples', 'Simples Nacional']] },
    { id: 'fain', texto: 'Tem FAIN, TARE ou outro regime especial?', tipo: 'sim_nao', ajuda: 'Cadastre os detalhes em "Regime especial".' },
  ],
  restaurante: [
    { id: 'beneficio_24', texto: 'Usa o benefício da carga de 2,4% do ICMS?', tipo: 'sim_nao', ajuda: 'Decreto 33.657/2012. Não vale para optantes do Simples.' },
    { id: 'taxa_servico', texto: 'Cobra taxa de serviço ou gorjeta nas notas?', tipo: 'sim_nao' },
    { id: 'delivery', texto: 'Faz entregas (delivery) com embalagem própria?', tipo: 'sim_nao' },
  ],
  supermercado: [
    { id: 'padaria', texto: 'Tem padaria ou rotisseria com produção própria?', tipo: 'sim_nao' },
    { id: 'acougue', texto: 'Tem açougue com transformação (temperados, moídos)?', tipo: 'sim_nao' },
  ],
  farmacia: [
    { id: 'manipulacao', texto: 'Faz manipulação?', tipo: 'sim_nao' },
    { id: 'distribuidor', texto: 'Também atua como distribuidor?', tipo: 'sim_nao' },
  ],
  autopecas: [
    { id: 'oficina', texto: 'Presta serviço de oficina (mão de obra)?', tipo: 'sim_nao', ajuda: 'Serviço é ISS (LC 116, item 14.01).' },
    { id: 'filial_pe', texto: 'Transfere mercadorias com filial em outro estado?', tipo: 'sim_nao' },
  ],
  industria: [
    { id: 'revende_insumo', texto: 'Revende algum item que também usa como matéria-prima?', tipo: 'sim_nao', ajuda: 'Muda a exceção de ST do insumo (Decreto 38.928/2018, art. 9º, III).' },
    { id: 'ipi', texto: 'É contribuinte do IPI?', tipo: 'sim_nao' },
  ],
  sorvetes: [{ id: 'varejo_proprio', texto: 'Tem filiais varejistas (sorveterias) próprias?', tipo: 'sim_nao' }],
  concreto: [{ id: 'empreitada', texto: 'Fornece concreto por empreitada (com aplicação na obra)?', tipo: 'sim_nao', ajuda: 'Súmula 167 do STJ: empreitada é ISS.' }],
  plasticos: [{ id: 'carga_1', texto: 'Tem o regime de carga de 1% (Decreto 40.212/2020)?', tipo: 'sim_nao' }, { id: 'encomenda', texto: 'Faz industrialização por encomenda?', tipo: 'sim_nao' }],
  maquinas: [{ id: 'conv52', texto: 'Vende itens com redução do Convênio 52/91?', tipo: 'sim_nao' }],
  construcao: [{ id: 'ret', texto: 'É optante do RET (incorporação)?', tipo: 'sim_nao' }, { id: 'interesse_social', texto: 'Algum empreendimento de interesse social (RET 1%)?', tipo: 'sim_nao' }],
};
export const perguntasDe = (seg) => [...PERGUNTAS.comum, ...cadeia(seg).flatMap((s) => PERGUNTAS[s] || [])];

// ------------------------------------------------------------ regras
const R = (seg, id, tributo, titulo, base, nivel, texto, extra = {}) => ({ seg, id: seg + '.' + id, tributo, titulo, base, nivel, texto, ...extra });
export const REGRAS = [
  // comércio geral
  R('comercio', 'cfop_finalidade', 'ICMS', 'CFOP de entrada pela finalidade, não pelo CFOP do fornecedor', 'Convênio SINIEF s/nº/1970 (tabela CFOP)', 'auto', 'Revenda 1102/2102, revenda ST 1403/2403, uso e consumo 1556/2556 (1407/2407 com ST), ativo 1551/2551 (1406/2406 com ST).', { onde: ['sped', 'auditoria'] }),
  R('comercio', 'uso_sem_credito', 'ICMS', 'Uso e consumo sem crédito de ICMS em 2026', 'LC 87/1996, art. 33, I', 'auto', 'Crédito de uso e consumo só a partir de 2033.', { onde: ['sped', 'auditoria'], vigencia: { fim: '2032-12-31' } }),
  R('comercio', 'aliq_modal', 'ICMS', 'Alíquota interna modal de 20% na PB', 'Lei 6.379/1996, art. 11; Decreto 44.677/2023', 'auto', 'Desde 01/01/2024, com exceções do art. 11 (cesta básica a 18%).', { onde: ['auditoria', 'compras'], vigencia: { ini: '2024-01-01' } }),
  R('comercio', 'aliq_inter', 'ICMS', 'Alíquota interestadual de 7%, 12% ou 4% (importados)', 'Resoluções do Senado 22/1989 e 13/2012', 'auto', 'Crédito acima da alíquota interestadual não é admitido.', { onde: ['auditoria', 'sped', 'compras'] }),
  R('comercio', 'simples_credito', 'ICMS', 'Fornecedor do Simples: crédito limitado ao informado', 'LC 123/2006, art. 23', 'cond', 'Só o ICMS efetivamente informado na nota, para comercialização ou industrialização. Nunca presumir 7%, 12% ou 20%.', { onde: ['sped', 'compras', 'auditoria'] }),
  R('comercio', 'csosn', 'SPED', 'CSOSN do fornecedor não vira CST por troca de dígitos', 'Guia Prático EFD ICMS/IPI', 'auto', 'O CST na EFD segue a ótica do declarante.', { onde: ['sped', 'auditoria'] }),
  R('comercio', 'st_cest', 'ST', 'CEST sozinho não comprova ST', 'Convênio ICMS 142/2018; RICMS/PB, art. 390 e Anexo 05', 'cond', 'Exige NCM, descrição, segmento e legislação do destino.', { onde: ['sped', 'fronteira', 'auditoria'] }),
  R('comercio', 'pc_presumido', 'PIS/COFINS', 'Presumido: cumulativo a 0,65% e 3%, sem crédito', 'Lei 9.718/1998', 'auto', 'Base: receita bruta. Monofásicos (CST 04) e alíquota zero (CST 06) saem da base.', { onde: ['contrib'] }),
  R('comercio', 'pc_real', 'PIS/COFINS', 'Real: não cumulativo a 1,65% e 7,6%, com créditos', 'Leis 10.637/2002 e 10.833/2003, art. 3º', 'auto', 'Créditos de mercadorias para revenda, insumos, energia, aluguel PJ, frete e ativo, conforme o art. 3º.', { onde: ['contrib'] }),
  R('comercio', 'tema69', 'PIS/COFINS', 'ICMS destacado fora da base do PIS/COFINS', 'STF, Tema 69; Lei 14.592/2023', 'cond', 'Na saída, excluir o ICMS destacado. Benefício com estorno de débito: o apura mostra destacado × efetivo e você escolhe.', { onde: ['contrib'] }),
  R('comercio', 'st_nao_cst05', 'PIS/COFINS', 'ST de ICMS não torna a receita isenta de PIS/COFINS', 'Tabela CST da EFD-Contribuições', 'auto', 'CFOP 5405 continua tributado (CST 01), salvo monofásico ou alíquota zero.', { onde: ['contrib', 'auditoria'] }),
  R('comercio', 'lc224', 'PIS/COFINS', 'Redução linear de benefícios fiscais', 'LC 224/2025', 'cond', 'Verificar se o incentivo federal (alíquota zero, por exemplo) sofre a redução linear. O apura calcula a diferença e pergunta.', { onde: ['contrib'] }),
  R('comercio', 'presuncao_irpj', 'IRPJ/CSLL', 'Presunção de 8% (IRPJ) e 12% (CSLL) na venda de mercadorias', 'Lei 9.249/1995, arts. 15 e 20', 'auto', 'Serviços distintos: 32%. LC 224/2025 elevou a presunção em 10% sobre a parte da receita acima de R$ 5 milhões/ano.', { onde: ['apuracao'] }),
  // supermercado
  R('supermercado', 'cesta18', 'ICMS', 'Cesta básica a 18% não é redução de base', 'Lei 6.379/1996, art. 11, XIII e § 7º', 'auto', 'Arroz, feijão, fava, café torrado e moído, flocos e fubá de milho, óleos de soja e algodão, margarina, pão e frango. Não gerar CST 20 por isso.', { onde: ['sped', 'auditoria'] }),
  R('supermercado', 'hortifruti', 'ICMS', 'Hortifruti em estado natural pode ser isento', 'RICMS/PB, art. 5º, XVII', 'cond', 'Processados, sucos, conservas e misturas não herdam a isenção.', { onde: ['sped', 'auditoria'] }),
  R('supermercado', 'alimentos_zero', 'PIS/COFINS', 'Alimentos com alíquota zero de PIS/COFINS', 'Lei 10.925/2004, art. 1º; Lei 10.865/2004, art. 28', 'cond', 'Arroz, feijão, leite, queijos, carnes, frutas, hortaliças e ovos, por NCM. Conferir a redução linear da LC 224/2025.', { onde: ['contrib'] }),
  R('supermercado', 'padaria', 'ICMS', 'Padaria e rotisseria: produção própria separada da revenda', 'RIPI, art. 5º, I; RICMS/PB', 'cond', 'Insumos da produção não são revenda; benefício de restaurante não se estende à padaria.', { onde: ['sped'] }),
  R('supermercado', 'bebidas_frias', 'PIS/COFINS', 'Bebidas frias na revenda varejista', 'Lei 13.097/2015, arts. 17, 28 e 29', 'cond', 'Água, refrigerante e cerveja (2201, 2202, 2203): alíquota zero na revenda varejista elegível (CST 06).', { onde: ['contrib'] }),
  // farmácia
  R('farmacia', 'monofasico', 'PIS/COFINS', 'Medicamentos e perfumaria: monofásico', 'Lei 10.147/2000', 'auto', 'Revenda com CST 04 (alíquota zero) para os NCMs da lei: 3001, 3003, 3004, 3303 a 3307, 3401 e outros.', { onde: ['contrib', 'auditoria'] }),
  R('farmacia', 'st_medicamentos', 'ST', 'Medicamentos com ST e base pelo PMC', 'Decreto 38.023/2017; Decreto 39.224/2019', 'cond', 'Conferir lista CMED, tipo (referência, genérico, similar) e vigência.', { onde: ['fronteira', 'sped'] }),
  R('farmacia', 'perfumaria', 'ST', 'Perfumaria e higiene não herdam a regra de medicamento', 'Anexo XIV do Decreto 38.928/2018', 'cond', 'Conferir NCM, CEST e operação.', { onde: ['sped', 'fronteira'] }),
  // autopeças
  R('autopecas', 'st_lista', 'ST', 'ST de autopeças pela lista e aplicação automotiva', 'Convênio ICMS 142/2018; RICMS/PB, art. 390', 'cond', 'A peça precisa estar na lista e ser de uso automotivo.', { onde: ['fronteira', 'sped'] }),
  R('autopecas', 'monofasico', 'PIS/COFINS', 'Monofásico de autopeças', 'Lei 10.485/2002, arts. 3º e 5º', 'auto', 'Revenda das peças dos anexos com CST 04. Independe da ST de ICMS.', { onde: ['contrib', 'auditoria'] }),
  R('autopecas', 'cest_01015', 'ST', 'Exceção PB/SP do CEST 01.015.00', 'Decreto 47.750/2025; Decreto 48.859/2026', 'cond', 'Vigorou de 01/01/2026 até 30/09/2026 (revogada a partir de 01/10/2026).', { onde: ['fronteira'], vigencia: { ini: '2026-01-01', fim: '2026-09-30' } }),
  R('autopecas', 'oficina_iss', 'ISS', 'Mão de obra de oficina é ISS', 'LC 116/2003, item 14.01', 'auto', 'Separar peças (ICMS) de serviço (ISS).', { onde: ['contrib'] }),
  // restaurante
  R('restaurante', 'carga24', 'ICMS', 'Carga de 2,4% no fornecimento de refeições', 'Decreto 33.657/2012, arts. 1º a 4º; Decreto 47.945/2026, art. 2º, VI', 'cond', 'Estorno de débito (E111 PB030005) e de crédito (E111 PB010007) até a carga efetiva de 2,4%. Vale até 31/12/2026; não presumir renovação.', { onde: ['sped', 'auditoria', 'apuracao'], vigencia: { fim: '2026-12-31' } }),
  R('restaurante', 'vedado_credito', 'ICMS', 'No 2,4% todo crédito é vedado', 'Decreto 33.657/2012, art. 1º, parágrafo único', 'auto', 'Inclusive ativo, energia e uso e consumo. Não zerar o crédito na entrada e estornar de novo.', { onde: ['sped', 'auditoria'] }),
  R('restaurante', 'bebida_st', 'ICMS', 'Bebidas com ST fora do benefício', 'Decreto 33.657/2012', 'cond', 'A portaria de 2016 fala em bebidas em geral; o decreto atual exclui só as com ST. Confirmar com a SEFAZ-PB.', { onde: ['sped', 'apuracao'] }),
  R('restaurante', 'saida_cst00', 'ICMS', 'Saída com CST 00 e ICMS zero no 2,4%', 'Portaria 00182/2016, itens 2.3 e 2.4', 'cond', 'No benefício, o débito é escriturado e estornado na apuração; nota com CST 00 sem ICMS precisa ser conferida no emissor.', { onde: ['auditoria'] }),
  R('restaurante', 'feef', 'ICMS', 'FEEF sem vigência confirmada', 'Lei 10.758/2016; Decreto 36.927/2016', 'bloq', 'Última prorrogação encontrada: 30 meses a partir de maio/2024. Cobrança automática bloqueada.', { onde: ['apuracao'] }),
  R('restaurante', 'bebidas_frias', 'PIS/COFINS', 'Bebidas frias revendidas com alíquota zero', 'Lei 13.097/2015, art. 28', 'cond', 'Água, refrigerante e cerveja revendidos: CST 06, natureza 918 nos M400/M800. Drinks preparados não entram.', { onde: ['contrib'] }),
  R('restaurante', 'taxa_servico', 'PIS/COFINS', 'Taxa de serviço e gorjeta fora da receita', 'CLT, art. 457; LC 214/2025, art. 274', 'cond', 'Quando repassada aos empregados. No IBS/CBS, exclusão até 15%.', { onde: ['contrib', 'auditoria'] }),
  R('restaurante', 'iss_buffet', 'ISS', 'Refeição é ICMS; buffet e organização de festa têm parte de ISS', 'LC 87/1996, art. 2º, I; LC 116/2003, item 17.11', 'auto', 'Segregar as receitas com documentos, sem divisão artificial.', { onde: ['contrib'] }),
  R('restaurante', 'ibs_cbs', 'IBS/CBS', 'Regime específico de bares e restaurantes', 'LC 214/2025, arts. 273 a 276', 'cond', 'Redução de 40% das alíquotas (aplica 60%). Bebidas alcoólicas e revenda sem preparo ficam no regime geral.', { onde: ['apuracao'] }),
  // indústria geral
  R('industria', 'insumo_credito', 'ICMS', 'Matéria-prima, embalagem e intermediário dão crédito', 'LC 87/1996, arts. 19 a 23', 'auto', 'CFOP 1101/2101 (1401/2401 com ST), com documento idôneo e vínculo à produção.', { onde: ['sped', 'auditoria'] }),
  R('industria', 'insumo_st', 'ST', 'Insumo com ST de outra UF: exceção', 'Decreto 38.928/2018, art. 9º, III', 'cond', 'Quando o destinatário não comercializa o mesmo item. Não vale para uso e consumo.', { onde: ['fronteira', 'sped'] }),
  R('industria', 'ciap', 'ICMS', 'Ativo imobilizado pelo CIAP em 48 parcelas', 'LC 87/1996, art. 20, § 5º', 'auto', 'Não tomar crédito integral na entrada.', { onde: ['sped', 'auditoria'] }),
  R('industria', 'energia', 'ICMS', 'Energia e frete da produção', 'LC 87/1996, arts. 20 e 33; RICMS/PB, art. 72', 'cond', 'Energia consumida no processo industrial (1252/2252) e frete de insumo (1352/2352).', { onde: ['sped'] }),
  R('industria', 'pc_insumo', 'PIS/COFINS', 'Crédito de insumo no Real pela essencialidade', 'STJ, Tema 779; IN RFB 2.121/2022', 'cond', 'Limpeza da área produtiva pode entrar; administrativo não.', { onde: ['contrib'] }),
  R('industria', 'ipi_custo', 'IPI', 'IPI de compra não recuperável integra o custo', 'Decreto 7.212/2010 (RIPI)', 'auto', 'Só recupera quem é contribuinte do IPI e para insumo.', { onde: ['compras'] }),
  // sorvetes
  R('sorvetes', 'cest23', 'ST', 'Sorvete (2105.00) e preparado para máquina (CEST 23.002.00)', 'Decreto PB 26.486/2005, art. 1º, § 1º; Decreto 43.888/2023', 'cond', 'Polpa de açaí não é automaticamente sorvete.', { onde: ['sped', 'fronteira'] }),
  R('sorvetes', 'complementos', 'ST', 'Complementos seguem o próprio segmento', 'Convênio ICMS 142/2018', 'auto', 'Granola, coberturas, chocolates e bebidas não viram sorvete por serem vendidos na sorveteria.', { onde: ['sped'] }),
  // concreto
  R('concreto', 'empreitada', 'ISS', 'Concreto por empreitada é ISS', 'STJ, Súmula 167', 'cond', 'Não estender a toda venda de concreto ou pré-moldado.', { onde: ['contrib', 'sped'] }),
  R('concreto', 'cimento_st', 'ST', 'Cimento com ST interestadual própria', 'Decreto PB 34.801/2014', 'cond', 'Posição 2523, CEST 05.001.00. Recolhimento até o dia 9 do mês seguinte por GNRE.', { onde: ['fronteira'] }),
  // plásticos
  R('plasticos', 'carga1', 'ICMS', 'Regime de carga mensal de 1%', 'Decreto PB 40.212/2020', 'bloq', 'Só com TARE e vigência cadastrados em "Regime especial".', { onde: ['apuracao'] }),
  R('plasticos', 'encomenda', 'ICMS', 'Industrialização por encomenda', 'Convênio SINIEF s/nº/1970', 'auto', 'Remessa 5901/6901, retorno 5902/6902, cobrança 5124/6124. Não converter remessa em compra.', { onde: ['sped', 'auditoria'] }),
  // máquinas
  R('maquinas', 'conv52', 'ICMS', 'Redução de base do Convênio 52/91', 'Convênio ICMS 52/1991', 'cond', 'Só para os itens dos anexos I e II, com NCM conferido.', { onde: ['auditoria', 'sped'] }),
  R('maquinas', 'perdas', 'ICMS', 'Perda extraordinária exige estorno', 'LC 87/1996, art. 21; RICMS/PB, arts. 85 a 87', 'cond', 'Perda normal da produção é diferente de baixa extraordinária.', { onde: ['sped'] }),
  // construção
  R('construcao', 'ret4', 'IRPJ/CSLL', 'RET: 4% sobre a receita recebida', 'Lei 10.931/2004, art. 4º', 'cond', 'Unifica IRPJ, CSLL, PIS e COFINS do empreendimento afetado. 1% no interesse social.', { onde: ['contrib', 'apuracao'] }),
  R('construcao', 'ret_separado', 'PIS/COFINS', 'Receita do RET separada das comuns', 'Lei 10.931/2004', 'auto', 'Créditos e prejuízos do RET não compensam receitas comuns.', { onde: ['contrib'] }),
  R('construcao', 'iss_obra', 'ISS', 'Obra por empreitada é ISS', 'LC 116/2003, item 7.02; Súmula Vinculante 31', 'auto', 'Material produzido fora do local da obra pode ser ICMS.', { onde: ['contrib'] }),
  // FAIN / TARE (vale para qualquer segmento com o regime cadastrado)
  R('fain_tare', 'teto', 'ICMS', 'FAIN: teto de 74,25% do ICMS normal mensal', 'Lei 6.000/1994; Decreto 17.252/1994, art. 1º, § 2º', 'bloq', 'Percentual efetivo só pelo ato de concessão cadastrado. Não acumula com outro benefício (§ 5º).', { onde: ['apuracao'] }),
  R('fain_tare', 'ncm_novo', 'ICMS', 'Produto novo não entra automaticamente no FAIN', 'Decreto 17.252/1994, art. 3º, § 9º (Decreto 47.898/2026)', 'bloq', 'Mudança nos 4 primeiros dígitos do NCM exige projeto.', { onde: ['apuracao', 'auditoria'] }),
];
export const regrasDe = (seg, onde) => REGRAS.filter((r) => (r.seg === 'fain_tare' ? false : cadeia(seg).includes(r.seg)) && (!onde || (r.onde || []).includes(onde)));
export function nivelEfetivo(r, aprovadas = []) { return r.nivel === 'cond' && aprovadas.includes(r.id) ? 'auto' : r.nivel; }
export function vigente(r, data) { const d = String(data || '').slice(0, 10); const v = r.vigencia || {}; return (!v.ini || d >= v.ini) && (!v.fim || d <= v.fim); }

// ------------------------------------------------------------ PIS/COFINS por NCM (prefixos; conferir sempre a descrição)
export const NCM_PC = {
  bebidas_frias: { cst: '06', nat: '918', nome: 'Bebidas frias (Lei 13.097/2015, art. 28)', pref: ['2201', '2202', '2203', '21069010'] },
  monofasico_farma: { cst: '04', nome: 'Monofásico farmacêutico (Lei 10.147/2000)', pref: ['3001', '3003', '3004', '30021', '30022', '300510', '300630', '300660', '3303', '3304', '3305', '3306', '3307', '34011190', '34012010', '96032100'] },
  monofasico_auto: { cst: '04', nome: 'Monofásico de autopeças (Lei 10.485/2002)', pref: ['4011', '4013', '8407', '8408', '8409', '8413', '8421', '8431', '8433', '8481', '8482', '8483', '8507', '8511', '8512', '8527', '8536', '8539', '8544', '8707', '8708', '9029', '9032'] },
  alimentos_zero: { cst: '06', nat: '102', nome: 'Alimentos com alíquota zero (Leis 10.925/2004 e 10.865/2004)', pref: ['0201', '0202', '0203', '0204', '0206', '0207', '0210', '0302', '0303', '0304', '0401', '0402', '0406', '0407', '0701', '0702', '0703', '0704', '0705', '0706', '0707', '0708', '0709', '0710', '0713', '0714', '0803', '0804', '0805', '0806', '0807', '0808', '0809', '0810', '1006', '11062', '15079011', '19012000'] },
};
export function classePC(ncm, seg) {
  const n = String(ncm || '').replace(/\D/g, '');
  if (!n) return null;
  const tem = (k) => NCM_PC[k].pref.some((p) => n.startsWith(p));
  const cad = cadeia(seg);
  if (tem('bebidas_frias')) return 'bebidas_frias';
  if (tem('monofasico_farma') && (cad.includes('farmacia') || cad.includes('supermercado') || cad.includes('comercio'))) return 'monofasico_farma';
  if (tem('monofasico_auto') && cad.includes('autopecas')) return 'monofasico_auto';
  if (tem('alimentos_zero') && !cad.includes('restaurante')) return 'alimentos_zero';
  return null;
}

// ------------------------------------------------------------ dicas de classificação das entradas por segmento
// tipo = id dos TIPOS do SPED Fiscal (revenda, insumo, uso_*, ativo...)
export const DICAS = {
  restaurante: [
    { re: /\b(carne|frango|peixe|camar|arroz|feij|farinh|oleo|azeite|tempero|sal\b|acucar|leite|queijo|manteiga|ovo|hortali|tomate|cebola|batata|massa|molho)/i, tipo: 'insumo', motivo: 'Ingrediente do preparo das refeições.' },
    { re: /\b(cerveja|refriger|agua min|suco pronto|energetico)/i, tipo: 'revenda', motivo: 'Bebida revendida sem preparo.' },
    { re: /\b(pote|tampa|sacola|embalagem|marmitex|guardanapo|copo desc)/i, tipo: 'insumo', motivo: 'Embalagem que acompanha a refeição vendida (avaliar).' },
    { re: /\b(detergente|desinfet|luva|uniforme|avental|touca)/i, tipo: 'uso_epi', motivo: 'Limpeza e proteção: uso e consumo, sem crédito no 2,4%.' },
    { re: /\b(fogao|freezer|geladeira|forno|chapa|fritadeira)/i, tipo: 'imob_adm', motivo: 'Equipamento: ativo, sem CIAP no 2,4%.' },
  ],
  supermercado: [
    { re: /\b(farinha de trigo|fermento|margarina)/i, tipo: 'insumo', motivo: 'Insumo da padaria própria (se houver produção).' },
    { re: /\b(sacola|bobina|etiqueta)/i, tipo: 'uso_escrit', motivo: 'Material de loja: uso e consumo.' },
  ],
  farmacia: [{ re: /\b(seringa|algod|luva proc)/i, tipo: 'revenda', motivo: 'Material vendido no balcão: revenda.' }],
  industria: [
    { re: /\b(materia.?prima|resina|polimero|insumo|embalagem|rotulo)/i, tipo: 'insumo', motivo: 'Integra o produto fabricado.' },
    { re: /\b(lubrific|graxa|rolamento|correia)/i, tipo: 'uso_maq', motivo: 'Peças e lubrificação de máquinas: uso e consumo (intermediário só com prova).' },
    { re: /\b(ferramenta)/i, tipo: 'uso_manut', motivo: 'Manutenção: uso e consumo.' },
  ],
  sorvetes: [{ re: /\b(leite|acucar|polpa|acai|estabiliz|pote|tampa|palito)/i, tipo: 'insumo', motivo: 'Matéria-prima ou embalagem do sorvete (1101/2101).' }],
  concreto: [{ re: /\b(cimento|areia|brita|aditivo|aco\b|vergalh)/i, tipo: 'insumo', motivo: 'Matéria-prima do concreto e pré-moldados.' }],
  plasticos: [{ re: /\b(resina|pead|pebd|polipropil|pet\b|masterbatch|pigmento)/i, tipo: 'insumo', motivo: 'Resina ou aditivo da fabricação.' }],
  maquinas: [{ re: /\b(chapa|perfil|motor|parafuso|rolamento|tinta)/i, tipo: 'insumo', motivo: 'Componente da máquina fabricada.' }],
  autopecas: [{ re: /\b(oleo lubr|fluido|aditivo radiador)/i, tipo: 'revenda', motivo: 'Revenda: conferir CEST 06 (lubrificantes).' }],
};
export function dicaEntrada(seg, desc) { for (const s of cadeia(seg).reverse()) for (const d of DICAS[s] || []) if (d.re.test(String(desc || '').normalize('NFD').replace(/[̀-ͯ]/g, ''))) return { ...d, seg: s }; return null; }

// ------------------------------------------------------------ apuração esperada do ICMS por segmento
// Recebe o E110 lido do SPED e devolve o que se espera, para comparar.
export function apuracaoEsperada(seg, resp = {}, e110 = {}, extra = {}) {
  const deb = e110.debitos || 0, cred = e110.creditos || 0;
  if (cadeia(seg).includes('restaurante') && resp.beneficio_24 === 'sim') {
    const receita = extra.receitaRefeicoes || 0; // saídas elegíveis (sem bebidas ST)
    const carga = Math.round(receita * 0.024);
    return { regra: 'restaurante.carga24', titulo: 'Carga de 2,4% sobre as refeições', esperado: carga,
      estornoDeb: Math.max(0, (extra.debitoElegivel ?? deb) - carga - 0), estornoCred: cred,
      texto: `Receita elegível ${(receita / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} × 2,4%`, codigos: ['PB030005 (estorno de débito)', 'PB010007 (estorno de crédito)'] };
  }
  if (cadeia(seg).includes('plasticos') && resp.carga_1 === 'sim') return { regra: 'plasticos.carga1', titulo: 'Carga mensal de 1% (depende do TARE)', bloqueio: true, texto: 'Cadastre o TARE em "Regime especial" para o apura calcular.' };
  return { regra: 'comercio.normal', titulo: 'Apuração normal', esperado: Math.max(0, deb - cred - (e110.ajustesCred || 0) + (e110.ajustesDeb || 0) - (e110.saldoAnterior || 0)), texto: 'Débitos − créditos ± ajustes − saldo anterior' };
}

// ------------------------------------------------------------ prazos (alimentam o calendário de cada empresa)
// dia: número do dia; 'ultimo_util'; 'util:N' (N-ésimo dia útil). mesAdd: meses depois da competência.
// confirmado=false: aparece com "a confirmar" até você validar no Mestre.
export const PRAZOS = [
  { id: 'das_mei', centralizada: true, nome: 'DAS-MEI', regimes: ['mei'], dia: 20, mesAdd: 1, ajuste: 'prorroga', base: 'LC 123/2006, art. 18-A', confirmado: true },
  { id: 'dasn_simei', centralizada: true, nome: 'DASN-SIMEI (anual)', regimes: ['mei'], anual: { mes: 5, dia: 31 }, base: 'Res. CGSN 140/2018, art. 109', confirmado: true },
  { id: 'das', centralizada: true, nome: 'DAS / PGDAS-D', regimes: ['simples'], dia: 20, mesAdd: 1, ajuste: 'prorroga', base: 'LC 123/2006; Res. CGSN 140/2018', confirmado: true },
  // semMov: tem o botão "Sem fato gerador" (o 1º mês entrega sem movimento; depois pode esconder até voltar a ter movimento)
  // MEI só entrega a DCTFWeb se tiver empregado (IN RFB 2.237/2024, arts. 3º, IX, e 4º)
  { id: 'dctfweb', centralizada: true, nome: 'DCTFWeb', regimes: ['simples', 'presumido', 'real', 'mei'], meiSoComEmpregado: true, semMov: true, dia: 'ultimo_util', mesAdd: 1, base: 'IN RFB 2.237/2024, art. 6º (redação da IN RFB 2.248/2025)', confirmado: true },
  // EFD-Reinf: dia 15; se não for dia útil, ANTECIPA (IN RFB 2.043/2021, art. 6º, § 2º). Sem movimento: repete em janeiro de cada ano
  { id: 'reinf', centralizada: true, nome: 'EFD-Reinf', regimes: ['simples', 'presumido', 'real'], semMov: true, repeteJaneiro: true, dia: 15, mesAdd: 1, ajuste: 'antecipa', base: 'IN RFB 2.043/2021, art. 6º, § 2º', confirmado: true },
  { id: 'pis_cofins', centralizada: true, nome: 'PIS/COFINS (DARF)', regimes: ['presumido', 'real'], dia: 25, mesAdd: 1, ajuste: 'antecipa', base: 'Lei 9.718/1998; Lei 11.933/2009', confirmado: true },
  { id: 'efd_contrib', centralizada: true, nome: 'EFD-Contribuições', regimes: ['presumido', 'real'], dia: 'util:10', mesAdd: 2, base: 'IN RFB 1.252/2012', confirmado: true },
  { id: 'irpj_csll', centralizada: true, nome: 'IRPJ/CSLL trimestral', regimes: ['presumido', 'real'], dia: 'ultimo_util', mesAdd: 1, trimestral: true, base: 'Lei 9.430/1996, art. 5º', confirmado: true },
  { id: 'efd_icms', nome: 'EFD ICMS/IPI', mercadoria: true, esfera: 'estadual', regimes: ['presumido', 'real'], dia: 15, mesAdd: 1, ajuste: 'prorroga', base: 'Decreto PB 30.478/2009 (conferir prazo atual)', confirmado: false },
  // PB: optantes do Simples com inscrição estadual entregam a EFD até o dia 20 e a DeSTDA até o dia 28
  { id: 'efd_icms_sn', nome: 'EFD ICMS/IPI', mercadoria: true, esfera: 'estadual', regimes: ['simples_icms'], dia: 20, mesAdd: 1, ajuste: 'prorroga', base: 'SEFAZ-PB: EFD dos optantes do Simples Nacional até o dia 20 (conferir)', confirmado: false },
  { id: 'destda', nome: 'DeSTDA', mercadoria: true, esfera: 'estadual', regimes: ['simples_icms'], dia: 28, mesAdd: 1, ajuste: 'prorroga', base: 'Ajuste SINIEF 12/2015 (conferir)', confirmado: false },
  { id: 'icms_normal', esfera: 'estadual', nome: 'ICMS normal (1101)', mercadoria: true, regimes: ['presumido', 'real'], dia: 15, mesAdd: 1, ajuste: 'prorroga', base: 'RICMS/PB, art. 85 (conferir prazo atual)', confirmado: false, naoIndustria: true },
  { id: 'icms_industria', esfera: 'estadual', nome: 'ICMS normal — indústria (1101)', regimes: ['presumido', 'real'], dia: 10, mesAdd: 2, ajuste: 'prorroga', base: 'RICMS/PB (estabelecimento industrial: 10º dia do 2º mês)', confirmado: false, soIndustria: true },
  { id: 'icms_st', esfera: 'estadual', nome: 'ICMS-ST (1106) sem item específico', regimes: ['presumido', 'real', 'simples'], dia: 9, mesAdd: 1, ajuste: 'prorroga', base: 'RICMS/PB, art. 399 (conferir)', confirmado: false, soComercio: true },
  { id: 'iss', esfera: 'municipal', nome: 'ISS (prestados e retidos)', regimes: ['presumido', 'real'], dia: 10, mesAdd: 1, ajuste: 'prorroga', base: 'Lei do município (João Pessoa: LC 53/2008)', confirmado: false, soServicos: true },
  { id: 'defis', centralizada: true, nome: 'DEFIS (anual)', regimes: ['simples'], anual: { mes: 3, dia: 31 }, base: 'Res. CGSN 140/2018', confirmado: false },
  { id: 'ecd', centralizada: true, nome: 'ECD (anual)', regimes: ['presumido', 'real'], anual: { mes: 6, dia: 'ultimo_util' }, base: 'IN RFB 2.003/2021 (conferir)', confirmado: false },
  { id: 'ecf', centralizada: true, nome: 'ECF (anual)', regimes: ['presumido', 'real'], anual: { mes: 7, dia: 'ultimo_util' }, base: 'IN RFB 2.004/2021 (conferir)', confirmado: false },
];
// filial: marcada no cadastro; sem marcação, pelo CNPJ (0001 = matriz)
export const ehFilial = (emp) => (emp?.perfil_fiscal?.estab ? emp.perfil_fiscal.estab === 'filial' : !!emp?.cnpj && String(emp.cnpj).slice(8, 12) !== '0001');
// agenda: regime "Outro" não recebe as obrigações de outro regime (só as atividades que você cadastrar)
export const regimeAgenda = (emp) => (/\boutro\b/i.test(String(emp?.regime || '')) ? 'outro' : regimeDe(emp));
export function regimeDe(emp) {
  const r = String(emp?.regime || '').toLowerCase();
  if (/\bmei\b|microempreendedor/.test(r)) return 'mei';
  if (r.includes('simples')) return 'simples';
  if (r.includes('real')) return 'real';
  return 'presumido';
}
// dia útil: sem sábado, domingo e feriado (nacional; estadual para ICMS/EFD; municipal para ISS)
const cacheFer = new Map();
function feriadosSet(ano, esfera, uf, cidade) {
  const k = [ano, esfera, uf, cidade].join('|');
  if (!cacheFer.has(k)) cacheFer.set(k, new Set(feriadosDoAno(ano, uf, cidade).filter((f) => f.tipo === 'nacional' || (f.tipo === 'estadual' && esfera !== 'federal') || (f.tipo === 'municipal' && esfera === 'municipal')).map((f) => f.data)));
  return cacheFer.get(k);
}
let LOCAL = { esfera: 'federal', uf: '', cidade: '' };
const isoL = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ehUtil = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !feriadosSet(d.getFullYear(), LOCAL.esfera, LOCAL.uf, LOCAL.cidade).has(isoL(d));
function dataPrazo(p, ano, mes) { // mes 1..12 do vencimento
  const ultimo = new Date(ano, mes, 0);
  let d;
  if (p.dia === 'ultimo_util') { d = ultimo; while (!ehUtil(d)) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1); return d; }
  if (typeof p.dia === 'string' && p.dia.startsWith('util:')) { const n = Number(p.dia.slice(5)); let c = 0; d = new Date(ano, mes - 1, 1); for (;;) { if (ehUtil(d)) c++; if (c === n) return d; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); } }
  d = new Date(ano, mes - 1, Math.min(p.dia, ultimo.getDate()));
  if (p.ajuste === 'antecipa') while (!ehUtil(d)) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  else while (!ehUtil(d)) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return d;
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// obrigações de uma empresa para a competência 'AAAA-MM' (vencimentos dentro dela ou referentes a ela)
export function obrigacoesDe(emp, comp) {
  const reg = regimeAgenda(emp); const tipos = emp?.tipos || []; const off = emp?.perfil_fiscal?.obrig_off || [];
  const pf = emp?.perfil_fiscal || {}; const semMov = pf.sem_mov || {};
  const [a, m] = comp.split('-').map(Number);
  const out = [];
  for (const p of PRAZOS) {
    if (off.includes(p.id)) continue;
    if (reg === 'mei' && p.meiSoComEmpregado && pf.mei_empregado !== 'sim') continue;
    // escondida por estar sem movimento (a Reinf volta em janeiro: o "sem movimento" se repete todo ano)
    if (semMov[p.id] && comp >= semMov[p.id] && !(p.repeteJaneiro && m === 1)) continue;
    if (p.centralizada && ehFilial(emp)) continue; // entregue pela matriz, em nome do grupo
    if (!p.regimes.includes(reg) && !(reg === 'simples' && p.regimes.includes('simples_icms') && tipos.some((t) => t !== 'servicos'))) continue;
    if (p.soIndustria && !tipos.includes('industria')) continue;
    if (p.naoIndustria && tipos.length && tipos.every((t) => t === 'industria')) continue;
    if (p.soComercio && !tipos.includes('comercio')) continue;
    if (p.soServicos && !tipos.includes('servicos')) continue;
    if (p.mercadoria && tipos.length && tipos.every((t) => t === 'servicos')) continue; // só serviços: sem ICMS nem EFD ICMS/IPI
    if (p.id === 'iss' && emp?.perfil_fiscal?.sua) continue; // sociedade de advogados: ISS fixo por profissional, sem guia mensal
    LOCAL = { esfera: p.esfera || 'federal', uf: emp?.uf || '', cidade: pf.cidade || '' };
    if (p.anual) { if (m !== p.anual.mes) continue; const d = dataPrazo({ dia: p.anual.dia }, a, m); out.push({ ...p, venc: iso(d), ref: String(a - 1) }); continue; }
    if (p.trimestral && ![3, 6, 9, 12].includes(m)) continue;
    const vm = m + p.mesAdd; const d = dataPrazo(p, a + Math.floor((vm - 1) / 12), ((vm - 1) % 12) + 1);
    out.push({ ...p, venc: iso(d), ref: comp });
  }
  // alvará / taxa de funcionamento anual (prazo da prefeitura, informado no cadastro)
  const alv = emp?.perfil_fiscal?.alvara;
  if (alv?.mes && alv?.dia && Number(alv.mes) === m && !off.includes('alvara')) {
    const ult = new Date(a, m, 0).getDate();
    out.push({ id: 'alvara', nome: `Alvará · ${alv.nome || 'taxa de funcionamento'}`, venc: `${a}-${String(m).padStart(2, '0')}-${String(Math.min(Number(alv.dia), ult)).padStart(2, '0')}`, ref: String(a), base: alv.obs || 'Prazo da prefeitura (cadastro da empresa)', confirmado: false });
  }
  // honorário do escritório (dia de cada empresa, cadastrado na Área do Cliente)
  const hd = Number(emp?.perfil_fiscal?.honor_dia);
  if (hd >= 1 && hd <= 31 && !off.includes('honorario')) out.push({ id: 'honorario', nome: 'Honorário do escritório', venc: `${a}-${String(m).padStart(2, '0')}-${String(Math.min(hd, new Date(a, m, 0).getDate())).padStart(2, '0')}`, ref: comp, base: 'Dia de pagamento cadastrado na Área do Cliente', confirmado: true });
  // certificado digital guardado no cofre da Área do Cliente: vencimento e lembrete de renovar 30 dias antes
  const cv = emp?.perfil_fiscal?.cert_validade;
  if (cv && !off.includes('certificado')) {
    const ren = new Date(cv + 'T12:00:00'); ren.setDate(ren.getDate() - 30); const ri = iso(ren);
    if (cv.slice(0, 7) === comp) out.push({ id: 'certificado', nome: 'Certificado digital vence', venc: cv, ref: cv.slice(0, 4), base: 'Validade do certificado guardado na Área do Cliente', confirmado: true });
    if (ri.slice(0, 7) === comp) out.push({ id: 'certificado_renovar', nome: 'Renovar certificado digital', venc: ri, ref: ri.slice(0, 4), base: '30 dias antes do vencimento do certificado', confirmado: true });
  }
  return out;
}
