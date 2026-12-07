/**
 * VTP Compras — Vai Ter Pizza!
 * login.js — Sistema de autenticação e controle de permissões
 */

// ══════════════════════════════════════════════════════════════
// PERMISSÕES POR MÓDULO
// ══════════════════════════════════════════════════════════════

const MODULE_PERMISSIONS = {
  dashboard:     ['gerente', 'supervisor', 'comprador', 'funcionario'],
  omnichannel:   ['gerente', 'supervisor', 'comprador', 'funcionario'],
  marketing:     ['gerente', 'supervisor'],
  operacao:      ['gerente', 'supervisor', 'comprador', 'funcionario'],
  estoque:       ['gerente', 'supervisor', 'comprador'],
  preproducao:   ['gerente', 'supervisor', 'comprador'],
  desperdicio:   ['gerente', 'supervisor'],
  compras:       ['gerente', 'supervisor', 'comprador'],
  vendas:        ['gerente', 'supervisor'],
  cmv:           ['gerente', 'supervisor'],
  previsao:      ['gerente', 'supervisor', 'comprador'],
  cadastros:     ['gerente', 'supervisor'],
  configuracoes: ['gerente'],
  relatorios:    ['gerente', 'supervisor'],
  usuarios:      ['gerente'],
  checklist:     ['gerente', 'supervisor', 'comprador', 'funcionario'],
  manutencao:    ['gerente', 'supervisor', 'comprador'],
  inventario:    ['gerente', 'supervisor', 'comprador'],
  alertas:       ['gerente', 'supervisor', 'comprador'],
  rh:            ['gerente', 'supervisor'],
  auditoria:     ['gerente', 'supervisor'],
  etiquetagem:   ['gerente', 'supervisor', 'comprador', 'funcionario'],
  kds:           ['gerente', 'supervisor', 'comprador', 'funcionario'],
  gestao:        ['gerente', 'supervisor'],
  financeiro:    ['gerente'],
};

// Módulo → label de permissão granular (árvore de Perfis de Acesso em Configurações → Usuários).
// Usado para que a edição de perfil/permissões individuais controle de fato a visibilidade
// de TODOS os módulos (antes só Etiquetagem era ligada a essa árvore). Módulo sem entrada
// aqui (ex.: 'operacao', que é só o agrupador visual) cai no fallback por role acima.
const MOD_PERM_LABEL = {
  dashboard:     'Ver Dashboard',
  omnichannel:   'Omnichannel',
  marketing:     'Marketing',
  estoque:       'Estoque',
  preproducao:   'Pré-produção',
  desperdicio:   'Desperdício',
  compras:       'Compras',
  vendas:        'Vendas',
  cmv:           'CMV',
  previsao:      'Previsão',
  configuracoes: 'Configurações',
  relatorios:    'Relatórios',
  checklist:     ['Checklist Meu', 'Checklist'],
  manutencao:    'Manutenção',
  inventario:    'Inventário',
  alertas:       'Alertas',
  rh:            'RH',
  etiquetagem:   'Etiquetagem',
  gestao:        ['Gestão: Plano de Ação', 'Gestão: Raio X', 'Gestão: Processos'],
  financeiro:    ['Financeiro: Lançamentos', 'Financeiro: Fluxo de caixa', 'Financeiro: Análises', 'Financeiro: Configurações'],
};

// Retorna true/false se o módulo tem label mapeado, ou null se não mapeado (sem opinião)
function _hasModPerm(perms, mod) {
  const label = MOD_PERM_LABEL[mod];
  if (!label) return null;
  return Array.isArray(label) ? label.some(l => perms.includes(l)) : perms.includes(label);
}

// ══════════════════════════════════════════════════════════════
// SESSÃO
// ══════════════════════════════════════════════════════════════

function getCurrentUser() {
  return JSON.parse(sessionStorage.getItem('vtp_session') || 'null');
}

function setSession(user) {
  sessionStorage.setItem('vtp_session', JSON.stringify(user));
}

function clearSession() {
  sessionStorage.removeItem('vtp_session');
}

function isLoggedIn() {
  return !!getCurrentUser();
}

// ══════════════════════════════════════════════════════════════
// TELA DE LOGIN
// ══════════════════════════════════════════════════════════════

function showLogin() {
  document.getElementById('loginScreen').classList.add('open');
  document.getElementById('appScreen').style.display    = 'none';
  document.getElementById('loginEmail').value    = '';
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginError').textContent = '';
  setTimeout(() => document.getElementById('loginEmail').focus(), 100);
}

function showApp() {
  document.getElementById('loginScreen').classList.remove('open');
  document.getElementById('appScreen').style.display   = 'flex';
  if (typeof _updateSidebarLogo === 'function') _updateSidebarLogo();
}

