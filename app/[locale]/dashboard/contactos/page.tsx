import { hasLocale } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { translateLevel, translateStyleName } from '@/lib/i18n/catalog';
import { requireRole } from '@/lib/auth/requireRole';
import { getUser } from '@/lib/auth/getUser';
import { fetchTeacherClasses } from '@/lib/classes/queries';
import { MessageCircle, Eye, Bookmark, TrendingUp } from 'lucide-react';

export default async function ContactosPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  await requireRole(['profesor', 'academia']);

  const user = await getUser();
  if (!user) return null;

  const [allClasses, t, allMessages] = await Promise.all([
    fetchTeacherClasses(user.id),
    getTranslations({ locale, namespace: 'dashboard.contactos' }),
    getMessages(),
  ]);
  const messages = allMessages as Record<string, unknown>;
  const published = allClasses.filter(c => c.status === 'published');

  const totalContacts = published.reduce((s, c) => s + (c.metrics?.contacts ?? 0), 0);
  const totalViews    = published.reduce((s, c) => s + (c.metrics?.views    ?? 0), 0);
  const totalSaved    = published.reduce((s, c) => s + (c.metrics?.saved    ?? 0), 0);

  return (
    <div className="p-6 lg:p-8 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">
          {t('subtitle', { count: published.length })}
        </p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        {[
          { label: t('totalContacts'), value: totalContacts, icon: MessageCircle, color: 'text-green-text',       bg: 'bg-green-bg' },
          { label: t('totalViews'),    value: totalViews,    icon: Eye,           color: 'text-blue-pastel-text', bg: 'bg-blue-pastel-bg' },
          { label: t('totalSaved'),    value: totalSaved,    icon: Bookmark,      color: 'text-neutral-700',      bg: 'bg-neutral-50' },
        ].map(stat => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className={`${stat.bg} card-dash p-5`}>
              <Icon className={`w-5 h-5 ${stat.color} mb-3`} />
              <p className={`text-[28px] font-black ${stat.color}`}>{stat.value}</p>
              <p className="text-[13px] font-medium text-neutral-600 mt-0.5">{stat.label}</p>
            </div>
          );
        })}
      </div>

      {/* Classes table */}
      {published.length === 0 ? (
        <div className="text-center py-20 bg-white card-dash">
          <TrendingUp className="w-10 h-10 mx-auto mb-3 text-neutral-300" />
          <p className="font-semibold text-neutral-600">{t('emptyTitle')}</p>
          <p className="text-sm text-neutral-400 mt-1">{t('emptySubtitle')}</p>
        </div>
      ) : (
        <div className="bg-white card-dash overflow-hidden">
          <div className="divide-y divide-neutral-100">
            {/* Header */}
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-4 px-5 py-3 bg-neutral-50 text-[12px] font-semibold text-neutral-600 uppercase tracking-wide">
              <span>{t('table.class')}</span>
              <span className="w-20 text-center">{t('table.contacts')}</span>
              <span className="w-16 text-center">{t('table.views')}</span>
              <span className="w-20 text-center">{t('table.saved')}</span>
            </div>

            {published.map(cls => (
              <div key={cls.id} className="grid grid-cols-[1fr_auto_auto_auto] gap-4 px-5 py-4 items-center hover:bg-neutral-50 transition-colors">
                <div className="min-w-0">
                  <p className="font-semibold text-neutral-900 text-sm truncate">{cls.title}</p>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale)} · {translateLevel(messages, cls.level)}
                  </p>
                </div>
                <div className="w-20 text-center">
                  <span className={`text-[15px] font-bold ${(cls.metrics?.contacts ?? 0) > 0 ? 'text-green-text' : 'text-neutral-400'}`}>
                    {cls.metrics?.contacts ?? 0}
                  </span>
                </div>
                <div className="w-16 text-center">
                  <span className="text-[15px] font-bold text-neutral-700">
                    {cls.metrics?.views ?? 0}
                  </span>
                </div>
                <div className="w-20 text-center">
                  <span className="text-[15px] font-bold text-neutral-700">
                    {cls.metrics?.saved ?? 0}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[12px] text-neutral-400 mt-4">
        {t('footnote')}
      </p>
    </div>
  );
}
