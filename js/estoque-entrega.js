/**
 * VTP Compras — Vai Ter Pizza!
 * estoque-entrega.js — Entregas do estoque em terceiro (Gráfica) para a loja
 *
 * Como funciona a gráfica: compramos em grande quantidade (ex.: 7.000 caixas),
 * a nota vem, mas o produto fica lá. A compra entra no estoque da Gráfica (não
 * na loja, não no CMV). Conforme precisamos, pedimos uma entrega:
 *
 *   Solicitar entrega (Estoque ou Recebimento) → aparece no Recebimento como
 *   "Entrega · Gráfica" → conferência igual à de uma compra (o que chegou) →
 *   sai do saldo da Gráfica e entra no saldo da loja.
 *
 * A entrega é uma transferência gráfica → loja (est_movimentacoes, ref_tipo
 * 'entrega'), sem conta a pagar (a nota já foi lançada). No CMV ela conta como
 * COMPRA da loja, pelo custo do item. Não existe contagem na gráfica: o saldo
 * de lá é comprado − entregue.
 *
 * Dados: est_entregas / est_entrega_itens (migration 20261203120000).
 */

const ENT_STATUS = {
  solicitada: { label: 'Entrega solicitada', cls: 'b-purple', icon: 'send'         },
  recebida:   { label: 'Entrega recebida',   cls: 'b-green',  icon: 'check-circle' },
  cancelada:  { label: 'Entrega cancelada',  cls: 'b-red',    icon: 'x-circle'     },
};

