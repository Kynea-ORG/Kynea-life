import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { redirect } from '@/i18n/navigation';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';
import { createClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth/getUser';
import ConvertirAcademiaClient from './ConvertirAcademiaClient';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.marketingMeta' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/convertir-academia',
    title: t('convertirAcademiaTitle'),
    description: t('convertirAcademiaDescription'),
  });
}

export default async function ConvertirAcademiaPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) return redirect({ href: '/login', locale });

  const supabase = await createClient();

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, name, photo_url, photo_position, photo_zoom')
    .eq('id', user.id)
    .single();

  if (!profile || profile.role !== 'profesor') return redirect({ href: '/dashboard', locale });

  const { data: pendingRequest } = await supabase
    .from('academia_requests')
    .select('id')
    .eq('profile_id', user.id)
    .eq('kind', 'conversion')
    .eq('status', 'pending')
    .maybeSingle();
  if (pendingRequest) return redirect({ href: '/dashboard', locale });

  const allMessages = await getMessages();
  const clientMessages = pickNamespaces(allMessages, ['common', 'header', 'auth']);

  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      <ConvertirAcademiaClient
        initialName={profile.name ?? ''}
        initialPhotoUrl={profile.photo_url ?? ''}
        initialPhotoPosition={profile.photo_position || '50% 50%'}
        initialPhotoZoom={profile.photo_zoom ?? 1}
      />
    </NextIntlClientProvider>
  );
}
