// apura. — quais CFOPs de saída são RECEITA (vendas e prestações de serviço).
// Lista fechada: o que não está aqui não entra como venda nem leva o ICMS para a base
// (baixa de estoque 5927, transferências, remessas, devoluções de compra, brindes, outras saídas…).
const faixa = (pref, de, ate) => Array.from({ length: ate - de + 1 }, (_, i) => pref + String(de + i).padStart(2, '0'));
const NACIONAL = [
  // venda de produção e de mercadoria de terceiros (inclui consignação, entrega futura, venda a não contribuinte de outra UF)
  ...faixa('51', 1, 6), ...faixa('51', 9, 20), '5122', '5123', '5124', '5125',
  ...faixa('61', 1, 20), '6122', '6123', '6124', '6125',
  // venda com substituição tributária
  '5401', '5402', '5403', '5405', '6401', '6402', '6403', '6404',
  // venda de energia elétrica, comunicação e transporte
  ...faixa('52', 51, 58), ...faixa('62', 51, 58), ...faixa('53', 1, 7), ...faixa('63', 1, 7), ...faixa('53', 51, 60), ...faixa('63', 51, 60),
  // venda com fim específico de exportação (para trading)
  '5501', '5502', '6501', '6502',
  // venda de combustíveis e lubrificantes
  ...faixa('56', 51, 56), '5667', ...faixa('66', 51, 56), '6667',
  // prestação de serviço (ISS) e transporte iniciado em outra UF
  '5932', '5933', '6932', '6933',
];
const EXPORTACAO = ['7101', '7102', '7105', '7106', '7127', '7251', '7301', '7358', '7501', '7651', '7654', '7667'];
export const CFOP_RECEITA = new Set(NACIONAL);
export const CFOP_EXPORTACAO = new Set(EXPORTACAO);
// receita no mercado interno (entra nas vendas da planilha e é tributada por padrão)
export const ehReceita = (cf) => CFOP_RECEITA.has(String(cf));
// receita de exportação (é receita, mas sem PIS e COFINS)
export const ehExportacao = (cf) => CFOP_EXPORTACAO.has(String(cf));