// Itens guardados num terceiro (cadastro) ou que ainda têm saldo lá
function _entItensDoTerceiro(ter, saldos) {
  return items.filter(i => i.active !== false && (estTerceiroDoItem(i) === ter
      || Math.abs(saldos?.porItem.get(i.id)?.porLocal[ter]?.saldo || 0) > 0.0005))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ── Carregar (usado pelo Recebimento) ──────────────────────────
// Solicitadas sempre aparecem; recebidas e canceladas pela data em que fecharam.
async function estEntregasCarregar(inicioISO, fimISO) {
  const ents = await cpSelect('est_entregas', q => q.select('*')
    .or(`status.eq.solicitada,and(updated_at.gte.${inicioISO},created_at.lte.${fimISO})`).order('created_at', { ascending: false }));
  const lista = ents.filter(e => e.status === 'solicitada' || (t => t >= _estMs(inicioISO) && t <= _estMs(fimISO))(_estMs(e.recebido_em || e.updated_at)));
  const ids = lista.map(e => e.id);
  const itens = ids.length ? await cpSelect('est_entrega_itens', q => q.select('*').in('entrega_id', ids)) : [];
  const porEnt = new Map();
  itens.forEach(i => { if (!porEnt.has(i.entrega_id)) porEnt.set(i.entrega_id, []); porEnt.get(i.entrega_id).push(i); });
  return lista.map(e => ({ ...e, itens: porEnt.get(e.id) || [] }));
}

const _entValor = e => e.itens.reduce((s, i) => s + (Number(e.status === 'recebida' ? i.qtd_recebida : i.qtd_solicitada) || 0) * (Number(i.custo_unit) || 0), 0);

// Linha da tabela do Recebimento
function estEntregaLinhaRecebimento(e) {
  const st = ENT_STATUS[e.status] || ENT_STATUS.solicitada;
  const aberta = e.status === 'solicitada';
  const fundo = aberta ? 'background:color-mix(in srgb, var(--info-bg) 35%, transparent)'
    : e.status === 'recebida' ? 'background:color-mix(in srgb, var(--success-bg) 45%, transparent)' : 'opacity:.6';
  const diverg = Array.isArray(e.divergencias) && e.divergencias.length;
  return `<tr onclick="${aberta ? `estConferirEntrega('${e.id}')` : `estVerEntrega('${e.id}')`}" style="border-top:1px solid var(--border);cursor:pointer;${fundo}">
    <td style="padding:12px 14px"><div style="font-weight:700">${_estEsc(estLocalLabel(e.local_terceiro))}</div>
      <div style="font-size:var(--text-xs);color:var(--muted)">entrega #${e.numero} · pedida ${_estDH(e.created_at)}${e.criado_por ? ' por ' + _estEsc(e.criado_por) : ''}</div></td>
    <td style="padding:12px 14px"><span class="badge d-badge d-badge-soft d-badge-sm ${st.cls}" style="font-size:var(--text-xs);padding:4px 10px;display:inline-flex;align-items:center;gap:4px;white-space:nowrap">${lc('truck', 11, 'currentColor')} ${st.label}</span>
      ${e.recebido_em ? `<div style="font-size:var(--text-xs);color:var(--text2);margin-top:3px">recebida ${_estDH(e.recebido_em)}${e.recebido_por ? ' por ' + _estEsc(e.recebido_por) : ''}</div>` : ''}
      ${diverg ? `<div style="display:inline-flex;align-items:center;gap:4px;margin-top:4px;font-size:var(--text-xs);font-weight:700;color:var(--orange-dark)">${lc('alert-triangle', 11, 'currentColor')} com divergência (${e.divergencias.length})</div>` : ''}
      ${e.status === 'cancelada' && e.cancelado_motivo ? `<div style="font-size:var(--text-xs);color:var(--muted);margin-top:3px">"${_estEsc(e.cancelado_motivo)}"</div>` : ''}</td>
    <td style="padding:12px 14px;white-space:nowrap">${e.previsao ? cpDataBr(e.previsao) : '<span style="color:var(--muted)">—</span>'}</td>
    <td style="padding:12px 14px;text-align:right">${e.itens.length}</td>
    <td style="padding:12px 14px;text-align:right;font-weight:700;white-space:nowrap" title="Valor que entra na loja (já pago na nota da gráfica)">${_estR(_entValor(e))}</td>
    <td style="padding:12px 14px">${aberta
      ? `<button class="btn d-btn btn-primary d-btn-primary btn-xs d-btn-xs" onclick="event.stopPropagation();estConferirEntrega('${e.id}')">${lc('clipboard-check', 12, '#fff')} Conferir</button>`
      : `<button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="event.stopPropagation();estVerEntrega('${e.id}')">${lc('eye', 12, 'currentColor')} Ver</button>`}</td></tr>`;
}

const _entAchar = id => (_rcDados?.entregas || []).find(e => e.id === id);
function _entRecarregar() {
  _rcDados = null;
  if (typeof _cpAba !== 'undefined' && _cpAba === 'recebimento' && document.getElementById('cpAbaBody')) cpRenderAbaRecebimento(true);
  if (typeof _estCpAba !== 'undefined' && _estCpAba === 'estoque' && document.getElementById('estAbaBody')) estRenderAbaEstoque(true);
}

// ── Solicitar ──────────────────────────────────────────────────

let _entNova = null;

async function estSolicitarEntrega(ter = null, itemId = null) {
  const ters = estLocaisTerceiro();
  if (!ters.length) return toast('Nenhum local marcado como estoque em terceiro (Configurações › Locais)', 'err');
  ter = ter || ters[0].id;
  let saldos = null;
  try { saldos = await estSaldos(); } catch (e) { /* sem saldo na tela */ }
  const lista = _entItensDoTerceiro(ter, saldos);
  if (!lista.length) return toast(`Nenhum insumo guardado em ${estLocalLabel(ter)}`, 'err');
  _entNova = { ter, lista: lista.map(i => i.id) };
  const sl = (id, c) => saldos?.porItem.get(id)?.porLocal[c]?.saldo;
  const amanha = new Date(Date.now() + 864e5); amanha.setMinutes(amanha.getMinutes() - amanha.getTimezoneOffset());
  _estModal('ovEntNova', `Solicitar entrega · ${_estEsc(estLocalLabel(ter))}`, `
    ${ters.length > 1 ? _estCampo('De onde', `<select class="inp d-select" onchange="document.getElementById('ovEntNova').remove();estSolicitarEntrega(this.value)">${ters.map(t => `<option value="${t.id}"${t.id === ter ? ' selected' : ''}>${_estEsc(t.label)}</option>`).join('')}</select>`) : ''}
    <div style="border:1px solid var(--border);border-radius:var(--radius-field);overflow:hidden">
      <table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-sm)">
        <thead style="background:var(--surface2)"><tr>
          <th style="padding:9px 12px;text-align:left;font-size:var(--text-xs);color:var(--muted);">Item</th>
          <th style="padding:9px 12px;text-align:right;font-size:var(--text-xs);color:var(--muted);">Na gráfica</th>
          <th style="padding:9px 12px;text-align:right;font-size:var(--text-xs);color:var(--muted);">Na loja</th>
          <th style="padding:9px 12px;text-align:right;font-size:var(--text-xs);color:var(--muted);width:130px">Pedir</th></tr></thead>
        <tbody>${lista.map(i => { const g = sl(i.id, ter), l = saldos?.porItem.get(i.id)?.total; return `<tr style="border-top:1px solid var(--border)">
          <td style="padding:9px 12px;font-weight:600">${_estEsc(i.name)}</td>
          <td style="padding:9px 12px;text-align:right;white-space:nowrap;color:${g < -0.0005 ? 'var(--danger-fg)' : 'var(--text)'}">${g != null ? `${_estQ(g)} ${_estEsc(i.unit)}` : '—'}</td>
          <td style="padding:9px 12px;text-align:right;white-space:nowrap;color:var(--text2)">${l != null ? `${_estQ(l)} ${_estEsc(i.unit)}` : '—'}</td>
          <td style="padding:6px 12px"><input class="inp d-input" id="entQ${i.id}" inputmode="decimal" placeholder="0" style="text-align:right" ${i.id === itemId ? 'autofocus' : ''}></td></tr>`; }).join('')}</tbody>
      </table>
    </div>
    <div class="f2">
      ${_estCampo('Previsão de entrega', `<input class="inp d-input" type="date" id="entPrev" value="${amanha.toISOString().slice(0, 10)}">`)}
      ${_estCampo('Observação', `<input class="inp d-input" id="entObs" placeholder="opcional">`)}
    </div>
    ${_estDica('Ao salvar, a mensagem para a gráfica é copiada. Quando chegar, confira em Compras › Recebimento: só então sai da gráfica e entra na loja.')}`,
    '_entSalvarNova()', 'Solicitar entrega', 640, 'Pede uma parte do que já foi comprado e está guardado na gráfica.');
  setTimeout(() => document.getElementById(`entQ${itemId || lista[0].id}`)?.focus(), 60);
}

async function _entSalvarNova() {
  const n = _entNova; if (!n) return;
  const linhas = n.lista.map(id => ({ item: items.find(i => i.id === id), qtd: _estNumBr(document.getElementById('entQ' + id)?.value, items.find(i => i.id === id)?.unit) }))
    .filter(x => x.item && x.qtd > 0);
  if (!linhas.length) return toast('Informe a quantidade de pelo menos um item', 'err');
  const btn = document.getElementById('ovEntNova-salvar');
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }
  try {
    const user = estUsuario();
    const [ent] = await cpInsert('est_entregas', { local_terceiro: n.ter, previsao: document.getElementById('entPrev').value || null,
      obs: document.getElementById('entObs').value.trim() || null, criado_por: user });
    await cpInsert('est_entrega_itens', linhas.map(x => ({ entrega_id: ent.id, item_id: x.item.id, item_nome: x.item.name, unidade: x.item.unit || null,
      qtd_solicitada: _estRound(x.qtd), custo_unit: Number(x.item.cost) || 0, criado_por: user })));
    const msg = `Olá! Pedido de entrega #${ent.numero} (Vai Ter Pizza):\n${linhas.map(x => `• ${_estQ(x.qtd)} ${x.item.unit || ''} — ${x.item.name}`).join('\n')}${ent.previsao ? `\nPara: ${cpDataBr(ent.previsao)}` : ''}`;
    try { await navigator.clipboard.writeText(msg); } catch (e) { /* sem permissão de clipboard */ }
    document.getElementById('ovEntNova')?.remove();
    toast(`Entrega #${ent.numero} solicitada · mensagem copiada para enviar à gráfica`, 'ok');
    _entRecarregar();
  } catch (e) {
    toast('Não consegui salvar a entrega: ' + e.message, 'err');
    if (btn) { btn.disabled = false; btn.textContent = 'Solicitar entrega'; }
  }
}

