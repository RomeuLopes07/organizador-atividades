-- 1. Habilitar extensão para hash de senha (bcrypt)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Tabela de usuários próprios (login simulado)
CREATE TABLE IF NOT EXISTS public.usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  login TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  cargo TEXT NOT NULL,
  senha_hash TEXT NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tabela de atividades da equipe
CREATE TABLE IF NOT EXISTS public.atividades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL,
  responsavel_login TEXT NOT NULL REFERENCES public.usuarios(login) ON UPDATE CASCADE ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('Pendente', 'Em Andamento', 'Concluída')),
  data_entrega DATE NOT NULL,
  criado_por TEXT NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Seed dos 4 usuários iniciais com senha padrão '123mudar!' hasheada
INSERT INTO public.usuarios (login, email, cargo, senha_hash)
VALUES
  ('romeu.lopes', 'romeu.lopes@cosampa.com.br', 'Auxiliar Administrativo', crypt('123mudar!', gen_salt('bf'))),
  ('silas.costa', 'silas.costa@cosampa.com.br', 'Supervisor', crypt('123mudar!', gen_salt('bf'))),
  ('jose.cleber', 'jose.cleber@cosampa.com.br', 'Assistente Administrativo', crypt('123mudar!', gen_salt('bf'))),
  ('robson.castro', 'robson.castro@cosampa.com.br', 'Analista', crypt('123mudar!', gen_salt('bf')))
ON CONFLICT (login) DO NOTHING;

-- 5. Função RPC para autenticar sem expor o campo senha_hash ao front-end
CREATE OR REPLACE FUNCTION public.autenticar_usuario(p_login TEXT, p_senha TEXT)
RETURNS TABLE (
  id UUID,
  login TEXT,
  email TEXT,
  cargo TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT u.id, u.login, u.email, u.cargo
  FROM public.usuarios u
  WHERE u.login = lower(trim(p_login))
    AND u.senha_hash = crypt(p_senha, u.senha_hash);
END;
$$;

-- Permitir que o papel anon chame a função de login
GRANT EXECUTE ON FUNCTION public.autenticar_usuario(TEXT, TEXT) TO anon, authenticated;

-- 6. Ativar Row Level Security (RLS)
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atividades ENABLE ROW LEVEL SECURITY;

-- Função auxiliar que verifica se a requisição enviou um cabeçalho customizado de sessão válida
-- (O front-end envia o login autenticado via header 'x-usuario-login')
CREATE OR REPLACE FUNCTION public.sessao_simulada_valida()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_login TEXT;
BEGIN
  v_login := current_setting('request.headers', true)::json->>'x-usuario-login';
  IF v_login IS NULL OR v_login = '' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.usuarios WHERE login = lower(trim(v_login)));
END;
$$;

-- Políticas para USUARIOS:
-- Bloqueia SELECT direto na tabela via API pública para proteger senha_hash;
-- Leitura de lista de membros é feita via View segura sem senha_hash.
CREATE OR REPLACE VIEW public.usuarios_publicos AS
SELECT id, login, email, cargo, criado_em
FROM public.usuarios;

GRANT SELECT ON public.usuarios_publicos TO anon, authenticated;

-- Impede INSERT/UPDATE/DELETE direto na tabela usuarios pelo cliente anon (apenas Edge Function com service_role)
CREATE POLICY "Bloquear escrita direta em usuarios"
  ON public.usuarios
  FOR ALL
  TO anon
  USING (false)
  WITH CHECK (false);

-- Políticas para ATIVIDADES (exigem cabeçalho de sessão simulada válida):
CREATE POLICY "Leitura de atividades apenas com sessao valida"
  ON public.atividades
  FOR SELECT
  TO anon
  USING (public.sessao_simulada_valida());

CREATE POLICY "Insercao de atividades apenas com sessao valida"
  ON public.atividades
  FOR INSERT
  TO anon
  WITH CHECK (public.sessao_simulada_valida());

CREATE POLICY "Atualizacao de atividades apenas com sessao valida"
  ON public.atividades
  FOR UPDATE
  TO anon
  USING (public.sessao_simulada_valida())
  WITH CHECK (public.sessao_simulada_valida());

CREATE POLICY "Exclusao de atividades apenas com sessao valida"
  ON public.atividades
  FOR DELETE
  TO anon
  USING (public.sessao_simulada_valida());