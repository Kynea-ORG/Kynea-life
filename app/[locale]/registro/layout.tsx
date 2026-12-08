import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildAlternates, buildOpenGraph } from '@/lib/i18n/metadata';

const AUTH_CLIENT_NAMESPACES = ['common', 'auth'] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'auth.meta' });
  const title = t('registerTitle');
  const description = t('registerDescription');

  return {
    title,
    description,
    alternates: buildAlternates('/registro', locale),
    openGraph: buildOpenGraph({
      locale,
      pathname: '/registro',
      title,
      description,
      type: 'website',
    }),
  };
}

export default async function RegistroLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const allMessages = await getMessages();
  const clientMessages = pickNamespaces(allMessages, AUTH_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      {children}
    </NextIntlClientProvider>
  );
}
