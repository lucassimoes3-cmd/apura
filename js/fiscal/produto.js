// apura. — descrição limpa dos produtos
// Tira códigos e lixo, expande abreviações, padroniza medidas e separa marca/medida/embalagem.
// O original nunca é perdido: relatórios oficiais e o SPED continuam com o texto da nota.

const ABREV = [
  [/\bS\/\s*/g, 'sem '], [/\bC\/\s*/g, 'com '], [/\bP\/\s*/g, 'para '],
  [/\bAG(UA)?\b\.?\s*MIN(ERAL)?\b\.?/g, 'água mineral'], [/\bREFRIG\b\.?/g, 'refrigerante'], [/\bREFR\b\.?/g, 'refrigerante'],
  [/\bDET\b\.?/g, 'detergente'], [/\bDESINF\b\.?/g, 'desinfetante'], [/\bLIQ\b\.?/g, 'líquido'], [/\bNEUT\b\.?/g, 'neutro'],
  [/\bREF\b\.?/g, 'refinado'], [/\bTRAD\b\.?/g, 'tradicional'], [/\bINTEG\b\.?/g, 'integral'], [/\bDESN\b\.?/g, 'desnatado'],
  [/\bNITR\b\.?/g, 'nitrílica'], [/\bDESC\b\.?/g, 'descartável'], [/\bPLAST\b\.?/g, 'plástico'], [/\bAZ\b\.?/g, 'azul'],
  [/\bBCO\b\.?/g, 'branco'], [/\bPTO\b\.?/g, 'preto'], [/\bVERM\b\.?/g, 'vermelho'], [/\bAMAR\b\.?/g, 'amarelo'],
  [/\bCONG\b\.?/g, 'congelado'], [/\bRESF\b\.?/g, 'resfriado'], [/\bTEMP\b\.?/g, 'temperado'], [/\bFRANG\b\.?/g, 'frango'],
  [/\bBISC\b\.?/g, 'biscoito'], [/\bRECH\b\.?/g, 'recheado'], [/\bCHOC\b\.?/g, 'chocolate'], [/\bMORANG\b\.?/g, 'morango'],
  [/\bSAB\b\.?/g, 'sabão'], [/\bPO\b\.?/g, 'pó'], [/\bAMAC\b\.?/g, 'amaciante'], [/\bPAP\b\.?\s*HIG\b\.?/g, 'papel higiênico'],
  [/\bOLEO\s+(DE\s+)?SOJA\b/g, 'óleo de soja'], [/\bFARINHA\s+(DE\s+)?TRIGO\b/g, 'farinha de trigo'], [/\bLEITE\s+(EM\s+)?PO\b/g, 'leite em pó'], [/\bMOLHO\s+(DE\s+)?TOMATE\b/g, 'molho de tomate'],
  [/\bOLEO\b/g, 'óleo'], [/\bACUCAR\b/g, 'açúcar'], [/\bFEIJAO\b/g, 'feijão'], [/\bCAFE\b/g, 'café'], [/\bMACA\b/g, 'maçã'], [/\bLIMAO\b/g, 'limão'],
  [/\bTAM\b\.?\s*/g, 'tamanho '], [/\bUNID\b\.?/g, 'un'],
];
const EMB = [
  [/\b(?:CX|CXA|CAIXA)\.?\s*(?:C\/|COM\s*)?(\d+)\b/i, 'caixa com $1'], [/\b(?:FD|FARDO)\.?\s*(?:C\/|COM\s*)?(\d+)\b/i, 'fardo com $1'],
  [/\b(?:PCT|PC|PACOTE)\.?\s*(?:C\/|COM\s*)?(\d+)\s*(?:UN|UND|UNID)?\b/i, 'pacote com $1'], [/\bC\/\s*(\d+)\s*(?:UN|UND|UNID)?\b/i, 'com $1 unidades'],
  [/\b(?:DZ|DUZIA)\b/i, 'dúzia'], [/\bPACK\s*(\d+)\b/i, 'pack com $1'],
];
const MEDIDA = /\b(\d+(?:[.,]\d+)?)\s*(ML|L|LT|LTS|G|GR|GRS|KG|MG|M|CM|MM)\b/i;
const UN = { ML: 'ml', L: 'L', LT: 'L', LTS: 'L', G: 'g', GR: 'g', GRS: 'g', KG: 'kg', MG: 'mg', M: 'm', CM: 'cm', MM: 'mm' };
const MINUS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'sem', 'para', 'em', 'a', 'o']);
const MATERIAL = /\b(PET|LATA|LT|VIDRO|SACHE|SACHÊ|TETRA ?PAK|BAG|BALDE|GALAO|GALÃO|POTE|BANDEJA)\b/i;

