/* KDS — roda o código do app real (js/kds.js, kds-finalizacao.js, kds-pedido.js)
   sobre o backend simulado de kds-mock.js. A marcação e o comportamento são os
   originais; só o CSS mudou (kds-ds.css, ligado aos tokens do daisyUI).
   Este arquivo liga a rota do protótipo (#kds/<tela>) à tela do KDS e põe na
   barra de abas o que ficava no topo do KDS (contadores e engrenagem). */
(() => {
  const TABS = [
    { id: 'pizzaiolo', label: 'Pizzaiolo', icon: 'chef-hat' },
    { id: 'finalizacao', label: 'Finalização', icon: 'check-check' },
    { id: 'pedido', label: 'Pedido', icon: 'clipboard-list' },
    { id: 'desempenho', label: 'Desempenho', icon: 'activity' },
  ];
  let gestor = true;
  let obs = null;

  // Fotos dos sabores: o app real serve "assets/sabores" a partir da raiz
  const fotoOriginal = window._kdsFotoMeia;
  window._kdsFotoMeia = (meia, lado) => fotoOriginal(meia, lado).replace('src="assets/', 'src="../../../assets/');
  // Escolher a tela pelo seletor do próprio KDS também troca a rota do protótipo
  const escolherOriginal = window._kdsEscolherTela;
  window._kdsEscolherTela = t => { if (t) location.hash = 'kds/' + t; else escolherOriginal(null); };

  function render() {
    return `<div class="p-kds-bar">
        ${UI.tabs('kds', gestor ? TABS : TABS.slice(0, 3), App.route.tab)}
        <div class="p-kds-bar-dir">
          <div class="p-kds-counts" id="kdsCounts"></div>
          <div class="join" title="Só no protótipo: alterna o perfil"><button class="btn btn-sm join-item ${gestor ? 'btn-active' : ''}" data-perfil="gerente">Gestor</button><button class="btn btn-sm join-item ${!gestor ? 'btn-active' : ''}" data-perfil="funcionario">Pizzaiolo</button></div>
          <button class="btn btn-sm btn-square" id="kdsGear" title="Opções do KDS">${ic('settings', 18)}</button>
        </div>
      </div>
      <div id="page-kds" class="active"></div>`;
  }

  // Os contadores do topo original (Aguardando · Iniciadas) vão para a barra de abas
  function copiarContadores() {
    const alvo = document.getElementById('kdsCounts');
    if (!alvo) return;
    const fonte = [...document.querySelectorAll('#kdsMain .kds-count')];
    alvo.innerHTML = fonte.map(c => {
      const n = c.querySelector('b')?.textContent, l = c.querySelector('span')?.textContent;
      const tom = c.classList.contains('kds-count-in') ? 'warning' : 'primary';
      return `<span class="badge badge-soft badge-${tom} badge-lg"><b class="p-num">${n}</b> ${l}</span>`;
    }).join('');
  }

  function mount(tab, host) {
    host.querySelectorAll('[data-perfil]').forEach(b => b.onclick = () => {
      gestor = b.dataset.perfil === 'gerente';
      kdsProtoPerfil(b.dataset.perfil);
      if (!gestor && tab === 'desempenho') location.hash = 'kds/pizzaiolo'; else App.go();
    });
    host.querySelector('#kdsGear').onclick = e => _kdsMenu(e.currentTarget);
    _kdsLs('vtp_kds_tela', tab);
    _kds.modal = null;
    _kds.desemp = undefined;
    renderKds();
    obs?.disconnect();
    obs = new MutationObserver(copiarContadores);
    obs.observe(document.getElementById('page-kds'), { childList: true, subtree: true });
    copiarContadores();
  }

  // Ao sair do KDS, desliga a tela cheia
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#kds')) document.body.classList.remove('kds-full'); });
  App.page('kds', { tabs: TABS, render, mount });
})();
