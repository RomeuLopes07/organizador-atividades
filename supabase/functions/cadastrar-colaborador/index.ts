import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import * as bcrypt from "https://deno.land/x/bcrypt@v0.4.1/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-usuario-login",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req: Request) => {
  // Tratamento de preflight CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";
    const emailRemetente = Deno.env.get("EMAIL_REMETENTE") ?? "onboarding@resend.dev";

    if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
      return new Response(
        JSON.stringify({ erro: "Configuração de ambiente incompleta no servidor (Edge Function)." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // 1. Verificar se quem está chamando é um membro autenticado
    const solicitanteLogin = req.headers.get("x-usuario-login")?.trim().toLowerCase();
    if (!solicitanteLogin) {
      return new Response(
        JSON.stringify({ erro: "Acesso negado. Apenas colaboradores autenticados podem cadastrar membros." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: solicitante } = await supabaseAdmin
      .from("usuarios")
      .select("id")
      .eq("login", solicitanteLogin)
      .maybeSingle();

    if (!solicitante) {
      return new Response(
        JSON.stringify({ erro: "Sessão inválida. Faça login novamente." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Validar payload recebido
    const { email, cargo } = await req.json();
    const emailLimpo = String(email || "").trim().toLowerCase();
    const cargoLimpo = String(cargo || "").trim();

    if (!emailLimpo || !cargoLimpo) {
      return new Response(
        JSON.stringify({ erro: "E-mail corporativo e cargo são obrigatórios." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const regexCorporativo = /^[a-z0-9._-]+@cosampa\.com\.br$/;
    if (!regexCorporativo.test(emailLimpo)) {
      return new Response(
        JSON.stringify({ erro: "O e-mail deve seguir o padrão nome.sobrenome@cosampa.com.br." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const loginGerado = emailLimpo.split("@")[0];
    const senhaPadrao = "123mudar!";
    const senhaHash = await bcrypt.hash(senhaPadrao);

    // 3. Inserir colaborador na tabela usuarios
    const { data: novoUsuario, error: insertError } = await supabaseAdmin
      .from("usuarios")
      .insert({
        login: loginGerado,
        email: emailLimpo,
        cargo: cargoLimpo,
        senha_hash: senhaHash,
      })
      .select("id, login, email, cargo")
      .single();

    if (insertError) {
      const msg = insertError.code === "23505"
        ? "Este login ou e-mail já está cadastrado no sistema."
        : `Erro ao gravar colaborador no banco: ${insertError.message}`;
      return new Response(
        JSON.stringify({ erro: msg }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Enviar e-mail transacional com a senha inicial via Resend
    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: emailRemetente,
        to: [emailLimpo],
        subject: "Acesso ao Sistema de Organização de Atividades - Grupo Cosampa",
        html: `
          <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 520px;">
            <h2>Bem-vindo(a) à plataforma de atividades da equipe</h2>
            <p>Seu cadastro foi realizado por <strong>${solicitanteLogin}</strong> com o cargo de <strong>${cargoLimpo}</strong>.</p>
            <p><strong>Login:</strong> ${loginGerado}<br/>
            <strong>Senha provisória:</strong> ${senhaPadrao}</p>
            <p style="color: #b45309; font-size: 13px;">
              Importante: Por segurança, altere sua senha provisória assim que possível.
            </p>
          </div>
        `,
      }),
    });

    if (!emailResponse.ok) {
      // Rollback do cadastro caso o envio de e-mail falhe, para não deixar usuário sem acesso
      await supabaseAdmin.from("usuarios").delete().eq("id", novoUsuario.id);
      const detalheErro = await emailResponse.text();
      return new Response(
        JSON.stringify({
          erro: "Falha ao enviar o e-mail com a senha provisória. O cadastro foi cancelado.",
          detalhe: detalheErro,
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Retorna apenas os dados públicos (nunca a senha)
    return new Response(
      JSON.stringify({
        mensagem: `Colaborador ${loginGerado} cadastrado e credenciais enviadas para ${emailLimpo}.`,
        usuario: novoUsuario,
      }),
      { status: 201, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ erro: `Erro inesperado na função: ${err.message}` }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});