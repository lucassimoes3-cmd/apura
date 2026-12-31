// apura. — tela de abertura: o app nunca fica em branco. Se depois de 15 s ainda estiver carregando
// (internet ruim ou o celular travou a página), aparece o aviso com o botão "Tentar de novo".
(function () {
  function travou() {
    var r = document.getElementById('root'); if (!r) return;
    var carregando = !r.firstElementChild || r.querySelector('.abertura, .loading');
    if (!carregando || document.getElementById('ab-travou')) return;
    var d = document.createElement('div'); d.className = 'ab-travou'; d.id = 'ab-travou';
    d.innerHTML = '<b>Está demorando para abrir</b><small>Confira a internet e toque para tentar de novo.</small>';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Tentar de novo';
    b.addEventListener('click', function () { location.replace(location.pathname + location.search); });
    d.appendChild(b); document.body.appendChild(d);
    // abriu depois do aviso: o aviso some sozinho
    var t = setInterval(function () { if (r.firstElementChild && !r.querySelector('.abertura, .loading')) { d.remove(); clearInterval(t); } }, 1000);
  }
  setTimeout(travou, 15000);
  // a página voltou da memória do celular (app reaberto): confere de novo
  window.addEventListener('pageshow', function (e) { if (e.persisted) setTimeout(travou, 15000); });
})();
