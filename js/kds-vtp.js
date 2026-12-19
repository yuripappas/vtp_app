/**
 * VTP Compras — Vai Ter Pizza!
 * kds-vtp.js — VTP, o cérebro da operação, no KDS Pedido
 *
 * Fica de olho nos pedidos do turno e avisa o que precisa ser feito:
 * chamar o motoboy quando a última pizza vai para o forno, pedido pronto
 * parado, pedido que pode atrasar, gargalo na cozinha (com o
 * prazo sugerido por canal) e montagem mais lenta que o normal.
 *
 * Tudo é calculado aqui, com os dados que o KDS já carrega (sem IA, sem custo).
 * O card só aparece quando há aviso: entra por cima da coluna da direita e,
 * ao fechar, a coluna volta a mostrar o que estava. Aviso novo e urgente toca
 * um som curto e é falado em voz (voz do navegador, pt-BR). O sino do KDS
 * desliga tudo; o alto-falante do card desliga só a voz.
 */

const _vtp = {
  el: null, chip: null, aberto: false, iniciou: false,
  vistos: new Set(), resolvidos: new Set(), desde: {}, sinais: [], destaque: null,
  falando: false, fala: null, filaFala: [], ultimaFala: 0, raf: 0, T: 0, m: { amp: .06, spd: .5, hue: 268 }, pontos: null,
  htmlMsg: '', htmlCorpo: '',
};

const VTP_NIVEL = {
  alta: { rotulo: 'Ação agora', cls: 'alta' },
  media: { rotulo: 'Atenção', cls: 'media' },
};

function _vtpVozLigada() { return _kdsLs('vtp_vtp_voz') !== false; }

// ── Sinais: o que o VTP enxerga na operação ─────────────────────

