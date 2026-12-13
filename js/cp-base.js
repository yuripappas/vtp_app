/**
 * VTP Compras — Vai Ter Pizza!
 * cp-base.js — Módulo de Compras (novo): abas no topo, dados e utilitários
 *
 * Abas: Compras (visão geral + Nova compra) · Cotação · Recebimento
 *
 * Fluxo: Cotação (um pedido por fornecedor: rascunho → aprovação → aprovado →
 * enviado) → Recebimento (conferência com a nota) → Compra + entrada no estoque.
 * Compra avulsa (Nova compra) vai direto para Compras + estoque.
 * Listas e lotes de cotação antigos (cp-listas.js / cp-cotacao.js) ficam só
 * como histórico; algumas funções deles são reaproveitadas.
 *
 * Dados: tabelas cp_* no Supabase (migration 20261013120000). Fornecedores
 * continuam em vtp_suppliers. Entrada no estoque = est_movimentacoes
 * 'recebimento' (ref_tipo 'compra', ref_id = cp_compra_itens.id).
 */

const CP_ABAS = [
  { id: 'compras',     icon: 'shopping-bag',   label: 'Compras'        },
  { id: 'cotacao',     icon: 'tag',            label: 'Cotação' },
  { id: 'recebimento', icon: 'truck',          label: 'Recebimento' },
];

let _cpAba = 'compras';
const _CP_ABA_PERM = { compras: 'Compras', cotacao: 'Compras: Cotação', recebimento: 'Compras: Recebimento' };
const _cpAbas = () => abasPermitidas(CP_ABAS, _CP_ABA_PERM);
window._vtpGetTab_compras = () => _cpAba;
window._vtpSetTab_compras = v => { if (v === 'listas') v = 'cotacao'; if (CP_ABAS.some(a => a.id === v)) _cpAba = v; };