// ══════════════════════════════════════════════════════════════
// SUPABASE AUTH — sessão no servidor (docs/auth-supabase-plano.md, F1)
// A senha é conferida pelo Supabase Auth. No primeiro acesso depois da troca,
// a Edge Function auth-entrar confere a senha antiga e cria a conta com a
// mesma senha. vtp_session (sessionStorage) continua só como cache do usuário
// do app para getCurrentUser().
// ══════════════════════════════════════════════════════════════

// Chama uma Edge Function com o JWT da sessão (ou a anon key, sem sessão).
// Sempre devolve um objeto { ok, erro?, ... }.
async function _vtpFn(nome, body) {
  try {
    const { data, error } = await vtpSb().functions.invoke(nome, { body });
    if (!error) return data || { ok: false, erro: 'Resposta vazia do servidor' };
    // Resposta da nossa função com status de erro ({ ok:false, erro }); outra coisa
    // (função não publicada, gateway) vira mensagem genérica.
    try { const j = await error.context?.json?.(); if (j && 'ok' in j) return j; } catch (_) {}
    return { ok: false, erro: 'Sem conexão com o servidor. Tente de novo.' };
  } catch (e) {
    return { ok: false, erro: 'Sem conexão com o servidor. Tente de novo.' };
  }
}

// Depois do signIn (ou ao restaurar a sessão): qual usuário do app é este?
async function _vtpAbrirSessao() {
  const { data, error } = await vtpSb().rpc('app_minha_sessao');
  if (error) return { erro: 'Não foi possível abrir sua sessão: ' + error.message };
  if (!data || !data.vtp_user_id) return { erro: 'Seu acesso não está ligado a um usuário do app. Fale com o gerente.' };
  if (!data.ativo) return { erro: 'Usuário inativo. Fale com o gerente.' };
  const user = (users || []).find(u => String(u.id) === String(data.vtp_user_id));
  if (!user) return { erro: 'Usuário não encontrado. Recarregue a página.' };
  return { user, trocar: !!data.trocar_senha };
}

// Atualiza o avatar em todas as cópias existentes (header desktop + mobile)
function _syncAvatarUI(name, foto) {
  const html = foto
    ? `<img src="${foto}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">`
    : name.charAt(0).toUpperCase();
  document.querySelectorAll('#sbAvatar, #sbAvatar-m').forEach(el => {
    if (foto) el.innerHTML = html; else el.textContent = html;
  });
}

function _mostrarUsuarioUI(user) {
  const sbName = document.getElementById('sbUserName');
  if (sbName) sbName.textContent = user.name;
  const sbRole = document.getElementById('sbUserRole');
  if (sbRole) { const p=PERMS[user.role]; sbRole.innerHTML = p ? (lc(p.icon||'user',11,p.color) + ' ' + p.label) : user.role; }
  _syncAvatarUI(user.name, user.foto);
  const dashBadge = document.getElementById('dashRoleBadge');
  if (dashBadge) dashBadge.textContent = (PERMS[user.role]?.label || user.role) + ' · ' + user.name;
}

// Libera o app para o usuário. novoLogin = veio da tela de login (vs. sessão restaurada).
function _entrarNoApp(user, novoLogin) {
  setSession(user);
  applyPermissions(user);
  showApp();
  if (novoLogin) {
    logAudit('login', 'Acesso ao sistema', 'sistema');
    if (user.role === 'funcionario') goModule('checklist'); else renderDashboard();
  } else {
    _vtpRestoreRoute(); // restaura o módulo salvo no hash (ex: #estoque)
  }
  _mostrarUsuarioUI(user);
}

async function doLogin() {
  const email    = document.getElementById('loginEmail').value.trim().toLowerCase();
  const password = document.getElementById('loginPassword').value;
  const errorEl  = document.getElementById('loginError');
  const btnLogin = document.querySelector('#loginForm .btn-primary');

  if (!email || !password) {
    errorEl.textContent = 'Preencha e-mail e senha.';
    return;
  }

  errorEl.textContent = '';
  if (btnLogin) { btnLogin.disabled = true; btnLogin.textContent = 'Verificando...'; }
  const falhar = msg => {
    if (btnLogin) { btnLogin.disabled = false; btnLogin.textContent = 'Entrar →'; }
    errorEl.textContent = msg;
    shakeForm();
  };

  const sb = vtpSb();
  let { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    const codigo = error.code || '';
    if (codigo === 'user_banned') return falhar('Usuário inativo. Fale com o gerente.');
    if (codigo && codigo !== 'invalid_credentials') return falhar('Não foi possível entrar: ' + error.message);
    // Primeiro acesso depois da troca do login: confere a senha antiga e cria a conta.
    const r = await _vtpFn('auth-entrar', { acao: 'entrar', email, senha: password });
    if (!r.ok) return falhar(r.erro || 'E-mail ou senha incorretos.');
    ({ error } = await sb.auth.signInWithPassword({ email, password }));
    if (error) return falhar('Não foi possível entrar: ' + error.message);
  }

  // Recarrega com a sessão aberta: o boot sincroniza os dados já como usuário
  // (desde a F7 a anon key não lê nada) e initAuth abre o app — ou a tela
  // "Crie sua senha" / a mensagem de acesso recusado.
  if (btnLogin) btnLogin.textContent = 'Entrando...';
  try { sessionStorage.setItem('vtp_login_novo', '1'); } catch (_) {}
  location.reload();
}

