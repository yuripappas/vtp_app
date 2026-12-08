/* ============================================================
   Supabase simulado (em memória) para o protótipo.
   Implementa o subconjunto do supabase-js que os módulos reais usam:
   from().select/insert/update/upsert/delete, filtros eq/neq/in/is/not/
   gt/gte/lt/lte/or, order, range, limit, single, maybeSingle, junção
   "alias:tabela!inner(...)" (chave alias_id), rpc, functions.invoke, channel.
   Cada mock de módulo registra suas tabelas em SBMock.tabelas e suas
   RPCs em SBMock.rpcs. Recarregar a página volta ao estado inicial.
   ============================================================ */
(() => {
  const tabelas = {};
  const rpcs = {};
  const funcoes = {};
  const padroes = {};   // valores default de cada tabela (como o DEFAULT do Postgres)
  let seq = 0;
  const novoId = () => 'id-' + (++seq) + '-' + Math.random().toString(36).slice(2, 6);
  const clonar = v => JSON.parse(JSON.stringify(v ?? null));
  const caminho = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  const atraso = v => new Promise(r => setTimeout(() => r(v), 60));   // simula a rede

  // "contagem:est_contagens!inner(id, local_id)" → [{ alias:'contagem', tabela:'est_contagens', inner:true }]
  function juncoes(sel) {
    const out = [];
    const re = /(\w+):(\w+)(!inner)?\(/g;
    let m;
    while ((m = re.exec(sel || ''))) out.push({ alias: m[1], tabela: m[2], inner: !!m[3] });
    return out;
  }

  function consulta(nome) {
    const filtros = [];
    let op = 'select', carga = null, sel = '*', ordem = [], ini = 0, fim = Infinity, lim = Infinity, um = null, retorna = false, opcoesUpsert = {};
    const q = {
      select(s = '*') { if (op === 'select') sel = s; else retorna = true; return q; },
      insert(v) { op = 'insert'; carga = v; return q; },
      update(v) { op = 'update'; carga = v; return q; },
      upsert(v, o = {}) { op = 'upsert'; carga = v; opcoesUpsert = o; return q; },
      delete() { op = 'delete'; return q; },
      eq(c, v) { filtros.push(x => caminho(x, c) === v || String(caminho(x, c)) === String(v)); return q; },
      neq(c, v) { filtros.push(x => caminho(x, c) !== v); return q; },
      in(c, vs) { const s = new Set(vs.map(String)); filtros.push(x => s.has(String(caminho(x, c)))); return q; },
      is(c, v) { filtros.push(x => (caminho(x, c) ?? null) === v); return q; },
      not(c, o, v) { filtros.push(x => o === 'is' ? (caminho(x, c) ?? null) !== v : caminho(x, c) !== v); return q; },
      gt(c, v) { filtros.push(x => cmp(caminho(x, c), v) > 0); return q; },
      gte(c, v) { filtros.push(x => cmp(caminho(x, c), v) >= 0); return q; },
      lt(c, v) { filtros.push(x => cmp(caminho(x, c), v) < 0); return q; },
      lte(c, v) { filtros.push(x => cmp(caminho(x, c), v) <= 0); return q; },
      or() { return q; },   // usado só para janelas de data: o mock devolve tudo
      order(c, o = {}) { ordem.push([c, o.ascending !== false]); return q; },
      range(a, b) { ini = a; fim = b + 1; return q; },
      limit(n) { lim = n; return q; },
      single() { um = 'single'; return q; },
      maybeSingle() { um = 'maybe'; return q; },
      then(ok, err) { return atraso(executar()).then(ok, err); },
    };
    function cmp(a, b) {
      if (a == null) return -1;
      const da = Date.parse(a), db = Date.parse(b);
      if (typeof a === 'string' && !isNaN(da) && !isNaN(db) && /\d{4}-\d{2}/.test(a)) return da - db;
      return a > b ? 1 : a < b ? -1 : 0;
    }
    function linhasFiltradas(lista) {
      const js = juncoes(sel);
      let rows = lista.map(r => {
        const x = { ...r };
        for (const j of js) x[j.alias] = (tabelas[j.tabela] || []).find(o => String(o.id) === String(r[j.alias + '_id'])) || null;
        return x;
      });
      for (const j of js) if (j.inner) rows = rows.filter(x => x[j.alias]);
      return rows.filter(x => filtros.every(f => f(x)));
    }
    function executar() {
      const lista = tabelas[nome] || (tabelas[nome] = []);
      let data;
      if (op === 'insert') {
        const arr = (Array.isArray(carga) ? carga : [carga]).map(r => ({ id: novoId(), created_at: new Date().toISOString(), ...clonar(padroes[nome] || {}), ...clonar(r) }));
        lista.push(...arr);
        data = arr;
      } else if (op === 'upsert') {
        const chave = (opcoesUpsert.onConflict || 'id').split(',')[0];
        data = (Array.isArray(carga) ? carga : [carga]).map(r => {
          const atual = r[chave] != null && lista.find(o => String(o[chave]) === String(r[chave]));
          if (atual) return Object.assign(atual, clonar(r));
          const novo = { id: novoId(), ...clonar(r) }; lista.push(novo); return novo;
        });
      } else if (op === 'update') {
        const ids = new Set(linhasFiltradas(lista).map(x => x.id));
        data = lista.filter(o => ids.has(o.id)).map(o => Object.assign(o, clonar(carga)));
      } else if (op === 'delete') {
        const ids = new Set(linhasFiltradas(lista).map(x => x.id));
        data = lista.filter(o => ids.has(o.id));
        tabelas[nome] = lista.filter(o => !ids.has(o.id));
      } else {
        data = linhasFiltradas(lista);
        for (const [c, asc] of ordem.slice().reverse()) data.sort((a, b) => (asc ? 1 : -1) * cmp(caminho(a, c), caminho(b, c)));
        data = data.slice(ini, fim).slice(0, lim);
      }
      data = clonar(data);
      if (op !== 'select' && !retorna && !um) return { data: null, error: null };
      if (um === 'single') return data.length ? { data: data[0], error: null } : { data: null, error: { message: 'Nenhuma linha encontrada' } };
      if (um === 'maybe') return { data: data[0] || null, error: null };
      return { data, error: null };
    }
    return q;
  }

  const cliente = {
    from: consulta,
    rpc: (nome, args) => atraso(rpcs[nome] ? { data: rpcs[nome](args || {}), error: null } : { data: null, error: { message: 'RPC simulada inexistente: ' + nome } }),
    functions: { invoke: (nome, opts = {}) => atraso({ data: funcoes[nome] ? funcoes[nome](opts.body || {}) : { ok: true }, error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
  window.SBMock = { tabelas, rpcs, funcoes, padroes, novoId };
  window.supabase = { createClient: () => cliente };
  window._vtpSb = cliente;
  window.VTP_SUPABASE_URL = 'mock'; window.VTP_SUPABASE_KEY = 'mock';
})();
