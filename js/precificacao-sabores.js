/**
 * VTP360 — Vai Ter Pizza!
 * precificacao-sabores.js — CMV › Precificação › subaba Sabores.
 *
 * Tabela de margem sabor a sabor, no mesmo modelo de preço do Cardápio Web:
 * o produto tem um preço base ("a partir de") e cada meia soma um acréscimo.
 *
 *   Pizza inteira de um sabor:
 *     custo  = ficha da base (massa + embalagens) + ficha da meia × unidades
 *     preço  = preço base + acréscimo da meia × unidades
 *     unidades = 2 na grande (duas meias), 1 na pequena (mesma regra de
 *     _vUnidadesInteira usada no resto do app)
 *     CMV %  = custo ÷ preço
 *     MC     = preço − custo
 *
 * No rodapé: mínimo, máximo, média e a variação do CMV % e da MC entre os
 * sabores — quanto o resultado de um combo/promo "a partir de" pode oscilar
 * conforme o sabor que o cliente escolhe.
 *
 * Os acréscimos e preços base são digitados aqui (a integração com o CW não
 * expõe o catálogo para este usuário). Na primeira abertura, a grande salgada
 * vem pré-preenchida com os valores da tela de complementos do CW enviada pelo
 * Yuri em 10/12/2026 — conferir e ajustar.
 *
 * Storage (kv_store): vtp_precificacao_sabores
 *   { precoBase: { grande: { salgada, doce }, pequena: { salgada, doce } },
 *     acrescimos: { grande: { [opcaoId]: valor }, pequena: { [opcaoId]: valor } } }
 */

const _PS_KEY = 'vtp_precificacao_sabores';

// Valores da tela "Editar complemento" da Pizza Grande no CW (10/12/2026).
const _PS_SEED_GRANDE = {
  'mussarela': 0, 'milho verde': 0, 'queijo e presunto': 0, 'marguerita': 0, 'calabresa': 0,
  'lombinho': 2.5, 'frango caipira': 2.5, 'americana': 2.5, 'lombinho com requeijao': 3.5,
  'portuguesa': 5, 'frango com bacon': 5.5, 'catupirella': 5.5, 'frango com requeijao': 7,
};

let _psTam = 'grande';
let _psCat = 'salgada';
let _psBusca = '';
let _psOrdem = 'cmv'; // 'cmv' | 'mc' | 'nome' | 'preco'

function _psNorm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/^1\/2\s+/, '').replace(/\s+/g, ' ').trim();
}

function _psDados() {
  let d = db._get(_PS_KEY, null);
  if (!d) {
    d = { precoBase: { grande: { salgada: 57.99, doce: null }, pequena: { salgada: null, doce: null } }, acrescimos: { grande: {}, pequena: {} } };
    for (const o of opcoes) {
      if (o.categoria !== 'salgada') continue;
      const v = _PS_SEED_GRANDE[_psNorm(o.nome)];
      if (v != null) d.acrescimos.grande[o.id] = v;
    }
    db._set(_PS_KEY, d);
  }
  d.precoBase = d.precoBase || {};
  d.acrescimos = d.acrescimos || {};
  for (const t of ['grande', 'pequena']) {
    d.precoBase[t] = d.precoBase[t] || {};
    d.acrescimos[t] = d.acrescimos[t] || {};
  }
  return d;
}
function _psSalvar(d) { db._set(_PS_KEY, d); }

// Base de custo do tamanho + categoria (massa, molho, embalagens). Se não
// houver base cadastrada para a categoria, cai na regra geral por tamanho.
function _psBaseCusto(tamanho, categoria) {
  const b = produtosPizza.find(p => p.active !== false && p.tamanho === tamanho && p.categoria === categoria);
  return b ? _calcCustoFicha(b.fichaTecnica) : vendasCustoBase(tamanho);
}

function _psLinhas() {
  const d = _psDados();
  const unid = _vUnidadesInteira(_psTam);
  const precoBase = d.precoBase[_psTam][_psCat];
  const custoBase = _psBaseCusto(_psTam, _psCat);
  const busca = _psNorm(_psBusca);
  return opcoes
    .filter(o => o.active !== false && o.categoria === _psCat)
    .filter(o => !busca || _psNorm(o.nome).includes(busca))
    .map(o => {
      const custoMeia = _calcCustoFicha(o.fichaTecnica);
      const semFicha = !o.fichaTecnica?.ingredientes?.length;
      const acr = d.acrescimos[_psTam][o.id];
      const custoSabor = custoMeia * unid;
      const custo = custoBase + custoSabor;
      const preco = precoBase > 0 && acr != null ? precoBase + acr * unid : null;
      return {
        o, semFicha, acr, custoMeia, custoSabor, custoBase, custo, preco,
        cmv: preco > 0 ? custo / preco * 100 : null,
        mc: preco > 0 ? preco - custo : null,
      };
    });
}

function _psOrdenar(linhas) {
  const k = { cmv: x => -(x.cmv ?? -1), mc: x => (x.mc ?? 1e9), preco: x => -(x.preco ?? -1) }[_psOrdem];
  return linhas.slice().sort((a, b) => k ? k(a) - k(b) : _pcSaborNomeBase(a.o).localeCompare(_pcSaborNomeBase(b.o)));
}

