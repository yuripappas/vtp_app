/**
 * VTP Compras — Vai Ter Pizza!
 * atendimento.js — Módulo Omnichannel (inbox WhatsApp)
 *
 * Lê/escreve direto nas tabelas atd_* via Supabase (não passa pelo kv_store —
 * são tabelas relacionais de verdade, com Realtime). Envio de mensagem passa
 * pela Edge Function enviar-mensagem (ela fala com a Evolution API).
 */

let _atdSbClient = null;
function _atdGetSbClient() {
  if (!_atdSbClient) {
    if (typeof vtpSb === 'function') {
      _atdSbClient = vtpSb();
    } else if (window._vtpSb) {
      _atdSbClient = window._vtpSb;
    } else {
      throw new Error('vtpSb não disponível — config.js não carregou');
    }
  }
  return _atdSbClient;
}

// Garante sessão Supabase Auth ativa antes de chamar edge functions.
// Se não houver sessão, mostra toast e redireciona para login.
async function _atdGarantirSessao() {
  const sb = _atdGetSbClient();
  const { data } = await sb.auth.getSession();
  if (data?.session?.access_token) return true;
  toast('Sessão expirada. Faça login novamente.', 'err');
  setTimeout(() => { if (typeof showLogin === 'function') showLogin(); }, 1500);
  return false;
}

// Wrapper para fetch de edge functions: injeta o bearer atualizado e trata erros de auth.
async function _atdFetch(url, opts = {}) {
  // Tenta renovar a sessão antes de enviar (evita 401 por token expirado)
  const sb = _atdGetSbClient();
  let { data: sessData } = await sb.auth.getSession();
  if (!sessData?.session) {
    // Sem sessão local → tenta refresh
    const { data: refreshed } = await sb.auth.refreshSession();
    sessData = refreshed;
  }
  const token = sessData?.session?.access_token || VTP_SUPABASE_KEY;
  opts.headers = { ...(opts.headers || {}), Authorization: 'Bearer ' + token };
  const res = await fetch(url, opts);
  if (res.status === 401 || res.status === 403) {
    const json = await res.json().catch(() => ({}));
    const msg = json.erro || json.error || json.message || 'Sessão expirada';
    toast(msg + '. Faça login novamente.', 'err');
    setTimeout(() => { if (typeof showLogin === 'function') showLogin(); }, 1500);
    throw new Error(msg);
  }
  return res;
}

// Extrai mensagem de erro de qualquer formato de resposta JSON.
function _atdErroJson(json) {
  return json.erro || json.error || json.message || json.detalhe || JSON.stringify(json);
}

const _atdState = {
  conversas: [],
  conversaAtivaId: null,
  mensagens: [],
  canal: null,
  realtimeChannel: null,
  modoNotaInterna: false,
  respostasRapidas: [],
  todasTags: [],
  tagsConversaAtual: [],
  corrigirAtivoPorConversa: {},
  viewMode: 'ativos',        // 'ativos' | 'concluidos' | 'busca'
  filtroAtivo: 'chat',       // 'chat' | 'avaliacoes'
  buscaRapidaTermo: '',
  perfisCache: {},           // { [id]: nome } — nomes dos atendentes p/ label interno
  atendentesOnline: [],      // [{ id, nome, last_seen }] — presença em tempo real
  filtrosAvancados: {        // filtros persistentes da busca avançada
    canais: [],              // [] = todos | ['whatsapp'] | ['instagram'] | ambos
    de: '',
    ate: '',
    statusResposta: '',      // '' | 'nao_respondidas' | 'respondidas'
    avaliacao: 0,            // 0 = todas | 1..5 = estrelas mínimas
    ocultarEmojiStory: true, // F4: ocultar reações emoji de story por padrão
  },
  selecionadas: new Set(),   // F3: IDs de conversas selecionadas para ação em lote
  botGlobalAtivo: !!localStorage.getItem('atd_bot_global'), // F1: bot global persiste na sessão
};

// ══════════════════════════════════════════════════════════════
// RENDER PRINCIPAL
// ══════════════════════════════════════════════════════════════

// Página ativa do módulo omnichannel (controlada pelo submenu lateral)
let _atdPaginaAtiva = 'inbox';
window._atdGetPaginaAtiva = () => _atdPaginaAtiva;
window._atdSetPaginaAtiva = (v) => { _atdPaginaAtiva = v; };
window._vtpGetTab_omnichannel = () => _atdPaginaAtiva;
window._vtpSetTab_omnichannel = (v) => { _atdPaginaAtiva = v; };

function _atdInitIfoodWidget() {
  if (window._atdIfoodWidgetLoaded) return;
  window._atdIfoodWidgetLoaded = true;

  if (!document.querySelector('script[src*="widgets.ifood.com.br"]')) {
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://widgets.ifood.com.br/widget.js';
    s.onload = () => {
      window.iFoodWidget?.init({
        widgetId: '017265b4-d996-4271-ad33-cbe928ac4f70',
        merchantIds: ['b4ea9cad-91d4-435c-9d1c-738353d19586'],
        authCode: 'HRTP-PJJH',
      });
    };
    document.body.appendChild(s);
  } else if (window.iFoodWidget) {
    window.iFoodWidget.init({
      widgetId: '017265b4-d996-4271-ad33-cbe928ac4f70',
      merchantIds: ['b4ea9cad-91d4-435c-9d1c-738353d19586'],
      authCode: 'HRTP-PJJH',
    });
  }
}

function renderOmnichannel() {
  // Injeta os estilos uma única vez
  if (!document.getElementById('atd-styles')) {
    const s = document.createElement('style');
    s.id = 'atd-styles';
    s.textContent = `
      .atd-canal-tab {
        border:1px solid var(--border); background:var(--bg-elevated); color:var(--fg-muted);
        font-size:var(--text-xs); font-weight:700; padding:5px 12px; border-radius:999px; cursor:pointer;
        display:flex; align-items:center; gap:5px;
      }
      .atd-canal-tab.active { background:var(--purple); color:#fff; border-color:var(--purple); }
      .atd-canal-tab .atd-tab-badge {
        background:rgba(255,255,255,.25); color:#fff; font-size:10px; font-weight:800;
        min-width:17px; height:17px; border-radius:999px; display:flex; align-items:center; justify-content:center; padding:0 4px;
      }
      .atd-canal-tab:not(.active) .atd-tab-badge { background:#E1306C; color:#fff; }
      .atd-resp-tab {
        border:none; background:transparent; color:var(--fg-muted);
        font-size:var(--text-sm); font-weight:600; padding:7px 14px 9px; border-radius:0; cursor:pointer;
        display:inline-flex; align-items:center; gap:5px;
        border-bottom:2px solid transparent; margin-bottom:-1px; transition:color .15s,border-color .15s;
      }
      .atd-resp-tab:hover { color:var(--text); }
      .atd-resp-tab-active { color:var(--purple) !important; border-bottom-color:var(--purple) !important; }
      .atd-resp-tabs { border-bottom:1px solid var(--border); margin-bottom:20px; }
      .conv-item { display:flex; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid var(--border); cursor:pointer; transition:background .15s; position:relative; border-left:3px solid transparent; }
      .conv-item:hover { background:var(--bg-hover); }
      .conv-item.active { background:#ede8ff; border-left-color:var(--purple); }
      .conv-item.active .conv-nome { color:var(--purple) !important; font-weight:800 !important; }
      .conv-item[data-canal="whatsapp"] { --canal-cor: #25D366; }
      .conv-item[data-canal="instagram"] { --canal-cor: #E1306C; }
      .conv-item:not(.active) { border-left-color: var(--canal-cor, transparent); }
      .conv-avatar { width:40px; height:40px; border-radius:50%; flex-shrink:0; object-fit:cover; }
      .conv-avatar-inicial { width:40px; height:40px; border-radius:50%; background:var(--purple); color:#fff; display:flex; align-items:center; justify-content:center; font-weight:700; font-size:15px; flex-shrink:0; }
      .conv-nao-lidas { background:#E1306C; color:#fff; font-size:10px; font-weight:800; min-width:18px; height:18px; border-radius:999px; display:flex; align-items:center; justify-content:center; padding:0 4px; flex-shrink:0; }
      /* F3: hover mostra checkbox, selected destaca item */
      .conv-item:hover .conv-cb-wrap { opacity:1 !important; }
      .conv-item:hover .conv-avatar-img { opacity:0 !important; pointer-events:none !important; }
      .conv-item:hover .conv-canal-badge { opacity:0 !important; }
      .conv-item.conv-selected { background:var(--purple-xlight) !important; }
      .conv-item.conv-selected .conv-canal-badge { opacity:0 !important; }
      /* Quando há seleção ativa, TODOS os checkboxes ficam visíveis */
      .atd-lista-selecionando .conv-cb-wrap { opacity:1 !important; }
      .atd-lista-selecionando .conv-avatar-img { opacity:0 !important; pointer-events:none !important; }
      .atd-lista-selecionando .conv-canal-badge { opacity:0 !important; }
      .msg-bubble { padding:9px 13px; border-radius:var(--r12); max-width:75%; word-break:break-word; font-size:var(--text-sm); line-height:1.5; }
      .msg-bubble.cliente { background:var(--surface2); align-self:flex-start; border-radius:2px var(--r12) var(--r12) var(--r12); }
      .msg-bubble.atendente { background:var(--purple); color:#fff; align-self:flex-end; border-radius:var(--r12) 2px var(--r12) var(--r12); }
      .msg-bubble.interna { background:var(--warning-bg); border:1px dashed var(--warning-border); align-self:stretch; font-size:var(--text-xs); }
      .chat-date-sep { align-self:center; background:var(--surface2); color:var(--fg-subtle); font-size:var(--text-xs); font-weight:600; padding:3px 10px; border-radius:var(--r12); margin:4px 0; pointer-events:none; user-select:none; }
      .atd-skeleton-page { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; min-height:340px; color:var(--fg-subtle); text-align:center; }
      .atd-skeleton-page h3 { font-size:var(--text-base); font-weight:700; color:var(--text); margin:0; }
      .atd-skeleton-page p { font-size:var(--text-sm); color:var(--fg-muted); margin:0; max-width:380px; line-height:1.6; }
      /* F2: animações de alerta humano — 3 níveis de urgência */
      @keyframes atd-pulse-yellow {
        0%,100% { box-shadow:0 0 0 0 rgba(245,168,0,.5); }
        50%      { box-shadow:0 0 0 7px rgba(245,168,0,0); }
      }
      @keyframes atd-pulse-red {
        0%,100% { box-shadow:0 0 0 0 rgba(220,38,38,.6); }
        50%      { box-shadow:0 0 0 9px rgba(220,38,38,0); }
      }
      @keyframes atd-shake {
        0%,100% { transform:translateX(0); }
        20%      { transform:translateX(-3px); }
        40%      { transform:translateX(3px); }
        60%      { transform:translateX(-3px); }
        80%      { transform:translateX(3px); }
      }
      .atd-alerta-1 { border-left:3px solid var(--yellow) !important; animation:atd-pulse-yellow 2s infinite; }
      .atd-alerta-2 { border-left:3px solid var(--red) !important; background:var(--red-light) !important; animation:atd-pulse-red 1s infinite; }
      .atd-alerta-3 { border-left:3px solid var(--red) !important; background:#fecaca !important; animation:atd-pulse-red .6s infinite, atd-shake 1.2s infinite; }
      /* F1: bot ativo — ícone ⚡ na lista */
      .atd-bot-badge { display:inline-flex;align-items:center;gap:2px;font-size:9px;font-weight:700;color:var(--success-fg);background:#dcfce7;padding:1px 5px;border-radius:999px;flex-shrink:0; }
      /* Rodapé de presença — atendentes online */
      .atd-presenca-footer { flex-shrink:0;height:38px;border-top:1px solid var(--border);background:var(--bg-subtle);display:flex;align-items:center;gap:6px;padding:0 10px;overflow:hidden; }
      .atd-presenca-avatar { position:relative;width:24px;height:24px;flex-shrink:0; }
      .atd-presenca-avatar img, .atd-presenca-avatar-ini { width:24px;height:24px;border-radius:50%;font-size:10px;font-weight:700;color:#fff;display:flex;align-items:center;justify-content:center;object-fit:cover; }
      .atd-presenca-avatar .atd-online-dot { position:absolute;bottom:-1px;right:-1px;width:8px;height:8px;background:var(--green);border-radius:50%;border:1.5px solid var(--bg-subtle); }
      .atd-presenca-avatar.eu .atd-presenca-avatar-ini { outline:2px solid var(--purple);outline-offset:1px; }
      #atdPresencaTooltip { position:fixed;background:#222;color:#fff;font-size:10px;font-weight:600;white-space:nowrap;padding:3px 8px;border-radius:4px;pointer-events:none;z-index:9999;display:none; }
      #atdPresencaTooltip::after { content:'';position:absolute;top:100%;left:50%;transform:translateX(-50%);border:4px solid transparent;border-top-color:#222; }
      /* Badge aguardando atendimento (cliente esperando) */
      .atd-badge-aguard { display:inline-flex;align-items:center;gap:3px;font-size:9px;font-weight:700;color:var(--warning-fg);background:var(--warning-bg);padding:1px 6px;border-radius:999px;white-space:nowrap;flex-shrink:0; }
      @keyframes atd-pulse-aguard { 0%,100%{opacity:1}50%{opacity:.5} }
      .atd-badge-aguard.atrasado { color:var(--danger-fg);background:var(--danger-bg);animation:atd-pulse-aguard 1.2s infinite; }
      @media (max-width:900px) { .atd-panel { display:none !important; } }
    `;
    document.head.appendChild(s);
  }

  // Inicializa widget iFood (botão flutuante) uma única vez por sessão
  _atdInitIfoodWidget();

  // Marca o sub-item correto no painel lateral e renderiza a página
  _setSubPanelActive(_atdPaginaAtiva);

  const omniItem = (typeof _OMNI_SUBMENU_ITEMS !== 'undefined' && _OMNI_SUBMENU_ITEMS.find(i => i.id === _atdPaginaAtiva)) || { label: 'Omnichannel' };
  _setPageTitle(omniItem.label);

  const page = document.getElementById('page-omnichannel');
  page.innerHTML = '';

  switch (_atdPaginaAtiva) {
    case 'inbox':              _atdRenderInbox(); break;
    case 'respostas':          _atdRenderRespostas(); break;
    case 'avaliacoes-ifood':   _atdRenderAvaliacoesIfood(); break;
    case 'estatisticas':       _atdRenderEstatisticas(); break;
    case 'integracoes':        _atdRenderIntegracoes(); break;
    case 'configuracoes':      _atdRenderConfiguracoes(); break;
    default:                   _atdRenderInbox();
  }
}

function _atdRenderInbox() {
  document.getElementById('page-omnichannel').innerHTML = `
    <div class="atd-layout" style="display:flex;height:calc(100vh - 104px);background:var(--bg-elevated);border-radius:var(--radius-box);overflow:hidden;border:1px solid var(--border)">

      <!-- COLUNA A — lista de conversas -->
      <div class="atd-sidebar" style="width:300px;flex-shrink:0;border-right:1px solid var(--border);display:flex;flex-direction:column;background:var(--surface2)">
        <div style="padding:12px 14px;border-bottom:1px solid var(--border)">

          <!-- F1: Toggle Bot Global -->
          <div id="atdBotGlobalBar" onclick="_atdToggleBotGlobal()"
            style="cursor:pointer;border-radius:var(--radius-field);padding:8px 10px;margin-bottom:10px;display:flex;align-items:center;gap:8px;transition:background .2s;border:1px solid;
              ${_atdState.botGlobalAtivo
                ? 'background:#dcfce7;border-color:#86efac;'
                : 'background:var(--bg-hover);border-color:var(--border);'}">
            <span style="flex-shrink:0;color:${_atdState.botGlobalAtivo ? 'var(--green)' : 'var(--fg-muted)'}">
              ${lc('cpu', 16, 'currentColor')}
            </span>
            <div style="flex:1;min-width:0">
              <div style="font-size:var(--text-xs);font-weight:800;color:${_atdState.botGlobalAtivo ? '#166534' : 'var(--text)'}">
                ${_atdState.botGlobalAtivo ? 'Respostas automáticas ativas' : 'Ativar respostas automáticas'}
              </div>
              ${_atdState.botGlobalAtivo ? `<div style="font-size:var(--text-2xs);color:#15803d">Clique para desativar</div>` : ''}
            </div>
            <div style="width:32px;height:18px;border-radius:var(--radius-selector);position:relative;flex-shrink:0;transition:background .2s;
              background:${_atdState.botGlobalAtivo ? 'var(--green)' : 'var(--border)'}">
              <div style="position:absolute;top:2px;width:14px;height:14px;border-radius:50%;background:var(--bg-elevated);box-shadow:var(--shadow-sm);transition:left .2s;
                left:${_atdState.botGlobalAtivo ? '16px' : '2px'}"></div>
            </div>
          </div>

          <!-- Tabs Chat / Avaliações -->
          <div id="atdCanalTabs" style="display:flex;gap:6px;margin-bottom:10px">
            <button class="atd-canal-tab active" data-canal="chat" onclick="_atdAplicarFiltro('chat')" style="flex:1;justify-content:center">
              Chat <span class="atd-tab-badge" id="atdBadgeChat" style="display:none"></span>
            </button>
            <button class="atd-canal-tab" data-canal="avaliacoes" onclick="_atdAplicarFiltro('avaliacoes')" style="flex:1;justify-content:center">
              Avaliações <span class="atd-tab-badge" id="atdBadgeAvaliacoes" style="display:none"></span>
            </button>
          </div>

          <!-- Busca rápida de conversas -->
          <div style="position:relative;margin-bottom:8px">
            <span style="position:absolute;left:9px;top:50%;transform:translateY(-50%);pointer-events:none">
              ${lc('search', 13, 'var(--fg-subtle)')}
            </span>
            <input id="atdBuscaRapida" type="text" placeholder="Buscar conversas..."
              style="width:100%;padding:7px 10px 7px 30px;border:1px solid var(--border);border-radius:var(--radius-field);font-size:var(--text-xs);background:var(--bg);color:var(--text);outline:none;box-sizing:border-box"
              oninput="_atdBuscaRapidaFiltrar(this.value)" />
            <button id="atdBuscaAvancadaBtn" onclick="_atdAbrirBuscaAvancada()"
              style="position:absolute;right:6px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;padding:2px;display:flex;align-items:center;color:var(--fg-subtle)"
              title="Busca avançada">
              ${lc('sliders', 13, 'var(--fg-subtle)')}
            </button>
          </div>

          <!-- Ativos / Concluídos / Buscar pedidos -->
          <div style="display:flex;gap:5px">
            <button id="atdTabAtivos" class="atd-canal-tab active" onclick="_atdSetViewMode('ativos')"
              style="flex:1;justify-content:center;font-size:var(--text-2xs);padding:4px 8px">Ativos</button>
            <button id="atdTabConcluidos" class="atd-canal-tab" onclick="_atdSetViewMode('concluidos')"
              style="flex:1;justify-content:center;font-size:var(--text-2xs);padding:4px 8px">Concluídos</button>
            <button class="btn d-btn btn-warm d-btn-secondary" onclick="_atdAbrirBuscaPedido()"
              style="font-size:var(--text-2xs);padding:4px 8px;white-space:nowrap">
              ${lc('message-circle', 12, 'var(--text)')} Iniciar Conversa
            </button>
          </div>
        </div>

        <!-- F3: Barra de seleção em massa (aparece quando há itens selecionados) -->
        <div id="atdBulkBar" style="display:none;padding:8px 12px;background:var(--purple);color:var(--fg-on-brand);align-items:center;gap:8px;font-size:var(--text-xs)">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;flex-shrink:0">
            <input type="checkbox" id="atdCheckAll" onchange="_atdToggleSelecionarTodos(this.checked)"
              style="accent-color:#fff;width:15px;height:15px;cursor:pointer">
            <span id="atdBulkCount" style="font-weight:700"></span>
          </label>
          <div style="flex:1"></div>
          <button onclick="_atdConcluirSelecionadas()" class="btn d-btn btn-xs d-btn-xs"
            style="background:rgba(255,255,255,.2);color:var(--fg-on-brand);border:1px solid rgba(255,255,255,.4);font-size:var(--text-2xs);padding:4px 10px;white-space:nowrap">
            ${lc('check-circle', 11, '#fff')} Concluir
          </button>
          <button onclick="_atdLimparSelecao()" style="background:none;border:none;cursor:pointer;padding:2px;color:rgba(255,255,255,.7)">
            ${lc('x', 14, 'currentColor')}
          </button>
        </div>

        <div id="atdListaConversas" style="flex:1;overflow-y:auto"></div>
        <div id="atdPresencaFooter" class="atd-presenca-footer"></div>
      </div>

      <!-- COLUNA B — conversa ativa -->
      <div class="atd-chat" style="flex:1;display:flex;flex-direction:column;min-width:0">
        <div id="atdChatVazio" style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--fg-subtle)">
          ${lc('message-circle', 40, 'var(--fg-subtle)')}
          <div style="font-size:var(--text-sm)">Selecione uma conversa</div>
        </div>
        <div id="atdChatAtivo" style="display:none;flex:1;flex-direction:column;min-height:0"></div>
      </div>

      <!-- COLUNA C — painel do contato -->
      <div class="atd-panel" id="atdPainelContato" style="width:300px;flex-shrink:0;border-left:1px solid var(--border);overflow-y:auto;display:none"></div>
    </div>
  `;

  _atdCarregarConversas();
  _atdAssinarRealtime();
  _atdCarregarRespostasRapidas();
  _atdCarregarTodasTags();
  _atdIniciarTimerAlerta();
  _atdCarregarPerfis();
  _atdIniciarPresenca();
}

// Atualiza timers e alertas a cada 30s
let _atdAlertaTimerId = null;
function _atdIniciarTimerAlerta() {
  if (_atdAlertaTimerId) clearInterval(_atdAlertaTimerId);
  _atdAlertaTimerId = setInterval(() => {
    const temTimer = _atdState.conversas.some(c =>
      c.precisa_humano ||
      (c.ultima_msg_cliente_em && c.ultima_msg_cliente_em > (c.ultima_msg_atendente_em || ''))
    );
    if (temTimer) _atdRenderLista();
  }, 30000);
}

// ── Presença: carrega perfis e atualiza last_seen ──────────────────────────

async function _atdCarregarPerfis() {
  // Carrega nomes dos usuários VTP do kv_store para o cache
  const sb = _atdGetSbClient();
  const { data } = await sb.from('kv_store').select('value').eq('key', 'vtp_users').single();
  if (data?.value && Array.isArray(data.value)) {
    data.value.forEach(u => { if (u.id) _atdState.perfisCache[u.id] = u.name || u.nome || u.id; });
  }
}

let _atdHeartbeatId = null;
async function _atdIniciarPresenca() {
  const sb = _atdGetSbClient();
  const user = getCurrentUser();
  if (!user?.id) return;

  const _heartbeat = async () => {
    await sb.from('atd_presenca').upsert({
      user_id: String(user.id),
      nome: user.name || user.nome || 'Atendente',
      role: user.role || 'atendente',
      last_seen: new Date().toISOString()
    }, { onConflict: 'user_id' });
    _atdCarregarAtendentesOnline();
  };
  _heartbeat();
  if (_atdHeartbeatId) clearInterval(_atdHeartbeatId);
  _atdHeartbeatId = setInterval(_heartbeat, 30000);
}

async function _atdCarregarAtendentesOnline() {
  const sb = _atdGetSbClient();
  const limiar = new Date(Date.now() - 90000).toISOString();
  const { data } = await sb.from('atd_presenca')
    .select('user_id, nome, role')
    .gte('last_seen', limiar)
    .order('nome');
  _atdState.atendentesOnline = (data || []).map(p => ({ id: p.user_id, nome: p.nome, role: p.role }));
  _atdRenderPresencaFooter();
}

function _atdShowPresencaTip(e, nome) {
  let tip = document.getElementById('atdPresencaTooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'atdPresencaTooltip';
    document.body.appendChild(tip);
  }
  tip.textContent = nome;
  tip.style.display = 'block';
  const r = e.currentTarget.getBoundingClientRect();
  tip.style.left = (r.left + r.width / 2 - tip.offsetWidth / 2) + 'px';
  tip.style.top  = (r.top - tip.offsetHeight - 6) + 'px';
}
function _atdHidePresencaTip() {
  const tip = document.getElementById('atdPresencaTooltip');
  if (tip) tip.style.display = 'none';
}

function _atdRenderPresencaFooter() {
  const el = document.getElementById('atdPresencaFooter');
  if (!el) return;
  const user = getCurrentUser();
  const online = _atdState.atendentesOnline;
  if (!online.length) { el.innerHTML = ''; return; }

  const visíveis = online.slice(0, 6);
  const extra = online.length - visíveis.length;

  const avatares = visíveis.map(p => {
    const isEu = p.id === user?.id;
    const ini = (p.nome || '?').charAt(0).toUpperCase();
    // Cor derivada do nome (hash simples → tom de cor)
    let hash = 0;
    for (let i = 0; i < (p.nome || '').length; i++) hash = (p.nome.charCodeAt(i) + ((hash << 5) - hash));
    const hue = Math.abs(hash) % 360;
    const bg = isEu ? 'var(--purple)' : `hsl(${hue},55%,45%)`;
    const label = p.nome + (isEu ? ' (você)' : '');
    return `<div class="atd-presenca-avatar${isEu ? ' eu' : ''}"
      onmouseenter="_atdShowPresencaTip(event,'${label.replace(/'/g,'&#39;')}')"
      onmouseleave="_atdHidePresencaTip()">
      <div class="atd-presenca-avatar-ini" style="background:${bg}">${ini}</div>
      <div class="atd-online-dot"></div>
    </div>`;
  }).join('');

  const extraHtml = extra > 0
    ? `<span style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:700">+${extra}</span>`
    : '';

  el.innerHTML = `
    <span style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:700;margin-right:2px">Online</span>
    ${avatares}${extraHtml}`;
}

async function _atdCarregarRespostasRapidas() {
  const sb = _atdGetSbClient();
  const { data } = await sb.from('atd_respostas_rapidas').select('*').eq('ativo', true).order('atalho');
  _atdState.respostasRapidas = data || [];
}

async function _atdCarregarTodasTags() {
  const sb = _atdGetSbClient();
  const { data } = await sb.from('atd_tags').select('*').eq('ativo', true).order('categoria, nome');
  _atdState.todasTags = data || [];
}

// ══════════════════════════════════════════════════════════════
// LISTA DE CONVERSAS
// ══════════════════════════════════════════════════════════════

async function _atdCarregarConversas() {
  const sb = _atdGetSbClient();
  const viewMode = _atdState.viewMode || 'ativos';
  const statusFiltro = viewMode === 'concluidos'
    ? ['concluida', 'expirada']
    : ['aberta', 'em_atendimento', 'aguardando_cliente'];

  const { data, error } = await sb
    .from('atd_conversas')
    .select('id, status, atendente_id, canal_tipo, pedido_data, atualizado_em, mensagens_nao_lidas, ultima_mensagem, ultima_msg_atendente_em, ultima_msg_cliente_em, concluida_em, bot_ativo, precisa_humano, humano_solicitado_em, atd_contatos(nome, telefone, instagram_id, avatar_url, ig_followers, ig_following, ig_posts)')
    .in('status', statusFiltro)
    .order('atualizado_em', { ascending: false })
    .limit(viewMode === 'concluidos' ? 200 : 500);

  if (error) { console.error('[atendimento] erro ao carregar conversas', error); return; }
  _atdState.conversas = data || [];
  _atdRenderLista();
}

function _atdMudarParaAtivos(conversaId) {
  // Muda aba para Ativos sem fechar o chat atual (conversa acabou de reabrir)
  _atdState.viewMode = 'ativos';
  _atdState.buscaRapidaTermo = '';
  const inp = document.getElementById('atdBuscaRapida');
  if (inp) inp.value = '';
  document.getElementById('atdTabAtivos')?.classList.add('active');
  document.getElementById('atdTabConcluidos')?.classList.remove('active');
  // Mantém conversaAtivaId para não fechar o chat
  if (conversaId) _atdState.conversaAtivaId = conversaId;
  // Recarrega lista já filtrada por Ativos
  _atdCarregarConversas();
}

function _atdSetViewMode(mode) {
  _atdState.viewMode = mode;
  _atdState.buscaRapidaTermo = '';
  const inp = document.getElementById('atdBuscaRapida');
  if (inp) inp.value = '';
  document.getElementById('atdTabAtivos')?.classList.toggle('active', mode === 'ativos');
  document.getElementById('atdTabConcluidos')?.classList.toggle('active', mode === 'concluidos');
  // Limpa conversa ativa ao entrar em histórico
  if (mode === 'concluidos') {
    _atdState.conversaAtivaId = null;
    const vazio = document.getElementById('atdChatVazio');
    const ativo = document.getElementById('atdChatAtivo');
    const painel = document.getElementById('atdPainelContato');
    if (vazio) vazio.style.display = 'flex';
    if (ativo) ativo.style.display = 'none';
    if (painel) painel.style.display = 'none';
  }
  _atdCarregarConversas();
}

function _atdBuscaRapidaFiltrar(termo) {
  _atdState.buscaRapidaTermo = (termo || '').toLowerCase().trim();
  _atdRenderLista();
}