function doLogout() {
  logAudit('logout', 'Saiu do sistema', 'sistema');
  clearSession();
  // scope local: sai só deste aparelho (global derrubaria a pessoa nos outros).
  showLogin();
  // Espera o registro de auditoria subir (db.js grava com 400 ms de atraso e
  // precisa da sessão), sai e recarrega: a página não guarda em memória os
  // dados de quem saiu.
  setTimeout(() => {
    vtpSb().auth.signOut({ scope: 'local' }).catch(() => {}).finally(() => location.reload());
  }, 900);
}

// Senha padrão do perfil ou provisória do gerente: cria uma senha própria antes de usar o app.
function _mostrarTrocaObrigatoria(user) {
  const ls = document.getElementById('loginScreen');
  if (ls) ls.classList.add('open');
  document.getElementById('appScreen').style.display = 'none';
  const form = document.getElementById('loginForm');
  if (!form) return;
  form.innerHTML = `
    <div style="text-align:center;margin-bottom:24px">
      <div style="width:72px;height:72px;border-radius:var(--radius-box);overflow:hidden;margin:0 auto 12px;box-shadow:var(--shadow-md)">
        <img src="assets/logo-bg.jpg" alt="VTP360" style="width:100%;height:100%;object-fit:cover">
      </div>
      <div style="font-size:var(--text-lg);font-weight:800;color:var(--fg)">Crie sua senha</div>
      <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:6px;line-height:1.5">
        Olá, ${String(user.name || '').split(' ')[0]}! Você entrou com uma senha padrão ou provisória.
        Para continuar, crie uma senha só sua.
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:14px">
      <div class="field">
        <label>Nova senha</label>
        <input class="inp d-input" type="password" id="novaSenha" placeholder="mínimo 6 caracteres" autocomplete="new-password">
      </div>
      <div class="field">
        <label>Confirmar nova senha</label>
        <input class="inp d-input" type="password" id="novaSenhaConf" placeholder="repita a senha" autocomplete="new-password">
      </div>
      <div id="novaSenhaErr" style="font-size:var(--text-xs);color:var(--red);min-height:18px;text-align:center"></div>
      <button class="btn d-btn btn-primary d-btn-primary" id="novaSenhaBtn" onclick="_salvarSenhaObrigatoria()" style="width:100%;justify-content:center;padding:11px">Salvar e entrar</button>
      <button type="button" class="btn d-btn btn-ghost d-btn-ghost" onclick="doLogout()" style="width:100%;justify-content:center">Sair</button>
    </div>`;
  setTimeout(() => document.getElementById('novaSenha')?.focus(), 60);
}

