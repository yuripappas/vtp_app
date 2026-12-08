/**
 * VTP Compras — Vai Ter Pizza!
 * estoque-contagem.js — Aba Contagem (modelo do Pinch)
 *
 * Dois tipos de contagem (tipo_id):
 *   • 'cmv'    — rodada do ciclo semanal. Só itens das categorias que entram
 *                no CMV. Nome automático: "Ciclo dd/mm/aaaa" (data da contagem).
 *                Uma rodada por ciclo (contam toda segunda; o período varia).
 *                Cada card entra no saldo ao concluir a revisão. Com todos os
 *                locais aplicados, "Concluir ciclo" (clique obrigatório, para
 *                confirmar que a rodada foi feita) fecha o ciclo na data da
 *                rodada e abre o próximo nela. A primeira rodada é o estoque
 *                inicial e abre o 1º ciclo.
 *   • 'outras' — categorias fora do CMV (limpeza, escritório, descartáveis…).
 *                Não mexe no ciclo.
 *
 * Nos dois tipos, concluir a revisão já aplica o card ao estoque.
 *
 * Cada "Nova contagem" cria um card por local escolhido (kanban):
 *   Pendente → Em andamento (Iniciar) → Em revisão (todos conferidos) →
 *   Aplicada (revisão concluída por gerente ou supervisor = entra no saldo).
 *   ('concluida' = revisada sem aplicar, só existe em cards antigos.)
 *
 * Contar: cada item é contado por embalagem (unidade de compra do cadastro)
 * + avulso e "Conferido". Quem conta vê a última contagem do item, nunca o
 * saldo esperado. O esperado é congelado na hora de aplicar e a diferença
 * vira "Ajuste contagem" nas Movimentações (só registro: tem a data da
 * contagem, o motor de saldo não soma de novo).
 *
 * A ordem de contagem (arrastar) fica salva no cadastro do item, por local
 * (item.ordemContagem[localId]).
 */

let _ctgDados  = null;   // { ciclos, contagens, progresso, cats }
let _ctgFilCat = '';
let _ctgAtual  = null;   // tela aberta: { c, itens, ultimas, q, cat, az, abertos, rasc, grupo, ordemRev, editRev }
let _ctgNova   = null;   // rascunho do modal Nova contagem

const _CTG_COLUNAS = [
  { id: 'pendente',  label: 'Pendentes'     },
  { id: 'andamento', label: 'Em andamento'  },
  { id: 'revisao',   label: 'Em revisão'    },
  { id: 'concluida', label: 'Concluídas'    },
];
const _CTG_ATIVAS = ['pendente', 'andamento', 'revisao', 'concluida'];

const _ctgPodeAprovar = () => {
  const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  return ['gerente', 'supervisor'].includes(u?.role);
};
const _ctgEhCmv = c => c?.tipo_id === 'cmv';
const _ctgDataLonga = iso => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const _ctgDataBr = iso => new Date(iso).toLocaleDateString('pt-BR');
const _ctgTitulo = c => `${c.nome} — ${estLocalLabel(c.local_id)}`;

// ── Dados ─────────────────────────────────────────────────────

async function _ctgCarregar() {
  const sb = _estSb();
  const [ciclos, contagens] = await Promise.all([
    _estSelectTodos(() => sb.from('est_ciclos').select('*').order('inicio', { ascending: false })),
    _estSelectTodos(() => sb.from('est_contagens').select('*').is('excluido_em', null).order('data_ref', { ascending: false })),
  ]);
  const ativas = contagens.filter(c => c.status !== 'cancelada').map(c => c.id);
  const progresso = {}, cats = {};
  for (let i = 0; i < ativas.length; i += 200) {
    const itens = await _estSelectTodos(() => sb.from('est_contagem_itens').select('contagem_id, contado, categoria')
      .in('contagem_id', ativas.slice(i, i + 200)).is('removido_em', null));
    itens.forEach(x => {
      const p = progresso[x.contagem_id] || (progresso[x.contagem_id] = { total: 0, contados: 0 });
      p.total++; if (x.contado !== null) p.contados++;
      (cats[x.contagem_id] || (cats[x.contagem_id] = new Set())).add(x.categoria || 'Outros');
    });
  }
  _ctgDados = { ciclos, contagens, progresso, cats };
  _ctgAtualizarBadge();
  return _ctgDados;
}

// Ciclo aberto que já tem a contagem de abertura aplicada. Um ciclo aberto
// sem nenhuma contagem aplicada (resto do modelo antigo) não conta: é
// reaproveitado quando a primeira rodada for aplicada.
function _ctgCicloAtual() {
  const ab = _ctgDados?.ciclos.find(c => c.status === 'aberto');
  if (!ab) return null;
  const temAbertura = _ctgDados.contagens.some(c => c.status === 'aplicada' && _ctgEhCmv(c) && Math.abs(_estMs(c.data_ref) - _estMs(ab.inicio)) < 1000);
  return temAbertura ? ab : null;
}
const _ctgCicloAbertoBruto = () => _ctgDados?.ciclos.find(c => c.status === 'aberto') || null;

// Rodada de CMV ainda não aplicada do ciclo atual (ou a de abertura, sem ciclo)
function _ctgRodadaCmv() {
  const ciclo = _ctgCicloAtual();
  return (_ctgDados?.contagens || []).filter(c => _ctgEhCmv(c) && [..._CTG_ATIVAS, 'aplicada'].includes(c.status)
    && (c.ciclo_id || null) === (ciclo?.id || null) && (!ciclo || _estMs(c.data_ref) > _estMs(ciclo.inicio) + 1000));
}

// Escopo de itens de um tipo de contagem
function _ctgEscopo(tipo, cats) {
  const fora = estCatsForaCMV();
  if (tipo === 'cmv') return i => estItemNoCMV(i, fora);
  const set = new Set(cats || []);
  return i => set.has(i.cat || 'Outros');
}
// Itens do card de um local: os cadastrados para serem contados nele.
// (Saldo único: não existe mais saldo "preso" num local fora do cadastro.)
// Local de estoque em terceiro (Gráfica) não tem contagem.
function _ctgItensDoLocal(escopo, localId) {
  if (estLocalTerceiro(localId)) return [];
  return items.filter(i => i.active !== false && escopo(i) && estLocaisDoItem(i).includes(localId));
}
function _ctgLocaisCom(escopo) {
  return [...estLocaisEstoque().map(l => l.id), EST_SEM_LOCAL].filter(l => _ctgItensDoLocal(escopo, l).length > 0);
}

function _ctgIsoDia(d) { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); }
// Momento da contagem: agora, se for hoje; em outro dia, meio-dia (antes da
// loja abrir e depois das vendas da madrugada anterior).
const _ctgDataRef = dia => dia === _ctgIsoDia(new Date()) ? new Date().toISOString() : new Date(dia + 'T12:00:00').toISOString();
const _ctgNomeCmv = dia => 'Ciclo ' + dia.split('-').reverse().join('/');
// Data sugerida: hoje (a contagem é feita no dia em que a rodada é criada).
function _ctgDiaPadrao() {
  return _ctgIsoDia(new Date());
}

function _ctgAtualizarBadge() {
  const n = (_ctgDados?.contagens || []).filter(c => c.status === 'andamento').length;
  const el = document.getElementById('estCtgBadge');
  if (el) { el.textContent = n; el.style.display = n ? '' : 'none'; }
}
function estCtgQtdAndamento() { return (_ctgDados?.contagens || []).filter(c => c.status === 'andamento').length; }

// ── Render da aba ─────────────────────────────────────────────

async function estRenderAbaContagem(forcar = false) {
  const el = document.getElementById('estAbaBody');
  if (!el) return;
  if (!_ctgDados || forcar) {
    if (!_ctgAtual) el.innerHTML = `<div style="padding:60px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--muted);font-size:var(--text-md)">
      ${lc('refresh-cw', 16, 'currentColor')} Carregando contagens…</div>`;
    try { await _ctgCarregar(); }
    catch (e) {
      el.innerHTML = `<div style="padding:40px;text-align:center;color:var(--red);font-size:var(--text-md)">Não consegui carregar as contagens: ${_estEsc(e.message)}
        <br><button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-top:12px" onclick="estRenderAbaContagem(true)">Tentar de novo</button></div>`;
      return;
    }
  }
  if (!document.getElementById('estAbaBody') || _estCpAba !== 'contagens') return;
  if (_ctgAtual) _ctgRenderTela();
  else _ctgRenderConteudo();
}

const _ctgPill = (cls, icon, txt) => `<span class="badge d-badge d-badge-soft d-badge-sm ${cls}" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;font-size:var(--text-xs)">${lc(icon, 11, 'currentColor')} ${txt}</span>`;

function _ctgStatusPill(c) {
  if (c.status === 'pendente')  return _ctgPill('b-gray', 'clock', 'Pendente');
  if (c.status === 'andamento') return _ctgPill('b-yellow', 'play', 'Em andamento');
  if (c.status === 'revisao')   return _ctgPill('b-purple', 'clipboard-list', 'Aguardando revisão');
  if (c.status === 'concluida') return _ctgPill('b-purple', 'check', 'Revisada');
  if (c.status === 'aplicada')  return _ctgPill('b-green', 'check-circle', 'Aplicada');
  return _ctgPill('b-gray', 'x', 'Cancelada');
}