function cpTabsHtml() {
  const abas = _cpAbas();
  if (abas.length && !abas.some(a => a.id === _cpAba)) _cpAba = abas[0].id;
  return `<div class="d-tabs ds-tabbar" style="padding:8px 24px 0">
    ${abas.map(a => {
      const on = _cpAba === a.id;
      return `<button onclick="cpSetAba('${a.id}')"
        class="d-tab${on ? ' active' : ''}">
        ${lc(a.icon, 15, 'currentColor')} ${a.label}${a.breve ? ' <span class="badge d-badge d-badge-soft d-badge-sm b-gray d-badge-neutral" style="font-size:var(--text-2xs)">em breve</span>' : ''}</button>`;
    }).join('')}
    ${temPerm('Fornecedores') ? `<button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" style="margin-left:auto;margin-bottom:6px;color:var(--muted)" onclick="goModule('configuracoes');setCfgTab('fornecedores')">${lc('truck', 13, 'currentColor')} Fornecedores</button>` : ''}
  </div>`;
}

function cpSetAba(aba) {
  if (!_cpAbas().some(a => a.id === aba)) return toast('Acesso não permitido para seu perfil', 'err');
  _cpAba = aba;
  renderComprasLayout();
}

// Chamado por renderComprasLayout (compras.js) quando a aba não é o fluxo antigo
function cpRenderAba() {
  const el = document.getElementById('cpSectionContent');
  if (!el) return;
  const abas = _cpAbas();
  const aba = abas.find(a => a.id === _cpAba) || abas[0];
  if (!aba) { el.innerHTML = '<div class="empty">Seu acesso não inclui nenhuma aba de Compras.</div>'; return; }
  _cpAba = aba.id;
  if (aba.breve) {  // (nenhuma aba em construção no momento)
    el.innerHTML = `<div style="padding:60px 24px;text-align:center;color:var(--muted);font-size:var(--text-md)">
      ${lc(aba.icon, 28, 'var(--muted)')}<div style="font-size:var(--text-lg);font-weight:800;color:var(--text);margin:10px 0 4px">${aba.label}</div>
      Esta aba chega nas próximas entregas do módulo novo.</div>`;
    return;
  }
  el.innerHTML = `<div style="padding:20px 24px" id="cpAbaBody"></div>`;
  // Ao entrar na aba sempre busca de novo: outra pessoa pode ter lançado algo em outro aparelho
  if (aba.id === 'compras') cpRenderAbaCompras(true);
  else if (aba.id === 'cotacao') cpRenderAbaPedidos();
  else if (aba.id === 'recebimento') cpRenderAbaRecebimento(true);
}

// ── Dados ──────────────────────────────────────────────────────

const _cpSb = () => _estSb();

async function cpSelect(tabela, montar) {
  return _estSelectTodos(() => montar(_cpSb().from(tabela)));
}

async function cpInsert(tabela, rows) {
  const lista = Array.isArray(rows) ? rows : [rows];
  if (!lista.length) return [];
  const { data, error } = await _cpSb().from(tabela).insert(lista).select();
  if (error) throw new Error(error.message);
  return data;
}

async function cpUpdate(tabela, id, campos) {
  const { data, error } = await _cpSb().from(tabela).update({ ...campos, atualizado_por: estUsuario() }).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

// ── Período: semana de compras (segunda a domingo) ─────────────

function cpSegunda(d = new Date()) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const dow = x.getDay();                 // 0 = domingo
  x.setDate(x.getDate() - (dow === 0 ? 6 : dow - 1));
  return x;
}
const cpIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function cpSemana(offset = 0) {
  const seg = cpSegunda(); seg.setDate(seg.getDate() + offset * 7);
  const dom = new Date(seg); dom.setDate(dom.getDate() + 6);
  return { de: cpIso(seg), ate: cpIso(dom) };
}
const cpDataBr = iso => iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR') : '—';

// ── Fornecedores ───────────────────────────────────────────────

const cpFornecedor = id => (typeof suppliers !== 'undefined' ? suppliers : []).find(s => s.id === id) || null;
const cpSoDigitos = s => String(s || '').replace(/\D/g, '');

// Acha o fornecedor de uma nota: pelo CNPJ salvo no cadastro, senão pelo nome
function cpAcharFornecedor(nome, doc) {
  const d = cpSoDigitos(doc);
  const lista = (typeof suppliers !== 'undefined' ? suppliers : []).filter(s => s.active !== false);
  if (d) { const s = lista.find(x => cpSoDigitos(x.cnpj) === d); if (s) return { s, certo: true }; }
  if (nome && typeof _cwRank === 'function') {
    const c = _cwRank(nome, lista, 'name', 1, 0.5)[0];
    if (c) return { s: c.x, certo: false };
  }
  return null;
}

// Chave do fornecedor para a memória nota → insumo
const cpChaveForn = (doc, fornId, nome) => cpSoDigitos(doc) || (fornId ? 'forn:' + fornId : 'nome:' + (typeof _cwNorm === 'function' ? _cwNorm(nome) : String(nome || '').toLowerCase()));
const cpChaveProduto = (cod, desc) => (cod && String(cod).trim()) || ('desc:' + (typeof _cwNorm === 'function' ? _cwNorm(desc) : String(desc || '').toLowerCase()));

// ── Anexos (bucket cp-anexos) ──────────────────────────────────

async function cpUploadAnexo(file, pasta = 'notas') {
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const agora = new Date();
  const path = `${pasta}/${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
  const { error } = await _cpSb().storage.from('cp-anexos').upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}
const cpUrlAnexo = path => path ? _cpSb().storage.from('cp-anexos').getPublicUrl(path).data.publicUrl : null;

function cpLerBase64(file) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]+,/, ''));
    r.onerror = () => falha(new Error('não consegui ler o arquivo'));
    r.readAsDataURL(file);
  });
}