function _psSetTam(v) { _psTam = v; renderVendasPrecos(); }
function _psSetCat(v) { _psCat = v; renderVendasPrecos(); }
function _psSetOrdem(v) { _psOrdem = v; renderVendasPrecos(); }
function _psSetBusca(v) {
  _psBusca = v;
  const el = document.getElementById('pcSubBody');
  if (el) { pcRenderSabores(el); const i = document.getElementById('psBusca'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }
}
function _psSetPrecoBase(v) {
  const d = _psDados();
  const n = _pcNum(v);
  d.precoBase[_psTam][_psCat] = n > 0 ? n : null;
  _psSalvar(d); renderVendasPrecos();
}
function _psSetAcrescimo(opcaoId, v) {
  const d = _psDados();
  const n = _pcNum(v);
  if (v === '' || n == null) delete d.acrescimos[_psTam][opcaoId]; else d.acrescimos[_psTam][opcaoId] = n;
  _psSalvar(d); renderVendasPrecos();
}

function _psResumo(linhas) {
  const ok = linhas.filter(x => x.cmv != null);
  if (!ok.length) return null;
  const st = arr => ({ min: Math.min(...arr), max: Math.max(...arr), media: arr.reduce((s, v) => s + v, 0) / arr.length });
  const cmv = st(ok.map(x => x.cmv)), mc = st(ok.map(x => x.mc));
  const nome = (campo, val) => _pcSaborNomeBase(ok.find(x => x[campo] === val).o);
  return { n: ok.length, cmv, mc, cmvMinNome: nome('cmv', cmv.min), cmvMaxNome: nome('cmv', cmv.max), mcMinNome: nome('mc', mc.min), mcMaxNome: nome('mc', mc.max) };
}

function pcRenderSabores(el) {
  const cfg = _pcConfig(), meta = cfg.metaCmvSite, teto = _pcTetoPromo(cfg);
  const d = _psDados();
  const unid = _vUnidadesInteira(_psTam);
  const precoBase = d.precoBase[_psTam][_psCat];
  const todas = _psLinhas();
  const linhas = _psOrdenar(todas);
  const r = _psResumo(todas);
  const semAcr = todas.filter(x => x.acr == null).length;
  const semFicha = todas.filter(x => x.semFicha).length;
  const custoBase = _psBaseCusto(_psTam, _psCat);
  const tamLbl = _psTam === 'grande' ? 'Grande' : 'Pequena';
  const meiaLbl = unid === 2 ? '2× meia' : '1× meia';

  const th = 'padding:8px 10px;font-size:var(--text-2xs);font-weight:700;color:var(--muted);text-align:right;white-space:nowrap;border-bottom:1px solid var(--border)';
  const td = 'padding:7px 10px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--border);font-variant-numeric:tabular-nums';
  const mcCor = v => v == null ? 'var(--muted)' : v < 0 ? 'var(--danger-fg)' : 'inherit';

  const linhaHtml = x => `<tr>
    <td style="${td};text-align:left;font-weight:600">${_pcEsc(_pcSaborNomeBase(x.o))}${x.semFicha ? ' <span style="color:var(--warning-fg);font-size:var(--text-2xs);font-weight:500">sem ficha</span>' : ''}</td>
    <td style="${td}">R$ ${fmt(x.custoSabor)}</td>
    <td style="${td};color:var(--muted)">R$ ${fmt(x.custoBase)}</td>
    <td style="${td};font-weight:700">R$ ${fmt(x.custo)}</td>
    <td style="${td}"><input type="number" step="0.01" min="0" class="inp d-input" value="${x.acr ?? ''}" placeholder="—" onchange="_psSetAcrescimo(${x.o.id}, this.value)" style="width:78px;text-align:right;padding:4px 6px;font-size:var(--text-sm)"></td>
    <td style="${td};font-weight:700">${x.preco != null ? 'R$ ' + fmt(x.preco) : '<span style="color:var(--muted)">—</span>'}</td>
    <td style="${td}">${x.cmv != null ? _pcPillCmv(x.cmv, meta, teto) : '<span style="color:var(--muted)">—</span>'}</td>
    <td style="${td};font-weight:700;color:${mcCor(x.mc)}">${x.mc != null ? 'R$ ' + fmt(x.mc) : '—'}</td>
  </tr>`;

  const rodape = r ? `
    <tr style="background:var(--surface2)"><td style="${td};text-align:left;font-weight:700" colspan="6">Mínimo</td>
      <td style="${td}">${_pcPillCmv(r.cmv.min, meta, teto)}<div style="font-size:var(--text-2xs);color:var(--muted)">${_pcEsc(r.cmvMinNome)}</div></td>
      <td style="${td};font-weight:700;color:${mcCor(r.mc.min)}">R$ ${fmt(r.mc.min)}<div style="font-size:var(--text-2xs);color:var(--muted);font-weight:400">${_pcEsc(r.mcMinNome)}</div></td></tr>
    <tr style="background:var(--surface2)"><td style="${td};text-align:left;font-weight:700" colspan="6">Máximo</td>
      <td style="${td}">${_pcPillCmv(r.cmv.max, meta, teto)}<div style="font-size:var(--text-2xs);color:var(--muted)">${_pcEsc(r.cmvMaxNome)}</div></td>
      <td style="${td};font-weight:700">R$ ${fmt(r.mc.max)}<div style="font-size:var(--text-2xs);color:var(--muted);font-weight:400">${_pcEsc(r.mcMaxNome)}</div></td></tr>
    <tr style="background:var(--surface2)"><td style="${td};text-align:left;font-weight:700" colspan="6">Média (${r.n} sabores com preço)</td>
      <td style="${td}">${_pcPillCmv(r.cmv.media, meta, teto)}</td>
      <td style="${td};font-weight:700">R$ ${fmt(r.mc.media)}</td></tr>
    <tr style="background:var(--surface2)"><td style="${td};text-align:left;font-weight:700" colspan="6">Variação entre sabores (máx − mín)</td>
      <td style="${td};font-weight:700">${fmt(r.cmv.max - r.cmv.min)} p.p.</td>
      <td style="${td};font-weight:700">R$ ${fmt(r.mc.max - r.mc.min)}</td></tr>` : '';

  el.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      ${_pcSeg([['grande', 'Grande'], ['pequena', 'Pequena']], _psTam, '_psSetTam')}
      ${_pcSeg([['salgada', 'Salgadas'], ['doce', 'Doces']], _psCat, '_psSetCat')}
      <div style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm)">
        <span style="color:var(--muted)">Preço base ${tamLbl.toLowerCase()} (a partir de)</span>
        <input type="number" step="0.01" min="0" class="inp d-input" value="${precoBase ?? ''}" placeholder="R$" onchange="_psSetPrecoBase(this.value)" style="width:96px;text-align:right;font-weight:700;padding:6px 8px">
      </div>
      <input id="psBusca" type="search" class="inp d-input" placeholder="Buscar sabor…" value="${_pcEsc(_psBusca)}" oninput="_psSetBusca(this.value)" style="flex:1;min-width:160px;max-width:260px;padding:6px 10px;font-size:var(--text-sm)">
      <select class="inp d-select" onchange="_psSetOrdem(this.value)" style="padding:6px 8px;font-size:var(--text-sm)">
        ${[['cmv', 'Maior CMV primeiro'], ['mc', 'Menor MC primeiro'], ['preco', 'Maior preço primeiro'], ['nome', 'Nome (A–Z)']].map(([v, l]) => `<option value="${v}"${v === _psOrdem ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>

    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
      ${_pcKpi('CMV · mínimo a máximo', r ? `${fmt(r.cmv.min)}% a ${fmt(r.cmv.max)}%` : '—', r && r.cmv.max > teto ? 'var(--danger-fg)' : null)}
      ${_pcKpi('MC por pizza · mínimo a máximo', r ? `R$ ${fmt(r.mc.min)} a R$ ${fmt(r.mc.max)}` : '—')}
      ${_pcKpi('Ficha da pizza (massa + embalagens)', `R$ ${fmt(custoBase)}`)}
      ${_pcKpi('Pendências', `${semAcr} sem acréscimo · ${semFicha} sem ficha`, semAcr || semFicha ? 'var(--warning-fg)' : null)}
    </div>

    <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:8px">
      Pizza ${tamLbl.toLowerCase()} inteira de um sabor: custo = ficha da pizza + ${meiaLbl} do sabor · preço = preço base + ${meiaLbl === '2× meia' ? '2×' : '1×'} acréscimo · CMV = custo ÷ preço · MC = preço − custo.
      Cores: verde até a meta (${fmt(meta)}%), amarelo até o teto de promo (${fmt(teto)}%), vermelho acima. Sabor sem ficha entra com custo zero.
    </div>

    <div class="card d-card ds-card" style="padding:0;overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:var(--text-sm)">
        <thead><tr>
          <th style="${th};text-align:left">Sabor</th>
          <th style="${th}">Ficha ${meiaLbl}</th>
          <th style="${th}">Ficha da pizza</th>
          <th style="${th}">Custo total</th>
          <th style="${th}">Acréscimo/meia</th>
          <th style="${th}">Preço de venda</th>
          <th style="${th}">CMV</th>
          <th style="${th}">MC</th>
        </tr></thead>
        <tbody>${linhas.map(linhaHtml).join('') || `<tr><td colspan="8" style="padding:16px;text-align:center;color:var(--muted)">Nenhum sabor ${_psCat === 'doce' ? 'doce' : 'salgado'} encontrado</td></tr>`}</tbody>
        <tfoot>${rodape}</tfoot>
      </table>
    </div>
    ${!(precoBase > 0) ? `<div style="font-size:var(--text-xs);color:var(--warning-fg);margin-top:8px">Informe o preço base da pizza ${tamLbl.toLowerCase()} ${_psCat === 'doce' ? 'doce' : 'salgada'} para calcular preço, CMV e MC.</div>` : ''}`;
}
