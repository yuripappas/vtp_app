/**
 * VTP — fin-lanc.js — Financeiro › Lançamentos
 * Contas a pagar · Contas a receber · Todos · Transferências
 * Formulário com rateio, baixa (juros/multa/desconto/taxas) e séries (parcelado/recorrente).
 */

const _finL = {
  sub: 'pagar',            // pagar | receber | todos | transf
  busca: '',
  status: [],              // filtro por chip
  filtros: {},             // categoria_id, centro_id, origem, tipo_lancamento
  pagina: 1,
  dados: null,
  transf: null,
  sel: new Set(),
  carregando: false,
};

const _FIN_SUBS = [
  { id: 'pagar', label: 'Contas a pagar' }, { id: 'receber', label: 'Contas a receber' },
  { id: 'todos', label: 'Todos os lançamentos' }, { id: 'transf', label: 'Transferências' },
];

function finLancRender() {
  const body = document.getElementById('finBody');
  if (!body) return;
  const podeEscrever = _fin.cfg.pode?.lancamentos;
  body.innerHTML = `
    <div class="d-tabs d-tabs-box d-tabs-sm fin-subtabs">
      ${_FIN_SUBS.map(s => `<button class="d-tab ${_finL.sub === s.id ? 'd-tab-active' : ''}" onclick="finLancSub('${s.id}')">${s.label}</button>`).join('')}
    </div>
    <div class="fin-card">
      <div class="fin-toolbar">
        ${finBarraPeriodo(() => { _finL.pagina = 1; finLancRender(); }, { regime: _finL.sub !== 'transf' })}
        ${_finL.sub !== 'transf' ? `<input class="d-input d-input-sm fin-busca" id="finLBusca" placeholder="Pesquise pela descrição" value="${finEsc(_finL.busca)}"
          oninput="clearTimeout(window._finLT);window._finLT=setTimeout(()=>{_finL.busca=this.value;_finL.pagina=1;_finLancCarregar()},350)">
        <button class="d-btn d-btn-sm ${Object.keys(_finL.filtros).length ? 'd-btn-primary d-btn-soft' : ''}" onclick="finLancFiltros()">${lc('filter', 14)} Filtro${Object.keys(_finL.filtros).length ? ` (${Object.keys(_finL.filtros).length})` : ''}</button>` : ''}
        <span class="fin-espaco"></span>
        ${podeEscrever ? `
        <div class="d-dropdown d-dropdown-end">
          <button tabindex="0" class="d-btn d-btn-primary d-btn-sm">${lc('plus', 14)} Adicionar</button>
          <ul tabindex="0" class="d-dropdown-content d-menu fin-pop fin-menu">
            <li><button onclick="document.activeElement.blur();finLancForm(null,'despesa')"><span class="fin-neg">${lc('minus', 14)}</span> Despesa</button></li>
            <li><button onclick="document.activeElement.blur();finLancForm(null,'receita')"><span class="fin-pos">${lc('plus', 14)}</span> Receita</button></li>
            <li><button onclick="document.activeElement.blur();finTransfForm()"><span class="fin-info">${lc('repeat', 14)}</span> Transferência</button></li>
          </ul>
        </div>
        <div class="d-dropdown d-dropdown-end">
          <button tabindex="0" class="d-btn d-btn-sm">Ações ${lc('chevron-down', 13)}</button>
          <ul tabindex="0" class="d-dropdown-content d-menu fin-pop fin-menu">
            <li><button onclick="document.activeElement.blur();finExportar()">${lc('download', 14)} Exportar lançamentos</button></li>
            <li><button onclick="document.activeElement.blur();finImportarAbrir()">${lc('upload', 14)} Importar lançamentos</button></li>
          </ul>
        </div>` : ''}
      </div>
      <div id="finLChips"></div>
    </div>
    <div id="finLLista" class="fin-lista"></div>
    <div id="finLBulk"></div>`;
  _finLancCarregar();
}

function finLancSub(id) { _finL.sub = id; _finL.status = []; _finL.pagina = 1; _finL.sel.clear(); finLancRender(); }

async function _finLancCarregar() {
  const lista = document.getElementById('finLLista');
  if (!lista) return;
  lista.innerHTML = '<div class="fin-vazio"><span class="d-loading d-loading-spinner"></span></div>';
  const p = finPeriodoPadrao();
  try {
    if (_finL.sub === 'transf') {
      _finL.transf = await finRpc('fin_transferencias_listar', { p_de: p.de, p_ate: p.ate, p_contas: _fin.contas.length ? _fin.contas : null });
      document.getElementById('finLChips').innerHTML = '';
      _finTransfLista();
      return;
    }
    _finL.dados = await finRpc('fin_lancamentos_listar', { p_filtro: {
      aba: _finL.sub, de: p.de, ate: p.ate, regime: _fin.regime, contas: _fin.contas,
      busca: _finL.busca || null, status: _finL.status, ..._finL.filtros, pagina: _finL.pagina, por_pagina: 200,
    } });
    _finL.sel.clear();
    _finLancChips();
    _finLancLista();
  } catch (e) {
    lista.innerHTML = `<div class="fin-vazio"><div class="fin-vazio-tit">Não foi possível carregar</div><div class="fin-vazio-txt">${finEsc(e.message)}</div></div>`;
  }
}

