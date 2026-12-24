// apura. — Simples Nacional: alíquota efetiva pelos Anexos I a V da LC 123/2006 (tabelas da LC 155/2016, em vigor desde 2018)
// Alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12. Serviços do Anexo V com Fator R de 28% ou mais vão para o Anexo III.
export const ANEXOS = {
  I: { nome: 'Anexo I · Comércio', faixas: [[180000, 4, 0], [360000, 7.3, 5940], [720000, 9.5, 13860], [1800000, 10.7, 22500], [3600000, 14.3, 87300], [4800000, 19, 378000]] },
  II: { nome: 'Anexo II · Indústria', faixas: [[180000, 4.5, 0], [360000, 7.8, 5940], [720000, 10, 13860], [1800000, 11.2, 22500], [3600000, 14.7, 85500], [4800000, 30, 720000]] },
  III: { nome: 'Anexo III · Serviços', faixas: [[180000, 6, 0], [360000, 11.2, 9360], [720000, 13.5, 17640], [1800000, 16, 35640], [3600000, 21, 125640], [4800000, 33, 648000]] },
  IV: { nome: 'Anexo IV · Serviços (limpeza, obras, advocacia…)', faixas: [[180000, 4.5, 0], [360000, 9, 8100], [720000, 10.2, 12420], [1800000, 14, 39780], [3600000, 22, 183780], [4800000, 33, 828000]] },
  V: { nome: 'Anexo V · Serviços (Fator R abaixo de 28%)', faixas: [[180000, 15.5, 0], [360000, 18, 4500], [720000, 19.5, 9900], [1800000, 20.5, 17100], [3600000, 23, 62100], [4800000, 30.5, 540000]] },
};
export const LIMITE = 4800000;
const r2 = (v) => Math.round(v * 100) / 100;

// rbt12: receita bruta dos 12 meses anteriores; receitaMes: receita do mês; folha12: folha dos 12 meses (para o Fator R)
export function simularSimples({ anexo = 'I', rbt12 = 0, receitaMes = 0, folha12 = null }) {
  rbt12 = Math.max(0, Number(rbt12) || 0); receitaMes = Math.max(0, Number(receitaMes) || 0);
  let usado = anexo; let fatorR = null;
  if (anexo === 'V' && folha12 != null && rbt12 > 0) { fatorR = Number(folha12) / rbt12; if (fatorR >= 0.28) usado = 'III'; }
  // empresa no primeiro ano: sem 12 meses de receita, a lei manda proporcionalizar (receita do mês × 12)
  const base = rbt12 > 0 ? rbt12 : receitaMes * 12;
  const fx = ANEXOS[usado].faixas; const k = Math.max(0, fx.findIndex(([teto]) => base <= teto));
  const [teto, nominal, deduzir] = base > LIMITE ? fx[fx.length - 1] : fx[k];
  const efetiva = base > 0 ? Math.max(0, (base * nominal / 100 - deduzir) / base) : nominal / 100;
  return {
    anexo: usado, anexoEscolhido: anexo, fatorR, faixa: base > LIMITE ? 6 : k + 1, teto, nominal, deduzir, base,
    efetiva: r2(efetiva * 10000) / 100, das: r2(receitaMes * efetiva), acimaLimite: base > LIMITE, sublimite: base > 3600000,
  };
}