function _vtpSinais() {
  const op = _kds.op;
  if (!op) return [];
  const cfg = op.cfg;
  const out = [];
  for (const o of _kds.turnoPed || []) {
    const { cw, st } = o;
    if (!cw || cw.interno) continue;
    const ref = o.ped ? o.ped.id : 'cw-' + cw.id;
    const num = _kdsEsc(cw.display_id);
    const ts = cw.status_timestamps || {};

    // Última pizza montada: enquanto passa no forno o motoboy já pode vir.
    // Fica até sair para entrega; pronto além da meta, vale o aviso de baixo.
    const vivas = (o.pizzas || []).filter(z => z.status !== 'cancelada');
    const daLoja = !cw.delivered_by || cw.delivered_by === 'merchant';   // entrega do iFood/99 já vem com motoboy deles
    const esperou = st === 'pronto' && ts.ready && Math.round(_kdsSeg(ts.ready) / 60) >= cfg.metaEspera;
    if (cw.order_type === 'delivery' && daLoja && ['finalizacao', 'pronto'].includes(st) && !esperou
        && vivas.length && vivas.every(z => z.montagem_fim_em)) {
      const t = Math.max(...vivas.map(z => new Date(z.montagem_fim_em).getTime()));
      const pr = st === 'finalizacao' && o.prev?.prontoEm;
      out.push({
        key: 'moto:' + cw.id, n: 'alta', peso: 290 + (Date.now() - t) / 60e3, desde: t, ref, moto: cw.display_id, ok: 'Já chamei',
        titulo: `Chame o motoboy do #${num}`,
        texto: st === 'pronto' ? 'O pedido já está pronto. Chame o motoboy agora.'
          : `${vivas.length > 1 ? `As ${vivas.length} pizzas já foram` : 'A pizza já foi'} para o forno${pr ? `, pronto por volta das ${_kdsHora(pr)}` : ''}. Chame agora para ele chegar na hora.`,
        fala: `Pedido ${cw.display_id} no forno. Pode chamar o motoboy.`,
      });
    }

    // Pronto e parado esperando o motoboy
    if (st === 'pronto' && cw.order_type === 'delivery' && ts.ready) {
      const min = Math.round(_kdsSeg(ts.ready) / 60);
      if (min >= cfg.metaEspera) out.push({
        key: 'pronto:' + cw.id, n: 'alta', peso: 300 + min, desde: new Date(ts.ready).getTime(), ref,
        titulo: `Pedido #${num} pronto`,
        texto: `Está pronto há ${min} min esperando o motoboy. Chame a entrega.`,
        fala: `Pedido ${cw.display_id} pronto há ${min} minutos. Chame o motoboy.`,
      });
    }

    // Vai passar do fim da janela prometida
    const prev = o.prev || {};
    if (prev.risco && prev.previsto && prev.prometido) {
      const atr = Math.max(1, Math.round((prev.previsto - prev.prometido) / 60e3));
      out.push({
        key: 'risco:' + cw.id, n: 'alta', peso: 200 + atr, ref, wa: _kdsLinkAviso(cw, prev),
        titulo: `#${num} pode atrasar`,
        texto: `Previsão ${_kdsHora(prev.previsto)} e o prazo vai até ${_kdsHora(prev.prometido)}, cerca de ${atr} min depois. Antecipe com o cliente.`,
        fala: `Pedido ${cw.display_id} pode atrasar ${atr} minutos. Avise o cliente.`,
      });
    }

    // Montagem bem acima do normal de agora
    const montando = (o.pizzas || []).filter(z => z.status === 'em_preparo' && z.iniciado_em && !z.montagem_fim_em);
    if (montando.length) {
      const seg = Math.max(...montando.map(z => _kdsSeg(z.iniciado_em)));
      const normal = Math.max(op.mont ?? 0, cfg.metaMontagem * 60);
      if (seg > normal * 1.8 && seg > normal + 120) out.push({
        key: 'mont:' + cw.id, n: 'media', peso: 100 + seg / 60, ref,
        titulo: `Montagem lenta no #${num}`,
        texto: `Está há ${Math.round(seg / 60)} min na montagem; o normal agora é ${Math.max(1, Math.round(normal / 60))} min. Confira o que está acontecendo.`,
        fala: `Montagem do pedido ${cw.display_id} está demorando. Confira o que está acontecendo.`,
      });
    }
  }

  // Ritmo ao vivo: pedidos que, na fila de agora, vão ficar prontos depois do preparo do app
  const r = op.ritmo;
  const tarde = (_kds.turnoPed || []).filter(o => !o.cw?.interno && o.prev?.riscoPronto);
  if (r?.montadores && tarde.length) {
    const ult = tarde.reduce((a, o) => o.prev.prontoEm > a.prev.prontoEm ? o : a);
    const fura = Math.max(1, Math.round((ult.prev.prontoEm - ult.prev.prazoPronto) / 60e3));
    const novo = Math.ceil((cfg.metaPreparo + fura) / 5) * 5;
    const mMin = (r.tMont.grande / 60).toFixed(1).replace('.0', '').replace('.', ',');
    const quem = r.montadores === 1 ? '1 montador' : `${r.montadores} montadores`;
    out.push({
      key: 'ritmo', n: 'alta', peso: 260 + tarde.length,
      titulo: tarde.length === 1 ? '1 pedido vai passar do preparo' : `${tarde.length} pedidos vão passar do preparo`,
      texto: `No ritmo de hoje (${quem}, ${mMin} min por pizza grande${r.fonte === 'meta' ? ', pela meta' : ''}), o #${_kdsEsc(ult.cw.display_id)} fica pronto às ${_kdsHora(ult.prev.prontoEm)}, ${fura} min depois dos ${cfg.metaPreparo} min de preparo. Chame mais um na montagem ou suba o preparo no app para ${novo} min.`,
      fala: `${tarde.length === 1 ? 'Um pedido vai passar' : tarde.length + ' pedidos vão passar'} do tempo de preparo. Chame mais um na montagem ou suba o preparo para ${novo} minutos.`,
    });
  }

  // Cozinha: gargalo na fila e prazo dos canais abaixo do tempo real
  const sug = KDS_CANAIS.filter(([id]) => op.prazos?.[id]?.sugestao).map(([id, nome]) => `${nome} para ${op.prazos[id].sugestao} min`);
  if (op.gargalo) {
    const f = Math.round(op.filaAgora / 60);
    out.push({
      key: 'gargalo', n: 'alta', peso: 250,
      titulo: 'Gargalo na cozinha',
      texto: (f ? `Tem pedido esperando ${f} min para começar (meta ${cfg.metaFila}). ` : 'A fila está crescendo. ')
        + (sug.length ? `Ajuste o prazo: ${sug.join(', ')}.` : 'Considere subir o prazo dos canais até normalizar.'),
      fala: 'Gargalo na cozinha.' + (sug.length ? ' Ajuste o prazo dos canais.' : ''),
    });
  } else if (sug.length) {
    out.push({
      key: 'prazo', n: 'media', peso: 90,
      titulo: 'Prazo dos canais curto',
      texto: `O tempo real de entrega está acima do prazo configurado. Sugestão: ${sug.join(', ')}.`,
      fala: 'O prazo dos canais está curto para o tempo real de entrega.',
    });
  }
  return out.sort((a, b) => (a.n === b.n ? 0 : a.n === 'alta' ? -1 : 1) || b.peso - a.peso);
}

