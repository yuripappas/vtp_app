/* RH — escala semanal, diaristas, férias/licença, horas extras, materiais e indicadores */
(() => {
  const TABS = [
    { id: 'escala', label: 'Escala', icon: 'calendar' }, { id: 'geral', label: 'Diaristas', icon: 'users' }, { id: 'ferias', label: 'Férias / Licença', icon: 'sun' },
    { id: 'he', label: 'Horas Extras', icon: 'clock' }, { id: 'materiais', label: 'Materiais', icon: 'shirt' }, { id: 'indicadores', label: 'Indicadores', icon: 'bar-chart-2' },
  ];
  const DIAS = ['Seg 26', 'Ter 27', 'Qua 28', 'Qui 29', 'Sex 30', 'Sáb 31', 'Dom 01'];
  const TIMES = { ab: ['Abertura da loja', 'warning', '16:00–23:00'], op: ['Operação', 'primary', '17:00–23:30'], fe: ['Fechamento', 'accent', '18:00–00:30'], fo: ['Folga', 'ghost', ''], fe2: ['Férias', 'info', ''] };
  const ESC = [
    ['Diego Santos', 'Pizzaiolo', ['ab', 'ab', 'fo', 'ab', 'ab', 'ab', 'op']], ['Rafaela Nunes', 'Pré-produção', ['ab', 'ab', 'ab', 'fo', 'ab', 'ab', 'ab']],
    ['Ana Ferreira', 'Atendimento', ['op', 'op', 'op', 'op', 'fo', 'op', 'op']], ['Pedro Lima', 'Compras', ['fe2', 'fe2', 'fe2', 'fe2', 'fe2', 'fe2', 'fe2']],
    ['Thiago Ramos', 'Motoboy', ['fo', 'op', 'op', 'op', 'fe', 'fe', 'fe']], ['Lucas (diarista)', 'Motoboy', ['', '', '', '', 'fe', 'fe', '']],
  ];
  const DIAR = [
    { n: 'Lucas Andrade', esp: 'Motoboy', tel: '(11) 97001-2211', dias: 14, valor: 120, st: 'Regular', pres: 'Presente' },
    { n: 'Bruna Lopes', esp: 'Atendimento', tel: '(11) 96655-1020', dias: 6, valor: 110, st: 'Regular', pres: 'Ausente' },
    { n: 'Márcio Teles', esp: 'Pizzaiolo', tel: '(11) 98123-4567', dias: 9, valor: 150, st: 'Atenção', pres: 'Atraso' },
    { n: 'Kelly Souza', esp: 'Cozinha', tel: '(11) 99211-0099', dias: 2, valor: 110, st: 'Bloquear', pres: '—' },
  ];
  const HE = [['28/10', 'Diego Santos', 1.5, 'Pico de sexta', 'Yuri Pappas'], ['25/10', 'Ana Ferreira', 2, 'Cobrir falta', 'Yuri Pappas'], ['24/10', 'Rafaela Nunes', 1, 'Pré-produção extra', 'Yuri Pappas']];
  const MAT = [['22/10', 'Thiago Ramos', 'Uniforme / EPI', 'Camiseta M (2)', 'Yuri Pappas', true], ['15/10', 'Diego Santos', 'Uniforme / EPI', 'Luva térmica', 'Yuri Pappas', true], ['10/10', 'Ana Ferreira', 'Equipamento', 'Headset', 'Pedro Lima', false]];
  const FER = [['Pedro Lima', 'Férias', '26/10', '09/11', '15 dias'], ['Thiago Ramos', 'Licença', '02/09', '04/09', '3 dias']];
  const v = { esp: '', pinta: 'ab', ind: '30d' };

  function tabEscala() {
    return `<div class="p-row"><div class="join"><button class="btn btn-sm join-item">${ic('chevron-left', 14)}</button><button class="btn btn-sm join-item" style="pointer-events:none">26/10 a 01/11</button><button class="btn btn-sm join-item">${ic('chevron-right', 14)}</button></div><span class="badge badge-primary badge-soft">Semana atual</span>
        <span class="p-grow"></span><span class="p-xs p-muted">Pincel:</span>
        <div class="join">${Object.entries(TIMES).map(([k, [l, t]]) => `<button class="btn btn-xs join-item ${v.pinta === k ? `btn-${t === 'ghost' ? 'neutral' : t}` : ''}" data-pinta="${k}">${l.split(' ')[0]}</button>`).join('')}</div>
        <button class="btn btn-sm">${ic('printer', 14)} Imprimir</button><button class="btn btn-sm btn-ghost p-text-error" id="rLimpar">Limpar escala</button></div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table p-escala">
        <thead><tr><th>Participante</th>${DIAS.map(d => `<th class="p-center">${d}</th>`).join('')}<th class="p-center">Folgas</th></tr></thead>
        <tbody>${ESC.map(([n, c, ds], i) => `<tr><td><b class="p-sm">${n}</b><div class="p-xs p-muted">${c}</div></td>
          ${ds.map((t, d) => `<td class="p-center" style="padding:4px"><button class="p-cell ${t ? '' : 'vazio'}" data-cel="${i}:${d}" style="${t ? `--c:var(--color-${TIMES[t][1] === 'ghost' ? 'base-300' : TIMES[t][1]})` : ''}">${t ? TIMES[t][0].split(' ')[0] : '+'}</button></td>`).join('')}
          <td class="p-center"><span class="badge badge-sm ${ds.filter(t => t === 'fo').length ? 'badge-ghost' : 'badge-warning'}">${ds.filter(t => t === 'fo').length}</span></td></tr>`).join('')}</tbody>
      </table></div></div>
      <div class="p-row p-xs"><b>Legenda:</b>${Object.values(TIMES).map(([l, t, h]) => `<span class="p-row nowrap"><span class="p-val-dot" style="background:var(--color-${t === 'ghost' ? 'base-300' : t})"></span>${l}${h ? ` <span class="p-muted">${h}</span>` : ''}</span>`).join('')}
        <span class="p-grow"></span><span class="badge badge-warning badge-soft">${ic('alert-triangle', 11)} Diego: domingo sem folga — mês atual</span></div>`;
  }
  function tabDiaristas() {
    const l = DIAR.filter(d => !v.esp || d.esp === v.esp);
    const PT = { Presente: 'success', Ausente: 'error', Atraso: 'warning', '—': 'ghost' }, STT = { Regular: 'success', Atenção: 'warning', Bloquear: 'error' };
    return `<div class="p-row"><select class="select select-sm" style="width:auto" id="rEsp"><option value="">Todas especialidades</option>${[...new Set(DIAR.map(d => d.esp))].map(e => `<option ${v.esp === e ? 'selected' : ''}>${e}</option>`).join('')}</select><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="rNovoD">${ic('user-plus', 14)} Novo diarista</button></div>
      <div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Diaristas', DIAR.length, '2 escalados nesta semana', 'users')}${UI.stat('Dias registrados', 31, 'no mês', 'calendar', 'secondary')}${UI.stat('A pagar', brl0(DIAR.reduce((s, d) => s + d.dias * d.valor, 0)), 'no mês', 'dollar-sign', 'accent')}</div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Diarista</th><th>Especialidade</th><th>Presença hoje</th><th class="p-right">Dias no mês</th><th class="p-right">Diária</th><th class="p-right">A pagar</th><th>Decisão</th><th></th></tr></thead>
        <tbody>${l.map((d, i) => `<tr><td><b class="p-sm">${d.n}</b><div class="p-xs p-muted">${d.tel}</div></td><td>${d.esp}</td>
          <td><select class="select select-xs" data-pres="${i}" style="width:110px">${['Presente', 'Atraso', 'Ausente', '—'].map(p => `<option ${d.pres === p ? 'selected' : ''}>${p}</option>`).join('')}</select> <span class="status status-${PT[d.pres]}"></span></td>
          <td class="p-right p-num">${d.dias}</td><td class="p-right p-num">${brl(d.valor)}</td><td class="p-right p-num p-b">${brl(d.dias * d.valor)}</td>
          <td><span class="badge badge-sm badge-soft badge-${STT[d.st]}">${d.st === 'Bloquear' ? 'Bloqueado' : d.st}</span></td>
          <td><button class="btn btn-xs" data-avd="${i}">Avaliar</button></td></tr>`).join('') || `<tr><td colspan="8">${UI.empty('users', 'Nenhum diarista encontrado', 'Ajuste os filtros ou cadastre um novo diarista')}</td></tr>`}</tbody>
      </table></div></div>`;
  }
  function tabFerias() {
    return `<div class="p-row p-end"><button class="btn btn-sm btn-primary" id="rNovaF">${ic('plus', 14)} Registrar período</button></div>
      <div class="card p-card"><div class="card-body"><h3 class="p-card-title">Períodos de ausência</h3>
        <ul class="list">${FER.map(([n, t, a, b, d]) => `<li class="list-row" style="align-items:center"><span class="badge ${t === 'Férias' ? 'badge-info' : 'badge-warning'}">${t}</span><b class="p-grow">${n}</b><span class="p-sm p-num">${a} → ${b}</span><span class="badge badge-ghost">${d}</span><button class="btn btn-ghost btn-xs p-text-error">${ic('trash-2', 13)}</button></li>`).join('')}</ul></div></div>
      <div class="card p-card"><div class="card-body"><h3 class="p-card-title">Calendário de novembro</h3>
        <div class="p-cal">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map(d => `<b class="p-xs p-muted p-center">${d}</b>`).join('')}${Array.from({ length: 35 }, (_, i) => { const d = i - 5; return `<div class="p-cal-d ${d < 1 || d > 30 ? 'off' : ''}">${d >= 1 && d <= 30 ? `<span class="p-xs">${d}</span>${d <= 9 ? '<span class="badge badge-xs badge-info">Pedro</span>' : ''}` : ''}</div>`; }).join('')}</div></div></div>`;
  }
  function tabHE() {
    return `<div class="p-row"><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="rNovaHE">${ic('plus', 14)} Registrar hora extra</button></div>
      <div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Total H. extras', '4,5 h', 'no mês', 'clock')}${UI.stat('Funcionários', 3, 'com HE no mês', 'users', 'secondary')}</div>
      <div class="card p-card"><table class="table"><thead><tr><th>Data</th><th>Funcionário</th><th class="p-right">Horas</th><th>Motivo</th><th>Autorizado por</th><th></th></tr></thead>
        <tbody>${HE.map(([d, n, h, m, a]) => `<tr><td class="p-num">${d}</td><td class="p-b">${n}</td><td class="p-right p-num">${nf(h, 1)} h</td><td>${m}</td><td class="p-sm">${a}</td><td><button class="btn btn-ghost btn-xs p-text-error">${ic('trash-2', 13)}</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function tabMateriais() {
    return `<div class="p-row"><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="rNovoM">${ic('plus', 14)} Registrar entrega</button></div>
      <div class="card p-card"><table class="table"><thead><tr><th>Data</th><th>Funcionário</th><th>Tipo</th><th>Descrição</th><th>Entregue por</th><th>Documento</th></tr></thead>
        <tbody>${MAT.map(([d, n, t, x, e, ass]) => `<tr><td class="p-num">${d}</td><td class="p-b">${n}</td><td><span class="badge badge-sm badge-ghost">${t}</span></td><td>${x}</td><td class="p-sm">${e}</td><td>${ass ? `<span class="badge badge-success badge-soft badge-sm">${ic('check', 11)} Documento assinado</span>` : '<span class="badge badge-warning badge-soft badge-sm">Pendente</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function tabIndicadores() {
    const CRIT = ['Pontualidade', 'Qualidade', 'Agilidade', 'Organização', 'Comunicação', 'Comportamento'];
    const P = [['Diego Santos', [5, 5, 4, 4, 4, 5]], ['Rafaela Nunes', [5, 4, 5, 5, 4, 5]], ['Ana Ferreira', [4, 4, 4, 5, 5, 4]], ['Thiago Ramos', [3, 4, 4, 3, 3, 4]]];
    return `<div class="p-row">${UI.chips('rind', [{ id: '7d', label: '7 dias' }, { id: '30d', label: '30 dias' }, { id: '3m', label: '3 meses' }], v.ind)}</div>
      <div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Funcionários ativos', 9, '+ 4 diaristas', 'users')}${UI.stat('Presença', '96%', '3 faltas no período', 'user-check', 'success')}${UI.stat('Atrasos', 5, 'maioria às sextas', 'clock', 'warning')}${UI.stat('Nota média', '4,3', '12 avaliações', 'star', 'accent')}</div>
      <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('award', 18)} Avaliações por critério</h3>
        <div class="p-scroll-x"><table class="table table-sm"><thead><tr><th>Funcionário</th>${CRIT.map(c => `<th class="p-center">${c}</th>`).join('')}<th class="p-right">Média</th></tr></thead>
        <tbody>${P.map(([n, ns]) => { const m = ns.reduce((s, x) => s + x, 0) / ns.length; return `<tr><td class="p-b">${n}</td>${ns.map(x => `<td class="p-center"><span class="badge badge-sm ${x >= 5 ? 'badge-success' : x >= 4 ? 'badge-primary badge-soft' : 'badge-warning'}">${x}</span></td>`).join('')}<td class="p-right p-b">${nf(m, 1)}</td></tr>`; }).join('')}</tbody></table></div>
        <button class="btn btn-sm" style="justify-self:start" id="rNovaAv">${ic('plus', 14)} Nova avaliação</button></div></div>`;
  }
  function modalForm(titulo, campos, ok) {
    App.modal(`<h3 class="p-lg p-xb">${titulo}</h3><div class="p-grid p-g2" style="margin-top:8px">${campos.map(([l, inp, full]) => `<fieldset class="fieldset" ${full ? 'style="grid-column:1/-1"' : ''}><legend class="fieldset-legend">${l}</legend>${inp}</fieldset>`).join('')}</div>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('${ok}')">Salvar</button></div>`);
  }
  const selF = `<select class="select p-w-full">${ESC.map(e => `<option>${e[0]}</option>`).join('')}</select>`;

  function render(tab) {
    const body = { geral: tabDiaristas, ferias: tabFerias, he: tabHE, materiais: tabMateriais, indicadores: tabIndicadores }[tab] || tabEscala;
    return `${UI.head('RH', 'Escala · Presença · Horas Extras · Materiais · Indicadores')}${UI.tabs('rh', TABS, tab)}${body()}`;
  }
  function mount(tab, host) {
    const on = (id, fn, ev = 'onclick') => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
    host.querySelectorAll('[data-pinta]').forEach(b => b.onclick = () => { v.pinta = b.dataset.pinta; App.go(); });
    host.querySelectorAll('[data-cel]').forEach(b => b.onclick = () => { const [i, d] = b.dataset.cel.split(':'); ESC[i][2][d] = ESC[i][2][d] === v.pinta ? '' : v.pinta; App.go(); });
    on('rLimpar', () => App.modal(`<h3 class="p-lg p-xb">Limpar escala da semana?</h3><p class="p-sm p-muted">Esta ação não pode ser desfeita.</p><div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-error" id="ok">Limpar</button></div>`).querySelector('#ok').onclick = () => { ESC.forEach(e => e[2] = e[2].map(() => '')); App.closeModal(); App.toast('Escala da semana zerada', 'warning'); App.go(); });
    on('rEsp', e => { v.esp = e.target.value; App.go(); }, 'onchange');
    host.querySelectorAll('[data-pres]').forEach(s => s.onchange = () => { DIAR[s.dataset.pres].pres = s.value; App.go(); });
    on('rNovoD', () => modalForm('Novo diarista', [['Nome completo *', '<input class="input p-w-full">', 1], ['Especialidade', '<select class="select p-w-full"><option>Motoboy</option><option>Pizzaiolo</option><option>Atendimento</option><option>Cozinha</option></select>'], ['Telefone', '<input class="input p-w-full">'], ['Diária (R$)', '<input type="number" class="input p-w-full" value="120">']], 'Diarista cadastrado'));
    host.querySelectorAll('[data-avd]').forEach(b => b.onclick = () => modalForm('Avaliar · ' + DIAR[b.dataset.avd].n, [['Decisão', '<div class="join">' + ['Contratar', 'Chamar novamente', 'Atenção', 'Bloquear'].map((x, i) => `<input class="join-item btn btn-sm" type="radio" name="dec" aria-label="${x}" ${i === 1 ? 'checked' : ''}>`).join('') + '</div>', 1], ['Observação da decisão', '<textarea class="textarea p-w-full"></textarea>', 1]], 'Avaliação salva'));
    on('rNovaF', () => modalForm('Registrar período', [['Funcionário', selF, 1], ['Tipo *', '<select class="select p-w-full"><option>Férias</option><option>Licença</option><option>Atestado</option></select>'], ['Motivo', '<input class="input p-w-full">'], ['Data início *', '<input type="date" class="input p-w-full">'], ['Data fim *', '<input type="date" class="input p-w-full">']], 'Período salvo'));
    on('rNovaHE', () => modalForm('Registrar hora extra', [['Funcionário', selF, 1], ['Data *', '<input type="date" class="input p-w-full" value="2026-10-30">'], ['Horas *', '<input type="number" step="0.5" class="input p-w-full">'], ['Motivo', '<input class="input p-w-full">', 1], ['Autorizado por *', '<select class="select p-w-full"><option>Yuri Pappas</option></select>', 1]], 'Hora extra registrada'));
    on('rNovoM', () => modalForm('Registrar entrega de material', [['Funcionário', selF, 1], ['Tipo *', '<select class="select p-w-full"><option>Uniforme / EPI</option><option>Equipamento</option><option>Outro</option></select>'], ['Tamanho', '<select class="select p-w-full"><option>P</option><option selected>M</option><option>G</option><option>GG</option></select>'], ['Descrição *', '<input class="input p-w-full">', 1], ['Data de entrega *', '<input type="date" class="input p-w-full" value="2026-10-30">'], ['Entregue por *', '<select class="select p-w-full"><option>Yuri Pappas</option></select>']], 'Material registrado'));
    host.querySelectorAll('[data-chip="rind"]').forEach(b => b.onclick = () => { v.ind = b.dataset.v; App.go(); });
    on('rNovaAv', () => modalForm('Nova avaliação', [['Funcionário', selF, 1], ...['Pontualidade', 'Qualidade', 'Agilidade', 'Organização', 'Comunicação', 'Comportamento'].map(c => [c, `<div class="rating">${[1, 2, 3, 4, 5].map(n => `<input type="radio" name="r${c}" class="mask mask-star-2" style="background:var(--color-warning)" ${n === 4 ? 'checked' : ''}>`).join('')}</div>`]), ['Observação desta avaliação', '<textarea class="textarea p-w-full"></textarea>', 1]], 'Avaliação salva'));
  }
  App.page('rh', { tabs: TABS, render, mount });
})();