// ── Processados do insumo (só consulta nas telas de compra) ─────────────────
// Mostra, embaixo do insumo, os processados que usam ele na ficha técnica, com
// saldo e status de mín/ideal do processado. Não entra no sugerido: a compra é
// sempre pelo insumo. Fechado por padrão; o usuário abre se quiser.
let _cpProcSaldos = null;   // resultado de estSaldos() da tela aberta
let _cpProcIdx = null;      // insumoId → [{ proc, fator }] (fator = insumo por unidade do processado)
function cpProcPreparar(saldos) {
  _cpProcSaldos = saldos;
  _cpProcIdx = new Map();
  for (const p of items) {
    if (!p.isProd || p.active === false || !p.fichaTecnica?.ingredientes?.length) continue;
    const exp = estExplodirItem(p.id, 1);
    for (const [insId, fator] of Object.entries(exp)) {
      const id = Number(insId);
      if (id === p.id || !(fator > 0)) continue;
      if (!_cpProcIdx.has(id)) _cpProcIdx.set(id, []);
      _cpProcIdx.get(id).push({ proc: p, fator });
    }
  }
  for (const l of _cpProcIdx.values()) l.sort((a, b) => a.proc.name.localeCompare(b.proc.name));
}
const _cpProcSaldo = p => _cpProcSaldos?.porItem.get(p.id)?.total ?? (Number(p.qty) || 0);
const _cpProcNivel = p => { const s = _cpProcSaldo(p); return p.min > 0 && s < p.min ? 0 : p.ideal > 0 && s < p.ideal ? 1 : 2; };
const _CP_PROC_ST = [
  { txt: 'abaixo do mín.',     cls: 'b-red',    cor: 'var(--danger-fg)' },
  { txt: 'entre mín. e ideal', cls: 'b-orange', cor: 'var(--orange-dark)' },
  { txt: 'no ideal',           cls: 'b-green',  cor: 'var(--success-fg)' },
];
// Chip embaixo do nome do insumo (vazio se nenhum processado usa o insumo)
function cpProcChip(insumoId, chave) {
  const l = _cpProcIdx?.get(insumoId);
  if (!l?.length) return '';
  const ab = l.filter(x => _cpProcNivel(x.proc) === 0).length;
  return `<button type="button" onclick="_cpProcToggle(this,'${chave}')" title="Processados feitos com este insumo (só consulta)"
    style="display:inline-flex;align-items:center;gap:4px;margin-top:4px;padding:2px 9px;border-radius:var(--radius-selector);font-size:var(--text-2xs);font-weight:600;font-family:inherit;cursor:pointer;
    border:1px solid var(--border);background:var(--surface2);color:var(--text2)"><span class="cpProcSeta">${lc('chevron-right', 11, 'currentColor')}</span>${l.length} processado${l.length > 1 ? 's' : ''}${ab ? ` · <span style="color:var(--danger-fg)">${ab} abaixo do mín.</span>` : ''}</button>`;
}
// Linhas extras (escondidas) logo abaixo da linha do insumo.
// lead = tem coluna de checkbox antes do nome; resto = nº de colunas depois de Mín/ideal
function cpProcLinhas(insumoId, chave, lead, resto) {
  const l = _cpProcIdx?.get(insumoId);
  if (!l?.length) return '';
  const it = items.find(i => i.id === insumoId), u = it?.unit || 'un';
  const nomeIns = (it?.name || '').split(' (')[0].toLowerCase();
  const bg = 'background:var(--surface2)';
  const pre = lead ? `<td style="${bg}"></td>` : '';
  const cab = `<tr class="cpProc-${chave}" style="display:none"><td colspan="${(lead ? 1 : 0) + 3 + resto}" style="${bg};padding:6px 10px 2px 26px;font-size:var(--text-2xs);color:var(--muted);font-weight:700">
    ${lc('corner-down-right', 11, 'currentColor')} Processados com este insumo · só consulta, não entra no sugerido</td></tr>`;
  return cab + l.map(({ proc: p, fator }) => {
    const s = _cpProcSaldo(p), n = _cpProcNivel(p), st = _CP_PROC_ST[n], pu = p.unit || 'un';
    const ref = p.ideal > 0 ? p.ideal : p.min > 0 ? p.min : 0;
    const barra = ref > 0 ? `<div style="height:4px;border-radius:var(--radius-xs);background:var(--border);position:relative;margin-top:4px;min-width:60px">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${Math.max(0, Math.min(100, s / ref * 100))}%;border-radius:var(--radius-xs);background:${st.cor}"></div>
        ${p.min > 0 && p.ideal > 0 ? `<div style="position:absolute;left:${Math.min(100, p.min / p.ideal * 100)}%;top:-2px;bottom:-2px;width:1.5px;background:var(--text2)"></div>` : ''}</div>` : '';
    return `<tr class="cpProc-${chave}" style="display:none">${pre}
      <td style="${bg};padding:6px 10px 6px 26px"><div style="font-size:var(--text-sm);font-weight:600">${_estEsc(p.name)}</div>
        <div style="font-size:var(--text-2xs);color:var(--muted)">≈ ${_estQ(Math.max(0, s) * fator)} ${_estEsc(u)} de ${_estEsc(nomeIns)}</div></td>
      <td style="${bg};padding:6px 10px;text-align:right;white-space:nowrap;font-size:var(--text-sm)">${_estQ(s)} ${_estEsc(pu)}${barra}</td>
      <td style="${bg};padding:6px 10px;text-align:right;white-space:nowrap;font-size:var(--text-sm);color:var(--text2)">${p.min ? _estQ(p.min) : '—'} / ${p.ideal ? _estQ(p.ideal) : '—'}</td>
      <td colspan="${resto}" style="${bg};padding:6px 10px;text-align:right">${p.min > 0 || p.ideal > 0 ? `<span class="badge d-badge d-badge-soft d-badge-sm ${st.cls}" style="font-size:var(--text-2xs)">${st.txt}</span>` : '<span style="font-size:var(--text-2xs);color:var(--muted)">sem mín/ideal</span>'}</td></tr>`;
  }).join('');
}
function _cpProcToggle(btn, chave) {
  const rows = document.querySelectorAll('.cpProc-' + chave);
  const abrir = rows[0]?.style.display === 'none';
  rows.forEach(r => { r.style.display = abrir ? '' : 'none'; });
  const s = btn.querySelector('.cpProcSeta');
  if (s) s.innerHTML = lc(abrir ? 'chevron-down' : 'chevron-right', 11, 'currentColor');
}