async function _salvarSenhaObrigatoria() {
  const nova = document.getElementById('novaSenha')?.value;
  const conf = document.getElementById('novaSenhaConf')?.value;
  const err  = document.getElementById('novaSenhaErr');
  const btn  = document.getElementById('novaSenhaBtn');
  if (!nova || nova.length < 6) { err.textContent = 'A senha precisa ter pelo menos 6 caracteres.'; return; }
  if (nova !== conf)            { err.textContent = 'As senhas não coincidem.'; return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
  const r = await _vtpFn('auth-entrar', { acao: 'trocar_senha', senha: nova });
  if (!r.ok) {
    if (btn) { btn.disabled = false; btn.textContent = 'Salvar e entrar'; }
    err.textContent = r.erro || 'Não foi possível salvar a senha.';
    return;
  }
  // Recarrega: initAuth encontra a sessão já liberada e abre o app.
  location.reload();
}

function shakeForm() {
  const form = document.getElementById('loginForm');
  form.classList.add('shake');
  setTimeout(() => form.classList.remove('shake'), 500);
}

// ══════════════════════════════════════════════════════════════
// PERMISSÕES — esconde itens da sidebar que o perfil não acessa
// ══════════════════════════════════════════════════════════════

function applyPermissions(user) {
  const role  = user.role;
  const perms = typeof getUserPerms === 'function' ? getUserPerms(user) : [];

  // Submódulos que só existem dentro do flyout de Operação — sem nav próprio no sidebar
  const _OPERACAO_MODS = ['preproducao','desperdicio','previsao','manutencao','inventario'];

  // nav-operacao: visível se o usuário tem acesso a pelo menos 1 submódulo real
  const hasOperacaoAccess = _OPERACAO_MODS.some(m => {
    const viaPerms = _hasModPerm(perms, m);
    return viaPerms !== null ? viaPerms : (MODULE_PERMISSIONS[m] || []).includes(role);
  });
  const navOp = document.getElementById('nav-operacao');
  if (navOp) navOp.style.display = hasOperacaoAccess ? '' : 'none';

  Object.entries(MODULE_PERMISSIONS).forEach(([mod, roles]) => {
    if (mod === 'operacao' || _OPERACAO_MODS.includes(mod)) return; // controlado via nav-operacao
    const navEl = document.getElementById(`nav-${mod}`);
    if (!navEl) return;
    const viaPerms = _hasModPerm(perms, mod);
    navEl.style.display = (viaPerms !== null ? viaPerms : roles.includes(role)) ? '' : 'none';
  });
  // Espelha a visibilidade de Notificações na cópia mobile do header
  const alertasM = document.getElementById('nav-alertas-m');
  if (alertasM) alertasM.style.display = document.getElementById('nav-alertas')?.style.display || '';
  _updateSections();
  if (typeof atualizarBadgeAlertas === 'function') atualizarBadgeAlertas();
}

function _updateSections() {
  // Esconde seção "Configuração" se todos os itens estiverem ocultos
  const sections = document.querySelectorAll('.sb-section');
  sections.forEach(section => {
    let next = section.nextElementSibling;
    let hasVisible = false;
    while (next && !next.classList.contains('sb-section')) {
      if (next.style.display !== 'none' && next.classList.contains('sb-item')) {
        hasVisible = true;
        break;
      }
      next = next.nextElementSibling;
    }
    section.style.display = hasVisible ? '' : 'none';
  });
}

function canAccess(mod) {
  const sessao = getCurrentUser();
  if (!sessao) return false;
  // A sessão guarda o usuário do momento do login; permissões alteradas depois
  // (Configurações → Usuários) só valem com o cadastro atual.
  const user = (typeof users !== 'undefined' && users.find(u => u.id === sessao.id)) || sessao;
  const perms    = typeof getUserPerms === 'function' ? getUserPerms(user) : [];
  const viaPerms = _hasModPerm(perms, mod);
  if (viaPerms !== null) return viaPerms;
  return (MODULE_PERMISSIONS[mod] || []).includes(user.role);
}

// ══════════════════════════════════════════════════════════════
// TROCAR SENHA
// ══════════════════════════════════════════════════════════════

// Gerente define a senha (provisória) de alguém — Configurações → Usuários.
// A pessoa cria a própria senha no próximo login. Devolve Promise<boolean>.
async function saveUserPassword(userId, newPassword) {
  if (!newPassword || newPassword.length < 6) {
    toast('Senha deve ter pelo menos 6 caracteres', 'err');
    return false;
  }
  const r = await _vtpFn('usuarios-admin', { acao: 'definir_senha', vtp_user_id: String(userId), senha: newPassword });
  if (!r.ok) { toast(r.erro || 'Não foi possível definir a senha', 'err'); return false; }
  return true;
}

// Acerta no Supabase Auth o e-mail e o bloqueio (inativo/excluído) de um usuário
// depois de salvar a lista. Silencioso quando a pessoa ainda não tem conta.
async function _vtpSincronizarConta(userId) {
  const r = await _vtpFn('usuarios-admin', { acao: 'sincronizar', vtp_user_id: String(userId) });
  if (!r.ok) toast('Usuário salvo, mas o acesso não foi atualizado: ' + (r.erro || 'erro'), 'err');
  return !!r.ok;
}

// ══════════════════════════════════════════════════════════════
// INIT — verifica sessão ao carregar
// ══════════════════════════════════════════════════════════════

function initAuth() {
  // Links antigos de "esqueci minha senha" (?reset=) não valem mais.
  if (new URLSearchParams(location.search).has('reset')) {
    history.replaceState({}, '', location.pathname + location.hash);
  }
  const sb = vtpSb();
  // Sessão encerrada em outra aba ou expirada sem refresh: volta para o login.
  sb.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT' && isLoggedIn()) { clearSession(); showLogin(); }
  });
  (async () => {
    let novoLogin = false;
    try { novoLogin = sessionStorage.getItem('vtp_login_novo') === '1'; sessionStorage.removeItem('vtp_login_novo'); } catch (_) {}
    const { data } = await sb.auth.getSession();
    let erro = '';
    if (data?.session) {
      const s = await _vtpAbrirSessao();
      if (!s.erro) {
        if (s.trocar) { _mostrarTrocaObrigatoria(s.user); return; }
        _entrarNoApp(s.user, novoLogin);
        return;
      }
      erro = s.erro;
      await sb.auth.signOut({ scope: 'local' });
    }
    // Sem sessão do Supabase (inclui o vtp_session do login antigo): entra de novo.
    clearSession();
    showLogin();
    if (erro && novoLogin) { const el = document.getElementById('loginError'); if (el) el.textContent = erro; }
  })();
}

// Enter no campo de senha faz login
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.getElementById('loginScreen')?.classList.contains('open')) {
    doLogin();
  }
});

function toggleLoginPass() {
  const inp = document.getElementById('loginPassword');
  const btn = document.getElementById('loginPassToggle');
  const showing = inp.type === 'password';
  inp.type = showing ? 'text' : 'password';
  if (btn) btn.innerHTML = showing
    ? lc('eye-off', 15, 'var(--fg-subtle)')
    : lc('eye',     15, 'var(--fg-subtle)');
}

