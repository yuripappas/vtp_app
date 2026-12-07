/**
 * VTP — fin-fluxo.js — Financeiro › Fluxo de caixa
 * Tabela (DRE de caixa por período, árvore de categorias), Gráfico e Calendário.
 * O banco devolve valor por (categoria-folha × período) em fin_fluxo; a árvore,
 * os totais, os saldos e as análises vertical/horizontal são montados aqui.
 */

const _finF = {
  visao: 'tabela',        // tabela | grafico | calendario
  modo: 'ambos',          // ambos | realizado | previsto
  agrupar: 'dia',
  dimensao: 'categoria',  // categoria | centro
  analise: 'nenhuma',     // nenhuma | vertical | horizontal
  abertos: new Set(),
  dados: null,
  chart: null,
};

const _FIN_AGRUPAR = [['dia', 'Agrupar por dia'], ['semana', 'Agrupar por semana'], ['mes', 'Agrupar por mês'],
  ['trimestre', 'Agrupar por trimestre'], ['semestre', 'Agrupar por semestre'], ['ano', 'Agrupar por ano']];

function finFluxoRender() {
  const body = document.getElementById('finBody');
  if (!body) return;
  if (_finF.visao === 'calendario') { const p = finPeriodoPadrao(); if (p.modo !== 'mes') _fin.periodo = { ...finMesDe(p.de), modo: 'mes' }; }
  const sel = (id, val, ops, fn) => `<select class="d-select d-select-sm fin-w-auto" id="${id}" onchange="${fn}">${ops.map(([v, n]) => `<option value="${v}"${v === val ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
  body.innerHTML = `
    <div class="d-tabs d-tabs-box d-tabs-sm fin-subtabs">
      ${[['tabela', 'Tabela'], ['grafico', 'Gráfico'], ['calendario', 'Calendário']].map(([v, n]) =>
        `<button class="d-tab ${_finF.visao === v ? 'd-tab-active' : ''}" onclick="_finF.visao='${v}';finFluxoRender()">${n}</button>`).join('')}
    </div>
    <div class="fin-card">
      <div class="fin-toolbar">
        ${finBarraPeriodo(() => finFluxoRender())}
        ${sel('ffxModo', _finF.modo, [['ambos', 'Previsto e realizado'], ['realizado', 'Realizado'], ['previsto', 'Previsto']], "_finF.modo=this.value;_finFluxoCarregar()")}
        <span class="fin-espaco"></span>
        ${_finF.visao === 'tabela' ? `<button class="d-btn d-btn-sm" onclick="finFluxoExportar()">${lc('download', 14)} Exportar</button>` : ''}
      </div>
      ${_finF.visao !== 'calendario' ? `<div class="fin-toolbar fin-toolbar-2">
        ${_finF.visao === 'tabela' ? sel('ffxDim', _finF.dimensao, [['categoria', 'Análise por categoria'], ['centro', 'Análise por centro de custo']], "_finF.dimensao=this.value;_finFluxoCarregar()") : ''}
        ${sel('ffxAgr', _finF.agrupar, _FIN_AGRUPAR, "_finF.agrupar=this.value;_finFluxoCarregar()")}
        ${_finF.visao === 'tabela' ? sel('ffxAn', _finF.analise, [['nenhuma', 'Sem análise'], ['vertical', 'Análise vertical'], ['horizontal', 'Análise horizontal']], "_finF.analise=this.value;_finFluxoDesenhar()") : ''}
      </div>` : ''}
    </div>
    <div id="finFxConteudo" class="fin-fluxo"></div>`;
  _finFluxoCarregar();
}

async function _finFluxoCarregar() {
  const el = document.getElementById('finFxConteudo');
  if (!el) return;
  el.innerHTML = '<div class="fin-vazio"><span class="d-loading d-loading-spinner"></span></div>';
  const p = finPeriodoPadrao();
  try {
    _finF.dados = await finRpc('fin_fluxo', {
      p_de: p.de, p_ate: p.ate, p_regime: _fin.regime, p_modo: _finF.modo,
      p_agrupar: _finF.visao === 'calendario' ? 'dia' : _finF.agrupar,
      p_dimensao: _finF.visao === 'tabela' ? _finF.dimensao : 'categoria',
      p_contas: _fin.contas.length ? _fin.contas : null,
    });
    _finFluxoDesenhar();
  } catch (e) {
    el.innerHTML = `<div class="fin-vazio"><div class="fin-vazio-tit">Não foi possível calcular</div><div class="fin-vazio-txt">${finEsc(e.message)}</div></div>`;
  }
}

// Monta: colunas, mapa valor[no][periodo], receitas/despesas por período, transferências, saldos
function _finFluxoModelo() {
  const d = _finF.dados;
  const cols = d.colunas || [];
  const val = {};            // no → periodo → valor (com sinal)
  const tipoDoNo = {};       // centro: o mesmo centro pode ter receita e despesa → separa por tipo
  const rec = Object.fromEntries(cols.map(c => [c, 0])), desp = Object.fromEntries(cols.map(c => [c, 0]));
  (d.valores || []).forEach(v => {
    const no = _finF.dimensao === 'centro' ? `${v.tipo}:${v.no || 'sem'}` : v.no;
    tipoDoNo[no] = v.tipo;
    (val[no] ||= {})[v.periodo] = (val[no][v.periodo] || 0) + Number(v.valor);
    if (v.tipo === 'receita') rec[v.periodo] += Number(v.valor); else desp[v.periodo] += Number(v.valor);
  });
  const tr = Object.fromEntries(cols.map(c => [c, 0]));
  (d.transferencias || []).forEach(t => { tr[t.periodo] = (tr[t.periodo] || 0) + Number(t.valor); });
  const ini = {}, fim = {}, total = {};
  let s = Number(d.saldo_inicial) || 0;
  cols.forEach(c => { ini[c] = s; fim[c] = rec[c] + desp[c] + tr[c]; s += fim[c]; total[c] = s; });
  return { cols, val, tipoDoNo, rec, desp, tr, ini, fim, total };
}

// Árvore de linhas para um tipo: [{id, nome, cor, nivel, filhos:[ids], valores{periodo}}]
function _finFluxoArvore(m, tipo) {
  const soma = (ids, c) => ids.reduce((s, id) => s + (m.val[id]?.[c] || 0), 0);
  if (_finF.dimensao === 'centro') {
    const nos = Object.keys(m.val).filter(k => m.tipoDoNo[k] === tipo);
    return nos.map(k => {
      const id = k.split(':')[1];
      const c = (_fin.cfg.centros || []).find(x => x.id === id);
      return { id: k, noId: id === 'sem' ? null : id, nome: c?.nome || 'Sem centro de custo', cor: '#9CA3AF', nivel: 1, temFilhos: false,
        desc: [k], valores: Object.fromEntries(m.cols.map(col => [col, soma([k], col)])) };
    }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  return finCatArvore(tipo).map(({ cat, nivel }) => {
    const desc = finCatDescendentes(cat.id);
    return { id: cat.id, noId: cat.id, nome: cat.nome, cor: finCatCor(cat), nivel, parent: cat.parent_id,
      temFilhos: desc.length > 1, desc, valores: Object.fromEntries(m.cols.map(col => [col, soma(desc, col)])) };
  }).filter(l => m.cols.some(c => Math.abs(l.valores[c]) > 0.004));
}

function _finColRot(c) {
  const a = _finF.agrupar;
  if (a === 'dia' || _finF.visao === 'calendario') return finBr(c);
  if (a === 'semana') return 'Sem. ' + finBrCurto(c);
  if (a === 'mes') { const d = finD(c); return _FIN_MESES[d.getMonth()].slice(0, 3) + '/' + String(d.getFullYear()).slice(2); }
  if (a === 'trimestre') { const d = finD(c); return `${Math.floor(d.getMonth() / 3) + 1}º tri/${String(d.getFullYear()).slice(2)}`; }
  if (a === 'semestre') { const d = finD(c); return `${d.getMonth() < 6 ? 1 : 2}º sem/${String(d.getFullYear()).slice(2)}`; }
  return c.slice(0, 4);
}

function _finFluxoDesenhar() {
  const el = document.getElementById('finFxConteudo');
  if (!el || !_finF.dados) return;
  const m = _finFluxoModelo();
  if (_finF.visao === 'grafico') return _finFluxoGrafico(el, m);
  if (_finF.visao === 'calendario') return _finFluxoCalendario(el, m);

  const recL = _finFluxoArvore(m, 'receita'), despL = _finFluxoArvore(m, 'despesa');
  const visivel = l => {
    if (l.nivel === 1 || _finF.dimensao === 'centro') return true;
    let p = l.parent;
    while (p) { if (!_finF.abertos.has(p)) return false; p = finCatPorId(p)?.parent_id; }
    return true;
  };
  const totRec = m.cols.reduce((s, c) => s + m.rec[c], 0);
  const fmt = v => Math.abs(v) < 0.005 ? '<span class="fin-zero">0,00</span>' : `<span class="${v < 0 ? 'fin-neg' : 'fin-pos'}">${finMoeda(v, true)}</span>`;
  const analise = (v, c, linhaVals) => {
    if (_finF.analise === 'vertical') { const base = c === '_t' ? totRec : m.rec[c]; return base ? `<div class="fin-an">${(v / base * 100).toFixed(1).replace('.', ',')}%</div>` : ''; }
    if (_finF.analise === 'horizontal' && c !== '_t') {
      const i = m.cols.indexOf(c); if (i <= 0) return '';
      const ant = linhaVals[m.cols[i - 1]]; if (!ant) return '';
      const pct = (v - ant) / Math.abs(ant) * 100;
      return `<div class="fin-an ${pct >= 0 ? '' : ''}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(0)}%</div>`;
    }
    return '';
  };
  const celulas = (vals, noId) => m.cols.map(c => { const ok = noId && Math.abs(vals[c]) > 0.004;
      return `<td class="fin-r ${ok ? 'fin-clicavel' : ''}" ${ok ? `onclick="_finFxCelula('${noId}','${c}')"` : ''}>${fmt(vals[c])}${analise(vals[c], c, vals)}</td>`; }).join('')
    + `<td class="fin-r fin-tot">${fmt(m.cols.reduce((s, c) => s + vals[c], 0))}${analise(m.cols.reduce((s, c) => s + vals[c], 0), '_t', vals)}</td>`;
  const linhas = (ls) => ls.filter(visivel).map(l => `<tr class="fin-fx-l${l.nivel}">
      <th class="fin-fx-nome"><div style="padding-left:${(l.nivel - 1) * 18}px">
        ${l.temFilhos ? `<button class="d-btn d-btn-ghost d-btn-xs fin-fx-seta" onclick="_finFxToggle('${l.id}')">${lc(_finF.abertos.has(l.id) ? 'chevron-down' : 'chevron-right', 13)}</button>` : '<span class="fin-fx-seta"></span>'}
        ${l.nivel === 1 ? `<span class="fin-quad" style="background:${l.cor}"></span>` : '<span class="fin-mudo">└</span>'}
        <span title="${finEsc(l.nome)}">${finEsc(l.nome)}</span></div></th>
      ${celulas(l.valores, l.id)}
    </tr>`).join('');
  const linhaTot = (rot, vals, cls) => `<tr class="${cls}"><th class="fin-fx-nome">${rot}</th>${celulas(vals)}</tr>`;
  const somaT = vals => m.cols.reduce((s, c) => s + vals[c], 0);

  el.innerHTML = `<div class="fin-tabela-wrap fin-fx-wrap"><table class="d-table fin-tabela fin-fx">
    <thead><tr><th class="fin-fx-nome">
      <button class="d-btn d-btn-ghost d-btn-xs" title="Expandir/recolher tudo" onclick="_finFxTudo()">${lc('chevron-down', 14)}</button></th>
      ${m.cols.map(c => `<th class="fin-r">${_finColRot(c)}</th>`).join('')}<th class="fin-r">Total</th></tr></thead>
    <tbody>
      <tr class="fin-fx-saldo"><th class="fin-fx-nome">Saldo inicial do período</th>${m.cols.map(c => `<td class="fin-r">${fmt(m.ini[c])}</td>`).join('')}<td class="fin-r fin-tot">${fmt(m.ini[m.cols[0]] || 0)}</td></tr>
      <tr class="fin-fx-sep"><td colspan="${m.cols.length + 2}"></td></tr>
      <tr class="fin-fx-grupo fin-fx-rec"><th class="fin-fx-nome">Total de receitas</th>${m.cols.map(c => `<td class="fin-r">${fmt(m.rec[c])}</td>`).join('')}<td class="fin-r fin-tot">${fmt(totRec)}</td></tr>
      ${linhas(recL)}
      <tr class="fin-fx-sep"><td colspan="${m.cols.length + 2}"></td></tr>
      <tr class="fin-fx-grupo fin-fx-desp"><th class="fin-fx-nome">Total de despesas</th>${m.cols.map(c => `<td class="fin-r">${fmt(m.desp[c])}</td>`).join('')}<td class="fin-r fin-tot">${fmt(somaT(m.desp))}</td></tr>
      ${linhas(despL)}
      ${somaT(m.tr) ? `<tr class="fin-fx-sep"><td colspan="${m.cols.length + 2}"></td></tr>${linhaTot('Transferências (entre as contas filtradas e as demais)', m.tr, 'fin-fx-tr')}` : ''}
      <tr class="fin-fx-sep"><td colspan="${m.cols.length + 2}"></td></tr>
      ${linhaTot('Saldo final do período', m.fim, 'fin-fx-saldo')}
      <tr class="fin-fx-saldo fin-fx-total"><th class="fin-fx-nome">Saldo total</th>${m.cols.map(c => `<td class="fin-r">${fmt(m.total[c])}</td>`).join('')}<td class="fin-r fin-tot">${fmt(m.total[m.cols[m.cols.length - 1]] || 0)}</td></tr>
    </tbody></table></div>
    <p class="fin-mudo fin-xs fin-mt">Saldo inicial = saldo realizado das contas na véspera do período. ${_fin.regime === 'caixa' ? 'Regime de caixa: pagos pela data de pagamento, em aberto pelo vencimento.' : 'Regime de competência: pela data de competência.'} Clique num valor para ver os lançamentos.</p>`;
}

function _finFxToggle(id) { _finF.abertos.has(id) ? _finF.abertos.delete(id) : _finF.abertos.add(id); _finFluxoDesenhar(); }
function _finFxTudo() {
  const todas = (_fin.cfg.categorias || []).filter(c => (_fin.cfg.categorias || []).some(x => x.parent_id === c.id)).map(c => c.id);
  if (_finF.abertos.size) _finF.abertos.clear(); else todas.forEach(id => _finF.abertos.add(id));
  _finFluxoDesenhar();
}

// período da coluna → [de, ate] dentro do filtro
function _finColIntervalo(c) {
  const p = finPeriodoPadrao(), a = _finF.visao === 'calendario' ? 'dia' : _finF.agrupar;
  const d = finD(c);
  let fim;
  if (a === 'dia') fim = c;
  else if (a === 'semana') fim = finAddDias(c, 6);
  else if (a === 'mes') fim = finIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  else if (a === 'trimestre') fim = finIso(new Date(d.getFullYear(), d.getMonth() + 3, 0));
  else if (a === 'semestre') fim = finIso(new Date(d.getFullYear(), d.getMonth() + 6, 0));
  else fim = `${d.getFullYear()}-12-31`;
  return [c < p.de ? p.de : c, fim > p.ate ? p.ate : fim];
}

async function _finFxCelula(no, col) {
  const [de, ate] = _finColIntervalo(col);
  let nos, semNo = false;
  if (_finF.dimensao === 'centro') { const id = no.split(':')[1]; semNo = id === 'sem'; nos = semNo ? [] : [id]; }
  else nos = finCatDescendentes(no);
  const nome = _finF.dimensao === 'centro' ? ((_fin.cfg.centros || []).find(c => c.id === no.split(':')[1])?.nome || 'Sem centro de custo') : finCatPorId(no)?.nome;
  finModal('finFxCel', `Lançamentos · ${finEsc(nome || '')} · ${de === ate ? finBr(de) : finBr(de) + ' a ' + finBr(ate)}`, '<div class="fin-vazio"><span class="d-loading d-loading-spinner"></span></div>', null, 820);
  try {
    const ls = await finRpc('fin_fluxo_celula', { p_nos: nos, p_de: de, p_ate: ate, p_regime: _fin.regime, p_modo: _finF.modo,
      p_dimensao: _finF.dimensao, p_contas: _fin.contas.length ? _fin.contas : null, p_sem_no: semNo });
    const pode = _fin.cfg.pode?.lancamentos;
    document.querySelector('#finFxCel .fm-body').innerHTML = ls.length ? `<div class="fin-tabela-wrap"><table class="d-table fin-tabela">
      <thead><tr><th>Data</th><th>Descrição</th><th>Conta</th><th class="fin-r">Valor</th></tr></thead>
      <tbody>${ls.map(l => `<tr class="${pode ? 'fin-clicavel' : ''}" ${pode ? `onclick="finFecharModal('finFxCel');finLancForm('${l.id}')"` : ''}>
        <td>${_finStatusData(l)}</td><td>${finEsc(l.descricao)}${l.favorecido_nome ? `<div class="fin-mudo fin-xs">${finEsc(l.favorecido_nome)}</div>` : ''}</td>
        <td>${finEsc(l.conta_nome)}</td><td class="fin-r"><b class="${l.tipo === 'despesa' ? 'fin-neg' : 'fin-pos'}">${finMoeda((l.tipo === 'despesa' ? -1 : 1) * l.valor_total, true)}</b></td></tr>`).join('')}
      </tbody></table></div>
      <p class="fin-mudo fin-xs">Lançamento com rateio aparece inteiro aqui; na tabela entra só a parte desta categoria.</p>`
      : '<div class="fin-vazio">Nenhum lançamento</div>';
  } catch (e) { document.querySelector('#finFxCel .fm-body').innerHTML = `<div class="fin-neg">${finEsc(e.message)}</div>`; }
}

// ── Gráfico ──
function _finFluxoGrafico(el, m) {
  el.innerHTML = `<div class="fin-card"><canvas id="finFxChart" height="110"></canvas></div>
    <div class="fin-tabela-wrap fin-mt"><table class="d-table fin-tabela">
      <thead><tr><th>Data</th><th class="fin-r">Saldo inicial</th><th class="fin-r">Receitas</th><th class="fin-r">Despesas</th><th class="fin-r">Transferências</th><th class="fin-r">Saldo do período</th><th class="fin-r">Saldo final</th></tr></thead>
      <tbody>${m.cols.map(c => `<tr><td>${_finColRot(c)}</td><td class="fin-r">${finMoeda(m.ini[c], true)}</td><td class="fin-r fin-pos">${finMoeda(m.rec[c], true)}</td>
        <td class="fin-r fin-neg">${finMoeda(m.desp[c], true)}</td><td class="fin-r">${finMoeda(m.tr[c], true)}</td>
        <td class="fin-r ${m.fim[c] < 0 ? 'fin-neg' : 'fin-pos'}">${finMoeda(m.fim[c], true)}</td><td class="fin-r ${m.total[c] < 0 ? 'fin-neg' : 'fin-pos'}"><b>${finMoeda(m.total[c], true)}</b></td></tr>`).join('')}</tbody></table></div>`;
  if (typeof Chart === 'undefined') return;
  _finF.chart?.destroy();
  const cs = getComputedStyle(document.documentElement);
  const cor = (v, f) => (cs.getPropertyValue(v) || f).trim();
  _finF.chart = new Chart(document.getElementById('finFxChart'), {
    data: { labels: m.cols.map(_finColRot), datasets: [
      { type: 'bar', label: 'Receitas', data: m.cols.map(c => m.rec[c]), backgroundColor: cor('--color-success', '#16A34A'), borderRadius: 6 },
      { type: 'bar', label: 'Despesas', data: m.cols.map(c => Math.abs(m.desp[c])), backgroundColor: cor('--color-error', '#DC2626'), borderRadius: 6 },
      { type: 'line', label: 'Saldo final', data: m.cols.map(c => m.total[c]), borderColor: cor('--color-primary', '#6B21D4'), backgroundColor: cor('--color-primary', '#6B21D4'), tension: .25, pointRadius: 3 },
    ] },
    options: { responsive: true, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${finMoeda(c.raw)}` } } },
      scales: { y: { ticks: { callback: v => 'R$ ' + Number(v).toLocaleString('pt-BR', { notation: 'compact' }) } } } },
  });
}

// ── Calendário (mês) ──
function _finFluxoCalendario(el, m) {
  const p = finPeriodoPadrao(), d0 = finD(p.de), hoje = finHoje();
  const vazios = d0.getDay();
  const dias = Math.round((finD(p.ate) - d0) / 864e5) + 1;
  const cel = [];
  for (let i = 0; i < vazios; i++) cel.push('<div class="fin-cal-dia fin-cal-vazio"></div>');
  for (let i = 0; i < dias; i++) {
    const c = finAddDias(p.de, i), tem = Math.abs(m.rec[c] || 0) + Math.abs(m.desp[c] || 0) > 0.004;
    cel.push(`<div class="fin-cal-dia ${c > hoje ? 'fin-cal-futuro' : ''} ${c === hoje ? 'fin-cal-hoje' : ''}">
      <div class="fin-cal-n">${i + 1}</div>
      ${tem || c <= hoje ? `<div class="fin-pos fin-xs">${lc('arrow-up', 11)} ${finMoeda(m.rec[c] || 0)}</div>
      <div class="fin-neg fin-xs">${lc('arrow-down', 11)} ${finMoeda(Math.abs(m.desp[c] || 0))}</div>
      <div class="fin-xs ${m.total[c] < 0 ? 'fin-neg' : ''}"><b>$ ${finMoeda(m.total[c] || 0)}</b></div>` : ''}
      <div class="fin-cal-barra ${(m.total[c] || 0) < 0 ? 'fin-cal-barra-neg' : ''}"></div>
    </div>`);
  }
  el.innerHTML = `<div class="fin-cal">
    ${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(x => `<div class="fin-cal-cab">${x}</div>`).join('')}
    ${cel.join('')}</div>
    <p class="fin-mudo fin-xs fin-mt">↑ receitas · ↓ despesas · $ saldo ao fim do dia. Dias futuros mostram o previsto.</p>`;
}

function finFluxoExportar() {
  if (typeof XLSX === 'undefined' || !_finF.dados) return;
  const m = _finFluxoModelo();
  const rows = [];
  const add = (nome, vals) => rows.push({ 'Linha': nome, ...Object.fromEntries(m.cols.map(c => [_finColRot(c), Math.round(vals[c] * 100) / 100])), 'Total': Math.round(m.cols.reduce((s, c) => s + vals[c], 0) * 100) / 100 });
  add('Saldo inicial do período', m.ini);
  add('Total de receitas', m.rec);
  _finFluxoArvore(m, 'receita').forEach(l => add('  '.repeat(l.nivel) + l.nome, l.valores));
  add('Total de despesas', m.desp);
  _finFluxoArvore(m, 'despesa').forEach(l => add('  '.repeat(l.nivel) + l.nome, l.valores));
  add('Transferências', m.tr);
  add('Saldo final do período', m.fim);
  add('Saldo total', m.total);
  const ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Fluxo de caixa');
  const p = finPeriodoPadrao();
  XLSX.writeFile(wb, `fluxo-de-caixa_${p.de}_${p.ate}.xlsx`);
}