// ── Conferir (Recebimento) ─────────────────────────────────────

async function estConferirEntrega(id) {
  const e = _entAchar(id); if (!e) return;
  let saldos = null;
  try { saldos = await estSaldos(); } catch (er) { /* sem saldo */ }
  const g = itemId => saldos?.porItem.get(itemId)?.porLocal[e.local_terceiro]?.saldo;
  _estModal('ovEntConf', `Conferência · Entrega #${e.numero} · ${_estEsc(estLocalLabel(e.local_terceiro))}`, `
    <div style="display:flex;flex-direction:column;gap:10px">${e.itens.map((i, k) => `
      <div style="border:1px solid var(--border);border-radius:var(--radius-field);padding:10px 12px;display:grid;grid-template-columns:1fr 150px;gap:10px;align-items:end">
        <div><div style="font-weight:700;font-size:var(--text-md)">${_estEsc(i.item_nome)}</div>
          <div style="font-size:var(--text-xs);color:var(--muted)">pedido: <b style="color:var(--text)">${_estQ(i.qtd_solicitada)} ${_estEsc(i.unidade || '')}</b>${g(i.item_id) != null ? ` · na gráfica: ${_estQ(g(i.item_id))} ${_estEsc(i.unidade || '')}` : ''}</div></div>
        ${_estCampo(`Chegou (${_estEsc(i.unidade || 'un')})`, `<input class="inp d-input" id="ecQ${k}" inputmode="decimal" value="${_estFmtInp(i.qtd_solicitada)}" style="text-align:right">`, 'margin:0')}
      </div>`).join('')}</div>
    ${_estCampo('Observação', `<input class="inp d-input" id="ecObs" placeholder="ex.: 2 caixas amassadas">`)}
    ${_estDica('Conte o que chegou. Ao confirmar: sai da gráfica, entra no estoque da loja e conta como compra no CMV (sem conta a pagar — a nota já foi lançada).')}
    <div style="display:flex;justify-content:flex-start;margin-top:4px"><button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" style="color:var(--danger-fg)" onclick="_entCancelar('${e.id}')">${lc('x-circle', 13, 'currentColor')} Cancelar entrega</button></div>`,
    `_entConfirmar('${e.id}')`, 'Dar entrada na loja', 640, e.obs ? _estEsc(e.obs) : 'Confira as quantidades que chegaram da gráfica.');
}