function _atdAbrirBuscaAvancada() {
  if (document.getElementById('atdBuscaAvancadaOverlay')) {
    document.getElementById('atdBuscaAvancadaOverlay').remove();
    return;
  }
  const f = _atdState.filtrosAvancados;
  const chkWpp = f.canais.includes('whatsapp') ? 'checked' : '';
  const chkIg  = f.canais.includes('instagram') ? 'checked' : '';
  const selSt  = (v) => f.statusResposta === v ? 'selected' : '';
  const starHtml = (n) => [1,2,3,4,5].map(i =>
    `<span onclick="_atdFiltroEstrela(${n===i?0:i})" style="cursor:pointer;font-size:var(--text-2xl);color:${i<=(f.avaliacao||0)?'#F5A800':'var(--border)'}">★</span>`
  ).join('');

  const overlay = document.createElement('div');
  overlay.id = 'atdBuscaAvancadaOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px';
  overlay.innerHTML = `
    <div onclick="event.stopPropagation()" style="background:var(--bg-elevated);border-radius:var(--radius-box);width:100%;max-width:480px;max-height:90vh;display:flex;flex-direction:column;box-shadow:var(--shadow-popover);overflow:hidden">
      <div style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
        <div style="font-weight:800;font-size:var(--text-sm);display:flex;align-items:center;gap:8px">
          ${lc('sliders', 15, 'var(--purple)')} Filtrar conversas
        </div>
        <button onclick="document.getElementById('atdBuscaAvancadaOverlay').remove()" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:4px;display:flex;align-items:center">
          ${lc('x', 16, 'currentColor')}
        </button>
      </div>
      <div style="flex:1;overflow-y:auto;padding:20px">

        <!-- Canal -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Canal</div>
          <div style="display:flex;gap:8px">
            <label style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm);cursor:pointer;flex:1;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field)">
              <input type="checkbox" id="atdFiltroWpp" ${chkWpp} style="accent-color:#25D366">
              <span style="font-weight:600;color:#25D366">WhatsApp</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm);cursor:pointer;flex:1;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field)">
              <input type="checkbox" id="atdFiltroIg" ${chkIg} style="accent-color:#E1306C">
              <span style="font-weight:600;color:#E1306C">Instagram</span>
            </label>
          </div>
        </div>

        <!-- Período -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Período</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div>
              <label style="font-size:var(--text-2xs);color:var(--fg-muted);display:block;margin-bottom:3px">De</label>
              <input id="atdBuscaDataInicio" class="inp d-input" type="date" value="${f.de}" style="font-size:var(--text-xs)">
            </div>
            <div>
              <label style="font-size:var(--text-2xs);color:var(--fg-muted);display:block;margin-bottom:3px">Até</label>
              <input id="atdBuscaDataFim" class="inp d-input" type="date" value="${f.ate}" style="font-size:var(--text-xs)">
            </div>
          </div>
        </div>

        <!-- Status de resposta -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Status de resposta</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <label style="display:flex;align-items:center;gap:8px;font-size:var(--text-sm);cursor:pointer;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field)">
              <input type="radio" name="atdStatusResp" value="" ${selSt('')} onchange="_atdState.filtrosAvancados.statusResposta=this.value" style="accent-color:var(--purple)">
              Todas as conversas
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:var(--text-sm);cursor:pointer;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field)">
              <input type="radio" name="atdStatusResp" value="nao_respondidas" ${selSt('nao_respondidas')} onchange="_atdState.filtrosAvancados.statusResposta=this.value" style="accent-color:var(--purple)">
              <span>Não respondidas <span style="font-size:var(--text-2xs);color:var(--fg-subtle)">(cliente esperando equipe)</span></span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:var(--text-sm);cursor:pointer;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field)">
              <input type="radio" name="atdStatusResp" value="respondidas" ${selSt('respondidas')} onchange="_atdState.filtrosAvancados.statusResposta=this.value" style="accent-color:var(--purple)">
              <span>Respondidas <span style="font-size:var(--text-2xs);color:var(--fg-subtle)">(equipe respondeu por último)</span></span>
            </label>
          </div>
        </div>

        <!-- Avaliação -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:6px">Avaliação mínima</div>
          <div style="display:flex;align-items:center;gap:4px">
            ${starHtml(f.avaliacao||0)}
            ${f.avaliacao ? `<span style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-left:6px">${f.avaliacao}★ ou mais</span>` : '<span style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-left:6px">Todas</span>'}
          </div>
          <div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:4px">Clique numa estrela para filtrar · clique novamente para remover</div>
        </div>

        <!-- F4: Toggle emoji stories -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Instagram</div>
          <label style="display:flex;align-items:center;gap:10px;font-size:var(--text-sm);cursor:pointer;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-field)">
            <input type="checkbox" id="atdFiltroEmojiStory" ${_atdState.filtrosAvancados.ocultarEmojiStory !== false ? 'checked' : ''}
              onchange="_atdState.filtrosAvancados.ocultarEmojiStory=this.checked"
              style="accent-color:var(--purple);width:16px;height:16px;cursor:pointer">
            <div>
              <div style="font-weight:600">Ocultar reações de story (emojis)</div>
              <div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:1px">Esconde comentários com apenas emojis (ex: "🔥", "❤️")</div>
            </div>
          </label>
        </div>

        <!-- Busca por nome / pedido -->
        <div style="margin-bottom:18px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Nome ou telefone</div>
          <input id="atdBuscaNome" class="inp d-input" type="text" placeholder="Camila Oliveira ou 11999..." style="font-size:var(--text-sm)">
        </div>
        <div style="margin-bottom:8px">
          <div style="font-size:var(--text-xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">Número do pedido</div>
          <input id="atdBuscaPedidoNum" class="inp d-input" type="text" placeholder="Ex: 1042" style="font-size:var(--text-sm)">
        </div>

      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--border);display:flex;gap:8px;flex-shrink:0">
        <button class="btn d-btn btn-ghost d-btn-ghost" style="flex:1" onclick="_atdLimparFiltrosAvancados()">Limpar</button>
        <button class="btn d-btn btn-primary d-btn-primary" style="flex:1" onclick="_atdExecutarBuscaAvancada()">
          ${lc('search', 13, '#fff')} Aplicar
        </button>
      </div>
    </div>`;
  overlay.addEventListener('click', () => overlay.remove());

  // Fecha com ESC
  const _atdFiltroEscHandler = (e) => {
    if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _atdFiltroEscHandler); }
  };
  document.addEventListener('keydown', _atdFiltroEscHandler);

  document.body.appendChild(overlay);
}

function _atdFiltroEstrela(n) {
  _atdState.filtrosAvancados.avaliacao = n;
  // Re-render apenas as estrelas no drawer aberto
  const drawer = document.getElementById('atdBuscaAvancadaOverlay');
  if (drawer) { _atdAbrirBuscaAvancada(); _atdAbrirBuscaAvancada(); } // fecha e reabre para atualizar
}

function _atdLimparFiltrosAvancados() {
  _atdState.filtrosAvancados = { canais: [], de: '', ate: '', statusResposta: '', avaliacao: 0, ocultarEmojiStory: true };
  document.getElementById('atdBuscaAvancadaOverlay')?.remove();
  _atdState.viewMode = 'ativos';
  _atdCarregarConversas();
  _atdAtualizarBotaoFiltro();
}

function _atdAtualizarBotaoFiltro() {
  const btn = document.getElementById('atdBuscaAvancadaBtn');
  if (!btn) return;
  const f = _atdState.filtrosAvancados;
  const count = (f.canais.length > 0 ? 1 : 0) + (f.de || f.ate ? 1 : 0) + (f.statusResposta ? 1 : 0) + (f.avaliacao > 0 ? 1 : 0);
  if (count > 0) {
    btn.style.color = 'var(--purple)';
    btn.title = `${count} filtro(s) ativo(s)`;
    btn.innerHTML = lc('sliders', 13, 'var(--purple)') + `<span style="background:var(--purple);color:var(--fg-on-brand);font-size:var(--text-2xs);border-radius:var(--radius-selector);padding:0 4px;min-width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;margin-left:2px">${count}</span>`;
  } else {
    btn.style.color = '';
    btn.title = 'Busca avançada';
    btn.innerHTML = lc('sliders', 13, 'var(--fg-subtle)');
  }
}

async function _atdExecutarBuscaAvancada() {
  const nome   = document.getElementById('atdBuscaNome')?.value.trim() || '';
  const di     = document.getElementById('atdBuscaDataInicio')?.value || '';
  const df     = document.getElementById('atdBuscaDataFim')?.value || '';
  const pedido = document.getElementById('atdBuscaPedidoNum')?.value.trim() || '';
  const wpp        = document.getElementById('atdFiltroWpp')?.checked || false;
  const ig         = document.getElementById('atdFiltroIg')?.checked || false;
  const statusResp = _atdState.filtrosAvancados.statusResposta || '';
  const avaliacao  = _atdState.filtrosAvancados.avaliacao || 0;

  // Persiste os filtros no estado
  _atdState.filtrosAvancados = {
    canais: [...(wpp ? ['whatsapp'] : []), ...(ig ? ['instagram'] : [])],
    de: di, ate: df, statusResposta: statusResp, avaliacao,
  };

  document.getElementById('atdBuscaAvancadaOverlay')?.remove();
  _atdAtualizarBotaoFiltro();

  const sb = _atdGetSbClient();
  let q = sb
    .from('atd_conversas')
    .select('id, status, atendente_id, canal_tipo, pedido_data, atualizado_em, mensagens_nao_lidas, ultima_mensagem, ultima_msg_atendente_em, ultima_msg_cliente_em, concluida_em, atd_contatos(nome, telefone, instagram_id, avatar_url, ig_followers, ig_following, ig_posts)')
    .order('atualizado_em', { ascending: false })
    .limit(300);

  if (di) q = q.gte('atualizado_em', di);
  if (df) q = q.lte('atualizado_em', df + 'T23:59:59');
  if (pedido) q = q.contains('pedido_data', { display_id: pedido });
  if (wpp && !ig) q = q.eq('canal_tipo', 'whatsapp');
  if (ig && !wpp) q = q.eq('canal_tipo', 'instagram');
  // respondidas/não respondidas: filtra pela origem da última mensagem
  if (statusResp === 'nao_respondidas') q = q.filter('ultima_mensagem->>origem', 'eq', 'cliente');
  if (statusResp === 'respondidas')     q = q.filter('ultima_mensagem->>origem', 'eq', 'atendente');
  // avaliação mínima (coluna avaliacao INT na atd_conversas, 1-5)
  if (avaliacao > 0) q = q.gte('avaliacao', avaliacao);

  const { data, error } = await q;
  if (error) { toast('Erro na busca', 'err'); return; }

  let resultado = data || [];
  if (nome) {
    const t = nome.toLowerCase();
    resultado = resultado.filter(c => {
      const ct = c.atd_contatos || {};
      return (ct.nome || '').toLowerCase().includes(t) || (ct.telefone || '').includes(t);
    });
  }

  _atdState.conversas = resultado;
  _atdState.viewMode = 'busca';
  document.getElementById('atdTabAtivos')?.classList.remove('active');
  document.getElementById('atdTabConcluidos')?.classList.remove('active');
  _atdRenderLista();
}

function _atdAplicarFiltro(filtro) {
  document.querySelectorAll('#atdCanalTabs .atd-canal-tab').forEach(b => b.classList.toggle('active', b.dataset.canal === filtro));
  _atdState.filtroAtivo = filtro;
  _atdRenderLista();
}

function _atdAplicarSubFiltro(sub) {
  _atdState.subFiltroAtivo = sub;
  _atdRenderLista();
}

// ── F3: Seleção em massa ──────────────────────────────────────────────────────

function _atdConvHoverIn(el) {
  // Nada a fazer — CSS :hover cuida do visual
}
function _atdConvHoverOut(el) {
  // Nada a fazer — CSS :hover cuida do visual
}

function _atdToggleSelecionar(id, checked) {
  if (checked) {
    _atdState.selecionadas.add(id);
  } else {
    _atdState.selecionadas.delete(id);
  }
  _atdAtualizarBulkBar();
  _atdRenderLista();
}

function _atdToggleSelecionarTodos(checked) {
  const filtro  = _atdState.filtroAtivo || 'chat';
  const canais  = filtro === 'avaliacoes' ? _ATD_CANAIS_AVAL : _ATD_CANAIS_CHAT;
  const visíveis = _atdState.conversas.filter(c => canais.includes(c.canal_tipo));
  if (checked) {
    visíveis.forEach(c => _atdState.selecionadas.add(c.id));
  } else {
    _atdState.selecionadas.clear();
  }
  _atdAtualizarBulkBar();
  _atdRenderLista();
}

function _atdLimparSelecao() {
  _atdState.selecionadas.clear();
  _atdAtualizarBulkBar();
  _atdRenderLista();
}

function _atdAtualizarBulkBar() {
  const bar = document.getElementById('atdBulkBar');
  const count = document.getElementById('atdBulkCount');
  const chkAll = document.getElementById('atdCheckAll');
  if (!bar) return;
  const n = _atdState.selecionadas.size;
  if (n > 0) {
    bar.style.display = 'flex';
    if (count) count.textContent = `${n} selecionada${n > 1 ? 's' : ''}`;
    // Atualiza estado do "marcar todos"
    const filtro = _atdState.filtroAtivo || 'chat';
    const canais = filtro === 'avaliacoes' ? _ATD_CANAIS_AVAL : _ATD_CANAIS_CHAT;
    const total = _atdState.conversas.filter(c => canais.includes(c.canal_tipo)).length;
    if (chkAll) chkAll.indeterminate = n > 0 && n < total;
    if (chkAll) chkAll.checked = n === total;
  } else {
    bar.style.display = 'none';
  }
}

async function _atdConcluirSelecionadas() {
  const ids = [..._atdState.selecionadas];
  if (!ids.length) return;
  const confirmou = confirm(`Concluir ${ids.length} conversa${ids.length > 1 ? 's' : ''}? Esta ação não pode ser desfeita.`);
  if (!confirmou) return;
  const sb = _atdGetSbClient();
  const { error } = await sb
    .from('atd_conversas')
    .update({ status: 'concluida', concluida_em: new Date().toISOString() })
    .in('id', ids);
  if (error) { toast('Erro ao concluir conversas', 'err'); return; }
  toast(`${ids.length} conversa${ids.length > 1 ? 's concluídas' : ' concluída'} ✓`, 'ok');
  // Se a conversa ativa estava entre as selecionadas, limpa o chat
  if (_atdState.conversaAtivaId && _atdState.selecionadas.has(_atdState.conversaAtivaId)) {
    _atdState.conversaAtivaId = null;
    const vazio = document.getElementById('atdChatVazio');
    const ativo = document.getElementById('atdChatAtivo');
    const painel = document.getElementById('atdPainelContato');
    if (vazio) vazio.style.display = 'flex';
    if (ativo) ativo.style.display = 'none';
    if (painel) painel.style.display = 'none';
  }
  _atdState.selecionadas.clear();
  _atdAtualizarBulkBar();
  await _atdCarregarConversas();
}

// Gera WAV mono 22050Hz com tom senoidal + fade out
function _atdMakeWav(freqs, duracaoTotal) {
  const sr = 22050;
  const n  = Math.floor(sr * duracaoTotal);
  const buf = new ArrayBuffer(44 + n * 2);
  const v   = new DataView(buf);
  const ws  = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t   = i / sr;
    const env = Math.min(1, (duracaoTotal - t) / 0.06); // fade out 60ms
    let s = 0;
    freqs.forEach(([freq, inicio, fim]) => {
      if (t >= inicio && t < fim) s += Math.sin(2 * Math.PI * freq * t);
    });
    v.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, s * env * 28000 / freqs.length)), true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Pré-gera os sons na inicialização
let _atdSomMsg    = null;
let _atdSomAlerta = null;
try {
  // Som normal: dois beeps ascendentes
  _atdSomMsg    = _atdMakeWav([[520,0,0.15],[700,0.18,0.38]], 0.42);
  // Som alerta: três beeps agudos
  _atdSomAlerta = _atdMakeWav([[880,0,0.16],[880,0.22,0.38],[880,0.44,0.6]], 0.64);
} catch {}

function _atdPlayWav(url) {
  if (!url) return;
  try { const a = new Audio(url); a.volume = 1.0; a.play(); } catch {}
}

function _atdTocarSom()      { _atdPlayWav(_atdSomMsg); }


const _ATD_CANAIS_CHAT = ['whatsapp', 'instagram'];
const _ATD_CANAIS_AVAL = ['ifood', '99food'];

function _atdRenderLista() {
  const filtro  = _atdState.filtroAtivo || 'chat';
  const canais  = filtro === 'avaliacoes' ? _ATD_CANAIS_AVAL : _ATD_CANAIS_CHAT;
  const termo   = _atdState.buscaRapidaTermo || '';
  const viewMode = _atdState.viewMode || 'ativos';

  let lista = _atdState.conversas.filter(c => canais.includes(c.canal_tipo));

  // Busca rápida por nome/telefone
  if (termo) {
    lista = lista.filter(c => {
      const ct = c.atd_contatos || {};
      return (ct.nome || '').toLowerCase().includes(termo) || (ct.telefone || '').includes(termo);
    });
  }

  // Garante que a conversa atualmente aberta nunca some da lista
  const ativaId = _atdState.conversaAtivaId;
  if (ativaId && viewMode === 'ativos' && !lista.find(c => c.id === ativaId)) {
    const convAtiva = _atdState.conversas.find(c => c.id === ativaId);
    if (convAtiva) lista = [convAtiva, ...lista];
  }

  // Atualiza badges de não-lidas nas abas
  const totalChat = _atdState.conversas.filter(c => _ATD_CANAIS_CHAT.includes(c.canal_tipo)).reduce((s, c) => s + (c.mensagens_nao_lidas || 0), 0);
  const totalAval = _atdState.conversas.filter(c => _ATD_CANAIS_AVAL.includes(c.canal_tipo)).reduce((s, c) => s + (c.mensagens_nao_lidas || 0), 0);
  const badgeChat = document.getElementById('atdBadgeChat');
  const badgeAval = document.getElementById('atdBadgeAvaliacoes');
  if (badgeChat) { badgeChat.textContent = totalChat || ''; badgeChat.style.display = totalChat ? 'flex' : 'none'; }
  if (badgeAval) { badgeAval.textContent = totalAval || ''; badgeAval.style.display = totalAval ? 'flex' : 'none'; }

  const el = document.getElementById('atdListaConversas');
  if (!el) return;

  console.log('[ATD] renderLista — total conversas:', _atdState.conversas.length, 'filtradas:', lista.length, 'canais:', canais);

  // F3: classe no container ativa modo seleção visível em todos os itens
  el.classList.toggle('atd-lista-selecionando', _atdState.selecionadas.size > 0);

  if (!lista.length) {
    const msg = viewMode === 'concluidos' ? 'Nenhuma conversa concluída.' : viewMode === 'busca' ? 'Nenhum resultado encontrado.' : 'Nenhuma conversa ativa.';
    el.innerHTML = `<div style="padding:32px 16px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">${lc('inbox', 28, 'var(--border)')}<br><br>${msg}</div>`;
    return;
  }

  const agora = Date.now();

  const STATUS_CONV = {
    aberta:             { label: 'Nova',        cor: 'var(--purple)',      bg: 'var(--purple-xlight)' },
    em_atendimento:     { label: 'Atendendo',   cor: 'var(--green)',       bg: 'var(--success-bg)'    },
    aguardando_cliente: { label: 'Aguardando',  cor: 'var(--warning-fg)',  bg: 'var(--warning-bg)'    },
    concluida:          { label: 'Concluída',   cor: 'var(--fg-subtle)',   bg: 'var(--surface2)'      },
    expirada:           { label: 'Expirada',    cor: 'var(--danger-fg)',      bg: 'var(--danger-bg)'     },
  };

  try {
  el.innerHTML = lista.map(c => {
    const contato = c.atd_contatos || {};
    const nome = contato.nome || contato.telefone || (contato.instagram_id ? '@' + contato.instagram_id : 'Sem nome');
    const inicial = nome.charAt(0).toUpperCase();
    const ativa = c.id === _atdState.conversaAtivaId;
    const selecionada = _atdState.selecionadas.has(c.id);
    const naoLidas = c.mensagens_nao_lidas || 0;
    const isConcluida = c.status === 'concluida' || c.status === 'expirada';

    // F3: wrapper do avatar — ao hover mostra checkbox, ao selecionar substitui avatar
    const avatarImg = contato.avatar_url
      ? `<img class="conv-avatar" src="${contato.avatar_url}" alt="${inicial}" style="${isConcluida ? 'opacity:.55' : ''}" onerror="this.outerHTML='<div class=conv-avatar-inicial style=\\'${isConcluida ? 'opacity:.55' : ''}\\'>  ${inicial}</div>'">`
      : `<div class="conv-avatar-inicial" style="${isConcluida ? 'opacity:.55;background:var(--bg-hover)' : ''}">${inicial}</div>`;
    const avatar = `
      <div class="conv-avatar-wrap" style="position:relative;flex-shrink:0;width:40px;height:40px">
        <div class="conv-avatar-img" style="transition:opacity .15s;${selecionada ? 'opacity:0;pointer-events:none' : ''}">${avatarImg}</div>
        <div class="conv-cb-wrap" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:${selecionada ? '1' : '0'};transition:opacity .15s">
          <input type="checkbox" ${selecionada ? 'checked' : ''} onclick="event.stopPropagation();_atdToggleSelecionar('${c.id}',this.checked)"
            style="width:20px;height:20px;accent-color:var(--purple);cursor:pointer;border-radius:var(--radius-xs)">
        </div>
      </div>`;

    const st = STATUS_CONV[c.status] || STATUS_CONV.aberta;
    const statusBadge = `<span style="font-size:var(--text-2xs);font-weight:700;color:${st.cor};background:${st.bg};padding:1px 6px;border-radius:var(--radius-selector);white-space:nowrap;flex-shrink:0">${st.label}</span>`;

    // Badge "Aguardando" — só aparece quando cliente enviou a última mensagem (item 3)
    let aguardandoBadge = '';
    let aguardandoAlertaClass = '';
    if (!isConcluida && !c.precisa_humano) {
      const clienteTs = c.ultima_msg_cliente_em ? new Date(c.ultima_msg_cliente_em).getTime() : 0;
      const atendenteTs = c.ultima_msg_atendente_em ? new Date(c.ultima_msg_atendente_em).getTime() : 0;
      const clienteEsperando = clienteTs > 0 && clienteTs > atendenteTs;
      if (clienteEsperando) {
        const diffMin = Math.floor((agora - clienteTs) / 60000);
        const atrasado = diffMin >= 2;
        const label = diffMin < 1 ? 'Aguardando' : diffMin < 60 ? `${diffMin}min` : `${Math.floor(diffMin/60)}h${diffMin%60?String(diffMin%60).padStart(2,'0')+'m':''}`;
        aguardandoBadge = `<span class="atd-badge-aguard${atrasado ? ' atrasado' : ''}">${lc('clock', 9, 'currentColor')} ${label}</span>`;
        if (atrasado) aguardandoAlertaClass = 'atd-alerta-1';
      }
    }

    // Timer de espera (só em conversas ativas, quando atendente aguarda cliente)
    let timerHtml = '';
    if (!isConcluida && c.status === 'aguardando_cliente') {
      const refTs = c.ultima_msg_atendente_em;
      if (refTs) {
        const diffMin = Math.floor((agora - new Date(refTs).getTime()) / 60000);
        if (diffMin >= 1) {
          const cor = diffMin >= 60 ? 'var(--danger-fg)' : diffMin >= 15 ? 'var(--warning-fg)' : 'var(--fg-subtle)';
          const label = diffMin < 60 ? `${diffMin}min` : `${Math.floor(diffMin/60)}h${diffMin%60 ? String(diffMin%60).padStart(2,'0')+'m' : ''}`;
          timerHtml = `<span style="font-size:var(--text-2xs);color:${cor};font-weight:600;white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:2px">${lc('clock', 9, cor)} ${label}</span>`;
        }
      }
    }

    // Preview da última mensagem — F4: story_comment emoji-only não aparece como preview
    const ultiMsg = c.ultima_mensagem || {};
    const previewOrigem = ultiMsg.origem;
    const previewTexto = (() => {
      const tipo = ultiMsg.tipo;
      if (tipo === 'story_mention') return '📸 Mencionou no story';
      if (tipo === 'story_comment') {
        // F4: oculta reações emoji — mostra preview neutro se filtrado
        if (ultiMsg.filtrado && _atdState.filtrosAvancados.ocultarEmojiStory !== false) return '💬 Comentou no story';
        return '💬 Comentou no story';
      }
      if (tipo === 'imagem')        return '📷 Imagem';
      if (tipo === 'video')         return '🎥 Vídeo';
      if (tipo === 'audio')         return '🎤 Áudio';
      if (tipo === 'documento')     return '📄 Documento';
      if (tipo === 'sticker')       return '😊 Sticker';
      if (tipo === 'localizacao')   return '📍 Localização';
      const texto = ultiMsg.texto || '';
      if (!texto && ultiMsg.story_reply) return '↩ Respondeu ao story';
      return texto;
    })();
    // Item 2: mostra quem respondeu (nome do atendente que enviou a última mensagem)
    let previewPrefix = '';
    if (previewOrigem === 'atendente') {
      const atendenteId = ultiMsg.atendente_id;
      const nomeAtendente = atendenteId ? (_atdState.perfisCache[atendenteId] || '') : '';
      const labelAtendente = nomeAtendente ? nomeAtendente.split(' ')[0] : 'Você';
      previewPrefix = `<span style="font-size:var(--text-2xs);font-weight:700;color:var(--purple);flex-shrink:0;white-space:nowrap">${labelAtendente}:</span>`;
    }

    // Data/hora relativa
    const ts = c.atualizado_em ? new Date(c.atualizado_em) : null;
    let dataHtml = '';
    if (ts) {
      const diffH = (agora - ts.getTime()) / 3600000;
      const dataLabel = diffH < 24
        ? ts.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : ts.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      dataHtml = `<span style="font-size:var(--text-2xs);color:var(--fg-subtle);flex-shrink:0;white-space:nowrap">${dataLabel}</span>`;
    }

    // Pedido vinculado (se tiver)
    const pedidoHtml = c.pedido_data?.display_id
      ? `<span style="font-size:var(--text-2xs);color:var(--fg-subtle);background:var(--bg-hover);padding:1px 5px;border-radius:var(--radius-xs);flex-shrink:0">#${c.pedido_data.display_id}</span>`
      : '';

    // Badge influenciador Instagram (>5000 seguidores)
    const isInfluencer = c.canal_tipo === 'instagram' && (contato.ig_followers || 0) >= 5000;
    const influencerBadge = isInfluencer
      ? `<span style="font-size:var(--text-2xs);font-weight:700;color:#E1306C;background:#fde8f0;padding:1px 6px;border-radius:var(--radius-selector);flex-shrink:0;display:flex;align-items:center;gap:2px">${lc('star', 9, '#E1306C')} Influencer</span>`
      : '';

    const botBadge = ''; // bot é global — não tem badge por conversa

    // F2: nível de urgência baseado no tempo desde que precisa_humano foi ativado
    let alertaClass = '';
    let alertaTimerHtml = '';
    if (c.precisa_humano && c.humano_solicitado_em) {
      const minAguard = Math.floor((agora - new Date(c.humano_solicitado_em).getTime()) / 60000);
      alertaClass = minAguard >= 5 ? 'atd-alerta-3' : minAguard >= 2 ? 'atd-alerta-2' : 'atd-alerta-1';
      const alertaCor = minAguard >= 2 ? 'var(--red)' : 'var(--yellow)';
      const alertaLabel = minAguard < 60 ? `${minAguard}min` : `${Math.floor(minAguard/60)}h${minAguard%60?String(minAguard%60).padStart(2,'0')+'m':''}`;
      alertaTimerHtml = `<span style="font-size:var(--text-2xs);color:${alertaCor};font-weight:800;white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:2px;animation:atd-pulse-${minAguard>=2?'red':'yellow'} 1.5s infinite">
        ${lc('alert-circle', 9, alertaCor)} ${alertaLabel} sem resposta
      </span>`;
    }

    return `
      <div class="conv-item ${ativa ? 'active' : ''} ${selecionada ? 'conv-selected' : ''} ${alertaClass || aguardandoAlertaClass}" data-canal="${c.canal_tipo || ''}"
        onclick="_atdState.selecionadas.size>0?_atdToggleSelecionar('${c.id}',!_atdState.selecionadas.has('${c.id}')):_atdAbrirConversa('${c.id}')"
        onmouseenter="_atdConvHoverIn(this)" onmouseleave="_atdConvHoverOut(this)">
        <!-- Avatar com checkbox hover (F3) -->
        <div style="position:relative;flex-shrink:0">
          ${avatar}
          <span class="conv-canal-badge" style="position:absolute;bottom:-1px;right:-1px;width:15px;height:15px;border-radius:50%;background:var(--bg);display:flex;align-items:center;justify-content:center;transition:opacity .15s">
            ${_atdIconeCanal(c.canal_tipo, 12)}
          </span>
        </div>

        <!-- Conteúdo principal -->
        <div style="flex:1;min-width:0">
          <!-- Linha 1: Nome (destaque) + data + não-lidas -->
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:2px">
            <div class="conv-nome" style="font-weight:800;font-size:var(--text-sm);color:${isConcluida ? 'var(--fg-subtle)' : 'var(--text)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${nome}</div>
            <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
              ${dataHtml}
              ${naoLidas ? `<span class="conv-nao-lidas">${naoLidas}</span>` : ''}
            </div>
          </div>
          <!-- Linha 2: Preview da mensagem -->
          <div style="font-size:var(--text-xs);color:var(--fg-subtle);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:3px;margin-bottom:4px">
            ${previewPrefix}${previewTexto || '<em style="opacity:.6">Sem mensagens</em>'}
          </div>
          <!-- Linha 3: Status + aguardando + timer + pedido + influencer + bot + alerta -->
          <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
            ${statusBadge}
            ${alertaTimerHtml || aguardandoBadge || timerHtml}
            ${pedidoHtml}
            ${influencerBadge}
            ${botBadge}
          </div>
        </div>
      </div>`;
  }).join('');
  } catch(e) {
    console.error('[ATD] _atdRenderLista erro:', e);
    el.innerHTML = `<div style="padding:16px;color:var(--red);font-size:var(--text-sm)">Erro ao renderizar lista: ${e.message}</div>`;
  }
}

// ══════════════════════════════════════════════════════════════
// CONVERSA ATIVA
// ══════════════════════════════════════════════════════════════

async function _atdAbrirConversa(conversaId) {
  // Garante que o inbox está renderizado (pode ter sido navegado para outra seção)
  if (!document.getElementById('atdChatVazio')) {
    _atdPaginaAtiva = 'inbox';
    renderOmnichannel();
    await new Promise(r => setTimeout(r, 50));
  }

  _atdState.conversaAtivaId = conversaId;

  // Zera não-lidas localmente e no banco
  const conv = _atdState.conversas.find(c => c.id === conversaId);
  if (conv && conv.mensagens_nao_lidas > 0) {
    conv.mensagens_nao_lidas = 0;
    _atdGetSbClient().from('atd_conversas').update({ mensagens_nao_lidas: 0 }).eq('id', conversaId).then(() => {});
  }
  _atdRenderLista();
  const totalNaoLidas = _atdState.conversas.reduce((s, c) => s + (c.mensagens_nao_lidas || 0), 0);
  document.title = totalNaoLidas > 0 ? `(${totalNaoLidas}) VTP Atendimento` : 'VTP Atendimento';

  const chatVazio = document.getElementById('atdChatVazio');
  const chatAtivo = document.getElementById('atdChatAtivo');
  const painelContato = document.getElementById('atdPainelContato');
  if (!chatVazio || !chatAtivo) { console.error('[atd] elementos do chat não encontrados'); return; }

  chatVazio.style.display = 'none';
  chatAtivo.style.display  = 'flex';
  if (painelContato) painelContato.style.display = 'block';
  // Mobile: slide para tela do chat
  if (window.innerWidth <= 768) {
    document.querySelector('.atd-layout')?.setAttribute('data-mobile-chat', 'aberto');
  }

  const sb = _atdGetSbClient();
  const { data: conversa } = await sb
    .from('atd_conversas')
    .select('*, atd_contatos(*)')
    .eq('id', conversaId)
    .single();

  const { data: mensagens } = await sb
    .from('atd_mensagens')
    .select('*')
    .eq('conversa_id', conversaId)
    .order('enviado_em', { ascending: true });

  const { data: tagsConversa } = await sb
    .from('atd_conversa_tags')
    .select('tag_id')
    .eq('conversa_id', conversaId);

  // Busca nomes dos atendentes que participaram (para label interno nas bolhas)
  // Monta cache de nomes usando o usuário local (auth via sessionStorage)
  const userAtual = getCurrentUser();
  if (userAtual?.id) {
    // Merge: preserva cache já carregado, só adiciona/sobrescreve o usuário atual
    _atdState.perfisCache[userAtual.id] = userAtual.name || userAtual.nome || 'Você';
  }

  _atdState.mensagens = mensagens || [];
  _atdState.tagsConversaAtual = (tagsConversa || []).map(t => t.tag_id);
  _atdRenderChat(conversa);
  _atdRenderPainel(conversa);
}

