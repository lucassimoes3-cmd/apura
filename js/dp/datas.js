// datas em ISO (AAAA-MM-DD), sem fuso
export const d0 = (i) => new Date(i + 'T12:00:00Z');
export const iso = (d) => d.toISOString().slice(0, 10);
export const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const addDias = (i, n) => { const d = d0(i); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const addMeses = (i, n) => { const [a, m, dd] = i.split('-').map(Number); const t = new Date(Date.UTC(a, m - 1 + n, 1, 12)); const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); t.setUTCDate(Math.min(dd, ult)); return iso(t); };
export const addAnos = (i, n) => addMeses(i, 12 * n);
export const diasEntre = (a, b) => Math.round((d0(b) - d0(a)) / 864e5); // b - a
export const dataBr = (i) => (i ? `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}` : '');
// anos completos de a até b
export const anosCompletos = (a, b) => { let n = 0; while (addAnos(a, n + 1) <= b) n++; return n; };
// avos: meses contados de "ini" (aniversário) até "fim"; fração de 15 dias ou mais vale 1 avo
export function avosDesde(ini, fim) {
  if (!ini || !fim || fim < ini) return 0;
  let n = 0; while (n < 12 && addMeses(ini, n + 1) <= addDias(fim, 1)) n++;
  if (n < 12) { const resto = diasEntre(addMeses(ini, n), addDias(fim, 1)); if (resto >= 15) n++; }
  return Math.min(n, 12);
}
// avos do 13º no ano civil: mês com 15 dias ou mais de trabalho vale 1 avo
export function avos13(adm, fim, ano) {
  let n = 0;
  for (let m = 0; m < 12; m++) {
    const ini = `${ano}-${String(m + 1).padStart(2, '0')}-01`; const ult = addDias(addMeses(ini, 1), -1);
    const a = adm > ini ? adm : ini; const b = fim < ult ? fim : ult;
    if (b >= a && diasEntre(a, b) + 1 >= 15) n++;
  }
  return n;
}