async function _entConfirmar(id) {
  const e = _entAchar(id); if (!e) return;
  const plano = e.itens.map((i, k) => ({ i, qtd: _estNumBr(document.getElementById('ecQ' + k)?.value, i.unidade) }));
  if (plano.some(p => isNaN(p.qtd) || p.qtd < 0)) return toast('Confira as quantidades', 'err');
  if (!plano.some(p => p.qtd > 0)) return toast('Nada chegou? Use "Cancelar entrega".', 'err');
  const btn = document.getElementById('ovEntConf-salvar');
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }
  try {
    const agora = new Date().toISOString(), user = estUsuario();
    const obs = document.getElementById('ecObs').value.trim();
    const movs = plano.filter(p => p.qtd > 0).map(p => {
      const item = items.find(x => x.id === p.i.item_id) || { id: p.i.item_id, name: p.i.item_nome, unit: p.i.unidade };
      return _estMovRow(item, { tipo: 'transferencia', sinal: 0, qtd: _estRound(p.qtd), local_origem: e.local_terceiro, local_destino: EST_LOJA,
        custo_unit: Number(p.i.custo_unit) || Number(item.cost) || 0, motivo: `Entrega #${e.numero} · ${estLocalLabel(e.local_terceiro)}`,
        ref_tipo: 'entrega', ref_id: p.i.id, data_mov: agora });
    });
    await estInserirMovs(movs);
    for (const p of plano) await cpUpdate('est_entrega_itens', p.i.id, { qtd_recebida: _estRound(p.qtd) });
    const divergencias = plano.filter(p => Math.abs(p.qtd - Number(p.i.qtd_solicitada)) > 0.0005)
      .map(p => ({ item_id: p.i.item_id, item_nome: p.i.item_nome, pedido: Number(p.i.qtd_solicitada), recebido: _estRound(p.qtd) }));
    await cpUpdate('est_entregas', id, { status: 'recebida', recebido_em: agora, recebido_por: user,
      divergencias: divergencias.length ? divergencias : null, obs: [e.obs, obs].filter(Boolean).join(' · ') || null });
    document.getElementById('ovEntConf')?.remove();
    toast(`Entrega #${e.numero} recebida · ${movs.length} item(ns) na loja`, 'ok');
    if (typeof _cmvCache !== 'undefined') _cmvCache = {};
    _entRecarregar();
  } catch (er) {
    toast('Não consegui registrar a entrega: ' + er.message, 'err');
    if (btn) { btn.disabled = false; btn.textContent = 'Dar entrada na loja'; }
  }
}