// ── Ciclo: chamado depois de cada desenho do KDS ───────────────

function _vtpAtualizar() {
  if (_kds.tela !== 'pedido' || !_kds.carregou || !_kdsLargo()) { _vtpParar(); return; }
  const sinais = _vtpSinais();
  const ativos = new Set(sinais.map(s => s.key));
  // sinal resolvido sai da memória: se voltar depois, conta como novo
  for (const k of [..._vtp.vistos]) if (!ativos.has(k)) _vtp.vistos.delete(k);
  for (const k of [..._vtp.resolvidos]) if (!ativos.has(k)) _vtp.resolvidos.delete(k);
  for (const k of Object.keys(_vtp.desde)) if (!ativos.has(k)) delete _vtp.desde[k];
  sinais.forEach(s => { if (!_vtp.desde[s.key]) _vtp.desde[s.key] = s.desde || Date.now(); });

  const novos = sinais.filter(s => !_vtp.vistos.has(s.key));
  novos.forEach(s => _vtp.vistos.add(s.key));
  _vtp.sinais = sinais.filter(s => !_vtp.resolvidos.has(s.key));

  if (!_vtpMontar()) return;
  if (!_vtp.sinais.length) { _vtp.aberto = false; _vtpMostrar(); return; }

  if (novos.length && _vtp.iniciou) {
    _vtp.destaque = novos[0].key;
    if (!_vtp.aberto) _vtpAbrir(true);
    _vtpAvisar(novos);
  } else if (!_vtp.iniciou) {
    _vtp.aberto = true;              // ao entrar na tela já mostra o que tem, sem som
    _vtpAnimarUmaVez(_vtp.el, 'vtp-chegando', 400);
  }
  _vtp.iniciou = true;
  if (!_vtp.sinais.some(s => s.key === _vtp.destaque)) _vtp.destaque = _vtp.sinais[0].key;
  _vtpPreencher();
  _vtpMostrar();
}

// O desenho do KDS recria as colunas: o card é o mesmo elemento, só volta para o lugar
function _vtpMontar() {
  const sec = document.querySelector('#kdsPcols .kds-pcol-det');
  const painel = document.getElementById('kdsPedPainel');
  if (!sec || !painel) return false;
  if (!_vtp.el) _vtpCriar();
  sec.classList.add('vtp-host');
  if (_vtp.el.parentNode !== sec) sec.appendChild(_vtp.el);
  if (_vtp.chip.parentNode !== sec) sec.appendChild(_vtp.chip);
  _vtp.el.style.top = painel.offsetTop + 'px';
  return true;
}

function _vtpCriar() {
  const el = document.createElement('section');
  el.className = 'vtp-card';
  el.setAttribute('aria-label', 'VTP, assistente da operação');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <div class="vtp-top">
      <span class="vtp-vivo"></span><span class="vtp-tit">VTP está de olho</span>
      <button class="vtp-ico vtp-voz" onclick="_vtpAlternarVoz()"></button>
      <button class="vtp-ico" onclick="_vtpFechar()" aria-label="Fechar o VTP" title="Fechar">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="vtp-orb"><canvas aria-hidden="true"></canvas><div class="vtp-orb-msg"></div></div>
    <div class="vtp-corpo"></div>`;
  const chip = document.createElement('button');
  chip.className = 'vtp-chip';
  chip.onclick = () => _vtpAbrir(false);
  _vtp.el = el; _vtp.chip = chip;
  _vtpBotaoVoz();
}

// Animação de entrada uma vez só: o redesenho do KDS recoloca o card e não pode repeti-la
function _vtpAnimarUmaVez(el, cls, ms) {
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout(el._vtpT); el._vtpT = setTimeout(() => el.classList.remove(cls), ms);
}

function _vtpBotaoVoz() {
  const b = _vtp.el?.querySelector('.vtp-voz');
  if (!b) return;
  const on = _vtpVozLigada();
  b.title = on ? 'Voz ligada' : 'Voz desligada';
  b.setAttribute('aria-label', on ? 'Desligar a voz do VTP' : 'Ligar a voz do VTP');
  b.classList.toggle('off', !on);
  b.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/>${on ? '<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>' : '<path d="m22 9-6 6M16 9l6 6"/>'}</svg>`;
}

