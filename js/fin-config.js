/**
 * VTP — fin-config.js — Financeiro › Configurações
 * Contas · Categorias financeiras · Centros de custo · Formas de pagamento.
 * Fornecedores e funcionários NÃO ficam aqui: são os cadastros do app
 * (Configurações › Fornecedores e RH), regra de dados unificados.
 */

const _finCfg = { sec: 'contas', catTipo: 'despesa', busca: '' };

const _FIN_CFG_SECOES = [
  { id: 'contas',     icon: 'dollar-sign',   label: 'Contas' },
  { id: 'categorias', icon: 'git-branch',   label: 'Categorias financeiras' },
  { id: 'centros',    icon: 'sliders',      label: 'Centros de custo' },
  { id: 'formas',     icon: 'credit-card',  label: 'Formas de pagamento' },
];

function finCfgRender() {
  const body = document.getElementById('finBody');
  if (!body) return;
  const pode = _fin.cfg.pode?.configuracoes;
  body.innerHTML = `
    <div class="fin-cfg">
      <nav class="fin-cfg-nav">
        ${_FIN_CFG_SECOES.map(s => `<button class="d-btn d-btn-ghost d-btn-sm fin-cfg-item ${_finCfg.sec === s.id ? 'fin-ativo' : ''}"
            onclick="_finCfg.sec='${s.id}';finCfgRender()">${lc(s.icon, 15)} ${s.label}</button>`).join('')}
        <div class="fin-cfg-nota">Fornecedores e funcionários são os cadastros do app (Configurações › Fornecedores e RH).</div>
      </nav>
      <section class="fin-cfg-main" id="finCfgMain"></section>
    </div>`;
  const main = document.getElementById('finCfgMain');
  if (_finCfg.sec === 'contas') main.innerHTML = _finCfgContas(pode);
  else if (_finCfg.sec === 'categorias') main.innerHTML = _finCfgCategorias(pode);
  else if (_finCfg.sec === 'centros') main.innerHTML = _finCfgSimples('centros', pode);
  else main.innerHTML = _finCfgSimples('formas', pode);
}

async function _finCfgRecarregar() {
  await finCarregarConfig(true);
  finCfgRender();
}