function _entCancelar(id) {
  const e = _entAchar(id); if (!e) return;
  vtpConfirm({
    title: `Cancelar a entrega #${e.numero}?`,
    message: 'Nada entra na loja e o saldo da gráfica não muda.',
    confirmLabel: 'Cancelar entrega',
    onConfirm: async () => {
      try {
        await cpUpdate('est_entregas', id, { status: 'cancelada', cancelado_motivo: 'Cancelada no recebimento' });
        document.getElementById('ovEntConf')?.remove();
        toast(`Entrega #${e.numero} cancelada`, 'ok');
        _entRecarregar();
      } catch (er) { toast('Não consegui cancelar: ' + er.message, 'err'); }
    },
  });
}

function estVerEntrega(id) {
  const e = _entAchar(id); if (!e) return;
  const st = ENT_STATUS[e.status];
  _estModal('ovEntVer', `Entrega #${e.numero} · ${_estEsc(estLocalLabel(e.local_terceiro))}`, `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="badge d-badge d-badge-soft d-badge-sm ${st.cls}">${st.label}</span>
      <span style="font-size:var(--text-sm);color:var(--text2)">pedida ${_estDH(e.created_at)}${e.criado_por ? ' por ' + _estEsc(e.criado_por) : ''}${e.recebido_em ? ` · recebida ${_estDH(e.recebido_em)}${e.recebido_por ? ' por ' + _estEsc(e.recebido_por) : ''}` : ''}</span></div>
    <div style="border:1px solid var(--border);border-radius:var(--radius-field);overflow:hidden">
      <table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-sm)">
        <thead style="background:var(--surface2)"><tr>${['Item', 'Pedido', 'Chegou', 'Valor'].map((h, k) => `<th style="padding:9px 12px;text-align:${k ? 'right' : 'left'};font-size:var(--text-xs);color:var(--muted);">${h}</th>`).join('')}</tr></thead>
        <tbody>${e.itens.map(i => { const dif = i.qtd_recebida != null && Math.abs(Number(i.qtd_recebida) - Number(i.qtd_solicitada)) > 0.0005; return `<tr style="border-top:1px solid var(--border)">
          <td style="padding:9px 12px;font-weight:600">${_estEsc(i.item_nome)}</td>
          <td style="padding:9px 12px;text-align:right">${_estQ(i.qtd_solicitada)} ${_estEsc(i.unidade || '')}</td>
          <td style="padding:9px 12px;text-align:right;font-weight:700;color:${dif ? 'var(--orange-dark)' : 'var(--text)'}">${i.qtd_recebida != null ? `${_estQ(i.qtd_recebida)} ${_estEsc(i.unidade || '')}` : '—'}</td>
          <td style="padding:9px 12px;text-align:right">${_estR((Number(i.qtd_recebida ?? 0)) * (Number(i.custo_unit) || 0))}</td></tr>`; }).join('')}</tbody>
      </table>
    </div>
    ${e.obs ? _estDica(_estEsc(e.obs)) : ''}`, "document.getElementById('ovEntVer').remove()", 'Fechar', 600);
}
