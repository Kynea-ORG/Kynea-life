'use client';
import Link from 'next/link';
import Image from 'next/image';
import SmartImage from '@/components/SmartImage';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  LayoutDashboard, BookOpen, PlusCircle, Upload, User,
  Settings, LogOut, Shield, Loader2, ArrowLeftRight,
  CalendarCheck, CalendarDays,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { switchSuperuserMode } from '@/lib/auth/superuserActions';
import { useFeatureFlag } from '@/components/FeatureFlagsProvider';

type Role = 'alumno' | 'profesor' | 'academia';

interface Profile {
  id: string;
  name: string;
  role: Role;
  photo_url: string | null;
  is_admin: boolean;
}

const BADGE = {
  alumno:   { label: 'Alumno',   bg: 'bg-blue-pastel-bg', text: 'text-blue-pastel-text', border: 'border-blue-pastel/30' },
  profesor: { label: 'Profesor', bg: 'bg-neutral-100', text: 'text-neutral-700', border: 'border-neutral-200' },
  academia: { label: 'Academia', bg: 'bg-pink-50',     text: 'text-pink-600',    border: 'border-pink-100' },
};

const NAV_BY_ROLE = {
  alumno: [
    { href: '/dashboard/alumno',        label: 'Mis clases',   mobileLabel: 'Clases',    icon: BookOpen },
    { href: '/dashboard/mis-reservas',  label: 'Mis reservas', mobileLabel: 'Reservas',  icon: CalendarDays },
    { href: '/dashboard/perfil',        label: 'Perfil',       mobileLabel: 'Perfil',    icon: User },
    { href: '/dashboard/configuracion', label: 'Configuración', mobileLabel: 'Config.',  icon: Settings },
  ],
  profesor: [
    { href: '/dashboard',               label: 'Inicio',               mobileLabel: 'Inicio',    icon: LayoutDashboard },
    { href: '/dashboard/mis-clases',    label: 'Mis clases',           mobileLabel: 'Clases',    icon: BookOpen },
    { href: '/dashboard/reservas',      label: 'Reservas recibidas',   mobileLabel: 'Recibidas', icon: CalendarCheck },
    { href: '/dashboard/crear-clase',   label: 'Crear clase',          mobileLabel: 'Crear',     icon: PlusCircle },
    { href: '/dashboard/mis-reservas',  label: 'Mis reservas',         mobileLabel: 'Mis res.',  icon: CalendarDays },
    { href: '/dashboard/importar-csv',  label: 'Subir clases masivas', mobileLabel: 'Importar',  icon: Upload },
    { href: '/dashboard/perfil',        label: 'Perfil',               mobileLabel: 'Perfil',    icon: User },
    { href: '/dashboard/configuracion', label: 'Configuración',        mobileLabel: 'Config.',   icon: Settings },
  ],
  academia: [
    { href: '/dashboard',               label: 'Inicio',               mobileLabel: 'Inicio',    icon: LayoutDashboard },
    { href: '/dashboard/mis-clases',    label: 'Mis clases',           mobileLabel: 'Clases',    icon: BookOpen },
    { href: '/dashboard/reservas',      label: 'Reservas recibidas',   mobileLabel: 'Recibidas', icon: CalendarCheck },
    { href: '/dashboard/crear-clase',   label: 'Crear clase',          mobileLabel: 'Crear',     icon: PlusCircle },
    { href: '/dashboard/mis-reservas',  label: 'Mis reservas',         mobileLabel: 'Mis res.',  icon: CalendarDays },
    // 'Profesores' (roster) deliberadamente oculto — corre sobre datos mock,
    // no persiste nada real. Ver docs/TASKS.md sección 8.8.
    { href: '/dashboard/importar-csv',  label: 'Subir clases masivas', mobileLabel: 'Importar',  icon: Upload },
    { href: '/dashboard/perfil',        label: 'Perfil',               mobileLabel: 'Perfil',    icon: User },
    { href: '/dashboard/configuracion', label: 'Configuración',        mobileLabel: 'Config.',   icon: Settings },
  ],
};

type NavItem = (typeof NAV_BY_ROLE)[Role][number];