function _atdLabelData(date) {
  const hoje = new Date();
  const d = new Date(date);
  const diffDias = Math.floor((new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) -
                               new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diffDias === 0) return 'Hoje';
  if (diffDias === 1) return 'Ontem';
  if (diffDias < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' })
    .replace(/^\w/, c => c.toUpperCase()).replace('-feira', '-feira');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function _atdRenderChat(conversa) {
  const nome = conversa.atd_contatos?.nome || conversa.atd_contatos?.telefone || 'Sem nome';
  let ultimaData = null;
  const bubbles = _atdState.mensagens.filter(m => {
    // F4: oculta story_comments que são só emojis (filtrado = true)
    if (m.tipo === 'story_comment' && m.conteudo?.filtrado) return false;
    return true;
  }).map(m => {
    const classe = m.visibilidade === 'interna' ? 'interna' : (m.origem === 'cliente' ? 'cliente' : 'atendente');
    const hora = new Date(m.enviado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const prefixo = classe === 'interna' ? `${lc('lock', 11, 'var(--warning-fg)')} ` : '';

    const diaMsg = new Date(m.enviado_em).toDateString();
    const sepData = diaMsg !== ultimaData
      ? `<div class="chat-date-sep">${_atdLabelData(m.enviado_em)}</div>`
      : '';
    ultimaData = diaMsg;

    let conteudoHtml;
    if (m.tipo === 'localizacao' && m.conteudo?.latitude != null) {
      const lat = m.conteudo.latitude;
      const lng = m.conteudo.longitude;
      const mapsUrl = `https://maps.google.com/?q=${lat},${lng}`;
      conteudoHtml = `
        <div>
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
            ${lc('map-pin', 14, classe === 'cliente' ? 'var(--text)' : '#fff')}
            <span style="font-weight:700">Localização</span>
          </div>
          <div style="width:240px;height:80px;background:var(--border);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;font-size:var(--text-xs);color:var(--fg-subtle);margin-bottom:8px">
            📍 ${lat.toFixed(5)}, ${lng.toFixed(5)}
          </div>
          <div style="display:flex;gap:6px">
            <a href="${mapsUrl}" target="_blank" style="flex:1;text-align:center;padding:5px 8px;background:rgba(0,0,0,.12);border-radius:var(--radius-sm);font-size:var(--text-2xs);font-weight:700;color:inherit;text-decoration:none">
              ${lc('external-link', 11, 'currentColor')} Abrir Maps
            </a>
            <button onclick="_atdEncaminharLocalizacao(${lat},${lng})" style="flex:1;padding:5px 8px;background:rgba(0,0,0,.12);border:none;border-radius:var(--radius-sm);font-size:var(--text-2xs);font-weight:700;color:inherit;cursor:pointer">
              ${lc('send', 11, 'currentColor')} Encaminhar
            </button>
          </div>
        </div>`;
    } else if (m.tipo === 'imagem' && m.conteudo?.expirado) {
      conteudoHtml = `<div style="padding:10px 14px;font-size:var(--text-xs);opacity:.6;display:flex;align-items:center;gap:6px">${lc('image-off',13,'currentColor')} Imagem expirada</div>`;
    } else if (m.tipo === 'audio' && m.conteudo?.expirado) {
      conteudoHtml = `<div style="padding:10px 14px;font-size:var(--text-xs);opacity:.6;display:flex;align-items:center;gap:6px">${lc('mic-off',13,'currentColor')} Áudio expirado</div>`;
    } else if (m.tipo === 'video' && m.conteudo?.expirado) {
      conteudoHtml = `<div style="padding:10px 14px;font-size:var(--text-xs);opacity:.6;display:flex;align-items:center;gap:6px">${lc('video-off',13,'currentColor')} Vídeo expirado</div>`;
    } else if (m.tipo === 'documento' && m.conteudo?.expirado) {
      conteudoHtml = `<div style="padding:10px 14px;font-size:var(--text-xs);opacity:.6;display:flex;align-items:center;gap:6px">${lc('file-x',13,'currentColor')} Documento expirado</div>`;
    } else if (m.tipo === 'imagem' && m.conteudo?.url) {
      const legenda = m.conteudo.texto
        ? `<div style="padding:4px 10px 2px;font-size:var(--text-xs);opacity:.9">${m.conteudo.texto}</div>` : '';
      conteudoHtml = `__MEDIA_BUBBLE__
        <a href="${m.conteudo.url}" target="_blank" style="display:block">
          <img src="${m.conteudo.url}" alt="Imagem"
            style="width:260px;max-width:100%;height:auto;display:block;border-radius:inherit"
            onload="(function(el){var w=document.getElementById('atdMensagensWrap');if(w)w.scrollTop=w.scrollHeight;})(this)"
            onerror="this.closest('a').outerHTML='<div style=\\'padding:10px 12px;font-size:13px\\'>📷 Imagem não disponível</div>'">
        </a>${legenda}`;
    } else if (m.tipo === 'imagem') {
      conteudoHtml = `📷 Imagem${m.conteudo?.texto ? ': ' + m.conteudo.texto : ''}`;
    } else if (m.tipo === 'audio' && m.conteudo?.url) {
      conteudoHtml = `__MEDIA_BUBBLE__
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;min-width:220px">
          <div style="width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;flex-shrink:0">
            ${lc('mic', 16, classe === 'cliente' ? 'var(--purple)' : '#fff')}
          </div>
          <div style="flex:1;min-width:0">
            <audio controls style="width:100%;height:32px;outline:none" preload="metadata">
              <source src="${m.conteudo.url}">
            </audio>
          </div>
        </div>`;
    } else if (m.tipo === 'audio') {
      conteudoHtml = `🎤 Áudio`;
    } else if (m.tipo === 'video' && m.conteudo?.url) {
      const legenda = m.conteudo.texto
        ? `<div style="padding:4px 10px 2px;font-size:var(--text-xs);opacity:.9">${m.conteudo.texto}</div>` : '';
      conteudoHtml = `__MEDIA_BUBBLE__
        <video controls preload="metadata"
          style="width:260px;height:200px;display:block;border-radius:inherit;background:#000"
          onloadedmetadata="(function(v){v.style.height='auto';})(this)"
          onerror="this.outerHTML='<div style=\\'padding:10px 12px;font-size:13px\\'>🎥 Vídeo não disponível</div>'">
          <source src="${m.conteudo.url}" onerror="this.parentElement.outerHTML='<div style=\\'padding:10px 12px;font-size:13px\\'>🎥 Vídeo não disponível</div>'">
        </video>${legenda}`;
    } else if (m.tipo === 'video') {
      conteudoHtml = `🎥 Vídeo${m.conteudo?.texto ? ': ' + m.conteudo.texto : ''}`;
    } else if (m.tipo === 'documento' && m.conteudo?.url) {
      const nomeArq = m.conteudo.nome || 'Documento';
      const ext = nomeArq.split('.').pop().toUpperCase();
      conteudoHtml = `__MEDIA_BUBBLE__
        <a href="${m.conteudo.url}" target="_blank" download style="display:flex;align-items:center;gap:12px;padding:12px 14px;text-decoration:none;color:inherit">
          <div style="width:40px;height:40px;border-radius:var(--radius-sm);background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:var(--text-2xs);font-weight:800">
            ${ext}
          </div>
          <div style="min-width:0">
            <div style="font-weight:600;font-size:var(--text-xs);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px">${nomeArq}</div>
            <div style="font-size:var(--text-2xs);opacity:.7;margin-top:2px">Toque para baixar</div>
          </div>
          ${lc('download', 14, 'currentColor')}
        </a>`;
    } else if (m.tipo === 'documento') {
      conteudoHtml = `📄 Documento`;
    } else if (m.tipo === 'sticker' && m.conteudo?.url) {
      conteudoHtml = `__NO_BUBBLE__<img src="${m.conteudo.url}" alt="Sticker" style="max-width:140px;max-height:140px;display:block" onerror="this.outerHTML='😊 Sticker'">`;
    } else if (m.tipo === 'sticker') {
      conteudoHtml = `😊 Sticker`;
    } else if (m.tipo === 'story_mention') {
      // Cliente mencionou o perfil da empresa em um story dele
      const storyUrl = m.conteudo?.story_url;
      conteudoHtml = `
        <div style="display:flex;align-items:center;gap:8px;padding:2px 0 6px">
          <div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888);display:flex;align-items:center;justify-content:center;flex-shrink:0">
            ${lc('at-sign', 14, '#fff')}
          </div>
          <div>
            <div style="font-weight:700;font-size:var(--text-xs)">Mencionou no story</div>
            <div style="font-size:var(--text-2xs);opacity:.7">Este contato citou o seu perfil em um story</div>
          </div>
        </div>
        ${storyUrl ? `<a href="${storyUrl}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:5px;font-size:var(--text-2xs);font-weight:600;color:${classe==='cliente'?'var(--purple)':'rgba(255,255,255,.8)'};text-decoration:none;padding-top:4px;border-top:1px solid rgba(255,255,255,.15)">
          ${lc('external-link', 11, 'currentColor')} Ver story
        </a>` : ''}`;
    } else if (m.tipo === 'story_comment') {
      // Cliente comentou em um story/post da empresa
      const isStory   = m.conteudo?.media_type === 'STORY' || m.conteudo?.is_story;
      const mediaUrl  = m.conteudo?.media_url;
      const mediaThumb = m.conteudo?.media_thumb;
      const texto     = m.conteudo?.texto ?? '';
      const tipoLabel = isStory ? 'Comentou no seu story' : (m.conteudo?.media_type === 'REELS' ? 'Comentou no seu Reels' : 'Comentou no seu post');
      const linkColor = classe === 'cliente' ? 'var(--purple)' : 'rgba(255,255,255,.8)';
      const thumbHtml = mediaThumb
        ? `<a href="${mediaUrl || mediaThumb}" target="_blank" rel="noopener" style="display:block;margin-bottom:6px;border-radius:var(--radius-sm);overflow:hidden;max-width:180px">
            <img src="${mediaThumb}" alt="Story" style="width:100%;display:block;border-radius:var(--radius-sm)" onerror="this.parentElement.style.display='none'">
          </a>`
        : '';
      conteudoHtml = `
        ${thumbHtml}
        <div style="display:flex;align-items:center;gap:8px;${thumbHtml ? '' : 'padding:2px 0 6px'}">
          <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888);display:flex;align-items:center;justify-content:center;flex-shrink:0">
            ${isStory ? lc('image', 12, '#fff') : lc('grid', 12, '#fff')}
          </div>
          <div>
            <div style="font-weight:700;font-size:var(--text-xs)">${tipoLabel}</div>
            ${mediaUrl ? `<a href="${mediaUrl}" target="_blank" rel="noopener" style="font-size:var(--text-2xs);color:${linkColor};opacity:.8;text-decoration:none">Ver publicação ↗</a>`
                       : `<div style="font-size:var(--text-2xs);opacity:.6">Publicação não disponível</div>`}
          </div>
        </div>
        ${texto ? `<div style="font-size:var(--text-sm);padding-top:6px;border-top:1px solid rgba(255,255,255,.15);margin-top:4px">"${texto}"</div>` : ''}`;
    } else {
      // Texto comum — pode ter contexto de story_reply
      const storyReply = m.conteudo?.story_reply;
      const previewUrl = storyReply?.story_preview_url || storyReply?.story_url;
      const storyCtxHtml = storyReply
        ? (() => {
            const isVid = previewUrl && (previewUrl.endsWith('.mp4') || previewUrl.includes('video'));
            const mediaEl = previewUrl
              ? (isVid
                  ? `<video src="${previewUrl}" style="width:100%;max-width:180px;border-radius:var(--radius-sm);max-height:140px;display:block;margin-bottom:4px;background:#000" muted playsinline preload="auto" controls></video>`
                  : `<img src="${previewUrl}" alt="Story" style="width:100%;max-width:160px;display:block;border-radius:var(--radius-sm);margin-bottom:4px" onerror="this.style.display='none'">`)
              : '';
            const link = (storyReply.story_url || previewUrl)
              ? `<a href="${storyReply.story_url || previewUrl}" target="_blank" rel="noopener" style="font-size:var(--text-2xs);opacity:.7;color:inherit">Ver story ↗</a>`
              : '<span style="font-size:var(--text-2xs);opacity:.6">Story não disponível</span>';
            return `<div style="border-left:3px solid rgba(255,255,255,.4);padding:6px 8px;margin-bottom:6px;border-radius:0 var(--radius-sm) var(--radius-sm) 0;background:rgba(0,0,0,.12)">
              <div style="display:flex;align-items:center;gap:4px;font-size:var(--text-2xs);font-weight:700;opacity:.8;margin-bottom:4px">
                ${lc('image', 10, 'currentColor')} Respondeu ao seu story
              </div>
              ${mediaEl}${link}
            </div>`;
          })()
        : '';
      conteudoHtml = `${storyCtxHtml}${prefixo}${m.conteudo?.texto ?? ''}`;
    }

    // Label interno do remetente (visível só no app, acima da bolha)
    const nomeAtendente = (m.origem === 'atendente' && m.atendente_id)
      ? (_atdState.perfisCache?.[m.atendente_id] || 'Atendente')
      : null;
    const labelAtendente = nomeAtendente
      ? `<div style="text-align:right;font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:2px;padding-right:2px">${nomeAtendente}</div>`
      : '';

    // Mídia: bolha sem padding interno (a mídia ocupa todo o espaço)
    if (conteudoHtml.startsWith('__NO_BUBBLE__')) {
      return `${sepData}${labelAtendente}${conteudoHtml.slice(13)}`;
    }
    if (conteudoHtml.startsWith('__MEDIA_BUBBLE__')) {
      const inner = conteudoHtml.slice(16);
      return `${sepData}${labelAtendente}<div class="msg-bubble ${classe}" style="padding:0">${inner}<div style="font-size:var(--text-2xs);opacity:.7;margin-top:4px;padding:0 10px 6px">${hora}</div></div>`;
    }
    // Check de status (só para mensagens do atendente)
    const statusCheck = (() => {
      if (classe !== 'atendente') return '';
      const s = m.status || 'sent';
      if (s === 'read')      return `<span title="Lida" style="display:inline-flex;margin-left:3px;vertical-align:middle">${_atdDoubleCheck('#93c5fd')}</span>`;
      if (s === 'delivered') return `<span title="Entregue" style="display:inline-flex;margin-left:3px;vertical-align:middle">${_atdDoubleCheck('rgba(255,255,255,.5)')}</span>`;
      return `<span title="Enviada" style="display:inline-flex;margin-left:3px;vertical-align:middle">${_atdSingleCheck('rgba(255,255,255,.5)')}</span>`;
    })();
    return `${sepData}${labelAtendente}<div class="msg-bubble ${classe}">${conteudoHtml}<div style="font-size:var(--text-2xs);opacity:.7;margin-top:4px;display:flex;align-items:center;justify-content:flex-end;gap:2px">${hora}${statusCheck}</div></div>`;
  }).join('');

  _atdState.modoNotaInterna = false;
  const corrigirAtivo = !!_atdState.corrigirAtivoPorConversa[conversa.id];
  const isIg = conversa.canal_tipo === 'instagram';
  const ct = conversa.atd_contatos || {};
  const igFollowers = ct.ig_followers;
  const isInfluencer = isIg && (igFollowers || 0) >= 5000;
  const igUsername = ct.instagram_handle || ct.instagram_id;

  // Stats Instagram
  const igStatsHtml = isIg && igFollowers != null ? `
    <div style="display:flex;gap:14px;font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:2px">
      ${ct.ig_posts     != null ? `<span><strong style="color:var(--text);font-weight:600">${_atdFmtNum(ct.ig_posts)}</strong> publicações</span>` : ''}
      ${ct.ig_followers != null ? `<span><strong style="color:var(--text);font-weight:600">${_atdFmtNum(ct.ig_followers)}</strong> seguidores</span>` : ''}
      ${ct.ig_following != null ? `<span><strong style="color:var(--text);font-weight:600">${_atdFmtNum(ct.ig_following)}</strong> seguindo</span>` : ''}
    </div>` : '';

  // Canal row
  const igLogoSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="20" height="20" rx="5" stroke="#E1306C" stroke-width="2"/><circle cx="12" cy="12" r="4.5" stroke="#E1306C" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.2" fill="#E1306C"/></svg>`;
  const wppLogoSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="#25D366" xmlns="http://www.w3.org/2000/svg"><path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.978-1.413A9.953 9.953 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.95 7.95 0 01-4.073-1.117l-.292-.174-3.018.857.872-2.944-.19-.302A7.95 7.95 0 014 12c0-4.411 3.589-8 8-8s8 3.589 8 8-3.589 8-8 8z"/></svg>`;
  const canalHtml = isIg
    ? `<div style="display:flex;align-items:center;gap:5px;font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:4px">${igLogoSvg}<span>Via Instagram${ct.nome ? '' : ''}</span></div>`
    : `<div style="display:flex;align-items:center;gap:5px;font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:4px">${wppLogoSvg}<span>Via WhatsApp</span></div>`;

  // Nome — rosa clicável no Instagram
  const nomeHtml = isIg && igUsername
    ? `<a href="https://instagram.com/${igUsername}" target="_blank" rel="noopener"
        style="font-weight:700;font-size:var(--text-base);color:#E1306C;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nome}</a>`
    : `<span style="font-weight:700;font-size:var(--text-base);color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nome}</span>`;

  // Badge influencer
  const influencerBadge = isInfluencer
    ? `<span title="Influenciador (${_atdFmtNum(igFollowers)} seguidores)" style="display:inline-flex;align-items:center;gap:3px;font-size:var(--text-2xs);font-weight:700;color:#E1306C;background:#fde8f0;padding:2px 7px;border-radius:var(--radius-selector);flex-shrink:0">${lc('star', 9, '#E1306C')} Influencer</span>`
    : '';

  // Botão de tags com contagem
  const tagsConv = _atdState.tagsConversaAtual || [];
  const tagsAtivas = _atdState.todasTags.filter(t => tagsConv.includes(t.id));
  const tagBtnColor = tagsAtivas.length > 0 ? 'var(--purple)' : 'var(--fg-subtle)';
  const tagCountBadge = tagsAtivas.length > 0
    ? `<span style="background:var(--purple);color:var(--fg-on-brand);font-size:var(--text-2xs);font-weight:700;border-radius:var(--radius-selector);padding:0 5px;min-width:16px;text-align:center;line-height:16px">${tagsAtivas.length}</span>`
    : '';
  const tagBtnHtml = `
    <div style="display:flex;align-items:center;gap:3px;flex-shrink:0">
      ${tagsAtivas.map(t => `<span style="background:${t.cor||'var(--purple)'};color:var(--fg-on-brand);font-size:var(--text-2xs);font-weight:600;padding:2px 8px;border-radius:var(--radius-selector);cursor:pointer;white-space:nowrap" title="Remover tag" onclick="_atdToggleTag('${conversa.id}','${t.id}')">${t.nome}</span>`).join('')}
      <button onclick="_atdAbrirTagPickerHeader('${conversa.id}')" title="Tags" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" style="padding:3px 6px;display:flex;align-items:center;gap:3px;color:${tagBtnColor}">
        ${lc('tag', 13, tagBtnColor)}${tagCountBadge}
      </button>
    </div>`;

  const isPrecisaHumano = !!conversa.precisa_humano;

  // F2: banner de alerta — aparece acima das mensagens quando precisa_humano
  const alertaBannerHtml = isPrecisaHumano ? `
    <div id="atdAlertaHumano" style="background:#fef3c7;border-bottom:1px solid #fcd34d;padding:8px 16px;display:flex;align-items:center;gap:10px;flex-shrink:0">
      <span style="font-size:var(--text-lg)">🚨</span>
      <div style="flex:1;min-width:0">
        <div style="font-size:var(--text-xs);font-weight:800;color:#92400e">Intervenção humana necessária</div>
        <div style="font-size:var(--text-2xs);color:#b45309">A IA identificou que este cliente precisa de atenção especial</div>
      </div>
      <button onclick="_atdAssumirConversa('${conversa.id}')" class="btn d-btn btn-sm d-btn-sm" style="background:#d97706;color:var(--fg-on-brand);border-color:#d97706;white-space:nowrap;flex-shrink:0">
        ${lc('user-check', 12, '#fff')} Assumir
      </button>
    </div>` : '';

  document.getElementById('atdChatAtivo').innerHTML = `
    <!-- HEADER -->
    <div style="padding:10px 16px 8px;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1">
          <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs atd-btn-voltar" onclick="_atdVoltarLista()" style="flex-shrink:0;padding:6px">
            ${lc('arrow-left', 18, 'var(--text)')}
          </button>
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
              ${nomeHtml}
              ${influencerBadge}
            </div>
            ${igStatsHtml}
            ${canalHtml}
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;padding-top:2px;flex-shrink:0">
          <div id="atdHeaderTags">${tagBtnHtml}</div>
        </div>
      </div>
    </div>
    ${alertaBannerHtml}
    <!-- MENSAGENS -->
    <div id="atdMensagensWrap" style="flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:8px">
      ${bubbles || '<div style="color:var(--fg-subtle);font-size:var(--text-sm);text-align:center;margin-top:40px">Sem mensagens ainda.</div>'}
    </div>
    <!-- TOOLBAR compacta: textarea em cima, ícones + ações embaixo -->
    <div style="padding:10px 14px 12px;border-top:1px solid var(--border);position:relative">
      <div id="atdRespostasRapidasDropdown" style="display:none;position:absolute;bottom:100%;left:14px;right:14px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-field);box-shadow:var(--shadow-md);max-height:180px;overflow-y:auto;margin-bottom:4px;z-index:10"></div>
      <input type="file" id="atdInputArquivo" style="display:none" accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,*/*"
        onchange="_atdPreviewArquivo('${conversa.id}', this)">
      <div id="atdPreviewAnexo" style="display:none;padding:6px 14px 0"></div>
      <textarea id="atdCampoTexto" class="inp d-textarea" rows="2" placeholder="Digite sua resposta... (/ pra respostas rápidas)"
        style="width:100%;resize:none;box-sizing:border-box;margin-bottom:7px" oninput="_atdCampoOnInput()"
        onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();_atdEnviarMensagem('${conversa.id}')}"></textarea>
      <div style="display:flex;align-items:center;gap:4px">
        <div style="display:flex;gap:2px;flex:1">
          <button id="atdBtnNotaInterna" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="Nota interna (só a equipe vê)" onclick="_atdToggleNotaInterna('${conversa.id}')" style="padding:4px 7px">
            ${lc('lock', 13, 'var(--fg-muted)')}
          </button>
          <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="Enviar arquivo (imagem, vídeo, PDF, documento...)" onclick="document.getElementById('atdInputArquivo').click()" style="padding:4px 7px">
            ${lc('paperclip', 13, 'var(--fg-muted)')}
          </button>
          <div style="position:relative;display:inline-block">
            <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="Inserir emoji" onclick="_atdToggleEmojiPicker()" style="padding:4px 7px">
              ${lc('smile', 13, 'var(--fg-muted)')}
            </button>
            <div id="atdEmojiPicker" style="display:none;position:absolute;bottom:calc(100% + 4px);left:0;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-field);box-shadow:var(--shadow-popover);width:300px;z-index:100;overflow:hidden"></div>
          </div>
          <button id="atdBtnGerarResposta" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="Gerar resposta ideal com IA" onclick="_atdGerarResposta('${conversa.id}')" style="padding:4px 7px">
            ${lc('zap', 13, 'var(--purple)')}
          </button>
          <button id="atdBtnCorrecaoAuto" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="${corrigirAtivo ? 'Correção automática ATIVADA — clique para desativar' : 'Correção automática DESATIVADA — clique para ativar'}"
            style="padding:4px 7px;${corrigirAtivo ? 'background:var(--purple);' : ''}" onclick="_atdToggleModoCorrecao('${conversa.id}')">
            ${lc('pencil', 13, corrigirAtivo ? '#fff' : 'var(--fg-muted)')}
          </button>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_atdEnviarMensagem('${conversa.id}')">
            ${lc('send', 13, '#fff')} Enviar
          </button>
          <button class="btn d-btn btn-sm d-btn-sm" style="background:var(--green);color:var(--fg-on-brand);border-color:var(--green);white-space:nowrap" onclick="_atdConcluirConversa('${conversa.id}')">
            ${lc('check-circle', 13, '#fff')} Concluir
          </button>
        </div>
      </div>
    </div>
  `;

  const wrap = document.getElementById('atdMensagensWrap');
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
}

function _atdSingleCheck(color) {
  return `<svg width="14" height="10" viewBox="0 0 14 10" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 5L5 9L13 1" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function _atdDoubleCheck(color) {
  return `<svg width="18" height="10" viewBox="0 0 18 10" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 5L5 9L13 1" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 5L9 9L17 1" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function _atdFmtNum(n) {
  if (n == null) return '—';
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace('.0', '') + 'M';
  if (n >= 1000)    return (n / 1000).toFixed(1).replace('.0', '') + 'K';
  return String(n);
}

function _atdTagsHeaderHtml(conversaId) {
  const marcadas = _atdState.todasTags.filter(t => _atdState.tagsConversaAtual.includes(t.id));
  const chips = marcadas.map(t =>
    `<span style="background:${t.cor||'var(--purple)'};color:var(--fg-on-brand);font-size:var(--text-2xs);font-weight:600;padding:2px 9px;border-radius:var(--radius-selector);cursor:pointer;line-height:18px"
      title="Clique para remover tag" onclick="_atdToggleTag('${conversaId}','${t.id}')">${t.nome}</span>`
  ).join('');
  const btnAdd = `<button onclick="_atdAbrirTagPickerHeader('${conversaId}')"
    style="background:none;border:1px dashed var(--border);border-radius:var(--radius-selector);padding:1px 8px;font-size:var(--text-2xs);color:var(--fg-subtle);cursor:pointer;display:flex;align-items:center;gap:3px;line-height:18px">
    ${lc('plus', 9, 'currentColor')} tag
  </button>`;
  return chips + btnAdd;
}

function _atdRenderTagsHeader(conversaId) {
  const el = document.getElementById('atdHeaderTags');
  if (el) el.innerHTML = _atdTagsHeaderHtml(conversaId);
}

function _atdAbrirTagPickerHeader(conversaId) {
  const el = document.getElementById('atdHeaderTags');
  if (!el || !_atdState.todasTags.length) return;

  const existeDropdown = document.getElementById('atdTagPickerDropdown');
  if (existeDropdown) { existeDropdown.remove(); return; }

  const dropdown = document.createElement('div');
  dropdown.id = 'atdTagPickerDropdown';
  dropdown.style.cssText = `position:absolute;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-field);box-shadow:var(--shadow-md);padding:6px;z-index:200;display:flex;flex-wrap:wrap;gap:4px;max-width:260px`;

  dropdown.innerHTML = _atdState.todasTags.map(t => {
    const ativa = _atdState.tagsConversaAtual.includes(t.id);
    return `<span style="background:${ativa ? (t.cor||'var(--purple)') : 'transparent'};color:${ativa ? '#fff' : (t.cor||'var(--purple)')};border:1px solid ${t.cor||'var(--purple)'};font-size:var(--text-2xs);font-weight:600;padding:2px 9px;border-radius:var(--radius-selector);cursor:pointer;line-height:18px"
      onclick="_atdToggleTag('${conversaId}','${t.id}');document.getElementById('atdTagPickerDropdown')?.remove()">${t.nome}</span>`;
  }).join('');

  const rect = el.getBoundingClientRect();
  const chat = document.getElementById('atdChatAtivo');
  const chatRect = chat.getBoundingClientRect();
  dropdown.style.top = (rect.bottom - chatRect.top + 4) + 'px';
  dropdown.style.left = (rect.left - chatRect.left) + 'px';
  chat.style.position = 'relative';
  chat.appendChild(dropdown);

  const fechar = (e) => { if (!dropdown.contains(e.target)) { dropdown.remove(); document.removeEventListener('click', fechar); } };
  setTimeout(() => document.addEventListener('click', fechar), 10);
}

function _atdToggleNotaInterna(conversaId) {
  _atdState.modoNotaInterna = !_atdState.modoNotaInterna;
  const btn = document.getElementById('atdBtnNotaInterna');
  const campo = document.getElementById('atdCampoTexto');
  if (_atdState.modoNotaInterna) {
    btn.classList.add('active-nota');
    btn.style.background = 'var(--warning-bg)';
    campo.placeholder = 'Nota interna — não vai pro cliente...';
    campo.style.background = 'var(--warning-bg)';
  } else {
    btn.classList.remove('active-nota');
    btn.style.background = '';
    campo.placeholder = 'Digite sua resposta... (/ pra respostas rápidas)';
    campo.style.background = '';
  }
  campo.focus();
}

function _atdCampoOnInput() {
  const campo = document.getElementById('atdCampoTexto');
  const dropdown = document.getElementById('atdRespostasRapidasDropdown');
  if (!campo || !dropdown) return;
  const valor = campo.value;

  if (!valor.startsWith('/')) { dropdown.style.display = 'none'; return; }

  const termo = valor.slice(1).toLowerCase();
  const opcoes = _atdState.respostasRapidas.filter(r => r.atalho.toLowerCase().includes(termo));

  if (!opcoes.length) { dropdown.style.display = 'none'; return; }

  dropdown.style.display = 'block';
  dropdown.innerHTML = opcoes.map(r => `
    <div style="padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border)" onmouseenter="this.style.background='var(--bg-hover)'" onmouseleave="this.style.background=''"
      onclick="_atdInserirRespostaRapida(${JSON.stringify(r.conteudo).replace(/"/g, '&quot;')})">
      <div style="font-weight:700;font-size:var(--text-xs);color:var(--purple)">${r.atalho}</div>
      <div style="font-size:var(--text-xs);color:var(--fg-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.titulo}</div>
    </div>`).join('');
}

function _atdToggleModoCorrecao(conversaId) {
  const ativo = !_atdState.corrigirAtivoPorConversa[conversaId];
  _atdState.corrigirAtivoPorConversa[conversaId] = ativo;

  const btn = document.getElementById('atdBtnCorrecaoAuto');
  if (btn) {
    btn.style.background = ativo ? 'var(--purple)' : '';
    btn.title = ativo ? 'Correção automática ATIVADA — sua mensagem é corrigida ao enviar. Clique para desativar' : 'Correção automática DESATIVADA — clique para ativar';
    btn.innerHTML = lc('pencil', 14, ativo ? '#fff' : 'var(--fg-muted)');
  }
}

async function _atdGerarResposta(conversaId) {
  const campo = document.getElementById('atdCampoTexto');
  const btn = document.getElementById('atdBtnGerarResposta');
  if (!campo || !btn) return;

  btn.disabled = true;
  const iconeOriginal = btn.innerHTML;
  btn.innerHTML = lc('hourglass', 14, 'var(--purple)');

  try {
    const res = await fetch(`${VTP_SUPABASE_URL}/functions/v1/gerar-resposta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
      body: JSON.stringify({ conversa_id: conversaId }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(_atdErroJson(json));
    campo.value = json.resposta;
    campo.focus();
  } catch (e) {
    if (typeof toast === 'function') toast('Não foi possível gerar a resposta: ' + e.message, 'err');
    else console.error('[atendimento] gerar-resposta:', e);
  } finally {
    btn.disabled = false;
    btn.innerHTML = iconeOriginal;
  }
}

function _atdInserirRespostaRapida(conteudo) {
  const campo = document.getElementById('atdCampoTexto');
  campo.value = conteudo;
  document.getElementById('atdRespostasRapidasDropdown').style.display = 'none';
  campo.focus();
}

async function _atdRenderPainel(conversa) {
  const c = conversa.atd_contatos || {};
  const nome = c.nome || c.telefone || 'Sem nome';
  const pedido = conversa.pedido_data;
  const painel = document.getElementById('atdPainelContato');

  // Cabeçalho e pedido vinculado imediatos (sem esperar histórico)
  const avatarHtml = c.avatar_url
    ? `<img src="${c.avatar_url}" style="width:56px;height:56px;border-radius:50%;object-fit:cover;margin:0 auto 8px;display:block">`
    : `<span style="width:56px;height:56px;border-radius:50%;background:var(--purple);color:var(--fg-on-brand);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:var(--text-xl);margin:0 auto 8px">${nome.charAt(0).toUpperCase()}</span>`;

  const pedidoVinculadoHtml = pedido ? `
    <div style="padding:12px 14px;border-bottom:1px solid var(--border)">
      <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:6px">Pedido vinculado</div>
      <div style="font-size:var(--text-sm);color:var(--text);font-weight:700">#${pedido.display_id ?? '—'}</div>
      <div style="font-size:var(--text-xs);color:var(--fg-muted)">${({'CONCLUDED':'Concluído','CLOSED':'Concluído','CANCELLED':'Cancelado','CANCELED':'Cancelado','CANCELLED_BY_RESTAURANT':'Cancelado','PLACED':'Recebido','CONFIRMED':'Confirmado','RELEASED':'Liberado','DISPATCHED':'Em entrega','READY':'Pronto','DELIVERING':'Em entrega','PENDING':'Pendente'}[(pedido.status||'').toUpperCase()] || pedido.status || '')}</div>
      ${pedido.total ? `<div style="font-size:var(--text-sm);color:var(--text);font-weight:700;margin-top:2px">R$ ${Number(pedido.total).toFixed(2)}</div>` : ''}
      ${pedido.delivery_address ? `
        <button class="btn d-btn btn-ghost d-btn-ghost" style="margin-top:8px;width:100%;font-size:var(--text-xs)" onclick="_atdAbrirEndereco(${JSON.stringify(pedido.delivery_address).replace(/"/g, '&quot;')})">
          ${lc('map-pin', 13, 'var(--purple)')} Ver endereço de entrega
        </button>` : ''}
    </div>` : '';

  painel.innerHTML = `
    <div style="padding:18px 14px;border-bottom:1px solid var(--border);text-align:center">
      ${avatarHtml}
      <div style="font-weight:800;color:var(--text);font-size:var(--text-sm)">${nome}</div>
      <div style="font-size:var(--text-xs);color:var(--fg-subtle);display:flex;align-items:center;justify-content:center;gap:4px;margin-top:3px">
        ${lc('phone', 11, 'currentColor')} ${c.telefone || '—'}
      </div>
    </div>
    ${pedidoVinculadoHtml}
    <div id="atdPedidoVinculadoAuto" style="display:none;padding:12px 14px;border-bottom:1px solid var(--border)"></div>
    <div id="atdHistoricoCliente" style="padding:12px 14px">
      <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">
        ${lc('package', 12, 'currentColor')} Histórico no CardápioWeb
      </div>
      <div style="color:var(--fg-subtle);font-size:var(--text-xs)">Carregando...</div>
    </div>
  `;

  // Carrega histórico do cliente assincronamente
  if (c.telefone) {
    _atdCarregarHistoricoCliente(c.telefone, !pedido);
  } else {
    document.getElementById('atdHistoricoCliente').innerHTML = `
      <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">
        ${lc('package', 12, 'currentColor')} Histórico no CardápioWeb
      </div>
      <div style="color:var(--fg-subtle);font-size:var(--text-xs)">Sem telefone cadastrado</div>
    `;
  }
}

async function _atdCarregarHistoricoCliente(telefone, autoLinkPedido = false) {
  const sb = _atdGetSbClient();
  const digitos = String(telefone).replace(/\D/g, '');
  const semDdi = digitos.startsWith('55') ? digitos.slice(2) : digitos;
  const comDdi = digitos.startsWith('55') ? digitos : `55${digitos}`;
  // Variantes com 9 do celular brasileiro (inserido após o DDD de 2 dígitos)
  const semDdiCom9 = semDdi.length >= 10 ? semDdi.slice(0,2) + '9' + semDdi.slice(2) : semDdi;
  const comDdiCom9 = `55${semDdiCom9}`;

  const variantes = [...new Set([semDdi, comDdi, semDdiCom9, comDdiCom9])];
  const filtro = variantes.map(v => `customer_phone.eq.${v}`).join(',');

  const { data: pedidos } = await sb
    .from('cw_pedidos')
    .select('id, display_id, status, total, items, cw_created_at, customer_name, delivery_address, order_type, sales_channel')
    .or(filtro)
    .order('cw_created_at', { ascending: false })
    .limit(20);

  const el = document.getElementById('atdHistoricoCliente');
  if (!el) return;

  if (!pedidos || pedidos.length === 0) {
    el.innerHTML = `
      <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">
        ${lc('package', 12, 'currentColor')} Histórico no CardápioWeb
      </div>
      <div style="color:var(--fg-subtle);font-size:var(--text-xs)">Nenhum pedido encontrado</div>`;
    return;
  }

  // Auto-link: se a conversa não tem pedido vinculado manualmente, mostra o pedido mais recente
  if (autoLinkPedido && pedidos.length > 0) {
    const p0 = pedidos[0];
    const elVinculado = document.getElementById('atdPedidoVinculadoAuto');
    if (elVinculado) {
      const dataP0 = p0.cw_created_at ? new Date(p0.cw_created_at).toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit', year:'2-digit' }) : '';
      elVinculado.innerHTML = `
        <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:6px">
          ${lc('package', 11, 'currentColor')} Pedido mais recente
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <span style="font-size:var(--text-sm);color:var(--text);font-weight:700">#${p0.display_id ?? '—'}</span>
          <span style="font-size:var(--text-xs);color:var(--fg-subtle)">${dataP0}</span>
        </div>
        <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:1px">${({'CONCLUDED':'Concluído','CLOSED':'Concluído','CANCELLED':'Cancelado','CANCELED':'Cancelado','CANCELLED_BY_RESTAURANT':'Cancelado','PLACED':'Recebido','CONFIRMED':'Confirmado','RELEASED':'Liberado','DISPATCHED':'Em entrega','READY':'Pronto','DELIVERING':'Em entrega','PENDING':'Pendente'}[(p0.status||'').toUpperCase()] || p0.status || '')} ${p0.total ? `· R$ ${Number(p0.total).toFixed(2)}` : ''}</div>
        ${p0.delivery_address ? `
          <button class="btn d-btn btn-ghost d-btn-ghost" style="margin-top:6px;width:100%;font-size:var(--text-xs)" onclick="_atdAbrirEndereco(${JSON.stringify(p0.delivery_address).replace(/"/g, '&quot;')})">
            ${lc('map-pin', 12, 'var(--purple)')} Ver endereço de entrega
          </button>` : ''}
      `;
      elVinculado.style.display = '';
    }
  }

  const totalGasto = pedidos.reduce((s, p) => s + (Number(p.total) || 0), 0);
  const ticketMedio = totalGasto / pedidos.length;

  const linhas = pedidos.slice(0, 10).map((p, idx) => {
    const data = p.cw_created_at ? new Date(p.cw_created_at).toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' }) : '—';
    const valor = p.total ? `R$ ${Number(p.total).toFixed(2)}` : '—';
    const _cwStatusUp = (p.status || '').toUpperCase();
    const _cwStatusPt = { 'CONCLUDED':'Concluído','CLOSED':'Concluído','CANCELLED':'Cancelado','CANCELED':'Cancelado','CANCELLED_BY_RESTAURANT':'Cancelado','PLACED':'Recebido','CONFIRMED':'Confirmado','RELEASED':'Liberado','DISPATCHED':'Em entrega','READY':'Pronto','DELIVERING':'Em entrega','PENDING':'Pendente','PROCESSING':'Processando' };
    const _cwStatusCores = { 'CONCLUDED':'var(--green)','CLOSED':'var(--green)','CANCELLED':'var(--danger-fg)','CANCELED':'var(--danger-fg)','CANCELLED_BY_RESTAURANT':'var(--danger-fg)','PLACED':'var(--warning-fg)','CONFIRMED':'var(--purple)','RELEASED':'var(--purple)','DISPATCHED':'var(--warning-fg)','READY':'var(--green)','DELIVERING':'var(--warning-fg)' };
    const statusCor = _cwStatusCores[_cwStatusUp] || 'var(--fg-subtle)';
    const statusPt = _cwStatusPt[_cwStatusUp] || p.status || '—';

    // Detalhe expandível dos itens
    let detalhesHtml = '';
    if (Array.isArray(p.items) && p.items.length > 0) {
      const linhasItens = p.items.map(i => {
        const nome = i.name || i.item?.name || i.description || '—';
        const qtd = i.quantity || 1;
        const preco = i.unit_price != null ? `R$ ${Number(i.unit_price).toFixed(2)}` : (i.unitPrice != null ? `R$ ${Number(i.unitPrice).toFixed(2)}` : (i.total_price != null ? `R$ ${Number(i.total_price).toFixed(2)}` : ''));
        const obs = i.observation || i.observations || i.notes || '';

        // CardápioWeb: options[] flat, cada opção tem option_group_name — agrupa por grupo
        let saboresHtml = '';
        if (Array.isArray(i.options) && i.options.length > 0) {
          const gruposMap = {};
          i.options.forEach(o => {
            const g = o.option_group_name || 'Opcionais';
            if (!gruposMap[g]) gruposMap[g] = [];
            gruposMap[g].push(o);
          });
          saboresHtml = Object.entries(gruposMap).map(([grupo, opts]) => {
            const itens = opts.map(o => {
              const preco = o.unit_price > 0 ? ` <span style="color:var(--fg-muted)">+R$${Number(o.unit_price).toFixed(2)}</span>` : '';
              return `<span>${o.name}${preco}</span>`;
            }).join('<span style="color:var(--border)"> · </span>');
            return `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:2px"><span style="font-weight:600">${grupo}:</span> ${itens}</div>`;
          }).join('');
        }

        return `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--border)">
          <div style="flex:1;min-width:0">
            <span style="font-size:var(--text-2xs);color:var(--text)">${qtd}× ${nome}</span>
            ${saboresHtml}
            ${obs ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:1px;font-style:italic">${obs}</div>` : ''}
          </div>
          ${preco ? `<span style="font-size:var(--text-2xs);color:var(--fg-muted);white-space:nowrap">${preco}</span>` : ''}
        </div>`;
      }).join('');
      const endHtml = p.delivery_address ? (() => {
        const a = typeof p.delivery_address === 'string' ? JSON.parse(p.delivery_address) : p.delivery_address;
        const linha = [a.street_name, a.street_number, a.neighborhood, a.city].filter(Boolean).join(', ');
        return linha ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:6px;padding-top:6px;border-top:1px solid var(--border)">${lc('map-pin',10,'currentColor')} ${linha}</div>` : '';
      })() : '';
      const canalLabel = { 'WHATSAPP': 'WhatsApp', 'IFOOD': 'iFood', 'SITE': 'Site', 'INSTAGRAM': 'Instagram', 'RAPPI': 'Rappi', 'UBER_EATS': 'Uber Eats' }[p.sales_channel] || p.sales_channel || '';
      const orderTypePt = { 'DELIVERY': 'Entrega', 'TAKEOUT': 'Retirada', 'INDOOR': 'Mesa', 'TABLE': 'Mesa', 'DINE_IN': 'Mesa', 'SCHEDULED': 'Agendado', 'CATALOG': 'Catálogo' }[p.order_type] || p.order_type || '';
      detalhesHtml = `
        <div id="atdPedDetalhe_${idx}" style="display:none;margin-top:6px;padding:8px;background:var(--bg-subtle);border-radius:var(--radius-sm)">
          ${canalLabel ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-bottom:6px;font-weight:600;">${canalLabel}${orderTypePt ? ` · ${orderTypePt}` : ''}</div>` : ''}
          ${linhasItens}
          ${endHtml}
        </div>`;
    }

    const temDetalhe = detalhesHtml !== '';
    return `
      <div style="padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="display:flex;justify-content:space-between;align-items:center;${temDetalhe ? 'cursor:pointer' : ''}"
          ${temDetalhe ? `onclick="const d=document.getElementById('atdPedDetalhe_${idx}');d.style.display=d.style.display==='none'?'block':'none'"` : ''}>
          <div style="display:flex;align-items:center;gap:5px">
            <span style="font-size:var(--text-xs);font-weight:700;color:var(--text)">#${p.display_id || p.id?.slice(0,6)}</span>
            <span style="font-size:var(--text-2xs);color:${statusCor};font-weight:600">${statusPt}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:var(--text-xs);font-weight:700;color:var(--text)">${valor}</span>
            <span style="font-size:var(--text-2xs);color:var(--fg-subtle)">${data}</span>
            ${temDetalhe ? lc('chevron-down', 11, 'var(--fg-subtle)') : ''}
          </div>
        </div>
        ${detalhesHtml}
      </div>`;
  }).join('');

  el.innerHTML = `
    <div style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);margin-bottom:8px">
      ${lc('package', 12, 'currentColor')} Histórico no CardápioWeb
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:10px;text-align:center">
      <div style="background:var(--bg-subtle);border-radius:var(--radius-field);padding:8px 4px">
        <div style="font-size:var(--text-base);font-weight:800;color:var(--purple)">${pedidos.length}</div>
        <div style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:700;">Pedidos</div>
      </div>
      <div style="background:var(--bg-subtle);border-radius:var(--radius-field);padding:8px 4px">
        <div style="font-size:var(--text-sm);font-weight:800;color:var(--text)">R$${ticketMedio.toFixed(0)}</div>
        <div style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:700;">Ticket médio</div>
      </div>
      <div style="background:var(--bg-subtle);border-radius:var(--radius-field);padding:8px 4px">
        <div style="font-size:var(--text-sm);font-weight:800;color:var(--text)">R$${totalGasto.toFixed(0)}</div>
        <div style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:700;">Total gasto</div>
      </div>
    </div>
    <div>${linhas}</div>
    ${pedidos.length > 10 ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);text-align:center;padding-top:6px">+${pedidos.length - 10} pedidos anteriores</div>` : ''}
  `;
}

async function _atdToggleTag(conversaId, tagId) {
  const sb = _atdGetSbClient();
  const jaTemTag = _atdState.tagsConversaAtual.includes(tagId);

  if (jaTemTag) {
    const { error } = await sb.from('atd_conversa_tags').delete().eq('conversa_id', conversaId).eq('tag_id', tagId);
    if (error) { toast('Erro ao remover tag', 'err'); return; }
    _atdState.tagsConversaAtual = _atdState.tagsConversaAtual.filter(id => id !== tagId);
  } else {
    const user = getCurrentUser();
    const { error } = await sb.from('atd_conversa_tags').insert({
      conversa_id: conversaId,
      tag_id: tagId,
      origem: 'manual',
      atendente_id: user?.id ?? null,
      confirmada: true,
    });
    if (error) { toast('Erro ao adicionar tag', 'err'); return; }
    _atdState.tagsConversaAtual.push(tagId);
  }

  const chip = document.querySelector(`.atd-tag-chip[data-tag-id="${tagId}"]`);
  if (chip) {
    const tag = _atdState.todasTags.find(t => t.id === tagId);
    const cor = tag?.cor || 'var(--purple)';
    const ativa = _atdState.tagsConversaAtual.includes(tagId);
    chip.style.background = ativa ? cor : 'transparent';
    chip.style.color = ativa ? '#fff' : cor;
  }
  _atdRenderTagsHeader(conversaId);
}

function _atdAbrirEndereco(addr) {
  if (addr.latitude && addr.longitude) {
    window.open(`https://maps.google.com/?q=${addr.latitude},${addr.longitude}`, '_blank');
  } else {
    const partes = [addr.street, addr.number, addr.neighborhood, addr.city, addr.state].filter(Boolean).join(', ');
    window.open(`https://maps.google.com/?q=${encodeURIComponent(partes)}`, '_blank');
  }
}