// ══════════════════════════════════════════════════════════════
// MENU DE PERFIL — popup ancorado no avatar da sidebar
// ══════════════════════════════════════════════════════════════

function _fecharMenuPerfil() {
  document.getElementById('menuPerfilPopup')?.remove();
}

function abrirModalPerfil(anchorEl) {
  const u = getCurrentUser();
  if (!u) return;
  const p         = PERMS[u.role];
  const isGestao  = ['gerente', 'supervisor'].includes(u.role);

  _fecharMenuPerfil();

  // Avatar agora fica no cabeçalho (topo) — popup sempre abre para baixo,
  // alinhado à borda direita do elemento clicado (antes assumia rodapé/canto
  // inferior-esquerdo e abria para cima-direita).
  const avatarEl  = anchorEl || document.getElementById('sbAvatar');
  const rect      = avatarEl?.getBoundingClientRect() || { right: window.innerWidth - 20, bottom: 60 };
  const cardW     = 268;
  const gap       = 10;
  const left      = Math.min(Math.max(8, rect.right - cardW), window.innerWidth - cardW - 12);
  const top       = Math.min(rect.bottom + gap, window.innerHeight - 420);

  const fotoHtml  = u.foto
    ? `<img src="${u.foto}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">`
    : `<span style="font-size:var(--text-2xl);font-weight:800;color:var(--fg-on-brand)">${u.name.charAt(0).toUpperCase()}</span>`;

  const badgeHtml = isGestao
    ? `<div style="margin-top:10px">
        <span style="display:inline-flex;align-items:center;gap:4px;background:var(--purple-xlight);color:var(--purple);
          font-size:var(--text-2xs);font-weight:800;
          padding:3px 9px;border-radius:var(--radius-selector)">
          ${lc(p.icon || 'user', 10, 'var(--purple)')} ${p.label}
        </span>
      </div>`
    : '';

  function _item(icon, label, onclick, danger = false) {
    const color = danger ? 'var(--red)' : 'var(--fg)';
    return `<button onclick="${onclick}"
      style="width:100%;display:flex;align-items:center;gap:10px;padding:9px 12px;border:none;
        background:none;border-radius:var(--radius-field);cursor:pointer;font-family:var(--font-sans);
        font-size:var(--text-sm);color:${color};text-align:left;transition:background var(--dur-fast)"
      onmouseenter="this.style.background='${danger ? 'var(--red-light)' : 'var(--bg-subtle)'}'"
      onmouseleave="this.style.background='none'">
      ${lc(icon, 15, danger ? 'var(--red)' : 'var(--fg-muted)')}
      ${label}
    </button>`;
  }

  const wrap = document.createElement('div');
  wrap.id    = 'menuPerfilPopup';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:700';

  wrap.innerHTML = `
    <div style="position:fixed;top:${top}px;left:${left}px;width:${cardW}px;
      background:var(--surface);border:1px solid var(--border);
      border-radius:var(--radius-box);box-shadow:var(--shadow-popover);
      overflow:hidden;animation:confirmIn .18s var(--ease-out) both">

      <!-- Cabeçalho -->
      <div style="padding:18px 18px 16px;background:var(--purple-xlight)">
        <div style="display:flex;align-items:flex-start;justify-content:space-between">
          <div style="display:flex;align-items:center;gap:12px">
            <div style="width:46px;height:46px;border-radius:50%;background:var(--purple);
              display:flex;align-items:center;justify-content:center;flex-shrink:0;
              border:2.5px solid rgba(107,33,212,.25)">
              ${fotoHtml}
            </div>
            <div>
              <div style="font-size:var(--text-base);font-weight:800;color:var(--fg)">Olá, ${u.name.split(' ')[0]}!</div>
              <div style="font-size:var(--text-xs);color:var(--fg-muted);margin-top:2px">${u.email}</div>
              ${badgeHtml}
            </div>
          </div>
          <button onclick="_fecharMenuPerfil()"
            style="background:none;border:none;cursor:pointer;padding:4px;border-radius:var(--radius-sm);
              color:var(--fg-subtle);flex-shrink:0;margin-left:6px">
            ${lc('x', 16, 'currentColor')}
          </button>
        </div>
      </div>

      <!-- Ações -->
      <div style="padding:6px">
        ${_item('pencil', 'Editar perfil', 'abrirEditarPerfil()')}
        ${_item('key', 'Alterar senha', 'abrirAlterarSenha()')}
        ${_item('file-text', 'Termos de uso', 'abrirTermosUso()')}
        ${_item('shield', 'Política de privacidade', 'abrirPoliticaPrivacidade()')}
      </div>
      <div style="border-top:1px solid var(--border);padding:6px">
        ${_item('log-out', 'Sair da conta', 'doLogout()', true)}
      </div>
    </div>`;

  document.body.appendChild(wrap);
  wrap.addEventListener('click', e => { if (e.target === wrap) _fecharMenuPerfil(); });
}