function _ctgRenderConteudo() {
  const el = document.getElementById('estAbaBody');
  if (!el || !_ctgDados) return;
  const tabs = el.previousElementSibling; if (tabs) tabs.style.display = '';
  const ciclo = _ctgCicloAtual();
  const passaFiltro = c => !_ctgFilCat || _ctgDados.cats[c.id]?.has(_ctgFilCat);
  const todas = _ctgDados.contagens.filter(c => c.status !== 'cancelada' && passaFiltro(c));
  // Concluídas: as do ciclo atual (inclui a abertura) — o resto vai pro Histórico
  const desde = ciclo ? _estMs(ciclo.inicio) - 1000 : Date.now() - 7 * 864e5;
  const col = st => todas.filter(c => st === 'concluida'
    ? (c.status === 'concluida' || (c.status === 'aplicada' && _estMs(c.data_ref) >= desde))
    : c.status === st);

  const card = c => {
    let extra = '', botao;
    const imprimir = `<button class="btn d-btn btn-outline" style="width:100%;justify-content:center" onclick="estImprimirContagens(['${c.id}'])">${lc('printer', 14, 'currentColor')} Imprimir folha</button>`;
    if (c.status === 'pendente') botao = `<button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="estIniciarContagem('${c.id}')">${lc('play', 14, '#fff')} Iniciar</button>${imprimir}`;
    else if (c.status === 'andamento') botao = `<button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="estAbrirContagem('${c.id}')">Continuar</button>${imprimir}`;
    else if (c.status === 'revisao') {
      extra = `<div style="font-size:var(--text-sm);color:var(--text2)">Ainda não aplicada ao estoque.</div>`;
      botao = `<button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="estAbrirContagem('${c.id}')">Revisar</button>`;
    } else {
      extra = c.status === 'aplicada'
        ? `<div style="font-size:var(--text-sm);color:var(--text2)">Fechado em ${_ctgDataBr(c.aprovado_em || c.data_ref)}</div>`
        : `<div style="font-size:var(--text-sm);color:var(--text2)">Revisada, ainda não aplicada ao estoque.</div>`;
      botao = `<button class="btn d-btn btn-outline" style="width:100%;justify-content:center" onclick="estAbrirContagem('${c.id}')">Ver detalhes</button>`;
    }
    return `<div style="background:var(--card-bg);border:1px solid var(--card-border);border-radius:var(--radius-box);padding:14px;display:flex;flex-direction:column;gap:10px;align-items:flex-start">
      <div style="display:flex;gap:6px;align-items:flex-start;font-size:var(--text-md);font-weight:700;line-height:1.3;width:100%">
        <span style="flex-shrink:0;margin-top:1px">${lc('map-pin', 15, 'var(--muted)')}</span>
        <span style="overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${_estEsc(_ctgTitulo(c))}</span>
      </div>
      ${_ctgStatusPill(c)}
      ${extra}
      ${botao}
    </div>`;
  };

  const cats = [...new Set(Object.values(_ctgDados.cats).flatMap(s => [...s]))].sort();

  el.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px">
      <button class="btn d-btn btn-primary d-btn-primary" onclick="estNovaContagem()">${lc('plus', 14, '#fff')} Nova contagem</button>
      <button class="btn d-btn btn-outline" onclick="estImprimirAbertas()" title="Um bloco por local, na ordem do card, das contagens pendentes e em andamento">${lc('printer', 14, 'currentColor')} Imprimir folhas</button>
      <button class="btn d-btn btn-outline" style="color:var(--danger-fg)" onclick="estExcluirRodada()">${lc('trash-2', 14, 'currentColor')} Excluir rodada de contagem</button>
      <div style="margin-left:auto;display:flex;gap:8px;align-items:center">
        <select class="inp d-select" style="width:auto;max-width:220px;font-size:var(--text-md)" onchange="_ctgFilCat=this.value;_ctgRenderConteudo()">
          <option value="">Todas as categorias</option>
          ${cats.map(c => `<option value="${_estEsc(c)}"${_ctgFilCat === c ? ' selected' : ''}>${_estEsc(c)}</option>`).join('')}
        </select>
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="estHistoricoContagens()">${lc('filter', 14, 'currentColor')} Histórico</button>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(4,minmax(220px,1fr));gap:12px;margin-bottom:18px;overflow-x:auto;padding-bottom:4px">
      ${_CTG_COLUNAS.map(s => {
        const cs = col(s.id);
        return `<div style="min-width:220px">
          <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-md);font-weight:800;margin:0 0 10px 4px">
            ${s.label} <span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary">${cs.length}</span></div>
          <div style="background:var(--surface2);border-radius:var(--radius-box);padding:10px;display:flex;flex-direction:column;gap:10px;max-height:560px;overflow-y:auto;min-height:150px">
            ${cs.length ? cs.map(card).join('') : `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:var(--text-sm);color:var(--muted);text-align:center;padding:24px 10px">
              ${lc('clipboard-list', 26, 'var(--muted)')} Nada ${s.id === 'revisao' ? 'em revisão' : s.id === 'andamento' ? 'em andamento' : s.id === 'pendente' ? 'pendente' : 'concluído'}</div>`}
          </div>
        </div>`;
      }).join('')}
    </div>

    <div class="card d-card ds-card" style="padding:18px 20px;margin-bottom:0">${_ctgPainelCiclo()}</div>`;
}

function _ctgPainelCiclo() {
  const ciclo = _ctgCicloAtual();
  const rodada = _ctgRodadaCmv();
  // "Sem local" não é um lugar físico: não trava o fechamento, só aparece se tiver card
  const locais = _ctgLocaisCom(_ctgEscopo('cmv')).filter(l => l !== EST_SEM_LOCAL || rodada.some(c => c.local_id === l));
  const stLocal = l => rodada.find(c => c.local_id === l)?.status || null;
  const feito = st => st === 'aplicada' || st === 'concluida';
  const prontos = locais.filter(l => feito(stLocal(l))).length;
  const podeFechar = locais.length > 0 && prontos === locais.length && rodada.every(c => feito(c.status));
  const chips = locais.map(l => {
    const st = stLocal(l);
    const cor = feito(st) ? 'var(--success-fg)' : st ? 'var(--purple)' : 'var(--muted)';
    const txt = { aplicada: 'aplicado', concluida: 'revisado', revisao: 'em revisão', andamento: 'contando', pendente: 'pendente' }[st] || 'falta contar';
    return `<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:var(--radius-selector);border:1px solid var(--border);font-size:var(--text-sm)">
      <span style="width:8px;height:8px;border-radius:50%;background:${cor}"></span>${_estEsc(estLocalLabel(l))}
      <span style="color:${cor};font-size:var(--text-xs)">${txt}</span></span>`;
  }).join('');
  const nomeRodada = rodada[0]?.nome;
  const pode = _ctgPodeAprovar();
  const msg = !rodada.length ? (ciclo ? 'Nenhuma contagem de CMV neste ciclo ainda. Use “Nova contagem” acima para começar.' : 'Use “Nova contagem” acima para criar a contagem de abertura.')
    : podeFechar ? `Todos os locais contados e aplicados — pode concluir o ciclo.`
    : `Faltam ${locais.length - prontos} de ${locais.length} locais para concluir o ciclo.`;
  return `
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:12px">
      <div>
        <div style="font-size:var(--text-xl);font-weight:800">${ciclo ? 'Ciclo atual' : 'Nenhum ciclo aberto'}</div>
        <div style="font-size:var(--text-sm);color:var(--text2);margin-top:2px">${ciclo
          ? `Iniciado em ${_ctgDataLonga(ciclo.inicio)}`
          : 'A primeira contagem de CMV marca o estoque inicial. Ao concluir o ciclo, ela abre o primeiro ciclo.'}</div>
      </div>
      ${nomeRodada ? `<span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary">${_estEsc(nomeRodada)}</span>` : `<span class="badge d-badge d-badge-soft d-badge-sm b-gray d-badge-neutral">Sem contagens</span>`}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${chips || '<span style="font-size:var(--text-sm);color:var(--muted)">Nenhum item de CMV com local definido.</span>'}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="font-size:var(--text-sm);color:${podeFechar ? 'var(--success-fg)' : 'var(--text2)'}">${msg}</div>
      <button class="btn d-btn ${podeFechar ? 'btn-primary d-btn-primary' : 'btn-outline'}" ${podeFechar && pode ? '' : 'disabled'} onclick="estFecharCiclo()"
        title="${pode ? '' : 'Só gerente ou supervisor conclui o ciclo'}">${lc('check-circle', 14, 'currentColor')} Concluir ciclo</button>
    </div>`;
}

// ── Nova contagem ─────────────────────────────────────────────

function estNovaContagem() {
  if (!_ctgDados) return;
  const fora = estCatsForaCMV();
  const catsFora = [...new Set(items.filter(i => i.active !== false && !estItemNoCMV(i, fora)).map(i => i.cat || 'Outros'))].sort();
  _ctgNova = { tipo: 'cmv', locais: null, cats: new Set(catsFora), catsFora, dia: null, nome: '', obs: '' };
  _estModal('ovCtgNova', 'Nova contagem', `<div id="cnTipos"></div><div id="cnCorpo" class="fm-pilha"></div>`, '_ctgCriar()', 'Criar', 600,
    'Um card por local escolhido. Cada card entra no estoque ao concluir a revisão.');
  _ctgNovaRender();
  // Saldo atual: entra nos cards quem tem saldo num local fora do cadastro
  estSaldos(true).then(() => { if (document.getElementById('ovCtgNova')) _ctgNovaRender(); }).catch(() => {});
}

function _ctgNovaSet(campo, valor) {
  if (campo === 'tipo') { _ctgNova.tipo = valor; _ctgNova.locais = null; _ctgNova.dia = null; }
  else _ctgNova[campo] = valor;
  _ctgNovaRender();
}

function _ctgNovaToggle(conj, valor) {
  const s = _ctgNova[conj];
  s.has(valor) ? s.delete(valor) : s.add(valor);
  if (conj === 'cats') _ctgNova.locais = null;
  _ctgNovaRender();
}

function _ctgNovaInfo() {
  const n = _ctgNova;
  if (n.tipo === 'cmv') {
    const rodada = _ctgRodadaCmv();
    const jaTem = new Set(rodada.map(c => c.local_id));
    const locais = _ctgLocaisCom(_ctgEscopo('cmv')).filter(l => !jaTem.has(l));
    const dia = rodada.length ? _ctgIsoDia(rodada[0].data_ref) : (n.dia || _ctgDiaPadrao());
    return { escopo: _ctgEscopo('cmv'), locais, rodada, dia, nome: _ctgNomeCmv(dia) };
  }
  const escopo = _ctgEscopo('outras', [...n.cats]);
  return { escopo, locais: _ctgLocaisCom(escopo), rodada: [], dia: n.dia || _ctgIsoDia(new Date()), nome: n.nome };
}

function _ctgNovaRender() {
  const n = _ctgNova;
  const info = _ctgNovaInfo();
  if (!n.locais) n.locais = new Set(info.locais.filter(l => l !== EST_SEM_LOCAL)); // "Sem local" vem desmarcado
  for (const l of [...n.locais]) if (!info.locais.includes(l)) n.locais.delete(l);
  document.getElementById('cnTipos').innerHTML = _estCampo('Tipo de contagem', _estOpcoes([
    { id: 'cmv',    label: 'Contagem de CMV',   icon: 'refresh-cw', desc: 'Ciclo semanal. Itens das categorias que entram no CMV.' },
    { id: 'outras', label: 'Outras categorias', icon: 'package',    desc: 'Limpeza, escritório, descartáveis… Só atualiza o estoque.' },
  ], n.tipo, "_ctgNovaSet.bind(null,'tipo')"));

  const check = (on, onclick, txt, sub = '') => `<label style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:var(--text-md);font-weight:400;cursor:pointer;text-transform:none;letter-spacing:0">
    <input type="checkbox" ${on ? 'checked' : ''} onchange="${onclick}" style="accent-color:var(--purple);width:16px;height:16px">
    <span>${txt}</span>${sub ? `<span style="font-size:var(--text-xs);color:var(--muted)">${sub}</span>` : ''}</label>`;
  const blocoLocais = info.locais.length ? `
    <div class="fm-box">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px">
        <div style="display:flex;align-items:center;gap:6px;font-size:var(--text-md);font-weight:700">${lc('map-pin', 15, 'currentColor')} Locais que receberão card</div>
        <button type="button" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_ctgNova.locais=new Set(${n.locais.size === info.locais.length ? '[]' : JSON.stringify(info.locais).replace(/"/g, '&quot;')});_ctgNovaRender()">${n.locais.size === info.locais.length ? 'Desmarcar todos' : 'Marcar todos'}</button>
      </div>
      ${info.locais.map(l => check(n.locais.has(l), `_ctgNovaToggle('locais','${l}')`, _estEsc(estLocalLabel(l)), `${_ctgItensDoLocal(info.escopo, l).length} itens`)).join('')}
    </div>` : `<div class="fm-box" style="font-size:var(--text-sm);color:var(--fg-muted)">${
      n.tipo === 'cmv' && info.rodada.length ? 'Todos os locais já têm card nesta rodada.' : 'Nenhum local com itens para contar. Confira os locais no cadastro dos itens.'}</div>`;

  let corpo;
  if (n.tipo === 'cmv') {
    corpo = `
      ${info.rodada.length ? `<div class="fm-box" style="background:var(--purple-xlight);font-size:var(--text-sm);line-height:1.5">
        Rodada aberta: <strong>${_estEsc(info.rodada[0].nome)}</strong>. Os cards novos entram nela, com a mesma data.</div>` : ''}
      ${blocoLocais}
      ${_estCampo('Data da contagem *', `<input class="inp d-input" type="date" id="cnDia" value="${info.dia}" ${info.rodada.length ? 'disabled' : ''} onchange="_ctgNovaSet('dia', this.value)">`, '',
        `Os cards serão nomeados “${_estEsc(info.nome)} — local”. Ao concluir o ciclo, ele fecha nesta data e o próximo começa nela.`)}
      ${_estCampo('Observações', `<textarea class="inp d-textarea" id="cnObs" rows="2" placeholder="Notas sobre esta contagem…" oninput="_ctgNova.obs=this.value">${_estEsc(n.obs)}</textarea>`)}`;
  } else {
    corpo = `
      <div class="fm-box">
        <div style="display:flex;align-items:center;gap:6px;font-size:var(--text-md);font-weight:700;margin-bottom:4px">${lc('tag', 15, 'currentColor')} Categorias</div>
        ${n.catsFora.length ? n.catsFora.map(c => check(n.cats.has(c), `_ctgNovaToggle('cats','${_estEsc(c).replace(/'/g, "\\'")}')`, _estEsc(c))).join('')
          : '<div style="font-size:var(--text-sm);color:var(--muted)">Nenhuma categoria fora do CMV. Marque em Configurações › Estoque.</div>'}
      </div>
      ${blocoLocais}
      ${_estCampo('Nome da contagem *', `<input class="inp d-input" id="cnNome" placeholder="Ex: Limpeza e escritório" value="${_estEsc(n.nome)}" oninput="_ctgNova.nome=this.value">`, '',
        'Cada card recebe o nome com o local (ex.: “nome — local”).')}
      ${_estCampo('Data da contagem *', `<input class="inp d-input" type="date" id="cnDia" value="${info.dia}" onchange="_ctgNova.dia=this.value">`)}
      ${_estCampo('Observações', `<textarea class="inp d-textarea" id="cnObs" rows="2" placeholder="Notas sobre esta contagem…" oninput="_ctgNova.obs=this.value">${_estEsc(n.obs)}</textarea>`)}`;
  }
  document.getElementById('cnCorpo').innerHTML = corpo;
  const btn = document.getElementById('ovCtgNova-salvar');
  const qtd = n.locais.size;
  if (btn) { btn.textContent = qtd ? `Criar ${qtd} contage${qtd > 1 ? 'ns' : 'm'}` : 'Criar'; btn.disabled = !qtd; }
}

async function _ctgCriar() {
  const n = _ctgNova;
  const info = _ctgNovaInfo();
  const locais = info.locais.filter(l => n.locais.has(l));
  if (!locais.length) return toast('Escolha pelo menos um local', 'err');
  const dia = document.getElementById('cnDia')?.value || info.dia;
  if (!dia) return toast('Informe a data da contagem', 'err');
  const nome = n.tipo === 'cmv' ? _ctgNomeCmv(dia) : (n.nome || '').trim();
  if (!nome) return toast('Informe o nome da contagem', 'err');
  if (n.tipo === 'outras' && !n.cats.size) return toast('Escolha pelo menos uma categoria', 'err');
  const ciclo = _ctgCicloAtual();
  if (n.tipo === 'cmv' && !info.rodada.length && ciclo && dia <= _ctgIsoDia(ciclo.inicio))
    return toast(`A data precisa ser depois do início do ciclo atual (${_ctgDataBr(ciclo.inicio)})`, 'err');

  _estSalvarComBotao('ovCtgNova', async () => {
    await estSaldos();
    const sb = _estSb();
    const user = estUsuario();
    const r0 = info.rodada[0];
    const base = n.tipo === 'cmv'
      ? { tipo_id: 'cmv', nome, data_ref: r0?.data_ref || _ctgDataRef(dia), lote: r0?.lote || crypto.randomUUID(),
          ciclo_id: ciclo?.id || null, fecha_ciclo: !!ciclo, categorias: null }
      : { tipo_id: 'outras', nome, data_ref: _ctgDataRef(dia), lote: crypto.randomUUID(),
          ciclo_id: ciclo?.id || null, fecha_ciclo: false, categorias: [...n.cats] };
    const { data: cards, error } = await sb.from('est_contagens')
      .insert(locais.map(l => ({ ...base, local_id: l, obs: n.obs.trim() || null, criado_por: user }))).select();
    if (error) throw new Error(error.message);
    const linhas = [];
    for (const c of cards) {
      for (const it of _ctgItensDoLocal(info.escopo, c.local_id)) linhas.push(_ctgLinhaItem(c.id, it));
    }
    for (let i = 0; i < linhas.length; i += 500) {
      const { error: e2 } = await sb.from('est_contagem_itens').insert(linhas.slice(i, i + 500));
      if (e2) throw new Error(e2.message);
    }
    toast(`${cards.length} contage${cards.length > 1 ? 'ns criadas' : 'm criada'}`, 'ok');
    _ctgDados = null;
  }).then(() => estRenderAbaContagem(true));
}

const _ctgLinhaItem = (contagemId, it, extra = {}) => ({
  contagem_id: contagemId, item_id: it.id, item_nome: it.name, item_tipo: estTipoItem(it),
  unidade: it.unit || null, categoria: it.cat || null, custo_unit: it.cost || 0, ...extra,
});

// ── Excluir rodada ────────────────────────────────────────────

function estExcluirRodada() {
  if (!_ctgPodeAprovar()) return toast('Só gerente ou supervisor exclui uma rodada', 'err');
  const porLote = {};
  _ctgDados.contagens.filter(c => ['pendente', 'andamento', 'revisao', 'concluida'].includes(c.status))
    .forEach(c => { (porLote[c.lote || c.id] ||= []).push(c); });
  const lotes = Object.entries(porLote);
  if (!lotes.length) return toast('Nenhuma rodada em aberto para excluir', 'info');
  _estModal('ovCtgExcluir', 'Excluir rodada de contagem', `<div>
    ${lotes.map(([lote, cs], i) => `<label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-field);margin-bottom:8px;cursor:pointer;text-transform:none">
      <input type="radio" name="ctgLote" value="${lote}" ${i === 0 ? 'checked' : ''} style="accent-color:var(--danger-fg);margin-top:3px">
      <div><div style="font-size:var(--text-md);font-weight:700">${_estEsc(cs[0].nome)}</div>
        <div style="font-size:var(--text-xs);color:var(--muted)">${cs.length} card(s) · ${_ctgDataBr(cs[0].data_ref)} · ${_ctgEhCmv(cs[0]) ? 'CMV' : 'Outras categorias'}</div></div></label>`).join('')}
    </div>`, '_ctgExcluirRodadaConfirmar()', 'Excluir rodada', 520, 'Apaga todos os cards da rodada que ainda não foram aplicados ao estoque. Fica registrado no log.');
  const b = document.getElementById('ovCtgExcluir-salvar'); if (b) b.className = 'btn btn-red';
}

function _ctgExcluirRodadaConfirmar() {
  const lote = document.querySelector('input[name="ctgLote"]:checked')?.value;
  if (!lote) return;
  const cs = _ctgDados.contagens.filter(c => (c.lote || c.id) === lote && c.status !== 'aplicada');
  vtpConfirm({
    title: `Excluir "${cs[0]?.nome}"?`, message: `${cs.length} card(s) serão apagados. Os números já digitados ficam só no log.`,
    confirmLabel: 'Excluir',
    onConfirm: async () => {
      const user = estUsuario();
      const { error } = await _estSb().from('est_contagens').update({ excluido_em: new Date().toISOString(), excluido_por: user, atualizado_por: user }).in('id', cs.map(c => c.id));
      if (error) return toast(error.message, 'err');
      document.getElementById('ovCtgExcluir')?.remove();
      toast('Rodada excluída');
      estRenderAbaContagem(true);
    },
  });
}

// ── Aplicar ao estoque / fechar ciclo ─────────────────────────

// Marca os cards como aplicados e, para cada item cuja rodada ficou completa
// (todos os locais em que ele foi contado já aplicados), lança UM ajuste:
// soma do contado em todos os locais − saldo da loja no momento da contagem.
// O ajuste é só registro (data da contagem): o motor usa a rodada como base.
async function _ctgAplicar(cards) {
  const sb = _estSb(), user = estUsuario(), agora = new Date().toISOString();
  const deb = estDebitoAutoMapa();
  const porData = {};
  cards.forEach(c => { (porData[c.data_ref] ||= []).push(c); });
  for (const [dataRef, cs] of Object.entries(porData)) {
    const saldos = await estCalcularSaldos({ ate: dataRef });   // antes de aplicar: base = rodada anterior
    const esperadoItem = id => _estRound(saldos.porItem.get(id)?.total ?? 0);
    const tocados = new Set();
    for (const c of cs) {
      const itens = await _estSelectTodos(() => sb.from('est_contagem_itens').select('*').eq('contagem_id', c.id).is('removido_em', null));
      const atualizadas = itens.map(i => { tocados.add(i.item_id); return { ...i, esperado: esperadoItem(i.item_id), debito_auto: deb.has(i.item_id), atualizado_por: user }; });
      for (let k = 0; k < atualizadas.length; k += 300) {
        const { error } = await sb.from('est_contagem_itens').upsert(atualizadas.slice(k, k + 300));
        if (error) throw new Error(error.message);
      }
      const upd = { status: 'aplicada', atualizado_por: user };
      if (!c.aprovado_por) { upd.aprovado_por = user; upd.aprovado_em = agora; }
      const { error } = await sb.from('est_contagens').update(upd).eq('id', c.id);
      if (error) throw new Error(error.message);
      c.status = 'aplicada';
    }
    // Rodada inteira (todos os locais com a mesma data)
    const rodada = (await _estSelectTodos(() => sb.from('est_contagens').select('id, nome, local_id, status, data_ref').eq('data_ref', dataRef).is('excluido_em', null).neq('status', 'cancelada')))
      .filter(c => !estLocalTerceiro(c.local_id));
    const ids = rodada.map(c => c.id);
    if (!ids.length) continue;
    const linhas = [];
    for (let k = 0; k < ids.length; k += 200) linhas.push(...await _estSelectTodos(() => sb.from('est_contagem_itens').select('*').in('contagem_id', ids.slice(k, k + 200)).is('removido_em', null)));
    const jaAjustados = new Set((await _estSelectTodos(() => sb.from('est_movimentacoes').select('item_id').eq('tipo', 'ajuste_contagem').in('ref_id', ids).is('excluido_em', null))).map(m => m.item_id));
    const stCard = new Map(rodada.map(c => [c.id, c]));
    const ajustes = [];
    for (const id of tocados) {
      if (jaAjustados.has(id)) continue;
      const doItem = linhas.filter(l => l.item_id === id);
      if (!doItem.length || doItem.some(l => stCard.get(l.contagem_id)?.status !== 'aplicada')) continue;   // falta aplicar outro local
      const contados = doItem.filter(l => l.contado !== null);
      if (!contados.length) continue;
      const total = contados.reduce((s, l) => s + (Number(l.contado) || 0), 0);
      const dif = _estRound(total - esperadoItem(id));
      if (Math.abs(dif) <= 0.0005) continue;
      const i = contados[0], item = items.find(x => x.id === id);
      const nome = stCard.get(i.contagem_id)?.nome || 'Contagem';
      ajustes.push({
        tipo: 'ajuste_contagem', item_id: id, item_nome: i.item_nome, item_tipo: i.item_tipo,
        unidade: i.unidade, categoria: i.categoria, qtd: _estRound(Math.abs(dif)), sinal: dif > 0 ? 1 : -1,
        local_origem: dif < 0 ? EST_LOJA : null, local_destino: dif > 0 ? EST_LOJA : null,
        custo_unit: i.custo_unit || item?.cost || 0,
        motivo: `${nome} — ${contados.length > 1 ? contados.length + ' locais' : estLocalLabel(stCard.get(i.contagem_id)?.local_id)}`,
        ref_tipo: 'contagem', ref_id: i.contagem_id, data_mov: dataRef, criado_por: user,
      });
    }
    if (ajustes.length) await estInserirMovs(ajustes); // ponte: item.qty passa a refletir o contado
  }
  estInvalidarSaldos();
}

function estFecharCiclo() {
  if (!_ctgPodeAprovar()) return toast('Só gerente ou supervisor conclui o ciclo', 'err');
  const ciclo = _ctgCicloAtual();
  const rodada = _ctgRodadaCmv();
  if (!rodada.length || rodada.some(c => !['concluida', 'aplicada'].includes(c.status))) return toast('Conclua a revisão de todos os locais antes', 'err');
  const pendentes = rodada.filter(c => c.status === 'concluida');
  const dataRef = rodada[0].data_ref;
  vtpConfirm({
    title: 'Concluir o ciclo?',
    message: ciclo
      ? `O ciclo de ${_ctgDataBr(ciclo.inicio)} fecha em ${_ctgDataBr(dataRef)} e o próximo começa nesta data.`
      : `Esta contagem vira o estoque inicial e o primeiro ciclo começa em ${_ctgDataBr(dataRef)}.`,
    confirmLabel: 'Concluir ciclo', danger: false,
    onConfirm: async () => {
      try {
        if (pendentes.length) { toast('Aplicando as contagens…', 'info'); await _ctgAplicar(pendentes); }
        const sb = _estSb(), user = estUsuario();
        if (ciclo) {
          let r = await sb.from('est_ciclos').update({ status: 'fechado', fim: dataRef, fechado_por: user, atualizado_por: user }).eq('id', ciclo.id);
          if (r.error) throw new Error(r.error.message);
          r = await sb.from('est_ciclos').insert({ inicio: dataRef, criado_por: user });
          if (r.error) throw new Error(r.error.message);
        } else {
          const velho = _ctgCicloAbertoBruto();
          const r = velho
            ? await sb.from('est_ciclos').update({ inicio: dataRef, atualizado_por: user }).eq('id', velho.id)
            : await sb.from('est_ciclos').insert({ inicio: dataRef, criado_por: user });
          if (r.error) throw new Error(r.error.message);
        }
        toast(ciclo ? 'Ciclo concluído. O próximo já começou.' : 'Estoque inicial registrado. Primeiro ciclo aberto.', 'ok');
        if (typeof _cmvCache !== 'undefined') _cmvCache = {};
        estRenderAbaContagem(true);
      } catch (e) { toast('Não consegui concluir o ciclo: ' + e.message, 'err'); estRenderAbaContagem(true); }
    },
  });
}

// ══════════════════════════════════════════════════════════════
// TELA DA CONTAGEM (contar → revisão → detalhes)
// ══════════════════════════════════════════════════════════════

async function estIniciarContagem(id) {
  const c = _ctgDados?.contagens.find(x => x.id === id);
  if (!c) return;
  const user = estUsuario();
  const { error } = await _estSb().from('est_contagens').update({ status: 'andamento', iniciado_por: user, atualizado_por: user }).eq('id', id);
  if (error) return toast('Não consegui iniciar: ' + error.message, 'err');
  c.status = 'andamento'; c.iniciado_por = user;
  _ctgAtualizarBadge();
  estAbrirContagem(id);
}

async function estAbrirContagem(id) {
  const c = _ctgDados?.contagens.find(x => x.id === id);
  if (!c) return;
  const sb = _estSb();
  const { data: itens, error } = await sb.from('est_contagem_itens').select('*').eq('contagem_id', id).is('removido_em', null);
  if (error) return toast('Não consegui abrir a contagem: ' + error.message, 'err');
  // Última contagem aplicada de cada item neste local
  const ultimas = new Map();
  const hist = new Map();   // item → contagens aplicadas neste local (para a média)
  const ids = itens.map(i => i.item_id);
  for (let i = 0; i < ids.length; i += 200) {
    const rows = await _estSelectTodos(() => sb.from('est_contagem_itens')
      .select('item_id, contado, pacotes, contagem:est_contagens!inner(id, local_id, data_ref, status, excluido_em)')
      .eq('contagem.local_id', c.local_id).eq('contagem.status', 'aplicada').is('contagem.excluido_em', null)
      .is('removido_em', null).not('contado', 'is', null).in('item_id', ids.slice(i, i + 200)));
    rows.filter(r => r.contagem.id !== id).forEach(r => {
      (hist.get(r.item_id) || hist.set(r.item_id, []).get(r.item_id)).push({ contado: Number(r.contado), data: r.contagem.data_ref });
      const a = ultimas.get(r.item_id);
      if (!a || _estMs(r.contagem.data_ref) > _estMs(a.data)) ultimas.set(r.item_id, { contado: Number(r.contado), pacotes: r.pacotes, data: r.contagem.data_ref });
    });
  }
  // Média das últimas CTG_MEDIA_N contagens de cada item neste local
  const medias = new Map();
  for (const [itemId, l] of hist) {
    const ult = l.filter(x => _estMs(x.data) < _estMs(c.data_ref)).sort((a, b) => _estMs(b.data) - _estMs(a.data)).slice(0, CTG_MEDIA_N);
    if (!ult.length) continue;
    // Contagem antiga que já foi erro (ex.: "1,467" em vez de 1467) não entra na média:
    // descarta o que estiver mais de 50% longe da mediana
    const vs = ult.map(x => x.contado).sort((a, b) => a - b), m = vs.length;
    const mediana = m % 2 ? vs[(m - 1) / 2] : (vs[m / 2 - 1] + vs[m / 2]) / 2;
    const bons = vs.filter(v => mediana <= 0 || Math.abs(v - mediana) <= mediana * CTG_MEDIA_TOL);
    const base = bons.length ? bons : vs;
    medias.set(itemId, { media: base.reduce((s, v) => s + v, 0) / base.length, n: base.length });
  }
  _ctgAtual = { c, itens, ultimas, medias, q: '', cat: '', az: false, abertos: new Set(), rasc: {}, grupo: 'todos', ordemRev: 'seq', editRev: null };
  // Saldo do sistema neste local — só para a trava de digitação (a contagem continua cega)
  estSaldos().then(sd => { if (_ctgAtual?.c.id === id) _ctgAtual.saldos = sd; }).catch(() => {});
  if (c.status === 'andamento' || c.status === 'pendente') {
    const prox = _ctgOrdenados().find(i => i.contado === null);
    if (prox) _ctgAtual.abertos.add(prox.id);
  }
  window.scrollTo(0, 0);
  _ctgRenderTela();
}

function _ctgVoltar() {
  _ctgAtual = null;
  _renderCpEstoque(); // recria as abas do topo
  estRenderAbaContagem(true);
}

function _ctgRenderTela() {
  if (!_ctgAtual) return;
  const el = document.getElementById('estAbaBody');
  if (!el) return;
  const tabs = el.previousElementSibling; if (tabs) tabs.style.display = 'none';
  const st = _ctgAtual.c.status;
  if (st === 'pendente' || st === 'andamento') _ctgRenderContar(el);
  else if (st === 'revisao') _ctgRenderRevisao(el);
  else _ctgRenderDetalhe(el);
}

// ── Ordem e embalagens ──

const _ctgItem = row => items.find(i => i.id === row.item_id);
const _ctgUn = row => row.unidade || _ctgItem(row)?.unit || 'un';
const _ctgOrdemDe = row => _ctgItem(row)?.ordemContagem?.[_ctgAtual.c.local_id];
function _ctgOrdenados(az = false) {
  const lista = [..._ctgAtual.itens];
  if (az) return lista.sort((a, b) => a.item_nome.localeCompare(b.item_nome));
  return lista.sort((a, b) => {
    const oa = _ctgOrdemDe(a), ob = _ctgOrdemDe(b);
    if (oa != null && ob != null && oa !== ob) return oa - ob;
    if (oa != null && ob == null) return -1;
    if (oa == null && ob != null) return 1;
    return (a.categoria || '').localeCompare(b.categoria || '') || a.item_nome.localeCompare(b.item_nome);
  });
}

// Apresentações em que o item pode ser contado (cadastro + as que já estão salvas na contagem).
// → [{ k: 'emb0', nome, fator }]. Sem apresentação → só avulso.
// pacotes salvo: { aps: [{ nome, fator, n }], avulso } (antigo: { emb, fator, embNome, avulso })
function _ctgEmbs(row) {
  const it = _ctgItem(row), p = row.pacotes || {};
  const lista = estApresentacoes(it).filter(a => Number(a.qtd) !== 1).sort((a, b) => (!!b.padrao - !!a.padrao) || (b.qtd - a.qtd)).map(a => ({ nome: a.nome, fator: Number(a.qtd) }));
  const salvas = Array.isArray(p.aps) ? p.aps : (p.emb != null && Number(p.fator) > 0 ? [{ nome: p.embNome || 'Embalagem', fator: Number(p.fator) }] : []);
  for (const s of salvas) if (!lista.some(a => a.nome === s.nome && a.fator === Number(s.fator))) lista.push({ nome: s.nome, fator: Number(s.fator) });
  return lista.map((a, i) => ({ ...a, k: 'emb' + i }));
}
function _ctgRasc(row) {
  const r = _ctgAtual.rasc;
  if (!r[row.id]) {
    const p = row.pacotes || {};
    const br = v => v === '' || v == null ? '' : String(v).replace('.', ',');   // valor salvo → texto pt-BR (não confundir com milhar)
    const o = { avulso: '' };
    _ctgEmbs(row).forEach(e => { o[e.k] = ''; });
    if (row.contado !== null) {
      const salvas = Array.isArray(p.aps) ? p.aps : (p.emb != null ? [{ nome: p.embNome || 'Embalagem', fator: Number(p.fator), n: p.emb }] : []);
      for (const sv of salvas) { const e = _ctgEmbs(row).find(x => x.nome === sv.nome && x.fator === Number(sv.fator)); if (e) o[e.k] = br(sv.n); }
      o.avulso = br(p.avulso ?? (!salvas.length ? Number(row.contado) : ''));
    }
    r[row.id] = o;
  }
  return r[row.id];
}
// pt-BR: vírgula decimal; em item por unidade (e no nº de embalagens) o ponto é milhar — 3.420 = 3420
const _ctgNum = (v, un = '') => (v === '' || v == null) ? null : _estNumBr(v, un);
const _ctgUnCampo = (row, campo) => campo.startsWith('emb') ? 'un' : _ctgUn(row);
// Campos da linha: cada apresentação + avulso → [{ k, fator, v }]
function _ctgCampos(row) {
  const r = _ctgRasc(row);
  return [..._ctgEmbs(row).map(e => ({ k: e.k, nome: e.nome, fator: e.fator })), { k: 'avulso', fator: 1 }]
    .map(c => ({ ...c, v: _ctgNum(r[c.k], _ctgUnCampo(row, c.k)) }));
}
function _ctgTotalRasc(row) {
  const cs = _ctgCampos(row);
  if (cs.every(c => c.v === null)) return null;
  return _estRound(cs.reduce((s, c) => s + (c.v || 0) * c.fator, 0));
}
function _ctgDescPacotes(p, contado, unid, row) {
  const partes = [];
  const aps = Array.isArray(p?.aps) ? p.aps : (p?.emb ? [{ nome: p.embNome || 'Emb.', fator: p.fator, n: p.emb }] : []);
  for (const a of aps) if (a.n) partes.push(`${_estQ(a.n)}× ${_estEsc(a.nome)} (${_estQ(a.fator)} ${_estEsc(unid)})`);
  if (p && p.avulso) partes.push(`${_estQ(p.avulso)}× Avulso`);
  if (!partes.length) partes.push(`${_estQ(contado)}× Avulso`);
  return `${partes.join(' + ')} · ${_estQ(contado)} ${_estEsc(unid || '')}`;
}

// ── Contar ──

function _ctgRenderContar(el) {
  const A = _ctgAtual, c = A.c;
  const conferidos = A.itens.filter(i => i.contado !== null).length, total = A.itens.length;
  const pronto = total > 0 && conferidos === total;
  const q = A.q.trim().toLowerCase();
  const lista = _ctgOrdenados(A.az).filter(i => (!q || i.item_nome.toLowerCase().includes(q)) && (!A.cat || (i.categoria || 'Outros') === A.cat));
  const cats = [...new Set(A.itens.map(i => i.categoria || 'Outros'))].sort();
  const pct = total ? Math.round(conferidos / total * 100) : 0;
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px">
      <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_ctgVoltar()">${lc('arrow-left', 16, 'currentColor')} Voltar</button>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn d-btn btn-outline" onclick="estImprimirContagens(['${c.id}'])">${lc('printer', 15, 'currentColor')} Imprimir folha</button>
      <button class="btn d-btn btn-primary d-btn-primary" ${pronto ? '' : 'disabled'} onclick="_ctgEnviarRevisao()">${lc('check-circle', 15, '#fff')} Enviar para revisão${pronto ? '' : ` (${conferidos}/${total})`}</button></span>
    </div>
    ${_ctgCabecalho(c, conferidos, total, pct, `<div style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm);color:var(--text2);margin-top:12px">${lc('grip-vertical', 14, 'currentColor')} Arraste os itens para reordenar a sequência de contagem</div>`)}
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:18px 0 12px">
      <div class="field" style="flex:1;min-width:200px;margin:0"><label style="text-transform:none">Buscar</label>
        <input class="inp d-input" id="ctgBusca" placeholder="Buscar produto…" value="${_estEsc(A.q)}" oninput="_ctgAtual.q=this.value;clearTimeout(window._ctgQT);window._ctgQT=setTimeout(()=>{_ctgRenderTela();const b=document.getElementById('ctgBusca');if(b){b.focus();b.setSelectionRange(b.value.length,b.value.length)}},200)"></div>
      <div class="field" style="margin:0"><label style="text-transform:none">Categoria</label>
        <select class="inp d-select" style="width:auto" onchange="_ctgAtual.cat=this.value;_ctgRenderTela()">
          <option value="">Todas as categorias</option>${cats.map(x => `<option value="${_estEsc(x)}"${A.cat === x ? ' selected' : ''}>${_estEsc(x)}</option>`).join('')}</select></div>
      <button class="btn d-btn ${A.az ? 'btn-primary d-btn-primary' : 'btn-outline'}" onclick="_ctgAtual.az=!_ctgAtual.az;_ctgRenderTela()">${lc('arrow-down-a-z', 15, 'currentColor')} Ordenar A-Z</button>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-bottom:12px">
      <button class="btn d-btn btn-outline" onclick="estAdicionarProdutoContagem()">${lc('plus', 14, 'currentColor')} Adicionar produto</button>
    </div>
    <div id="ctgLista" style="display:flex;flex-direction:column;gap:10px">
      ${lista.map(r => _ctgLinhaContar(r, !A.az)).join('') || `<div style="padding:30px;text-align:center;color:var(--muted)">Nenhum item</div>`}
    </div>`;
}

function _ctgCabecalho(c, conferidos, total, pct, extra = '') {
  const stLabel = { pendente: _ctgPill('b-gray', 'clock', 'Pendente'), andamento: _ctgPill('b-yellow', 'play', 'Em andamento'),
    revisao: _ctgPill('b-purple', 'clipboard-list', 'Em revisão'), concluida: _ctgPill('b-purple', 'check', 'Revisada'),
    aplicada: _ctgPill('b-green', 'check-circle', 'Aplicada') }[c.status] || '';
  return `<div class="card d-card ds-card" style="padding:22px 24px;margin:0">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
      <div><div style="font-size:var(--text-2xl);font-weight:800;line-height:1.2">${_estEsc(_ctgTitulo(c))}</div>
        <div style="font-size:var(--text-md);color:var(--text2);margin-top:2px">${_estEsc(estLocalLabel(c.local_id))} · ${_ctgDataBr(c.data_ref)}${_ctgEhCmv(c) ? '' : ' · Outras categorias'}</div></div>
      ${stLabel}
    </div>
    <div style="display:flex;justify-content:space-between;font-size:var(--text-md);margin:18px 0 8px"><span>Progresso</span><span style="font-weight:700">${conferidos} de ${total} conferidos</span></div>
    <div style="height:8px;background:var(--surface2);border-radius:var(--radius-selector);overflow:hidden"><div style="height:100%;width:${pct}%;background:${pct === 100 ? 'var(--success-fg)' : 'var(--purple)'}"></div></div>
    ${extra}
  </div>`;
}

function _ctgLinhaContar(r, arrastavel) {
  const A = _ctgAtual;
  const aberto = A.abertos.has(r.id);
  const conf = r.contado !== null;
  const u = _estEsc(_ctgUn(r));
  const ult = A.ultimas.get(r.item_id);
  const embs = _ctgEmbs(r);
  const rasc = _ctgRasc(r);
  const tot = _ctgTotalRasc(r);
  const linhaQtd = (campo, rotulo, fator) => `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 0">
      <div style="flex:1;min-width:140px;font-size:var(--text-md)">${rotulo}</div>
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" style="width:38px;height:38px;padding:0;justify-content:center;border-radius:50%" onclick="_ctgPasso('${r.id}','${campo}',-1)">${lc('minus', 14, 'currentColor')}</button>
      <input class="inp d-input" id="ctgIn-${r.id}-${campo}" type="text" inputmode="decimal" autocomplete="off" value="${rasc[campo]}" placeholder="—"
        style="width:130px;text-align:right;font-size:var(--text-lg);font-weight:700" oninput="_ctgDigitar('${r.id}','${campo}',this.value)"
        onkeydown="if(event.key==='Enter')_ctgConferir('${r.id}')">
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" style="width:38px;height:38px;padding:0;justify-content:center;border-radius:50%" onclick="_ctgPasso('${r.id}','${campo}',1)">${lc('plus', 14, 'currentColor')}</button>
      <div id="ctgEq-${r.id}-${campo}" style="width:110px;text-align:right;font-size:var(--text-sm);color:var(--text2)">${_ctgNum(rasc[campo], _ctgUnCampo(r, campo)) !== null ? `= ${_estQ(_ctgNum(rasc[campo], _ctgUnCampo(r, campo)) * fator)} ${u}` : ''}</div>
    </div>`;
  return `<div data-row="${r.id}" ${arrastavel ? `draggable="true" ondragstart="_ctgDragIni(event,'${r.id}')" ondragover="_ctgDragSobre(event)" ondrop="_ctgDragSoltar(event,'${r.id}')" ondragend="this.style.opacity=''"` : ''}
      style="border:1px solid ${conf ? 'var(--success-fg)' : 'var(--card-border)'};border-radius:var(--radius-box);background:${conf ? 'var(--success-bg)' : 'var(--card-bg)'};overflow:hidden">
    <div onclick="_ctgAlternar('${r.id}')" style="display:flex;align-items:center;gap:10px;padding:14px 16px;cursor:pointer">
      ${arrastavel ? `<span style="cursor:grab;line-height:0" title="Arraste para reordenar" onclick="event.stopPropagation()">${lc('grip-vertical', 18, 'var(--muted)')}</span>` : ''}
      <div style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:var(--text-md);font-weight:700">${_estEsc(r.item_nome)}</span>
        <span class="badge d-badge d-badge-soft d-badge-sm b-gray d-badge-neutral">${_estEsc(r.categoria || 'Outros')}</span>
        ${conf ? _ctgPill('b-green', 'check', 'Conferido') : ''}
        ${r.adicionado ? `<span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary">Adicionado</span>` : ''}
      </div>
      <span style="font-size:var(--text-md);white-space:nowrap">${conf ? `<strong>${_estQ(r.contado)}</strong> <span style="color:var(--muted)">${u}</span>` : `<em style="color:var(--muted)">não contado</em>`}</span>
      ${lc(aberto ? 'chevron-up' : 'chevron-down', 16, 'var(--muted)')}
    </div>
    ${aberto ? `<div style="border-top:1px solid var(--border);padding:12px 16px;background:var(--card-bg)">
      ${ult ? `<div style="font-size:var(--text-sm);color:var(--text2);margin-bottom:6px"><strong>Última contagem:</strong> ${_ctgDescPacotes(ult.pacotes, ult.contado, _ctgUn(r), r)} <span style="color:var(--muted)">(${_ctgDataBr(ult.data)})</span></div>` : ''}
      ${embs.map(e => linhaQtd(e.k, `${_estEsc(e.nome)} <span style="color:var(--muted)">(${_estQ(e.fator)} ${u} cada)</span>`, e.fator)).join('')}
      ${linhaQtd('avulso', `Avulso <span style="color:var(--muted)">(em ${u})</span>`, 1)}
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;padding:10px 12px;border-radius:var(--radius-field);background:var(--purple-xlight)">
        <div style="font-size:var(--text-md);color:var(--text)"><span id="ctgTot-${r.id}">${_ctgTotHtml(r)}</span></div>
        <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_ctgConferir('${r.id}')">${lc('check', 13, '#fff')} ${conf ? 'Atualizar' : 'Conferir'}</button>
      </div>
    </div>` : ''}
  </div>`;
}

function _ctgAlternar(rowId) {
  const s = _ctgAtual.abertos;
  s.has(rowId) ? s.delete(rowId) : s.add(rowId);
  _ctgRenderTela();
}

function _ctgDigitar(rowId, campo, valor) {
  const row = _ctgAtual.itens.find(i => i.id === rowId);
  _ctgRasc(row)[campo] = valor;
  _ctgAtualizarTotais(row);
}
function _ctgPasso(rowId, campo, delta) {
  const row = _ctgAtual.itens.find(i => i.id === rowId);
  const r = _ctgRasc(row);
  r[campo] = String(Math.max(0, (_ctgNum(r[campo], _ctgUnCampo(row, campo)) || 0) + delta)).replace('.', ',');
  const inp = document.getElementById(`ctgIn-${rowId}-${campo}`); if (inp) inp.value = r[campo];
  _ctgAtualizarTotais(row);
}
// ── Trava contra erro de digitação na contagem ──
// Compara o total com a referência do item (saldo esperado no sistema e a
// última contagem; ideal só para "acima") e devolve um alerta, ou null:
//  • decimal: item em unidade com vírgula (1,437 un → quis dizer 1437?)
//  • gramas:  item em kg/L mais de 10× acima (pesado em g/ml)
//  • acima:   mais de 10× o normal
//  • abaixo:  menos de 10% do esperado (vírgula/ponto trocados, zero a menos…)
//  • media:   mais de 50% acima ou abaixo da média das últimas 4 contagens do
//             item neste local — contou a pilha errada, digitou o número de outro
//             item… (caso da tampa pequena em 23/11)
// Ao conferir, o alerta pede confirmação; a ação (quando há) corrige com 1 toque.
const CTG_UN_INTEIRA = /^(un|und|unid|unidade|cx|pct)$/i;
const CTG_MEDIA_N = 4, CTG_MEDIA_TOL = 0.5;
function _ctgAlerta(row, tot) {
  if (tot === null || isNaN(tot)) return null;
  const u = _ctgUn(row), it = _ctgItem(row), ult = _ctgAtual?.ultimas?.get(row.item_id);
  // Saldo do sistema é da loja toda: só serve de referência quando o item é contado num local só
  const sist = it && estLocaisDoItem(it).length === 1 ? (row.esperado ?? _ctgAtual?.saldos?.porItem.get(row.item_id)?.total) : null;
  const esperado = Math.max(Number(sist) || 0, 0), ultima = Number(ult?.contado) || 0;
  const refBaixo = Math.max(esperado, ultima);
  const refAlto = Math.max(Number(it?.ideal) || 0, esperado, ultima);
  if (CTG_UN_INTEIRA.test(u) && Math.abs(tot - Math.round(tot)) > 1e-9) {
    const mil = _estRound(tot * 1000);
    const ehMil = Math.abs(mil - Math.round(mil)) < 1e-9;
    return { tipo: 'decimal', titulo: 'Unidade com vírgula',
      // número sem ponto de milhar (1437), para não confundir de novo
      msg: `${_estQ(tot)} ${u} — este item é contado em unidades inteiras, não leva vírgula.${ehMil ? ` Se você quis dizer ${Math.round(mil)} unidades, escreva só os números: ${Math.round(mil)}.` : ''}`,
      acao: ehMil ? { label: `Corrigir para ${Math.round(mil)} ${u}`, fator: 1000 } : null };
  }
  if (/^(kg|l)$/i.test(u) && tot > Math.max(refAlto * 10, 30))
    return { tipo: 'gramas', titulo: 'Quantidade muito acima do normal',
      msg: `${_estQ(tot)} ${u} é mais de 10 vezes o normal — parece que foi pesado em ${u.toLowerCase() === 'kg' ? 'gramas' : 'ml'}.`,
      acao: { label: `Converter para ${_estQ(tot / 1000)} ${u}`, fator: 1 / 1000 } };
  if (refAlto > 0 && tot > Math.max(refAlto * 10, 50))
    return { tipo: 'acima', titulo: 'Quantidade muito acima do normal',
      msg: `${_estQ(tot)} ${u} é mais de 10 vezes o normal deste item. Confira se não sobrou um zero.`, acao: null };
  if (refBaixo >= 1 && tot > 0 && tot < refBaixo / 10)
    return { tipo: 'abaixo', titulo: 'Quantidade muito abaixo do esperado',
      msg: `${_estQ(tot)} ${u} é menos de 10% do que costuma ter neste local. Confira vírgula e ponto (1,437 é "um vírgula quatro"; mil quatrocentos e trinta e sete se escreve 1437) e se não faltou um zero.`,
      acao: null };
  // Fora do padrão: mais de 50% acima ou abaixo da média das últimas contagens deste local
  const md = _ctgAtual?.medias?.get(row.item_id);
  // (zero não avisa: item que acabou é normal)
  if (md && tot > 0 && md.media >= (CTG_UN_INTEIRA.test(u) ? 20 : 1) && Math.abs(tot - md.media) > md.media * CTG_MEDIA_TOL) {
    const pctDif = Math.round(Math.abs(tot - md.media) / md.media * 100);
    return { tipo: 'media', titulo: 'Fora do padrão das últimas contagens',
      msg: `${_estQ(tot)} ${u} está ${pctDif}% ${tot > md.media ? 'acima' : 'abaixo'} da média das últimas ${md.n > 1 ? md.n + ' contagens' : 'contagem'} deste local (${_estQ(_estRound(md.media))} ${u}). Reconte e confira se não pegou o número de outro item.`,
      acao: null };
  }
  return null;
}
function _ctgTotHtml(row) {
  const tot = _ctgTotalRasc(row), u = _estEsc(_ctgUn(row));
  if (tot === null) return 'Digite a quantidade (0 se não houver) para conferir';
  const al = _ctgAlerta(row, tot);
  return `Total contado: <strong style="font-size:var(--text-lg)">${_estQ(tot)} ${u}</strong>`
    + (al ? `<div style="margin-top:6px;font-size:var(--text-sm);color:var(--danger-fg);font-weight:600">${lc('alert-triangle', 13, 'currentColor')} ${_estEsc(al.msg)}
        ${al.acao ? `<button class="btn d-btn btn-outline btn-xs d-btn-xs" style="margin-left:6px" onclick="event.stopPropagation();_ctgCorrigirFator('${row.id}',${al.acao.fator})">${_estEsc(al.acao.label)}</button>` : ''}</div>` : '');
}
// Multiplica o campo avulso (gramas → kg: ÷1000; "1,437 un" → 1437: ×1000).
// Embalagens são contadas em unidades e ficam como estão.
function _ctgCorrigirFator(rowId, fator) {
  const row = _ctgAtual.itens.find(i => i.id === rowId);
  const r = _ctgRasc(row);
  for (const c of _ctgCampos(row)) {
    if (c.v === null || c.k !== 'avulso') continue;
    r[c.k] = String(_estRound(c.v * fator)).replace('.', ',');
    const inp = document.getElementById(`ctgIn-${rowId}-${c.k}`); if (inp) inp.value = r[c.k];
  }
  _ctgAtualizarTotais(row);
}
const _ctgConverterMil = rowId => _ctgCorrigirFator(rowId, 1 / 1000);

function _ctgAtualizarTotais(row) {
  const u = _estEsc(_ctgUn(row));
  for (const c of _ctgCampos(row)) {
    const eq = document.getElementById(`ctgEq-${row.id}-${c.k}`);
    if (eq) eq.textContent = c.v !== null ? `= ${_estQ(c.v * c.fator)} ${_ctgUn(row)}` : '';
  }
  const t = document.getElementById(`ctgTot-${row.id}`);
  if (t) t.innerHTML = _ctgTotHtml(row);
}

async function _ctgSalvarContado(row, refazer) {
  const cs = _ctgCampos(row);
  if (cs.every(c => c.v === null)) { toast('Digite a quantidade (0 se não houver)', 'err'); return false; }
  if (cs.some(c => c.v !== null && (isNaN(c.v) || c.v < 0))) { toast('Quantidade inválida', 'err'); return false; }
  const total = _ctgTotalRasc(row);
  const al = _ctgAlerta(row, total);
  if (al && row._okAlerta !== total) {
    vtpConfirm({
      title: al.titulo,
      message: `${row.item_nome}: ${al.msg} Se o número está certo, confirme.${al.acao ? ` Se não, cancele e use "${al.acao.label}".` : ' Se não, cancele e corrija.'}`,
      confirmLabel: `Está certo: ${_estQ(total)} ${_ctgUn(row)}`, danger: true,
      onConfirm: () => { row._okAlerta = total; refazer?.(); },
    });
    return false;
  }
  const pacotes = { aps: cs.filter(c => c.k !== 'avulso' && c.v).map(c => ({ nome: c.nome, fator: c.fator, n: c.v })), avulso: cs.find(c => c.k === 'avulso').v };
  const { error } = await _estSb().from('est_contagem_itens').update({ contado: total, pacotes, atualizado_por: estUsuario() }).eq('id', row.id);
  if (error) { toast('Não salvou: ' + error.message, 'err'); return false; }
  row.contado = total; row.pacotes = pacotes;
  const p = _ctgDados?.progresso[_ctgAtual.c.id];
  if (p) p.contados = _ctgAtual.itens.filter(i => i.contado !== null).length;
  return true;
}

async function _ctgConferir(rowId) {
  const A = _ctgAtual;
  const row = A.itens.find(i => i.id === rowId);
  if (!row || !(await _ctgSalvarContado(row, () => _ctgConferir(rowId)))) return;
  if (A.c.status === 'pendente') {
    const user = estUsuario();
    const { error } = await _estSb().from('est_contagens').update({ status: 'andamento', iniciado_por: user, atualizado_por: user }).eq('id', A.c.id);
    if (!error) { A.c.status = 'andamento'; A.c.iniciado_por = user; }
  }
  // Fecha este e abre o próximo não conferido (na ordem visível)
  A.abertos.delete(rowId);
  const lista = _ctgOrdenados(A.az);
  const idx = lista.findIndex(i => i.id === rowId);
  const prox = [...lista.slice(idx + 1), ...lista.slice(0, idx)].find(i => i.contado === null);
  if (prox) A.abertos.add(prox.id);
  _ctgRenderTela();
  if (prox) setTimeout(() => {
    const b = document.querySelector(`[data-row="${prox.id}"]`);
    b?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    document.getElementById(`ctgIn-${prox.id}-${_ctgEmbs(prox).length ? 'emb0' : 'avulso'}`)?.focus({ preventScroll: true });
  }, 50);
}

// Arrastar: a nova sequência vale para o local e fica no cadastro do item
function _ctgDragIni(ev, rowId) { ev.dataTransfer.setData('text/plain', rowId); ev.dataTransfer.effectAllowed = 'move'; ev.currentTarget.style.opacity = '.4'; }
function _ctgDragSobre(ev) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; }
function _ctgDragSoltar(ev, alvoId) {
  ev.preventDefault();
  const origemId = ev.dataTransfer.getData('text/plain');
  if (!origemId || origemId === alvoId) return;
  const seq = _ctgOrdenados(false);
  const de = seq.findIndex(i => i.id === origemId);
  const [mov] = seq.splice(de, 1);
  const para = seq.findIndex(i => i.id === alvoId);
  const rect = ev.currentTarget.getBoundingClientRect();
  seq.splice(ev.clientY > rect.top + rect.height / 2 ? para + 1 : para, 0, mov);
  const local = _ctgAtual.c.local_id;
  seq.forEach((r, n) => {
    const it = _ctgItem(r);
    if (it) it.ordemContagem = { ...(it.ordemContagem || {}), [local]: n };
  });
  if (typeof saveI === 'function') saveI();
  _ctgRenderTela();
}

async function _ctgEnviarRevisao() {
  const A = _ctgAtual;
  if (A.itens.some(i => i.contado === null)) return toast('Confira todos os itens antes (0 se não houver)', 'err');
  const { error } = await _estSb().from('est_contagens').update({ status: 'revisao', atualizado_por: estUsuario() }).eq('id', A.c.id);
  if (error) return toast('Não consegui enviar: ' + error.message, 'err');
  A.c.status = 'revisao';
  _ctgAtualizarBadge();
  toast('Enviada para revisão', 'ok');
  _ctgVoltar();
}

// ── Adicionar produto ──

function estAdicionarProdutoContagem() {
  _estModal('ovCtgAdd', 'Adicionar produto à contagem', `
    <input class="inp d-input" id="ctgAddBusca" placeholder="Buscar produto…" oninput="_ctgAddLista()">
    <div id="ctgAddLista"></div>`, `document.getElementById('ovCtgAdd').remove()`, 'Fechar', 560,
    'Para um produto que apareceu no local inesperadamente, ou um processado (molho, recheio etc.) guardado aqui.');
  const cancelar = document.querySelector('#ovCtgAdd .btn-outline'); if (cancelar) cancelar.style.display = 'none';
  _ctgAddLista();
  setTimeout(() => document.getElementById('ctgAddBusca')?.focus(), 50);
}

function _ctgAddLista() {
  const el = document.getElementById('ctgAddLista');
  if (!el || !_ctgAtual) return;
  const c = _ctgAtual.c;
  const escopo = _ctgEscopo(c.tipo_id, c.categorias);
  const q = (document.getElementById('ctgAddBusca')?.value || '').trim().toLowerCase();
  const naContagem = new Set(_ctgAtual.itens.map(i => i.item_id));
  const lista = items.filter(i => i.active !== false && escopo(i) && (!q || i.name.toLowerCase().includes(q)))
    .sort((a, b) => (naContagem.has(b.id) - naContagem.has(a.id)) || a.name.localeCompare(b.name)).slice(0, 60);
  el.innerHTML = lista.map(i => {
    const tem = naContagem.has(i.id);
    return `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="flex:1;min-width:0"><div style="font-size:var(--text-md);font-weight:600">${_estEsc(i.name)}</div>
        <div style="display:flex;gap:6px;align-items:center;margin-top:3px"><span class="badge d-badge d-badge-soft d-badge-sm ${i.isProd ? 'b-purple d-badge-primary' : 'b-gray d-badge-neutral'}">${i.isProd ? 'Processado' : 'Insumo'}</span>
          <span style="font-size:var(--text-xs);color:var(--muted)">${_estEsc(i.cat || 'Outros')}</span></div></div>
      ${tem ? `<button class="btn d-btn btn-red d-btn-error d-btn-soft btn-sm d-btn-sm" onclick="_ctgAddAlternar(${i.id}, false)">${lc('minus', 13, '#fff')} Remover</button>`
            : `<button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_ctgAddAlternar(${i.id}, true)">${lc('plus', 13, '#fff')} Adicionar</button>`}
    </div>`;
  }).join('') || '<div style="padding:20px;text-align:center;color:var(--muted)">Nenhum produto encontrado</div>';
}

async function _ctgAddAlternar(itemId, adicionar) {
  const A = _ctgAtual, sb = _estSb(), user = estUsuario();
  const it = items.find(i => i.id === itemId);
  if (!it) return;
  if (adicionar) {
    // Pode já existir uma linha removida antes (UNIQUE contagem+item)
    const { data: velha } = await sb.from('est_contagem_itens').select('*').eq('contagem_id', A.c.id).eq('item_id', itemId).maybeSingle();
    const r = velha
      ? await sb.from('est_contagem_itens').update({ removido_em: null, removido_por: null, atualizado_por: user }).eq('id', velha.id).select().single()
      : await sb.from('est_contagem_itens').insert(_ctgLinhaItem(A.c.id, it, { adicionado: true })).select().single();
    if (r.error) return toast('Não consegui adicionar: ' + r.error.message, 'err');
    A.itens.push(r.data);
    A.abertos.add(r.data.id);
  } else {
    const row = A.itens.find(i => i.item_id === itemId);
    if (!row) return;
    const { error } = await sb.from('est_contagem_itens').update({ removido_em: new Date().toISOString(), removido_por: user, atualizado_por: user }).eq('id', row.id);
    if (error) return toast('Não consegui remover: ' + error.message, 'err');
    A.itens = A.itens.filter(i => i.id !== row.id);
  }
  const p = _ctgDados?.progresso[A.c.id];
  if (p) { p.total = A.itens.length; p.contados = A.itens.filter(i => i.contado !== null).length; }
  _ctgAddLista();
  _ctgRenderTela();
}

// ── Revisão ──

function _ctgRenderRevisao(el) {
  const A = _ctgAtual, c = A.c;
  const naoConf = A.itens.filter(i => i.contado === null).length;
  const totalQtd = A.itens.reduce((s, i) => s + (Number(i.contado) || 0), 0);
  const kpi = (t, v) => `<div class="ds-kpi">
    <div class="ds-kpi-l">${t}</div><div class="ds-kpi-v">${v}</div></div>`;
  const chip = (on, onclick, txt) => `<button onclick="${onclick}" style="padding:8px 16px;border-radius:var(--radius-selector);font-size:var(--text-sm);font-weight:600;font-family:inherit;cursor:pointer;
    border:1px solid ${on ? 'var(--purple)' : 'var(--border)'};background:${on ? 'var(--purple-xlight)' : 'var(--card-bg)'};color:${on ? 'var(--purple)' : 'var(--text2)'}">${txt}</button>`;
  const ordenados = _ctgOrdenados(A.ordemRev === 'az');
  const linha = r => {
    const ed = A.editRev === r.id;
    const embs = _ctgEmbs(r), rasc = _ctgRasc(r), u = _estEsc(_ctgUn(r));
    const campo = (k, rot) => `<label style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm);text-transform:none">${rot}
      <input class="inp d-input" id="ctgIn-${r.id}-${k}" type="text" inputmode="decimal" autocomplete="off" value="${rasc[k]}" style="width:110px;text-align:right" oninput="_ctgDigitar('${r.id}','${k}',this.value)"></label>`;
    return `<tr onclick="_ctgAtual.editRev=${ed ? 'null' : `'${r.id}'`};_ctgRenderTela()" style="border-top:1px solid var(--border);cursor:pointer" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background=''">
        <td style="padding:12px 14px;font-weight:600">${_estEsc(r.item_nome)}${r.adicionado ? ' <span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary">Adicionado</span>' : ''}</td>
        <td style="padding:12px 14px;color:var(--text2);font-size:var(--text-sm)">${_estEsc(r.categoria || 'Outros')}</td>
        <td style="padding:12px 14px;text-align:right;font-weight:700">${r.contado !== null ? _estQ(r.contado) : '—'}</td>
        <td style="padding:12px 14px;color:var(--text2)">${u}</td>
        <td style="padding:12px 14px;text-align:center">${r.contado !== null ? lc('check-circle', 18, 'var(--success-fg)') : lc('clock', 18, 'var(--muted)')}</td>
      </tr>
      ${ed ? `<tr><td colspan="5" style="padding:12px 14px;background:var(--surface2)">
        <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap" onclick="event.stopPropagation()">
          ${embs.map(e => campo(e.k, `${_estEsc(e.nome)} (${_estQ(e.fator)} ${u})`)).join('')}${campo('avulso', `Avulso (${u})`)}
          <span id="ctgTot-${r.id}" style="font-size:var(--text-sm)"></span>
          <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" style="margin-left:auto" onclick="_ctgCorrigirRevisao('${r.id}')">${lc('check', 13, '#fff')} Salvar</button>
        </div></td></tr>` : ''}`;
  };
  const tabela = rows => `<table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
    <thead><tr style="color:var(--text2);font-size:var(--text-sm)">
      <th style="text-align:left;padding:10px 14px;font-weight:600">Produto</th><th style="text-align:left;padding:10px 14px;font-weight:600">Categoria</th>
      <th style="text-align:right;padding:10px 14px;font-weight:600">Contado</th><th style="text-align:left;padding:10px 14px;font-weight:600">Unidade</th>
      <th style="text-align:center;padding:10px 14px;font-weight:600">Conferido</th></tr></thead>
    <tbody>${rows.map(linha).join('')}</tbody></table>`;
  let corpo;
  if (A.grupo === 'cat') {
    const porCat = {};
    ordenados.forEach(r => { (porCat[r.categoria || 'Outros'] ||= []).push(r); });
    corpo = Object.keys(porCat).sort().map(k => `<div style="font-size:var(--text-sm);font-weight:800;color:var(--text2);padding:14px 14px 2px">${_estEsc(k)}</div>${tabela(porCat[k])}`).join('');
  } else corpo = tabela(ordenados);
  const pode = _ctgPodeAprovar();
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px">
      <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_ctgVoltar()">${lc('arrow-left', 16, 'currentColor')} Voltar</button>
      <span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary" style="padding:6px 14px;font-size:var(--text-sm)">Em revisão · ${_estEsc(estLocalLabel(c.local_id))}</span>
    </div>
    <div class="card d-card ds-card" style="padding:22px 24px;margin:0 0 18px">
      <div style="font-size:var(--text-2xl);font-weight:800;line-height:1.2">${_estEsc(_ctgTitulo(c))}</div>
      <div style="font-size:var(--text-md);color:var(--text2);margin-top:4px;line-height:1.5">Clique em um item para corrigir a quantidade pelas apresentações. As correções são salvas na hora e entram no estoque quando a revisão for concluída.</div>
      <div class="ds-stats" style="margin-top:16px">
        ${kpi('Itens', A.itens.length)}${kpi('Contados', A.itens.length - naoConf)}${kpi('Não conferidos', naoConf)}${kpi('Quantidade total', _estQ(totalQtd))}
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px">
      <div><div style="font-size:var(--text-sm);color:var(--text2);margin-bottom:6px">Agrupar</div>
        <div style="display:flex;gap:6px">${chip(A.grupo === 'cat', `_ctgAtual.grupo='cat';_ctgRenderTela()`, 'Por categoria')}${chip(A.grupo !== 'cat', `_ctgAtual.grupo='todos';_ctgRenderTela()`, 'Todos os itens')}</div></div>
      <div><div style="font-size:var(--text-sm);color:var(--text2);margin-bottom:6px">Ordenar</div>
        <div style="display:flex;gap:6px">${chip(A.ordemRev !== 'az', `_ctgAtual.ordemRev='seq';_ctgRenderTela()`, 'Sequência de contagem')}${chip(A.ordemRev === 'az', `_ctgAtual.ordemRev='az';_ctgRenderTela()`, 'A-Z')}</div></div>
    </div>
    <div class="card d-card ds-card" style="padding:6px 8px;margin:0 0 14px;overflow-x:auto">${corpo}</div>
    <div class="card d-card ds-card" style="padding:14px 18px;margin:0;display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">
      <button class="btn d-btn btn-outline" onclick="_ctgVoltarEdicao()">${lc('rotate-ccw', 14, 'currentColor')} Voltar para edição</button>
      <button class="btn d-btn btn-primary d-btn-primary" ${pode && !naoConf ? '' : 'disabled'} title="${pode ? '' : 'Só gerente ou supervisor conclui a revisão'}" onclick="_ctgConcluirRevisao()">${lc('check-circle', 14, '#fff')} Concluir revisão</button>
    </div>`;
  if (A.editRev) { const row = A.itens.find(i => i.id === A.editRev); if (row) _ctgAtualizarTotais(row); }
}

async function _ctgCorrigirRevisao(rowId) {
  const row = _ctgAtual.itens.find(i => i.id === rowId);
  if (!row || !(await _ctgSalvarContado(row, () => _ctgCorrigirRevisao(rowId)))) return;
  _ctgAtual.editRev = null;
  toast('Quantidade corrigida', 'ok');
  _ctgRenderTela();
}

async function _ctgVoltarEdicao() {
  const { error } = await _estSb().from('est_contagens').update({ status: 'andamento', atualizado_por: estUsuario() }).eq('id', _ctgAtual.c.id);
  if (error) return toast(error.message, 'err');
  _ctgAtual.c.status = 'andamento';
  _ctgAtualizarBadge();
  _ctgRenderTela();
}

async function _ctgConcluirRevisao() {
  if (!_ctgPodeAprovar()) return toast('Só gerente ou supervisor conclui a revisão', 'err');
  const c = _ctgAtual.c, user = estUsuario();
  try {
    toast('Aplicando ao estoque…', 'info');
    await _ctgAplicar([c]);
    toast('Revisão concluída — estoque atualizado', 'ok');
    _ctgVoltar();
  } catch (e) { toast('Não consegui concluir: ' + e.message, 'err'); }
}

// Card revisado antes da regra "concluir = aplicar" (status 'concluida')
async function _ctgAplicarAgora() {
  if (!_ctgPodeAprovar()) return toast('Só gerente ou supervisor aplica ao estoque', 'err');
  try {
    toast('Aplicando ao estoque…', 'info');
    await _ctgAplicar([_ctgAtual.c]);
    toast('Estoque atualizado', 'ok');
    _ctgVoltar();
  } catch (e) { toast('Não consegui aplicar: ' + e.message, 'err'); }
}

// ── Detalhes (concluída / aplicada) ──

function _ctgRenderDetalhe(el) {
  const A = _ctgAtual, c = A.c;
  const q = A.q.trim().toLowerCase();
  const lista = _ctgOrdenados(false).filter(i => (!q || i.item_nome.toLowerCase().includes(q)) && (!A.cat || (i.categoria || 'Outros') === A.cat));
  const cats = [...new Set(A.itens.map(i => i.categoria || 'Outros'))].sort();
  const conf = A.itens.filter(i => i.contado !== null).length;
  el.innerHTML = `
    <div style="margin-bottom:16px"><button class="btn d-btn btn-ghost d-btn-ghost" onclick="_ctgVoltar()">${lc('arrow-left', 16, 'currentColor')} Voltar</button></div>
    ${_ctgCabecalho(c, conf, A.itens.length, A.itens.length ? Math.round(conf / A.itens.length * 100) : 0,
      `<div style="font-size:var(--text-sm);color:var(--text2);margin-top:12px">${c.status === 'aplicada'
        ? `Aplicada ao estoque em ${_ctgDataBr(c.aprovado_em || c.data_ref)}${c.aprovado_por ? ' · ' + _estEsc(c.aprovado_por) : ''}`
        : `Revisada${c.aprovado_por ? ' por ' + _estEsc(c.aprovado_por) : ''}, ainda não aplicada ao estoque.
           ${_ctgPodeAprovar() ? `<button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" style="margin-left:8px" onclick="_ctgAplicarAgora()">${lc('check-circle', 13, '#fff')} Aplicar ao estoque</button>` : ''}`}</div>`)}
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:18px 0 12px">
      <div class="field" style="flex:1;min-width:200px;margin:0"><label style="text-transform:none">Buscar</label>
        <input class="inp d-input" id="ctgBusca" placeholder="Buscar produto…" value="${_estEsc(A.q)}" oninput="_ctgAtual.q=this.value;clearTimeout(window._ctgQT);window._ctgQT=setTimeout(()=>{_ctgRenderTela();const b=document.getElementById('ctgBusca');if(b){b.focus();b.setSelectionRange(b.value.length,b.value.length)}},200)"></div>
      <div class="field" style="margin:0"><label style="text-transform:none">Categoria</label>
        <select class="inp d-select" style="width:auto" onchange="_ctgAtual.cat=this.value;_ctgRenderTela()">
          <option value="">Todas as categorias</option>${cats.map(x => `<option value="${_estEsc(x)}"${A.cat === x ? ' selected' : ''}>${_estEsc(x)}</option>`).join('')}</select></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px">
      ${lista.map(r => {
        const aberto = A.abertos.has(r.id);
        return `<div style="border:1px solid var(--success-fg);border-radius:var(--radius-box);background:var(--success-bg);overflow:hidden">
          <div onclick="_ctgAlternar('${r.id}')" style="display:flex;align-items:center;gap:10px;padding:14px 16px;cursor:pointer">
            <div style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:var(--text-md);font-weight:700">${_estEsc(r.item_nome)}</span>
              <span class="badge d-badge d-badge-soft d-badge-sm b-gray d-badge-neutral">${_estEsc(r.categoria || 'Outros')}</span>
              ${r.contado !== null ? _ctgPill('b-green', 'check', 'Conferido') : ''}
            </div>
            <span style="white-space:nowrap"><strong>${r.contado !== null ? _estQ(r.contado) : '—'}</strong> <span style="color:var(--muted)">${_estEsc(_ctgUn(r))}</span></span>
            ${lc(aberto ? 'chevron-up' : 'chevron-down', 16, 'var(--muted)')}
          </div>
          ${aberto ? `<div style="border-top:1px solid var(--border);padding:12px 16px;background:var(--card-bg);font-size:var(--text-sm);color:var(--text2)">
            ${r.contado !== null ? `<strong>Contado:</strong> ${_ctgDescPacotes(r.pacotes, r.contado, _ctgUn(r), r)}` : 'Não contado'}
            ${c.status === 'aplicada' && r.esperado !== null ? `<div style="margin-top:4px">Saldo da loja (todos os locais) na hora da contagem: ${_estQ(r.esperado)} ${_estEsc(_ctgUn(r))}</div>` : ''}
          </div>` : ''}
        </div>`;
      }).join('') || `<div style="padding:30px;text-align:center;color:var(--muted)">Nenhum item</div>`}
    </div>`;
}

// ── Histórico ──

function estHistoricoContagens() {
  _estModal('ovCtgHist', 'Histórico de contagens', `
    <input class="inp d-input" id="ctgHistBusca" placeholder="Buscar contagem…" oninput="_ctgHistLista()">
    <div id="ctgHistLista"></div>`, `document.getElementById('ovCtgHist').remove()`, 'Fechar', 640,
    'Visualize e compare contagens anteriores.');
  const cancelar = document.querySelector('#ovCtgHist .btn-outline'); if (cancelar) cancelar.style.display = 'none';
  _ctgHistLista();
}

function _ctgHistLista() {
  const el = document.getElementById('ctgHistLista');
  if (!el) return;
  const q = (document.getElementById('ctgHistBusca')?.value || '').trim().toLowerCase();
  const lista = (_ctgDados?.contagens || []).filter(c => c.status === 'aplicada' || c.status === 'concluida')
    .filter(c => !q || _ctgTitulo(c).toLowerCase().includes(q))
    .sort((a, b) => _estMs(b.aprovado_em || b.data_ref) - _estMs(a.aprovado_em || a.data_ref));
  el.innerHTML = lista.map(c => {
    const quando = new Date(c.aprovado_em || c.data_ref);
    return `<div onclick="document.getElementById('ovCtgHist').remove();estAbrirContagem('${c.id}')" style="display:flex;align-items:center;gap:12px;padding:14px 16px;border:1px solid var(--border);border-radius:var(--radius-field);margin-bottom:10px;cursor:pointer"
        onmouseover="this.style.borderColor='var(--purple)'" onmouseout="this.style.borderColor='var(--border)'">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-size:var(--text-md);font-weight:700">${_estEsc(_ctgTitulo(c))}</span>
          <span class="badge d-badge d-badge-soft d-badge-sm b-purple d-badge-primary">${_estEsc(estLocalLabel(c.local_id))}</span></div>
        <div style="font-size:var(--text-sm);color:var(--text2);margin-top:3px">${c.status === 'aplicada' ? 'Concluída' : 'Revisada'} em ${quando.toLocaleDateString('pt-BR')} às ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
      ${lc('arrow-right', 18, 'var(--muted)')}
    </div>`;
  }).join('') || '<div style="padding:20px;text-align:center;color:var(--muted)">Nenhuma contagem concluída ainda.</div>';
}

// ══════════════════════════════════════════════════════════════
// FOLHA DE CONTAGEM (prancheta): imprime os cards para contar no papel e
// digitar depois. Mesma ordem da tela; contagem cega (não mostra o esperado).
// ══════════════════════════════════════════════════════════════

function _ctgOrdenarPorLocal(lista, localId) {
  const ordem = r => items.find(i => i.id === r.item_id)?.ordemContagem?.[localId];
  return [...lista].sort((a, b) => {
    const oa = ordem(a), ob = ordem(b);
    if (oa != null && ob != null && oa !== ob) return oa - ob;
    if (oa != null && ob == null) return -1;
    if (oa == null && ob != null) return 1;
    return (a.categoria || '').localeCompare(b.categoria || '') || a.item_nome.localeCompare(b.item_nome);
  });
}

// ids: contagens a imprimir. Um bloco por local, na MESMA ORDEM do card (para digitar
// depois seguindo a folha), só na medida base do insumo. Página deitada, 2 colunas;
// local que não cabe continua no bloco seguinte ("cont."). Não mostra o esperado.
async function estImprimirContagens(ids) {
  const cs = ids.map(id => _ctgDados?.contagens.find(c => c.id === id)).filter(Boolean);
  if (!cs.length) return toast('Nenhuma contagem para imprimir', 'err');
  const w = window.open('', '_blank', 'width=1100,height=800');
  if (!w) return toast('Libere pop-ups para imprimir', 'err');
  w.document.write('<p style="font-family:Arial;padding:30px">Montando a folha…</p>');
  let linhas;
  try {
    linhas = await _estSelectTodos(() => _estSb().from('est_contagem_itens').select('item_id, item_nome, unidade, categoria, contagem_id').in('contagem_id', cs.map(c => c.id)).is('removido_em', null));
  } catch (e) { w.close(); return toast('Não consegui carregar os itens: ' + e.message, 'err'); }
  const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const ordemLoc = _ctgLocaisCom(_ctgEscopo('cmv'));
  const cards = [...cs].sort((a, b) => ((ordemLoc.indexOf(a.local_id) + 1) || 99) - ((ordemLoc.indexOf(b.local_id) + 1) || 99));
  // Sequência de linhas: título do local + itens numerados como no card
  const seq = [];
  for (const c of cards) {
    const its = _ctgOrdenarPorLocal(linhas.filter(r => r.contagem_id === c.id), c.local_id);
    const nome = estLocalLabel(c.local_id);
    seq.push({ tipo: 'local', nome, n: its.length });
    its.forEach((r, k) => seq.push({ tipo: 'item', local: nome, k: k + 1, r }));
  }
  const POR_BLOCO_1 = 24, POR_BLOCO = 27;
  const blocos = [];
  for (let i = 0, b = 0; i < seq.length; b++) {
    const cap = b < 2 ? POR_BLOCO_1 : POR_BLOCO;
    let bl = seq.slice(i, i + cap); i += cap;
    // título de local não fica sozinho no fim do bloco
    while (bl.length && bl[bl.length - 1].tipo === 'local') { bl.pop(); i--; }
    // bloco que começa no meio de um local repete o título
    if (bl.length && bl[0].tipo === 'item') bl = [{ tipo: 'local', nome: bl[0].local, cont: true }, ...bl];
    blocos.push(bl);
  }
  const unDe = r => r.unidade || items.find(i => i.id === r.item_id)?.unit || 'un';
  const linha = x => x.tipo === 'local'
    ? `<tr class="loc"><td colspan="5"><b>${esc(x.nome)}</b>${x.cont ? ' <span class="cont">(continuação)</span>' : ` <span class="cont">· ${x.n} itens · contado por ____________</span>`}</td></tr>`
    : `<tr><td class="n">${x.k}</td><td class="prod">${esc(x.r.item_nome)}</td><td class="un">${esc(unDe(x.r))}</td><td class="q"></td><td class="ok"><span class="box"></span></td></tr>`;
  const tabela = bl => bl.length ? `<table class="d-table"><thead><tr><th class="n">#</th><th>Insumo</th><th class="un">Un</th><th class="q">Quantidade</th><th class="ok">✓</th></tr></thead><tbody>${bl.map(linha).join('')}</tbody></table>` : '';
  const paginas = [];
  for (let k = 0; k < blocos.length; k += 2) paginas.push([blocos[k], blocos[k + 1] || []]);
  const datas = [...new Set(cs.map(c => _ctgDataBr(c.data_ref)))].join(', ');
  const tipo = cs.every(_ctgEhCmv) ? 'Contagem de CMV' : cs.some(_ctgEhCmv) ? 'Contagem' : 'Outras categorias';
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Folha de contagem</title><style>
    *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:12px;font-size:10.5px}
    header{display:flex;justify-content:space-between;gap:16px;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:6px}
    .marca{font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:#555} h1{font-size:18px;margin:1px 0}
    .dica{font-size:10px;color:#333;text-align:right;line-height:1.5}
    .pagina{display:flex;gap:8mm;align-items:flex-start} .pagina.nova{break-before:page;page-break-before:always;padding-top:2mm} .bloco{flex:1;min-width:0}
    table{width:100%;border-collapse:collapse} th{font-size:8.5px;text-transform:uppercase;color:#444;border-bottom:1.5px solid #111;padding:3px 3px;text-align:left}
    td{border-bottom:1px solid #aaa;height:22px;padding:1px 3px} tr{break-inside:avoid;page-break-inside:avoid}
    .n{width:22px;text-align:right;color:#666} .prod{font-weight:600} .un{width:26px;color:#555;text-align:center}
    td.q{width:30mm;border:1px solid #777;background:#fff} th.q{text-align:center} .ok{width:20px;text-align:center}
    .box{display:inline-block;width:11px;height:11px;border:1.4px solid #111}
    tr.loc td{border-bottom:1.5px solid #111;padding:8px 2px 3px;font-size:12px;height:auto} .cont{font-size:9.5px;color:#555;font-weight:400}
    @page{size:A4 landscape;margin:8mm} @media print{body{padding:0}}
  </style></head><body>
    <header>
      <div><div class="marca">Vai Ter Pizza! · Folha de contagem</div><h1>${esc(tipo)} · ${esc(datas)}</h1></div>
      <div class="dica">Conte na <b>unidade do item</b> (kg e L com vírgula: 2,350). Sem nada no local: escreva <b>0</b>.<br>
        Digite depois no card de cada local: <b>o número da linha é a ordem do card</b>.</div>
    </header>
    ${paginas.map(([a, b], k) => `<div class="pagina${k ? ' nova' : ''}"><div class="bloco">${tabela(a)}</div><div class="bloco">${tabela(b)}</div></div>`).join('')}
    <script>window.onload=()=>setTimeout(()=>window.print(),200)<\/script></body></html>`);
  w.document.close();
}

// Botão do topo: imprime as contagens pendentes e em andamento (respeita o filtro de categoria)
function estImprimirAbertas() {
  const passa = c => !_ctgFilCat || _ctgDados.cats[c.id]?.has(_ctgFilCat);
  const abertas = (_ctgDados?.contagens || []).filter(c => ['pendente', 'andamento'].includes(c.status) && passa(c));
  if (!abertas.length) return toast('Nenhuma contagem pendente ou em andamento. Crie em "Nova contagem" e depois imprima.', 'info');
  estImprimirContagens(abertas.map(c => c.id));
}
