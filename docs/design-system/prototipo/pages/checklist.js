/* Checklist — meu checklist (modo guiado), equipe, dashboard/ranking e templates */
(() => {
  const TABS = [{ id: 'meu', label: 'Meu checklist', icon: 'check-square' }, { id: 'equipe', label: 'Equipe', icon: 'users' }, { id: 'dashboard', label: 'Dashboard', icon: 'bar-chart-2' }, { id: 'templates', label: 'Templates', icon: 'layers' }];
  const TURNO = { abertura: ['Abertura', 'sunrise', 'warning'], producao: ['Produção', 'chef-hat', 'primary'], operacao: ['Operação', 'activity', 'info'], fechamento: ['Fechamento', 'sunset', 'accent'], diario: ['Diário', 'calendar', 'neutral'] };
  const ST = { concluido: ['Concluído', 'success'], andamento: ['Em andamento', 'primary'], nao_iniciado: ['Não iniciado', 'ghost'], nao_concluido: ['Não concluído', 'error'] };
  const it = (t, extra = {}) => ({ t, feito: false, tipo: 'check', ...extra });
  const MEUS = [
    { id: 'm1', nome: 'Pizzaiolo — Abertura', turno: 'abertura', hora: '16:30', itens: [it('Ligar e testar equipamentos (forno, divisora)', { feito: true, val: 'forno a 280 °C' }), it('Conferir estoque de massas abertas', { feito: true }), it('Organizar bancada de trabalho e utensílios', { feito: true }), it('Registrar temperatura da câmara fria', { tipo: 'numero', un: '°C' }), it('Foto da bancada montada', { tipo: 'foto', obrig: true, atraso: true })] },
    { id: 'm2', nome: 'Auxiliar de Cozinha — Turno', turno: 'operacao', hora: '17:00–23:00', itens: [it('Manter área de descarte organizada'), it('Etiquetar e armazenar preparados com data'), it('Higienizar bancadas a cada 2 h', { tipo: 'texto' })] },
    { id: 'm3', nome: 'Pizzaiolo — Fechamento', turno: 'fechamento', hora: '23:00', itens: [it('Guardar insumos sobressalentes na câmara fria'), it('Desligar fornos e equipamentos'), it('Limpeza geral ao final do turno', { tipo: 'foto', obrig: true })] },
  ];
  const EQUIPE = [['Diego Santos', 'Pizzaiolo', 'Pizzaiolo — Abertura', 'concluido', 5, 5, 0, 4.5], ['Ana Ferreira', 'Atendimento', 'Atendimento — Abertura', 'andamento', 4, 7, 1, null], ['Rafaela Nunes', 'Pré-produção', 'Pré-Produção — Diário', 'andamento', 6, 9, 0, null], ['Pedro Lima', 'Compras', 'Compras e Estoque — Diário', 'nao_iniciado', 0, 6, 2, null], ['Thiago Ramos', 'Delivery', 'Delivery — Abertura', 'nao_concluido', 2, 5, 3, 2.5], ['Yuri Pappas', 'Gerente', 'Pizzaiolo — Abertura', 'andamento', 3, 5, 1, null]];
  const TPL = [
    { nome: 'Pizzaiolo — Abertura', setor: 'Cozinha', cargo: 'Pizzaiolo', turno: 'abertura', n: 5, ativo: true }, { nome: 'Pizzaiolo — Fechamento', setor: 'Cozinha', cargo: 'Pizzaiolo', turno: 'fechamento', n: 6, ativo: true },
    { nome: 'Pré-Produção — Diário', setor: 'Cozinha', cargo: 'Auxiliar', turno: 'producao', n: 9, ativo: true }, { nome: 'Atendimento — Abertura', setor: 'Atendimento', cargo: 'Atendente', turno: 'abertura', n: 7, ativo: true },
    { nome: 'Atendimento — Fechamento', setor: 'Atendimento', cargo: 'Atendente', turno: 'fechamento', n: 6, ativo: true }, { nome: 'Delivery — Abertura', setor: 'Delivery', cargo: 'Motoboy', turno: 'abertura', n: 5, ativo: false },
    { nome: 'Compras e Estoque — Diário', setor: 'Compras', cargo: 'Comprador', turno: 'diario', n: 6, ativo: true },
  ];
  const v = { aberto: null, tplSetor: '' };
  const prog = c => c.itens.filter(i => i.feito).length;

  /* ═════════ MEU CHECKLIST ═════════ */
  function tabMeu() {
    if (v.aberto) return checklistAberto(MEUS.find(c => c.id === v.aberto));
    const tot = MEUS.reduce((s, c) => s + c.itens.length, 0), feitos = MEUS.reduce((s, c) => s + prog(c), 0);
    return `<div class="p-hero" style="padding:20px 24px"><div class="p-row p-between"><div><h2 style="font-size:24px;font-weight:800">Boa noite, Yuri</h2><p style="opacity:.85">Sexta, 30/10 · ${MEUS.length} checklists para hoje · ${tot - feitos} itens pendentes</p></div>
        <div class="radial-progress" style="--value:${feitos / tot * 100};--size:4.5rem;--thickness:6px;color:#fff"><b>${Math.round(feitos / tot * 100)}%</b></div></div></div>
      <div class="p-grid p-g3">${MEUS.map(c => { const p = prog(c), n = c.itens.length, atr = c.itens.some(i => i.atraso && !i.feito); const [tl, ti, tt] = TURNO[c.turno]; return `
        <div class="card p-card p-clickable" data-abrir="${c.id}"><div class="card-body">
          <div class="p-row p-between"><span class="badge badge-${tt} badge-soft">${ic(ti, 12)} ${tl}</span>${atr ? `<span class="badge badge-error badge-sm">${ic('alert-triangle', 11)} atrasado</span>` : ''}</div>
          <b>${c.nome}</b><span class="p-xs p-muted">${ic('clock', 12)} ${c.hora}</span>
          <progress class="progress ${p === n ? 'progress-success' : 'progress-primary'}" value="${p}" max="${n}"></progress>
          <div class="p-row p-between p-sm"><span>${p}/${n} itens</span><span class="badge badge-sm badge-soft badge-${p === n ? 'success' : p ? 'primary' : 'ghost'}">${p === n ? 'Concluído' : p ? 'Em andamento' : 'Não iniciado'}</span></div>
        </div></div>`; }).join('')}</div>`;
  }
  function checklistAberto(c) {
    const p = prog(c);
    return `<div class="p-row"><button class="btn btn-sm btn-ghost" id="cVoltar">${ic('arrow-left', 14)} Voltar</button><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="cGuiado">${ic('play', 14)} Modo guiado</button></div>
      <div class="card p-card"><div class="card-body">
        <div class="p-row p-between"><div><span class="badge badge-${TURNO[c.turno][2]} badge-soft">${TURNO[c.turno][0]}</span><h2 class="p-lg p-xb" style="font-size:22px;margin-top:4px">${c.nome}</h2></div><div class="p-right"><b class="p-lg">${p}/${c.itens.length}</b><div class="p-xs p-muted">itens feitos</div></div></div>
        <progress class="progress progress-primary" value="${p}" max="${c.itens.length}"></progress>
        <ul class="list">${c.itens.map((i, k) => `<li class="list-row" style="align-items:center;${i.feito ? 'opacity:.6' : ''}">
          <input type="checkbox" class="checkbox checkbox-success checkbox-lg" data-ck="${k}" ${i.feito ? 'checked' : ''}>
          <div class="p-grow"><span class="${i.feito ? 'p-muted' : 'p-b'}" style="${i.feito ? 'text-decoration:line-through' : ''}">${i.t}</span>
            <div class="p-row" style="gap:4px;margin-top:2px">${i.obrig ? `<span class="badge badge-xs badge-warning">${ic('camera', 10)} Evidência obrigatória</span>` : ''}${i.atraso && !i.feito ? '<span class="badge badge-xs badge-error">atrasado</span>' : ''}${i.val ? `<span class="p-xs p-muted">“${i.val}”</span>` : ''}</div></div>
          ${i.tipo === 'numero' ? `<label class="input input-sm" style="width:120px"><input type="number" placeholder="Valor" data-val="${k}"><span class="p-muted">${i.un}</span></label>` : i.tipo === 'texto' ? `<input class="input input-sm" style="width:220px" placeholder="Descreva o resultado..." data-val="${k}">` : i.tipo === 'foto' ? `<button class="btn btn-sm" data-foto="${k}">${ic('camera', 14)} ${i.foto ? 'Foto ✓' : 'Tirar foto'}</button>` : ''}
        </li>`).join('')}</ul>
      </div></div>`;
  }
  function modoGuiado(c) {
    let k = c.itens.findIndex(i => !i.feito);
    const draw = () => {
      const box = document.getElementById('modalBox');
      if (k < 0 || k >= c.itens.length) { box.innerHTML = `<div class="p-col p-center" style="justify-items:center;padding:24px">${ic('check-circle', 56)}<h3 class="p-lg p-xb">${c.itens.every(i => i.feito) ? 'Checklist concluído!' : 'Por enquanto é isso'}</h3><p class="p-sm p-muted">${c.itens.every(i => i.feito) ? 'Bom trabalho 👏' : 'Os itens pulados ficam pendentes para fazer no horário.'}</p><button class="btn btn-primary" onclick="App.closeModal();App.go()">Fechar</button></div>`; return; }
      const i = c.itens[k];
      box.innerHTML = `<div class="p-row p-between"><span class="p-caps">${c.nome}</span><span class="badge">${k + 1} de ${c.itens.length}</span></div>
        <progress class="progress progress-primary" value="${k}" max="${c.itens.length}" style="margin:10px 0 20px"></progress>
        <h2 style="font-size:24px;font-weight:800;line-height:1.25">${i.t}</h2>
        ${i.obrig ? `<div role="alert" class="alert alert-warning alert-soft" style="margin-top:12px">${ic('camera', 16)} Evidência obrigatória: tire uma foto para concluir.</div><button class="btn btn-lg p-w-full" style="margin-top:10px" id="gFoto">${ic('camera', 18)} Tirar foto</button>` : ''}
        ${i.tipo === 'numero' ? `<label class="input input-lg p-w-full" style="margin-top:14px"><input type="number" placeholder="Informe o valor numérico..."><span>${i.un}</span></label>` : ''}
        ${i.tipo === 'texto' ? '<textarea class="textarea p-w-full" style="margin-top:14px" placeholder="Descreva o resultado..."></textarea>' : ''}
        <div class="p-grid p-g2" style="margin-top:24px"><button class="btn btn-lg" id="gPular">Pular — fazer no horário</button><button class="btn btn-lg btn-success" id="gFeito">${ic('check', 18)} Feito</button></div>`;
      const f = box.querySelector('#gFoto'); if (f) f.onclick = () => { i.foto = true; f.outerHTML = `<span class="badge badge-success badge-lg" style="margin-top:10px">${ic('check', 13)} Foto anexada</span>`; };
      box.querySelector('#gPular').onclick = () => { k = c.itens.findIndex((x, j) => j > k && !x.feito); draw(); };
      box.querySelector('#gFeito').onclick = () => { if (i.obrig && !i.foto) { App.toast('Tire a foto antes de concluir', 'warning'); return; } i.feito = true; k = c.itens.findIndex((x, j) => j > k && !x.feito); draw(); };
    };
    App.modal(''); draw();
  }

  /* ═════════ EQUIPE ═════════ */
  function tabEquipe() {
    const c = s => EQUIPE.filter(e => e[3] === s).length;
    return `<div class="p-row"><input type="date" class="input input-sm" value="2026-10-30" style="width:auto"><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="cAtribuir">${ic('user-plus', 14)} Atribuir checklist</button></div>
      <div class="p-grid p-g4">${Object.entries(ST).map(([k, [l, t]]) => `<div class="card p-card" style="border-left:5px solid var(--color-${t === 'ghost' ? 'base-300' : t})"><div class="card-body" style="padding:14px;gap:0"><span class="p-xs p-muted">${l}</span><b style="font-size:26px">${c(k)}</b></div></div>`).join('')}</div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Funcionário</th><th>Checklist</th><th style="width:22%">Progresso</th><th>Atrasadas</th><th>Status</th><th>Avaliação</th></tr></thead>
        <tbody>${EQUIPE.map(([n, cargo, ck, st, f, t, atr, nota], i) => `<tr>
          <td><div class="p-row nowrap"><div class="avatar avatar-placeholder"><div style="width:32px;border-radius:999px;background:var(--color-primary);color:var(--color-primary-content)"><span class="p-xs">${n.split(' ').map(x => x[0]).join('')}</span></div></div><div><b class="p-sm">${n}</b><div class="p-xs p-muted">${cargo}</div></div></div></td>
          <td class="p-sm">${ck}</td><td><div class="p-row nowrap"><progress class="progress progress-${ST[st][1] === 'ghost' ? 'neutral' : ST[st][1]}" value="${f}" max="${t}"></progress><span class="p-xs p-num">${f}/${t}</span></div></td>
          <td>${atr ? `<span class="badge badge-error badge-sm">${atr}</span>` : '<span class="p-muted">—</span>'}</td><td><span class="badge badge-sm badge-soft badge-${ST[st][1]}">${ST[st][0]}</span></td>
          <td>${nota != null ? `<span class="p-row nowrap">${ic('star', 13)} ${nota}</span>` : ['concluido', 'nao_concluido'].includes(st) ? `<button class="btn btn-xs" data-avaliar="${i}">Avaliar</button>` : '<span class="p-muted p-xs">após concluir</span>'}</td></tr>`).join('')}</tbody>
      </table></div></div>`;
  }

  /* ═════════ DASHBOARD ═════════ */
  function tabDashboard() {
    const rank = EQUIPE.map(e => ({ n: e[0], conc: [96, 88, 91, 62, 54, 85][EQUIPE.indexOf(e)], q: [4.6, 4.2, 4.8, 3.9, 2.8, 4.1][EQUIPE.indexOf(e)] })).map(r => ({ ...r, pts: Math.round(r.conc * .6 + r.q / 5 * 100 * .4) })).sort((a, b) => b.pts - a.pts);
    return `<div class="p-row">${UI.chips('cper', [{ id: '7d', label: '7 dias' }, { id: 'mes', label: 'Este mês' }, { id: '30d', label: '30 dias' }], 'mes')}</div>
      <div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Conclusão', '81%', '↗ 6 p.p. vs. mês anterior', 'check-circle', 'success')}${UI.stat('Nota média', '4,1', 'qualidade avaliada pelo gestor', 'star', 'warning')}${UI.stat('Itens atrasados', 23, 'mais comum: Fechamento', 'clock', 'error')}${UI.stat('Fotos enviadas', 148, 'evidências', 'camera', 'info')}</div>
      <div class="p-grid p-g-1-2">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('activity', 18)} Conclusão por turno</h3>
          ${Object.entries(TURNO).map(([k, [l, , t]], i) => { const x = [92, 85, 78, 66, 88][i]; return `<div><div class="p-row p-between p-sm"><span>${l}</span><b>${x}%</b></div><progress class="progress progress-${t}" value="${x}" max="100"></progress></div>`; }).join('')}</div></div>
        <div class="card p-card"><div class="card-body"><div class="p-row p-between"><h3 class="p-card-title">${ic('trophy', 18)} Ranking da Equipe</h3><span class="p-xs p-muted">Pontuação = 60% conclusão + 40% qualidade</span></div>
          <table class="table table-sm"><thead><tr><th>#</th><th>Funcionário</th><th class="p-right">Conclusão</th><th class="p-right">Nota</th><th class="p-right">Pontuação</th></tr></thead>
          <tbody>${rank.map((r, i) => `<tr><td>${i < 3 ? `<span class="badge badge-sm ${['badge-secondary', 'badge-neutral', 'badge-accent'][i]}">${i + 1}</span>` : i + 1}</td><td class="p-b">${r.n}</td><td class="p-right p-num">${r.conc}%</td><td class="p-right p-num">${nf(r.q, 1)}</td><td class="p-right"><b class="p-num">${r.pts}</b></td></tr>`).join('')}</tbody></table></div></div>
      </div>`;
  }

  /* ═════════ TEMPLATES ═════════ */
  function tabTemplates() {
    const setores = [...new Set(TPL.map(t => t.setor))];
    const lista = TPL.filter(t => !v.tplSetor || t.setor === v.tplSetor);
    return `<div class="p-row"><p class="p-sm p-muted">Crie e edite os checklists por função e turno.</p><span class="p-grow"></span><button class="btn btn-sm btn-primary" data-tpl="novo">${ic('plus', 14)} Novo template</button></div>
      <div class="p-row">${UI.chips('tset', [{ id: '', label: 'Todos' }, ...setores.map(s => ({ id: s, label: s }))], v.tplSetor)}</div>
      <div class="p-grid p-g3">${lista.map(t => `<div class="card p-card" style="${t.ativo ? '' : 'opacity:.6'}"><div class="card-body">
        <div class="p-row p-between"><span class="badge badge-soft badge-${TURNO[t.turno][2]}">${TURNO[t.turno][0]}</span><input type="checkbox" class="toggle toggle-sm toggle-success" ${t.ativo ? 'checked' : ''} data-tativo="${TPL.indexOf(t)}" title="${t.ativo ? 'Ativo' : 'Inativo'}"></div>
        <b>${t.nome}</b><span class="p-xs p-muted">${t.setor} · ${t.cargo} · ${t.n} itens</span>
        <div class="p-row" style="margin-top:4px"><button class="btn btn-xs" data-tpl="${TPL.indexOf(t)}">${ic('edit-2', 12)} Editar</button><button class="btn btn-xs btn-ghost" data-tdup="${TPL.indexOf(t)}">${ic('copy', 12)} Duplicar</button></div></div></div>`).join('')}</div>`;
  }
  function editorTpl(t) {
    const itens = [['Ligar e testar equipamentos (forno, divisora)', 'check', false, '16:30'], ['Registrar temperatura da câmara fria', 'numero', false, ''], ['Foto da bancada montada', 'foto', true, '16:45']];
    const draw = () => {
      const box = document.getElementById('modalBox');
      box.innerHTML = `<h3 class="p-lg p-xb">${t ? 'Editar template' : 'Novo template'}</h3>
        <div class="p-grid p-g2" style="margin-top:8px">
          <fieldset class="fieldset" style="grid-column:1/-1"><legend class="fieldset-legend">Nome do checklist *</legend><input class="input p-w-full" value="${t?.nome || ''}"></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Setor</legend><select class="select p-w-full">${['Cozinha', 'Atendimento', 'Delivery', 'Compras'].map(s => `<option ${t?.setor === s ? 'selected' : ''}>${s}</option>`).join('')}</select></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Turno</legend><select class="select p-w-full">${Object.entries(TURNO).map(([k, x]) => `<option ${t?.turno === k ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></fieldset>
        </div>
        <fieldset class="fieldset"><legend class="fieldset-legend">Itens do checklist</legend>
          ${itens.map(([n, tipo, ob, h], k) => `<div class="p-row nowrap" style="margin-bottom:6px"><span class="p-muted">${ic('grip-vertical', 14)}</span><input class="input input-sm p-grow" value="${n}">
            <select class="select select-sm" style="width:120px">${[['check', 'Check'], ['texto', 'Aa Texto'], ['numero', 'Número'], ['foto', 'Foto']].map(([id, l]) => `<option ${tipo === id ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <input type="time" class="input input-sm" style="width:100px" value="${h}"><label class="p-row nowrap p-xs" title="Evidência obrigatória"><input type="checkbox" class="checkbox checkbox-xs" ${ob ? 'checked' : ''}>${ic('camera', 12)}</label>
            <button class="btn btn-ghost btn-xs btn-square" data-rm="${k}">${ic('x', 13)}</button></div>`).join('')}
          <button class="btn btn-sm btn-ghost" id="tAdd" style="justify-self:start">${ic('plus', 14)} Adicionar item</button></fieldset>
        <div class="modal-action">${t ? '<button class="btn btn-ghost p-text-error" style="margin-right:auto">Excluir template</button>' : ''}<button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('Template salvo')">Salvar</button></div>`;
      box.querySelector('#tAdd').onclick = () => { itens.push(['', 'check', false, '']); draw(); };
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { itens.splice(+b.dataset.rm, 1); draw(); });
    };
    App.modal('', { wide: true }); draw();
  }

  function render(tab) {
    const body = { equipe: tabEquipe, dashboard: tabDashboard, templates: tabTemplates }[tab] || tabMeu;
    return `${UI.head('Checklist', 'Tarefas diárias · Controle de equipe')}${UI.tabs('checklist', TABS, tab)}${body()}`;
  }
  function mount(tab, host) {
    const on = (id, fn) => { const el = host.querySelector('#' + id); if (el) el.onclick = fn; };
    host.querySelectorAll('[data-abrir]').forEach(c => c.onclick = () => { v.aberto = c.dataset.abrir; App.go(); });
    on('cVoltar', () => { v.aberto = null; App.go(); });
    const c = MEUS.find(x => x.id === v.aberto);
    on('cGuiado', () => modoGuiado(c));
    host.querySelectorAll('[data-ck]').forEach(b => b.onchange = () => { const i = c.itens[b.dataset.ck]; if (b.checked && i.obrig && !i.foto) { b.checked = false; App.toast('Evidência obrigatória: tire a foto primeiro', 'warning'); return; } i.feito = b.checked; if (c.itens.every(x => x.feito)) App.toast('Checklist concluído!'); App.go(); });
    host.querySelectorAll('[data-foto]').forEach(b => b.onclick = () => { c.itens[b.dataset.foto].foto = true; App.toast('Foto anexada'); App.go(); });
    on('cAtribuir', () => App.modal(`<h3 class="p-lg p-xb">Atribuir checklist</h3>
      <fieldset class="fieldset"><legend class="fieldset-legend">Funcionário *</legend><select class="select p-w-full">${EQUIPE.map(e => `<option>${e[0]}</option>`).join('')}</select></fieldset>
      <fieldset class="fieldset"><legend class="fieldset-legend">Checklist</legend><select class="select p-w-full">${TPL.filter(t => t.ativo).map(t => `<option>${t.nome}</option>`).join('')}</select></fieldset>
      <fieldset class="fieldset"><legend class="fieldset-legend">Atribuição automática por recorrência</legend><div class="join">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => `<input class="join-item btn btn-sm" type="checkbox" aria-label="${d}" ${i < 6 ? 'checked' : ''}>`).join('')}</div></fieldset>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('Checklist atribuído!')">Atribuir</button></div>`));
    host.querySelectorAll('[data-avaliar]').forEach(b => b.onclick = () => {
      const e = EQUIPE[b.dataset.avaliar];
      const box = App.modal(`<h3 class="p-lg p-xb">Avaliar · ${e[0]}</h3><p class="p-sm p-muted">${e[2]}</p>
        <div class="rating rating-lg" style="margin:14px 0">${[1, 2, 3, 4, 5].map(n => `<input type="radio" name="rt" class="mask mask-star-2" style="background:var(--color-warning)" value="${n}" ${n === 4 ? 'checked' : ''}>`).join('')}</div>
        <textarea class="textarea p-w-full" placeholder="Observação desta avaliação"></textarea>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="avOk">Salvar avaliação</button></div>`);
      box.querySelector('#avOk').onclick = () => { e[7] = +box.querySelector('[name=rt]:checked').value; App.closeModal(); App.toast('Avaliação salva!'); App.go(); };
    });
    host.querySelectorAll('[data-chip="tset"]').forEach(b => b.onclick = () => { v.tplSetor = b.dataset.v; App.go(); });
    host.querySelectorAll('[data-tativo]').forEach(b => b.onchange = () => { TPL[b.dataset.tativo].ativo = b.checked; App.go(); });
    host.querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => editorTpl(b.dataset.tpl === 'novo' ? null : TPL[b.dataset.tpl]));
    host.querySelectorAll('[data-tdup]').forEach(b => b.onclick = () => { const t = TPL[b.dataset.tdup]; TPL.push({ ...t, nome: t.nome + ' (cópia)' }); App.toast('Template duplicado'); App.go(); });
  }
  App.page('checklist', { tabs: TABS, render, mount });
})();