// ══════════════════════════════════════════════════════════════
// EDITAR PERFIL
// ══════════════════════════════════════════════════════════════

function abrirEditarPerfil() {
  _fecharMenuPerfil();
  const u        = getCurrentUser();
  if (!u) return;
  const isGestor = u.role === 'gerente';

  const popup = document.createElement('div');
  popup.id    = 'modalEditarPerfil';
  popup.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:800;display:flex;align-items:center;justify-content:center;padding:20px';

  popup.innerHTML = `
    <div style="background:var(--surface);border-radius:var(--radius-box);width:100%;max-width:400px;box-shadow:var(--shadow-popover)">
      <div style="padding:18px 22px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-base);font-weight:800">
          ${lc('pencil', 16, 'var(--purple)')} Editar perfil
        </div>
        <button onclick="document.getElementById('modalEditarPerfil').remove()"
          style="background:none;border:none;cursor:pointer;padding:4px;color:var(--fg-subtle)">
          ${lc('x', 18, 'currentColor')}
        </button>
      </div>

      <!-- Avatar -->
      <div style="display:flex;flex-direction:column;align-items:center;padding:20px 22px 0">
        <div id="perfilAvatarPreview"
          style="width:72px;height:72px;border-radius:50%;background:var(--purple);color:var(--fg-on-brand);
            font-size:var(--text-3xl);font-weight:800;display:flex;align-items:center;justify-content:center;
            border:3px solid var(--border);box-shadow:var(--shadow-md);
            margin-bottom:6px;cursor:pointer;position:relative"
          onclick="document.getElementById('perfilFotoInput').click()" title="Trocar foto">
          ${u.foto ? `<img src="${u.foto}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">` : u.name.charAt(0).toUpperCase()}
          <div style="position:absolute;bottom:0;right:0;width:22px;height:22px;background:var(--purple);
            border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center">
            ${lc('camera', 10, '#fff')}
          </div>
        </div>
        <input type="file" id="perfilFotoInput" accept="image/*" style="display:none" onchange="previewFotoPerfil(this)">
        <div style="font-size:var(--text-2xs);color:var(--fg-subtle)">Clique para trocar a foto</div>
      </div>

      <div style="padding:16px 22px;display:flex;flex-direction:column;gap:12px">
        <div class="field" style="margin:0">
          <label>Nome completo</label>
          <input type="text" id="perfilNome" class="inp d-input" value="${u.name}" placeholder="Seu nome">
        </div>
        <div class="field" style="margin:0">
          <label>E-mail</label>
          <input type="email" id="perfilEmail" class="inp d-input" value="${u.email}"
            ${!isGestor ? 'readonly style="opacity:.6;cursor:not-allowed"' : ''}>
          ${!isGestor ? `<div style="font-size:var(--text-2xs);color:var(--fg-subtle);margin-top:3px">Só o gestor pode alterar o e-mail</div>` : ''}
        </div>
        <div class="field" style="margin:0">
          <label>Telefone</label>
          <input type="tel" id="perfilTelefone" class="inp d-input" value="${u.phone || ''}" placeholder="(00) 00000-0000">
        </div>
      </div>

      <div style="display:flex;gap:8px;justify-content:flex-end;padding:14px 22px;border-top:1px solid var(--border)">
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('modalEditarPerfil').remove()">Cancelar</button>
        <button class="btn d-btn btn-primary d-btn-primary" onclick="salvarPerfil()">Salvar</button>
      </div>
    </div>`;

  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });
}

function previewFotoPerfil(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const preview = document.getElementById('perfilAvatarPreview');
    if (preview) preview.innerHTML = `
      <img src="${e.target.result}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">
      <div style="position:absolute;bottom:0;right:0;width:22px;height:22px;background:var(--purple);
        border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center">
        ${lc('camera', 10, '#fff')}
      </div>`;
    window._perfilFotoTemp = e.target.result;
  };
  reader.readAsDataURL(file);
}

