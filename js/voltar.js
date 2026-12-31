// Botão "voltar" do navegador e do celular: volta dentro do apura. em vez de sair do site.
// Ordem: fecha o menu ou a janela aberta → usa o "←" da própria tela (ex.: "← Competências") → volta para a tela anterior.
// Só na primeira tela da visita o voltar sai do site, como antes.
let ligado = false; let restaurando = false; let lugares = [];

export function marcarLugar(chave, ir) {
  if (restaurando || !ligado) return;
  const ult = lugares[lugares.length - 1];
  if (ult?.chave === chave) { ult.ir = ir; return; }
  lugares.push({ chave, ir });
  if (lugares.length > 80) lugares.shift();
}

const marca = () => { try { history.pushState({ apura: 1 }, ''); } catch { /* */ } };

// app instalado no iPhone: sem histórico, o gesto da borda não tem para onde voltar (ele abre o menu);
// voltar só pelos botões da tela ("Início", "‹ Voltar", "×")
export const iphoneApp = () => { try { return /iphone|ipad|ipod/i.test(navigator.userAgent) && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches); } catch { return false; } };
export function ligarVoltar() {
  if (ligado || iphoneApp()) return;
  ligado = true; lugares = [];
  marca();
  addEventListener('popstate', aoVoltar);
}
export function desligarVoltar() { ligado = false; lugares = []; removeEventListener('popstate', aoVoltar); }

// a página voltou do cache do navegador (saiu e voltou com "avançar"): arma de novo
addEventListener('pageshow', (e) => { if (e.persisted && lugares.length && !ligado) { ligado = true; marca(); addEventListener('popstate', aoVoltar); } });

const visivel = (el) => !!el && el.isConnected && el.offsetParent !== null;

function fecharTopo() {
  const menus = [...document.querySelectorAll('.dropdown:not(.saindo)')];
  if (menus.length) { menus.forEach((d) => d.remove()); return true; }
  const ov = [...document.querySelectorAll('.overlay:not(.saindo)')].at(-1);
  if (!ov) return false;
  const x = [...ov.querySelectorAll('.x')].find(visivel) || ov.querySelector('.x');
  if (x) { x.click(); return true; }
  const cancelar = ov.querySelector('.acts .btn.ghost');
  if (cancelar) { cancelar.click(); return true; }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

function voltarNaTela() {
  const c = document.getElementById('content'); if (!c) return false;
  const setas = [...c.querySelectorAll('button, a')].filter((b) => visivel(b) && !b.disabled && /^←\s*\S/.test((b.textContent || '').trim()));
  const alvo = setas.find((b) => /^←\s*Voltar/i.test(b.textContent.trim())) || setas[0];
  if (!alvo) return false;
  alvo.click(); return true;
}

async function aoVoltar() {
  if (!ligado) return;
  if (fecharTopo() || voltarNaTela()) { marca(); return; }
  if (lugares.length > 1) {
    lugares.pop();
    const l = lugares[lugares.length - 1];
    marca();
    restaurando = true;
    try { await l.ir(); } catch { /* */ } finally { restaurando = false; }
    return;
  }
  // primeira tela da visita: o voltar sai do site, como em qualquer página
  ligado = false; removeEventListener('popstate', aoVoltar);
  history.back();
}
