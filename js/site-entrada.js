// apura. — roda antes do site aparecer: quem não veio para o site vai direto para o sistema.
// · links de convite, de nova senha e de login (tokens no endereço) → /app, com tudo o que veio no link
// · app do escritório instalado no celular (aberto como app) → /app
// · ?cliente (link antigo da área do cliente) → /cliente
(function () {
  var q = location.search, hs = location.hash;
  var p = new URLSearchParams(q);
  var dosLinks = /(access_token|refresh_token|type=(invite|recovery|signup|magiclink)|error_description|error=)/.test(hs) ||
    ['convite', 'code', 'token_hash', 'error', 'error_description', 'abrir', 'emp'].some(function (k) { return p.has(k); });
  if (p.has('cliente')) { location.replace('/cliente' + q + hs); return; }
  if (dosLinks) { location.replace('/app' + q + hs); return; }
  var instalado = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  if (instalado) { location.replace('/app'); return; }
  // já entrou antes neste aparelho? o botão "Entrar" vira "Abrir o apura."
  try {
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) { document.documentElement.classList.add('logado'); break; } }
  } catch (e) { /* sem acesso ao armazenamento */ }
})();
