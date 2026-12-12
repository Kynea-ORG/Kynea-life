'use client';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

export default function AdminNav({ pendingCount }: { pendingCount: number }) {
  const pathname = usePathname();
  const t = useTranslations('dashboard.admin.nav');

  const isResumen = pathname === '/dashboard/admin/resumen' || pathname === '/dashboard/admin';
  const isAcademias = pathname.startsWith('/dashboard/admin/academias');
  const isUsuarios = pathname.startsWith('/dashboard/admin/usuarios') || pathname.startsWith('/dashboard/admin/crear-usuario');
  const isProfesoras = pathname.startsWith('/dashboard/admin/profesoras');
  const isBlog = pathname.startsWith('/dashboard/admin/blog');
  const isCategorias = pathname.startsWith('/dashboard/admin/categorias');
  const isBeta = pathname.startsWith('/dashboard/admin/beta');

  const tabClass = (active: boolean) =>
    `text-sm font-semibold px-3 py-2.5 border-b-2 whitespace-nowrap transition-colors active:opacity-60 ${
      active
        ? 'border-neutral-900 text-neutral-900 font-bold'
        : 'border-transparent text-neutral-600 hover:text-neutral-900 hover:border-neutral-300'
    }`;

  return (
    <div className="flex items-center gap-1 px-6 lg:px-8 pt-6 border-b border-neutral-100 overflow-x-auto">
      <Link href="/dashboard/admin/resumen" className={tabClass(isResumen)}>
        {t('resumen')}
      </Link>
      <Link href="/dashboard/admin/usuarios" className={tabClass(isUsuarios)}>
        {t('usuarios')}
      </Link>
      <Link href="/dashboard/admin/academias" className={`flex items-center gap-1.5 ${tabClass(isAcademias)}`}>
        {t('academias')}
        {pendingCount > 0 && (
          <span className="text-[10px] font-bold bg-pink-600 text-white rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
            {pendingCount}
          </span>
        )}
      </Link>
      <Link href="/dashboard/admin/profesoras" className={tabClass(isProfesoras)}>
        {t('profesoras')}
      </Link>
      <Link href="/dashboard/admin/blog" className={tabClass(isBlog)}>
        {t('blog')}
      </Link>
      <Link href="/dashboard/admin/categorias" className={tabClass(isCategorias)}>
        {t('categorias')}
      </Link>
      <Link href="/dashboard/admin/beta" className={tabClass(isBeta)}>
        {t('beta')}
      </Link>
    </div>
  );
}