function _finLancChips() {
  const t = _finL.dados?.totais || {};
  const chip = (st, rot, v, cls) => `<button class="fin-chip ${cls} ${_finL.status.includes(st) ? 'fin-chip-on' : ''}"
      onclick="_finToggleStatus('${st}')"><span>${rot}</span><b>${finMoeda(v)}</b></button>`;
  const pagos = _finL.sub === 'receber' ? 'Recebidos' : 'Pagos';
  let html;
  if (_finL.sub === 'todos') {
    html = `
      <span class="fin-chip fin-chip-pos"><span>Receitas em aberto</span><b>${finMoeda(t.rec_aberto)}</b></span>
      <span class="fin-chip fin-chip-pos"><span>Receitas realizadas</span><b>${finMoeda(t.rec_pago)}</b></span>
      <span class="fin-chip fin-chip-neg"><span>Despesas em aberto</span><b>${finMoeda(t.desp_aberto)}</b></span>
      <span class="fin-chip fin-chip-neg"><span>Despesas realizadas</span><b>${finMoeda(t.desp_pago)}</b></span>
      <span class="fin-chip fin-chip-total"><span>Total do período</span><b>${finMoeda(t.saldo)}</b></span>`;
  } else {
    html = chip('vencido', 'Vencidos', t.vencidos, 'fin-chip-neg') + chip('vence_hoje', 'Vencem hoje', t.vence_hoje, 'fin-chip-warn')
      + chip('a_vencer', 'A vencer', t.a_vencer, 'fin-chip-info') + chip('pago', pagos, t.pagos, 'fin-chip-pos')
      + `<span class="fin-chip fin-chip-total"><span>Total do período</span><b>${finMoeda(t.total)}</b></span>`;
  }
  document.getElementById('finLChips').innerHTML = `<div class="fin-chips">${html}</div>`;
}

function _finToggleStatus(st) {
  _finL.status = _finL.status.includes(st) ? _finL.status.filter(x => x !== st) : [..._finL.status, st];
  _finL.pagina = 1;
  _finLancCarregar();
}

function _finStatusData(l) {
  const cls = { pago: 'fin-pos', vencido: 'fin-neg', vence_hoje: 'fin-warn', a_vencer: '' }[l.status] || '';
  const titulo = { pago: (l.tipo === 'receita' ? 'Recebido em ' : 'Pago em ') + finBr(l.pago_em), vencido: 'Vencido', vence_hoje: 'Vence hoje', a_vencer: 'A vencer' }[l.status];
  const principal = _fin.regime === 'competencia' ? l.competencia : (l.pago_em || l.vencimento);
  const sec = _fin.regime === 'competencia' ? l.vencimento : (l.competencia !== principal ? l.competencia : '');
  return `<div class="${cls}" title="${titulo}"><b>${finBr(principal)}</b></div>${sec ? `<div class="fin-mudo fin-xs" title="${_fin.regime === 'competencia' ? 'Vencimento' : 'Competência'}">${finBr(sec)}</div>` : ''}`;
}

function _finLancLista() {
  const el = document.getElementById('finLLista');
  const d = _finL.dados;
  if (!d?.linhas?.length) {
    el.innerHTML = `<div class="fin-vazio"><div class="fin-vazio-tit">Nenhum lançamento no período</div>
      <div class="fin-vazio-txt">${_finL.busca || _finL.status.length || Object.keys(_finL.filtros).length ? 'Tente limpar a busca e os filtros.' : 'Use Adicionar para lançar, ou Ações › Importar para trazer o histórico do Cardápio Web.'}</div></div>`;
    _finBulk();
    return;
  }
  const pode = _fin.cfg.pode?.lancamentos;
  const totalPag = Math.ceil(d.total_linhas / 200);
  el.innerHTML = `<div class="fin-tabela-wrap"><table class="d-table fin-tabela fin-lanc">
    <thead><tr>
      ${pode ? `<th class="fin-w-auto"><input type="checkbox" class="d-checkbox d-checkbox-sm" onchange="_finSelTodos(this.checked)"></th>` : ''}
      <th>${_fin.regime === 'competencia' ? 'Competência' : 'Data'}</th><th>Descrição</th><th>Categoria</th><th>Conta</th><th class="fin-r">Valor</th>${pode ? '<th></th>' : ''}
    </tr></thead>
    <tbody>${d.linhas.map(l => {
      const v = l.tipo === 'despesa' ? -l.valor_total : l.valor_total;
      const rat = l.rateios || [];
      const serie = l.serie ? `<span class="fin-mudo" title="${l.serie.tipo === 'parcelado' ? 'Parcela' : 'Recorrente'} ${l.ocorrencia}/${l.serie.quantidade}">${lc(l.serie.tipo === 'parcelado' ? 'layers' : 'repeat', 13)} ${l.ocorrencia}/${l.serie.quantidade}</span>` : '';
      return `<tr class="${_finL.sel.has(l.id) ? 'fin-sel' : ''}">
        ${pode ? `<td><input type="checkbox" class="d-checkbox d-checkbox-sm" ${_finL.sel.has(l.id) ? 'checked' : ''} onchange="_finSel('${l.id}',this.checked)"></td>` : ''}
        <td class="fin-nowrap">${_finStatusData(l)}</td>
        <td class="fin-desc ${pode ? 'fin-clicavel' : ''}" ${pode ? `onclick="finLancForm('${l.id}')"` : ''}>
          <div class="fin-desc-l1">${finEsc(l.descricao)} ${serie} ${l.tem_anexo ? lc('paperclip', 12) : ''}</div>
          ${l.favorecido_nome ? `<div class="fin-mudo fin-xs">${finEsc(l.favorecido_nome)}</div>` : ''}
        </td>
        <td class="fin-cats">${rat.map(r => `<div><span class="fin-bolinha" style="background:${finCatCor(finCatPorId(r.categoria_id))}"></span>${finEsc(r.categoria)}</div>`).join('')}
          ${rat.some(r => r.centro) ? `<div class="fin-mudo fin-xs">${[...new Set(rat.map(r => r.centro).filter(Boolean))].map(finEsc).join(', ')}</div>` : ''}</td>
        <td>${finEsc(l.conta_nome)}</td>
        <td class="fin-r fin-nowrap"><b class="${v < 0 ? 'fin-neg' : 'fin-pos'}">${finMoeda(v, true)}</b>
          ${l.taxas > 0 ? `<div class="fin-mudo fin-xs">${finMoeda(l.valor, true)} − ${finMoeda(l.taxas, true)}</div>` : ''}</td>
        ${pode ? `<td class="fin-r fin-nowrap">
          <button class="d-btn d-btn-ghost d-btn-xs ${l.pago_em ? 'fin-pos' : 'fin-mudo'}" title="${l.pago_em ? (l.tipo === 'receita' ? 'Mudar para não recebido' : 'Mudar para não pago') : (l.tipo === 'receita' ? 'Confirmar recebimento' : 'Confirmar pagamento')}"
            onclick="finLancStatus('${l.id}', ${!!l.pago_em})">${lc(l.pago_em ? 'check-circle' : 'check', 16)}</button>
          <button class="d-btn d-btn-ghost d-btn-xs" title="Editar" onclick="finLancForm('${l.id}')">${lc('edit-2', 14)}</button>
          <button class="d-btn d-btn-ghost d-btn-xs" title="Excluir" onclick="finLancExcluir(['${l.id}'], ${!!l.serie_id})">${lc('trash-2', 14)}</button>
        </td>` : ''}
      </tr>`; }).join('')}</tbody></table></div>
    ${totalPag > 1 ? `<div class="fin-paginas">
      <button class="d-btn d-btn-sm" ${_finL.pagina <= 1 ? 'disabled' : ''} onclick="_finL.pagina--;_finLancCarregar()">${lc('chevron-left', 14)}</button>
      <span>Página ${_finL.pagina} de ${totalPag} · ${d.total_linhas} lançamentos</span>
      <button class="d-btn d-btn-sm" ${_finL.pagina >= totalPag ? 'disabled' : ''} onclick="_finL.pagina++;_finLancCarregar()">${lc('chevron-right', 14)}</button></div>` : ''}`;
  _finBulk();
}