// ══════════════════════════════════════════════════════════════
// ENVIAR / CONCLUIR
// ══════════════════════════════════════════════════════════════

async function _atdEnviarMensagem(conversaId) {
  // Se estava em "Concluídos", guarda para mover APÓS o envio (evita duplicata visual)
  const eraConcluido = _atdState.viewMode === 'concluidos';

  // Se há arquivo pendente (e sem texto), envia o arquivo
  if (_atdArquivoPendente && _atdArquivoPendente.conversaId === conversaId) {
    const campo = document.getElementById('atdCampoTexto');
    if (!campo?.value.trim()) {
      const { file } = _atdArquivoPendente;
      _atdCancelarAnexo();
      await _atdUploadArquivo(conversaId, file);
      if (eraConcluido) _atdMudarParaAtivos(conversaId);
      return;
    }
  }

  const campo = document.getElementById('atdCampoTexto');
  let texto = campo?.value.trim();
  if (!texto) return;

  const user = getCurrentUser();
  const visibilidade = _atdState.modoNotaInterna ? 'interna' : 'publica';
  campo.value = '';
  campo.disabled = true;
  document.getElementById('atdRespostasRapidasDropdown')?.style && (document.getElementById('atdRespostasRapidasDropdown').style.display = 'none');

  if (visibilidade === 'publica' && _atdState.corrigirAtivoPorConversa[conversaId]) {
    try {
      const resCorrecao = await fetch(`${VTP_SUPABASE_URL}/functions/v1/corrigir-mensagem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
        body: JSON.stringify({ texto }),
      });
      const jsonCorrecao = await resCorrecao.json();
      if (resCorrecao.ok && jsonCorrecao.corrigido) texto = jsonCorrecao.corrigido;
    } catch (e) {
      console.warn('[atendimento] correção automática falhou, enviando texto original:', e);
    }
  }

  try {
    const res = await _atdFetch(`${VTP_SUPABASE_URL}/functions/v1/enviar-mensagem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversa_id: conversaId, texto, atendente_id: user?.id ?? null, visibilidade }),
    });
    const json = await res.json();
    console.log('[atd-enviar] status:', res.status, '| body:', JSON.stringify(json));
    if (!res.ok) throw new Error(_atdErroJson(json));
    // Se veio de Concluídos, troca aba agora (envio confirmado → status já foi atualizado no backend)
    if (eraConcluido) {
      _atdMudarParaAtivos(conversaId);
    } else {
      // Atualiza state local imediatamente (evita desaparecer do filtro)
      const convLocal = _atdState.conversas.find(c => c.id === conversaId);
      if (convLocal && visibilidade === 'publica') {
        convLocal.ultima_mensagem = { texto, origem: 'atendente' };
        if (user?.id) convLocal.atendente_id = user.id;
      }
      _atdRenderLista();
    }
    await _atdAbrirConversa(conversaId);
  } catch (e) {
    console.error('[atd-enviar] erro completo:', e.message);
    toast('Erro ao enviar mensagem: ' + e.message, 'err');
  } finally {
    campo.disabled = false;
    campo.focus();
  }
}

async function _atdConcluirConversa(conversaId) {
  const user = getCurrentUser();
  const sb = _atdGetSbClient();
  const { error } = await sb.from('atd_conversas').update({
    status: 'concluida',
    concluida_em: new Date().toISOString(),
    concluida_por_id: user?.id ?? null,
  }).eq('id', conversaId);

  if (error) { toast('Erro ao concluir conversa', 'err'); return; }
  toast('Conversa concluída!', 'ok');
  _atdState.conversaAtivaId = null;
  _atdVoltarLista();
  document.getElementById('atdChatVazio').style.display = 'flex';
  document.getElementById('atdChatAtivo').style.display  = 'none';
  document.getElementById('atdPainelContato').style.display = 'none';
  _atdCarregarConversas();
}