// frase normal: só a primeira letra maiúscula (tamanhos P, M, G, GG continuam maiúsculos)
function titulo(t) {
  const s = t.toLowerCase().replace(/\s+/g, ' ').trim().replace(/\btamanho (pp|p|m|g|gg|xg)\b/g, (m0, x) => 'tamanho ' + x.toUpperCase());
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
void MINUS;

/**
 * limparDescricao('AGUA MIN S/GAS FTE CLARA 500ML C/12 PET') →
 * { nome: 'Água mineral sem gás 500 ml', marca: '', medida: '500 ml', embalagem: 'com 12 unidades · PET', original }
 * marcasConhecidas: lista opcional de marcas já vistas (do cadastro aprendido)
 */
export function limparDescricao(original, { ncm, marcas = [] } = {}) {
  let t = String(original || '').toUpperCase().replace(/[“”"']/g, ' ');
  // lixo: códigos, EAN, lote, referência
  t = t.replace(/\b(COD|CÓD|CODIGO|REF|REFER|LOTE|LT\.?\s*\d|SKU|EAN|GTIN)\b\.?\s*[:#-]?\s*[\w./-]*\d[\w./-]*/g, ' ')
    .replace(/\b\d{8,14}\b/g, ' ').replace(/[#*_|]+/g, ' ').replace(/\s*-\s*$/, ' ');
  let embalagem = [];
  for (const [re, rep] of EMB) { const m = t.match(re); if (m) { embalagem.push(m[0].replace(re, rep).toLowerCase().replace(/\s+/g, ' ').trim()); t = t.replace(re, ' '); } }
  const mat = t.match(MATERIAL); if (mat && !/^LT$/i.test(mat[1])) { embalagem.push(mat[1].toUpperCase() === 'PET' ? 'PET' : mat[1].toLowerCase()); t = t.replace(MATERIAL, ' '); }
  let medida = '';
  const md = t.match(MEDIDA);
  if (md) { const n = md[1].replace('.', ','); medida = `${n} ${UN[md[2].toUpperCase()] || md[2].toLowerCase()}`; t = t.replace(MEDIDA, ' '); }
  for (const [re, rep] of ABREV) t = t.replace(re, rep.toUpperCase());
  t = t.replace(/\s+/g, ' ').trim();
  // marca: a conhecida que aparecer na descrição
  let marca = '';
  for (const mc of marcas) { const re = new RegExp('(^|\\s)' + mc.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)'); if (re.test(t)) { marca = mc; t = t.replace(re, ' ').replace(/\s+/g, ' ').trim(); break; } }
  let nome = titulo(t.toLowerCase()) || titulo(String(original || '').toLowerCase());
  nome = nome.replace(/\bGas\b/, 'gás').replace(/\bSem Gas\b/i, 'sem gás');
  if (medida) nome += ' ' + medida;
  void ncm;
  return { nome: nome.trim(), marca, medida, embalagem: embalagem.join(' · '), original: String(original || '') };
}
// chave para juntar o mesmo produto de fornecedores diferentes
export function chaveProduto({ gtin, ncm, descricao }) {
  const g = String(gtin || '').replace(/\D/g, '');
  if (g.length >= 8 && !/^0+$/.test(g) && g !== 'SEMGTIN') return 'g:' + g;
  const n = limparDescricao(descricao).nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  return 'n:' + String(ncm || '').slice(0, 8) + ':' + n;
}
// nome limpo, com o original no title (passando o mouse); correções do usuário ganham
const CORR = new Map();
export function corrigirNome(original, nome) { CORR.set(String(original || '').trim().toUpperCase(), nome); }
export function nomeLimpo(original, opt) { const c = CORR.get(String(original || '').trim().toUpperCase()); return c || limparDescricao(original, opt).nome; }
