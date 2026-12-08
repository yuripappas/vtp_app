/* Operação — Pré-produção, Previsão de Demanda, Manutenção e Inventário */
(() => {
  const on = (host, id, fn, ev = 'onclick') => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
  const form = (titulo, campos, ok, onOk) => {
    const box = App.modal(`<h3 class="p-lg p-xb">${titulo}</h3><div class="p-grid p-g2" style="margin-top:8px">${campos.map(([l, inp, full]) => `<fieldset class="fieldset" ${full ? 'style="grid-column:1/-1"' : ''}><legend class="fieldset-legend">${l}</legend>${inp}</fieldset>`).join('')}</div>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="fOk">Salvar</button></div>`);
    box.querySelector('#fOk').onclick = () => { if (onOk && onOk(box) === false) return; App.closeModal(); App.toast(ok); App.go(); };
  };

  /* ═════════════════ PRÉ-PRODUÇÃO ═════════════════ */
  (() => {
    const v = { aba: 'pendentes' };
    const ORD = [
      { id: 'op1', proc: 'Molho de tomate', qtd: 8, un: 'kg', resp: 'Ana Ferreira', criado: '30/10 15:10', st: 'pendente', ficha: [['Tomate pelado', '6,4 kg'], ['Azeite', '0,24 L'], ['Sal', '80 g'], ['Manjericão', '40 g']] },
      { id: 'op2', proc: 'Massa G boleada', qtd: 120, un: 'un', resp: 'Diego Santos', criado: '30/10 15:20', st: 'pendente', ficha: [['Farinha 00', '30 kg'], ['Água', '18 L'], ['Fermento', '90 g'], ['Sal', '600 g']] },
      { id: 'op3', proc: 'Cebola fatiada', qtd: 2.5, un: 'kg', resp: 'Rafaela Nunes', criado: '30/10 15:30', st: 'pendente', ficha: [['Cebola', '3,1 kg']], alerta: 'Saldo de cebola: 2,8 kg — falta 0,3 kg' },
      { id: 'op4', proc: 'Frango desfiado', qtd: 4, un: 'kg', resp: 'Rafaela Nunes', criado: '29/10 16:00', st: 'produzido', em: '29/10 16:42', ficha: [['Peito de frango', '5,2 kg'], ['Tempero', '60 g']] },
      { id: 'op5', proc: 'Calabresa fatiada', qtd: 6, un: 'kg', resp: 'Diego Santos', criado: '29/10 15:40', st: 'produzido', em: '29/10 15:58', ficha: [['Calabresa', '6,1 kg']] },
    ];
    function render() {
      const pend = ORD.filter(o => o.st === 'pendente');
      const lista = ORD.filter(o => (v.aba === 'pendentes') === (o.st === 'pendente'));
      return `${UI.head('Pré-produção', 'Ordens de produção interna', `<button class="btn btn-sm btn-primary" id="ppNova">${ic('plus', 14)} Nova ordem</button>`)}
        <div class="p-row">${UI.chips('pp', [{ id: 'pendentes', label: 'Pendentes', count: pend.length, tone: 'warning' }, { id: 'produzidos', label: 'Produzidos', count: ORD.length - pend.length, tone: 'success' }], v.aba)}<span class="p-grow"></span><a class="btn btn-sm btn-ghost" href="#previsao">${ic('trending-up', 14)} Ver previsão do dia</a></div>
        <div class="p-grid p-g3">${lista.map(o => `<div class="card p-card"><div class="card-body">
          <div class="p-row p-between"><b class="p-lg">${o.proc}</b><span class="badge badge-lg ${o.st === 'pendente' ? 'badge-warning' : 'badge-success'} badge-soft p-num">${nf(o.qtd, o.un === 'un' ? 0 : 1)} ${o.un}</span></div>
          <span class="p-xs p-muted">${ic('user', 12)} ${o.resp} · criada ${o.criado}${o.em ? ` · produzida ${o.em}` : ''}</span>
          <div class="p-caps" style="margin-top:4px">Baixa dos insumos (ficha)</div>
          ${o.ficha.map(([i, q]) => `<div class="p-ficha-row"><span>${i}</span><b class="p-num">${q}</b></div>`).join('')}
          ${o.alerta ? `<div role="alert" class="alert alert-warning alert-soft p-sm" style="padding:8px 10px">${ic('alert-triangle', 14)} ${o.alerta}</div>` : ''}
          ${o.st === 'pendente' ? `<div class="p-row" style="margin-top:6px"><button class="btn btn-sm btn-ghost p-text-error" data-ppx="${o.id}">Cancelar</button><span class="p-grow"></span><button class="btn btn-sm btn-success" data-ppok="${o.id}">${ic('check', 14)} Marcar produzido</button></div>`
            : `<span class="badge badge-ghost">${ic('tag', 11)} ${Math.ceil(o.qtd / 2)} etiquetas impressas</span>`}
        </div></div>`).join('') || `<div class="card p-card">${UI.empty('chef-hat', 'Nada pendente', 'Todas as ordens foram produzidas.')}</div>`}</div>`;
    }
    function mount(_t, host) {
      host.querySelectorAll('[data-chip="pp"]').forEach(b => b.onclick = () => { v.aba = b.dataset.v; App.go(); });
      host.querySelectorAll('[data-ppok]').forEach(b => b.onclick = () => {
        const o = ORD.find(x => x.id === b.dataset.ppok);
        const box = App.modal(`<h3 class="p-lg p-xb">Confirmar produção · ${o.proc}</h3>
          <div class="p-grid p-g2"><fieldset class="fieldset"><legend class="fieldset-legend">Quantidade produzida</legend><label class="input p-w-full"><input type="number" value="${o.qtd}" id="ppQ"><span class="p-muted">${o.un}</span></label></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Local de entrada</legend><select class="select p-w-full"><option>Câmara fria</option><option>Freezer</option></select></fieldset></div>
          <label class="p-row nowrap p-sm" style="margin-top:8px"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" checked> Imprimir etiquetas agora</label>
          <p class="p-xs p-muted" style="margin-top:8px">Dá baixa nos insumos pela ficha e entrada do processado no estoque.</p>
          <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Voltar</button><button class="btn btn-success" id="ppC">Confirmar</button></div>`);
        box.querySelector('#ppC').onclick = () => { o.st = 'produzido'; o.qtd = +box.querySelector('#ppQ').value; o.em = '30/10 18:30'; App.closeModal(); App.toast('Produção registrada — estoque atualizado'); App.go(); };
      });
      host.querySelectorAll('[data-ppx]').forEach(b => b.onclick = () => { ORD.splice(ORD.findIndex(x => x.id === b.dataset.ppx), 1); App.toast('Ordem cancelada', 'warning'); App.go(); });
      on(host, 'ppNova', () => form('Nova ordem de pré-produção', [['Processado *', `<select class="select p-w-full">${['Molho de tomate', 'Massa G boleada', 'Massa P boleada', 'Cebola fatiada', 'Frango desfiado', 'Brigadeiro de chocolate'].map(x => `<option>${x}</option>`).join('')}</select>`, 1], ['Quantidade *', '<input type="number" class="input p-w-full">'], ['Responsável', '<select class="select p-w-full"><option>Diego Santos</option><option>Rafaela Nunes</option><option>Ana Ferreira</option></select>']], 'Ordem criada', () => { ORD.unshift({ id: 'op' + Date.now(), proc: 'Molho de tomate', qtd: 4, un: 'kg', resp: 'Diego Santos', criado: '30/10 18:30', st: 'pendente', ficha: [['Tomate pelado', '3,2 kg']] }); }));
    }
    App.page('preproducao', { render, mount });
  })();

  /* ═════════════════ PREVISÃO DE DEMANDA ═════════════════ */
  (() => {
    const v = { dia: 'hoje', chuva: false, evento: false, temp: 26, ajuste: 0, aba: 'dia' };
    const BASE = [6, 14, 27, 41, 52, 44, 30, 17, 8, 3];
    const HORAS = ['17h', '18h', '19h', '20h', '21h', '22h', '23h'];
    const HB = [9, 22, 41, 58, 47, 25, 8];
    function calc() {
      const f = (1 + (v.chuva ? .2 : 0)) * (1 + (v.evento ? .2 : 0)) * (v.dia === 'amanha' ? 1.18 : 1) * (1 + v.ajuste / 100);
      const ped = Math.round(210 * f), pz = Math.round(ped * 1.62);
      const g = Math.round(pz * .78), p = pz - g;
      const sobraG = 14, sobraP = 6, marg = 1.1;
      const mg = Math.max(0, Math.round(g * marg - sobraG)), mp = Math.max(0, Math.round(p * marg - sobraP));
      const kg = mg * .28 + mp * .16;
      const fermG = kg * (v.temp >= 28 ? 2.2 : v.temp <= 20 ? 3.6 : 3);
      const hora = HB.map(h => Math.round(h * f));
      const moto = hora.map(h => Math.ceil(h * .62 / 3.2));
      return { f, ped, pz, g, p, mg, mp, sobraG, sobraP, kg, fermG, hora, moto, lote1: Math.round(mg * .62), deliv: Math.round(ped * .62 * (v.chuva ? 1.2 : 1)) };
    }
    function render() {
      const c = calc(), maxH = Math.max(...c.hora);
      return `${UI.head('Previsão de Demanda', 'Planejamento do dia · Massas · Fermento · Motoboys', `<button class="btn btn-sm" id="pvPdf">${ic('printer', 14)} PDF</button><button class="btn btn-sm" id="pvWa">${ic('message-circle', 14)} Enviar no grupo</button><button class="btn btn-sm btn-ghost btn-square" id="pvCfg">${ic('sliders', 15)}</button>`)}
        <div class="p-row">${UI.chips('pvdia', [{ id: 'hoje', label: 'Planejamento de hoje' }, { id: 'amanha', label: 'Planejamento de amanhã' }, { id: 'periodo', label: 'Previsão de período' }], v.aba === 'periodo' ? 'periodo' : v.dia)}</div>
        ${v.aba === 'periodo' ? periodo() : `
        <div class="card p-card"><div class="card-body" style="padding:14px 18px"><div class="p-row">
          <span class="p-caps">Fatores do dia</span>
          <label class="p-row nowrap p-sm"><input type="checkbox" class="toggle toggle-sm toggle-info" id="pvChuva" ${v.chuva ? 'checked' : ''}> ${ic('cloud-rain', 15)} Chuva <span class="p-xs p-muted">aumenta delivery (~+20%)</span></label>
          <label class="p-row nowrap p-sm"><input type="checkbox" class="toggle toggle-sm toggle-secondary" id="pvEvento" ${v.evento ? 'checked' : ''}> ${ic('trophy', 15)} Evento <span class="p-xs p-muted">show, jogo, data comemorativa (~+20%)</span></label>
          <label class="input input-sm" style="width:150px">${ic('thermometer', 14)}<input type="number" id="pvTemp" value="${v.temp}"><span class="p-muted">°C</span></label>
          <span class="p-grow"></span><span class="p-sm">Ajustar manualmente:</span><input type="range" min="-30" max="30" value="${v.ajuste}" class="range range-xs range-primary" style="width:140px" id="pvAj"><b class="p-num p-sm" style="width:40px">${v.ajuste > 0 ? '+' : ''}${v.ajuste}%</b>
        </div></div></div>
        <div class="stats p-card p-scroll-x" style="width:100%">
          ${UI.stat('Pedidos previstos', c.ped, `${c.deliv} delivery · fator ${nf(c.f, 2)}×`, 'shopping-bag')}
          ${UI.stat('Pizzas', c.pz, `${c.g} grandes · ${c.p} pequenas`, 'pizza', 'secondary')}
          ${UI.stat('Massas a boleiar', c.mg + c.mp, `sobra de ontem: ${c.sobraG} G · ${c.sobraP} P`, 'chef-hat', 'accent')}
          ${UI.stat('Motoboys no pico', Math.max(...c.moto), `custo estimado ${brl0(c.moto.reduce((s, m) => s + m, 0) * 38)}`, 'bike', 'warning')}
        </div>
        <div class="p-grid p-g-2-1">
          <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('clock', 18)} Pedidos / motoboys por hora</h3>
            <div class="p-bars" style="height:180px">${c.hora.map((h, i) => `<div class="p-bar ${h === maxH ? 'peak' : ''}" style="height:${h / maxH * 100}%"><span class="p-bar-tag">${h}</span></div>`).join('')}</div>
            <div class="p-bars-x">${HORAS.map((h, i) => `<span>${h}<br><b style="color:var(--color-base-content)">${ic('bike', 10)} ${c.moto[i]}</b></span>`).join('')}</div></div></div>
          <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('pie-chart', 18)} Distribuição de pizzas (mix real)</h3>
            ${[['Grandes Salgadas', .66], ['Grandes Doces', .12], ['Pequenas Salgadas', .16], ['Pequenas Doces', .06]].map(([l, x]) => `<div><div class="p-row p-between p-sm"><span>${l}</span><b class="p-num">${Math.round(c.pz * x)}</b></div><progress class="progress progress-primary" value="${x * 100}" max="70"></progress></div>`).join('')}</div></div>
        </div>
        <div class="p-grid p-g2">
          <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('layers', 18)} Massa</h3>
            <div class="p-grid p-g3" style="gap:8px">${[['Massas grandes', c.mg], ['Massas pequenas', c.mp], ['Massa total', nf(c.kg, 1) + ' kg']].map(([l, x]) => `<div class="p-card" style="padding:10px;background:var(--color-base-200)"><span class="p-xs p-muted">${l}</span><div class="p-lg p-xb p-num">${x}</div></div>`).join('')}</div>
            <div class="p-grid p-g2" style="gap:8px">${c.mg > 120 ? `<div class="p-card" style="padding:10px;border-left:4px solid var(--color-primary)"><b class="p-sm">Lote 1 — sai primeiro</b><div class="p-xs p-muted">${c.lote1} G · pizzas até 20h</div></div><div class="p-card" style="padding:10px;border-left:4px solid var(--color-accent)"><b class="p-sm">Lote 2 — sai depois</b><div class="p-xs p-muted">${c.mg - c.lote1} G + ${c.mp} P</div></div>` : `<div class="p-card" style="padding:10px"><b class="p-sm">Lote único</b></div>`}</div>
            <div class="p-caps">Insumos da massa (ficha técnica)</div>
            ${[['Farinha', nf(c.kg * .6, 1) + ' kg'], ['Água', nf(c.kg * .36, 1) + ' L'], ['Fermento', nf(c.fermG, 0) + ' g · ' + v.temp + '°C'], ['Sal', nf(c.kg * 12, 0) + ' g']].map(([i, q]) => `<div class="p-ficha-row"><span>${i}</span><b class="p-num">${q}</b></div>`).join('')}</div></div>
          <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('package', 18)} Insumos porcionados p/ pré-produção</h3>
            ${[['Molho de tomate', c.pz * .12, 'kg'], ['Mussarela ralada', c.pz * .19, 'kg'], ['Calabresa fatiada', c.pz * .05, 'kg'], ['Frango desfiado', c.pz * .03, 'kg'], ['Cebola fatiada', c.pz * .015, 'kg']].map(([i, q, u]) => `<div class="p-ficha-row"><span>${i}</span><b class="p-num">${nf(q, 1)} ${u}</b></div>`).join('')}
            <div class="p-row" style="margin-top:8px"><a class="btn btn-sm" href="#preproducao">${ic('chef-hat', 14)} Gerar ordens de pré-produção</a><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="pvSalvar">${ic('check', 14)} Confirmar planejamento</button></div></div></div>
        </div>`}`;
    }
    function periodo() {
      const dias = Array.from({ length: 14 }, (_, i) => { const d = 31 + i; const dd = d > 31 ? d - 31 : d; const dow = (5 + i) % 7; const ped = [150, 178, 196, 214, 268, 302, 236][dow]; return { d: `${String(dd).padStart(2, '0')}/${d > 31 ? '11' : '10'}`, dow: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'][dow], ped, pz: Math.round(ped * 1.62), moto: Math.ceil(ped / 30) }; });
      return `<div class="p-row"><input type="date" class="input input-sm" value="2026-10-31" style="width:auto"><span class="p-muted">até</span><input type="date" class="input input-sm" value="2026-11-13" style="width:auto"><span class="p-xs p-muted">Clique num dia pra ver o detalhe completo</span></div>
        <div class="p-grid" style="grid-template-columns:repeat(7,minmax(0,1fr));gap:8px">${dias.map(x => `<div class="card p-card p-clickable" data-pvd="${x.d}"><div class="card-body" style="padding:10px;gap:2px"><span class="p-xs p-muted">${x.dow} ${x.d}</span><b class="p-lg p-num">${x.ped}</b><span class="p-xs">${x.pz} pizzas</span><span class="p-xs p-muted">${ic('bike', 10)} ${x.moto} motoboy-dias</span></div></div>`).join('')}</div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">Principais insumos do período <span class="p-xs p-muted">soma de todos os dias — pra decisão de compra</span></h3>
          <table class="table table-sm"><thead><tr><th>Insumo</th><th class="p-right">Previsto</th><th class="p-right">Saldo atual</th><th class="p-right">Comprar</th></tr></thead><tbody>${[['Farinha 00', 412, 75, 'kg'], ['Mussarela', 214, 4.2, 'kg'], ['Molho de tomate pelado', 136, 18, 'kg'], ['Caixa pizza G', 2240, 180, 'un']].map(([n, p, s, u]) => `<tr><td>${n}</td><td class="p-right p-num">${nf(p, 0)} ${u}</td><td class="p-right p-num">${nf(s, 1)} ${u}</td><td class="p-right p-num p-b p-text-error">${nf(p - s, 0)} ${u}</td></tr>`).join('')}</tbody></table>
          <a class="btn btn-sm btn-primary" href="#compras/listas" style="justify-self:start">${ic('clipboard-list', 14)} Montar lista de compra</a></div></div>`;
    }
    function mount(_t, host) {
      host.querySelectorAll('[data-chip="pvdia"]').forEach(b => b.onclick = () => { if (b.dataset.v === 'periodo') v.aba = 'periodo'; else { v.aba = 'dia'; v.dia = b.dataset.v; } App.go(); });
      on(host, 'pvChuva', e => { v.chuva = e.target.checked; App.go(); }, 'onchange');
      on(host, 'pvEvento', e => { v.evento = e.target.checked; App.go(); }, 'onchange');
      on(host, 'pvTemp', e => { v.temp = +e.target.value; App.go(); }, 'onchange');
      on(host, 'pvAj', e => { v.ajuste = +e.target.value; App.go(); }, 'onchange');
      on(host, 'pvSalvar', () => App.toast('Planejamento confirmado e salvo!'));
      on(host, 'pvPdf', () => App.toast('Gera o PDF do planejamento para imprimir', 'info'));
      on(host, 'pvWa', () => App.toast('Resumo copiado — cole no grupo da cozinha'));
      on(host, 'pvCfg', () => form('Parâmetros da previsão', [['Semanas de histórico a considerar', '<input type="number" class="input p-w-full" value="6">'], ['Margem de segurança (%)', '<input type="number" class="input p-w-full" value="10">'], ['Horário de abertura', '<input type="time" class="input p-w-full" value="17:00">'], ['Horário de fechamento', '<input type="time" class="input p-w-full" value="23:00">'], ['Limite p/ dividir em 2 lotes (pizzas até 20h)', '<input type="number" class="input p-w-full" value="120">'], ['Entregas/motoboy/hora (referência)', '<input type="number" class="input p-w-full" value="3.2">'], ['Custo motoboy (piso Moovery)', '<label class="input p-w-full"><span>R$</span><input type="number" value="38"></label>'], ['Número do grupo WA (com DDI)', '<input class="input p-w-full" value="5511999990000">']], 'Configurações salvas!'));
      host.querySelectorAll('[data-pvd]').forEach(c => c.onclick = () => { v.aba = 'dia'; v.dia = 'amanha'; App.go(); App.toast('Detalhe do dia ' + c.dataset.pvd, 'info'); });
    }
    App.page('previsao', { render, mount });
  })();

  /* ═════════════════ MANUTENÇÃO ═════════════════ */
  (() => {
    const TABS = [{ id: 'visao', label: 'Visão geral', icon: 'layout-dashboard' }, { id: 'preventivas', label: 'Preventivas', icon: 'calendar' }, { id: 'licencas', label: 'Licenças e Alvarás', icon: 'file-badge' }, { id: 'corretivas', label: 'Corretivas', icon: 'wrench', count: 2 }, { id: 'historico', label: 'Histórico', icon: 'history' }];
    const EQ = [['Forno de Lastro 1', 'Cozinha', 'Gastromaq', 'ok'], ['Forno de Lastro 2', 'Cozinha', 'Gastromaq', 'ok'], ['Masseira', 'Cozinha', 'Gastromaq', 'atencao'], ['Freezer Horizontal', 'Estoque', 'Metalfrio', 'ok'], ['Geladeira 2 Portas', 'Cozinha', 'Esmaltec', 'quebrado'], ['Coifa Industrial', 'Cozinha', '—', 'ok'], ['Ar-condicionado Salão', 'Climatização', '—', 'ok']];
    const EQS = { ok: ['Em bom estado', 'success'], atencao: ['Atenção', 'warning'], quebrado: ['Com problema', 'error'] };
    const PREV = [{ t: 'Limpeza Forno 1', eq: 'Forno de Lastro 1', freq: 'Semanal', prox: '31/10', st: 'hoje' }, { t: 'Limpeza da coifa', eq: 'Coifa Industrial', freq: 'Mensal', prox: '25/10', st: 'atrasada' }, { t: 'Lubrificação da masseira', eq: 'Masseira', freq: 'Mensal', prox: '02/11', st: 'semana' }, { t: 'Limpeza da caixa de gordura', eq: 'Caixa de Gordura', freq: 'Quinzenal', prox: '05/11', st: 'ok' }, { t: 'Manutenção preventiva freezer', eq: 'Freezer Horizontal', freq: 'Semestral', prox: '12/12', st: 'ok' }, { t: 'Manutenção ar-condicionado', eq: 'Ar-condicionado Salão', freq: 'Trimestral', prox: '20/11', st: 'ok' }];
    const PST = { atrasada: ['Atrasada', 'error'], hoje: ['Hoje!', 'warning'], semana: ['Esta semana', 'info'], ok: ['Em dia', 'success'] };
    const LIC = [['Alvará de Funcionamento', '15/03/2027', 'ok'], ['Licença Sanitária', '12/11/2026', 'vence'], ['Cert. Corpo de Bombeiros', '30/01/2027', 'ok'], ['Certificado de Extintores', '20/10/2026', 'vencida'], ['Dedetização', '05/12/2026', 'ok']];
    const COR = [{ t: 'Geladeira não gela', eq: 'Geladeira 2 Portas', crit: 'Crítica', aberta: '29/10', st: 'aberta', forn: 'Refrigeração Polar' }, { t: 'Masseira fazendo barulho', eq: 'Masseira', crit: 'Média', aberta: '27/10', st: 'aberta', forn: '' }, { t: 'Lâmpada do salão queimada', eq: 'Instalação Elétrica', crit: 'Baixa', aberta: '20/10', st: 'resolvida', res: '21/10', custo: 35 }];
    const HIST = [['29/10', 'Preventiva', 'Limpeza Forno 2', 'Interno', 0], ['21/10', 'Corretiva', 'Troca de lâmpada — salão', 'Interno', 35], ['15/10', 'Preventiva', 'Manutenção ar-condicionado', 'Clima Frio', 280], ['08/10', 'Corretiva', 'Troca de resistência — forno 1', 'Gastromaq', 640]];
    const v = { cor: 'aberta', area: '' };
    function visao() {
      const atr = PREV.filter(p => p.st === 'atrasada').length;
      return `<div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Corretivas abertas', COR.filter(c => c.st === 'aberta').length, '1 crítica', 'wrench', 'error')}${UI.stat('Preventivas atrasadas', atr, `${PREV.filter(p => ['hoje', 'semana'].includes(p.st)).length} nesta semana`, 'calendar', 'warning')}${UI.stat('Licenças a vencer', LIC.filter(l => l[2] !== 'ok').length, 'em 30 dias ou vencidas', 'file-badge', 'accent')}${UI.stat('Gasto (30 dias)', brl0(HIST.reduce((s, h) => s + h[4], 0)), 'peças e serviços', 'dollar-sign', 'info')}</div>
        <div role="alert" class="alert alert-error alert-soft">${ic('alert-octagon', 18)}<div><b>Algo quebrou ou precisa de atenção imediata?</b><div class="p-sm">Abra um chamado corretivo e avise o fornecedor.</div></div><button class="btn btn-sm btn-error" data-abrir-cor>Abrir chamado</button></div>
        <div class="card p-card"><div class="card-body"><div class="p-row p-between"><h3 class="p-card-title">${ic('cpu', 18)} Equipamentos Principais</h3><div class="p-row"><select class="select select-sm" style="width:auto" id="mArea"><option value="">Filtrar por área / local</option>${[...new Set(EQ.map(e => e[1]))].map(a => `<option ${v.area === a ? 'selected' : ''}>${a}</option>`).join('')}</select><button class="btn btn-sm" id="mNovoEq">${ic('plus', 14)} Equipamento</button></div></div>
          <div class="p-grid p-g4">${EQ.filter(e => !v.area || e[1] === v.area).map(([n, a, f, s]) => `<div class="p-card" style="padding:12px;border-left:4px solid var(--color-${EQS[s][1]})"><b class="p-sm">${n}</b><div class="p-xs p-muted">${a} · ${f}</div><span class="badge badge-xs badge-soft badge-${EQS[s][1]}" style="margin-top:6px">${EQS[s][0]}</span></div>`).join('')}</div></div></div>`;
    }
    function preventivas() {
      return `<div class="p-row p-end"><button class="btn btn-sm btn-primary" id="mNovaP">${ic('plus', 14)} Nova preventiva</button></div>
        <div class="card p-card"><table class="table"><thead><tr><th>Manutenção</th><th>Equipamento</th><th>Frequência</th><th>Próxima</th><th>Situação</th><th></th></tr></thead>
        <tbody>${PREV.map((p, i) => `<tr><td class="p-b">${p.t}</td><td class="p-sm">${p.eq}</td><td><span class="badge badge-ghost badge-sm">${p.freq}</span></td><td class="p-num">${p.prox}</td><td><span class="badge badge-sm badge-${PST[p.st][1]} ${p.st === 'atrasada' ? '' : 'badge-soft'}">${PST[p.st][0]}</span></td><td><button class="btn btn-xs btn-success btn-soft" data-exec="${i}">${ic('check', 12)} Registrar execução</button></td></tr>`).join('')}</tbody></table></div>`;
    }
    function licencas() {
      const LS = { ok: ['Em dia', 'success'], vence: ['Vence em 13 dias', 'warning'], vencida: ['Vencida', 'error'] };
      return `<div class="p-row p-end"><button class="btn btn-sm btn-primary" id="mNovaL">${ic('plus', 14)} Licença / alvará</button></div>
        <div class="p-grid p-g3">${LIC.map(([n, d, s], i) => `<div class="card p-card" style="border-top:4px solid var(--color-${LS[s][1]})"><div class="card-body"><div class="p-row p-between"><b>${n}</b>${ic('file-badge', 18)}</div><span class="p-sm">Vencimento <b class="p-num">${d}</b></span><span class="badge badge-sm badge-soft badge-${LS[s][1]}">${LS[s][0]}</span>
          <div class="p-row" style="margin-top:4px"><button class="btn btn-xs" data-renovar="${i}">${ic('refresh-cw', 12)} Renovar</button><button class="btn btn-xs btn-ghost">${ic('paperclip', 12)} Documento</button></div></div></div>`).join('')}</div>`;
    }
    function corretivas() {
      const l = COR.filter(c => c.st === v.cor);
      const CR = { Crítica: 'error', Média: 'warning', Baixa: 'ghost' };
      return `<div class="p-row">${UI.chips('mcor', [{ id: 'aberta', label: 'Abertas', count: COR.filter(c => c.st === 'aberta').length, tone: 'error' }, { id: 'resolvida', label: 'Resolvidas', tone: 'success' }], v.cor)}<span class="p-grow"></span><button class="btn btn-sm btn-error" data-abrir-cor>${ic('plus', 14)} Abrir chamado</button></div>
        <div class="p-col">${l.map(c => `<div class="card p-card"><div class="card-body" style="padding:14px 18px"><div class="p-row p-between"><div class="p-row"><span class="badge badge-${CR[c.crit]}">${c.crit}</span><b>${c.t}</b></div><span class="p-xs p-muted">aberta ${c.aberta}${c.res ? ' · resolvida ' + c.res : ''}</span></div>
          <span class="p-sm p-muted">${ic('cpu', 13)} ${c.eq}${c.forn ? ' · ' + ic('truck', 13) + ' ' + c.forn : ''}${c.custo ? ' · ' + brl(c.custo) : ''}</span>
          ${c.st === 'aberta' ? `<div class="p-row"><span class="p-grow"></span><button class="btn btn-sm btn-success" data-resolver="${COR.indexOf(c)}">${ic('check', 14)} Marcar resolvida</button></div>` : ''}</div></div>`).join('') || `<div class="card p-card">${UI.empty('check-circle', 'Nenhum problema em aberto', '')}</div>`}</div>`;
    }
    function historico() {
      return `<div class="card p-card"><table class="table"><thead><tr><th>Data</th><th>Tipo</th><th>Serviço</th><th>Fornecedor</th><th class="p-right">Custo</th></tr></thead>
        <tbody>${HIST.map(([d, t, s, f, c]) => `<tr><td class="p-num">${d}</td><td><span class="badge badge-sm badge-soft ${t === 'Corretiva' ? 'badge-error' : 'badge-info'}">${t}</span></td><td>${s}</td><td class="p-sm">${f}</td><td class="p-right p-num">${c ? brl(c) : '—'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th colspan="4">Total</th><th class="p-right p-num">${brl(HIST.reduce((s, h) => s + h[4], 0))}</th></tr></tfoot></table></div>`;
    }
    function render(tab) {
      const body = { preventivas, licencas, corretivas, historico }[tab] || visao;
      return `${UI.head('Manutenção', 'Equipamentos · Preventiva · Documentos · Histórico')}${UI.tabs('manutencao', TABS, tab)}${body()}`;
    }
    function mount(_t, host) {
      host.querySelectorAll('[data-abrir-cor]').forEach(b => b.onclick = () => form('Abrir chamado corretivo', [['Equipamento / Área afetada', `<select class="select p-w-full">${EQ.map(e => `<option>${e[0]}</option>`).join('')}<option>Instalação Elétrica</option><option>Instalação Hidráulica</option></select>`, 1], ['Descrição do problema *', '<textarea class="textarea p-w-full" placeholder="Descreva o problema"></textarea>', 1], ['Criticidade', '<select class="select p-w-full"><option>Crítica</option><option selected>Média</option><option>Baixa</option></select>'], ['Fornecedor de serviço', '<select class="select p-w-full"><option>Nenhum / Interno</option><option>Gastromaq</option><option>Refrigeração Polar</option></select>'], ['Foto', '<input type="file" class="file-input p-w-full">', 1]], 'Chamado aberto', () => { COR.unshift({ t: 'Novo chamado', eq: 'Forno de Lastro 1', crit: 'Média', aberta: '30/10', st: 'aberta', forn: '' }); }));
      host.querySelectorAll('[data-chip="mcor"]').forEach(b => b.onclick = () => { v.cor = b.dataset.v; App.go(); });
      host.querySelectorAll('[data-resolver]').forEach(b => b.onclick = () => form('Registrar resolução', [['Data de resolução *', '<input type="date" class="input p-w-full" value="2026-10-30">'], ['Custo (R$)', '<input type="number" class="input p-w-full">'], ['Manutenção realizada *', '<textarea class="textarea p-w-full" placeholder="Informe o que foi feito"></textarea>', 1]], 'Chamado resolvido', () => { const c = COR[b.dataset.resolver]; c.st = 'resolvida'; c.res = '30/10'; }));
      host.querySelectorAll('[data-exec]').forEach(b => b.onclick = () => form('Registrar execução · ' + PREV[b.dataset.exec].t, [['Data *', '<input type="date" class="input p-w-full" value="2026-10-30">'], ['Fornecedor / Empresa', '<input class="input p-w-full" placeholder="Interno">'], ['Observação', '<textarea class="textarea p-w-full"></textarea>', 1]], 'Execução registrada!', () => { PREV[b.dataset.exec].st = 'ok'; }));
      host.querySelectorAll('[data-renovar]').forEach(b => b.onclick = () => form('Renovar · ' + LIC[b.dataset.renovar][0], [['Data de renovação *', '<input type="date" class="input p-w-full" value="2026-10-30">'], ['Novo vencimento *', '<input type="date" class="input p-w-full" value="2027-10-30">'], ['Documento', '<input type="file" class="file-input p-w-full">', 1]], 'Licença renovada com sucesso!', () => { LIC[b.dataset.renovar][1] = '30/10/2027'; LIC[b.dataset.renovar][2] = 'ok'; }));
      on(host, 'mArea', e => { v.area = e.target.value; App.go(); }, 'onchange');
      on(host, 'mNovoEq', () => form('Novo equipamento', [['Nome *', '<input class="input p-w-full">', 1], ['Área', '<select class="select p-w-full"><option>Cozinha</option><option>Estoque</option><option>Climatização</option></select>'], ['Marca', '<input class="input p-w-full">']], 'Equipamento adicionado!'));
      on(host, 'mNovaP', () => form('Nova preventiva', [['Manutenção *', '<input class="input p-w-full">', 1], ['Equipamento', `<select class="select p-w-full">${EQ.map(e => `<option>${e[0]}</option>`).join('')}</select>`], ['Frequência', '<select class="select p-w-full"><option>Diária</option><option>Semanal</option><option>Quinzenal</option><option selected>Mensal</option><option>Trimestral</option><option>Semestral</option><option>Anual</option></select>'], ['Empresa especializada', '<input class="input p-w-full">', 1]], 'Preventiva criada'));
      on(host, 'mNovaL', () => form('Nova licença / alvará', [['Nome do documento *', '<input class="input p-w-full">', 1], ['Data de emissão', '<input type="date" class="input p-w-full">'], ['Data de vencimento *', '<input type="date" class="input p-w-full">']], 'Licença adicionada!'));
    }
    App.page('manutencao', { tabs: TABS, render, mount });
  })();

  /* ═════════════════ INVENTÁRIO ═════════════════ */
  (() => {
    const TABS = [{ id: 'ativos', label: 'Ativos', icon: 'box' }, { id: 'contagem', label: 'Contagem', icon: 'clipboard-list' }, { id: 'historico', label: 'Histórico', icon: 'history' }];
    const IT = [['Formas de pizza grandes', 'Utensílios', 'Cozinha', 40, 38, 'Bom estado'], ['Formas de pizza pequenas', 'Utensílios', 'Cozinha', 25, 25, 'Bom estado'], ['Cortadores de pizza', 'Utensílios', 'Cozinha', 6, 5, 'Bom estado'], ['Abre Pizza', 'Utensílios', 'Cozinha', 4, 4, 'Ruim'], ['Aventais', 'Uniformes', 'Vestiário', 12, 10, 'Bom estado'], ['Luvas de proteção', 'EPI', 'Cozinha', 8, 8, 'Bom estado'], ['Cabos USB / carregadores', 'Eletrônicos', 'Caixa', 5, 3, 'Bom estado'], ['Extintores (verificados)', 'Segurança', 'Geral', 4, 4, 'Bom estado']];
    const v = { local: '', cont: null, k: 0 };
    function ativos() {
      const l = IT.filter(i => !v.local || i[2] === v.local);
      return `<div class="p-row"><select class="select select-sm" style="width:auto" id="iLocal"><option value="">Todos os locais</option>${[...new Set(IT.map(i => i[2]))].map(x => `<option ${v.local === x ? 'selected' : ''}>${x}</option>`).join('')}</select><span class="p-grow"></span><button class="btn btn-sm btn-primary" id="iNovo">${ic('plus', 14)} Novo item</button></div>
        <div class="card p-card"><table class="table"><thead><tr><th>Item</th><th>Categoria</th><th>Local</th><th class="p-right">Esperado</th><th class="p-right">Última contagem</th><th>Estado</th><th></th></tr></thead>
        <tbody>${l.map(([n, c, lo, e, ct, s]) => `<tr><td class="p-b">${n}</td><td class="p-sm">${c}</td><td><span class="badge badge-ghost badge-sm">${lo}</span></td><td class="p-right p-num">${e}</td><td class="p-right p-num ${ct < e ? 'p-text-error p-b' : ''}">${ct}${ct < e ? ` <span class="p-xs">(${ct - e})</span>` : ''}</td><td><span class="badge badge-sm badge-soft ${s === 'Ruim' ? 'badge-warning' : 'badge-success'}">${s}</span></td><td>${ct < e ? `<button class="btn btn-xs" data-baixa="${n}">Dar destino</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    }
    function contagem() {
      if (v.cont === 'guiado') {
        const i = IT[v.k];
        if (!i) return `<div class="card p-card">${UI.empty('check-circle', 'Contagem concluída!', 'Divergências vão para o histórico.')}<div class="p-center" style="padding-bottom:20px"><button class="btn btn-primary" id="iFim">Ver inventário</button></div></div>`;
        return `<div class="card p-card" style="max-width:560px;justify-self:center;width:100%"><div class="card-body" style="gap:14px">
          <div class="p-row p-between"><span class="p-caps">Modo guiado</span><span class="badge">${v.k + 1} de ${IT.length}</span></div><progress class="progress progress-primary" value="${v.k}" max="${IT.length}"></progress>
          <h2 style="font-size:24px;font-weight:800">${i[0]}</h2><span class="p-sm p-muted">${i[2]} · esperado ${i[3]}</span>
          <div class="join p-w-full"><button class="btn btn-lg join-item" id="iMenos">−</button><input class="input input-lg join-item p-grow p-center p-num" id="iQ" value="${i[4]}"><button class="btn btn-lg join-item" id="iMais">+</button></div>
          <div class="p-row">${['Bom estado', 'Ruim', 'Não está'].map(s => `<label class="p-row nowrap p-sm"><input type="radio" name="est" class="radio radio-sm" ${i[5] === s ? 'checked' : ''}>${s}</label>`).join('')}</div>
          <div class="p-grid p-g2"><button class="btn btn-lg" id="iPular">Pular</button><button class="btn btn-lg btn-primary" id="iProx">Próximo →</button></div>
          <button class="btn btn-ghost btn-sm p-text-error" id="iCancelar">Cancelar contagem</button></div></div>`;
      }
      if (v.cont === 'lista') return `<div class="card p-card"><div class="card-body"><div class="p-row p-between"><h3 class="p-card-title">Modo lista</h3><button class="btn btn-sm btn-ghost p-text-error" id="iCancelar">Cancelar contagem</button></div>
        <table class="table table-sm"><thead><tr><th>Item</th><th>Local</th><th class="p-right">Sistema</th><th style="width:120px">Contado</th></tr></thead><tbody>${IT.map(i => `<tr><td>${i[0]}</td><td class="p-sm p-muted">${i[2]}</td><td class="p-right p-num">${i[3]}</td><td><input type="number" class="input input-sm" value="${i[4]}"></td></tr>`).join('')}</tbody></table>
        <button class="btn btn-primary" id="iFim" style="justify-self:end">Concluir contagem</button></div></div>`;
      return `<div class="p-col" style="max-width:720px"><p class="p-sm p-muted">Contagem mensal dos ativos. Última contagem: 30/09/2026 por Yuri Pappas.</p>
        <fieldset class="fieldset"><legend class="fieldset-legend">Filtrar por local (opcional)</legend><select class="select" style="width:260px"><option>Todos os locais</option>${[...new Set(IT.map(i => i[2]))].map(x => `<option>${x}</option>`).join('')}</select></fieldset>
        <div class="p-grid p-g2">${[['guiado', 'play', 'Modo Guiado', 'Item por item, passo a passo.', 'Iniciar Contagem Guiada →'], ['lista', 'list', 'Modo Lista', 'Todos os itens de uma vez.', 'Iniciar Contagem em Lista →']].map(([id, icn, t, d, b]) => `<div class="card p-card"><div class="card-body">${ic(icn, 26)}<b class="p-lg">${t}</b><span class="p-sm p-muted">${d}</span><button class="btn btn-primary" data-modo="${id}">${b}</button></div></div>`).join('')}</div></div>`;
    }
    function historico() {
      return `<div class="card p-card"><table class="table"><thead><tr><th>Mês</th><th>Responsável</th><th class="p-right">Itens</th><th class="p-right">Divergências</th><th>Modo</th></tr></thead>
        <tbody>${[['Setembro/2026', 'Yuri Pappas', 34, 3, 'Guiado'], ['Agosto/2026', 'Ana Ferreira', 34, 1, 'Lista'], ['Julho/2026', 'Yuri Pappas', 32, 5, 'Guiado']].map(([m, r, n, d, mo]) => `<tr class="p-clickable"><td class="p-b">${m}</td><td>${r}</td><td class="p-right p-num">${n}</td><td class="p-right">${d ? `<span class="badge badge-sm badge-warning">${d}</span>` : '0'}</td><td><span class="badge badge-ghost badge-sm">${mo}</span></td></tr>`).join('')}</tbody></table></div>`;
    }
    function render(tab) {
      const body = { contagem, historico }[tab] || ativos;
      return `${UI.head('Inventário', 'Ativos · Utensílios · Contagem mensal')}${UI.tabs('inventario', TABS, tab)}${body()}`;
    }
    function mount(_t, host) {
      on(host, 'iLocal', e => { v.local = e.target.value; App.go(); }, 'onchange');
      on(host, 'iNovo', () => form('Novo item', [['Nome *', '<input class="input p-w-full">', 1], ['Categoria', '<select class="select p-w-full"><option>Utensílios</option><option>EPI</option><option>Uniformes</option><option>Eletrônicos</option><option>Outros</option></select>'], ['Local', '<select class="select p-w-full"><option>Cozinha</option><option>Caixa</option><option>Vestiário</option></select>'], ['Quantidade', '<input type="number" class="input p-w-full" value="1">']], 'Item adicionado!'));
      host.querySelectorAll('[data-baixa]').forEach(b => b.onclick = () => form('Destino do item · ' + b.dataset.baixa, [['Destino do item *', '<select class="select p-w-full"><option value="">Selecione o destino…</option><option>Descartado / Lixo</option><option>Roubado / Perdido</option><option>Doado</option><option>Vendido</option><option>Transferido para outra unidade</option></select>', 1], ['Observação (opcional)', '<textarea class="textarea p-w-full"></textarea>', 1]], 'Destino registrado'));
      host.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { v.cont = b.dataset.modo; v.k = 0; App.go(); });
      on(host, 'iMenos', () => { const q = host.querySelector('#iQ'); q.value = Math.max(0, +q.value - 1); });
      on(host, 'iMais', () => { const q = host.querySelector('#iQ'); q.value = +q.value + 1; });
      on(host, 'iProx', () => { IT[v.k][4] = +host.querySelector('#iQ').value; v.k++; App.go(); });
      on(host, 'iPular', () => { v.k++; App.go(); });
      on(host, 'iCancelar', () => { v.cont = null; App.toast('Contagem cancelada — os dados foram descartados', 'warning'); App.go(); });
      on(host, 'iFim', () => { v.cont = null; App.toast('Contagem salva'); location.hash = 'inventario/ativos'; });
    }
    App.page('inventario', { tabs: TABS, render, mount });
  })();
})();
