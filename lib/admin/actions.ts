'use server';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchIsAdmin } from '@/lib/admin/queries';
import { getCreateUserErrorMessage } from '@/lib/admin/errorMessages';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';

export type CreateUserInput = {
  name: string;
  email: string;
  password: string;
  role: 'profesor';
};

export type CreateUserResult =
  | { ok: true; userId: string; name: string; email: string; password: string }
  | { ok: false; error: string };

const EMAIL_SHAPE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createUserAsAdmin(input: CreateUserInput): Promise<CreateUserResult> {
  const locale = await getActionLocale();
  // Guard 1: sesión activa. Idéntico al idioma de deleteAccount/updateProfile/createClass.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));

  // Guard 2: solo un admin puede llegar aquí. app/dashboard/admin/layout.tsx
  // ya redirige en la UI, pero un Server Action es un endpoint POST
  // direccionable por cualquiera que conozca su id — este chequeo es lo que
  // realmente lo protege.
  if (!(await fetchIsAdmin())) throw new Error(tServerError('auth.unauthorized', undefined, locale));

  // Guard 3: validación server-side. El botón deshabilitado de Academia en el
  // formulario es UX, no enforcement — esta es la regla real.
  const name = input.name.trim();
  if (!name) return { ok: false, error: tServerError('admin.nameRequired', undefined, locale) };

  const email = input.email.trim().toLowerCase();
  if (!EMAIL_SHAPE_RE.test(email)) return { ok: false, error: tServerError('admin.invalidEmail', undefined, locale) };

  if (input.password.length < 8)
    return { ok: false, error: tServerError('admin.passwordMinLength', undefined, locale) };

  if (input.role !== 'profesor')
    return { ok: false, error: tServerError('admin.roleUnavailable', undefined, locale) };

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true, // Decisión 1: cuenta usable de inmediato, sin confirmar correo.
    user_metadata: { name, role: input.role, created_by: user.id },
  });

  if (error || !data.user) {
    return { ok: false, error: getCreateUserErrorMessage(error?.message ?? '', locale) };
  }

  // No revalidatePath — nada en la app todavía renderiza un listado de usuarios.
  // No INSERT manual en profiles — handle_new_user ya crea la fila completa
  // (name, role, slug y ahora created_by).
  return { ok: true, userId: data.user.id, name, email, password: input.password };
}

// Aprueba o rechaza una solicitud de academia (alta nueva o conversión desde
// profesor) — ver docs/TASKS.md sección 8. El chequeo real de permisos vive
// dentro de approve_academia_request() (SECURITY DEFINER, valida
// is_admin() del caller); este guard aquí es defensa en profundidad, mismo
// patrón que createUserAsAdmin de arriba.
export async function approveAcademiaRequest(requestId: string, approve: boolean) {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  if (!(await fetchIsAdmin())) throw new Error(tServerError('auth.unauthorized', undefined, locale));

  const { error } = await supabase.rpc('approve_academia_request', {
    request_id: requestId,
    approve,
  });
  if (error) throw new Error(error.message);

  // 'layout' type: the pending-count badge lives in the persistent
  // app/dashboard/admin/layout.tsx, not just this page.
  revalidateLocalizedPath('/dashboard/admin', 'layout');
  revalidateLocalizedPath('/profesores');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('profiles', 'max');
  safeRevalidateTag('stats', 'max');
}

// Etiqueta (o quita la etiqueta) de "profesora" a un profesor — alimenta la sección del Home
// "Clases con profesoras" y /clases?profesoras=1 (migración 63). El permiso real vive en
// admin_set_profile_woman() (SECURITY DEFINER, valida is_admin()) y en el trigger
// protect_profile_is_woman; este guard es defensa en profundidad, igual que arriba.
export async function setProfileIsWoman(
  profileId: string,
  isWoman: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  if (!(await fetchIsAdmin())) throw new Error(tServerError('auth.unauthorized', undefined, locale));
  if (!profileId) return { ok: false, error: tServerError('admin.missingTeacher', undefined, locale) };

  const { error } = await supabase.rpc('admin_set_profile_woman', {
    p_profile_id: profileId,
    p_is_woman: isWoman,
  });
  if (error) return { ok: false, error: error.message };

  revalidateLocalizedPath('/dashboard/admin/profesoras');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('profiles', 'max');
  safeRevalidateTag('classes', 'max');
  return { ok: true };
}
