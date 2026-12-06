import { Users } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/auth/requireRole';

// El roster completo (invitar/gestionar profesores) todavía no existe —
// ver docs/TASKS.md 8.8. No hay link visible a esta ruta (ver
// DashboardSidebar.tsx y dashboard/page.tsx), pero si algún academia llega
// acá por una URL vieja, mejor un placeholder honesto que una UI que
// aparenta funcionar sin guardar nada.
export default async function ProfesoresPage() {
  await requireRole(['academia']);
  const t = await getTranslations('dashboard.profesores');

  return (
    <div className="p-6 lg:p-8 max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">{t('subtitle')}</p>
      </div>
      <div className="bg-white card-dash p-10 text-center">
        <div className="w-12 h-12 bg-pink-50 rounded-xl flex items-center justify-center mx-auto mb-4">
          <Users className="w-6 h-6 text-pink-600" />
        </div>
        <h2 className="text-lg font-bold text-neutral-900 mb-2">{t('comingSoonTitle')}</h2>
        <p className="text-neutral-600 text-sm max-w-sm mx-auto">
          {t('comingSoonBody')}
        </p>
      </div>
    </div>
  );
}
