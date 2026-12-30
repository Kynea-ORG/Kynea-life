-- 110. PROFILES — cambiar DEFAULT de show_whatsapp de true a false (opt-in explícito).
--
-- Migración 28 creó `profiles.show_whatsapp boolean NOT NULL DEFAULT true`.
-- Eso hacía que toda cuenta nueva (creada por handle_new_user() sin WhatsApp)
-- naciera con show_whatsapp = true antes de que el usuario optara por mostrar
-- su número públicamente.
--
-- Cambiar únicamente el DEFAULT a false no modifica filas ya existentes (en
-- particular no altera perfiles con whatsapp IS NOT NULL y show_whatsapp = true)
-- ni afecta RLS, vistas (public_profiles) ni triggers existentes.

ALTER TABLE public.profiles
  ALTER COLUMN show_whatsapp SET DEFAULT false;