// ── F1: Toggle bot GLOBAL ─────────────────────────────────────────────────────
function _atdToggleBotGlobal() {
  const ativo = _atdState.botGlobalAtivo;
  const titulo = ativo ? 'Desativar respostas automáticas?' : 'Ativar respostas automáticas?';
  const msg    = ativo
    ? 'O bot vai parar de responder automaticamente. As conversas precisarão de atenção manual.'
    : 'O bot vai responder automaticamente todas as mensagens recebidas. Você será alertado se precisar intervir.';
  const btnLabel = ativo ? 'Sim, desativar' : 'Sim, ativar';
  const btnClass = ativo ? 'btn-red' : 'btn-primary';

  const modal = document.createElement('div');
  modal.style = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:2000;padding:20px';
  modal.innerHTML = `
    <div style="background:var(--bg-elevated);border-radius:var(--radius-box);width:100%;max-width:380px;padding:24px;box-shadow:var(--shadow-popover)">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
        <span style="color:${ativo ? 'var(--danger-fg)' : 'var(--purple)'}">
          ${lc('cpu', 20, 'currentColor')}
        </span>
        <div style="font-size:var(--text-base);font-weight:800;color:var(--text)">${titulo}</div>
      </div>
      <div style="font-size:var(--text-sm);color:var(--fg-muted);line-height:1.5;margin-bottom:20px">${msg}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" onclick="this.closest('[style*=fixed]').remove()">Cancelar</button>
        <button class="btn d-btn ${btnClass}" style="font-size:var(--text-xs)" onclick="_atdConfirmarToggleBot(${!ativo}); this.closest('[style*=fixed]').remove()">${btnLabel}</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

function _atdConfirmarToggleBot(novoEstado) {
  _atdState.botGlobalAtivo = novoEstado;
  if (novoEstado) {
    localStorage.setItem('atd_bot_global', '1');
    toast('Respostas automáticas ativadas', 'ok');
  } else {
    localStorage.removeItem('atd_bot_global');
    toast('Respostas automáticas desativadas', 'info');
  }
  _atdRenderInbox();
}

// ── F2: Assumir conversa (limpa alerta humano) ────────────────────────────────
async function _atdAssumirConversa(conversaId) {
  const sb = _atdGetSbClient();
  const user = getCurrentUser();
  await sb.from('atd_conversas').update({
    precisa_humano: false,
    humano_solicitado_em: null,
    atendente_id: user?.id ?? null,
    status: 'em_atendimento',
  }).eq('id', conversaId);
  const conv = _atdState.conversas.find(c => c.id === conversaId);
  if (conv) { conv.precisa_humano = false; conv.status = 'em_atendimento'; }
  toast('Você assumiu esta conversa', 'ok');
  _atdRenderLista();
  const { data: conversaAtual } = await sb.from('atd_conversas').select('*, atd_contatos(*)').eq('id', conversaId).single();
  if (conversaAtual) _atdRenderChat(conversaAtual);
}

// ── F2: Som de alerta humano (diferente do som de mensagem normal) ────────────
function _atdTocarSomAlerta() { _atdPlayWav(_atdSomAlerta); }

// ── F1+F2: Auto-resposta do bot quando chega mensagem ────────────────────────
async function _atdBotAutoResponder(conversaId) {
  const sb = _atdGetSbClient();
  try {
    const res = await fetch(`${VTP_SUPABASE_URL}/functions/v1/gerar-resposta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
      body: JSON.stringify({ conversa_id: conversaId }),
    });
    if (!res.ok) return;
    const json = await res.json();

    if (json.needs_human) {
      // Bot detectou situação que precisa de humano — aciona alerta F2
      await sb.from('atd_conversas').update({
        precisa_humano: true,
        humano_solicitado_em: new Date().toISOString(),
      }).eq('id', conversaId);
      const conv = _atdState.conversas.find(c => c.id === conversaId);
      if (conv) { conv.precisa_humano = true; conv.humano_solicitado_em = new Date().toISOString(); }
      _atdTocarSomAlerta();
      _atdRenderLista();
      // Se conversa está aberta, atualiza o banner
      if (_atdState.conversaAtivaId === conversaId) _atdAbrirConversa(conversaId);
      return;
    }

    if (json.resposta) {
      // Envia resposta automática
      const user = getCurrentUser();
      await fetch(`${VTP_SUPABASE_URL}/functions/v1/enviar-mensagem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
        body: JSON.stringify({ conversa_id: conversaId, texto: json.resposta, atendente_id: user?.id ?? null, visibilidade: 'publica' }),
      });
    }
  } catch (e) {
    console.warn('[atd-bot] falha ao auto-responder:', e);
  }
}

function _atdToggleStatusMenu(conversaId) {
  const menu = document.getElementById('atdStatusMenu');
  if (!menu) return;
  const visible = menu.style.display !== 'none';
  menu.style.display = visible ? 'none' : 'block';
  if (!visible) {
    const fechar = (e) => { if (!menu.contains(e.target)) { menu.style.display = 'none'; document.removeEventListener('click', fechar); } };
    setTimeout(() => document.addEventListener('click', fechar), 0);
  }
}

async function _atdMudarStatus(conversaId, novoStatus) {
  const menu = document.getElementById('atdStatusMenu');
  if (menu) menu.style.display = 'none';
  const sb = _atdGetSbClient();
  const { error } = await sb.from('atd_conversas').update({ status: novoStatus }).eq('id', conversaId);
  if (error) { toast('Erro ao mudar status', 'err'); return; }
  const conv = _atdState.conversas.find(c => c.id === conversaId);
  if (conv) conv.status = novoStatus;
  const LABELS = { aberta: 'Nova', em_atendimento: 'Em atendimento', aguardando_cliente: 'Aguardando cliente' };
  toast(`Status: ${LABELS[novoStatus] || novoStatus}`, 'ok');
  _atdRenderLista();
  if (conv) _atdRenderChat(conv);
}

// ══════════════════════════════════════════════════════════════
// PREVIEW E UPLOAD DE ARQUIVO (antes de enviar)
// ══════════════════════════════════════════════════════════════

let _atdArquivoPendente = null; // { conversaId, file }

function _atdPreviewArquivo(conversaId, input) {
  const file = input?.files?.[0];
  const preview = document.getElementById('atdPreviewAnexo');
  if (!file || !preview) return;
  _atdArquivoPendente = { conversaId, file };

  let icone = '📎';
  let extra = '';
  if (file.type.startsWith('image/')) {
    icone = '🖼️';
    const url = URL.createObjectURL(file);
    extra = `<img src="${url}" style="max-height:80px;max-width:160px;border-radius:var(--radius-sm);display:block;margin-top:4px;object-fit:cover">`;
  } else if (file.type.startsWith('video/')) {
    icone = '🎬';
  } else if (file.type.startsWith('audio/')) {
    icone = '🎵';
  } else if (file.type === 'application/pdf') {
    icone = '📄';
  }

  const sizeKb = (file.size / 1024).toFixed(0);
  preview.style.display = 'block';
  preview.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:8px;background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:8px 10px;font-size:var(--text-sm)">
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:5px">
          <span>${icone}</span>
          <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${file.name}</span>
          <span style="color:var(--fg-subtle);flex-shrink:0">${sizeKb} KB</span>
        </div>
        ${extra}
      </div>
      <button onclick="_atdCancelarAnexo()" title="Remover anexo" style="background:none;border:none;cursor:pointer;color:var(--fg-muted);padding:0;flex-shrink:0;font-size:var(--text-lg);line-height:1">✕</button>
    </div>`;
}

function _atdCancelarAnexo() {
  _atdArquivoPendente = null;
  const preview = document.getElementById('atdPreviewAnexo');
  if (preview) { preview.style.display = 'none'; preview.innerHTML = ''; }
  const input = document.getElementById('atdInputArquivo');
  if (input) input.value = '';
}

// EMOJI PICKER
// ══════════════════════════════════════════════════════════════

const _ATD_EMOJI_CATS = [
  { id: 'recentes', icon: '🕐', label: 'Recentes', emojis: [] },
  { id: 'smileys', icon: '😀', label: 'Smileys', emojis: ['😀','😃','😄','😁','😆','🥹','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🥸','🤩','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🫣','🤭','🫡','🤫','🤥','😶','🫠','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🫥','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','💀','💩','🤡','👹','👺','👻','👽','🤖','😺','😸','😹','😻'] },
  { id: 'gestos', icon: '👋', label: 'Gestos', emojis: ['👋','🤚','🖐️','✋','🖖','🫱','🫲','🫳','🫴','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','🫶','🤲','🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🫀','🫁','🧠','🦷','🦴','👀','👁️','👅','👄','💋','🫦'] },
  { id: 'corações', icon: '❤️', label: 'Corações', emojis: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','✡️','🔯','🪯','🛐','⛎','🆚','💮','🉐','㊙️','㊗️','🈴','🈺','🈷️','✴️','🆚','💯','✅','❌','❎','🔰','♻️','🆒','🆓','🆕','🆙','🆗','🆘','🅰️','🅱️','🆎','🅾️','🆑','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','🟤'] },
  { id: 'animais', icon: '🐶', label: 'Animais', emojis: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐻‍❄️','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🪱','🐛','🦋','🐌','🐞','🐜','🪲','🦟','🦗','🪳','🕷️','🦂','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🦣','🐘','🦛','🦏','🐪','🐫','🦒','🦘','🦬','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐕‍🦺','🐈','🐈‍⬛','🪶','🐓','🦃','🦤','🦚','🦜','🦢','🦩','🕊️','🐇','🦝','🦨','🦡','🦫','🦦','🦥','🐁','🐀','🐿️','🦔'] },
  { id: 'comida', icon: '🍕', label: 'Comida', emojis: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶️','🫑','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧈','🥞','🧇','🥓','🥩','🍗','🍖','🌭','🍔','🍟','🍕','🫓','🥙','🧆','🌮','🌯','🫔','🥗','🥘','🫕','🥫','🍝','🍜','🍲','🍛','🍣','🍱','🥟','🦪','🍤','🍙','🍚','🍘','🍥','🥮','🍢','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍿','🍩','🍪','🌰','🥜','🍯','🧃','🥤','🧋','☕','🍵','🫖','🍶','🍺','🍻','🥂','🍷','🫗','🥃','🍸','🍹','🧉','🍾','🧊','🥄','🍴','🍽️','🥢','🧂'] },
  { id: 'viagem', icon: '✈️', label: 'Viagem', emojis: ['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚','🚛','🚜','🏍️','🛵','🛺','🚲','🛴','🛹','🛼','🚏','🛣️','🛤️','⛽','🚨','🚥','🚦','🛑','🚧','⚓','🛟','⛵','🛶','🚤','🛳️','⛴️','🛥️','🚢','✈️','🛩️','🛫','🛬','🪂','💺','🚁','🚟','🚠','🚡','🛰️','🚀','🛸','🌍','🌎','🌏','🗺️','🧭','🏔️','⛰️','🌋','🗻','🏕️','🏖️','🏜️','🏝️','🏞️','🏟️','🏛️','🏗️','🧱','🏘️','🏚️','🏠','🏡','🏢','🏣','🏤','🏥','🏦','🏨','🏩','🏪','🏫','🏬','🏭','🏯','🏰','💒','🗼','🗽','⛪','🕌','🛕','🕍','⛩️','🕋','⛲','⛺','🌁','🌃','🏙️','🌄','🌅','🌆','🌇','🌉','🌌','🎠','🎡','🎢','💈','🎪'] },
  { id: 'atividades', icon: '⚽', label: 'Atividades', emojis: ['⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🥍','🏏','🪃','🥅','⛳','🪁','🎣','🤿','🥊','🥋','🛹','🛼','🛷','⛸️','🥌','🎯','🪃','🎱','🎮','🎰','🧩','🎭','🎨','🖼️','🎪','🤹','🎭','🎬','🎤','🎧','🎼','🎵','🎶','🎸','🥁','🎷','🎺','🎻','🪕','🪗','🎹','🪘','🎲','♟️','🎯','🎳'] },
  { id: 'objetos', icon: '💡', label: 'Objetos', emojis: ['📱','💻','🖥️','🖨️','⌨️','🖱️','🖲️','💽','💾','💿','📀','📼','📷','📸','📹','🎥','📽️','🎞️','📞','☎️','📟','📠','📺','📻','🧭','⏱️','⏲️','⏰','🕰️','⌛','⏳','📡','🔋','🪫','🔌','💡','🔦','🕯️','🪔','🧯','🛢️','💰','💴','💵','💶','💷','💸','💳','🪙','💹','📊','📈','📉','🗂️','📁','📂','🗃️','🗄️','🗑️','🔒','🔓','🔏','🔐','🔑','🗝️','🔨','🪓','⛏️','⚒️','🛠️','🗡️','⚔️','🔫','🪃','🏹','🛡️','🪚','🔧','🪛','🔩','⚙️','🗜️','⚖️','🦯','🔗','⛓️','🪝','🧲','🪜','🧪','🧫','🧬','🔭','🔬','🩺','💊','🩹','🩼','🩻','🚪','🪞','🪟','🛋️','🪑','🚽','🪠','🚿','🛁','🪤','🪒','🧴','🧷','🧹','🧺','🧻','🪣','🧼','🫧','🪥','🧽','🧯','🛒','🚪','🗺️','🎁','🎀','🎊','🎉','🎈','🎏','🎐','🧧','🎎','🎑','🧨','✨','🎇','🎆','🎋','🎍'] },
  { id: 'simbolos', icon: '💯', label: 'Símbolos', emojis: ['❤️','🔥','⭐','✨','💯','✅','❌','⚠️','🔔','📢','💬','💭','❓','❗','➕','➖','➗','✖️','♾️','💲','💱','🔁','🔂','▶️','⏸️','⏹️','⏺️','⏭️','⏮️','⏩','⏪','🔀','🔃','🎵','🔇','🔈','🔉','🔊','📣','🔕','🔅','🔆','📳','📴','📵','📶','🈶','🈚','🈸','🈺','🈷️','✴️','🆚','💮','🉐','㊙️','㊗️','🈴','🈹','🈲','🅰️','🅱️','🆎','🆑','🅾️','🆘','❎','🆗','🆙','🆒','🆕','🆓','0️⃣','1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟','🔠','🔡','🔢','🔣','🔤','🅿️','🈳','🚾','♿','🚹','🚺','🚼','🛺','🚻','🚮','🚰','🚹','🚺','🛗','🪧','⚕️','♻️','⚜️','🔱','📛','🔰','⭕','✅','☑️','✔️','❎','〽️','⚡','🔶','🔷','🔸','🔹','🔺','🔻','💠','🔘','🔳','🔲'] },
];
let _atdEmojiCatAtual = 'smileys';
let _atdEmojiRecentes = JSON.parse(localStorage.getItem('vtp_emoji_recentes') || '[]');

function _atdToggleEmojiPicker() {
  const picker = document.getElementById('atdEmojiPicker');
  if (!picker) return;
  const isOpen = picker.style.display !== 'none';
  if (isOpen) { picker.style.display = 'none'; return; }
  _atdRenderEmojiPicker(picker);
  picker.style.display = 'block';
  picker.querySelector('.atd-emoji-busca')?.focus();
  const close = (e) => {
    if (!picker.contains(e.target) && !e.target.closest('[title="Inserir emoji"]')) {
      picker.style.display = 'none';
      document.removeEventListener('click', close, true);
    }
  };
  setTimeout(() => document.addEventListener('click', close, true), 0);
}

function _atdRenderEmojiPicker(picker) {
  const cats = _ATD_EMOJI_CATS.map(c => c.id === 'recentes' ? { ...c, emojis: _atdEmojiRecentes.slice(0, 27) } : c);
  picker.innerHTML = `
    <div style="padding:8px 8px 0">
      <input class="atd-emoji-busca inp d-input" placeholder="🔍 Buscar emoji..." style="width:100%;box-sizing:border-box;padding:5px 8px;font-size:var(--text-sm);height:30px"
        oninput="_atdEmojiSearch(this.value)">
    </div>
    <div style="display:flex;gap:2px;padding:6px 8px;border-bottom:1px solid var(--border);overflow-x:auto">
      ${cats.map(c => `<button title="${c.label}" onclick="_atdEmojiSetCat('${c.id}')"
        style="background:${_atdEmojiCatAtual===c.id?'var(--purple-xlight)':'none'};border:none;cursor:pointer;font-size:var(--text-lg);padding:4px 6px;border-radius:var(--radius-sm);flex-shrink:0" id="atdEmojiTab_${c.id}">${c.icon}</button>`).join('')}
    </div>
    <div id="atdEmojiGrid" style="padding:6px 8px;height:200px;overflow-y:auto">
      ${_atdEmojiRenderGrid(cats)}
    </div>`;
}

function _atdEmojiRenderGrid(cats) {
  const cat = cats.find(c => c.id === _atdEmojiCatAtual);
  const emojis = cat?.emojis || [];
  if (!emojis.length) return `<div style="color:var(--fg-subtle);font-size:var(--text-sm);text-align:center;padding:32px 0">Nenhum recente ainda</div>`;
  return `<div style="display:grid;grid-template-columns:repeat(9,1fr);gap:2px">
    ${emojis.map(e => `<button onclick="_atdInsertEmoji('${e}')" title="${e}"
      style="background:none;border:none;cursor:pointer;font-size:var(--text-xl);padding:3px;border-radius:var(--radius-sm);line-height:1;transition:background .1s" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background='none'">${e}</button>`).join('')}
  </div>`;
}

function _atdEmojiSetCat(catId) {
  _atdEmojiCatAtual = catId;
  const picker = document.getElementById('atdEmojiPicker');
  if (!picker) return;
  picker.querySelectorAll('[id^="atdEmojiTab_"]').forEach(btn => {
    btn.style.background = btn.id === `atdEmojiTab_${catId}` ? 'var(--purple-xlight)' : 'none';
  });
  const cats = _ATD_EMOJI_CATS.map(c => c.id === 'recentes' ? { ...c, emojis: _atdEmojiRecentes.slice(0, 27) } : c);
  document.getElementById('atdEmojiGrid').innerHTML = _atdEmojiRenderGrid(cats);
}

function _atdEmojiSearch(termo) {
  const grid = document.getElementById('atdEmojiGrid');
  if (!grid) return;
  if (!termo.trim()) {
    const cats = _ATD_EMOJI_CATS.map(c => c.id === 'recentes' ? { ...c, emojis: _atdEmojiRecentes.slice(0, 27) } : c);
    grid.innerHTML = _atdEmojiRenderGrid(cats);
    return;
  }
  // Busca simples: mostra todos que incluem o termo como substring do próprio emoji (unicode) —
  // não temos nomes em pt, então mostra todos os emojis de todas as categorias filtrados por posição
  const todos = _ATD_EMOJI_CATS.flatMap(c => c.emojis);
  const encontrados = todos.filter((e, i, arr) => arr.indexOf(e) === i); // sem dups
  grid.innerHTML = `<div style="display:grid;grid-template-columns:repeat(9,1fr);gap:2px">
    ${encontrados.map(e => `<button onclick="_atdInsertEmoji('${e}')" title="${e}"
      style="background:none;border:none;cursor:pointer;font-size:var(--text-xl);padding:3px;border-radius:var(--radius-sm);line-height:1" onmouseover="this.style.background='var(--surface2)'" onmouseout="this.style.background='none'">${e}</button>`).join('')}
  </div>`;
}

function _atdInsertEmoji(emoji) {
  const campo = document.getElementById('atdCampoTexto');
  if (!campo) return;
  const start = campo.selectionStart ?? campo.value.length;
  const end = campo.selectionEnd ?? campo.value.length;
  campo.value = campo.value.slice(0, start) + emoji + campo.value.slice(end);
  campo.selectionStart = campo.selectionEnd = start + [...emoji].length;
  campo.focus();
  // Registra recente
  _atdEmojiRecentes = [emoji, ..._atdEmojiRecentes.filter(e => e !== emoji)].slice(0, 27);
  try { localStorage.setItem('vtp_emoji_recentes', JSON.stringify(_atdEmojiRecentes)); } catch {}
  document.getElementById('atdEmojiPicker').style.display = 'none';
}

// UPLOAD DE ARQUIVO
// ══════════════════════════════════════════════════════════════

async function _atdUploadArquivo(conversaId, input) {
  // Aceita tanto <input type="file"> quanto { files: [File] }
  const file = (input instanceof File) ? input : input?.files?.[0];
  if (!file) return;
  if (!(input instanceof File)) input.value = '';
  _atdCancelarAnexo();

  const user = getCurrentUser();
  const sb = _atdGetSbClient();

  // Detecta tipo
  let tipo = 'documento';
  if (file.type.startsWith('image/')) tipo = 'imagem';
  else if (file.type.startsWith('audio/')) tipo = 'audio';
  else if (file.type.startsWith('video/')) tipo = 'video';

  // Feedback visual
  toast(`Enviando ${file.name}…`, 'info');

  // Upload para Supabase Storage
  const ext = file.name.split('.').pop();
  const path = `conversas/${conversaId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error: upErr } = await sb.storage.from('atd-midias').upload(path, file, { cacheControl: '3600', upsert: false });
  if (upErr) { toast('Erro no upload: ' + upErr.message, 'err'); return; }

  // URL pública assinada (1 semana)
  const { data: signedData } = await sb.storage.from('atd-midias').createSignedUrl(path, 604800);
  const url = signedData?.signedUrl;
  if (!url) { toast('Erro ao gerar URL do arquivo', 'err'); return; }

  // Envia via edge function
  const res = await _atdFetch(`${VTP_SUPABASE_URL}/functions/v1/enviar-mensagem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversa_id: conversaId, tipo, url, nome_arquivo: file.name, atendente_id: user?.id ?? null, visibilidade: 'publica' }),
  });
  const json = await res.json();
  if (!res.ok) { toast('Erro ao enviar arquivo: ' + _atdErroJson(json), 'err'); return; }

  toast(`${tipo === 'imagem' ? 'Imagem' : tipo === 'audio' ? 'Áudio' : tipo === 'video' ? 'Vídeo' : 'Arquivo'} enviado!`, 'ok');
  await _atdAbrirConversa(conversaId);
}

// ══════════════════════════════════════════════════════════════
// TRANSFERÊNCIA ENTRE ATENDENTES
// ══════════════════════════════════════════════════════════════

async function _atdAbrirTransferencia(conversaId) {
  const sb = _atdGetSbClient();
  const user = getCurrentUser();

  // Busca atendentes disponíveis (profiles com role gerente/atendente)
  const { data: perfis } = await sb
    .from('profiles')
    .select('id:vtp_user_id, nome, role') // id do vtp_users (profiles.id é o uuid do Auth)
    .in('role', ['gerente', 'atendente', 'supervisor'])
    .order('nome');

  const lista = (perfis || []).filter(p => String(p.id) !== String(user?.id));

  // Cria modal
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'atdModalTransferencia';
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

  overlay.innerHTML = `
    <div class="modal" style="max-width:400px;width:90%">
      <div class="mbox">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
          <div style="font-weight:700;font-size:var(--text-base)">${lc('users', 16, 'var(--purple)')} Transferir conversa</div>
          <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('atdModalTransferencia').remove()">${lc('x', 16, 'var(--fg-muted)')}</button>
        </div>
        ${lista.length === 0
          ? `<div style="color:var(--fg-subtle);font-size:var(--text-sm);text-align:center;padding:24px 0">Nenhum outro atendente disponível.</div>`
          : `<div style="display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto">
              ${lista.map(p => `
                <button onclick="_atdConfirmarTransferencia('${conversaId}','${p.id}','${(p.nome || '').replace(/'/g, "\\'")}')"
                  style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-field);background:var(--surface);cursor:pointer;text-align:left;width:100%">
                  <div style="width:32px;height:32px;border-radius:50%;background:var(--purple-xlight);color:var(--purple);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;font-size:var(--text-sm)">${(p.nome || '?').charAt(0).toUpperCase()}</div>
                  <div>
                    <div style="font-weight:600;font-size:var(--text-sm);color:var(--text)">${p.nome || 'Sem nome'}</div>
                    <div style="font-size:var(--text-xs);color:var(--fg-subtle);text-transform:capitalize">${p.role || ''}</div>
                  </div>
                </button>`).join('')}
            </div>`}
      </div>
    </div>`;

  document.body.appendChild(overlay);
}

async function _atdConfirmarTransferencia(conversaId, atendenteId, atendenteNome) {
  document.getElementById('atdModalTransferencia')?.remove();
  const sb = _atdGetSbClient();
  const user = getCurrentUser();

  const { error } = await sb.from('atd_conversas')
    .update({ atendente_id: atendenteId, status: 'em_atendimento' })
    .eq('id', conversaId);

  if (error) { toast('Erro ao transferir', 'err'); return; }

  // Nota interna registrando a transferência
  await sb.from('atd_mensagens').insert({
    conversa_id:  conversaId,
    origem:       'atendente',
    atendente_id: user?.id ?? null,
    visibilidade: 'interna',
    tipo:         'texto',
    conteudo:     { texto: `🔄 Conversa transferida para ${atendenteNome}.` },
  });

  toast(`Transferido para ${atendenteNome}`, 'ok');
  _atdState.conversaAtivaId = null;
  _atdVoltarLista();
  document.getElementById('atdChatVazio').style.display = 'flex';
  document.getElementById('atdChatAtivo').style.display  = 'none';
  const painel = document.getElementById('atdPainelContato');
  if (painel) painel.style.display = 'none';
  await _atdCarregarConversas();
}

// ══════════════════════════════════════════════════════════════
// REALTIME — atualiza lista/chat sem precisar recarregar
// ══════════════════════════════════════════════════════════════

function _atdAssinarRealtime() {
  const sb = _atdGetSbClient();
  if (_atdState.realtimeChannel) sb.removeChannel(_atdState.realtimeChannel);

  _atdState.realtimeChannel = sb.channel('atd-realtime')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'atd_mensagens' }, payload => {
      const msg = payload.new;
      const convId = msg?.conversa_id;

      console.log('[atd-rt] nova msg tipo:', msg?.tipo, '| convId:', convId, '| ativaId:', _atdState.conversaAtivaId, '| match:', convId === _atdState.conversaAtivaId);

      // Incrementa badge + som + título da aba (apenas se não for a conversa aberta)
      if (msg?.origem === 'cliente' && convId && convId !== _atdState.conversaAtivaId) {
        const conv = _atdState.conversas.find(c => c.id === convId);
        if (conv) {
          conv.mensagens_nao_lidas = (conv.mensagens_nao_lidas || 0) + 1;
          if (msg.conteudo?.texto) conv.ultima_mensagem = { texto: msg.conteudo.texto, origem: 'cliente' };
          _atdRenderLista();
          const totalNaoLidas = _atdState.conversas.reduce((s, c) => s + (c.mensagens_nao_lidas || 0), 0);
          if (totalNaoLidas > 0) document.title = `(${totalNaoLidas}) VTP Atendimento`;
          // F1: bot global ativo — auto-responde sem interação do atendente
          if (_atdState.botGlobalAtivo && !conv.precisa_humano) {
            _atdBotAutoResponder(convId);
          } else {
            if (conv.precisa_humano) _atdTocarSomAlerta(); else _atdTocarSom();
          }
        } else {
          // Conversa não estava na lista (nova ou recém-criada) — toca som e recarrega
          _atdTocarSom();
        }
      }

      // Se a conversa está aberta, recarrega o chat preservando o rascunho
      if (convId === _atdState.conversaAtivaId) {
        const rascunho = document.getElementById('atdCampoTexto')?.value || '';
        _atdAbrirConversa(_atdState.conversaAtivaId).then(() => {
          if (rascunho) {
            const campo = document.getElementById('atdCampoTexto');
            if (campo) { campo.value = rascunho; campo.focus(); }
          }
        });
      }

      // Recarrega lista sem trocar a conversa ativa
      _atdCarregarConversas();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'atd_conversas' }, () => {
      // Só recarrega em novas conversas, não em updates (evita re-render a cada mensagem enviada)
      _atdCarregarConversas();
    })
    .subscribe();
}

// ══════════════════════════════════════════════════════════════
// BUSCAR PEDIDO / CLIENTE — F04-B
// Mobile: volta para a lista de conversas (remove slide do chat)
function _atdVoltarLista() {
  document.querySelector('.atd-layout')?.removeAttribute('data-mobile-chat');
}

// Abre (ou cria) a conversa de WhatsApp já vinculada a um pedido do
// CardápioWeb. Caso de uso principal: motoboy não acha o endereço.
// ══════════════════════════════════════════════════════════════

const ATD_STATUS_LABELS = {
  aguardando:  'Aguardando',
  em_preparo:  'Em preparo',
  pronto:      'Pronto',
  em_rota:     'Em rota',
  entregue:    'Entregue',
};
const ATD_CANAL_LABELS = { ifood: 'iFood', '99food': '99Food', site: 'Site' };

function _atdMapStatus(rawStatus) {
  if (typeof CW_STATUS_MAP !== 'undefined') return CW_STATUS_MAP[rawStatus] || 'aguardando';
  const m = { confirmed:'aguardando', placed:'aguardando', integrated:'aguardando', preparation:'em_preparo', ready:'pronto', dispatched:'em_rota', concluded:'entregue' };
  return m[rawStatus] || 'aguardando';
}
function _atdMapCanal(salesChannel) {
  if (typeof _cwMapCanal === 'function') return _cwMapCanal(salesChannel);
  if (!salesChannel) return 'site';
  const s = String(salesChannel).toLowerCase();
  if (s.includes('ifood')) return 'ifood';
  if (s.includes('99')) return '99food';
  return 'site';
}

function _atdAbrirBuscaPedido() {
  document.getElementById('popupAtdBuscaPedido')?.remove();
  _atdState.pedidosDia = [];
  _atdState.pedidosFiltroStatus = 'todos';

  const popup = document.createElement('div');
  popup.id = 'popupAtdBuscaPedido';
  popup.className = 'overlay open';
  popup.style.zIndex = '900';
  popup.innerHTML = `
    <div class="modal" style="max-width:480px;max-height:82vh;display:flex;flex-direction:column">
      <div class="mbox" style="display:flex;flex-direction:column;flex:1;min-height:0;padding:0;overflow:hidden">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid var(--border);flex-shrink:0">
          <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-md);font-weight:700;color:var(--text)">
            ${lc('message-circle', 16, 'var(--purple)')} Iniciar conversa
          </div>
          <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="document.getElementById('popupAtdBuscaPedido').remove()">${lc('x', 16, 'var(--muted)')}</button>
        </div>

        <!-- Abas -->
        <div style="display:flex;gap:0;border-bottom:1px solid var(--border);flex-shrink:0;padding:0 20px">
          <button id="atdTabPedidos" onclick="_atdBuscaAba('pedidos')" style="padding:10px 12px;font-size:var(--text-xs);font-weight:700;border:none;background:none;cursor:pointer;color:var(--purple);border-bottom:2px solid var(--purple);margin-bottom:-1px">
            ${lc('shopping-bag', 13, 'currentColor')} Pedidos
          </button>
          <button id="atdTabClientes" onclick="_atdBuscaAba('clientes')" style="padding:10px 12px;font-size:var(--text-xs);font-weight:700;border:none;background:none;cursor:pointer;color:var(--fg-muted);border-bottom:2px solid transparent;margin-bottom:-1px">
            ${lc('users', 13, 'currentColor')} Clientes
          </button>
          <button id="atdTabManual" onclick="_atdBuscaAba('manual')" style="padding:10px 12px;font-size:var(--text-xs);font-weight:700;border:none;background:none;cursor:pointer;color:var(--fg-muted);border-bottom:2px solid transparent;margin-bottom:-1px">
            ${lc('phone', 13, 'currentColor')} Manual
          </button>
        </div>

        <!-- Aba Pedidos -->
        <div id="atdAbaPedidos" style="display:flex;flex-direction:column;flex:1;min-height:0">
          <div style="padding:14px 20px 10px;flex-shrink:0">
            <input id="atdBuscaInput" class="inp d-input" placeholder="Filtrar por nome ou número do pedido..." autocomplete="off" oninput="_atdRenderPedidos()">
            <div id="atdFiltrosStatus" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
              ${['todos', 'aguardando', 'em_preparo', 'pronto', 'em_rota', 'entregue'].map(s => `
                <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs atd-filtro-status ${s === 'todos' ? 'active' : ''}" data-status="${s}" onclick="_atdFiltrarPedidosPorStatus('${s}')">
                  ${s === 'todos' ? 'Todos' : ATD_STATUS_LABELS[s]}
                </button>`).join('')}
            </div>
          </div>
          <div id="atdBuscaResultados" style="flex:1;overflow-y:auto;padding:4px 12px 16px"></div>
        </div>

        <!-- Aba Clientes (histórico atd_contatos) -->
        <div id="atdAbaClientes" style="display:none;flex-direction:column;flex:1;min-height:0">
          <div style="padding:14px 20px 10px;flex-shrink:0">
            <input id="atdClientesBusca" class="inp d-input" placeholder="Buscar por nome ou telefone..." autocomplete="off" oninput="_atdBuscarContatos(this.value)">
          </div>
          <div id="atdClientesResultados" style="flex:1;overflow-y:auto;padding:4px 12px 16px">
            <div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">Digite para buscar no histórico de clientes.</div>
          </div>
        </div>

        <!-- Aba Manual -->
        <div id="atdAbaManual" style="display:none;padding:20px 20px 24px">
          <div class="field" style="margin-bottom:12px">
            <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">TELEFONE <span style="color:var(--red)">*</span></label>
            <input id="atdManualTelefone" class="inp d-input" placeholder="(82) 99999-9999" autocomplete="off" type="tel">
          </div>
          <div class="field" style="margin-bottom:20px">
            <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">NOME DO CLIENTE <span style="color:var(--fg-subtle);font-weight:400">(opcional)</span></label>
            <input id="atdManualNome" class="inp d-input" placeholder="Nome para identificação">
          </div>
          <div style="display:flex;justify-content:flex-end">
            <button class="btn d-btn btn-primary d-btn-primary" onclick="_atdAbrirConversaManual()">
              ${lc('message-circle', 14, '#fff')} Iniciar conversa
            </button>
          </div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });

  document.getElementById('atdBuscaResultados').innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">Carregando pedidos de hoje...</div>`;
  _atdCarregarPedidosDoDia();
}

function _atdBuscaAba(aba) {
  document.getElementById('atdAbaPedidos').style.display  = aba === 'pedidos'  ? 'flex'  : 'none';
  document.getElementById('atdAbaClientes').style.display = aba === 'clientes' ? 'flex'  : 'none';
  document.getElementById('atdAbaManual').style.display   = aba === 'manual'   ? 'block' : 'none';
  const cor = id => document.getElementById(id).style;
  ['atdTabPedidos','atdTabClientes','atdTabManual'].forEach(id => {
    const match = (id === 'atdTabPedidos' && aba === 'pedidos') || (id === 'atdTabClientes' && aba === 'clientes') || (id === 'atdTabManual' && aba === 'manual');
    cor(id).color        = match ? 'var(--purple)'              : 'var(--fg-muted)';
    cor(id).borderBottom = match ? '2px solid var(--purple)'    : '2px solid transparent';
  });
  if (aba === 'manual')   document.getElementById('atdManualTelefone')?.focus();
  if (aba === 'clientes') document.getElementById('atdClientesBusca')?.focus();
}

let _atdContatosBuscaTimer = null;
function _atdBuscarContatos(termo) {
  clearTimeout(_atdContatosBuscaTimer);
  const el = document.getElementById('atdClientesResultados');
  if (!termo || termo.trim().length < 2) {
    if (el) el.innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">Digite para buscar no histórico de clientes.</div>`;
    return;
  }
  if (el) el.innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">${lc('loader', 16, 'var(--fg-subtle)')} Buscando...</div>`;
  _atdContatosBuscaTimer = setTimeout(async () => {
    const sb = _atdGetSbClient();
    const q = termo.trim();
    console.log('[ATD] buscando contatos com termo:', q);
    const { data, error: contErr } = await sb.from('atd_contatos')
      .select('id, nome, telefone, canal_origem')
      .or(`nome.ilike.%${q}%,telefone.ilike.%${q}%`)
      .order('nome')
      .limit(30);

    console.log('[ATD] contatos data:', data?.length, 'error:', contErr);
    if (!el) return;
    if (contErr) {
      el.innerHTML = `<div style="padding:16px;color:var(--red);font-size:var(--text-sm)">Erro ao buscar: ${contErr.message}</div>`;
      return;
    }
    if (!data?.length) {
      el.innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">Nenhum cliente encontrado.</div>`;
      return;
    }
    el.innerHTML = data.map(c => `
      <div class="conv-item" style="border-radius:var(--radius-field);border-bottom:none;margin-bottom:4px" onclick='_atdAbrirConversaDePedido(${JSON.stringify({ customer_phone: c.telefone, customer_name: c.nome, display_id: null, id: null, status: null, total: null, order_type: null, delivery_address: null }).replace(/'/g,"&#39;")})'>
        <span style="width:34px;height:34px;border-radius:50%;background:var(--purple-xlight);color:var(--purple);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;font-size:var(--text-xs)">${(c.nome||'?')[0].toUpperCase()}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:var(--text-sm);color:var(--text)">${c.nome || 'Sem nome'}</div>
          <div style="font-size:var(--text-xs);color:var(--fg-subtle)">${_atdFormatarTelefoneBR(c.telefone) || c.telefone || '—'}</div>
        </div>
        ${lc('message-circle', 14, 'var(--purple)')}
      </div>`).join('');
  }, 300);
}

async function _atdAbrirConversaManual() {
  const telefoneRaw = (document.getElementById('atdManualTelefone')?.value || '').trim();
  const nome        = (document.getElementById('atdManualNome')?.value || '').trim();

  const digits = telefoneRaw.replace(/\D/g, '');
  if (digits.length < 10) { toast('Informe um número de telefone válido', 'err'); return; }

  const pedidoFake = { customer_phone: digits, customer_name: nome || null, display_id: null, id: null, status: null, total: null, order_type: null, delivery_address: null };
  document.getElementById('popupAtdBuscaPedido')?.remove();
  await _atdAbrirConversaDePedido(pedidoFake);
}

function _atdFiltrarPedidosPorStatus(status) {
  _atdState.pedidosFiltroStatus = status;
  document.querySelectorAll('#atdFiltrosStatus .atd-filtro-status').forEach(b => b.classList.toggle('active', b.dataset.status === status));
  _atdRenderPedidos();
}

async function _atdCarregarPedidosDoDia() {
  const sb = _atdGetSbClient();
  const inicioHoje = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();

  const { data, error } = await sb
    .from('cw_pedidos')
    .select('id, display_id, customer_name, customer_phone, delivery_address, status, sales_channel, total, order_type, cw_created_at')
    .gte('cw_created_at', inicioHoje)
    .order('cw_created_at', { ascending: false });

  console.log('[ATD] pedidos data:', data?.length, 'error:', error);

  const resEl = document.getElementById('atdBuscaResultados');
  if (error) {
    console.error('[ATD] erro cw_pedidos:', error);
    if (resEl) resEl.innerHTML = `<div style="padding:16px;color:var(--red);font-size:var(--text-sm)">Erro: ${error.message}</div>`;
    return;
  }

  _atdState.pedidosDia = (data || []).filter(p => p.status !== 'canceling' && p.status !== 'canceled');
  console.log('[ATD] pedidosDia após filtro:', _atdState.pedidosDia.length);
  _atdRenderPedidos();
}

function _atdRenderPedidos() {
  const resEl = document.getElementById('atdBuscaResultados');
  if (!resEl) return;

  try {

  const termo = (document.getElementById('atdBuscaInput')?.value || '').trim().toLowerCase();
  const numeroLimpo = termo.replace(/^#/, '');
  const filtroStatus = _atdState.pedidosFiltroStatus || 'todos';

  console.log('[ATD] renderPedidos — total:', (_atdState.pedidosDia||[]).length, 'filtro:', filtroStatus);
  let lista = (_atdState.pedidosDia || []).map(p => ({ ...p, _statusMapeado: _atdMapStatus(p.status) }));

  if (filtroStatus !== 'todos') lista = lista.filter(p => p._statusMapeado === filtroStatus);
  if (termo) {
    lista = lista.filter(p =>
      (p.customer_name || '').toLowerCase().includes(termo) ||
      String(p.display_id ?? '').includes(numeroLimpo)
    );
  }

  if (!lista.length) {
    resEl.innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle);font-size:var(--text-sm)">Nenhum pedido encontrado.</div>`;
    return;
  }

  resEl.innerHTML = lista.map(p => {
    const canal = ATD_CANAL_LABELS[_atdMapCanal(p.sales_channel)] || 'Site';
    return `
    <div class="conv-item" style="border-radius:var(--radius-field);border-bottom:none;margin-bottom:4px" onclick='_atdAbrirConversaDePedido(${JSON.stringify(p).replace(/'/g, "&#39;")})'>
      <span style="width:34px;height:34px;border-radius:50%;background:var(--purple-xlight);color:var(--purple);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;font-size:var(--text-xs)">#${p.display_id ?? '—'}</span>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:5px">
          <div style="font-weight:700;font-size:var(--text-sm);color:var(--text)">${p.customer_name || 'Sem nome vinculado'}</div>
          ${p.customer_phone ? lc('phone', 12, 'var(--green)') : ''}
        </div>
        <div style="font-size:var(--text-xs);color:var(--fg-subtle)">
          ${ATD_STATUS_LABELS[p._statusMapeado]} · ${canal} ${p.total ? '· R$ ' + Number(p.total).toFixed(2) : ''}
        </div>
      </div>
    </div>`;
  }).join('');

  } catch(e) {
    console.error('[ATD] _atdRenderPedidos erro:', e);
    resEl.innerHTML = `<div style="padding:16px;color:var(--red);font-size:var(--text-sm)">Erro ao renderizar: ${e.message}</div>`;
  }
}