// ── Seleção e ações em lote ──
function _finSel(id, on) { on ? _finL.sel.add(id) : _finL.sel.delete(id); _finBulk(); }
function _finSelTodos(on) { (_finL.dados?.linhas || []).forEach(l => on ? _finL.sel.add(l.id) : _finL.sel.delete(l.id)); _finLancLista(); }

function _finBulk() {
  const el = document.getElementById('finLBulk');
  if (!el) return;
  const ids = [..._finL.sel];
  if (!ids.length) { el.innerHTML = ''; return; }
  const linhas = (_finL.dados?.linhas || []).filter(l => _finL.sel.has(l.id));
  const tot = linhas.reduce((s, l) => s + (l.tipo === 'despesa' ? -l.valor_total : l.valor_total), 0);
  el.innerHTML = `<div class="fin-bulk">
    <span><b>${ids.length}</b> selecionado${ids.length > 1 ? 's' : ''} · <b class="${tot < 0 ? 'fin-neg' : 'fin-pos'}">${finMoeda(tot)}</b></span>
    <span class="fin-espaco"></span>
    <button class="d-btn d-btn-sm" onclick="finLancBaixarLote()">${lc('check-circle', 14)} Marcar como pago</button>
    <button class="d-btn d-btn-sm" onclick="finLancEstornarLote()">${lc('rotate-ccw', 14)} Mudar para não pago</button>
    <button class="d-btn d-btn-sm" onclick="finLancEditarLote()">${lc('edit-2', 14)} Editar selecionados</button>
    <button class="d-btn d-btn-sm d-btn-error d-btn-soft" onclick="finLancExcluir([..._finL.sel], false)">${lc('trash-2', 14)} Excluir</button>
    <button class="d-btn d-btn-ghost d-btn-sm" title="Limpar seleção" onclick="_finL.sel.clear();_finLancLista()">${lc('x', 14)}</button>
  </div>`;
}

async function finLancStatus(id, pago) {
  try {
    if (pago) await finRpc('fin_lancamentos_estornar', { p_ids: [id] });
    else await finRpc('fin_lancamentos_baixar', { p_ids: [id], p_baixa: { pago_em: finHoje() } });
    _finLancCarregar();
    _finSaldosVelhos();
  } catch (e) { toast(finEsc(e.message), 'err'); }
}