function _vtpPreencher() {
  const s = _vtp.sinais.find(x => x.key === _vtp.destaque) || _vtp.sinais[0];
  const nv = VTP_NIVEL[s.n];
  const ha = min => min < 1 ? 'agora' : `há ${min} min`;
  const msg = `
    <span class="vtp-nivel ${nv.cls}">${nv.rotulo}</span>
    <span class="vtp-msg-tit">${s.titulo}</span>
    <span class="vtp-msg-hora">${ha(Math.floor((Date.now() - _vtp.desde[s.key]) / 60e3))}</span>`;
  const acoes = [];
  if (s.wa) acoes.push(`<a class="vtp-btn vtp-btn-p" href="${_kdsEsc(s.wa)}" target="_blank" rel="noopener">${lc('message-circle', 16)} Avisar no WhatsApp</a>`);
  if (s.ok) acoes.push(`<button class="vtp-btn vtp-btn-p" onclick="_vtpResolvido('${_kdsEsc(s.key)}')">${_kdsEsc(s.ok)}</button>`);
  if (s.ref) acoes.push(`<button class="vtp-btn${s.wa || s.ok ? '' : ' vtp-btn-p'}" onclick="_vtpVerPedido('${_kdsEsc(s.ref)}')">Ver pedido</button>`);
  if (!s.ok) acoes.push(`<button class="vtp-btn vtp-btn-q" onclick="_vtpResolvido('${_kdsEsc(s.key)}')">Resolvido</button>`);
  const outros = _vtp.sinais.filter(x => x.key !== s.key);
  const corpo = `
    <p class="vtp-texto">${s.texto}</p>
    <div class="vtp-acoes">${acoes.join('')}</div>
    ${outros.length ? `<div class="vtp-outros"><span>Também agora</span>
      ${outros.map(x => `<button class="vtp-outro" onclick="_vtpDestacar('${_kdsEsc(x.key)}')"><i class="${VTP_NIVEL[x.n].cls}"></i><b>${x.titulo}</b><em>${ha(Math.floor((Date.now() - _vtp.desde[x.key]) / 60e3))}</em></button>`).join('')}
    </div>` : ''}`;
  if (msg !== _vtp.htmlMsg) {
    const box = _vtp.el.querySelector('.vtp-orb-msg');
    box.innerHTML = msg; _vtp.htmlMsg = msg;
    _vtpAnimarUmaVez(box, 'vtp-troca', 400);
  }
  if (corpo !== _vtp.htmlCorpo) {
    const box = _vtp.el.querySelector('.vtp-corpo');
    box.innerHTML = corpo; _vtp.htmlCorpo = corpo;
    if (_vtp.corpoDe !== s.key) { box.scrollTop = 0; _vtpAnimarUmaVez(box, 'vtp-troca', 600); }   // aviso novo em destaque começa do topo
  }
  _vtp.corpoDe = s.key;
}

function _vtpMostrar() {
  const n = _vtp.sinais.length;
  const ver = _vtp.aberto && n > 0;
  _vtp.el.hidden = !ver;
  _vtp.chip.hidden = ver || !n;
  if (n) {
    const alta = _vtp.sinais.some(s => s.n === 'alta');
    _vtp.chip.className = 'vtp-chip' + (alta ? ' alta' : '');
    _vtp.chip.innerHTML = `<i></i>VTP · ${n} aviso${n > 1 ? 's' : ''}`;
    _vtp.chip.setAttribute('aria-label', `Abrir o VTP: ${n} aviso${n > 1 ? 's' : ''}`);
  }
  if (ver) _vtpAnimar(); else _vtpPararAnim();
}