async function _atdAbrirConversaDePedido(pedido) {
  try {
  if (!pedido.customer_phone) {
    toast('Esse pedido não tem telefone de cliente vinculado.', 'err');
    return;
  }

  const sb = _atdGetSbClient();

  // 1. Garante que o contato existe — tenta inserir, se já existir busca pelo telefone
  let contato = null;
  {
    const { data: ins, error: insErr } = await sb
      .from('atd_contatos')
      .insert({ telefone: pedido.customer_phone, nome: pedido.customer_name || null, canal_origem: 'whatsapp' })
      .select('id').maybeSingle();
    if (ins) {
      contato = ins;
    } else if (insErr?.code === '23505') {
      // Telefone já existe — busca direto
      const { data: existe } = await sb.from('atd_contatos').select('id').eq('telefone', pedido.customer_phone).single();
      contato = existe ?? null;
      // Atualiza nome se não tinha
      if (contato && pedido.customer_name) {
        await sb.from('atd_contatos').update({ nome: pedido.customer_name }).eq('id', contato.id).eq('nome', null);
      }
    } else if (insErr) {
      console.error('[atd] Erro ao criar contato:', insErr);
      toast('Erro ao vincular contato', 'err');
      return;
    }
  }
  if (!contato) { toast('Erro ao vincular contato', 'err'); return; }
  console.log('[atd] Contato id:', contato.id);

  // 2. Busca conversa aberta existente desse contato, ou cria uma nova já com o pedido
  const { data: canal } = await sb.from('atd_canais').select('id').eq('tipo', 'whatsapp').eq('ativo', true).limit(1).maybeSingle();
  const pedidoSnapshot = {
    display_id: pedido.display_id, status: pedido.status, total: pedido.total,
    order_type: pedido.order_type, delivery_address: pedido.delivery_address,
  };

  const { data: conversaExistente } = await sb
    .from('atd_conversas')
    .select('id')
    .eq('contato_id', contato.id)
    .eq('canal_tipo', 'whatsapp')
    .eq('status', 'aberta')
    .limit(1)
    .maybeSingle();

  const pedidoId = pedido.id ? String(pedido.id) : null;

  let conversaId = conversaExistente?.id;
  if (conversaId) {
    const upd = { pedido_data: pedidoSnapshot };
    if (pedidoId) upd.pedido_id = pedidoId;
    await sb.from('atd_conversas').update(upd).eq('id', conversaId);
  } else {
    const novaRow = { contato_id: contato.id, canal_id: canal?.id ?? null, canal_tipo: 'whatsapp', status: 'aberta', pedido_data: pedidoSnapshot };
    if (pedidoId) novaRow.pedido_id = pedidoId;
    const { data: novaConversa, error: convErr } = await sb
      .from('atd_conversas')
      .insert(novaRow)
      .select('id')
      .single();
    if (convErr || !novaConversa) { toast('Erro ao criar conversa', 'err'); return; }
    conversaId = novaConversa.id;
  }

  document.getElementById('popupAtdBuscaPedido')?.remove();
  await _atdCarregarConversas();
  await _atdAbrirConversa(conversaId);

  // Oferece envio de template para iniciar/reativar conversa
  _atdAbrirModalTemplate(conversaId, pedido);
  } catch (e) {
    toast(`Erro inesperado: ${e?.message || e}`, 'err');
  }
}

// ── TEMPLATES HSM ────────────────────────────────────────────────

// Cache em memória para evitar múltiplas buscas na mesma sessão
let _atdTemplatesCache = null;

async function _atdGetTemplates() {
  if (_atdTemplatesCache) return _atdTemplatesCache;
  try {
    const sb = _atdGetSbClient();
    const { data, error } = await sb.from('atd_templates').select('*').eq('ativo', true).order('titulo');
    if (error) throw error;
    _atdTemplatesCache = data || [];
    return _atdTemplatesCache;
  } catch (e) {
    console.warn('[atd] Erro ao carregar templates, usando localStorage:', e?.message);
    try { return JSON.parse(localStorage.getItem('vtp_atd_templates') || '[]'); } catch { return []; }
  }
}

async function _atdSalvarTemplate(template) {
  _atdTemplatesCache = null; // invalida cache
  const sb = _atdGetSbClient();
  if (template.id) {
    return sb.from('atd_templates').update({
      titulo: template.titulo, nome: template.nome, idioma: template.idioma,
      corpo_preview: template.corpo_preview, ativo: template.ativo ?? true,
      atualizado_em: new Date().toISOString(),
    }).eq('id', template.id);
  }
  return sb.from('atd_templates').insert({
    titulo: template.titulo, nome: template.nome, idioma: template.idioma || 'pt_BR',
    corpo_preview: template.corpo_preview,
  });
}

async function _atdExcluirTemplate(id) {
  _atdTemplatesCache = null;
  return _atdGetSbClient().from('atd_templates').delete().eq('id', id);
}

async function _atdAbrirModalTemplate(conversaId, pedido) {
  document.getElementById('popupAtdTemplate')?.remove();
  const popup = document.createElement('div');
  popup.id = 'popupAtdTemplate';
  popup.className = 'overlay open';
  popup.style.zIndex = '950';
  popup.innerHTML = `<div class="modal" style="max-width:440px"><div class="mbox" style="padding:20px 24px 24px"><div style="text-align:center;padding:20px;color:var(--fg-subtle)">${lc('loader', 18, 'var(--fg-subtle)')} Carregando templates...</div></div></div>`;
  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });

  const templates = await _atdGetTemplates();
  const templateOptions = templates.map((t, i) =>
    `<option value="${i}">${t.titulo}</option>`
  ).join('');

  const pedidoJson = JSON.stringify(JSON.stringify(pedido)).replace(/"/g, '&quot;');
  popup.querySelector('.mbox').innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
      <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-md);font-weight:700;color:var(--text)">
        ${lc('send', 16, 'var(--purple)')} Enviar mensagem ao cliente
      </div>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="document.getElementById('popupAtdTemplate').remove()">${lc('x', 16, 'var(--muted)')}</button>
    </div>
    <div style="background:var(--surface2);border-radius:var(--radius-field);padding:10px 14px;margin-bottom:16px;font-size:var(--text-sm);color:var(--fg-muted)">
      ${lc('info', 14, 'var(--purple)')} Para iniciar uma conversa no WhatsApp ou reativar uma conversa inativa há mais de 24h, é necessário usar um <strong>template aprovado pelo Meta</strong>.
    </div>
    ${templates.length === 0 ? `
      <div style="text-align:center;padding:20px 0;color:var(--fg-subtle);font-size:var(--text-sm)">
        Nenhum template cadastrado.<br>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" style="margin-top:10px" onclick="document.getElementById('popupAtdTemplate').remove();_atdSetPaginaAtiva('configuracoes');_atdRenderConfiguracoes()">
          Cadastrar template
        </button>
      </div>
    ` : `
      <div class="field" style="margin-bottom:12px">
        <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">TEMPLATE</label>
        <select id="atdTemplateSelect" class="inp d-select" onchange="_atdTemplateOnChange(this, ${pedidoJson})">
          <option value="">— Selecione —</option>
          ${templateOptions}
        </select>
      </div>
      <div id="atdTemplateParams" style="margin-bottom:16px"></div>
      <div id="atdTemplatePreview" style="display:none;background:var(--surface2);border-radius:var(--radius-field);padding:10px 14px;font-size:var(--text-sm);color:var(--text);margin-bottom:16px;white-space:pre-wrap"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('popupAtdTemplate').remove()">Pular</button>
        <button id="atdTemplateBtnEnviar" class="btn d-btn btn-primary d-btn-primary" disabled onclick="_atdEnviarTemplate('${conversaId}')">
          ${lc('send', 14, '#fff')} Enviar template
        </button>
      </div>
    `}`;
}

async function _atdTemplateOnChange(sel, pedidoJson) {
  const pedido = typeof pedidoJson === 'string' ? JSON.parse(pedidoJson) : pedidoJson;
  const templates = await _atdGetTemplates();
  const idx = parseInt(sel.value);
  const paramsEl = document.getElementById('atdTemplateParams');
  const previewEl = document.getElementById('atdTemplatePreview');
  const btnEnviar = document.getElementById('atdTemplateBtnEnviar');
  if (!paramsEl || isNaN(idx)) return;

  const t = templates[idx];
  if (!t) { paramsEl.innerHTML = ''; previewEl.style.display = 'none'; if (btnEnviar) btnEnviar.disabled = true; return; }

  // Detecta variáveis {{1}}, {{2}}... no template
  const variaveis = [...(t.corpo_preview || '').matchAll(/\{\{(\d+)\}\}/g)].map(m => parseInt(m[1])).filter((v, i, a) => a.indexOf(v) === i).sort();

  // Sugestão automática para variáveis comuns
  const sugestoes = {
    nome: pedido.customer_name || '',
    pedido: `#${pedido.display_id ?? pedido.id}`,
    endereco: pedido.delivery_address || '',
    total: pedido.total ? `R$ ${Number(pedido.total).toFixed(2)}` : '',
  };

  paramsEl.innerHTML = variaveis.map(n => `
    <div class="field" style="margin-bottom:8px">
      <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">PARÂMETRO {{${n}}}</label>
      <input class="inp d-input atd-tpl-param" data-pos="${n}" value="${_atdTemplateSugerirParam(n, sugestoes)}" oninput="_atdTemplateAtualizarPreview()">
    </div>`).join('');

  if (btnEnviar) btnEnviar.disabled = false;
  _atdTemplateAtualizarPreview();
}

function _atdTemplateSugerirParam(pos, sugestoes) {
  // Sugestão baseada na posição: 1=nome, 2=pedido, 3=endereço, 4=total
  const ordem = ['nome', 'pedido', 'endereco', 'total'];
  return sugestoes[ordem[pos - 1]] || '';
}

async function _atdTemplateAtualizarPreview() {
  const templates = await _atdGetTemplates();
  const sel = document.getElementById('atdTemplateSelect');
  const idx = parseInt(sel?.value);
  if (isNaN(idx) || !templates[idx]) return;
  const t = templates[idx];
  const params = [...document.querySelectorAll('.atd-tpl-param')];

  let preview = t.corpo_preview || '';
  params.forEach(inp => {
    preview = preview.replace(new RegExp(`\\{\\{${inp.dataset.pos}\\}\\}`, 'g'), inp.value || `{{${inp.dataset.pos}}}`);
  });

  const previewEl = document.getElementById('atdTemplatePreview');
  if (previewEl) { previewEl.style.display = 'block'; previewEl.textContent = preview; }
}

async function _atdEnviarTemplate(conversaId) {
  const templates = await _atdGetTemplates();
  const sel = document.getElementById('atdTemplateSelect');
  const idx = parseInt(sel?.value);
  if (isNaN(idx) || !templates[idx]) return;
  const t = templates[idx];

  const params = [...document.querySelectorAll('.atd-tpl-param')].map(inp => ({ type: 'text', text: inp.value }));
  const user = getCurrentUser();

  // Texto de preview (para registrar na conversa)
  let textoPreview = t.corpo_preview || `[Template: ${t.nome}]`;
  params.forEach((p, i) => { textoPreview = textoPreview.replace(new RegExp(`\\{\\{${i + 1}\\}\\}`, 'g'), p.text); });

  const btn = document.getElementById('atdTemplateBtnEnviar');
  if (btn) { btn.disabled = true; btn.innerHTML = lc('loader', 14, '#fff') + ' Enviando...'; }

  try {
    const res = await _atdFetch(`${VTP_SUPABASE_URL}/functions/v1/enviar-mensagem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversa_id: conversaId,
        atendente_id: user?.id ?? null,
        template_name: t.nome,
        template_language: t.idioma || 'pt_BR',
        template_params: params,
        texto: textoPreview,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(_atdErroJson(json));
    document.getElementById('popupAtdTemplate')?.remove();
    toast('Template enviado!', 'ok');
    await _atdAbrirConversa(conversaId);
  } catch (e) {
    toast('Erro: ' + e.message, 'err');
    if (btn) { btn.disabled = false; btn.innerHTML = lc('send', 14, '#fff') + ' Enviar template'; }
  }
}

// ══════════════════════════════════════════════════════════════
// INTEGRAÇÕES DE CANAIS
// ══════════════════════════════════════════════════════════════

function _atdIconeCanal(tipo, size = 20) {
  const s = size;
  const r = Math.round(s * 0.22);
  return `<img src="/assets/icons/${tipo}.png" width="${s}" height="${s}" style="border-radius:${r}px;display:block;object-fit:cover" alt="${tipo}" onerror="this.style.display='none'">`;
}

const ATD_CANAIS_DEFINICAO = [
  { tipo: 'whatsapp',  nome: 'WhatsApp',            cor: '#25D366', disponivel: true  },
  { tipo: 'instagram', nome: 'Instagram',            cor: '#E1306C', disponivel: true  },
  { tipo: 'ifood',     nome: 'iFood',                cor: '#EA1D2C', disponivel: true  },
  { tipo: '99food',    nome: '99Food',               cor: '#FFC700', disponivel: false },
  { tipo: 'google',    nome: 'Google Meu Negócio',  cor: '#4285F4', disponivel: false },
];

// ══════════════════════════════════════════════════════════════
// AVALIAÇÕES IFOOD
// ══════════════════════════════════════════════════════════════

const _ATD_IFOOD_BASE = () => {
  const base = typeof VTP_SUPABASE_URL !== 'undefined'
    ? VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1')
    : '';
  return `${base}/ifood-reviews`;
};

const _atdIfoodState = {
  avaliacoes: [],
  page: 1,
  pageSize: 20,
  total: 0,
  filtroStatus: '',   // '' | 'NOT_REPLIED' | 'REPLIED'
  carregando: false,
};

async function _atdRenderAvaliacoesIfood() {
  const wrap = document.getElementById('page-omnichannel');
  wrap.innerHTML = `
    <div style="max-width:900px">
      <div style="display:flex;align-items:center;justify-content:flex-end;margin-bottom:20px;gap:12px;flex-wrap:wrap">
        <div style="display:flex;gap:8px;align-items:center">
          <select id="atdIfoodFiltro" onchange="_atdIfoodAplicarFiltro(this.value)"
            style="padding:7px 10px;border:1px solid var(--border);border-radius:var(--radius-field);font-size:var(--text-xs);background:var(--bg);color:var(--text);outline:none">
            <option value="">Todas</option>
            <option value="NOT_REPLIED">Sem resposta</option>
            <option value="REPLIED">Respondidas</option>
          </select>
          <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_atdIfoodCarregar(true)" style="font-size:var(--text-xs)">
            ${lc('refresh-cw', 13, 'currentColor')} Atualizar
          </button>
        </div>
      </div>

      <!-- Aviso de credenciais -->
      <div id="atdIfoodAvisoCredenciais" style="display:none;background:var(--warning-bg);border:1px solid var(--warning-border,#fde68a);border-radius:var(--radius-field);padding:12px 16px;margin-bottom:16px;font-size:var(--text-xs);color:var(--warning-fg);display:flex;align-items:flex-start;gap:8px">
        ${lc('alert-triangle', 16, 'currentColor')}
        <div>
          <strong>Credenciais iFood não configuradas.</strong> Para ativar, cadastre <code>IFOOD_CLIENT_ID</code> e <code>IFOOD_CLIENT_SECRET</code> nos Secrets da Edge Function no painel do Supabase.
          <br>Você pode obter essas credenciais no <strong>Portal de Desenvolvedores do iFood</strong> após criar uma aplicação do tipo Merchant.
        </div>
      </div>

      <div id="atdIfoodLista" style="display:flex;flex-direction:column;gap:10px">
        <div style="text-align:center;padding:40px;color:var(--fg-subtle)">
          ${lc('loader', 20, 'var(--fg-subtle)')} Carregando avaliações...
        </div>
      </div>

      <div id="atdIfoodPaginacao" style="display:flex;align-items:center;justify-content:center;gap:10px;margin-top:16px;display:none"></div>
    </div>`;

  await _atdIfoodCarregar();
}

async function _atdIfoodCarregar(resetPagina = false) {
  if (resetPagina) _atdIfoodState.page = 1;
  _atdIfoodState.carregando = true;

  const lista = document.getElementById('atdIfoodLista');
  if (!lista) return;
  lista.innerHTML = `<div style="text-align:center;padding:40px;color:var(--fg-subtle)">${lc('loader', 20, 'var(--fg-subtle)')} Carregando...</div>`;

  try {
    const base = _ATD_IFOOD_BASE();
    const params = new URLSearchParams({
      action: 'list',
      page: String(_atdIfoodState.page),
      pageSize: String(_atdIfoodState.pageSize),
    });
    if (_atdIfoodState.filtroStatus) params.set('status', _atdIfoodState.filtroStatus);

    const r = await fetch(`${base}?${params}`, {
      headers: { Authorization: vtpBearer() }
    });
    const data = await r.json();

    if (!r.ok) {
      const isCredErr = (data.error ?? '').includes('CLIENT_ID') || (data.error ?? '').includes('CLIENT_SECRET') || (data.error ?? '').includes('não configurados');
      const aviso = document.getElementById('atdIfoodAvisoCredenciais');
      if (aviso) aviso.style.display = isCredErr ? 'flex' : 'none';
      lista.innerHTML = `<div style="text-align:center;padding:40px;color:var(--danger-fg);font-size:var(--text-sm)">${lc('alert-circle', 18, 'currentColor')} ${data.error ?? 'Erro ao carregar avaliações.'}</div>`;
      return;
    }

    const aviso = document.getElementById('atdIfoodAvisoCredenciais');
    if (aviso) aviso.style.display = 'none';

    // A API do iFood retorna { reviews: [], total: N } (verificar com credenciais reais)
    const reviews = data.reviews ?? data.content ?? data.data ?? [];
    _atdIfoodState.total = data.total ?? data.totalElements ?? reviews.length;
    _atdIfoodState.avaliacoes = reviews;

    _atdIfoodRenderLista();
    _atdIfoodRenderPaginacao();
  } catch (e) {
    lista.innerHTML = `<div style="text-align:center;padding:40px;color:var(--danger-fg);font-size:var(--text-sm)">${lc('wifi-off', 18, 'currentColor')} Erro de conexão: ${e.message}</div>`;
  } finally {
    _atdIfoodState.carregando = false;
  }
}

function _atdIfoodRenderLista() {
  const lista = document.getElementById('atdIfoodLista');
  if (!lista) return;

  const reviews = _atdIfoodState.avaliacoes;
  if (!reviews.length) {
    lista.innerHTML = `<div style="text-align:center;padding:60px;color:var(--fg-subtle)">${lc('star', 32, 'var(--fg-subtle)')}<br><br>Nenhuma avaliação encontrada.</div>`;
    return;
  }

  lista.innerHTML = reviews.map(rv => {
    const estrelas = (rv.rating ?? rv.stars ?? 0);
    const respondida = rv.status === 'REPLIED' || !!rv.reply?.message || !!rv.answer?.message;
    const nomeCliente = rv.customer?.name ?? rv.customerName ?? 'Cliente';
    const comentario  = rv.comment ?? rv.message ?? rv.text ?? '';
    const resposta    = rv.reply?.message ?? rv.answer?.message ?? '';
    const data        = rv.createdAt ? new Date(rv.createdAt).toLocaleDateString('pt-BR') : '';
    const id          = rv.id ?? rv.reviewId ?? '';

    const estrelasHtml = Array.from({ length: 5 }, (_, i) =>
      `<span style="color:${i < estrelas ? '#F5A800' : 'var(--border)'};font-size:var(--text-base)">★</span>`
    ).join('');

    const respostaHtml = respondida
      ? `<div style="margin-top:10px;padding:10px 12px;background:var(--success-bg);border-radius:var(--radius-field);border:1px solid var(--success-border,#bbf7d0);font-size:var(--text-xs);color:var(--fg-muted)">
           <div style="font-weight:700;color:var(--success-fg);margin-bottom:4px;display:flex;align-items:center;gap:4px">${lc('check-circle', 12, 'currentColor')} Você respondeu:</div>
           ${resposta}
         </div>`
      : `<div style="margin-top:10px">
           <textarea id="atdIfoodResp_${id}" placeholder="Escreva sua resposta (10–300 caracteres)..."
             style="width:100%;min-height:70px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-field);font-size:var(--text-xs);background:var(--bg);color:var(--text);resize:vertical;box-sizing:border-box;outline:none;font-family:inherit"
             oninput="_atdIfoodContarChars('${id}', this.value)"></textarea>
           <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px">
             <span id="atdIfoodCount_${id}" style="font-size:var(--text-2xs);color:var(--fg-subtle)">0 / 300</span>
             <button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs);padding:6px 14px"
               onclick="_atdIfoodResponder('${id}')">
               ${lc('send', 12, '#fff')} Responder
             </button>
           </div>
         </div>`;

    return `
      <div id="atdIfoodCard_${id}" style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-box);padding:16px">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px">
          <div>
            <div style="font-weight:700;font-size:var(--text-sm);color:var(--text)">${nomeCliente}</div>
            <div style="margin-top:2px">${estrelasHtml} <span style="font-size:var(--text-xs);color:var(--fg-muted);margin-left:4px">${data}</span></div>
          </div>
          <span style="font-size:var(--text-2xs);font-weight:700;padding:2px 8px;border-radius:var(--radius-selector);white-space:nowrap;
            ${respondida ? 'background:var(--success-bg);color:var(--success-fg)' : 'background:var(--warning-bg);color:var(--warning-fg)'}">
            ${respondida ? 'Respondida' : 'Pendente'}
          </span>
        </div>
        ${comentario ? `<div style="font-size:var(--text-xs);color:var(--text);line-height:1.5">${comentario}</div>` : ''}
        ${respostaHtml}
      </div>`;
  }).join('');
}

function _atdIfoodContarChars(id, valor) {
  const count = document.getElementById(`atdIfoodCount_${id}`);
  if (!count) return;
  const n = valor.length;
  count.textContent = `${n} / 300`;
  count.style.color = n > 300 ? 'var(--danger-fg)' : (n < 10 && n > 0 ? 'var(--warning-fg)' : 'var(--fg-subtle)');
}

async function _atdIfoodResponder(reviewId) {
  const textarea = document.getElementById(`atdIfoodResp_${reviewId}`);
  if (!textarea) return;
  const message = textarea.value.trim();
  if (message.length < 10)  { toast('A resposta deve ter pelo menos 10 caracteres', 'warn'); return; }
  if (message.length > 300) { toast('A resposta não pode ultrapassar 300 caracteres', 'warn'); return; }

  textarea.disabled = true;
  try {
    const base = _ATD_IFOOD_BASE();
    const r = await fetch(`${base}?action=reply`, {
      method: 'POST',
      headers: { Authorization: vtpBearer(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewId, message }),
    });
    const data = await r.json();
    if (!r.ok) { toast(data.error ?? 'Erro ao enviar resposta', 'error'); textarea.disabled = false; return; }

    toast('Resposta enviada com sucesso!', 'success');
    // Atualizar card localmente sem recarregar tudo
    const card = document.getElementById(`atdIfoodCard_${reviewId}`);
    if (card) {
      const rv = _atdIfoodState.avaliacoes.find(a => (a.id ?? a.reviewId) === reviewId);
      if (rv) {
        rv.status = 'REPLIED';
        rv.reply  = { message };
      }
      _atdIfoodRenderLista();
    }
  } catch (e) {
    toast('Erro de conexão: ' + e.message, 'error');
    textarea.disabled = false;
  }
}

function _atdIfoodRenderPaginacao() {
  const pag = document.getElementById('atdIfoodPaginacao');
  if (!pag) return;
  const totalPages = Math.ceil(_atdIfoodState.total / _atdIfoodState.pageSize);
  if (totalPages <= 1) { pag.style.display = 'none'; return; }
  pag.style.display = 'flex';
  pag.innerHTML = `
    <button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" ${_atdIfoodState.page <= 1 ? 'disabled' : ''} onclick="_atdIfoodPagina(${_atdIfoodState.page - 1})">
      ${lc('chevron-left', 14, 'currentColor')} Anterior
    </button>
    <span style="font-size:var(--text-xs);color:var(--fg-muted)">Página ${_atdIfoodState.page} de ${totalPages}</span>
    <button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" ${_atdIfoodState.page >= totalPages ? 'disabled' : ''} onclick="_atdIfoodPagina(${_atdIfoodState.page + 1})">
      Próxima ${lc('chevron-right', 14, 'currentColor')}
    </button>`;
}

function _atdIfoodPagina(n) {
  _atdIfoodState.page = n;
  _atdIfoodCarregar();
}

function _atdIfoodAplicarFiltro(status) {
  _atdIfoodState.filtroStatus = status;
  _atdIfoodCarregar(true);
}

// ══════════════════════════════════════════════════════════════
// RESPOSTAS — módulo completo (Rápidas + Regras da IA)
// ══════════════════════════════════════════════════════════════

function _atdRenderRespostas() {
  document.getElementById('page-omnichannel').innerHTML = `
    <div style="max-width:960px">
      <div class="atd-resp-tabs" style="display:flex;gap:0;margin-top:4px">
        <button class="atd-resp-tab atd-resp-tab-active" data-resp="padrao" onclick="_atdRespostasAba('padrao')">
          ${lc('zap', 13, 'currentColor')} Respostas rápidas
        </button>
        <button class="atd-resp-tab" data-resp="ia" onclick="_atdRespostasAba('ia')">
          ${lc('cpu', 13, 'currentColor')} Regras da IA
        </button>
      </div>
      <div id="atdRespostasConteudo"></div>
    </div>`;
  _atdRespostasAba('padrao');
}

function _atdRespostasAba(aba) {
  document.querySelectorAll('[data-resp]').forEach(b => {
    const active = b.dataset.resp === aba;
    b.classList.toggle('atd-resp-tab-active', active);
  });
  if (aba === 'padrao') _atdRespostasPadraoRender();
  else _atdIARender();
}

// ── Questionários estruturados por seção ───────────────────────
const _ATD_IA_SECOES = [
  { id: 'tom_voz',          icon: 'smile',          label: 'Personalidade',   desc: 'Como o assistente fala e se comporta com os clientes.' },
  { id: 'gestao_crise',     icon: 'alert-triangle', label: 'Reclamações',     desc: 'Protocolos para atrasos, reclamações e clientes insatisfeitos.' },
  { id: 'compensacoes',     icon: 'gift',           label: 'Compensações',    desc: 'O que a IA pode oferecer sem precisar de aprovação humana.' },
  { id: 'slas',             icon: 'clock',          label: 'Tempos',          desc: 'Prazos de entrega e horários de funcionamento.' },
  { id: 'info_loja',        icon: 'map-pin',        label: 'Info da loja',    desc: 'Endereço, cardápio, área de entrega e contatos.' },
  { id: 'politicas_gerais', icon: 'file-text',      label: 'Políticas',       desc: 'Cancelamento, pagamento, troca e regras gerais.' },
];

const _ATD_IA_QUESTIONARIOS = {
  tom_voz: [
    { id: 'intro',             tipo: 'input',    label: 'Como o assistente se apresenta?',             placeholder: 'Olá! Sou a Pizzinha, da Vai Ter Pizza! 🍕' },
    { id: 'tom',               tipo: 'radio',    label: 'Tom da marca',                                opcoes: ['Caloroso e descontraído', 'Formal e profissional', 'Divertido e jovem'] },
    { id: 'emojis',            tipo: 'radio',    label: 'Uso de emojis',                               opcoes: ['Sim, com moderação', 'Sim, à vontade', 'Não usar'] },
    { id: 'emojis_principais', tipo: 'input',    label: 'Emojis preferidos da marca (opcional)',       placeholder: '🍕 ❤️ ✅' },
    { id: 'nunca_dizer',       tipo: 'textarea', label: 'Frases que NUNCA devem aparecer',             placeholder: 'Prezado(a), Lamentamos o ocorrido, Conforme solicitado...' },
    { id: 'encerramento',      tipo: 'input',    label: 'Frase de encerramento padrão',                placeholder: 'Qualquer dúvida é só chamar! 🍕' },
  ],
  gestao_crise: [
    { id: 'responsavel',       tipo: 'input',    label: 'Quem resolve reclamações graves?',            placeholder: 'Gerente Paulo — (11) 99999-9999' },
    { id: 'oferta_atraso',     tipo: 'radio',    label: 'O que oferecer em caso de atraso?',           opcoes: ['Só pedir desculpas', 'Desconto na próxima compra', 'Cupom imediato', 'Reenvio gratuito'] },
    { id: 'valor_cupom_crise', tipo: 'input',    label: 'Valor do cupom em caso de crise (R$)',        placeholder: '15,00' },
    { id: 'escalar_quando',    tipo: 'checkbox', label: 'Quando transferir para atendente humano?',    opcoes: ['Reclamação grave', 'Pedido de reembolso', 'Cliente irritado', 'Menção a avaliação/nota', 'Pedido perdido'] },
    { id: 'msg_atraso',        tipo: 'textarea', label: 'Mensagem padrão para atraso',                placeholder: 'Olá! Identificamos um atraso no seu pedido. Pedimos desculpas pelo inconveniente...' },
  ],
  compensacoes: [
    { id: 'pode_desconto',     tipo: 'radio',    label: 'Pode oferecer desconto sem autorização?',     opcoes: ['Sim', 'Não'] },
    { id: 'valor_max_cupom',   tipo: 'input',    label: 'Valor máximo de cupom automático (R$)',       placeholder: '20,00' },
    { id: 'autoriza_acima',    tipo: 'input',    label: 'Quem autoriza valores acima do limite?',      placeholder: 'Gerente — WhatsApp (11) 99999-9999' },
    { id: 'reenvio',           tipo: 'radio',    label: 'Política de reenvio de pedido',               opcoes: ['Sempre que solicitado', 'Nunca sem aprovação', 'Só com foto do problema'] },
    { id: 'validade_cupom',    tipo: 'input',    label: 'Validade dos cupons (dias)',                  placeholder: '30' },
  ],
  slas: [
    { id: 'tempo_entrega',     tipo: 'input',    label: 'Tempo prometido de entrega (minutos)',        placeholder: '45' },
    { id: 'tempo_alerta',      tipo: 'input',    label: 'Avisar cliente após quantos min de atraso?',  placeholder: '20' },
    { id: 'horario_seg_sex',   tipo: 'input',    label: 'Horário de funcionamento — Seg a Sex',        placeholder: '18h às 23h' },
    { id: 'horario_sab_dom',   tipo: 'input',    label: 'Horário de funcionamento — Sáb e Dom',        placeholder: '17h às 00h' },
    { id: 'fora_horario',      tipo: 'radio',    label: 'Fora do horário, o assistente deve:',         opcoes: ['Informar horário e encerrar', 'Capturar pedido para depois', 'Redirecionar para app de delivery'] },
  ],
  info_loja: [
    { id: 'nome',              tipo: 'input',    label: 'Nome da pizzaria',                            placeholder: 'Vai Ter Pizza!' },
    { id: 'endereco',          tipo: 'input',    label: 'Endereço completo',                           placeholder: 'Rua das Pizzas, 123 — Bairro, Cidade/SP' },
    { id: 'telefone',          tipo: 'input',    label: 'Telefone para contato',                       placeholder: '(11) 99999-9999' },
    { id: 'bairros',           tipo: 'textarea', label: 'Área de entrega (bairros ou raio em km)',     placeholder: 'Centro, Vila Mariana, Moema...' },
    { id: 'cardapio_link',     tipo: 'input',    label: 'Link do cardápio',                            placeholder: 'https://cardapio.vaiterPizza.com.br' },
    { id: 'instagram',         tipo: 'input',    label: 'Instagram',                                   placeholder: '@vaiterPizza' },
  ],
  politicas_gerais: [
    { id: 'cancelamento',      tipo: 'radio',    label: 'Aceita cancelamento após o preparo iniciar?', opcoes: ['Sim, sempre', 'Não, nunca', 'Depende do caso'] },
    { id: 'cancel_regra',      tipo: 'input',    label: 'Regra de cancelamento (detalhe)',             placeholder: 'Cancela se o motoboy ainda não saiu' },
    { id: 'pagamentos',        tipo: 'checkbox', label: 'Formas de pagamento aceitas',                 opcoes: ['Pix', 'Cartão crédito', 'Cartão débito', 'Dinheiro', 'Vale Refeição/Alimentação'] },
    { id: 'taxa_entrega',      tipo: 'radio',    label: 'Taxa de entrega',                             opcoes: ['Grátis', 'Valor fixo', 'Varia por bairro'] },
    { id: 'taxa_valor',        tipo: 'input',    label: 'Valor da taxa (se fixo, em R$)',              placeholder: '5,00' },
    { id: 'troca',             tipo: 'radio',    label: 'Aceita devolução / troca?',                   opcoes: ['Sim', 'Não', 'Só com foto do problema'] },
  ],
};

// Gera texto legível para a IA a partir das respostas do questionário
function _atdGerarConteudoIA(secId, dados) {
  if (!dados || Object.keys(dados).length === 0) return '';
  const linhas = [];
  const q = _ATD_IA_QUESTIONARIOS[secId] || [];
  q.forEach(campo => {
    const val = dados[campo.id];
    if (!val || (Array.isArray(val) && val.length === 0)) return;
    const v = Array.isArray(val) ? val.join(', ') : val;
    linhas.push(`${campo.label}: ${v}`);
  });
  return linhas.join('\n');
}

// Render campo do questionário
function _atdIACampoHTML(campo, valor) {
  const v = valor ?? '';
  if (campo.tipo === 'input') {
    return `<input id="iaq_${campo.id}" class="inp d-input" style="font-size:var(--text-sm)" placeholder="${campo.placeholder || ''}" value="${String(v).replace(/"/g, '&quot;')}">`;
  }
  if (campo.tipo === 'textarea') {
    return `<textarea id="iaq_${campo.id}" class="inp d-textarea" rows="3" style="font-size:var(--text-sm);resize:vertical" placeholder="${campo.placeholder || ''}">${v}</textarea>`;
  }
  if (campo.tipo === 'radio') {
    return `<div style="display:flex;flex-wrap:wrap;gap:6px">
      ${(campo.opcoes || []).map(op => `
        <label style="display:flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;font-size:var(--text-xs);background:var(--surface);user-select:none"
          onclick="document.querySelectorAll('[name=iaq_${campo.id}]').forEach(r=>{r.closest('label').style.borderColor='var(--border)';r.closest('label').style.background='var(--surface)';r.closest('label').style.color='var(--text)'}); this.style.borderColor='var(--purple)'; this.style.background='var(--purple-xlight)'; this.style.color='var(--purple)';"
          style="${v === op ? 'border-color:var(--purple);background:var(--purple-xlight);color:var(--purple)' : 'color:var(--text)'}">
          <input type="radio" name="iaq_${campo.id}" value="${op}" ${v === op ? 'checked' : ''} style="display:none"> ${op}
        </label>`).join('')}
    </div>`;
  }
  if (campo.tipo === 'checkbox') {
    const selecionados = Array.isArray(v) ? v : (v ? v.split(', ') : []);
    return `<div style="display:flex;flex-wrap:wrap;gap:6px">
      ${(campo.opcoes || []).map(op => {
        const checked = selecionados.includes(op);
        return `<label style="display:flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;font-size:var(--text-xs);background:var(--surface);user-select:none;${checked ? 'border-color:var(--purple);background:var(--purple-xlight);color:var(--purple)' : 'color:var(--text)'}"
          onclick="this.querySelector('input').checked=!this.querySelector('input').checked; this.style.borderColor=this.querySelector('input').checked?'var(--purple)':'var(--border)'; this.style.background=this.querySelector('input').checked?'var(--purple-xlight)':'var(--surface)'; this.style.color=this.querySelector('input').checked?'var(--purple)':'var(--text)';">
          <input type="checkbox" name="iaq_${campo.id}" value="${op}" ${checked ? 'checked' : ''} style="display:none"> ${op}
        </label>`;
      }).join('')}
    </div>`;
  }
  return '';
}