function finLancBaixarLote() {
  finModal('finBaixaLote', 'Marcar como pago', `
    <p>${_finL.sel.size} lançamento(s) em aberto vão ser baixados. Os que já estão pagos ficam como estão.</p>
    <label class="fin-campo"><span>Data do pagamento</span><input type="date" class="d-input" id="fbData" value="${finHoje()}"></label>`,
    `<button class="d-btn" onclick="finFecharModal('finBaixaLote')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,async()=>{const n=await finRpc('fin_lancamentos_baixar',{p_ids:[..._finL.sel],p_baixa:{pago_em:document.getElementById('fbData').value}});finFecharModal('finBaixaLote');toast(n+' baixado(s)');_finLancCarregar();_finSaldosVelhos()})">Confirmar</button>`, 420);
}
async function finLancEstornarLote() {
  try { const n = await finRpc('fin_lancamentos_estornar', { p_ids: [..._finL.sel] }); toast(`${n} voltaram para em aberto`); _finLancCarregar(); _finSaldosVelhos(); }
  catch (e) { toast(finEsc(e.message), 'err'); }
}
function finLancEditarLote() {
  const tipos = new Set((_finL.dados?.linhas || []).filter(l => _finL.sel.has(l.id)).map(l => l.tipo));
  const tipo = tipos.size === 1 ? [...tipos][0] : null;
  finModal('finLote', `Editar ${_finL.sel.size} lançamento(s)`, `
    <p class="fin-mudo">Só os campos preenchidos mudam.</p>
    <div class="fin-form-grid">
      <label class="fin-campo"><span>Conta</span><select class="d-select" id="flConta"><option value="">Não alterar</option>${finContaOptions('__nenhuma__')}</select></label>
      <label class="fin-campo"><span>Vencimento</span><input type="date" class="d-input" id="flVenc"></label>
      ${tipo ? `<label class="fin-campo"><span>Categoria (substitui o rateio)</span><select class="d-select" id="flCat">${finCatOptions(tipo).replace('Selecione', 'Não alterar')}</select></label>
      <label class="fin-campo"><span>Centro de custo</span><select class="d-select" id="flCentro">${finCentroOptions()}</select></label>`
      : '<p class="fin-mudo">A categoria só pode ser trocada em lote quando todos são do mesmo tipo (despesa ou receita).</p>'}
    </div>`,
    `<button class="d-btn" onclick="finFecharModal('finLote')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,_finLoteSalvar)">Aplicar</button>`, 560);
}
async function _finLoteSalvar() {
  const v = id => document.getElementById(id)?.value || null;
  const campos = { conta_id: v('flConta'), vencimento: v('flVenc'), categoria_id: v('flCat'), centro_custo_id: v('flCat') ? v('flCentro') : null };
  Object.keys(campos).forEach(k => campos[k] == null && delete campos[k]);
  if (!Object.keys(campos).length) { toast('Nada para alterar', 'err'); return; }
  const n = await finRpc('fin_lancamentos_editar_lote', { p_ids: [..._finL.sel], p_campos: campos });
  finFecharModal('finLote'); toast(`${n} lançamento(s) alterado(s)`); _finLancCarregar();
}

function finLancExcluir(ids, serie) {
  if (serie) {
    finModal('finExcl', 'Excluir lançamento de uma série', `<p>Este lançamento faz parte de uma série. O que excluir?</p>`,
      `<button class="d-btn" onclick="finFecharModal('finExcl')">Cancelar</button>
       <button class="d-btn d-btn-error d-btn-soft" onclick="finAcao(this,()=>_finExcluir(${JSON.stringify(ids).replace(/"/g, "'")},'este'))">Só este</button>
       <button class="d-btn d-btn-error d-btn-soft" onclick="finAcao(this,()=>_finExcluir(${JSON.stringify(ids).replace(/"/g, "'")},'proximos'))">Este e os próximos</button>
       <button class="d-btn d-btn-error" onclick="finAcao(this,()=>_finExcluir(${JSON.stringify(ids).replace(/"/g, "'")},'todos'))">Todos</button>`, 520);
    return;
  }
  vtpConfirm({ title: 'Excluir lançamento', message: `Excluir ${ids.length > 1 ? ids.length + ' lançamentos' : 'este lançamento'}? Fica no histórico de auditoria.`,
    confirmLabel: 'Excluir', onConfirm: () => _finExcluir(ids, 'este').catch(e => toast(finEsc(e.message), 'err')) });
}
async function _finExcluir(ids, escopo) {
  const n = await finRpc('fin_lancamentos_excluir', { p_ids: ids, p_escopo: escopo });
  finFecharModal('finExcl'); toast(`${n} excluído(s)`); _finLancCarregar(); _finSaldosVelhos();
}

// saldos das contas mudam com baixas — recarrega a config na próxima vez
function _finSaldosVelhos() { finCarregarConfig(true).catch(() => {}); }

// ══════════════════════════════════════════════════════════════
// Formulário de despesa/receita
// ══════════════════════════════════════════════════════════════

