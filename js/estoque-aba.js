/**
 * VTP Compras — Vai Ter Pizza!
 * estoque-aba.js — Página do Estoque com abas no topo (Estoque · Contagem · Movimentações)
 *
 * Teste do padrão "filhos saem do sidebar e viram abas no topo da página mãe".
 * Aba Estoque: saldo por item e local, calculado por js/estoque-saldo.js.
 * Aba Contagem: estoque-contagem.js · Aba Movimentações: estoque-mov.js.
 */

const _EST_ABAS = [
  { id: 'estoque',   icon: 'package',        label: 'Estoque'  },
  { id: 'contagens', icon: 'clipboard-list', label: 'Contagem' },
  { id: 'movimentacoes', icon: 'repeat',     label: 'Movimentações' },
  { id: 'requisicoes',   icon: 'clipboard',  label: 'Requisições' },
];

// Filtros: categorias (várias) + 3 filtros rápidos de 2 opções (vazio = todos)
let _estFil = { local: '', q: '', cats: [], cmv: '', tipo: '', nivel: '', sort: 'nome', dir: 1 };
function _estFilToggle(grupo, valor) { window._estCatsAberto = false; _estFil[grupo] = _estFil[grupo] === valor ? '' : valor; _estRerender(); }
function _estFilCat(c, on) { const s = new Set(_estFil.cats); on ? s.add(c) : s.delete(c); _estFil.cats = [...s]; _estRerender(true); }

function _estTopTabsHtml() {
  return `<div style="display:flex;gap:2px;border-bottom:1.5px solid var(--border);margin-bottom:20px">
    ${_EST_ABAS.map(a => {
      const on = _estCpAba === a.id;
      return `<button onclick="_estSetAba('${a.id}')"
        style="display:inline-flex;align-items:center;gap:7px;padding:10px 16px;border:none;background:none;cursor:pointer;font-family:inherit;
        font-size:var(--text-md);font-weight:${on ? 700 : 500};color:${on ? 'var(--purple)' : 'var(--text2)'};
        border-bottom:2.5px solid ${on ? 'var(--purple)' : 'transparent'};margin-bottom:-1.5px">
        ${lc(a.icon, 15, 'currentColor')} ${a.label}${a.id === 'contagens' ? (() => { const n = typeof estCtgQtdAndamento === 'function' ? estCtgQtdAndamento() : 0;
          return ` <span id="estCtgBadge" class="badge b-red" style="min-width:20px;justify-content:center;${n ? '' : 'display:none'}">${n}</span>`; })()
          : a.id === 'requisicoes' ? (() => { const n = typeof estReqPendentes === 'function' ? estReqPendentes() : 0;
          return ` <span id="estReqBadge" class="badge b-yellow" style="min-width:20px;justify-content:center;${n ? '' : 'display:none'}">${n}</span>`; })() : ''}</button>`;
    }).join('')}
  </div>`;
}

function _estSetAba(aba) {
  _estCpAba = aba;
  _renderCpEstoque();
}

