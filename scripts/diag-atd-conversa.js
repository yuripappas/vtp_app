/**
 * Diagnóstico completo do fluxo "Iniciar Conversa" do Omnichannel.
 * Cole no console do browser (F12) enquanto o app estiver aberto.
 *
 * Uso: diagAtdConversa('5582993418410', 'Yuri Teste')
 */
window.diagAtdConversa = async function(telefone = '5582993418410', nome = 'Diagnóstico') {
  const PASS = '✅';
  const FAIL = '❌';
  const INFO = 'ℹ️ ';
  const linha = () => console.log('─'.repeat(60));

  console.group('%c[ATD DIAGNÓSTICO] Fluxo Iniciar Conversa', 'font-weight:bold;color:#6B21D4');
  linha();
  console.log(`${INFO} Telefone: ${telefone} | Nome: ${nome}`);
  linha();

  // ── Passo 0: Verificar cliente Supabase ──────────────────────────
  console.group('Passo 0 · Cliente Supabase');
  let sb;
  try {
    sb = typeof vtpSb === 'function' ? vtpSb() : window._vtpSb;
    if (!sb) throw new Error('vtpSb() retornou null/undefined');
    console.log(`${PASS} Cliente obtido`);

    const { data: { session } } = await sb.auth.getSession();
    if (session) {
      console.log(`${PASS} Sessão Supabase Auth ativa — user: ${session.user?.email}`);
    } else {
      console.warn(`${INFO} Sem sessão Auth — operando como anon (esperado no sistema legado)`);
    }
  } catch (e) {
    console.error(`${FAIL} Erro ao obter cliente:`, e);
    console.groupEnd(); console.groupEnd(); return;
  }
  console.groupEnd();

  // ── Passo 1: Verificar RLS / SELECT em atd_contatos ─────────────
  console.group('Passo 1 · SELECT atd_contatos (teste RLS)');
  try {
    const { data, error } = await sb.from('atd_contatos').select('id').limit(1);
    if (error) throw error;
    console.log(`${PASS} SELECT ok — ${data?.length ?? 0} linha(s) retornada(s)`);
  } catch (e) {
    console.error(`${FAIL} SELECT atd_contatos falhou:`, e);
  }
  console.groupEnd();

  // ── Passo 2: Upsert contato ──────────────────────────────────────
  console.group('Passo 2 · UPSERT atd_contatos');
  let contato;
  try {
    const { data, error } = await sb
      .from('atd_contatos')
      .upsert({ telefone, nome, canal_origem: 'whatsapp' }, { onConflict: 'telefone' })
      .select('id')
      .single();
    if (error) throw error;
    if (!data) throw new Error('upsert retornou data=null (sem erro — possível RLS no SELECT pós-upsert)');
    contato = data;
    console.log(`${PASS} Contato upserted — id: ${contato.id}`);
  } catch (e) {
    console.error(`${FAIL} UPSERT atd_contatos falhou:`, e);
    // Tenta buscar o contato que pode já existir
    const { data: existe } = await sb.from('atd_contatos').select('id').eq('telefone', telefone).single();
    if (existe) {
      console.warn(`${INFO} Contato existe no banco mas upsert não retornou — provável RLS no SELECT`);
      contato = existe;
    } else {
      console.groupEnd(); console.groupEnd(); return;
    }
  }
  console.groupEnd();

  // ── Passo 3: Buscar canal whatsapp ───────────────────────────────
  console.group('Passo 3 · SELECT atd_canais (whatsapp ativo)');
  let canal = null;
  try {
    const { data, error } = await sb.from('atd_canais').select('id, tipo, nome').eq('tipo', 'whatsapp').eq('ativo', true).limit(1).maybeSingle();
    if (error) throw error;
    canal = data;
    if (canal) {
      console.log(`${PASS} Canal encontrado — id: ${canal.id} | nome: ${canal.nome}`);
    } else {
      console.warn(`${INFO} Nenhum canal whatsapp ativo encontrado — canal_id será null`);
    }
  } catch (e) {
    console.error(`${FAIL} SELECT atd_canais falhou:`, e);
  }
  console.groupEnd();

  // ── Passo 4: Checar conversa aberta existente ────────────────────
  console.group('Passo 4 · SELECT atd_conversas (conversa aberta)');
  let conversaExistente = null;
  try {
    const { data, error } = await sb
      .from('atd_conversas')
      .select('id, status')
      .eq('contato_id', contato.id)
      .eq('canal_tipo', 'whatsapp')
      .eq('status', 'aberta')
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    conversaExistente = data;
    if (conversaExistente) {
      console.log(`${PASS} Conversa aberta existente — id: ${conversaExistente.id}`);
    } else {
      console.log(`${INFO} Nenhuma conversa aberta — será criada uma nova`);
    }
  } catch (e) {
    console.error(`${FAIL} SELECT atd_conversas falhou:`, e);
  }
  console.groupEnd();

  // ── Passo 5: INSERT nova conversa ───────────────────────────────
  if (!conversaExistente) {
    console.group('Passo 5 · INSERT atd_conversas');
    const novaRow = {
      contato_id: contato.id,
      canal_id:   canal?.id ?? null,
      canal_tipo: 'whatsapp',
      status:     'aberta',
      pedido_data: { display_id: null, status: null, total: null, order_type: null, delivery_address: null },
    };
    console.log(`${INFO} Payload:`, JSON.stringify(novaRow));

    try {
      const { data, error } = await sb
        .from('atd_conversas')
        .insert(novaRow)
        .select('id')
        .single();
      if (error) throw error;
      if (!data) throw new Error('insert retornou data=null sem erro (provável RLS no SELECT pós-insert)');
      console.log(`${PASS} Conversa criada — id: ${data.id}`);

      // Limpa a conversa de diagnóstico
      await sb.from('atd_conversas').delete().eq('id', data.id);
      console.log(`${INFO} Conversa de diagnóstico removida`);
    } catch (e) {
      console.error(`${FAIL} INSERT atd_conversas falhou:`, e);
      console.error(`${INFO} Código:`, e?.code, '| Detalhe:', e?.details, '| Hint:', e?.hint);

      // Teste alternativo: insert sem .select() pra isolar o problema
      console.log(`${INFO} Tentando INSERT sem .select() para isolar o problema...`);
      const { error: err2 } = await sb.from('atd_conversas').insert(novaRow);
      if (err2) {
        console.error(`${FAIL} INSERT sem select também falhou:`, err2);
      } else {
        console.warn(`${INFO} INSERT sem select funcionou — o problema é no .select('id').single() pós-insert`);
        console.warn(`${INFO} Causa provável: RLS na tabela bloqueia SELECT após INSERT (anon consegue inserir mas não ler)`);
        // Limpa
        const { data: criado } = await sb.from('atd_conversas').select('id').eq('contato_id', contato.id).eq('status', 'aberta').single();
        if (criado) await sb.from('atd_conversas').delete().eq('id', criado.id);
      }
    }
    console.groupEnd();
  } else {
    console.log(`${INFO} Passo 5 pulado — conversa já existe`);
  }

  // ── Sumário ──────────────────────────────────────────────────────
  linha();
  console.log('%c[ATD DIAGNÓSTICO] Fim. Veja os ❌ acima para identificar onde falha.', 'font-weight:bold;color:#6B21D4');
  console.groupEnd();
};

console.log('%c[ATD DIAGNÓSTICO] Carregado. Execute: diagAtdConversa()', 'color:#6B21D4');