// Lê valores do formulário de questionário
function _atdIALerFormulario(secId) {
  const dados = {};
  const q = _ATD_IA_QUESTIONARIOS[secId] || [];
  q.forEach(campo => {
    if (campo.tipo === 'input' || campo.tipo === 'textarea') {
      dados[campo.id] = document.getElementById(`iaq_${campo.id}`)?.value.trim() || '';
    } else if (campo.tipo === 'radio') {
      const checked = document.querySelector(`[name="iaq_${campo.id}"]:checked`);
      dados[campo.id] = checked?.value || '';
    } else if (campo.tipo === 'checkbox') {
      const all = document.querySelectorAll(`[name="iaq_${campo.id}"]:checked`);
      dados[campo.id] = Array.from(all).map(c => c.value);
    }
  });
  return dados;
}

let _atdIAPorSecao = {};

async function _atdIARender() {
  const el = document.getElementById('atdRespostasConteudo');
  el.innerHTML = `<div style="color:var(--fg-subtle);font-size:var(--text-sm);padding:16px 0">Carregando...</div>`;

  const sb = _atdGetSbClient();
  const { data, error } = await sb.from('atd_base_conhecimento').select('*').eq('ativo', true);
  if (error) { el.innerHTML = `<div style="color:var(--danger-fg)">Erro ao carregar.</div>`; return; }

  _atdIAPorSecao = {};
  (data || []).forEach(r => { _atdIAPorSecao[r.secao] = r; });

  const preenchidas = _ATD_IA_SECOES.filter(s => _atdIAPorSecao[s.id]?.conteudo).length;
  const total = _ATD_IA_SECOES.length;
  const pct = Math.round((preenchidas / total) * 100);

  el.innerHTML = `
    <div class="card d-card ds-card" style="padding:0;overflow:hidden">
      <!-- barra de progresso no topo do card -->
      <div style="padding:16px 20px 12px;border-bottom:1px solid var(--border);background:var(--bg-elevated)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <span style="font-size:var(--text-xs);color:var(--fg-muted);font-weight:600">${preenchidas} de ${total} seções configuradas</span>
          <span style="font-size:var(--text-xs);font-weight:700;color:${pct === 100 ? 'var(--green)' : 'var(--purple)'}">
            ${pct === 100 ? lc('check-circle', 11, 'var(--green)') + ' Completo' : `${pct}%`}
          </span>
        </div>
        <div style="height:5px;background:var(--border);border-radius:var(--radius-xs);overflow:hidden">
          <div style="height:100%;width:${pct}%;background:${pct === 100 ? 'var(--green)' : 'var(--purple)'};border-radius:var(--radius-xs);transition:width .4s"></div>
        </div>
      </div>
      <!-- grid: nav lateral + editor -->
      <div style="display:grid;grid-template-columns:200px 1fr;min-height:500px">
        <!-- sidebar -->
        <div style="background:var(--bg-elevated);border-right:1px solid var(--border);padding:12px 8px;display:flex;flex-direction:column;gap:2px">
          ${_ATD_IA_SECOES.map((s, i) => {
            const ok = !!_atdIAPorSecao[s.id]?.conteudo;
            return `<button data-ia-sec="${s.id}" onclick="_atdIASecaoClick('${s.id}')"
              style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:none;border-radius:var(--radius-sm);cursor:pointer;text-align:left;width:100%;transition:background .15s;background:${i === 0 ? 'var(--purple-xlight)' : 'transparent'};color:${i === 0 ? 'var(--purple)' : 'var(--text)'}">
              <span style="width:7px;height:7px;border-radius:50%;flex-shrink:0;background:${ok ? 'var(--green)' : 'var(--border)'};border:1px solid ${ok ? 'var(--green)' : 'var(--fg-subtle)'}"></span>
              <span style="font-size:var(--text-xs);font-weight:600">${s.label}</span>
            </button>`;
          }).join('')}
          <div style="margin-top:auto;padding:10px 8px 4px;border-top:1px solid var(--border);margin-left:-8px;margin-right:-8px;padding-left:16px">
            <div style="font-size:var(--text-2xs);color:var(--fg-subtle);line-height:1.5;display:flex;gap:4px;align-items:flex-start">
              ${lc('zap', 9, 'var(--purple)')}
              <span>A IA usa todas as seções para responder no chat.</span>
            </div>
          </div>
        </div>
        <!-- editor -->
        <div id="atdIAEditor" style="padding:24px;overflow-y:auto"></div>
      </div>
    </div>`;

  _atdIASecaoRender(_ATD_IA_SECOES[0].id);
}

function _atdIASecaoClick(secId) {
  document.querySelectorAll('[data-ia-sec]').forEach(b => {
    const active = b.dataset.iaSec === secId;
    b.style.background = active ? 'var(--purple-xlight)' : 'transparent';
    b.style.color      = active ? 'var(--purple)' : 'var(--text)';
  });
  _atdIASecaoRender(secId);
}

function _atdIASecaoRender(secId) {
  const secInfo = _ATD_IA_SECOES.find(s => s.id === secId);
  const reg = _atdIAPorSecao[secId];
  const dados = reg?.dados || {};
  const el = document.getElementById('atdIAEditor');
  if (!el) return;

  const campos = _ATD_IA_QUESTIONARIOS[secId] || [];
  const ok = !!reg?.conteudo;

  el.innerHTML = `
    <div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
        ${lc(secInfo.icon, 16, 'var(--purple)')}
        <span style="font-weight:800;font-size:var(--text-base);color:var(--text)">${secInfo.label}</span>
        <span style="font-size:var(--text-2xs);font-weight:700;padding:1px 7px;border-radius:var(--radius-xs);${ok ? 'color:var(--success-fg);background:var(--success-bg)' : 'color:var(--fg-subtle);background:var(--bg-subtle)'}">
          ${ok ? '✓ Configurado' : 'Não preenchido'}
        </span>
      </div>
      <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-bottom:20px">${secInfo.desc}</div>

      <div style="display:flex;flex-direction:column;gap:14px">
        ${campos.map(campo => `
          <div>
            <label style="display:block;font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);margin-bottom:6px">${campo.label}</label>
            ${_atdIACampoHTML(campo, dados[campo.id])}
          </div>`).join('')}
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:24px;padding-top:16px;border-top:1px solid var(--border)">
        <button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" onclick="_atdIATestarSecao('${secId}')">
          ${lc('play', 12, 'var(--purple)')} Testar IA com esta seção
        </button>
        <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_atdIASalvar('${secId}','${reg?.id || ''}')">
          ${lc('save', 12, '#fff')} Salvar
        </button>
      </div>

      <div id="atdIAPreviewBox" style="display:none;margin-top:16px;border:1px solid var(--border);border-radius:var(--radius-field);overflow:hidden">
        <div style="padding:8px 12px;background:var(--bg-subtle);border-bottom:1px solid var(--border);font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:flex;align-items:center;gap:6px">
          ${lc('zap', 11, 'var(--purple)')} Testar resposta da IA
        </div>
        <div style="padding:12px;display:flex;gap:8px;align-items:flex-end">
          <input id="atdIAMsgTeste" class="inp d-input" style="flex:1;font-size:var(--text-xs)" placeholder="Minha pizza chegou fria..."
            onkeydown="if(event.key==='Enter'){_atdIAChamarPreview('${secId}')}">
          <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_atdIAChamarPreview('${secId}')">
            ${lc('send', 12, '#fff')}
          </button>
        </div>
        <div id="atdIARespostaBox" style="display:none;padding:12px;border-top:1px solid var(--border)">
          <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-bottom:6px">Resposta gerada:</div>
          <div id="atdIAResposta" style="font-size:var(--text-sm);color:var(--text);line-height:1.6;white-space:pre-wrap;background:var(--success-bg);padding:10px 12px;border-radius:var(--radius-sm)"></div>
        </div>
      </div>
    </div>`;
}

async function _atdIASalvar(secId, id) {
  const dados    = _atdIALerFormulario(secId);
  const conteudo = _atdGerarConteudoIA(secId, dados);
  if (!conteudo) { toast('Preencha pelo menos um campo antes de salvar', 'warn'); return; }

  const secInfo = _ATD_IA_SECOES.find(s => s.id === secId);
  const sb = _atdGetSbClient();
  let error;

  if (id) {
    ({ error } = await sb.from('atd_base_conhecimento').update({ conteudo, dados, atualizado_em: new Date().toISOString() }).eq('id', id));
  } else {
    ({ error } = await sb.from('atd_base_conhecimento').insert({ secao: secId, titulo: secInfo.label, conteudo, dados }));
  }

  if (error) { toast('Erro ao salvar: ' + error.message, 'err'); return; }
  toast(`${secInfo.label} salvo!`, 'ok');
  await _atdIARender();
  _atdIASecaoClick(secId);
}

function _atdIATestarSecao(secId) {
  const box = document.getElementById('atdIAPreviewBox');
  if (!box) return;
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
  if (box.style.display === 'block') document.getElementById('atdIAMsgTeste')?.focus();
}

