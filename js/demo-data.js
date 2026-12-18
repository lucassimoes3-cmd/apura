// apura. — dados 100% FICTÍCIOS para o modo demonstração.
// Nenhum nome, CNPJ, número de nota ou valor aqui corresponde a dados reais.
import { compPadrao, compSoma } from './ui.js';

function dataDaqui(dias) {
  const d = new Date(); d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function demoSeed() {
  const comp = compPadrao();               // mês de trabalho (mês anterior)
  const prox = compSoma(comp, 1);
  const agora = Date.now();
  const hora = (h) => new Date(agora - h * 3600000).toISOString();
  const E1 = 'demo-e1', E2 = 'demo-e2', E3 = 'demo-e3';
  return {
    empresas: [
      { id: E1, razao: 'Sorvetes Exemplo Ltda', estabelecimento: 'Filial 0002', cnpj: '00000000000272', ie: '00.000.000-0', uf: 'PB',
        regime: 'Lucro Real', tipos: ['industria', 'comercio'],
        sobre: 'Indústria de sorvetes. Produz picolés e potes. A filial também revende salgadinhos de terceiros.',
        insumos: 'leite em pó, açúcar, polpas de fruta, saborizantes', embalagens: 'potes, tampas, palitos, filmes', revenda: 'salgadinhos',
        regime_especial: false, regime_especial_obs: '', credito_imobilizado: 'integral', cnae: '1053-8/00' },
      { id: E2, razao: 'Comercial Modelo Ltda', estabelecimento: 'Matriz', cnpj: '11111111000191', ie: '11.111.111-1', uf: 'PB',
        regime: 'Lucro Presumido', tipos: ['comercio'], sobre: 'Distribuidora de alimentos e bebidas.',
        insumos: '', embalagens: '', revenda: 'alimentos, bebidas', regime_especial: false, regime_especial_obs: '', credito_imobilizado: 'integral' },
      { id: 'demo-e4', razao: 'Comercial Modelo Ltda', estabelecimento: 'Filial 0002', cnpj: '11111111000272', ie: '11.111.112-0', uf: 'PB',
        regime: 'Lucro Presumido', tipos: ['comercio'], sobre: 'Centro de distribuição.', insumos: '', embalagens: '', revenda: 'alimentos, bebidas', regime_especial: false, regime_especial_obs: '', credito_imobilizado: 'integral' },
      { id: E3, owner: 'u2', razao: 'Serviços Demonstração Ltda', estabelecimento: 'Matriz', cnpj: '22222222000191', ie: '', uf: 'PB',
        regime: 'Lucro Presumido', tipos: ['servicos'], sobre: 'Prestadora de serviços de manutenção.',
        insumos: '', embalagens: '', revenda: '', regime_especial: false, regime_especial_obs: '', credito_imobilizado: 'integral' },
    ],
    guias: [
      { id: 'g1', dados: { exemplo: true }, empresa_id: E1, modulo: 'fronteira', receita: '1106', receita_descricao: 'ICMS ST por Entradas', competencia: comp + '-01',
        numero: '9999000001', vencimento: dataDaqui(2), valor_cobrado: 27600, valor_calculado: 600, valor_contestavel: 27000, status: 'aberta' },
      { id: 'g2', dados: { exemplo: true }, empresa_id: E1, modulo: 'fronteira', receita: '1154', receita_descricao: 'ICMS Normal Fronteira', competencia: comp + '-01',
        numero: '9999000002', vencimento: dataDaqui(8), valor_cobrado: 48000, valor_calculado: 41500, valor_contestavel: 6500, status: 'aberta' },
      { id: 'g3', dados: { exemplo: true }, empresa_id: E2, modulo: 'fronteira', receita: '1154', receita_descricao: 'ICMS Normal Fronteira', competencia: comp + '-01',
        numero: '9999000003', vencimento: dataDaqui(5), valor_cobrado: 6200, valor_calculado: 6200, valor_contestavel: 0, status: 'concluida' },
    ],
    transferidas: [
      { id: 't1', empresa_id: E1, modulo: 'sped', numero: '1501', emitente: 'Elétrica Sigma Ltda', valor: 9800, competencia_origem: comp + '-01', competencia_destino: prox + '-01', status: 'pendente' },
      { id: 't2', empresa_id: E1, modulo: 'sped', numero: '1502', emitente: 'Elétrica Sigma Ltda', valor: 2200, competencia_origem: comp + '-01', competencia_destino: prox + '-01', status: 'pendente' },
    ],
    historico: [
      { id: 5, empresa_id: E1, modulo: 'fronteira', acao: 'Sugestão de revisão gerada', detalhe: { texto: 'NF-e 1001 · Laticínios Alfa · R$ 12.000,00' }, criado_em: hora(1) },
      { id: 4, empresa_id: E1, modulo: 'fronteira', acao: 'Cálculo concluído', detalhe: { texto: 'Receita 1106 · calculado R$ 600,00' }, criado_em: hora(2) },
      { id: 3, empresa_id: E1, modulo: 'fronteira', acao: 'Itens autorizados', detalhe: { texto: '412 itens · 81 não entram' }, criado_em: hora(3) },
      { id: 2, empresa_id: E1, modulo: 'sped', acao: 'Nota transferida para o período seguinte', detalhe: { texto: 'Elétrica Sigma 1501 e 1502' }, criado_em: hora(26) },
      { id: 1, empresa_id: E1, modulo: 'geral', acao: 'Empresa cadastrada', detalhe: { texto: 'Sorvetes Exemplo Ltda' }, criado_em: hora(72) },
    ],
    aprendidos: [],
    apuracoes: [],
    atividades: [
      { id: 'at1', owner: 'demo', escritorio_id: null, titulo: 'ICMS ST por saídas', alcance: { tipo: 'uma', empresas: [E2], regimes: [] }, repete: 'mensal', dia: 4, mes_offset: 1, antecedencia: 3, dia_util: 'antecipar', observacao: 'Gerar no sistema contábil e conferir', ativo: true, criado_em: hora(24 * 10) },
      { id: 'at2', owner: 'demo', escritorio_id: null, titulo: 'DCTFWeb', alcance: { tipo: 'regime', empresas: [], regimes: ['Lucro Presumido', 'Lucro Real'] }, repete: 'mensal', dia: 15, mes_offset: 1, antecedencia: 3, dia_util: 'antecipar', observacao: '', ativo: true, criado_em: hora(24 * 10) },
      { id: 'at3', owner: 'demo', escritorio_id: null, titulo: 'Enviar relatório aos clientes', alcance: { tipo: 'nenhuma', empresas: [], regimes: [] }, repete: 'mensal', dia: 20, mes_offset: 1, antecedencia: 3, dia_util: 'antecipar', observacao: '', ativo: true, criado_em: hora(24 * 10) },
    ],
    feitas: [],
    membros: [],
    // Controladoria: compras de exemplo para o Histórico de preços (fornecedores e produtos fictícios)
    precos: precosDemo([E2, E1], comp),
    // DP: funcionários de exemplo (nomes fictícios, sem CPF)
    funcionarios: [
      { id: 'df1', empresa_id: E2, nome: 'Ana Exemplo da Silva', cpf: '', cargo: 'OPERADORA DE CAIXA', depto: 'LOJA', admissao: `${Number(comp.slice(0, 4)) - 2}-03-02`, salario: 1820, folha: '101', jornada: '44h', situacao: 'ativo', funcionaria: true, ferias: [], dados: {} },
      { id: 'df2', empresa_id: E2, nome: 'Bruno Modelo Souza', cpf: '', cargo: 'REPOSITOR', depto: 'LOJA', admissao: `${Number(comp.slice(0, 4)) - 1}-${comp.slice(5, 7)}-05`, salario: 1650, folha: '102', jornada: '44h', situacao: 'ativo', funcionaria: false, ferias: [], dados: {} },
      { id: 'df3', empresa_id: E2, nome: 'Carla Teste Lima', cpf: '', cargo: 'AUXILIAR ADMINISTRATIVO', depto: 'ESCRITÓRIO', admissao: `${Number(comp.slice(0, 4)) - 3}-08-14`, salario: 2100, folha: '103', jornada: '44h', situacao: 'ativo', funcionaria: true, ferias: [], dados: {} },
      { id: 'df4', empresa_id: E2, nome: 'Diego Fictício Rocha', cpf: '', cargo: 'GERENTE DE LOJA', depto: 'LOJA', admissao: `${Number(comp.slice(0, 4)) - 4}-01-10`, salario: 4200, folha: '104', jornada: '44h', situacao: 'ativo', funcionaria: false, ferias: [], dados: {} },
    ],
    regimes: [{ id: 'rg1', empresa_id: E1, tipo: 'TARE', numero: '0000/2026', inicio: `${comp.slice(0, 4)}-01-01`, fim: `${Number(comp.slice(0, 4)) + 1}-12-31`,
      resumo: 'Termo fictício de demonstração: concede tratamento diferenciado nas aquisições interestaduais da empresa.', fundamento: 'Termo de acordo (exemplo)',
      efeitos: [{ tipo: 'outro', pct: null, receitas: [], classes: [], ncm: '', descricao: 'Exemplo de observação: sem efeito no cálculo.' }], observacoes: 'Dados fictícios.', arquivo: '', arquivo_nome: '', criado_em: hora(10) }],
    avisos: [{ id: 'av1', titulo: 'Bem-vindo ao apura.', texto: 'Este é um aviso de exemplo. Avisos aparecem aqui para todos os usuários.', nivel: 'info', ativo: true, criado_em: hora(5) }],
    chamados: [
      { id: 'c1', owner: 'u2', email: 'maria@exemplo.com', categoria: 'duvida', assunto: 'Como importo várias notas de uma vez?', mensagem: 'Tenho um ZIP com os XMLs do mês.', contexto: 'Fronteira / ST', status: 'aberto', resposta: '', criado_em: hora(4) },
    ],
    usuarios: [
      { id: 'demo', email: 'demo@apura.exemplo', nome: 'Usuário Demonstração', criado_em: hora(900), ultimo_acesso: hora(0), bloqueado: false, empresas: 3, admin: true },
      { id: 'u2', email: 'maria@exemplo.com', nome: 'Maria Exemplo', criado_em: hora(500), ultimo_acesso: hora(20), bloqueado: false, empresas: 2, admin: false },
      { id: 'u3', email: 'joao@exemplo.com', nome: 'João Exemplo', criado_em: hora(300), ultimo_acesso: hora(400), bloqueado: false, empresas: 1, admin: false },
    ],
    tabelaST: [
      { id: 1, cest: '17.012.00', ncm: ['0402'], descricao: 'Leite em pó', mva_original: 20, mva_4: null, mva_7: null, mva_12: null, aliquota: 20, fcp: 0, vigencia_inicio: '2025-07-09', vigencia_fim: null, conferir: false },
      { id: 2, cest: '24.001.00', ncm: ['3208', '3209', '3210'], descricao: 'Tintas, vernizes', mva_original: 35, mva_4: 62, mva_7: 56.94, mva_12: 48.5, aliquota: 20, fcp: 0, vigencia_inicio: '2025-07-09', vigencia_fim: null, conferir: false },
      { id: 3, cest: '10.003.00', ncm: ['6907'], descricao: 'Revestimentos cerâmicos', mva_original: 40, mva_4: null, mva_7: null, mva_12: null, aliquota: 20, fcp: 0, vigencia_inicio: '2025-07-09', vigencia_fim: null, conferir: true },
    ],
  };
}

// compras fictícias dos últimos meses (uma por mês e produto), para o Histórico de preços da demonstração
function precosDemo(ids, comp) {
  const PROD = [
    ['Leite em pó integral 25 kg', 'SC', '0402', [590, 596, 601, 594, 612.4, 612.4], ['Laticínios Alfa', 'Laticínios Alfa', 'Laticínios Ômega', 'Laticínios Alfa', 'Laticínios Alfa', 'Laticínios Alfa'], 'PE'],
    ['Pote plástico 2 L com tampa', 'UN', '3923', [1.95, 1.98, 1.92, 1.97, 1.92, 1.84], ['Embalagens Beta', 'Embalagens Beta', 'Embalagens Beta', 'Plásticos Épsilon', 'Embalagens Beta', 'Embalagens Beta'], 'PB'],
    ['Açúcar refinado 50 kg', 'SC', '1701', [205, 208, 210, 212, 211.5, 215], ['Doces Delta', 'Doces Delta', 'Usina Zeta', 'Doces Delta', 'Doces Delta', 'Doces Delta'], 'PE'],
    ['Rótulo adesivo bobina', 'RL', '4821', [38.9, 38.9, 38.9, 38.9], ['Gráfica Gama', 'Gráfica Gama', 'Gráfica Gama', 'Gráfica Gama'], 'PB'],
    ['Polpa de fruta 10 kg', 'CX', '0811', [84, 86, 85, 88, 99.5], ['Frutas Eta', 'Frutas Eta', 'Frutas Eta', 'Frutas Teta', 'Frutas Eta'], 'RN'],
  ];
  const out = []; let n = 0;
  for (const eid of ids) for (const [nome, un, ncm, vals, forns, uf] of PROD) {
    vals.forEach((v, i) => {
      const c = compSoma(comp, i - vals.length + 1); const dia = String(8 + ((i * 7 + nome.length) % 18)).padStart(2, '0');
      out.push({ id: 'dpr' + (++n), empresa_id: eid, competencia: c + '-01', data: `${c}-${dia}`, chave_prod: 'demo|' + ncm + '|' + nome, descricao: nome, original: nome.toUpperCase(), ncm, gtin: '', unidade: un,
        fornecedor: forns[i], fornecedor_cnpj: '', uf, quantidade: [40, 5000, 30, 12, 25][PROD.findIndex((x) => x[0] === nome)] || 10, valor_unit: v, origem: 'demo', chave_nota: `demo-${eid}-${c}-${n}` });
    });
  }
  return out;
}
