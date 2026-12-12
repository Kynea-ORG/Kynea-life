import { Suspense } from 'react';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { redirect } from '@/i18n/navigation';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { getActiveFlagsForCurrentUser } from '@/lib/flags/server';
import { FeatureFlagsProvider } from '@/components/FeatureFlagsProvider';
import DashboardSidebar from './DashboardSidebar';
import NoticeBar from './NoticeBar';
import AcademiaWelcomeModal from './AcademiaWelcomeModal';

const DASHBOARD_CLIENT_NAMESPACES = ['common', 'dashboard'] as const;

export default async function DashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) return redirect({ href: '/login', locale });

  const [profile, isSuperuser, allMessages, t, activeFlags] = await Promise.all([
    getCurrentProfile(),
    isSuperuserModeActive(),
    getMessages(),
    getTranslations({ locale, namespace: 'dashboard.layout' }),
    getActiveFlagsForCurrentUser(),
  ]);

  // User authenticated but no profile row (trigger failed) — redirect with error param to break loop
  if (!profile) return redirect({ href: '/login?error=cuenta_incompleta', locale });

  const clientMessages = pickNamespaces(allMessages, DASHBOARD_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      <FeatureFlagsProvider activeFlags={activeFlags}>
        <div className="min-h-screen bg-neutral-50 flex flex-col">
        <Suspense>
          <NoticeBar />
        </Suspense>
        {!isSuperuser && profile.role === 'academia' && profile.academia_approved_at && !profile.academia_welcome_seen_at && (
          <AcademiaWelcomeModal name={profile.name ?? ''} />
        )}
        {!isSuperuser && profile.role === 'academia' && !profile.academia_approved_at && (
          <div className="bg-yellow-bg border-b border-yellow-dark/30 px-4 py-2.5 text-center">
            <p className="text-[13px] font-semibold text-neutral-800">
              {t('academiaPendingBanner')}
            </p>
          </div>
        )}
        <div className="flex flex-1 min-h-0">
          <DashboardSidebar profile={profile} isSuperuser={isSuperuser} />
          <main className="flex-1 min-w-0 pt-14 md:pt-0 pb-20 md:pb-0">
            {children}
          </main>
        </div>
        </div>
      </FeatureFlagsProvider>
    </NextIntlClientProvider>
  );
}
