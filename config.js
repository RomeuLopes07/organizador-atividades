// As variáveis window.__ENV__ são preenchidas pelo script de build da Vercel
// ou pelos valores públicos padrão abaixo.
window.APP_CONFIG = {
  SUPABASE_URL: window.__ENV__?.SUPABASE_URL || "https://rbuvjedqackmdweoootx.supabase.co",
  SUPABASE_ANON_KEY: window.__ENV__?.SUPABASE_ANON_KEY || "sb_publishable_vJbeNQPZf6DGPQGK_Auufw_NvbHEMCO",
};