async function _atdIAChamarPreview(secId) {
  const msg = document.getElementById('atdIAMsgTeste')?.value.trim();
  if (!msg) return;
  const respostaBox = document.getElementById('atdIARespostaBox');
  const respostaEl  = document.getElementById('atdIAResposta');
  respostaBox.style.display = 'block';
  respostaEl.textContent = 'Gerando resposta...';
  try {
    const res = await fetch(`${VTP_SUPABASE_URL}/functions/v1/gerar-resposta-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
      body: JSON.stringify({ mensagem: msg, secao: secId }),
    });
    const json = res.ok ? await res.json() : null;
    respostaEl.textContent = json?.resposta || '(Salve a seção e use o chat para testar — preview ainda não configurado)';
  } catch {
    respostaEl.textContent = '(Salve a seção e use o chat para testar)';
  }
}


async function _atdRespostasPadraoRender() {
  const el = document.getElementById('atdRespostasConteudo');
  el.innerHTML = `<div style="color:var(--fg-subtle);font-size:var(--text-sm);padding:16px 0">Carregando...</div>`;

  const sb = _atdGetSbClient();
  const { data, error } = await sb.from('atd_respostas_rapidas').select('*').order('atalho');
  if (error) { el.innerHTML = `<div style="color:var(--danger-fg)">Erro ao carregar respostas.</div>`; return; }

  const lista = data || [];

  window._atdRR = lista;
  // Funções globais chamadas diretamente pelo onclick — sem closure, sem event delegation
  window._atdRREdt = (idx) => _atdRespostaAbrirModal(idx);
  window._atdRRTog = (idx) => { const r = window._atdRR[idx]; if (r) _atdRespostaToggleAtivo(r.id, !r.ativo); };
  window._atdRRDel = (idx) => { const r = window._atdRR[idx]; if (r) _atdRespostaExcluir(r.id); };

  const linhasHtml = lista.map((r, idx) => `
    <div style="display:grid;grid-template-columns:140px 1fr auto;align-items:center;gap:16px;padding:12px 20px;border-bottom:1px solid var(--border);${r.ativo ? '' : 'opacity:.45'}">
      <div>
        <code style="font-size:var(--text-xs);font-weight:700;color:var(--purple);background:var(--purple-xlight);padding:2px 8px;border-radius:var(--radius-xs)">/${r.atalho}</code>
        ${r.canal_tipo && r.canal_tipo !== 'todos' ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:3px;">${r.canal_tipo}</div>` : ''}
      </div>
      <div style="min-width:0">
        <div style="font-weight:600;font-size:var(--text-sm);color:var(--text);margin-bottom:2px">${r.titulo}${!r.ativo ? '<span style="font-size:var(--text-2xs);color:var(--fg-subtle);font-weight:400;margin-left:6px">inativo</span>' : ''}</div>
        <div style="font-size:var(--text-xs);color:var(--fg-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.conteudo}</div>
      </div>
      <div style="display:flex;gap:2px;flex-shrink:0">
        <button class="btn d-btn btn-ghost d-btn-ghost" style="padding:4px 6px" title="Editar" onclick="window._atdRREdt(${idx})">${lc('edit-2', 14, 'var(--fg-muted)')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost" style="padding:4px 6px" title="${r.ativo ? 'Desativar' : 'Ativar'}" onclick="window._atdRRTog(${idx})">${lc(r.ativo ? 'eye-off' : 'eye', 14, 'var(--fg-muted)')}</button>
        <button class="btn d-btn" style="padding:4px 6px;background:var(--bg-elevated);border:1px solid var(--border)" title="Excluir" onclick="window._atdRRDel(${idx})">${lc('trash-2', 14, 'var(--fg-muted)')}</button>
      </div>
    </div>`).join('');

  el.innerHTML = `
    <div style="background:var(--card-bg);border:1px solid var(--card-border);border-radius:var(--radius-box);overflow:hidden">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid var(--border)">
        <div>
          <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">${lista.length} resposta${lista.length !== 1 ? 's' : ''} rápida${lista.length !== 1 ? 's' : ''}</div>
          <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:1px">Ativadas com <code style="background:var(--purple-xlight);color:var(--purple);padding:0 4px;border-radius:var(--radius-xs)">/atalho</code> no campo de mensagem</div>
        </div>
        <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="window._atdRespostaAbrirModal(null)">${lc('plus', 14, '#fff')} Nova resposta</button>
      </div>
      ${lista.length === 0 ? `
        <div style="text-align:center;padding:48px 20px;color:var(--fg-subtle)">
          ${lc('zap', 36, 'var(--border)')}
          <div style="margin-top:12px;font-size:var(--text-sm);font-weight:600;color:var(--fg-muted)">Nenhuma resposta criada ainda</div>
        </div>` : `<div>${linhasHtml}</div>`}
    </div>`;
}

window._atdRespostaAbrirModal = function _atdRespostaAbrirModal(idx) {
  const r = (idx !== null && idx !== undefined) ? (window._atdRR?.[idx] ?? null) : null;

  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'atdModalResposta';
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

  const _escRR = (e) => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _escRR); } };
  document.addEventListener('keydown', _escRR);

  overlay.innerHTML = `
    <div class="mbox" style="width:520px;padding:24px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px">
          <div style="font-weight:700;font-size:var(--text-base)">${lc('zap', 16, 'var(--purple)')} ${r ? 'Editar resposta' : 'Nova resposta rápida'}</div>
          <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('atdModalResposta').remove()">${lc('x', 16, 'var(--fg-muted)')}</button>
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">ATALHO <span style="color:var(--fg-subtle);font-weight:400">(sem a barra — ex: horario)</span></label>
          <div style="display:flex;align-items:center;gap:0">
            <span style="padding:0 8px;height:36px;display:flex;align-items:center;background:var(--bg-subtle);border:1px solid var(--border);border-right:none;border-radius:var(--radius-sm) 0 0 var(--radius-sm);font-size:var(--text-sm);color:var(--fg-muted);font-weight:700">/</span>
            <input id="rrAtalho" class="inp d-input" style="border-radius:0 var(--radius-sm) var(--radius-sm) 0;flex:1" placeholder="horario" value="${r?.atalho || ''}" oninput="this.value=this.value.replace(/[^a-z0-9_]/g,'')">
          </div>
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">TÍTULO <span style="color:var(--fg-subtle);font-weight:400">(aparece no dropdown)</span></label>
          <input id="rrTitulo" class="inp d-input" placeholder="Horário de funcionamento" value="${r?.titulo || ''}">
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">CONTEÚDO DA RESPOSTA</label>
          <textarea id="rrConteudo" class="inp d-textarea" rows="4" placeholder="Olá! Nosso horário de atendimento é...">${r?.conteudo || ''}</textarea>
        </div>
        <div class="field" style="margin-bottom:20px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">CANAL</label>
          <select id="rrCanal" class="inp d-select">
            <option value="todos" ${(!r?.canal_tipo || r.canal_tipo === 'todos') ? 'selected' : ''}>Todos os canais</option>
            <option value="whatsapp" ${r?.canal_tipo === 'whatsapp' ? 'selected' : ''}>WhatsApp</option>
            <option value="instagram" ${r?.canal_tipo === 'instagram' ? 'selected' : ''}>Instagram</option>
          </select>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('atdModalResposta').remove()">Cancelar</button>
          <button class="btn d-btn btn-primary d-btn-primary" onclick="_atdRespostaSalvar('${r?.id || ''}')">
            ${lc('save', 14, '#fff')} Salvar
          </button>
        </div>
    </div>`;

  document.body.appendChild(overlay);
  overlay.style.display = 'flex';
  document.getElementById('rrAtalho').focus();
}

async function _atdRespostaSalvar(id) {
  const atalho   = document.getElementById('rrAtalho')?.value.trim();
  const titulo   = document.getElementById('rrTitulo')?.value.trim();
  const conteudo = document.getElementById('rrConteudo')?.value.trim();
  const canal    = document.getElementById('rrCanal')?.value || 'todos';

  if (!atalho || !titulo || !conteudo) { toast('Preencha atalho, título e conteúdo', 'err'); return; }

  const sb = _atdGetSbClient();
  let error;

  if (id) {
    ({ error } = await sb.from('atd_respostas_rapidas').update({ atalho, titulo, conteudo, canal_tipo: canal }).eq('id', id));
  } else {
    ({ error } = await sb.from('atd_respostas_rapidas').insert({ atalho, titulo, conteudo, canal_tipo: canal }));
  }

  if (error) { toast('Erro ao salvar: ' + error.message, 'err'); return; }

  document.getElementById('atdModalResposta')?.remove();
  toast(id ? 'Resposta atualizada!' : 'Resposta criada!', 'ok');

  // Recarrega cache de respostas rápidas
  const { data } = await sb.from('atd_respostas_rapidas').select('*').eq('ativo', true).order('atalho');
  _atdState.respostasRapidas = data || [];

  _atdRespostasPadraoRender();
}

async function _atdRespostaToggleAtivo(id, ativo) {
  const sb = _atdGetSbClient();
  const { error } = await sb.from('atd_respostas_rapidas').update({ ativo }).eq('id', id);
  if (error) { toast('Erro ao atualizar', 'err'); return; }
  const { data } = await sb.from('atd_respostas_rapidas').select('*').eq('ativo', true).order('atalho');
  _atdState.respostasRapidas = data || [];
  _atdRespostasPadraoRender();
}

async function _atdRespostaExcluir(id) {
  if (!confirm('Excluir esta resposta rápida?')) return;
  const sb = _atdGetSbClient();
  const { error } = await sb.from('atd_respostas_rapidas').delete().eq('id', id);
  if (error) { toast('Erro ao excluir', 'err'); return; }
  toast('Resposta excluída', 'ok');
  const { data } = await sb.from('atd_respostas_rapidas').select('*').eq('ativo', true).order('atalho');
  _atdState.respostasRapidas = data || [];
  _atdRespostasPadraoRender();
}

function _atdRenderEstatisticas() {
  document.getElementById('page-omnichannel').innerHTML = `
    <div style="max-width:900px">
      <div style="display:flex;gap:6px;margin-bottom:20px;margin-top:4px">
        <button class="atd-canal-tab active" data-est="reputacao" onclick="_atdEstatAba('reputacao')">Reputação</button>
        <button class="atd-canal-tab" data-est="sentimento" onclick="_atdEstatAba('sentimento')">Sentimento</button>
        <button class="atd-canal-tab" data-est="performance" onclick="_atdEstatAba('performance')">Performance</button>
      </div>
      <div id="atdEstatConteudo"></div>
    </div>`;
  _atdEstatAba('reputacao');
}

function _atdEstatAba(aba) {
  document.querySelectorAll('[data-est]').forEach(b => b.classList.toggle('active', b.dataset.est === aba));
  const el = document.getElementById('atdEstatConteudo');
  const skeletons = {
    reputacao:   [lc('star', 36, 'var(--fg-subtle)'),   'Reputação',   'Avaliações em tempo real do Google, iFood e 99Food com alertas de novas avaliações negativas.'],
    sentimento:  [lc('tag', 36, 'var(--fg-subtle)'),    'Sentimento',  'Tags mais usadas na análise semântica das conversas, com tendência e exemplos representativos.'],
    performance: [lc('award', 36, 'var(--fg-subtle)'),  'Performance', 'Tempo de primeira resposta, agilidade, nota de qualidade por IA (0–100) e score geral por atendente.'],
  };
  const [icon, titulo, descricao] = skeletons[aba];
  el.innerHTML = `<div class="atd-skeleton-page">${icon}<h3>${titulo}</h3><p>${descricao} Em construção.</p></div>`;
}

function _atdRenderConfiguracoes() {
  document.getElementById('page-omnichannel').innerHTML = `
    <div style="max-width:760px">
      <div style="display:flex;gap:6px;margin-bottom:20px;margin-top:4px">
        <button class="atd-canal-tab active" data-cfg="tags" onclick="_atdCfgAba('tags')">Tags</button>
        <button class="atd-canal-tab" data-cfg="templates" onclick="_atdCfgAba('templates')">${lc('layout', 13, 'currentColor')} Templates</button>
        <button class="atd-canal-tab" data-cfg="geral" onclick="_atdCfgAba('geral')">Geral</button>
        <button class="atd-canal-tab" data-cfg="diagnostico" onclick="_atdCfgAba('diagnostico')">${lc('activity', 13, 'currentColor')} Diagnóstico</button>
      </div>
      <div id="atdCfgConteudo"></div>
    </div>`;
  _atdCfgAba('tags');
}

function _atdCfgAba(aba) {
  document.querySelectorAll('[data-cfg]').forEach(b => b.classList.toggle('active', b.dataset.cfg === aba));
  const el = document.getElementById('atdCfgConteudo');
  if (aba === 'tags') {
    el.innerHTML = `<div class="atd-skeleton-page">${lc('tag', 36, 'var(--fg-subtle)')}<h3>Tags</h3><p>Cadastro de tags e regras de auto-tag por IA ao encerrar conversas. Em construção.</p></div>`;
  } else if (aba === 'templates') {
    _atdCfgTemplatesRender(el);
  } else if (aba === 'diagnostico') {
    _atdCfgDiagnosticoRender(el);
  } else {
    el.innerHTML = `<div class="atd-skeleton-page">${lc('sliders', 36, 'var(--fg-subtle)')}<h3>Configurações Gerais</h3><p>Horário de atendimento, tempo de inatividade para encerramento automático e nome do assistente. Em construção.</p></div>`;
  }
}

// ── DIAGNÓSTICO NATIVO ──────────────────────────────────────────────────────

function _atdCfgDiagnosticoRender(container) {
  container.innerHTML = `
    <div style="max-width:620px">
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-card);padding:20px;margin-bottom:16px">
        <div style="font-size:var(--text-sm);font-weight:700;margin-bottom:4px">Diagnóstico do fluxo "Iniciar Conversa"</div>
        <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-bottom:16px">Verifica cada etapa: autenticação, RLS, upsert de contato, canal WhatsApp e criação de conversa. Nenhum dado permanente é alterado.</div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <input id="atdDiagTelefone" class="inp" style="width:180px" placeholder="Telefone (DDD+número)" value="">
          <button class="btn btn-primary btn-sm" onclick="_atdDiagRodar()">${lc('play', 13, '#fff')} Rodar diagnóstico</button>
        </div>
      </div>
      <div id="atdDiagResultados" style="display:none;border:1px solid var(--border);border-radius:var(--radius-card);overflow:hidden"></div>
    </div>`;
}

async function _atdDiagRodar() {
  const telefoneRaw = (document.getElementById('atdDiagTelefone')?.value || '').trim();
  const telefone = telefoneRaw.replace(/\D/g, '') || '5500000000000';
  const wrap = document.getElementById('atdDiagResultados');
  if (!wrap) return;

  wrap.style.display = 'block';
  wrap.innerHTML = `<div style="padding:16px;display:flex;align-items:center;gap:8px;color:var(--fg-muted);font-size:var(--text-sm)">${lc('loader', 16, 'var(--fg-subtle)')} Rodando diagnóstico...</div>`;

  const passos = [];
  const sb = _atdGetSbClient();

  async function passo(titulo, fn) {
    try {
      const resultado = await fn();
      passos.push({ ok: true, titulo, detalhe: resultado });
    } catch (e) {
      passos.push({ ok: false, titulo, detalhe: e?.message || String(e), codigo: e?.code, hint: e?.hint });
    }
  }

  // P1 · Sessão
  await passo('Autenticação / sessão', async () => {
    const { data: { session } } = await sb.auth.getSession();
    return session ? `Sessão Auth ativa — ${session.user?.email}` : 'Sem sessão Supabase Auth (anon key — esperado no sistema legado)';
  });

  // P2 · SELECT atd_contatos (RLS leitura)
  await passo('RLS: leitura em atd_contatos', async () => {
    const { data, error } = await sb.from('atd_contatos').select('id').limit(1);
    if (error) throw error;
    return `${data?.length ?? 0} linha(s) visível(is)`;
  });

  // P3 · UPSERT contato
  let contatoId = null;
  await passo('UPSERT atd_contatos (telefone de teste)', async () => {
    const { data, error } = await sb
      .from('atd_contatos')
      .upsert({ telefone, nome: '[diag]', canal_origem: 'whatsapp' }, { onConflict: 'telefone' })
      .select('id').single();
    if (error) throw error;
    if (!data) {
      // Upsert funcionou mas select pós-upsert não retornou — tenta buscar direto
      const { data: existe } = await sb.from('atd_contatos').select('id').eq('telefone', telefone).maybeSingle();
      if (existe) { contatoId = existe.id; return `Inserido/encontrado via busca direta — id: ${existe.id.slice(0,8)}... (select pós-upsert não retorna: RLS ou versão do SDK)`; }
      throw new Error('upsert não retornou dados e contato não encontrado na busca posterior');
    }
    contatoId = data.id;
    return `id: ${data.id.slice(0,8)}...`;
  });

  // P4 · Canal WhatsApp
  let canalId = null;
  await passo('Canal WhatsApp ativo (atd_canais)', async () => {
    const { data, error } = await sb.from('atd_canais').select('id,nome').eq('tipo', 'whatsapp').eq('ativo', true).limit(1).maybeSingle();
    if (error) throw error;
    if (!data) return 'Nenhum canal WhatsApp ativo — canal_id ficará null (não bloqueia)';
    canalId = data.id;
    return `"${data.nome}" — id: ${data.id.slice(0,8)}...`;
  });

  // P5 · SELECT atd_conversas (RLS leitura)
  await passo('RLS: leitura em atd_conversas', async () => {
    const { data, error } = await sb.from('atd_conversas').select('id').limit(1);
    if (error) throw error;
    return `${data?.length ?? 0} linha(s) visível(is)`;
  });

  // P6 · INSERT conversa (sem select)
  let conversaTmpId = null;
  await passo('INSERT atd_conversas (sem .select)', async () => {
    if (!contatoId) throw new Error('Pulado — contato não foi criado no passo anterior');
    const { error } = await sb.from('atd_conversas').insert({
      contato_id: contatoId, canal_id: canalId, canal_tipo: 'whatsapp',
      status: 'aberta', pedido_data: { _diag: true },
    });
    if (error) throw error;
    // Busca o id para limpar depois
    const { data: tmp } = await sb.from('atd_conversas').select('id').eq('contato_id', contatoId).eq('status', 'aberta').maybeSingle();
    conversaTmpId = tmp?.id ?? null;
    return 'INSERT aceito pelo banco';
  });

  // P7 · INSERT com .select('id').single() — o passo exato do código de produção
  await passo('INSERT atd_conversas com .select().single() (como o código usa)', async () => {
    if (!contatoId) throw new Error('Pulado — contato não disponível');
    // Limpa conversa anterior do P6 antes de inserir nova
    if (conversaTmpId) { await sb.from('atd_conversas').delete().eq('id', conversaTmpId); conversaTmpId = null; }
    const { data, error } = await sb.from('atd_conversas')
      .insert({ contato_id: contatoId, canal_id: canalId, canal_tipo: 'whatsapp', status: 'aberta', pedido_data: { _diag: true } })
      .select('id').single();
    if (error) throw error;
    if (!data) throw new Error('INSERT executou mas .select().single() retornou null — RLS bloqueia leitura pós-insert');
    conversaTmpId = data.id;
    return `Conversa criada com id: ${data.id.slice(0,8)}...`;
  });

  // Limpeza: remove conversa de diagnóstico
  if (conversaTmpId) await sb.from('atd_conversas').delete().eq('id', conversaTmpId);
  // Limpeza: remove contato de diagnóstico apenas se for o placeholder
  if (telefone === '5500000000000' && contatoId) await sb.from('atd_contatos').delete().eq('id', contatoId);

  // Render resultados
  const totalOk  = passos.filter(p => p.ok).length;
  const totalFail = passos.filter(p => !p.ok).length;
  const corHeader = totalFail === 0 ? 'var(--success-bg)' : 'var(--danger-bg,#fef2f2)';
  const textoHeader = totalFail === 0
    ? `${lc('check-circle', 15, 'var(--green)')} Todos os ${totalOk} passos passaram`
    : `${lc('alert-circle', 15, 'var(--red)')} ${totalFail} passo(s) falharam de ${passos.length}`;

  wrap.innerHTML = `
    <div style="padding:12px 16px;background:${corHeader};border-bottom:1px solid var(--border);font-size:var(--text-sm);font-weight:700;display:flex;align-items:center;gap:6px">
      ${textoHeader}
    </div>
    <div style="padding:8px 0">
      ${passos.map((p, i) => `
        <div style="display:flex;gap:10px;align-items:flex-start;padding:10px 16px;border-bottom:1px solid var(--border-subtle,var(--border));${i===passos.length-1?'border-bottom:none':''}">
          <div style="flex-shrink:0;margin-top:1px">${p.ok ? lc('check-circle', 15, 'var(--green)') : lc('x-circle', 15, 'var(--red)')}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:var(--text-xs);font-weight:700;color:${p.ok ? 'var(--text)' : 'var(--red)'};margin-bottom:2px">P${i+1} · ${p.titulo}</div>
            <div style="font-size:var(--text-xs);color:${p.ok ? 'var(--fg-muted)' : 'var(--red)'};word-break:break-word">${p.detalhe}${p.codigo ? ` <span style="opacity:.6">[${p.codigo}]</span>` : ''}${p.hint ? `<br><span style="opacity:.7">Hint: ${p.hint}</span>` : ''}</div>
          </div>
        </div>`).join('')}
    </div>`;
}

async function _atdCfgTemplatesRender(container) {
  container.innerHTML = `<div style="text-align:center;padding:32px;color:var(--fg-subtle)">${lc('loader', 18, 'var(--fg-subtle)')} Carregando...</div>`;
  const templates = await _atdGetTemplates();
  container.innerHTML = `
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
        <div>
          <div style="font-size:var(--text-md);font-weight:700;color:var(--text)">Templates HSM</div>
          <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:2px">Mensagens para iniciar conversas no WhatsApp. O nome do template deve ser exatamente o aprovado no Meta Business Manager.</div>
        </div>
        <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_atdTemplateNovoModal()">
          ${lc('plus', 14, '#fff')} Novo template
        </button>
      </div>
      ${templates.length === 0 ? `
        <div style="border:1.5px dashed var(--border);border-radius:var(--radius-card);padding:32px;text-align:center;color:var(--fg-subtle)">
          ${lc('layout', 32, 'var(--fg-subtle)')}<br>
          <div style="margin-top:10px;font-size:var(--text-sm)">Nenhum template cadastrado ainda.</div>
          <div style="font-size:var(--text-xs);margin-top:6px">Cadastre os templates aprovados no Meta Business Manager para poder enviar mensagens proativas.</div>
        </div>
      ` : templates.map(t => `
        <div class="card" style="margin-bottom:10px;padding:14px 16px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">
            <div style="flex:1;min-width:0">
              <div style="font-weight:700;font-size:var(--text-sm);color:var(--text)">${t.titulo}</div>
              <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:2px">Nome no Meta: <code style="background:var(--surface2);padding:1px 5px;border-radius:3px">${t.nome}</code> · Idioma: ${t.idioma || 'pt_BR'}</div>
              ${t.corpo_preview ? `<div style="font-size:var(--text-xs);color:var(--fg-subtle);margin-top:6px;white-space:pre-wrap;max-height:60px;overflow:hidden">${t.corpo_preview}</div>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0">
              <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_atdTemplateNovoModal('${t.id}')" title="Editar">${lc('edit-2', 13, 'var(--muted)')}</button>
              <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_atdTemplateExcluir('${t.id}')" title="Excluir">${lc('trash-2', 13, 'var(--red)')}</button>
            </div>
          </div>
        </div>`).join('')}
    </div>`;
}

async function _atdTemplateNovoModal(editId) {
  document.getElementById('popupAtdTemplateForm')?.remove();
  const popup = document.createElement('div');
  popup.id = 'popupAtdTemplateForm';
  popup.className = 'overlay open';
  popup.style.zIndex = '950';

  let t = null;
  if (editId) {
    const templates = await _atdGetTemplates();
    t = templates.find(x => x.id === editId) || null;
  }

  popup.innerHTML = `
    <div class="modal" style="max-width:480px">
      <div class="mbox" style="padding:20px 24px 24px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
          <div style="font-size:var(--text-md);font-weight:700;color:var(--text)">${t ? 'Editar template' : 'Novo template'}</div>
          <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="document.getElementById('popupAtdTemplateForm').remove()">${lc('x', 16, 'var(--muted)')}</button>
        </div>
        <div style="background:var(--surface2);border-radius:var(--radius-field);padding:10px 14px;margin-bottom:16px;font-size:var(--text-xs);color:var(--fg-muted)">
          ${lc('info', 12, 'var(--purple)')} O <strong>Nome no Meta</strong> deve ser exatamente o nome do template aprovado no Meta Business Manager (ex: <code>_vtp_atendimento_pedido</code>).
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">TÍTULO <span style="color:var(--fg-subtle);font-weight:400">(interno, aparece no seletor)</span></label>
          <input id="tplTitulo" class="inp d-input" placeholder="Atendimento ao Pedido" value="${t?.titulo || ''}">
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">NOME NO META <span style="color:var(--red)">*</span></label>
          <input id="tplNome" class="inp d-input" placeholder="_vtp_atendimento_pedido" value="${t?.nome || ''}">
        </div>
        <div class="field" style="margin-bottom:12px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">IDIOMA</label>
          <select id="tplIdioma" class="inp d-select">
            <option value="pt_BR" ${(t?.idioma||'pt_BR') === 'pt_BR' ? 'selected' : ''}>pt_BR (Português Brasil)</option>
            <option value="en_US" ${t?.idioma === 'en_US' ? 'selected' : ''}>en_US (English)</option>
            <option value="es" ${t?.idioma === 'es' ? 'selected' : ''}>es (Español)</option>
          </select>
        </div>
        <div class="field" style="margin-bottom:20px">
          <label style="font-size:var(--text-xs);font-weight:700;color:var(--fg-muted);display:block;margin-bottom:4px">PREVIEW DO CORPO <span style="color:var(--fg-subtle);font-weight:400">(use {{1}}, {{2}}... para as variáveis)</span></label>
          <textarea id="tplPreview" class="inp d-textarea" rows="4" placeholder="Olá {{1}}! Aqui é a Vai Ter Pizza. Seu pedido nº {{2}} está a caminho 🍕">${t?.corpo_preview || ''}</textarea>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('popupAtdTemplateForm').remove()">Cancelar</button>
          <button class="btn d-btn btn-primary d-btn-primary" onclick="_atdTemplateSalvar('${editId || ''}')">
            ${lc('save', 14, '#fff')} Salvar
          </button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });
}

async function _atdTemplateSalvar(editId) {
  const titulo  = document.getElementById('tplTitulo')?.value.trim();
  const nome    = document.getElementById('tplNome')?.value.trim();
  const idioma  = document.getElementById('tplIdioma')?.value || 'pt_BR';
  const preview = document.getElementById('tplPreview')?.value.trim();

  if (!nome) { toast('Nome no Meta é obrigatório', 'err'); return; }

  const entry = { titulo: titulo || nome, nome, idioma, corpo_preview: preview };
  if (editId) entry.id = editId;

  const { error } = await _atdSalvarTemplate(entry);
  if (error) { toast('Erro ao salvar: ' + (error.message || error), 'err'); return; }

  document.getElementById('popupAtdTemplateForm')?.remove();
  toast(editId ? 'Template atualizado!' : 'Template criado!', 'ok');

  const el = document.getElementById('atdCfgConteudo');
  if (el) _atdCfgTemplatesRender(el);
}

async function _atdTemplateExcluir(id) {
  if (!confirm('Excluir este template?')) return;
  const { error } = await _atdExcluirTemplate(id);
  if (error) { toast('Erro ao excluir: ' + (error.message || error), 'err'); return; }
  toast('Template excluído', 'ok');
  const el = document.getElementById('atdCfgConteudo');
  if (el) _atdCfgTemplatesRender(el);
}

// Formata dígitos de WhatsApp (ex: "558287949894") em "+55 (82) 8794-9894".
function _atdFormatarTelefoneBR(numero) {
  const d = String(numero || '').replace(/\D/g, '');
  if (!d.startsWith('55') || (d.length !== 12 && d.length !== 13)) return d ? `+${d}` : '';
  const ddd = d.slice(2, 4);
  const resto = d.slice(4);
  const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
  const fim  = resto.length === 9 ? resto.slice(5) : resto.slice(4);
  return `+55 (${ddd}) ${meio}-${fim}`;
}

// Status "ativo" em atd_canais só diz que o canal já foi configurado alguma
// vez — não reflete se a instância do WhatsApp está conectada AGORA (ela cai
// sozinha quando o aparelho é desvinculado, sessão expira etc.). Por isso
// sempre consulta o estado real na Evolution API antes de desenhar o card.
async function _atdBuscarStatusWhatsAppLive() {
  const BASE = typeof VTP_SUPABASE_URL !== 'undefined'
    ? VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1')
    : '';
  try {
    const r = await fetch(`${BASE}/wpp-connect?action=status`, { headers: { Authorization: vtpBearer() } });
    if (!r.ok) return { state: 'erro' };
    return await r.json();
  } catch {
    return { state: 'erro' };
  }
}

async function _atdRenderIntegracoes() {
  const wrap = document.getElementById('page-omnichannel');
  wrap.innerHTML = `<div style="padding:24px;text-align:center;color:var(--fg-subtle)">Carregando...</div>`;

  const sb = _atdGetSbClient();
  const [{ data: canais }, wppLive] = await Promise.all([
    sb.from('atd_canais').select('*'),
    _atdBuscarStatusWhatsAppLive(),
  ]);
  _atdState.canais = canais || [];

  const cards = ATD_CANAIS_DEFINICAO.map((def) => {
    const registro = _atdState.canais.find((c) => c.tipo === def.tipo);
    // WhatsApp: "conectado" vem do estado real da instância, não do flag do
    // banco — os outros canais continuam usando atd_canais.ativo normalmente.
    const conectado = def.tipo === 'whatsapp' ? wppLive.state === 'open' : !!registro?.ativo;

    let statusHtml, acaoHtml, detalheHtml = '';

    if (!def.disponivel) {
      statusHtml = `<span style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);background:var(--bg-subtle);padding:2px 8px;border-radius:var(--radius-selector)">Em breve</span>`;
      acaoHtml = `<button class="btn d-btn btn-ghost d-btn-ghost" disabled style="opacity:.5;cursor:not-allowed;font-size:var(--text-xs)">Indisponível</button>`;
    } else if (def.tipo === 'whatsapp' && registro?.ativo && !conectado) {
      // Já foi conectado alguma vez, mas a instância caiu agora.
      const motivo = wppLive.state === 'connecting' ? 'Conectando…' : wppLive.state === 'erro' ? 'Erro ao checar status' : 'Desconectado';
      const cor = wppLive.state === 'connecting' ? 'var(--warning-fg)' : 'var(--danger-fg)';
      const bg  = wppLive.state === 'connecting' ? 'var(--warning-bg)' : 'var(--danger-bg)';
      statusHtml = `<span style="font-size:var(--text-2xs);font-weight:700;color:${cor};background:${bg};padding:2px 8px;border-radius:var(--radius-selector)">${lc('alert-triangle', 10, 'currentColor')} ${motivo}</span>`;
      if (wppLive.numero) {
        detalheHtml = `<div style="font-size:var(--text-2xs);color:var(--fg-subtle)">Último número: ${_atdFormatarTelefoneBR(wppLive.numero)}${wppLive.nome_perfil ? ` · ${wppLive.nome_perfil}` : ''}</div>`;
      }
      acaoHtml = `<button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs)" onclick="_atdAbrirQRWhatsApp()">${lc('smartphone', 13, '#fff')} Reconectar</button>`;
    } else if (conectado) {
      statusHtml = `<span style="font-size:var(--text-2xs);font-weight:700;color:var(--success-fg);background:var(--success-bg);padding:2px 8px;border-radius:var(--radius-selector)">${lc('check', 10, 'currentColor')} Conectado</span>`;
      if (def.tipo === 'whatsapp') {
        if (wppLive.numero) {
          detalheHtml = `<div style="font-size:var(--text-2xs);color:var(--fg-subtle)">${_atdFormatarTelefoneBR(wppLive.numero)}${wppLive.nome_perfil ? ` · ${wppLive.nome_perfil}` : ''}</div>`;
        }
        acaoHtml = `<button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" onclick="_atdAbrirQRWhatsApp()">Reconectar / Trocar número</button>`;
      } else {
        acaoHtml = `<button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" onclick="_atdAbrirDetalheCanal('${def.tipo}')">Gerenciar</button>`;
      }
    } else {
      // iFood: sempre disponível, status vem da configuração de credenciais (não de atd_canais)
      if (def.tipo === 'ifood') {
        statusHtml = `<span style="font-size:var(--text-2xs);font-weight:700;color:#EA1D2C;background:#EA1D2C18;padding:2px 8px;border-radius:var(--radius-selector)">Via API iFood</span>`;
        acaoHtml = `<button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs);background:#EA1D2C;border-color:#EA1D2C" onclick="_atdIrParaAvaliacoesIfood()">${lc('star', 13, '#fff')} Ver Avaliações</button>`;
      } else {
        statusHtml = `<span style="font-size:var(--text-2xs);font-weight:700;color:var(--fg-subtle);background:var(--bg-subtle);padding:2px 8px;border-radius:var(--radius-selector)">Não conectado</span>`;
        if (def.tipo === 'whatsapp') {
          acaoHtml = `<button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs)" onclick="_atdAbrirQRWhatsApp()">${lc('smartphone', 13, '#fff')} Conectar via QR Code</button>`;
        } else if (def.tipo === 'instagram') {
          acaoHtml = `<button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs)" onclick="_atdAbrirGuiaInstagram()">${lc('link', 13, '#fff')} Conectar</button>`;
        } else {
          acaoHtml = `<button class="btn d-btn btn-primary d-btn-primary" style="font-size:var(--text-xs)" disabled>Conectar</button>`;
        }
      }
    }

    return `
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-box);padding:16px;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;align-items:center;gap:10px">
          <span style="width:38px;height:38px;border-radius:var(--radius-field);background:${def.cor}18;display:flex;align-items:center;justify-content:center;flex-shrink:0">
            ${_atdIconeCanal(def.tipo, 22)}
          </span>
          <div style="flex:1">
            <div style="font-weight:700;color:var(--text);font-size:var(--text-sm)">${def.nome}</div>
            ${statusHtml}
          </div>
        </div>
        ${detalheHtml}
        <div style="display:flex;justify-content:flex-end">${acaoHtml}</div>
      </div>`;
  }).join('');

  wrap.innerHTML = `
    <div style="margin-bottom:14px;color:var(--fg-muted);font-size:var(--text-sm)">
      Conecte os canais de atendimento. Mensagens de qualquer canal conectado aparecem juntas no Inbox.
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(240px, 1fr));gap:14px">
      ${cards}
    </div>
  `;
}

function _atdAbrirDetalheCanal(tipo) {
  if (tipo === 'instagram') _atdAbrirGuiaInstagram();
  if (tipo === 'ifood') _atdIrParaAvaliacoesIfood();
}

function _atdIrParaAvaliacoesIfood() {
  _atdPaginaAtiva = 'avaliacoes-ifood';
  renderOmnichannel();
}

async function _atdAbrirQRWhatsApp() {
  const modal = document.createElement('div');
  modal.id = 'popupAtdQRWhatsApp';
  modal.style = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px';
  modal.innerHTML = `
    <div style="background:var(--bg-elevated);border-radius:var(--radius-box);width:100%;max-width:420px;padding:28px;text-align:center">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
        <div style="font-weight:800;font-size:var(--text-lg);color:var(--text);display:flex;align-items:center;gap:8px">
          ${_atdIconeCanal('whatsapp', 20)} Conectar WhatsApp
        </div>
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_atdFecharQRWhatsApp()">${lc('x', 16, 'currentColor')}</button>
      </div>
      <div id="atdQRStatus" style="color:var(--fg-muted);font-size:var(--text-sm);margin-bottom:16px">Verificando conexão...</div>
      <div id="atdQRImagem" style="min-height:200px;display:flex;align-items:center;justify-content:center"></div>
      <div id="atdQRAcoes" style="margin-top:20px;display:flex;flex-direction:column;gap:8px"></div>
    </div>`;
  document.body.appendChild(modal);
  await _atdQRVerificarStatus();
}

function _atdFecharQRWhatsApp() {
  clearInterval(window._atdQRPollInterval);
  document.getElementById('popupAtdQRWhatsApp')?.remove();
}

async function _atdQRVerificarStatus() {
  const BASE = typeof VTP_SUPABASE_URL !== 'undefined'
    ? VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1')
    : '';
  const statusDiv = document.getElementById('atdQRStatus');
  const imagemDiv = document.getElementById('atdQRImagem');
  const acoesDiv  = document.getElementById('atdQRAcoes');
  if (!statusDiv) return;

  try {
    const r = await fetch(`${BASE}/wpp-connect?action=status`, { headers: { Authorization: vtpBearer() } });
    const { state } = await r.json();

    if (state === 'open') {
      statusDiv.innerHTML = `<span style="color:var(--success-fg);font-weight:700">${lc('check-circle', 16, 'var(--green)')} WhatsApp conectado!</span>`;
      imagemDiv.innerHTML = `<div style="font-size:48px">✅</div>`;
      acoesDiv.innerHTML = `
        <button class="btn d-btn btn-ghost d-btn-ghost" style="color:var(--danger-fg);font-size:var(--text-xs)" onclick="_atdQRDesconectar()">
          ${lc('log-out', 13, 'currentColor')} Desconectar / Trocar número
        </button>
        <button class="btn d-btn btn-primary d-btn-primary" onclick="_atdFecharQRWhatsApp()">Fechar</button>`;
      clearInterval(window._atdQRPollInterval);
    } else {
      statusDiv.textContent = 'Escaneie o QR Code com o WhatsApp do número que deseja conectar:';
      await _atdQRCarregar();
      clearInterval(window._atdQRPollInterval);
      window._atdQRPollInterval = setInterval(async () => {
        const r2 = await fetch(`${BASE}/wpp-connect?action=status`, { headers: { Authorization: vtpBearer() } });
        const { state: s2 } = await r2.json();
        if (s2 === 'open') {
          clearInterval(window._atdQRPollInterval);
          await _atdQRVerificarStatus();
          await _atdRenderIntegracoes();
        }
      }, 4000);
    }
  } catch (e) {
    statusDiv.textContent = 'Erro ao verificar conexão. Tente novamente.';
  }
}

async function _atdQRCarregar() {
  const BASE = typeof VTP_SUPABASE_URL !== 'undefined'
    ? VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1')
    : '';
  const imagemDiv = document.getElementById('atdQRImagem');
  const acoesDiv  = document.getElementById('atdQRAcoes');
  if (!imagemDiv) return;

  imagemDiv.innerHTML = `<div style="color:var(--fg-subtle);font-size:var(--text-sm)">Gerando QR Code...</div>`;
  try {
    const r = await fetch(`${BASE}/wpp-connect?action=qr`, { headers: { Authorization: vtpBearer() } });
    const { base64 } = await r.json();
    if (base64) {
      imagemDiv.innerHTML = `<img src="${base64}" style="width:220px;height:220px;border-radius:var(--radius-field);border:4px solid var(--border)" alt="QR Code WhatsApp">`;
      acoesDiv.innerHTML = `<button class="btn d-btn btn-ghost d-btn-ghost" style="font-size:var(--text-xs)" onclick="_atdQRCarregar()">${lc('refresh-cw', 13, 'currentColor')} Atualizar QR</button>`;
    } else {
      imagemDiv.innerHTML = `<div style="color:var(--fg-subtle);font-size:var(--text-sm)">Não foi possível gerar o QR Code. A instância pode já estar conectada.</div>`;
    }
  } catch {
    imagemDiv.innerHTML = `<div style="color:var(--danger-fg);font-size:var(--text-sm)">Erro ao gerar QR Code.</div>`;
  }
}

async function _atdEncaminharLocalizacao(lat, lng) {
  const sb = _atdGetSbClient();
  const BASE = VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1');

  // Busca contatos com telefone cadastrado
  const { data: contatos } = await sb
    .from('atd_contatos')
    .select('id, nome, telefone')
    .not('telefone', 'is', null)
    .order('nome', { ascending: true })
    .limit(100);

  const modal = document.createElement('div');
  modal.id = 'popupEncaminharLoc';
  modal.style = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px';
  modal.innerHTML = `
    <div style="background:var(--bg-elevated);border-radius:var(--radius-box);width:100%;max-width:400px;padding:24px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <div style="font-weight:800;font-size:var(--text-base);display:flex;align-items:center;gap:8px">
          ${lc('send', 16, 'var(--purple)')} Encaminhar localização
        </div>
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('popupEncaminharLoc').remove()">${lc('x',15,'currentColor')}</button>
      </div>

      <div style="font-size:var(--text-xs);color:var(--fg-subtle);margin-bottom:10px">Buscar na lista de contatos:</div>
      <input id="encLocBusca" class="inp d-input" placeholder="Nome ou número..." oninput="_atdEncLocFiltrar()" autocomplete="off" style="margin-bottom:8px">
      <div id="encLocLista" style="max-height:180px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-field);margin-bottom:14px">
        ${(contatos || []).map(c => `
          <div class="enc-loc-item" data-tel="${c.telefone}" data-nome="${c.nome || c.telefone}"
               style="padding:9px 12px;cursor:pointer;font-size:var(--text-sm);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center"
               onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background=''"
               onclick="_atdEncLocSelecionar('${c.telefone}','${(c.nome || c.telefone).replace(/'/g,"\\'")}')">
            <span>${c.nome || c.telefone}</span>
            <span style="color:var(--fg-subtle);font-size:var(--text-2xs)">${c.telefone}</span>
          </div>`).join('') || '<div style="padding:12px;color:var(--fg-subtle);font-size:var(--text-sm);text-align:center">Nenhum contato com telefone cadastrado</div>'}
      </div>

      <div style="font-size:var(--text-xs);color:var(--fg-subtle);margin-bottom:6px">Ou digite o número manualmente:</div>
      <input id="encLocNumero" class="inp d-input" placeholder="Ex: 82999999999" type="tel" style="margin-bottom:14px" oninput="document.getElementById('encLocNomeSelecionado').value=''">
      <input id="encLocNomeSelecionado" type="hidden" value="">

      <button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="_atdEncLocEnviar(${lat},${lng})">
        ${lc('send', 13, '#fff')} Encaminhar
      </button>
      <div id="encLocStatus" style="margin-top:10px;font-size:var(--text-xs);text-align:center;color:var(--fg-subtle)"></div>
    </div>`;
  document.body.appendChild(modal);
}

function _atdEncLocFiltrar() {
  const q = document.getElementById('encLocBusca')?.value.toLowerCase() || '';
  document.querySelectorAll('.enc-loc-item').forEach(el => {
    const match = (el.dataset.nome + el.dataset.tel).toLowerCase().includes(q);
    el.style.display = match ? '' : 'none';
  });
}

function _atdEncLocSelecionar(tel, nome) {
  const input = document.getElementById('encLocNumero');
  if (input) { input.value = tel; input.focus(); }
  const nomeInput = document.getElementById('encLocNomeSelecionado');
  if (nomeInput) nomeInput.value = nome || tel;
}

async function _atdEncLocEnviar(lat, lng) {
  const numero = document.getElementById('encLocNumero')?.value.trim();
  const statusDiv = document.getElementById('encLocStatus');
  if (!numero) { if (statusDiv) statusDiv.textContent = 'Digite ou selecione um número.'; return; }

  const BASE = VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1');
  if (statusDiv) statusDiv.textContent = 'Enviando...';

  try {
    const r = await fetch(`${BASE}/wpp-connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
      body: JSON.stringify({ action: 'forward-location', number: numero, latitude: lat, longitude: lng }),
    });
    const d = await r.json();
    if (r.ok && d.ok !== false) {
      if (statusDiv) statusDiv.innerHTML = `<span style="color:var(--success-fg)">✓ Localização enviada!</span>`;
      // Registra nota interna na conversa para o atendente saber que foi enviado
      const convId = _atdState.conversaAtivaId;
      if (convId) {
        const nomeLabel = document.getElementById('encLocNomeSelecionado')?.value?.trim() || numero;
        await fetch(`${BASE}/enviar-mensagem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() },
          body: JSON.stringify({
            conversa_id: convId,
            texto: `📍 Localização encaminhada para ${nomeLabel} (${numero})`,
            atendente_id: _atdState.user?.id ?? null,
            visibilidade: 'interna',
          }),
        });
      }
      setTimeout(() => document.getElementById('popupEncaminharLoc')?.remove(), 1500);
    } else {
      if (statusDiv) statusDiv.innerHTML = `<span style="color:var(--danger-fg)">Erro: ${d.detalhe?.message || 'falha ao enviar'}</span>`;
    }
  } catch (e) {
    if (statusDiv) statusDiv.innerHTML = `<span style="color:var(--danger-fg)">Erro de conexão.</span>`;
  }
}

async function _atdQRDesconectar() {
  const BASE = typeof VTP_SUPABASE_URL !== 'undefined'
    ? VTP_SUPABASE_URL.replace('supabase.co', 'supabase.co/functions/v1')
    : '';
  const acoesDiv = document.getElementById('atdQRAcoes');
  if (acoesDiv) acoesDiv.innerHTML = `<div style="color:var(--fg-muted);font-size:var(--text-sm)">Desconectando...</div>`;
  await fetch(`${BASE}/wpp-connect`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: vtpBearer() }, body: JSON.stringify({ action: 'disconnect' }) });
  await _atdQRVerificarStatus();
}

function _atdAbrirGuiaInstagram() {
  const registro = _atdState.canais?.find((c) => c.tipo === 'instagram');
  const pageIdAtual = registro?.config?.page_id || '';
  const igIdAtual = registro?.config?.ig_business_account_id || '';

  const modal = document.createElement('div');
  modal.id = 'popupAtdGuiaInstagram';
  modal.style = 'position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px';
  modal.innerHTML = `
    <div style="background:var(--bg-elevated);border-radius:var(--radius-box);max-width:560px;width:100%;max-height:85vh;overflow-y:auto;padding:24px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <div style="font-weight:800;font-size:var(--text-lg);color:var(--text);display:flex;align-items:center;gap:8px">
          ${lc('camera', 18, '#E1306C')} Conectar Instagram
        </div>
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('popupAtdGuiaInstagram').remove()">${lc('x', 16, 'currentColor')}</button>
      </div>

      <div style="font-size:var(--text-sm);color:var(--fg-muted);margin-bottom:16px">
        A integração usa a API oficial da Meta (Instagram Messaging API). Antes de configurar aqui, você precisa preparar o lado da Meta — isso só pode ser feito por você, com login na sua conta:
      </div>

      <ol style="font-size:var(--text-sm);color:var(--text);line-height:1.7;padding-left:20px;margin-bottom:18px">
        <li>Crie um app em <strong>developers.facebook.com</strong> (tipo "Business").</li>
        <li>No app, adicione o produto <strong>"Instagram"</strong> (Instagram API with Instagram Login ou via Página do Facebook).</li>
        <li>Vincule a <strong>Página do Facebook</strong> da pizzaria à conta <strong>Instagram Business/Creator</strong> (precisa estar como profissional, não pessoal).</li>
        <li>Gere um <strong>Page Access Token</strong> com as permissões <code>instagram_basic</code> e <code>instagram_manage_messages</code>.</li>
        <li>Anote o <strong>Page ID</strong> e o <strong>Instagram Business Account ID</strong> (aparecem no Graph API Explorer).</li>
      </ol>

      <div style="background:var(--warning-bg);border:1px dashed var(--warning-border);border-radius:var(--radius-field);padding:10px 12px;font-size:var(--text-xs);color:var(--text);margin-bottom:18px">
        ${lc('shield', 13, 'currentColor')} O Access Token e o App Secret são credenciais sensíveis — nunca cole eles no chat. Quando tiver em mãos, eu te passo o comando exato pra salvar como secret no Supabase (igual fizemos com a chave da Anthropic).
      </div>

      <div style="font-weight:700;font-size:var(--text-sm);color:var(--text);margin-bottom:8px">Quando tiver os IDs (não-sensíveis), preencha aqui:</div>
      <label style="font-size:var(--text-xs);color:var(--fg-muted)">Page ID (Facebook)</label>
      <input id="atdInstaPageId" class="inp d-input" style="margin-bottom:10px" placeholder="Ex: 123456789012345" value="${pageIdAtual}">
      <label style="font-size:var(--text-xs);color:var(--fg-muted)">Instagram Business Account ID</label>
      <input id="atdInstaIgId" class="inp d-input" style="margin-bottom:16px" placeholder="Ex: 178414..." value="${igIdAtual}">

      <button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="_atdSalvarConfigInstagram()">
        ${lc('save', 14, '#fff')} Salvar e continuar
      </button>
    </div>
  `;
  document.body.appendChild(modal);
}

async function _atdSalvarConfigInstagram() {
  const pageId = document.getElementById('atdInstaPageId').value.trim();
  const igId = document.getElementById('atdInstaIgId').value.trim();
  if (!pageId || !igId) { toast('Preencha os dois campos', 'err'); return; }

  const sb = _atdGetSbClient();
  const registro = _atdState.canais?.find((c) => c.tipo === 'instagram');

  const payload = {
    tipo: 'instagram',
    nome: 'Instagram VTP',
    config: { page_id: pageId, ig_business_account_id: igId, status: 'aguardando_token' },
    ativo: false, // só fica true depois que o Access Token estiver configurado e o webhook validado
  };

  const { error } = registro
    ? await sb.from('atd_canais').update(payload).eq('id', registro.id)
    : await sb.from('atd_canais').insert(payload);

  if (error) { toast('Erro ao salvar configuração', 'err'); return; }

  document.getElementById('popupAtdGuiaInstagram')?.remove();
  toast('IDs salvos! Agora me avise quando tiver o Access Token pra eu te guiar no próximo passo.', 'ok');
  await _atdRenderIntegracoes();
}
