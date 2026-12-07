/**
 * VTP — Print Agent
 *
 * Escuta a fila de impressão (tabela etiq_print_jobs no Supabase, via
 * Realtime) e manda cada ZPL pra uma Zebra ZD220 conectada via USB, usando
 * a fila "raw" do CUPS (já vem no macOS). Roda na máquina fisicamente
 * ligada à impressora — qualquer navegador em qualquer lugar grava o job
 * direto no Supabase; não depende de rede local nem de localhost.
 *
 * Uso:
 *   PRINTER_NAME="NomeDaFila" node agent.js
 *
 * Ver README.md para como criar a fila raw no macOS e descobrir o nome.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

// .env ao lado do agent.js (sem dependência extra): linhas CHAVE=valor.
// As variáveis já definidas no ambiente têm prioridade.
(function carregarEnv() {
  try {
    const txt = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const linha of txt.split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m || linha.trim().startsWith('#')) continue;
      const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  } catch (_) { /* sem .env: usa só o ambiente */ }
})();

const PRINTER_NAME = process.env.PRINTER_NAME || '';
// URL e anon key públicas (as mesmas de js/config.js). A anon key sozinha não dá
// mais acesso à fila: o agente entra com a conta de dispositivo do Supabase Auth
// (VTP_DISPOSITIVO_EMAIL / VTP_DISPOSITIVO_SENHA). Nunca usar a service role aqui.
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://wdfecydgdzwwxxrncdqx.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndkZmVjeWRnZHp3d3h4cm5jZHF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1ODAwOTUsImV4cCI6MjA5NTE1NjA5NX0.sVVljppHf0g7zU-kCuvGxxw67wqAFlVVGRpqjgUBaEA';
const DISPOSITIVO_EMAIL = process.env.VTP_DISPOSITIVO_EMAIL || '';
const DISPOSITIVO_SENHA = process.env.VTP_DISPOSITIVO_SENHA || '';

if (!PRINTER_NAME) {
  console.error('[print-agent] Defina PRINTER_NAME com o nome da fila CUPS. Ex: PRINTER_NAME="Zebra_ZD220" node agent.js');
  console.error('[print-agent] Rode `lpstat -p -d` para listar as filas configuradas no macOS.');
  process.exit(1);
}
if (!DISPOSITIVO_EMAIL || !DISPOSITIVO_SENHA) {
  console.error('[print-agent] Defina VTP_DISPOSITIVO_EMAIL e VTP_DISPOSITIVO_SENHA (conta de dispositivo do Supabase Auth) no .env.');
  process.exit(1);
}

// Sessão só em memória; o supabase-js renova o token sozinho e repassa ao Realtime.
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
});

async function entrar() {
  for (let tentativa = 1; ; tentativa++) {
    const { error } = await sb.auth.signInWithPassword({ email: DISPOSITIVO_EMAIL, password: DISPOSITIVO_SENHA });
    if (!error) { console.log('[print-agent] Sessão aberta como', DISPOSITIVO_EMAIL); return; }
    console.error(`[print-agent] Falha ao entrar (${error.message}) — nova tentativa em 30s`);
    if (/invalid|credentials|banned/i.test(error.message) && tentativa >= 3) {
      console.error('[print-agent] Confira VTP_DISPOSITIVO_EMAIL / VTP_DISPOSITIVO_SENHA no .env.');
    }
    await new Promise(r => setTimeout(r, 30000));
  }
}

// Se a sessão cair (senha trocada, refresh recusado), entra de novo.
sb.auth.onAuthStateChange((ev) => {
  if (ev === 'SIGNED_OUT') { console.error('[print-agent] Sessão encerrada — entrando de novo'); entrar(); }
});

function imprimirZPL(zpl, cb) {
  const tmpFile = path.join(os.tmpdir(), `vtp_etq_${Date.now()}.zpl`);
  fs.writeFile(tmpFile, zpl, err => {
    if (err) return cb(err);
    execFile('lp', ['-d', PRINTER_NAME, '-o', 'raw', tmpFile], (err2, stdout, stderr) => {
      fs.unlink(tmpFile, () => {});
      if (err2) return cb(new Error(stderr || err2.message));
      cb(null, stdout);
    });
  });
}

async function processarJob(job) {
  // Reivindica o job atomicamente — só segue se ESTE agente conseguiu
  // mudar o status de 'pendente' pra 'imprimindo' (evita imprimir em
  // duplicidade se, por engano, dois agentes estiverem rodando juntos).
  const { data, error: claimErr } = await sb
    .from('etiq_print_jobs')
    .update({ status: 'imprimindo' })
    .eq('id', job.id)
    .eq('status', 'pendente')
    .select();

  if (claimErr) {
    console.error('[print-agent] Erro ao reivindicar job', job.id, claimErr.message);
    return;
  }
  if (!data || data.length === 0) {
    return; // outro agente já pegou esse job
  }

  imprimirZPL(job.zpl, async (err) => {
    if (err) {
      console.error('[print-agent] Erro ao imprimir job', job.id, err.message);
      await sb.from('etiq_print_jobs')
        .update({ status: 'erro', erro_msg: err.message })
        .eq('id', job.id);
      return;
    }
    console.log('[print-agent] Job', job.id, 'impresso em', PRINTER_NAME);
    await sb.from('etiq_print_jobs')
      .update({ status: 'impresso', printed_at: new Date().toISOString() })
      .eq('id', job.id);
  });
}

let _buscando = false;
async function processarPendentes() {
  if (_buscando) return; // evita duas varreduras ao mesmo tempo
  _buscando = true;
  try {
    const { data, error } = await sb
      .from('etiq_print_jobs')
      .select('*')
      .eq('status', 'pendente')
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[print-agent] Erro ao buscar jobs pendentes:', error.message);
      return;
    }
    for (const job of (data || [])) {
      await processarJob(job);
    }
  } catch (e) {
    console.error('[print-agent] Falha na varredura de pendentes:', e.message);
  } finally {
    _buscando = false;
  }
}

// Rede de segurança: se o Realtime cair (ex: banco instável) ou um job
// falhar ao ser reivindicado, ele continua 'pendente' e é pego aqui.
const POLL_MS = 30 * 1000;
const RECONNECT_MS = 10 * 1000;

let _canal = null;
function assinarRealtime() {
  if (_canal) sb.removeChannel(_canal);
  _canal = sb.channel('etiq-print-agent')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'etiq_print_jobs' }, payload => {
      processarJob(payload.new);
    })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        console.log('[print-agent] Realtime conectado');
        processarPendentes(); // pega o que chegou enquanto estava desconectado
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        console.error(`[print-agent] Realtime caiu (${status}) — reconectando em ${RECONNECT_MS / 1000}s`);
        const canalCaido = _canal;
        setTimeout(() => { if (_canal === canalCaido) assinarRealtime(); }, RECONNECT_MS);
      }
    });
}

async function main() {
  console.log(`[print-agent] Iniciando — imprimindo na fila "${PRINTER_NAME}"`);
  await entrar();
  await processarPendentes(); // catch-up: jobs criados enquanto o agente estava offline
  assinarRealtime();
  setInterval(processarPendentes, POLL_MS);
  console.log('[print-agent] Aguardando novos jobs...');
}

main();
