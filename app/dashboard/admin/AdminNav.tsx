'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function AdminNav({ pendingCount }: { pendingCount: number }) {
  const pathname = usePathname();

  const isResumen = pathname === '/dashboard/admin/resumen' || pathname === '/dashboard/admin';
  const isAcademias = pathname.startsWith('/dashboard/admin/academias');
  const isUsuarios = pathname.startsWith('/dashboard/admin/usuarios') || pathname.startsWith('/dashboard/admin/crear-usuario');
  const isProfesoras = pathname.startsWith('/dashboard/admin/profesoras');
  const isBlog = pathname.startsWith('/dashboard/admin/blog');
  const isBeta = pathname.startsWith('/dashboard/admin/beta');

  const tabClass = (active: boolean) =>
    `text-sm font-semibold px-3 py-2.5 border-b-2 transition-colors active:opacity-60 whitespace-nowrap ${
      active
        ? 'border-neutral-900 text-neutral-900 font-bold'
        : 'border-transparent text-neutral-600 hover:text-neutral-900 hover:border-neutral-300'
    }`;

  return (
    <div className="flex items-center gap-1 px-6 lg:px-8 pt-6 border-b border-neutral-100 overflow-x-auto">
      <Link href="/dashboard/admin/resumen" className={tabClass(isResumen)}>
        Resumen
      </Link>
      <Link href="/dashboard/admin/usuarios" className={tabClass(isUsuarios)}>
        Usuarios
      </Link>
      <Link href="/dashboard/admin/academias" className={`flex items-center gap-1.5 ${tabClass(isAcademias)}`}>
        Solicitudes de academia
        {pendingCount > 0 && (
          <span className="text-[10px] font-bold bg-pink-600 text-white rounded-full px-1.5 py-0.5 min-w-[18px] text-center">
            {pendingCount}
          </span>
        )}
      </Link>
      <Link href="/dashboard/admin/profesoras" className={tabClass(isProfesoras)}>
        Profesoras
      </Link>
      <Link href="/dashboard/admin/blog" className={tabClass(isBlog)}>
        Blog
      </Link>
      <Link href="/dashboard/admin/beta" className={tabClass(isBeta)}>
        Beta
      </Link>
    </div>
  );
}