async function salvarPerfil() {
  const u     = getCurrentUser();
  if (!u) return;
  const nome  = document.getElementById('perfilNome')?.value.trim();
  const email = document.getElementById('perfilEmail')?.value.trim().toLowerCase();
  const phone = document.getElementById('perfilTelefone')?.value.trim();

  if (!nome) { toast('Informe seu nome', 'err'); return; }

  // Nome, telefone e foto: cada um grava o próprio (RPC; vtp_users não aceita escrita direta).
  const foto = window._perfilFotoTemp || null;
  const { error } = await vtpSb().rpc('usuario_meu_perfil_salvar', { p_nome: nome, p_phone: phone || '', p_foto: foto });
  if (error) { toast(error.message || 'Não foi possível salvar', 'err'); return; }

  const uIdx = users.findIndex(x => x.id === u.id);
  if (uIdx >= 0) {
    users[uIdx].name  = nome;
    users[uIdx].phone = phone;
    if (foto) users[uIdx].foto = foto;
    db._setLocal('vtp_users', users);
    // Gerente trocando o próprio e-mail: passa pela lista inteira e acerta o login.
    if (u.role === 'gerente' && email && email !== String(users[uIdx].email || '').toLowerCase()) {
      users[uIdx].email = email;
      if (await saveU()) await _vtpSincronizarConta(u.id);
    }
  }

  const sessaoAtualizada = { ...u, name: nome, phone, email: uIdx >= 0 ? users[uIdx].email : u.email, foto: foto || u.foto };
  setSession(sessaoAtualizada);
  window._perfilFotoTemp = null;

  const sbName = document.getElementById('sbUserName');
  if (sbName) sbName.textContent = nome;
  _syncAvatarUI(nome, sessaoAtualizada.foto);

  document.getElementById('modalEditarPerfil')?.remove();
  toast('Perfil atualizado!');
}

// ══════════════════════════════════════════════════════════════
// ALTERAR SENHA
// ══════════════════════════════════════════════════════════════

function abrirAlterarSenha() {
  _fecharMenuPerfil();
  const u = getCurrentUser();
  if (!u) return;

  const popup = document.createElement('div');
  popup.id    = 'modalAlterarSenha';
  popup.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:800;display:flex;align-items:center;justify-content:center;padding:20px';

  popup.innerHTML = `
    <div style="background:var(--surface);border-radius:var(--radius-box);width:100%;max-width:380px;box-shadow:var(--shadow-popover)">
      <div style="padding:18px 22px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-base);font-weight:800">
          ${lc('key-round', 16, 'var(--purple)')} Alterar senha
        </div>
        <button onclick="document.getElementById('modalAlterarSenha').remove()"
          style="background:none;border:none;cursor:pointer;padding:4px;color:var(--fg-subtle)">
          ${lc('x', 18, 'currentColor')}
        </button>
      </div>
      <div style="padding:20px 22px;display:flex;flex-direction:column;gap:12px">
        <div class="field" style="margin:0">
          <label>Nova senha</label>
          <div style="position:relative">
            <input type="password" id="perfilSenha" class="inp d-input" placeholder="Mínimo 6 caracteres" style="padding-right:38px">
            <button onclick="togglePassField('perfilSenha')"
              style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:var(--fg-subtle)">
              ${lc('eye', 16, 'currentColor')}
            </button>
          </div>
        </div>
        <div class="field" style="margin:0">
          <label>Confirmar nova senha</label>
          <input type="password" id="perfilSenhaConf" class="inp d-input" placeholder="Repita a senha">
        </div>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;padding:14px 22px;border-top:1px solid var(--border)">
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="document.getElementById('modalAlterarSenha').remove()">Cancelar</button>
        <button class="btn d-btn btn-primary d-btn-primary" onclick="salvarSenha()">Salvar senha</button>
      </div>
    </div>`;

  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });
}

async function salvarSenha() {
  const u     = getCurrentUser();
  if (!u) return;
  const senha = document.getElementById('perfilSenha')?.value;
  const conf  = document.getElementById('perfilSenhaConf')?.value;
  if (!senha || senha.length < 6) { toast('Mínimo 6 caracteres', 'err'); return; }
  if (senha !== conf) { toast('As senhas não coincidem', 'err'); return; }
  const r = await _vtpFn('auth-entrar', { acao: 'trocar_senha', senha });
  if (!r.ok) { toast(r.erro || 'Não foi possível alterar a senha', 'err'); return; }
  document.getElementById('modalAlterarSenha')?.remove();
  toast('Senha alterada com sucesso!');
}

function togglePassField(id) {
  const inp = document.getElementById(id);
  if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
}

// ══════════════════════════════════════════════════════════════
// TERMOS DE USO
// ══════════════════════════════════════════════════════════════

function abrirTermosUso() {
  _fecharMenuPerfil();
  _abrirModalTexto('Termos de Uso', 'file-text', `
    <p><strong>Última atualização:</strong> maio de 2025</p>

    <p>Bem-vindo ao <strong>VTP Compras</strong>, sistema de gestão operacional da <strong>Vai Ter Pizza!</strong> Ao utilizar esta plataforma, você concorda com os termos a seguir.</p>

    <h4>1. Uso autorizado</h4>
    <p>O acesso é exclusivo a colaboradores e parceiros devidamente cadastrados. É proibido compartilhar credenciais de acesso ou utilizar a plataforma para fins alheios às atividades da empresa.</p>

    <h4>2. Responsabilidades do usuário</h4>
    <p>Cada usuário é responsável pelas ações realizadas com seu login. Registros de estoque, compras, checklist e demais módulos geram histórico de auditoria vinculado ao usuário autenticado.</p>

    <h4>3. Disponibilidade</h4>
    <p>A plataforma pode passar por manutenções programadas. A Vai Ter Pizza! não se responsabiliza por indisponibilidades decorrentes de falhas de conectividade, dispositivo ou força maior.</p>

    <h4>4. Propriedade intelectual</h4>
    <p>Todo o conteúdo, código e dados da plataforma pertencem exclusivamente à Vai Ter Pizza! É vedada a reprodução ou distribuição sem autorização expressa.</p>

    <h4>5. Alterações</h4>
    <p>Estes termos podem ser atualizados a qualquer momento. A continuidade do uso após publicação de novos termos implica aceitação automática.</p>
  `);
}

