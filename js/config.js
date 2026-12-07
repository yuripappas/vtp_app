const VTP_SUPABASE_URL = 'https://wdfecydgdzwwxxrncdqx.supabase.co';
const VTP_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndkZmVjeWRnZHp3d3h4cm5jZHF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1ODAwOTUsImV4cCI6MjA5NTE1NjA5NX0.sVVljppHf0g7zU-kCuvGxxw67wqAFlVVGRpqjgUBaEA';

// Cliente Supabase único do app. A sessão do Supabase Auth fica no localStorage
// e é compartilhada por todos os módulos — vários createClient disputariam o
// refresh do token (docs/auth-supabase-plano.md, F1).
function vtpSb() {
  if (!window._vtpSb) {
    window._vtpSb = supabase.createClient(VTP_SUPABASE_URL, VTP_SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    // Token atual da sessão, para os fetch() diretos às Edge Functions (vtpBearer).
    window._vtpSb.auth.onAuthStateChange((_ev, sessao) => { window._vtpAccessToken = sessao?.access_token || null; });
  }
  return window._vtpSb;
}

// Header Authorization para chamar Edge Functions com fetch(): o JWT do usuário
// logado (as functions do app validam quem chama — F8); sem sessão, a anon key.
function vtpBearer() {
  return 'Bearer ' + (window._vtpAccessToken || VTP_SUPABASE_KEY);
}
