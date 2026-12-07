/* Gestão — roda o js/gestao.js real (Plano de Ação · Raio X · Processos) sobre o backend
   simulado do próprio módulo (docs/prototipo-gestao/gestao-mock.js → window.GES_MOCK).
   Funcionalidade e marcação são as originais; a pele vem do css/gestao.css original com as
   variáveis ligadas ao tema (legado-ds.css) e do alinhamento em gestao-ds.css.
   As abas do protótipo substituem a barra de abas interna do módulo. */
(() => {
  const TABS = INVENTARIO.gestao.tabs;

  function render(tab) {
    return `${UI.head('Gestão', 'Plano de Ação · Raio X · Processos')}
      ${UI.tabs('gestao', TABS, tab)}
      <div id="page-gestao" class="legado"></div>`;
  }

  function mount(tab) {
    // trocar de aba pelo módulo passa pela rota do protótipo
    gesSetAba = id => { if (_gesPodeAba(id)) location.hash = 'gestao/' + id; };
    _ges.aba = tab;
    renderGestao();
  }

  App.page('gestao', { tabs: TABS, render, mount });
})();