// ══════════════════════════════════════════════════════════════
// POLÍTICA DE PRIVACIDADE
// ══════════════════════════════════════════════════════════════

function abrirPoliticaPrivacidade() {
  _fecharMenuPerfil();
  _abrirModalTexto('Política de Privacidade', 'shield', `
    <p><strong>Última atualização:</strong> maio de 2025</p>

    <p>A <strong>Vai Ter Pizza!</strong> trata seus dados com responsabilidade e em conformidade com a <strong>LGPD (Lei nº 13.709/2018)</strong>.</p>

    <h4>1. Dados coletados</h4>
    <p>Coletamos nome, e-mail, telefone e foto de perfil para fins de autenticação e identificação dentro do sistema. Registros de atividade (movimentações, compras, checklists) são associados ao usuário para fins de auditoria interna.</p>

    <h4>2. Uso dos dados</h4>
    <p>Os dados são utilizados exclusivamente para operação da plataforma, controle de acesso e rastreabilidade das ações no sistema. Não compartilhamos informações pessoais com terceiros.</p>

    <h4>3. Armazenamento</h4>
    <p>Os dados são armazenados localmente no dispositivo (localStorage) e, futuramente, em servidores seguros com criptografia em trânsito e em repouso.</p>

    <h4>4. Seus direitos</h4>
    <p>Você pode solicitar ao gestor a correção ou exclusão dos seus dados a qualquer momento, conforme previsto na LGPD.</p>

    <h4>5. Contato</h4>
    <p>Dúvidas sobre privacidade: <strong>contato@vaiter pizza.com.br</strong></p>
  `);
}

function _abrirModalTexto(titulo, icon, conteudoHtml) {
  const popup = document.createElement('div');
  popup.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:800;display:flex;align-items:center;justify-content:center;padding:20px';

  popup.innerHTML = `
    <div style="background:var(--surface);border-radius:var(--radius-box);width:100%;max-width:520px;
      max-height:90vh;display:flex;flex-direction:column;box-shadow:var(--shadow-popover)">
      <div style="padding:18px 22px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
        <div style="display:flex;align-items:center;gap:8px;font-size:var(--text-base);font-weight:800">
          ${lc(icon, 16, 'var(--purple)')} ${titulo}
        </div>
        <button onclick="this.closest('[style*=inset]').remove()"
          style="background:none;border:none;cursor:pointer;padding:4px;color:var(--fg-subtle)">
          ${lc('x', 18, 'currentColor')}
        </button>
      </div>
      <div style="padding:20px 22px;overflow-y:auto;font-size:var(--text-sm);color:var(--fg-muted);
        line-height:1.7;display:flex;flex-direction:column;gap:12px">
        ${conteudoHtml}
      </div>
      <div style="padding:14px 22px;border-top:1px solid var(--border);flex-shrink:0">
        <button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center"
          onclick="this.closest('[style*=inset]').remove()">Entendi</button>
      </div>
    </div>`;

  document.body.appendChild(popup);
  popup.addEventListener('click', e => { if (e.target === popup) popup.remove(); });
}

// ══════════════════════════════════════════════════════════════
// ESQUECI MINHA SENHA
// O link por e-mail antigo era inseguro (tokens legíveis por qualquer um) e saiu.
// Até o envio de e-mail do Supabase Auth ser configurado, o gerente define uma
// senha provisória em Configurações → Usuários.
// ══════════════════════════════════════════════════════════════

function abrirEsqueciSenha() {
  const ov = document.createElement('div');
  ov.id = '_ovEsqueci';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);backdrop-filter:blur(4px);z-index:1100;display:flex;align-items:center;justify-content:center;padding:20px';
  ov.innerHTML = `
    <div style="background:var(--surface);border-radius:var(--radius-box);width:100%;max-width:360px;padding:28px 28px 24px;box-shadow:var(--shadow-popover)" onclick="event.stopPropagation()">
      <div style="font-size:var(--text-lg);font-weight:700;margin-bottom:6px;color:var(--fg)">Esqueci minha senha</div>
      <div style="font-size:var(--text-sm);color:var(--fg-muted);margin-bottom:18px;line-height:1.5">
        Peça ao gerente para definir uma senha provisória para você em
        <strong>Configurações → Usuários</strong>. No próximo acesso, você cria a sua senha.
      </div>
      <button class="btn d-btn btn-primary d-btn-primary" style="width:100%;justify-content:center" onclick="document.getElementById('_ovEsqueci').remove()">Entendi</button>
    </div>`;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