function _vtpAbrir(chegando) {
  _vtp.aberto = true;
  if (chegando) _vtpAnimarUmaVez(_vtp.el, 'vtp-chegando', 400);
  if (_vtp.sinais.length) _vtpPreencher();
  _vtpMostrar();
}
function _vtpFechar() {
  _vtpCalar();
  const el = _vtp.el, fim = () => { _vtp.aberto = false; _vtpMostrar(); };
  if (!el || el.hidden || !el.animate) return fim();
  const reduz = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // saída mais rápida que a entrada
  el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: reduz ? 'none' : 'translateX(12px)' }],
    { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }).finished.then(fim, fim);
}
function _vtpDestacar(key) { _vtp.destaque = key; _vtpPreencher(); }
function _vtpVerPedido(ref) { _vtpFechar(); _kdsAbrirPed(ref); }
function _vtpResolvido(key) {
  _vtp.resolvidos.add(key);   // só volta se o problema sumir e reaparecer
  _vtp.sinais = _vtp.sinais.filter(s => s.key !== key);
  if (!_vtp.sinais.length) { _vtpFechar(); return; }
  _vtp.destaque = _vtp.sinais[0].key;
  _vtpPreencher(); _vtpMostrar();
}
function _vtpParar() {
  _vtpPararAnim(); _vtpCalar();
  if (_vtp.el) _vtp.el.hidden = true;
  if (_vtp.chip) _vtp.chip.hidden = true;
}

// ── Som e voz ──────────────────────────────────────────────────
// Só aviso novo toca. Voz só para "Ação agora", uma de cada vez, com intervalo.

function _vtpAvisar(novos) {
  if (!_kdsSomLigado() || !_kdsAtivo()) return;
  // Motoboy: toque próprio e nunca se perde — se o VTP já está falando, espera a vez
  const moto = novos.filter(s => s.moto != null);
  _vtpSom(moto.length > 0);
  if (!_vtpVozLigada() || !window.speechSynthesis) return;
  if (moto.length) {
    const nums = moto.map(s => s.moto);
    const txt = nums.length === 1 ? moto[0].fala
      : `Pedidos ${nums.slice(0, -1).join(', ')} e ${nums[nums.length - 1]} no forno. Pode chamar os motoboys.`;
    if (_vtp.falando) _vtp.filaFala.push(txt); else setTimeout(() => _vtpFalar(txt), 1700);   // depois do toque do motoboy
  }
  const urg = novos.filter(s => s.n === 'alta' && s.moto == null);
  if (!urg.length || moto.length) return;
  if (Date.now() - _vtp.ultimaFala < 45e3 && _vtp.falando) return;
  const txt = urg[0].fala + (urg.length > 1 ? ` E mais ${urg.length - 1} aviso${urg.length > 2 ? 's' : ''}.` : '');
  setTimeout(() => _vtpFalar(txt), 700);
}

function _vtpSom(moto) {
  _kdsDestravarSom();
  if (!_kdsAudio) return;
  (moto ? [[784, 0], [784, .2], [1175, .4], [784, .8], [784, 1], [1175, 1.2]] : [[659, 0], [988, .18]])
    .forEach(([f, d]) => _kdsBip(f, d, moto ? .3 : .4));
}

function _vtpFalar(txt) {
  try {
    const s = window.speechSynthesis;
    s.cancel();
    const u = new SpeechSynthesisUtterance(txt);
    // Volume da voz já vai no máximo do navegador (1); fala um pouco mais
    // devagar para entender com barulho. Prefere a voz do Google, que é a mais clara.
    u.lang = 'pt-BR'; u.rate = 0.95; u.volume = 1; u.pitch = 1;
    const vozes = s.getVoices(), pt = x => (x.lang || '').toLowerCase().replace('_', '-');
    const v = vozes.find(x => pt(x).startsWith('pt-br') && /google/i.test(x.name))
      || vozes.find(x => pt(x).startsWith('pt-br')) || vozes.find(x => pt(x).startsWith('pt'));
    if (v) u.voice = v;
    const fim = () => {
      if (_vtp.fala !== u) return;   // fala cancelada por outra
      _vtp.fala = null; _vtp.falando = false; _vtpTitulo();
      if (_vtp.filaFala.length) _vtpFalar(_vtp.filaFala.shift());
    };
    _vtp.fala = u;
    u.onend = fim; u.onerror = fim;
    _vtp.falando = true; _vtp.ultimaFala = Date.now(); _vtpTitulo();
    s.speak(u);
  } catch (_) { _vtp.falando = false; }
}
function _vtpCalar() {
  _vtp.filaFala = []; _vtp.fala = null;
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (_) {}
  _vtp.falando = false; _vtpTitulo();
}
function _vtpTitulo() {
  const t = _vtp.el?.querySelector('.vtp-tit');
  if (t) t.textContent = _vtp.falando ? 'VTP está falando…' : 'VTP está de olho';
}
function _vtpAlternarVoz() {
  _kdsLs('vtp_vtp_voz', !_vtpVozLigada());
  if (!_vtpVozLigada()) _vtpCalar();
  _vtpBotaoVoz();
}

