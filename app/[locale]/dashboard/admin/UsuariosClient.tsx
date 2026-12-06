import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { BOOKING_TIME_ZONE, formatDate as formatLocalizedDate } from '@/lib/i18n/format';
import { PlusCircle } from 'lucide-react';
import type { AdminCreatedUser } from '@/lib/admin/queries';

function formatDate(iso: string, locale: AppLocale): string {
  return formatLocalizedDate(iso, locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: BOOKING_TIME_ZONE,
  });
}

type UsuariosClientProps = {
  users: AdminCreatedUser[];
  total: number;
  page: number;
  totalPages: number;
  locale?: AppLocale;
};

export default async function UsuariosClient({
  users,
  total,
  page,
  totalPages,
  locale = DEFAULT_LOCALE,
}: UsuariosClientProps) {
  const t = await getTranslations({ locale, namespace: 'dashboard.admin.usuarios' });

  function roleLabel(role: string | null): string {
    if (role === 'profesor' || role === 'academia' || role === 'alumno') {
      return t(`roles.${role}`);
    }
    return t('roles.none');
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
          <p className="text-neutral-600 text-sm mt-1">{t('createdCount', { count: total })}</p>
        </div>
        <Link href="/dashboard/admin/crear-usuario" className="flex items-center gap-2 text-sm font-bold px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-btn transition-colors">
          <PlusCircle className="w-4 h-4" /> {t('createUser')}
        </Link>
      </div>

      {total === 0 && (
        <div className="text-center py-20">
          <h3 className="text-lg font-bold text-neutral-900 mb-2">{t('emptyTitle')}</h3>
          <p className="text-neutral-600 text-sm mb-6">{t('emptySubtitle')}</p>
          <Link href="/dashboard/admin/crear-usuario" className="btn-outline text-sm">{t('createUser')}</Link>
        </div>
      )}

      {total > 0 && (
        <>
          {/* Desktop table (CSS Grid — rows are inert, no hover highlight, no actions) */}
          <div role="table" aria-label={t('tableAria')} className="hidden md:block bg-white rounded-xl shadow-sm border border-neutral-900 overflow-hidden">
            <div
              role="row"
              className="grid gap-4 px-6 py-4 border-b border-neutral-100 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
              style={{ gridTemplateColumns: '1.6fr 2fr 1fr 1.2fr 1.4fr' }}
            >
              <span role="columnheader">{t('columns.name')}</span>
              <span role="columnheader">{t('columns.email')}</span>
              <span role="columnheader">{t('columns.role')}</span>
              <span role="columnheader">{t('columns.created')}</span>
              <span role="columnheader">{t('columns.createdBy')}</span>
            </div>
            <div role="rowgroup" className="divide-y divide-neutral-50">
              {users.map(user => (
                <div
                  key={user.id}
                  role="row"
                  className="grid gap-4 items-center px-6 py-4"
                  style={{ gridTemplateColumns: '1.6fr 2fr 1fr 1.2fr 1.4fr' }}
                >
                  <div role="cell" className="min-w-0">
                    <p className="font-semibold text-neutral-900 text-sm truncate">{user.name || t('noName')}</p>
                  </div>
                  <div role="cell" className="min-w-0">
                    <p className="text-xs text-neutral-600 truncate">{user.email || '—'}</p>
                  </div>
                  <div role="cell">
                    <span className="text-xs text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full">{roleLabel(user.role)}</span>
                  </div>
                  <div role="cell" className="text-xs text-neutral-600">
                    {formatDate(user.createdAt, locale)}
                  </div>
                  <div role="cell" className="text-xs text-neutral-600 min-w-0">
                    <span className="truncate block">{user.creatorName || t('deletedAdmin')}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {users.map(user => (
              <div key={user.id} className="bg-white rounded-xl border border-neutral-900 p-4 shadow-sm">
                <p className="font-bold text-neutral-900 text-sm">{user.name || t('noName')}</p>
                <p className="text-xs text-neutral-600">{user.email || '—'}</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-xs text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full">{roleLabel(user.role)}</span>
                  <span className="text-xs text-neutral-600">{formatDate(user.createdAt, locale)}</span>
                </div>
                <p className="text-xs text-neutral-600 mt-1">{t('createdByMobile', { name: user.creatorName || t('deletedAdmin') })}</p>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-6">
              {page > 1 ? (
                <Link href={`/dashboard/admin/usuarios?page=${page - 1}`} className="text-xs px-3 py-1.5 rounded-btn border border-neutral-900 text-neutral-700 font-semibold hover:bg-neutral-50 transition-colors">
                  {t('previous')}
                </Link>
              ) : (
                <span className="text-xs px-3 py-1.5 rounded-btn border border-neutral-900 text-neutral-700 font-semibold opacity-50 cursor-not-allowed">
                  {t('previous')}
                </span>
              )}
              <span className="text-sm text-neutral-600">{t('pageOf', { page, totalPages })}</span>
              {page < totalPages ? (
                <Link href={`/dashboard/admin/usuarios?page=${page + 1}`} className="text-xs px-3 py-1.5 rounded-btn border border-neutral-900 text-neutral-700 font-semibold hover:bg-neutral-50 transition-colors">
                  {t('next')}
                </Link>
              ) : (
                <span className="text-xs px-3 py-1.5 rounded-btn border border-neutral-900 text-neutral-700 font-semibold opacity-50 cursor-not-allowed">
                  {t('next')}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