// ── Contas ──────────────────────────────────────────────────
function _finCfgContas(pode) {
  const cs = _fin.cfg.contas || [];
  const tot = cs.filter(c => c.ativa).reduce((s, c) => s + Number(c.saldo || 0), 0);
  const tipo = t => (FIN_TIPOS_CONTA.find(x => x[0] === t) || [, t])[1];
  return `
    <div class="fin-cfg-topo">
      <div class="fin-cfg-tit">Contas</div>
      ${pode ? `<button class="d-btn d-btn-primary d-btn-sm" onclick="finContaForm()">${lc('plus', 14)} Nova conta</button>` : ''}
    </div>
    ${cs.length ? `<div class="fin-tabela-wrap"><table class="d-table fin-tabela">
      <thead><tr><th>Conta</th><th>Banco</th><th>Tipo</th><th>Status</th><th class="fin-r">Saldo</th><th></th></tr></thead>
      <tbody>${cs.map(c => `<tr class="${pode ? 'fin-clicavel' : ''}" ${pode ? `onclick="finContaForm('${c.id}')"` : ''}>
        <td><b>${finEsc(c.nome)}</b> ${c.padrao ? '<span class="d-badge d-badge-soft d-badge-primary d-badge-sm">Padrão</span>' : ''}</td>
        <td>${c.banco ? finEsc(c.banco) : '<span class="fin-mudo">Não informado</span>'}</td>
        <td><span class="d-badge d-badge-soft d-badge-sm">${tipo(c.tipo)}</span></td>
        <td>${c.ativa ? '<span class="d-badge d-badge-soft d-badge-success d-badge-sm">Ativa</span>' : '<span class="d-badge d-badge-soft d-badge-sm">Inativa</span>'}</td>
        <td class="fin-r ${Number(c.saldo) < 0 ? 'fin-neg' : 'fin-pos'}">${finMoeda(c.saldo, true)}</td>
        <td class="fin-r">${pode && !c.padrao ? `<button class="d-btn d-btn-ghost d-btn-xs" title="Excluir" onclick="event.stopPropagation();finCfgExcluir('fin_contas','${c.id}','${finEsc(c.nome)}')">${lc('trash-2', 14)}</button>` : ''}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="4" class="fin-r">Saldo total</td><td class="fin-r ${tot < 0 ? 'fin-neg' : 'fin-pos'}"><b>${finMoeda(tot, true)}</b></td><td></td></tr></tfoot>
    </table></div>`
    : `<div class="fin-vazio"><div class="fin-vazio-tit">Nenhuma conta cadastrada</div>
       <div class="fin-vazio-txt">Cadastre as contas do Cardápio Web (C6 Bank, Itaú, Mercado Pago, iFood Pago, CORA, Caixa, Cofre) com o mesmo nome, para a importação casar.</div></div>`}`;
}

function finContaForm(id) {
  const c = id ? (_fin.cfg.contas || []).find(x => x.id === id) : null;
  finModal('finContaModal', c ? 'Editar conta' : 'Nova conta', `
    <div class="fin-form-grid">
      <label class="fin-campo"><span>Tipo de conta *</span>
        <select class="d-select" id="fcTipo">${FIN_TIPOS_CONTA.map(([v, n]) => `<option value="${v}"${(c?.tipo || 'corrente') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="fin-campo"><span>Nome da conta *</span><input class="d-input" id="fcNome" value="${finEsc(c?.nome || '')}"></label>
      <label class="fin-campo"><span>Banco</span><input class="d-input" id="fcBanco" value="${finEsc(c?.banco || '')}"></label>
      <label class="fin-campo"><span>Data do saldo inicial *</span><input type="date" class="d-input" id="fcData" value="${c?.data_saldo_inicial || finHoje()}"></label>
      <label class="fin-campo"><span>Saldo inicial (R$)</span><input class="d-input fin-r" id="fcSaldo" inputmode="decimal" value="${finNumInput(c?.saldo_inicial || 0)}"></label>
      ${c ? `<label class="fin-campo"><span>Ajustar para o saldo atual de (R$)</span>
        <input class="d-input fin-r" id="fcAlvo" inputmode="decimal" placeholder="saldo de hoje no banco / no Cardápio Web">
        <small class="fin-mudo">Saldo hoje no app: ${finMoeda(c.saldo)}. Se preencher, o saldo inicial é recalculado para bater.</small></label>` : ''}
    </div>
    <div class="fin-toggles">
      <label class="fin-chk"><input type="checkbox" class="d-toggle d-toggle-sm" id="fcAtiva" ${c?.ativa === false ? '' : 'checked'}> Conta ativa</label>
      <label class="fin-chk"><input type="checkbox" class="d-toggle d-toggle-sm" id="fcPadrao" ${c?.padrao ? 'checked' : ''}> Conta padrão (vem selecionada nos lançamentos)</label>
    </div>`,
    `<button class="d-btn" onclick="finFecharModal('finContaModal')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,()=>_finContaSalvar('${id || ''}'))">Salvar</button>`, 560);
}

async function _finContaSalvar(id) {
  const v = k => document.getElementById(k)?.value;
  const dados = {
    id: id || null, tipo: v('fcTipo'), nome: v('fcNome'), banco: v('fcBanco'),
    data_saldo_inicial: v('fcData'), saldo_inicial: finNum(v('fcSaldo')),
    ativa: document.getElementById('fcAtiva').checked, padrao: document.getElementById('fcPadrao').checked,
  };
  const alvo = v('fcAlvo');
  if (alvo && alvo.trim()) dados.saldo_atual_alvo = finNum(alvo);
  await finRpc('fin_conta_salvar', { p_dados: dados });
  finFecharModal('finContaModal');
  toast('Conta salva');
  await _finCfgRecarregar();
}

// ── Categorias ──────────────────────────────────────────────
function _finCfgCategorias(pode) {
  const nDesp = finCats('despesa').length, nRec = finCats('receita').length;
  const busca = _finNorm(_finCfg.busca);
  const lista = finCatArvore(_finCfg.catTipo).filter(({ cat }) => !busca || _finNorm(cat.nome).includes(busca));
  return `
    <div class="fin-cfg-topo">
      <div class="d-tabs d-tabs-box d-tabs-sm">
        <button class="d-tab ${_finCfg.catTipo === 'despesa' ? 'd-tab-active' : ''}" onclick="_finCfg.catTipo='despesa';finCfgRender()">${nDesp} de despesas</button>
        <button class="d-tab ${_finCfg.catTipo === 'receita' ? 'd-tab-active' : ''}" onclick="_finCfg.catTipo='receita';finCfgRender()">${nRec} de receitas</button>
      </div>
      <input class="d-input d-input-sm fin-busca" placeholder="Pesquise pela categoria" value="${finEsc(_finCfg.busca)}"
        oninput="_finCfg.busca=this.value;clearTimeout(window._finBuscaT);window._finBuscaT=setTimeout(()=>{finCfgRender();const i=document.querySelector('.fin-busca');i&&(i.focus(),i.setSelectionRange(i.value.length,i.value.length))},250)">
      ${pode ? `<button class="d-btn d-btn-primary d-btn-sm" onclick="finCategoriaForm(null,'${_finCfg.catTipo}')">${lc('plus', 14)} Adicionar categoria</button>` : ''}
    </div>
    ${lista.length ? `<div class="fin-tabela-wrap"><table class="d-table fin-tabela fin-arvore">
      <tbody>${lista.map(({ cat, nivel }) => `<tr>
        <td><div class="fin-cat" style="padding-left:${(nivel - 1) * 22}px">
          ${nivel > 1 ? '<span class="fin-mudo">└</span>' : ''}
          <span class="fin-bolinha" style="background:${finCatCor(cat)}"></span>
          <span class="${nivel === 1 ? 'fin-b' : ''}">${finEsc(cat.nome)}</span>
          ${cat.cat_insumo ? `<span class="d-badge d-badge-soft d-badge-xs" title="Ligada à categoria de insumo">${finEsc(cat.cat_insumo)}</span>` : ''}
        </div></td>
        <td class="fin-w-auto">${cat.ativa ? '<span class="d-badge d-badge-soft d-badge-success d-badge-sm">Ativa</span>' : '<span class="d-badge d-badge-soft d-badge-sm">Inativa</span>'}</td>
        <td class="fin-r fin-w-auto">${pode ? `
          ${nivel < 3 ? `<button class="d-btn d-btn-ghost d-btn-xs" title="Criar subcategoria" onclick="finCategoriaForm(null,'${cat.tipo}','${cat.id}')">${lc('plus', 14)}</button>` : ''}
          <button class="d-btn d-btn-ghost d-btn-xs" title="Editar" onclick="finCategoriaForm('${cat.id}')">${lc('edit-2', 14)}</button>
          <button class="d-btn d-btn-ghost d-btn-xs" title="Excluir" onclick="finCfgExcluir('fin_categorias','${cat.id}','${finEsc(cat.nome)}')">${lc('trash-2', 14)}</button>` : ''}
        </td></tr>`).join('')}</tbody></table></div>`
    : `<div class="fin-vazio"><div class="fin-vazio-tit">${busca ? 'Nada encontrado' : 'Nenhuma categoria'}</div>
       ${busca ? '' : '<div class="fin-vazio-txt">A importação cria o plano de contas do Cardápio Web automaticamente (pelo código 3.01.03. → pai 3.01.).</div>'}</div>`}`;
}

function finCategoriaForm(id, tipo, parentId) {
  const c = id ? finCatPorId(id) : null;
  tipo = c?.tipo || tipo || 'despesa';
  const pai = c ? c.parent_id : (parentId || null);
  const cor = c?.cor || (pai ? null : FIN_CORES[0]);
  const catsInsumo = (typeof categoriasInsumo !== 'undefined' && Array.isArray(categoriasInsumo)) ? categoriasInsumo
    : (typeof catListar === 'function' ? catListar() : []);
  const nomesInsumo = catsInsumo.map(x => typeof x === 'string' ? x : (x.nome || x.name || x.id)).filter(Boolean);
  // não oferece a própria categoria nem descendentes como pai; pai precisa ter nível ≤ 2
  const proibidos = id ? new Set(finCatDescendentes(id)) : new Set();
  const opcoesPai = finCatArvore(tipo).filter(({ cat, nivel }) => nivel <= 2 && !proibidos.has(cat.id));
  finModal('finCatModal', `${c ? 'Editar' : 'Adicionar'} categoria de ${tipo}`, `
    <label class="fin-campo"><span>Nome da categoria *</span><input class="d-input" id="fkNome" value="${finEsc(c?.nome || '')}" placeholder="ex.: 3.01.03. Laticínios"></label>
    <label class="fin-chk fin-mt"><input type="checkbox" class="d-toggle d-toggle-sm" id="fkSub" ${pai ? 'checked' : ''}
       onchange="document.getElementById('fkPaiBox').hidden=!this.checked"> É uma subcategoria</label>
    <div id="fkPaiBox" ${pai ? '' : 'hidden'}>
      <label class="fin-campo"><span>Categoria pai</span><select class="d-select" id="fkPai">
        ${opcoesPai.map(({ cat, nivel }) => `<option value="${cat.id}"${cat.id === pai ? ' selected' : ''}>${' '.repeat(nivel - 1)}${finEsc(cat.nome)}</option>`).join('')}
      </select></label>
    </div>
    <div class="fin-campo"><span>Cor da categoria ${pai ? '<small class="fin-mudo">(vazia = cor do pai)</small>' : ''}</span>
      <div class="fin-cores" id="fkCores">
        ${pai ? `<button type="button" class="fin-cor fin-cor-nenhuma ${!cor ? 'fin-ativo' : ''}" data-cor="" title="Cor do pai" onclick="_finEscolherCor(this)">∅</button>` : ''}
        ${FIN_CORES.map(x => `<button type="button" class="fin-cor ${x === cor ? 'fin-ativo' : ''}" data-cor="${x}" style="background:${x}" onclick="_finEscolherCor(this)"></button>`).join('')}
      </div></div>
    ${tipo === 'despesa' && nomesInsumo.length ? `<label class="fin-campo"><span>Ligar à categoria de insumo (CMV)</span>
      <select class="d-select" id="fkInsumo"><option value="">Nenhuma</option>
        ${nomesInsumo.map(n => `<option${n === c?.cat_insumo ? ' selected' : ''}>${finEsc(n)}</option>`).join('')}</select>
      <small class="fin-mudo">Compras dessa categoria de insumo caem aqui automaticamente.</small></label>` : ''}
    <label class="fin-chk fin-mt"><input type="checkbox" class="d-toggle d-toggle-sm" id="fkAtiva" ${c?.ativa === false ? '' : 'checked'}>
      Categoria ativa <small class="fin-mudo">— apenas categorias ativas podem ser usadas nos lançamentos</small></label>`,
    `<button class="d-btn" onclick="finFecharModal('finCatModal')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,()=>_finCategoriaSalvar('${id || ''}','${tipo}'))">Salvar</button>`, 560);
}

function _finEscolherCor(btn) {
  document.querySelectorAll('#fkCores .fin-cor').forEach(b => b.classList.remove('fin-ativo'));
  btn.classList.add('fin-ativo');
}

async function _finCategoriaSalvar(id, tipo) {
  const sub = document.getElementById('fkSub').checked;
  await finRpc('fin_categoria_salvar', { p_dados: {
    id: id || null, tipo, nome: document.getElementById('fkNome').value,
    parent_id: sub ? document.getElementById('fkPai')?.value || null : null,
    cor: document.querySelector('#fkCores .fin-cor.fin-ativo')?.dataset.cor || null,
    cat_insumo: document.getElementById('fkInsumo')?.value || null,
    ativa: document.getElementById('fkAtiva').checked,
  } });
  finFecharModal('finCatModal');
  toast('Categoria salva');
  await _finCfgRecarregar();
}

// ── Centros de custo e formas de pagamento ──
function _finCfgSimples(tipo, pode) {
  const centros = tipo === 'centros';
  const lista = centros ? (_fin.cfg.centros || []) : (_fin.cfg.formas || []);
  const ativo = x => centros ? x.ativo : x.ativa;
  return `
    <div class="fin-cfg-topo">
      <div class="fin-cfg-tit">${centros ? 'Centros de custo' : 'Formas de pagamento do financeiro'}</div>
      ${pode ? `<button class="d-btn d-btn-primary d-btn-sm" onclick="finSimplesForm('${tipo}')">${lc('plus', 14)} ${centros ? 'Novo centro de custo' : 'Nova forma de pagamento'}</button>` : ''}
    </div>
    ${centros ? '' : '<p class="fin-mudo fin-mb">Usadas para registrar as entradas e saídas. As taxas e prazos das formas dos pedidos ficam em Vendas › Canais.</p>'}
    ${lista.length ? `<div class="fin-tabela-wrap"><table class="d-table fin-tabela">
      <thead><tr><th>Nome</th><th>Status</th><th></th></tr></thead>
      <tbody>${lista.map(x => `<tr class="${pode ? 'fin-clicavel' : ''}" ${pode ? `onclick="finSimplesForm('${tipo}','${x.id}')"` : ''}>
        <td>${finEsc(x.nome)}</td>
        <td>${ativo(x) ? '<span class="d-badge d-badge-soft d-badge-success d-badge-sm">Ativo</span>' : '<span class="d-badge d-badge-soft d-badge-sm">Inativo</span>'}</td>
        <td class="fin-r">${pode ? `<button class="d-btn d-btn-ghost d-btn-xs" title="Excluir" onclick="event.stopPropagation();finCfgExcluir('${centros ? 'fin_centros_custo' : 'fin_formas_pagamento'}','${x.id}','${finEsc(x.nome)}')">${lc('trash-2', 14)}</button>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`
    : `<div class="fin-vazio"><div class="fin-vazio-tit">Nenhum cadastro</div></div>`}`;
}

function finSimplesForm(tipo, id) {
  const centros = tipo === 'centros';
  const x = id ? (centros ? _fin.cfg.centros : _fin.cfg.formas).find(y => y.id === id) : null;
  const ativo = x ? (centros ? x.ativo : x.ativa) : true;
  finModal('finSimplesModal', `${x ? 'Editar' : 'Adicionar'} ${centros ? 'centro de custo' : 'forma de pagamento'}`, `
    <label class="fin-campo"><span>Nome *</span><input class="d-input" id="fsNome" value="${finEsc(x?.nome || '')}"></label>
    <label class="fin-chk fin-mt"><input type="checkbox" class="d-toggle d-toggle-sm" id="fsAtivo" ${ativo ? 'checked' : ''}> Ativo</label>`,
    `<button class="d-btn" onclick="finFecharModal('finSimplesModal')">Cancelar</button>
     <button class="d-btn d-btn-primary" onclick="finAcao(this,()=>_finSimplesSalvar('${tipo}','${id || ''}'))">Salvar</button>`, 460);
}

async function _finSimplesSalvar(tipo, id) {
  const centros = tipo === 'centros';
  const at = document.getElementById('fsAtivo').checked;
  await finRpc(centros ? 'fin_centro_salvar' : 'fin_forma_salvar', { p_dados: {
    id: id || null, nome: document.getElementById('fsNome').value, ...(centros ? { ativo: at } : { ativa: at }) } });
  finFecharModal('finSimplesModal');
  toast('Salvo');
  await _finCfgRecarregar();
}

function finCfgExcluir(tabela, id, nome) {
  vtpConfirm({
    title: 'Excluir cadastro', message: `Excluir "${nome}"? Se estiver em uso, o app pede para desativar em vez de excluir.`,
    confirmLabel: 'Excluir',
    onConfirm: async () => {
      try { await finRpc('fin_cadastro_excluir', { p_tabela: tabela, p_id: id }); toast('Excluído'); await _finCfgRecarregar(); }
      catch (e) { toast(finEsc(e.message), 'err'); }
    },
  });
}