// ── A forma: pontos de luz que se moldam conforme a operação ─────

function _vtpPontos() {
  if (_vtp.pontos) return _vtp.pontos;
  // Malha: anéis de latitude com pontos, como um fio de luz enrolado numa esfera
  const P = [], aneis = 34;
  for (let i = 1; i < aneis; i++) {
    const th = Math.PI * i / aneis, y = Math.cos(th), r = Math.sin(th);
    const n = Math.max(8, Math.round(r * 72));
    for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2 + i * .37; P.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  }
  return (_vtp.pontos = P);
}

function _vtpAnimar() {
  if (_vtp.raf) return;
  const lento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = performance.now();
  const tick = now => {
    const cv = _vtp.el?.querySelector('canvas');
    if (!cv || !cv.isConnected || _vtp.el.hidden) { _vtp.raf = 0; return; }
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!document.hidden) {
      const alta = _vtp.sinais.some(s => s.n === 'alta');
      const alvo = _vtp.falando ? { amp: .16, spd: 1.3, hue: 278 } : alta ? { amp: .17, spd: 1, hue: 300 } : { amp: .11, spd: .7, hue: 285 };
      const m = _vtp.m;
      m.amp += (alvo.amp - m.amp) * .04; m.spd += (alvo.spd - m.spd) * .04; m.hue += (alvo.hue - m.hue) * .04;
      _vtp.T += dt * m.spd * (lento ? .12 : 1);
      _vtpDesenhar(cv);
    }
    _vtp.raf = requestAnimationFrame(tick);
  };
  _vtp.raf = requestAnimationFrame(tick);
}
function _vtpPararAnim() { if (_vtp.raf) cancelAnimationFrame(_vtp.raf); _vtp.raf = 0; }

function _vtpDesenhar(cv) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const escuro = document.documentElement.getAttribute('data-theme') === 'vtp-dark';
  const T = _vtp.T, m = _vtp.m, cx = w / 2, cy = h / 2;
  const respira = 1 + .025 * Math.sin(T * .7);
  const R = Math.min(w, h) * .34 * respira;
  const fala = _vtp.falando ? 1 : 0;

  // brilho de fundo: halo no escuro, névoa lilás no claro
  const bg = c.createRadialGradient(cx, cy, R * .2, cx, cy, R * 1.6);
  bg.addColorStop(0, escuro ? `hsla(${m.hue},85%,55%,.18)` : `hsla(${m.hue},80%,70%,.16)`);
  bg.addColorStop(1, `hsla(${m.hue},80%,60%,0)`);
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = escuro ? 'lighter' : 'source-over';

  const ry = T * .22, cr = Math.cos(ry), sr = Math.sin(ry), ct = Math.cos(.42), st = Math.sin(.42);
  for (const [x, y, z] of _vtpPontos()) {
    // ondas cruzando a superfície em direções diferentes: a forma se dobra, não só gira
    let n = .5 * Math.sin(3.1 * x + 1.7 * y + T * 1.1)
      + .35 * Math.sin(2.3 * y - 2.9 * z + T * .8)
      + .25 * Math.sin(4.7 * z + 3.3 * x - T * 1.4)
      + .12 * Math.sin(9 * x * y + T * 2.2);
    if (fala) n += .55 * Math.sin(11 * Math.acos(y) - T * 7);      // ondulação da voz, de polo a polo
    const k = 1 + m.amp * n;
    const x0 = x * k, y0 = y * k * (1 + .04 * Math.sin(T * .9)), z0 = z * k;
    const x1 = x0 * cr - z0 * sr, z1 = x0 * sr + z0 * cr;
    const y2 = y0 * ct - z1 * st, z2 = y0 * st + z1 * ct;
    const borda = 1 - Math.min(1, Math.abs(z2));                  // contorno brilha, centro translúcido
    const frente = z2 > 0 ? 1 : .55;
    const pr = 1 / (1 - z2 * .2);
    const a = (.06 + .8 * Math.pow(borda, 1.6)) * frente;
    const sz = .6 + borda * 1.2;
    const hue = m.hue + x1 * 38;
    c.fillStyle = escuro ? `hsla(${hue},92%,${62 + borda * 18}%,${a})` : `hsla(${hue},78%,${50 - borda * 10}%,${Math.min(1, a * 1.1)})`;
    c.fillRect(cx + x1 * R * pr - sz / 2, cy + y2 * R * pr - sz / 2, sz, sz);
  }
  c.globalCompositeOperation = 'source-over';
}