async function finLancForm(id, tipo) {
  let l = null;
  if (id) {
    try { l = await finRpc('fin_lancamento_obter', { p_id: id }); }
    catch (e) { toast(finEsc(e.message), 'err'); return; }
    tipo = l.tipo;
  }
  const rec = tipo === 'receita';
  const rateios = l?.rateios?.length ? l.rateios : [{ categoria_id: '', centro_custo_id: '', valor: l?.valor || '' }];
  const pago = !!l?.pago_em;
  const favs = finFavorecidos();
  window._finForm = { id, tipo, serie: l?.serie || null, ocorrencia: l?.ocorrencia };
  finModal('finLancModal', `${id ? 'Editar' : 'Adicionar'} ${rec ? 'receita' : 'despesa'}${l?.serie ? ` <span class="d-badge d-badge-soft d-badge-sm">${l.serie.tipo === 'parcelado' ? 'Parcela' : 'Ocorrência'} ${l.ocorrencia}/${l.serie.quantidade}</span>` : ''}`, `
    <div class="fin-form-grid fin-g-3">
      <label class="fin-campo fin-span-2"><span>Descrição *</span><input class="d-input" id="ffDesc" value="${finEsc(l?.descricao || '')}" autofocus></label>
      <label class="fin-campo"><span>Valor *</span><input class="d-input fin-r" id="ffValor" inputmode="decimal" value="${l ? finNumInput(l.valor) : ''}" placeholder="0,00" oninput="_finRateioAuto()"></label>
      <label class="fin-campo"><span>Conta *</span><select class="d-select" id="ffConta">${finContaOptions(l?.conta_id)}</select></label>
      <label class="fin-campo"><span>Vencimento *</span><input type="date" class="d-input" id="ffVenc" value="${l?.vencimento || finHoje()}" oninput="_finSerieAviso()"></label>
      <label class="fin-campo"><span>Competência</span><input type="date" class="d-input" id="ffComp" value="${l && l.competencia !== l.vencimento ? l.competencia : ''}" oninput="_finSerieAviso()"></label>
      ${rec ? '' : `<label class="fin-campo fin-span-2"><span>Fornecedor / funcionário</span>
        <input class="d-input" id="ffFav" list="ffFavList" value="${finEsc(l?.favorecido_nome || '')}" placeholder="Digite para buscar">
        <datalist id="ffFavList">${favs.map(f => `<option value="${finEsc(f.nome)}">${f.tipo === 'funcionario' ? 'Funcionário' : 'Fornecedor'}</option>`).join('')}</datalist></label>`}
      <label class="fin-campo ${rec ? 'fin-span-2' : ''}"><span>Forma de pagamento</span><select class="d-select" id="ffForma">${finFormaOptions(l?.forma_pagamento_id)}</select></label>
    </div>

    <div class="fin-rateio" id="ffRateio">${rateios.map((r, i) => _finRateioLinha(tipo, r, i, rateios.length)).join('')}</div>
    <div class="fin-rateio-pe">
      <button type="button" class="d-btn d-btn-ghost d-btn-sm" onclick="_finRateioAdd()">${lc('plus', 14)} Adicionar categoria</button>
      <span id="ffRateioMsg" class="fin-xs"></span>
    </div>

    <label class="fin-chk fin-mt"><input type="checkbox" class="d-toggle d-toggle-success d-toggle-sm" id="ffPago" ${pago ? 'checked' : ''}
      onchange="document.getElementById('ffBaixa').hidden=!this.checked;_finTotal()"> ${rec ? 'Recebido' : 'Pago'}</label>
    <div id="ffBaixa" class="fin-form-grid fin-g-5" ${pago ? '' : 'hidden'}>
      <label class="fin-campo"><span>Data de ${rec ? 'recebimento' : 'pagamento'} *</span><input type="date" class="d-input" id="ffPagoEm" value="${l?.pago_em || finHoje()}"></label>
      ${rec ? `<label class="fin-campo"><span>Taxas</span><input class="d-input fin-r" id="ffTaxas" inputmode="decimal" value="${finNumInput(l?.taxas)}" oninput="_finTotal()"></label>` : ''}
      <label class="fin-campo"><span>Juros</span><input class="d-input fin-r" id="ffJuros" inputmode="decimal" value="${finNumInput(l?.juros)}" oninput="_finTotal()"></label>
      <label class="fin-campo"><span>Multa</span><input class="d-input fin-r" id="ffMulta" inputmode="decimal" value="${finNumInput(l?.multa)}" oninput="_finTotal()"></label>
      <label class="fin-campo"><span>Desconto</span><input class="d-input fin-r" id="ffDesconto" inputmode="decimal" value="${finNumInput(l?.desconto)}" oninput="_finTotal()"></label>
      <label class="fin-campo"><span>Valor total</span><input class="d-input fin-r" id="ffTotal" disabled></label>
    </div>

    ${id ? '' : `<div class="fin-form-grid fin-g-3 fin-mt">
      <label class="fin-campo"><span>Tipo de lançamento *</span><select class="d-select" id="ffTipoL" onchange="_finSerieUI()">
        <option value="unico">Único</option><option value="parcelado">Parcelado</option><option value="recorrente">Recorrente</option></select></label>
      <label class="fin-campo" id="ffFreqBox" hidden><span>Frequência *</span><select class="d-select" id="ffFreq" onchange="_finSerieAviso()">
        ${FIN_FREQ.map(([v, n]) => `<option value="${v}"${v === 'mensal' ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="fin-campo" id="ffQtdBox" hidden><span id="ffQtdRot">Quantidade *</span><input type="number" min="2" max="360" class="d-input" id="ffQtd" value="12" oninput="_finSerieAviso()"></label>
    </div>
    <div id="ffSerieAviso"></div>`}

    <details class="fin-mt" ${l?.obs ? 'open' : ''}><summary class="fin-mudo">Informações adicionais</summary>
      <label class="fin-campo"><span>Observações</span><textarea class="d-textarea" id="ffObs" rows="2">${finEsc(l?.obs || '')}</textarea></label>
      ${l ? `<div class="fin-mudo fin-xs">Criado em ${new Date(l.created_at).toLocaleString('pt-BR')}${l.updated_at !== l.created_at ? ` · Atualizado em ${new Date(l.updated_at).toLocaleString('pt-BR')}` : ''}${l.origem !== 'manual' ? ` · Origem: ${l.origem}` : ''}</div>` : ''}
    </details>`,
    `<button class="d-btn" onclick="finFecharModal('finLancModal')">Cancelar</button>
     ${id ? '' : `<button class="d-btn d-btn-outline d-btn-primary" onclick="finAcao(this,()=>_finLancSalvar(true))">Salvar e lançar outra</button>`}
     <button class="d-btn d-btn-primary" onclick="finAcao(this,()=>_finLancSalvar(false))">Salvar</button>`, 760);
  _finRateioAuto();
  _finTotal();
}

function _finRateioLinha(tipo, r, i, n) {
  return `<div class="fin-rateio-linha" data-i="${i}">
    <label class="fin-campo"><span>Categoria *</span><select class="d-select ffCat">${finCatOptions(tipo, r.categoria_id)}</select></label>
    <label class="fin-campo"><span>Centro de custo</span><select class="d-select ffCentro">${finCentroOptions(r.centro_custo_id)}</select></label>
    <label class="fin-campo fin-rateio-valor" ${n > 1 ? '' : 'hidden'}><span>Valor *</span><input class="d-input fin-r ffRVal" inputmode="decimal" value="${r.valor ? finNumInput(r.valor) : ''}" oninput="_finRateioMsg()"></label>
    <button type="button" class="d-btn d-btn-ghost d-btn-sm fin-rateio-del" title="Remover" ${n > 1 ? '' : 'hidden'} onclick="_finRateioDel(this)">${lc('trash-2', 14)}</button>
  </div>`;
}
function _finRateioLinhas() { return [...document.querySelectorAll('#ffRateio .fin-rateio-linha')]; }
function _finRateioAdd() {
  const box = document.getElementById('ffRateio');
  box.insertAdjacentHTML('beforeend', _finRateioLinha(window._finForm.tipo, {}, _finRateioLinhas().length, 2));
  _finRateioVis();
}
function _finRateioDel(btn) { btn.closest('.fin-rateio-linha').remove(); _finRateioVis(); }
function _finRateioVis() {
  const ls = _finRateioLinhas(), multi = ls.length > 1;
  ls.forEach(l => { l.querySelector('.fin-rateio-valor').hidden = !multi; l.querySelector('.fin-rateio-del').hidden = !multi; });
  if (multi) {
    // preenche o que falta com o restante
    const tot = finNum(document.getElementById('ffValor').value);
    const vazios = ls.filter(l => !l.querySelector('.ffRVal').value);
    const soma = ls.reduce((s, l) => s + finNum(l.querySelector('.ffRVal').value), 0);
    if (vazios.length === 1 && tot > soma) vazios[0].querySelector('.ffRVal').value = finNumInput(tot - soma);
  }
  _finRateioMsg();
}
function _finRateioAuto() { if (_finRateioLinhas().length === 1) _finRateioLinhas()[0].querySelector('.ffRVal').value = document.getElementById('ffValor').value; _finRateioMsg(); _finTotal(); _finSerieAviso(); }
function _finRateioMsg() {
  const el = document.getElementById('ffRateioMsg'); if (!el) return;
  const ls = _finRateioLinhas();
  if (ls.length < 2) { el.textContent = ''; return; }
  const tot = finNum(document.getElementById('ffValor').value);
  const soma = ls.reduce((s, l) => s + finNum(l.querySelector('.ffRVal').value), 0);
  const dif = Math.round((tot - soma) * 100) / 100;
  el.className = 'fin-xs ' + (dif === 0 ? 'fin-pos' : 'fin-neg');
  el.textContent = dif === 0 ? 'Rateio confere com o valor' : `Faltam ${finMoeda(dif)} para fechar o valor`;
}
function _finTotal() {
  const t = document.getElementById('ffTotal'); if (!t) return;
  const g = id => finNum(document.getElementById(id)?.value);
  t.value = finNumInput(g('ffValor') + g('ffJuros') + g('ffMulta') - g('ffDesconto') - g('ffTaxas'));
}
function _finSerieUI() {
  const t = document.getElementById('ffTipoL').value;
  document.getElementById('ffFreqBox').hidden = t === 'unico';
  document.getElementById('ffQtdBox').hidden = t === 'unico';
  document.getElementById('ffQtdRot').textContent = t === 'parcelado' ? 'Quantidade de parcelas *' : 'Quantidade de ocorrências *';
  _finSerieAviso();
}
function _finSerieAviso() {
  const box = document.getElementById('ffSerieAviso'); if (!box) return;
  const t = document.getElementById('ffTipoL')?.value;
  if (!t || t === 'unico') { box.innerHTML = ''; return; }
  const v = finMoeda(finNum(document.getElementById('ffValor').value));
  const venc = finBr(document.getElementById('ffVenc').value);
  const comp = finBr(document.getElementById('ffComp').value || document.getElementById('ffVenc').value);
  const freq = (FIN_FREQ.find(f => f[0] === document.getElementById('ffFreq').value) || [, ''])[1].toLowerCase();
  const n = document.getElementById('ffQtd').value;
  box.innerHTML = `<div class="d-alert d-alert-info d-alert-soft fin-mt fin-xs">${lc('info', 16)}<span>${t === 'parcelado'
    ? `O valor de <b>${v}</b> será aplicado em cada uma das <b>${n}</b> parcelas. Os vencimentos avançam pela frequência <b>${freq}</b>, começando em <b>${venc}</b>. A competência será <b>${comp}</b> em todas as parcelas.`
    : `O valor de <b>${v}</b> será aplicado em cada uma das <b>${n}</b> ocorrências. Vencimento e competência avançam juntos pela frequência <b>${freq}</b>, começando em <b>${venc}</b>.`}</span></div>`;
}

function _finFormDados() {
  const g = id => document.getElementById(id);
  const tipo = window._finForm.tipo;
  const valor = finNum(g('ffValor').value);
  const ls = _finRateioLinhas();
  const rateios = ls.map(l => ({
    categoria_id: l.querySelector('.ffCat').value || null,
    centro_custo_id: l.querySelector('.ffCentro').value || null,
    valor: ls.length > 1 ? finNum(l.querySelector('.ffRVal').value) : valor,
  }));
  if (!g('ffDesc').value.trim()) throw new Error('Informe a descrição');
  if (!(valor > 0)) throw new Error('Informe um valor maior que zero');
  if (rateios.some(r => !r.categoria_id)) throw new Error('Escolha a categoria');
  if (ls.length > 1 && Math.round(rateios.reduce((s, r) => s + r.valor, 0) * 100) !== Math.round(valor * 100))
    throw new Error('A soma do rateio precisa ser igual ao valor');
  let fav = null;
  const favNome = g('ffFav')?.value.trim();
  if (favNome) fav = finAcharFavorecido(favNome) || { tipo: 'novo', nome: favNome };
  const dados = {
    tipo, descricao: g('ffDesc').value.trim(), valor, conta_id: g('ffConta').value,
    vencimento: g('ffVenc').value, competencia: g('ffComp').value || null,
    forma_pagamento_id: g('ffForma').value || null, rateios, obs: g('ffObs').value.trim() || null,
    baixa: g('ffPago').checked ? { pago_em: g('ffPagoEm').value, juros: finNum(g('ffJuros').value), multa: finNum(g('ffMulta').value),
      desconto: finNum(g('ffDesconto').value), taxas: finNum(g('ffTaxas')?.value) } : null,
  };
  if (!dados.conta_id) throw new Error('Cadastre uma conta em Configurações › Contas');
  const t = g('ffTipoL')?.value;
  if (t && t !== 'unico') dados.serie = { tipo: t, frequencia: g('ffFreq').value, quantidade: parseInt(g('ffQtd').value, 10) };
  return { dados, fav };
}

async function _finLancSalvar(outra) {
  const { dados, fav } = _finFormDados();
  if (fav?.tipo === 'novo') {
    const ok = await new Promise(res => {
      window._finFavRes = res;
      finModal('finFavNovo', 'Fornecedor novo',
        `<p>"<b>${finEsc(fav.nome)}</b>" não está no cadastro de fornecedores do app. Cadastrar agora? Ele aparece em Configurações › Fornecedores.</p>`,
        `<button class="d-btn" onclick="finFecharModal('finFavNovo');window._finFavRes(false)">Voltar</button>
         <button class="d-btn d-btn-primary" onclick="finFecharModal('finFavNovo');window._finFavRes(true)">Cadastrar</button>`, 460);
    });
    if (!ok) return;
    const novo = finCriarFornecedor(fav.nome);
    if (!novo) throw new Error('Não foi possível cadastrar o fornecedor');
    Object.assign(fav, novo);
  }
  dados.favorecido_tipo = fav?.tipo || null; dados.favorecido_id = fav?.id || null; dados.favorecido_nome = fav?.nome || null;

  const f = window._finForm;
  if (f.id) {
    let escopo = 'este';
    if (f.serie) {
      escopo = await new Promise(res => finModal('finEscopo', 'Alterar lançamento de uma série', '<p>Aplicar a alteração em:</p>',
        `<button class="d-btn" onclick="finFecharModal('finEscopo');window._finEsc(null)">Cancelar</button>
         <button class="d-btn d-btn-outline d-btn-primary" onclick="finFecharModal('finEscopo');window._finEsc('este')">Só este</button>
         <button class="d-btn d-btn-outline d-btn-primary" onclick="finFecharModal('finEscopo');window._finEsc('proximos')">Este e os próximos</button>
         <button class="d-btn d-btn-primary" onclick="finFecharModal('finEscopo');window._finEsc('todos')">Todos</button>`, 520) && (window._finEsc = res));
      if (!escopo) return;
    }
    const dEdit = { ...dados }; delete dEdit.serie; delete dEdit.tipo;
    if (!dados.baixa) dEdit.baixa = null;
    await finRpc('fin_lancamento_editar', { p_id: f.id, p_dados: dEdit, p_escopo: escopo });
    toast('Lançamento salvo');
  } else {
    if (!dados.baixa) delete dados.baixa;
    const r = await finRpc('fin_lancamento_criar', { p_dados: dados });
    toast(r.ids.length > 1 ? `${r.ids.length} lançamentos criados` : 'Lançamento criado');
  }
  if (outra) {
    ['ffDesc', 'ffValor', 'ffObs'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
    _finRateioAuto(); document.getElementById('ffDesc').focus();
  } else finFecharModal('finLancModal');
  _finLancCarregar(); _finSaldosVelhos();
}

// ── Filtros avançados ──
function finLancFiltros() {
  const f = _finL.filtros;
  const tipo = _finL.sub === 'receber' ? 'receita' : _finL.sub === 'pagar' ? 'despesa' : null;
  finModal('finFiltros', 'Filtros', `
    <div class="fin-form-grid">
      <label class="fin-campo"><span>Categoria</span><select class="d-select" id="fxCat"><option value="">Todas</option>
        ${(tipo ? [tipo] : ['despesa', 'receita']).map(t => finCatArvore(t).map(({ cat, nivel }) => `<option value="${cat.id}"${cat.id === f.categoria_id ? ' selected' : ''}>${' '.repeat(nivel - 1)}${finEsc(cat.nome)}</option>`).join('')).join('')}
      </select></label>
      <label class="fin-campo"><span>Centro de custo</span><select class="d-select" id="fxCentro">${finCentroOptions(f.centro_id).replace('Sem centro de custo', 'Todos')}</select></label>
      <label class="fin-campo"><span>Origem</span><select class="d-select" id="fxOrigem"><option value="">Todas</option>
        ${[['manual', 'Manual'], ['importacao', 'Importação'], ['compra', 'Compras'], ['repasse', 'Repasses'], ['venda_dia', 'Vendas do dia']].map(([v, n]) => `<option value="${v}"${f.origem === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="fin-campo"><span>Tipo de lançamento</span><select class="d-select" id="fxTipoL"><option value="">Todos</option>
        ${[['unico', 'Único'], ['parcelado', 'Parcelado'], ['recorrente', 'Recorrente']].map(([v, n]) => `<option value="${v}"${f.tipo_lancamento === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>`,
    `<button class="d-btn d-btn-ghost" onclick="_finL.filtros={};finFecharModal('finFiltros');finLancRender()">Limpar</button>
     <button class="d-btn d-btn-primary" onclick="_finAplicarFiltros()">Aplicar</button>`, 560);
}
function _finAplicarFiltros() {
  const v = id => document.getElementById(id).value || null;
  const f = { categoria_id: v('fxCat'), centro_id: v('fxCentro'), origem: v('fxOrigem'), tipo_lancamento: v('fxTipoL') };
  Object.keys(f).forEach(k => !f[k] && delete f[k]);
  _finL.filtros = f; _finL.pagina = 1;
  finFecharModal('finFiltros'); finLancRender();
}

// ══════════════════════════════════════════════════════════════
// Transferências
// ══════════════════════════════════════════════════════════════

function _finTransfLista() {
  const el = document.getElementById('finLLista');
  const ts = _finL.transf || [];
  const pode = _fin.cfg.pode?.lancamentos;
  if (!ts.length) { el.innerHTML = '<div class="fin-vazio"><div class="fin-vazio-tit">Nenhuma transferência no período</div></div>'; return; }
  el.innerHTML = `<div class="fin-tabela-wrap"><table class="d-table fin-tabela">
    <thead><tr><th>Data</th><th>Descrição</th><th>De</th><th>Para</th><th class="fin-r">Valor</th>${pode ? '<th></th>' : ''}</tr></thead>
    <tbody>${ts.map(t => `<tr>
      <td>${finBr(t.data)}</td><td>${finEsc(t.descricao)}${t.obs ? `<div class="fin-mudo fin-xs">${finEsc(t.obs)}</div>` : ''}</td>
      <td>${finEsc(t.origem_nome)}</td><td>${finEsc(t.destino_nome)}</td><td class="fin-r fin-info"><b>${finMoeda(t.valor, true)}</b></td>
      ${pode ? `<td class="fin-r"><button class="d-btn d-btn-ghost d-btn-xs" onclick='finTransfForm(${JSON.stringify(t).replace(/'/g, "&#39;")})'>${lc('edit-2', 14)}</button>
        <button class="d-btn d-btn-ghost d-btn-xs" onclick="vtpConfirm({title:'Excluir transferência',message:'Excluir esta transferência?',confirmLabel:'Excluir',onConfirm:()=>finRpc('fin_transferencia_excluir',{p_id:'${t.id}'}).then(()=>{toast('Excluída');_finLancCarregar();_finSaldosVelhos()}).catch(e=>toast(finEsc(e.message),'err'))})">${lc('trash-2', 14)}</button></td>` : ''}
    </tr>`).join('')}</tbody></table></div>`;
}

function finTransfForm(t) {
  t = t || null;
  finModal('finTransfModal', t ? 'Editar transferência' : 'Registrar transferência', `
    <div class="fin-form-grid">
      <label class="fin-campo"><span>Data da transferência *</span><input type="date" class="d-input" id="ftData" value="${t?.data || finHoje()}"></label>
      <label class="fin-campo"><span>Valor *</span><input class="d-input fin-r" id="ftValor" inputmode="decimal" value="${t ? finNumInput(t.valor) : ''}"></label>
      <label class="fin-campo"><span>Conta de origem *</span><select class="d-select" id="ftOrig"><option value="">Selecione</option>${finContaOptions(t?.conta_origem_id || '__')}</select></label>
      <label class="fin-campo"><span>Conta de destino *</span><select class="d-select" id="ftDest"><option value="">Selecione</option>${finContaOptions(t?.conta_destino_id || '__')}</select></label>
      <label class="fin-campo fin-span-2"><span>Descrição *</span><input class="d-input" id="ftDesc" value="${finEsc(t?.descricao || '')}" placeholder="ex.: Repasse iFood Pago → C6, Sangria do caixa"></label>
      <label class="fin-campo fin-span-2"><span>Observações</span><textarea class="d-textarea" id="ftObs" rows="2">${finEsc(t?.obs || '')}</textarea></label>
    </div>`,
    `<button class="d-btn" onclick="finFecharModal('finTransfModal')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,()=>_finTransfSalvar('${t?.id || ''}'))">Salvar</button>`, 600);
}
async function _finTransfSalvar(id) {
  const v = k => document.getElementById(k).value;
  if (!v('ftOrig') || !v('ftDest')) throw new Error('Escolha as duas contas');
  if (v('ftOrig') === v('ftDest')) throw new Error('Origem e destino precisam ser contas diferentes');
  await finRpc('fin_transferencia_salvar', { p_dados: { id: id || null, data: v('ftData'), valor: finNum(v('ftValor')),
    conta_origem_id: v('ftOrig'), conta_destino_id: v('ftDest'), descricao: v('ftDesc'), obs: v('ftObs') } });
  finFecharModal('finTransfModal'); toast('Transferência salva');
  if (_finL.sub === 'transf') _finLancCarregar();
  _finSaldosVelhos();
}

// ── Exportar (o que está na tela, com o filtro atual, todas as páginas) ──
async function finExportar() {
  if (typeof XLSX === 'undefined') { toast('Biblioteca de planilha não carregou', 'err'); return; }
  const p = finPeriodoPadrao();
  try {
    toast('Gerando planilha…');
    let pag = 1, linhas = [], total = 0;
    do {
      const r = await finRpc('fin_lancamentos_listar', { p_filtro: { aba: _finL.sub === 'transf' ? 'todos' : _finL.sub, de: p.de, ate: p.ate,
        regime: _fin.regime, contas: _fin.contas, busca: _finL.busca || null, status: _finL.status, ..._finL.filtros, pagina: pag, por_pagina: 500 } });
      linhas = linhas.concat(r.linhas); total = r.total_linhas; pag++;
    } while (linhas.length < total);
    const rows = linhas.map(l => ({
      'Tipo': l.tipo === 'despesa' ? 'Despesa' : 'Receita', 'Descrição': l.descricao, 'Fornecedor/Funcionário': l.favorecido_nome || '',
      'Vencimento': finBr(l.vencimento), 'Competência': finBr(l.competencia), 'Data de pagamento': finBr(l.pago_em),
      'Categoria': (l.rateios || []).map(r => r.categoria).join(' | '), 'Centro de custo': (l.rateios || []).map(r => r.centro || '').join(' | '),
      'Conta': l.conta_nome, 'Valor': (l.tipo === 'despesa' ? -1 : 1) * l.valor, 'Juros': l.juros, 'Multa': l.multa, 'Desconto': l.desconto,
      'Taxas': l.taxas, 'Valor total': (l.tipo === 'despesa' ? -1 : 1) * l.valor_total, 'Status': l.status,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Lançamentos');
    XLSX.writeFile(wb, `financeiro_${p.de}_${p.ate}.xlsx`);
  } catch (e) { toast(finEsc(e.message), 'err'); }
}
