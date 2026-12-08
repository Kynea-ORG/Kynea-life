import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { localizePath } from '@/lib/i18n/paths';
import CompletarRegistroClient from './CompletarRegistroClient';

const AUTH_CLIENT_NAMESPACES = ['common', 'auth'] as const;

export default async function CompletarRegistroPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // Proxy already guards this route, but double-check server-side
  if (!user) redirect(localizePath('/login', locale));

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (!profile) redirect(`${localizePath('/login', locale)}?error=cuenta_incompleta`);

  // If the user already has a role, they've completed this step — redirect to their destination
  if (profile.role) {
    redirect(localizePath(profile.role === 'alumno' ? '/clases' : '/dashboard', locale));
  }

  const allMessages = await getMessages();
  const clientMessages = pickNamespaces(allMessages, AUTH_CLIENT_NAMESPACES);

  const userName  = (user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? '') as string;
  const userEmail = user.email ?? '';
  const userAvatar = (user.user_metadata?.avatar_url ?? '') as string;

  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      <Suspense>
        <CompletarRegistroClient
          userName={userName}
          userEmail={userEmail}
          userAvatar={userAvatar}
        />
      </Suspense>
    </NextIntlClientProvider>
  );
}