function NavLinks({
  items,
  pathname,
  isEditingClass,
}: {
  items: NavItem[];
  pathname: string;
  isEditingClass: boolean;
}) {
  return (
    <>
      {items.map(item => {
        const Icon = item.icon;
        const isCrearClase = item.href === '/dashboard/crear-clase';
        const active = !(isCrearClase && isEditingClass)
          && (pathname === item.href || (item.href !== '/dashboard' && item.href !== '/dashboard/alumno' && pathname.startsWith(item.href)) || (item.href === '/dashboard/admin/resumen' && pathname.startsWith('/dashboard/admin')));
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium mb-1 transition-[background-color,color,transform] active:scale-[0.98] ${
              active
                ? 'bg-primary text-white active:bg-primary-dark'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 active:bg-neutral-200'
            }`}
          >
            <Icon className="w-4 h-4" />
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

const SUPERUSER_NAV = [
  { href: '/dashboard',             label: 'Inicio',      mobileLabel: 'Inicio',   icon: LayoutDashboard },
  { href: '/dashboard/mis-clases',  label: 'Mis clases',  mobileLabel: 'Clases',   icon: BookOpen },
  { href: '/dashboard/reservas',    label: 'Reservas',    mobileLabel: 'Reservas', icon: CalendarCheck },
  { href: '/dashboard/crear-clase', label: 'Crear clase', mobileLabel: 'Crear',    icon: PlusCircle },
];

export default function DashboardSidebar({ profile, isSuperuser = false }: { profile: Profile; isSuperuser?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Modo enfoque: mientras se crea/edita una clase, el wizard ocupa toda la pantalla en
  // mobile (WizardShell es fixed inset-0), así que no se renderizan las barras mobile.
  const focusMode = pathname.startsWith('/dashboard/crear-clase');
  const isEditingClass = pathname === '/dashboard/crear-clase' && Boolean(searchParams.get('edit'));

  const hasBookings = useFeatureFlag('bookings');

  const badge = isSuperuser
    ? { label: 'Superusuario', bg: 'bg-primary-bg', text: 'text-primary', border: 'border-primary/30' }
    : BADGE[profile.role];
  const rawNav = isSuperuser
    ? SUPERUSER_NAV
    : profile.is_admin
      ? [...NAV_BY_ROLE[profile.role], { href: '/dashboard/admin/resumen', label: 'Admin', mobileLabel: 'Admin', icon: Shield }]
      : NAV_BY_ROLE[profile.role];
  // El flag 'bookings' controla tanto "Reservas recibidas" (/dashboard/reservas)
  // como "Mis reservas" (/dashboard/mis-reservas). Cuando Alumno='Todos', todos
  // los alumnos reciben el flag activo automáticamente.
  const NAV = hasBookings
    ? rawNav
    : rawNav.filter((item) => item.href !== '/dashboard/reservas' && item.href !== '/dashboard/mis-reservas');

  const [loggingOut, setLoggingOut] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);

  async function handleSwitchSuperuser(enable: boolean) {
    setSwitchingMode(true);
    try {
      await switchSuperuserMode(enable);
      router.push('/dashboard');
      router.refresh();
    } finally {
      setSwitchingMode(false);
    }
  }

  async function logout() {
    setLoggingOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/');
    router.refresh();
  }

  return (
    <>
      {!focusMode && (
        <>
        {/* Mobile top bar — logo links back to public home */}
        <div className="md:hidden fixed top-0 left-0 right-0 z-50 bg-white border-b border-neutral-200 px-4 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center">
            <Image src="/logo.png" alt="Kynea" width={90} height={28} priority />
          </Link>
          <div className="flex items-center gap-2">
            {profile.is_admin && (
              <button
                type="button"
                onClick={() => handleSwitchSuperuser(!isSuperuser)}
                disabled={switchingMode}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors flex items-center gap-1 ${
                  isSuperuser
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-primary-bg text-primary border-primary/30'
                }`}
              >
                {switchingMode ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-3 h-3" />
                )}
                {isSuperuser ? 'Volver a mi cuenta' : 'Superusuario'}
              </button>
            )}
            {isSuperuser ? (
              <div className="w-8 h-8 rounded-full bg-white border border-primary/25 flex items-center justify-center shrink-0 px-1">
                <Image src="/logo.png" alt="Kynea" width={24} height={8} className="w-6 h-auto object-contain" />
              </div>
            ) : profile.photo_url ? (
              <div className="relative w-8 h-8 rounded-full overflow-hidden border border-neutral-200 shrink-0">
                <SmartImage src={profile.photo_url} alt="Profile" fill sizes="32px" className="object-cover" />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-full bg-neutral-900 text-white flex items-center justify-center text-xs font-bold shrink-0">
                {profile.name.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
        </div>
        </>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-64 bg-white border-r border-neutral-100 shrink-0 sticky top-0 self-start h-dvh">
        <div className="p-6 border-b border-neutral-100 shrink-0">
          <Link href="/" className="flex items-center">
            <Image src="/logo.png" alt="Kynea" width={100} height={32} priority />
          </Link>
        </div>

        {isSuperuser ? (
          <div className="px-4 py-4 border-b border-neutral-100 bg-primary-bg/40 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-primary/25 flex items-center justify-center shrink-0 px-1">
                <Image src="/logo.png" alt="Kynea" width={32} height={11} className="w-8 h-auto object-contain" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-neutral-900 truncate">Kynea</p>
                <span className={`text-[10px] font-bold ${badge.bg} ${badge.text} border ${badge.border} px-2 py-0.5 rounded-full`}>
                  {badge.label}
                </span>
              </div>
            </div>
            <div className="mt-2.5 leading-snug">
              <p className="text-[11px] text-neutral-500">Operando desde:</p>
              <p className="text-xs font-semibold text-neutral-700 truncate">{profile.name}</p>
            </div>
          </div>
        ) : (
          <Link href="/dashboard/perfil" className="px-4 py-4 border-b border-neutral-100 hover:bg-neutral-50 transition-colors shrink-0">
            <div className="flex items-center gap-3">
              {profile.photo_url ? (
                <div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0">
                  <SmartImage src={profile.photo_url} alt="Profile" fill sizes="40px" className="object-cover" />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-xl bg-neutral-900 text-white flex items-center justify-center text-sm font-bold shrink-0">
                  {profile.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-neutral-900 truncate">{profile.name}</p>
                <span className={`text-[10px] font-bold ${badge.bg} ${badge.text} border ${badge.border} px-2 py-0.5 rounded-full`}>
                  {badge.label}
                </span>
              </div>
            </div>
          </Link>
        )}

        <nav className="flex-1 min-h-0 overflow-y-auto py-4 px-3">
          <NavLinks items={NAV} pathname={pathname} isEditingClass={isEditingClass} />
        </nav>

        <div className="p-4 border-t border-neutral-100 space-y-2 shrink-0">
          {profile.is_admin && (
            <button
              type="button"
              onClick={() => handleSwitchSuperuser(!isSuperuser)}
              disabled={switchingMode}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-[background-color,color,transform] active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none border ${
                isSuperuser
                  ? 'bg-neutral-900 text-white border-neutral-900 hover:bg-neutral-800'
                  : 'bg-primary-bg text-primary border-primary/25 hover:bg-primary/15'
              }`}
            >
              {switchingMode ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowLeftRight className="w-4 h-4" />
              )}
              {switchingMode
                ? 'Cambiando…'
                : isSuperuser
                  ? 'Volver a mi cuenta'
                  : 'Cambiar a Superusuario'}
            </button>
          )}
          <button
            onClick={logout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-neutral-600 hover:text-red hover:bg-red-bg transition-[background-color,color,transform] active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none"
          >
            {loggingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            {loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
          </button>
        </div>
      </aside>

      {!focusMode && (
        <>
        {/* Mobile bottom nav — always includes Perfil as last tab */}
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-neutral-200 z-50 px-2 py-2">
          <div className="flex justify-around">
            {(() => {
              const perfilItem = NAV.find(i => i.href === '/dashboard/perfil');
              const others = NAV.filter(i => i.href !== '/dashboard/perfil').slice(0, 4);
              const mobileItems = perfilItem ? [...others, perfilItem] : NAV.slice(0, 5);
              return mobileItems.map(item => {
                const Icon = item.icon;
                const isCrearClase = item.href === '/dashboard/crear-clase';
                const active = !(isCrearClase && isEditingClass)
                  && (pathname === item.href || (item.href !== '/dashboard' && item.href !== '/dashboard/alumno' && pathname.startsWith(item.href)) || (item.href === '/dashboard/admin/resumen' && pathname.startsWith('/dashboard/admin')));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl transition-[background-color,color,transform] active:scale-90 ${
                      active ? 'bg-primary-bg text-primary' : 'text-neutral-400 active:text-primary'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="text-[11px] font-medium">{item.mobileLabel}</span>
                  </Link>
                );
              });
            })()}
          </div>
        </div>
        </>
      )}
    </>
  );
}
