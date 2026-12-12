-- 80. REVOCAR EJECUCIÓN ANÓNIMA/AUTENTICADA DE email_signup_provider (KYN-8)
--
-- `email_signup_provider(text)` es SECURITY DEFINER sobre `auth.users` y
-- `auth.identities`, y tenía GRANT EXECUTE para `anon` y `authenticated`
-- (además del privilegio implícito de `PUBLIC` en PostgreSQL). Cualquier
-- visitante con la anon key podía enumerar qué correos existen en Kynea y con
-- qué proveedor se registraron (`email` | `google` | `none`).
--
-- Esta migración revoca EXECUTE de PUBLIC, anon y authenticated, y restringe
-- su ejecución exclusivamente a `service_role` (consumida desde la Server
-- Action `requestPasswordReset` en `lib/auth/actions.ts` con rate limiting y
-- respuesta genérica).

REVOKE EXECUTE ON FUNCTION public.email_signup_provider(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_signup_provider(text) TO service_role;