// ── Formatação ─────────────────────────────────────────────────
const _estQ = n => (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const _estR = n => { const v = Number(n) || 0; return (v < -0.004 ? '−' : '') + 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const _estData = iso => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
const _estEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Aba Estoque ────────────────────────────────────────────────

async function estRenderAbaEstoque(forcar = false) {
  const el = document.getElementById('estAbaBody');
  if (!el) return;
  const emSegundoPlano = !!_estSaldosCache && !forcar;
  if (emSegundoPlano) {
    _estRenderAbaEstoqueConteudo(_estSaldosCache);
    forcar = true; // recalcula em segundo plano e redesenha
  } else {
    el.innerHTML = `<div style="padding:60px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--muted);font-size:var(--text-md)">
      ${lc('refresh-cw', 16, 'currentColor')} Calculando saldos…</div>`;
  }
  let dados;
  try {
    dados = await estSaldos(forcar);
  } catch (e) {
    if (emSegundoPlano) return; // mantém o que já está na tela
    el.innerHTML = `<div style="padding:40px;text-align:center;color:var(--red);font-size:var(--text-md)">
      Não consegui calcular o estoque: ${_estEsc(e.message)}<br>
      <button class="btn btn-outline btn-sm" style="margin-top:12px" onclick="estRenderAbaEstoque(true)">Tentar de novo</button></div>`;
    return;
  }
  if (!document.getElementById('estAbaBody') || _estCpAba !== 'estoque') return; // usuário saiu da aba
  _estRenderAbaEstoqueConteudo(dados);
}

// Saldo único: o filtro de local só escolhe os itens contados nele
function _estLinhaSaldo(r) { return r.total; }

function _estStatus(r, saldo, local) {
  if (saldo < -0.0005) return { id: 'negativo', label: 'Negativo',         cls: 'b-red' };
  if (Math.abs(saldo) <= 0.0005) return { id: 'zerado', label: 'Zerado',   cls: 'b-red' };
  if (!local && r.item.min > 0 && saldo < r.item.min) return { id: 'abaixo', label: 'Abaixo', cls: 'b-yellow' };
  return { id: 'ok', label: 'OK', cls: 'b-green' };
}

function _estRenderAbaEstoqueConteudo(dados) {
  const el = document.getElementById('estAbaBody');
  if (!el) return;
  const f = _estFil;
  const locais = estLocaisEstoque().filter(l => !estLocalTerceiro(l.id));
  if (f.local && !locais.some(l => l.id === f.local)) f.local = '';
  const debAuto = estDebitoAutoMapa();

  const todas = [...dados.porItem.values()];
  // ── Cards (sempre sobre o estoque inteiro, não sobre o filtro) ──
  const valorItem = r => Math.max(r.total, 0) * (r.item.cost || 0);
  const valorTotal = todas.reduce((s, r) => s + valorItem(r), 0);
  const foraCmv = estCatsForaCMV();
  const valorCmv = todas.filter(r => estItemNoCMV(r.item, foraCmv)).reduce((s, r) => s + valorItem(r), 0);
  const nIns  = todas.filter(r => !r.item.isProd).length;
  const nPrep = todas.filter(r => r.item.isProd).length;
  const porCat = {};
  todas.forEach(r => { const c = r.item.cat || 'Outros'; porCat[c] = (porCat[c] || 0) + valorItem(r); });
  const topCats = Object.entries(porCat).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // ── Filtro ──
  const q = f.q.trim().toLowerCase();
  let linhas = todas
    .filter(r => !f.local || estLocaisDoItem(r.item).includes(f.local))
    .filter(r => !q || r.item.name.toLowerCase().includes(q) || (r.item.cat || '').toLowerCase().includes(q))
    .filter(r => !f.cats.length || f.cats.includes(r.item.cat || 'Outros'))
    .filter(r => !f.cmv || (f.cmv === 'cmv') === estItemNoCMV(r.item, foraCmv))
    .filter(r => !f.tipo || (f.tipo === 'proc') === !!r.item.isProd)
    .map(r => { const saldo = _estLinhaSaldo(r, f.local); return { r, saldo, st: _estStatus(r, saldo, f.local) }; })
    .filter(x => !f.nivel || (f.nivel === 'ideal') === (x.st.id === 'ok'));

  const chave = {
    nome:   x => x.r.item.name.toLowerCase(),
    cat:    x => (x.r.item.cat || '').toLowerCase(),
    custo:  x => x.r.item.cost || 0,
    min:    x => x.r.item.min || 0,
    saldo:  x => x.saldo,
    valor:  x => Math.max(x.saldo, 0) * (x.r.item.cost || 0),
    status: x => ({ negativo: 0, zerado: 1, abaixo: 2, ok: 3 })[x.st.id],
  }[f.sort] || (x => x.r.item.name.toLowerCase());
  linhas.sort((a, b) => { const A = chave(a), B = chave(b); return (A < B ? -1 : A > B ? 1 : 0) * f.dir; });

  const nOk = todas.filter(r => _estStatus(r, r.total, '').id === 'ok').length;
  const nCmv = todas.filter(r => estItemNoCMV(r.item, foraCmv)).length;
  const cats = [...new Set(todas.map(r => r.item.cat || 'Outros'))].sort();

  const card = (titulo, icone, corpo) => `
    <div style="background:var(--card-bg);border:1.5px solid var(--card-border);border-radius:var(--r12);padding:18px 20px;min-width:0">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <span style="font-size:var(--text-sm);font-weight:700;color:var(--text2)">${titulo}</span>
        <span style="width:32px;height:32px;border-radius:var(--r8);background:var(--purple-xlight);display:flex;align-items:center;justify-content:center">${lc(icone, 16, 'var(--purple)')}</span>
      </div>${corpo}</div>`;

  const chip = (on, onclick, txt, cor = 'var(--purple)', bg = 'var(--purple-xlight)') => `<button onclick="${onclick}"
    style="display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:99px;font-size:var(--text-sm);font-weight:600;font-family:inherit;cursor:pointer;white-space:nowrap;
    border:1.5px solid ${on ? cor : 'var(--border)'};background:${on ? bg : 'var(--card-bg)'};color:${on ? cor : 'var(--text2)'}">${txt}</button>`;

  // Filtro rápido de 2 opções (clicar na ativa volta para todos)
  const seg = (grupo, ops) => `<div style="display:inline-flex;border:1.5px solid var(--border);border-radius:99px;overflow:hidden;background:var(--card-bg)">${ops.map(([v, txt], k) => {
    const on = f[grupo] === v;
    return `<button onclick="_estFilToggle('${grupo}','${v}')" style="padding:7px 13px;font-size:var(--text-sm);font-weight:600;font-family:inherit;cursor:pointer;white-space:nowrap;border:none;${k ? 'border-left:1.5px solid var(--border);' : ''}background:${on ? 'var(--purple-xlight)' : 'transparent'};color:${on ? 'var(--purple)' : 'var(--text2)'}">${txt}</button>`;
  }).join('')}</div>`;

  const th = (id, txt, align = 'left') => {
    const on = f.sort === id;
    return `<th onclick="_estOrdenar('${id}')" style="text-align:${align};padding:11px 14px;font-size:var(--text-xs);font-weight:700;color:${on ? 'var(--purple)' : 'var(--muted)'};text-transform:uppercase;letter-spacing:.04em;cursor:pointer;white-space:nowrap;user-select:none">
      ${txt}${on ? (f.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  };

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-bottom:18px">
      ${card('Valor total em estoque', 'dollar-sign', `
        <div style="font-size:var(--text-3xl);font-weight:800;color:var(--text);letter-spacing:-.5px">${_estR(valorTotal)}</div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:var(--text-sm);margin-top:6px">
          <span><span style="color:var(--muted)">Entra no CMV</span> <strong>${_estR(valorCmv)}</strong></span>
          <span><span style="color:var(--muted)">Outras despesas</span> <strong>${_estR(valorTotal - valorCmv)}</strong></span>
        </div>`)}
      ${card('Itens por tipo', 'layers', `
        <div style="display:flex;gap:22px;align-items:baseline">
          <div><span style="font-size:var(--text-2xl);font-weight:800">${nIns}</span> <span style="font-size:var(--text-sm);color:var(--text2)">insumos</span></div>
          <div><span style="font-size:var(--text-2xl);font-weight:800">${nPrep}</span> <span style="font-size:var(--text-sm);color:var(--text2)">processados</span></div>
        </div>`)}
      ${_estCardTerceiro(todas, card)}
      ${card('Top categorias', 'bar-chart-2', topCats.length ? topCats.map(([c, v]) => `
        <div style="display:flex;justify-content:space-between;gap:10px;font-size:var(--text-sm);padding:2px 0">
          <span style="color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_estEsc(c)}</span>
          <strong style="white-space:nowrap">${_estR(v)}</strong></div>`).join('') : `<div style="color:var(--muted);font-size:var(--text-sm)">Sem valor em estoque</div>`)}
    </div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
      <span style="font-size:var(--text-sm);color:var(--muted);font-weight:600">Contado em</span>
      ${chip(!f.local, `_estFil.local='';_estRerender()`, 'Todos os locais')}
      ${locais.map(l => chip(f.local === l.id, `_estFil.local='${l.id}';_estRerender()`, _estEsc(l.label))).join('')}
      <button class="btn btn-ghost btn-sm" style="color:var(--muted)" onclick="goModule('configuracoes');setCfgTab('estoque')">${lc('settings', 13, 'currentColor')} Locais</button>
    </div>

    <div class="card" style="margin-bottom:0">
      <div style="padding:14px 16px;border-bottom:1.5px solid var(--border)">
        <div style="font-size:var(--text-lg);font-weight:800;margin-bottom:12px">Produtos em estoque</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input class="inp" placeholder="Buscar produto…" value="${_estEsc(f.q)}" style="flex:1;min-width:200px;max-width:340px;font-size:var(--text-md)"
          oninput="_estFil.q=this.value;clearTimeout(window._estQT);window._estQT=setTimeout(_estRerender,180)" id="estBusca">
        <details id="estCatsDd" style="position:relative" ${window._estCatsAberto ? 'open' : ''} ontoggle="window._estCatsAberto=this.open">
          <summary class="inp" style="width:auto;font-size:var(--text-md);cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;white-space:nowrap;${f.cats.length ? 'border-color:var(--purple);color:var(--purple);font-weight:700' : ''}">
            ${lc('filter', 13, 'currentColor')} ${f.cats.length === 0 ? 'Todas as categorias' : f.cats.length === 1 ? _estEsc(f.cats[0]) : `${f.cats.length} categorias`} ${lc('chevron-down', 13, 'currentColor')}</summary>
          <div style="position:absolute;top:calc(100% + 6px);left:0;z-index:30;background:var(--card-bg);border:1px solid var(--border);border-radius:var(--r10);box-shadow:0 10px 28px rgba(0,0,0,.15);padding:8px;min-width:260px;max-height:340px;overflow-y:auto">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:2px 6px 6px;border-bottom:1px solid var(--border);margin-bottom:4px">
              <span style="font-size:var(--text-xs);font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">Categorias</span>
              <span style="display:flex;gap:8px"><button class="btn btn-ghost btn-xs" onclick="_estFil.cats=${_estEsc(JSON.stringify(cats))};_estRerender(true)">Todas</button><button class="btn btn-ghost btn-xs" onclick="_estFil.cats=[];_estRerender(true)">Limpar</button></span>
            </div>
            ${cats.map(c => `<label style="display:flex;align-items:center;gap:8px;padding:6px;border-radius:var(--r6);cursor:pointer;font-size:var(--text-sm);text-transform:none;letter-spacing:0;color:var(--text);font-weight:500">
              <input type="checkbox" ${f.cats.includes(c) ? 'checked' : ''} onchange="_estFilCat(${_estEsc(JSON.stringify(c))}, this.checked)" style="accent-color:var(--purple);width:15px;height:15px"> ${_estEsc(c)}
              <span style="margin-left:auto;font-size:var(--text-xs);color:var(--muted)">${todas.filter(r => (r.item.cat || 'Outros') === c).length}</span></label>`).join('')}
          </div>
        </details>
        ${seg('cmv', [['cmv', `CMV ${nCmv}`], ['outras', `Outras ${todas.length - nCmv}`]])}
        ${seg('tipo', [['ins', `Insumos ${nIns}`], ['proc', `Processados ${nPrep}`]])}
        ${seg('nivel', [['ideal', `Ideal ${nOk}`], ['abaixo', `Abaixo ${todas.length - nOk}`]])}
        ${f.cats.length || f.cmv || f.tipo || f.nivel ? `<button class="btn btn-ghost btn-sm" style="color:var(--muted)" onclick="Object.assign(_estFil,{cats:[],cmv:'',tipo:'',nivel:''});_estRerender()">${lc('x', 12, 'currentColor')} Limpar filtros</button>` : ''}
        </div>
      </div>
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
          <thead style="background:var(--surface2)"><tr>
            ${th('nome', 'Produto')}${th('cat', 'Categoria')}
            ${th('custo', 'Custo', 'right')}<th style="text-align:right;padding:11px 14px;font-size:var(--text-xs);font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;white-space:nowrap">Últ. compra</th>
            ${th('min', 'Mínimo', 'right')}${th('saldo', 'Estoque atual', 'right')}
            ${th('valor', 'Valor', 'right')}${th('status', 'Status')}
          </tr></thead>
          <tbody>
            ${linhas.length ? linhas.map(({ r, saldo, st }) => {
              const it = r.item;
              const ult = estUltimoPreco(it.id);
              const sub = r.semContagem ? `<span style="color:var(--orange-dark)">sem contagem</span>`
                        : (d => d ? `contado ${_estData(d)}` : '')(r.porLocal[EST_LOJA]?.baseData);
              const corSaldo = st.id === 'abaixo' ? 'var(--warning-fg)' : (st.id === 'zerado' || st.id === 'negativo') ? 'var(--danger-fg)' : 'var(--text)';
              return `<tr onclick="estAbrirDetalheItem(${it.id})" style="border-top:1px solid var(--border);cursor:pointer"
                  onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background=''">
                <td style="padding:12px 14px">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <span style="font-weight:600">${_estEsc(it.name)}</span>
                    ${it.isProd ? `<span class="badge b-orange" style="font-size:var(--text-2xs)">Processado</span>` : ''}
                    ${debAuto.has(it.id) ? `<span title="Débito automático pela ficha técnica" style="line-height:0">${lc('zap', 12, 'var(--green)')}</span>` : ''}
                  </div>
                  ${!f.local && estLocaisDoItem(it)[0] === EST_SEM_LOCAL ? `<div style="font-size:var(--text-xs);color:var(--orange-dark);margin-top:2px">sem local definido</div>` : ''}
                </td>
                <td style="padding:12px 14px;color:var(--text2);font-size:var(--text-sm)">${_estEsc(it.cat || '—')}</td>
                <td style="padding:12px 14px;text-align:right;white-space:nowrap">${it.cost ? _estR(it.cost) : '—'}</td>
                <td style="padding:12px 14px;text-align:right;white-space:nowrap;color:var(--text2)">${ult ? _estR(ult.precoUnit) : '—'}</td>
                <td style="padding:12px 14px;text-align:right;white-space:nowrap;color:var(--text2)">${it.min ? `${_estQ(it.min)} ${_estEsc(it.unit)}` : '—'}</td>
                <td style="padding:12px 14px;text-align:right;white-space:nowrap">
                  <div style="font-weight:700;color:${corSaldo}">${_estQ(saldo)} ${_estEsc(it.unit)}</div>
                  <div style="font-size:var(--text-xs);color:var(--muted)">${sub}</div>
                  ${Math.abs(r.terceiro) > 0.0005 ? `<div style="font-size:var(--text-xs);color:var(--info-fg);font-weight:600">+ ${_estQ(r.terceiro)} na Gráfica</div>` : ''}</td>
                <td style="padding:12px 14px;text-align:right;white-space:nowrap">${_estR(Math.max(saldo, 0) * (it.cost || 0))}</td>
                <td style="padding:12px 14px"><span class="badge ${st.cls}">${st.label}</span></td>
              </tr>`;
            }).join('') : `<tr><td colspan="8" style="padding:40px;text-align:center;color:var(--muted)">Nenhum item com esses filtros</td></tr>`}
          </tbody>
        </table>
      </div>
      <div style="padding:10px 16px;border-top:1.5px solid var(--border);font-size:var(--text-xs);color:var(--muted)">
        ${linhas.length} de ${todas.length} itens · calculado às ${new Date(dados.geradoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </div>
    </div>`;

  // Mantém o foco da busca depois do re-render
  if (document.activeElement?.id !== 'estBusca' && window._estBuscaFocada) {
    const b = document.getElementById('estBusca');
    if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
  }
}

function _estRerender() {
  window._estBuscaFocada = document.activeElement?.id === 'estBusca';
  if (_estSaldosCache) _estRenderAbaEstoqueConteudo(_estSaldosCache);
}

function _estOrdenar(col) {
  if (_estFil.sort === col) _estFil.dir *= -1;
  else { _estFil.sort = col; _estFil.dir = ['saldo', 'valor', 'custo', 'min'].includes(col) ? -1 : 1; }
  _estRerender();
}

// ── Detalhe do item: de onde vem o saldo ───────────────────────

function estAbrirDetalheItem(itemId) {
  const r = _estSaldosCache?.porItem.get(itemId);
  if (!r) return;
  const it = r.item;
  const u  = _estEsc(it.unit);
  const origens = estDebitoAutoMapa().get(it.id) || [];
  const sinal = n => n > 0.0005 ? `+${_estQ(n)}` : n < -0.0005 ? `−${_estQ(-n)}` : '—';
  const cor   = n => n > 0.0005 ? 'var(--green)' : n < -0.0005 ? 'var(--red)' : 'var(--muted)';

  const linhasLocal = Object.entries(r.porLocal).filter(([c, p]) => c === EST_LOJA || Math.abs(p.saldo) > 0.0005 || estTerceiroDoItem(it) === c).map(([c, p]) => `
    <tr style="border-top:1px solid var(--border)">
      <td style="padding:10px 12px;font-weight:600">${_estEsc(estCentroLabel(c))}
        <div style="font-size:var(--text-2xs);color:var(--muted);font-weight:500">${c === EST_LOJA ? 'saldo da loja' : 'guardado no fornecedor'}</div></td>
      <td style="padding:10px 12px;text-align:right;white-space:nowrap">${_estQ(p.base)}
        <div style="font-size:var(--text-2xs);color:var(--muted)">${p.baseData ? 'contagem ' + _estData(p.baseData) : r.semContagem && c === EST_LOJA && p.base ? 'saldo antigo' : c === EST_LOJA ? 'sem contagem' : '—'}</div></td>
      <td style="padding:10px 12px;text-align:right;color:${cor(p.entradas)}">${sinal(p.entradas)}</td>
      <td style="padding:10px 12px;text-align:right;color:${cor(p.vendas)}">${sinal(p.vendas)}</td>
      <td style="padding:10px 12px;text-align:right;color:${cor(p.baixas)}">${sinal(p.baixas)}</td>
      <td style="padding:10px 12px;text-align:right;color:${cor(p.transferencias)}">${sinal(p.transferencias)}</td>
      <td style="padding:10px 12px;text-align:right;font-weight:800;white-space:nowrap">${_estQ(p.saldo)} ${u}</td>
    </tr>`).join('');
  const locCont = estLocaisDoItem(it).filter(l => l !== EST_SEM_LOCAL);

  document.getElementById('ovEstItem')?.remove();
  const ov = document.createElement('div'); ov.className = 'overlay open'; ov.id = 'ovEstItem';
  ov.innerHTML = `<div class="modal" style="width:820px;max-width:calc(100vw - 32px);max-height:calc(100vh - 48px);overflow-y:auto;padding:24px 26px" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:16px">
      <div>
        <div style="font-size:var(--text-xl);font-weight:800">${_estEsc(it.name)}</div>
        <div style="font-size:var(--text-sm);color:var(--muted);margin-top:2px">${_estEsc(it.cat || '')} · ${it.isProd ? 'Processado' : 'Insumo'} · custo ${it.cost ? _estR(it.cost) + '/' + u : '—'}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:var(--text-xs);color:var(--muted);text-transform:uppercase;letter-spacing:.04em;font-weight:700">Estoque atual</div>
        <div style="font-size:var(--text-2xl);font-weight:800;color:${r.total < -0.0005 ? 'var(--red)' : 'var(--text)'}">${_estQ(r.total)} ${u}</div>
      </div>
    </div>

    <div style="display:flex;gap:8px;align-items:flex-start;padding:10px 14px;border-radius:var(--r8);background:${origens.length ? 'var(--green-light)' : 'var(--surface2)'};font-size:var(--text-sm);line-height:1.5;margin-bottom:14px">
      <span style="line-height:0;margin-top:2px">${lc('zap', 14, origens.length ? 'var(--green)' : 'var(--muted)')}</span>
      <div>${origens.length
        ? `<strong style="color:var(--green)">Débito automático</strong> — sai do saldo da loja na venda de ${_estEsc(origens.slice(0, 6).join(', '))}${origens.length > 6 ? ` e mais ${origens.length - 6}` : ''}.`
        : `<strong>Sem débito automático</strong> — não está na ficha de nenhum produto vendido. Sai do saldo só na contagem ou por uma saída manual.`}</div>
    </div>

    ${r.semContagem ? `<div style="display:flex;gap:8px;padding:10px 14px;border-radius:var(--r8);background:var(--orange-light);color:var(--orange-dark);font-size:var(--text-sm);line-height:1.5;margin-bottom:14px">
      ${lc('info', 14, 'currentColor')}<div>Este item ainda não passou por uma contagem de ciclo. O saldo mostrado é o antigo (importado do Cardápio Web), sem descontar vendas. A partir da primeira contagem, ele passa a ser calculado aqui.</div>
    </div>` : ''}

    <div style="font-size:var(--text-sm);font-weight:700;color:var(--text2);margin-bottom:8px">De onde vem o saldo</div>
    <div style="border:1.5px solid var(--border);border-radius:var(--r8);overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
        <thead style="background:var(--surface2)"><tr>
          ${['Estoque', 'Base', 'Entradas', 'Vendas', 'Saídas', 'Entregas', 'Saldo'].map((h, i) =>
            `<th style="padding:9px 12px;text-align:${i ? 'right' : 'left'};font-size:var(--text-xs);font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">${h}</th>`).join('')}
        </tr></thead>
        <tbody>${linhasLocal}</tbody>
      </table>
    </div>
    <div style="font-size:var(--text-xs);color:var(--muted);margin-top:8px;line-height:1.5">
      Saldo da loja = soma do contado em todos os locais na última contagem + entradas (compras, entregas da Gráfica, produção, manuais) − vendas automáticas − saídas, tudo depois da contagem.
      ${estTerceiroDoItem(it) ? ' Na Gráfica = comprado − entregue para a loja.' : ''}
      <div style="margin-top:4px">Contado em: <strong>${locCont.length ? locCont.map(l => _estEsc(estLocalLabel(l))).join(', ') : '<span style="color:var(--orange-dark)">nenhum local (defina no cadastro)</span>'}</strong></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
      ${estTerceiroDoItem(it) && typeof estSolicitarEntrega === 'function' ? `<button class="btn btn-outline" onclick="document.getElementById('ovEstItem')?.remove();estSolicitarEntrega('${estTerceiroDoItem(it)}', ${it.id})">${lc('truck', 13, 'currentColor')} Solicitar entrega da Gráfica</button>` : ''}
      <button class="btn btn-outline" onclick="${it.isProd ? `openEditPreparo(${it.id})` : `openEditItem(${it.id})`};document.getElementById('ovEstItem')?.remove()">${lc('edit-2', 13, 'currentColor')} Editar cadastro</button>
      <button class="btn btn-primary" onclick="this.closest('.overlay').remove()">Fechar</button>
    </div>
  </div>`;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}

// Card "Na Gráfica": o que já foi comprado e ainda está guardado no fornecedor
function _estCardTerceiro(todas, card) {
  const ters = estLocaisTerceiro();
  if (!ters.length) return '';
  return ters.map(t => {
    const its = todas.filter(r => (r.porLocal[t.id] && Math.abs(r.porLocal[t.id].saldo) > 0.0005) || estTerceiroDoItem(r.item) === t.id)
      .map(r => ({ r, s: r.porLocal[t.id]?.saldo || 0 })).sort((a, b) => a.r.item.name.localeCompare(b.r.item.name));
    const valor = its.reduce((s, x) => s + Math.max(x.s, 0) * (x.r.item.cost || 0), 0);
    return card(`Na ${_estEsc(t.label)}`, 'truck', `
      <div style="font-size:var(--text-2xl);font-weight:800;letter-spacing:-.5px">${_estR(valor)}</div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">já pago, ainda fora da loja (não entra no CMV)</div>
      ${its.slice(0, 5).map(x => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:var(--text-sm);padding:1px 0">
        <span style="color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_estEsc(x.r.item.name)}</span>
        <strong style="white-space:nowrap;color:${x.s < -0.0005 ? 'var(--danger-fg)' : 'var(--text)'}">${_estQ(x.s)} ${_estEsc(x.r.item.unit)}</strong></div>`).join('')}
      ${typeof estSolicitarEntrega === 'function' ? `<button class="btn btn-outline btn-sm" style="margin-top:8px;width:100%" onclick="estSolicitarEntrega('${t.id}')">${lc('truck', 13, 'currentColor')} Solicitar entrega</button>` : ''}`);
  }).join('');
}
