'use client';
import { useRef, useState, useMemo, useCallback, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import SmartImage from '@/components/SmartImage';
import GoogleMap, { type MapPin } from '@/components/GoogleMap';
import { MapPin as MapPinIcon, Building2, X, ChevronRight, List, Navigation, MapPinOff, Loader2 } from 'lucide-react';
import { formatPrice, formatPriceShort, formatTimeSlots, calculateDistanceKm, formatDistance } from '@/lib/utils';
import { classUrl } from '@/lib/classes/helpers';
import { translateStyleName } from '@/lib/i18n/catalog';
import { useUserLocation } from '@/lib/hooks/useUserLocation';
import { trackSelectItem, trackSelectProfile } from '@/lib/analytics';
import type { DanceClass, Teacher } from '@/lib/types';

// Vista dividida tipo Airbnb: mapa real (un solo load de Maps JS por
// activación de esta vista, no por tarjeta — ver MapPreview.tsx para el
// patrón de costo cero usado en las tarjetas normales) + lista de clases y
// academias sincronizada con los pines. Reemplaza la antigua /mapa (CSS
// falso, sin academias) — ver app/mapa/page.tsx, que ahora redirige acá.
//
// Los pines llevan el precio (clases) o el nombre (academias) en una
// píldora — ver GoogleMap.tsx — y al hacer clic abren una tarjeta flotante
// sobre el mapa mismo (no solo resaltan el item en la lista lateral).
export default function ClasesMapView({
  classes,
  academias = [],
  onShowList,
  listName,
  recenterTrigger,
  onUserDrag,
  fallbackLocation,
}: {
  classes: DanceClass[];
  academias?: Teacher[];
  /** Below `lg` the list panel doesn't fit next to the map (see the grid
   * below), so it's dropped entirely there and this view is map-only — the
   * floating button (bottom, mobile-only) calls back up to the parent
   * (ClassBrowser) to switch to its own Lista view instead. Desktop is
   * unaffected: the list panel is always visible there regardless. */
  onShowList: () => void;
  /** Identifies this surface for trackSelectItem on the class links below
   * (popup + sidebar list) — see ClassBrowser, which passes `${listName}_mapa`. */
  listName: string;
  /** Trigger incremented when user re-selects or clicks a location search to refresh the view */
  recenterTrigger?: number;
  /** Callback fired when the user drags the map */
  onUserDrag?: () => void;
  /** Approximate fallback coordinates from GeoIP when user has no GPS */
  fallbackLocation?: { lat: number; lng: number } | null;
}) {
  const locale = useLocale();
  const t = useTranslations('catalog.mapView');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Hover en desktop solo resalta el pin (sin abrir tarjeta ni mover el
  // mapa) — el click sigue siendo el único gesto que selecciona de verdad.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // "Buscar al mover el mapa": la lista se recorta a lo que entra en el
  // viewport actual. `visibleIds` lo mantiene GoogleMap vía onVisibleChange
  // sólo cuando el checkbox está prendido (ver abajo).
  const [visibleIds, setVisibleIds] = useState<Set<string> | null>(null);
  const [searchOnMove, setSearchOnMove] = useState(true);

  // When filtered classes/academias change, reset visibleIds so the list
  // immediately displays the newly filtered results instead of stale bounds.
  const currentDataKey = `${classes.map(c => c.id).join(',')}|${academias.map(a => a.id).join(',')}`;
  const [prevDataKey, setPrevDataKey] = useState(currentDataKey);
  if (prevDataKey !== currentDataKey) {
    setPrevDataKey(currentDataKey);
    setVisibleIds(null);
  }

  // When user triggers a search refresh, reset bounds and selection
  const [prevRecenterTrigger, setPrevRecenterTrigger] = useState(recenterTrigger);
  if (prevRecenterTrigger !== recenterTrigger) {
    setPrevRecenterTrigger(recenterTrigger);
    setVisibleIds(null);
    setSelectedId(null);
  }

  const [isMapMoving, setIsMapMoving] = useState(false);
  const [isPending, startTransition] = useTransition();
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const {
    location: userLocation,
    status: userLocationStatus,
    permission: userLocationPermission,
    requestLocation,
  } = useUserLocation();

  // Siempre completos — alimentan los pines del mapa y el lookup de
  // renderPopup. Si esto se filtrara por zona, GoogleMap perdería del todo
  // los pines fuera de vista (su `pinsRef` solo conoce lo que le llega por
  // props) y un futuro pan de vuelta nunca podría volver a mostrarlos.
  const validClasses = useMemo(() => classes.filter(c => c.lat != null && c.lng != null), [classes]);
  const validAcademias = useMemo(() => academias.filter(a => a.venueLat != null && a.venueLng != null), [academias]);

  const classesWithDistance = useMemo(() => {
    return validClasses.map(c => {
      const distanceKm = userLocation ? calculateDistanceKm(userLocation.lat, userLocation.lng, c.lat!, c.lng!) : null;
      return {
        ...c,
        distanceKm,
        distanceStr: distanceKm != null ? formatDistance(distanceKm) : null,
      };
    });
  }, [validClasses, userLocation]);

  const academiasWithDistance = useMemo(() => {
    return validAcademias.map(a => {
      const distanceKm = userLocation ? calculateDistanceKm(userLocation.lat, userLocation.lng, a.venueLat!, a.venueLng!) : null;
      return {
        ...a,
        distanceKm,
        distanceStr: distanceKm != null ? formatDistance(distanceKm) : null,
      };
    });
  }, [validAcademias, userLocation]);

  const sortedClasses = useMemo(() => {
    if (!userLocation) return classesWithDistance;
    return [...classesWithDistance].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }, [classesWithDistance, userLocation]);

  const sortedAcademias = useMemo(() => {
    if (!userLocation) return academiasWithDistance;
    return [...academiasWithDistance].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }, [academiasWithDistance, userLocation]);

  const pins = useMemo<MapPin[]>(() => {
    const classPins: MapPin[] = validClasses.map(c => ({
      id: `clase-${c.id}`,
      lat: c.lat!,
      lng: c.lng!,
      title: c.title,
      kind: 'clase',
      photo: c.coverImage || undefined,
      pillLabel: formatPriceShort(c.priceType, c.offerPrice ?? c.price, c.currency, locale),
    }));
    const academiaPins: MapPin[] = validAcademias.map(a => ({
      id: `academia-${a.id}`,
      lat: a.venueLat!,
      lng: a.venueLng!,
      title: a.name,
      kind: 'academia',
      photo: a.photo || undefined,
      pillLabel: a.name.length > 18 ? `${a.name.slice(0, 17)}…` : a.name,
    }));
    return [...classPins, ...academiaPins];
  }, [validClasses, validAcademias, locale]);

  const handleVisibleChange = useCallback((nextVisible: Set<string>) => {
    startTransition(() => {
      setVisibleIds(prev => {
        if (prev && prev.size === nextVisible.size) {
          let same = true;
          for (const id of nextVisible) {
            if (!prev.has(id)) { same = false; break; }
          }
          if (same) return prev;
        }
        return nextVisible;
      });
    });
  }, []);

  // Recortados por zona visible — solo para las filas de la lista.
  // Cuando hay ubicación del usuario, las clases y academias se ordenan por proximidad.
  const zoneFilterActive = searchOnMove && visibleIds !== null;
  const listClasses = zoneFilterActive ? sortedClasses.filter(c => visibleIds!.has(`clase-${c.id}`)) : sortedClasses;
  const listAcademias = zoneFilterActive ? sortedAcademias.filter(a => visibleIds!.has(`academia-${a.id}`)) : sortedAcademias;

  function handlePinClick(id: string | null) {
    setSelectedId(id);
    if (id) itemRefs.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function handleSelectClass(cls: DanceClass) {
    trackSelectItem({ classId: cls.id, className: cls.title, classStyle: cls.style, teacherId: cls.teacher.id, listName });
  }

  function handleSelectAcademia(academia: Teacher) {
    trackSelectProfile({ role: 'academia', profileId: academia.id, profileName: academia.name, listName });
  }

  function renderPopup(pinId: string, close: () => void) {
    if (pinId.startsWith('clase-')) {
      const cls = sortedClasses.find(c => `clase-${c.id}` === pinId);
      if (!cls) return null;
      return (
        <div className="relative group">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              close();
            }}
            className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-white/90 hover:bg-white shadow-sm flex items-center justify-center text-neutral-500 hover:text-neutral-900 transition-colors active:scale-90"
            aria-label={t('close')}
          >
            <X className="w-4 h-4" />
          </button>

          <Link href={classUrl(cls)} onClick={() => handleSelectClass(cls)} className="block p-3">
            <div className="flex gap-3">
              <div className="relative w-28 shrink-0 rounded-lg overflow-hidden">
                <SmartImage src={cls.coverImage || '/logo.png'} alt={cls.title} fill sizes="112px" className="object-cover group-hover:scale-105 transition-transform duration-300" />
              </div>
              <div className="flex-1 min-w-0 flex flex-col pr-6">
                {(() => {
                  const mainLabel = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
                  const secLabels = (cls.secondaryStyles ?? []).map(s => translateStyleName(s, locale)).filter(Boolean);
                  const visibleSec = secLabels.slice(0, 2);
                  const extraSec = secLabels.length - visibleSec.length;
                  return (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] font-bold text-primary">{mainLabel}</span>
                      {visibleSec.map(label => (
                        <span key={label} className="text-[10px] font-medium bg-neutral-100 text-neutral-700 px-1.5 py-0.5 rounded-full">
                          {label}
                        </span>
                      ))}
                      {extraSec > 0 && (
                        <span className="text-[10px] font-semibold bg-neutral-100 text-neutral-600 px-1.5 py-0.5 rounded-full" title={secLabels.slice(2).join(', ')}>
                          +{extraSec}
                        </span>
                      )}
                    </div>
                  );
                })()}
                <h3 className="font-bold text-neutral-900 text-[14px] leading-snug line-clamp-2 mt-0.5 group-hover:text-primary transition-colors">{cls.title}</h3>
                <p className="text-[12px] text-neutral-600 mt-0.5">
                  {cls.teacher.name} · {cls.district}
                  {cls.distanceStr && (
                    <span className="text-primary font-semibold"> · {t('distanceAway', { distance: cls.distanceStr })}</span>
                  )}
                </p>
                <div className="mt-auto pt-1.5">
                  <span className="text-[14px] font-bold text-neutral-900">{formatPrice(cls.priceType, cls.offerPrice ?? cls.price, cls.currency, locale)}</span>
                  <p className="text-[11px] text-neutral-600 truncate">{formatTimeSlots(cls.timeSlots, locale).split(' | ')[0]}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-center gap-1 text-[12px] font-semibold text-primary group-hover:text-primary-dark pt-2.5 mt-2.5 border-t border-neutral-100">
              {t('viewClass')} <ChevronRight className="w-3.5 h-3.5" />
            </div>
          </Link>
        </div>
      );
    }

    const academia = sortedAcademias.find(a => `academia-${a.id}` === pinId);
    if (!academia) return null;
    return (
      <div className="relative group">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            close();
          }}
          className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-white/90 hover:bg-white shadow-sm flex items-center justify-center text-neutral-500 hover:text-neutral-900 transition-colors active:scale-90"
          aria-label={t('close')}
        >
          <X className="w-4 h-4" />
        </button>

        <Link href={`/academias/${academia.slug}`} onClick={() => handleSelectAcademia(academia)} className="block p-3">
          <div className="flex items-start gap-3 pr-6">
            <div className="relative w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-neutral-100 flex items-center justify-center">
              {academia.photo ? (
                <SmartImage src={academia.photo} alt={academia.name} fill sizes="56px" className="object-cover group-hover:scale-105 transition-transform duration-300" />
              ) : (
                <Building2 className="w-5 h-5 text-neutral-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <span className="badge-pink text-[10px]">{t('academyBadge')}</span>
              <h3 className="font-bold text-neutral-900 text-[14px] leading-snug mt-0.5 line-clamp-1 group-hover:text-primary transition-colors">{academia.name}</h3>
              <p className="text-[12px] text-neutral-600 mt-0.5">
                {academia.venueDistrict}
                {academia.distanceStr && (
                  <span className="text-primary font-semibold"> · {t('distanceAway', { distance: academia.distanceStr })}</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-1 text-[12px] font-semibold text-primary group-hover:text-primary-dark pt-2.5 mt-2.5 border-t border-neutral-100">
            {t('viewProfile')} <ChevronRight className="w-3.5 h-3.5" />
          </div>
        </Link>
      </div>
    );
  }

  if (pins.length === 0) {
    return (
      <div className="text-center py-24">
        <p className="text-4xl mb-4">🗺️</p>
        <h3 className="text-[20px] font-bold text-neutral-900 mb-2">{t('noLocationsTitle')}</h3>
        <p className="text-neutral-600 text-[14px] max-w-sm mx-auto">
          {t('noLocationsDescription')}
        </p>
      </div>
    );
  }

  const listEmpty = listClasses.length === 0 && listAcademias.length === 0;

  return (
    <div className="relative grid lg:grid-cols-[380px_1fr] gap-5 h-full lg:h-[calc(100vh-220px)] min-h-[380px] w-full">
      {/* Desktop-only — below `lg` this view is map-only (see `onShowList`
          doc comment above), so this whole panel is dropped there instead
          of being a second, redundant "list" behind a mobile sub-toggle. */}
      <div className="hidden lg:flex overflow-y-auto flex-col gap-3 pt-1.5 pr-1">
        {userLocationStatus === 'denied' && userLocationPermission === 'denied' && (
          // Bloqueado a nivel navegador: ya no vuelve a preguntar, así que un
          // "Reintentar" no haría nada. Se explica cómo desbloquearlo; el hook
          // detecta el cambio y recupera la ubicación solo.
          <div className="flex items-start gap-1.5 p-2.5 rounded-xl bg-neutral-50 text-neutral-700 text-[12px] border border-neutral-200">
            <MapPinOff className="w-3.5 h-3.5 shrink-0 mt-0.5 text-neutral-500" />
            <div>
              <p className="font-semibold">{t('locationBlockedTitle')}</p>
              <p className="text-neutral-500 mt-0.5">
                {t('locationBlockedHint')}
              </p>
            </div>
          </div>
        )}

        {userLocationStatus === 'denied' && userLocationPermission !== 'denied' && (
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-neutral-50 text-neutral-700 text-[12px] border border-neutral-200">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPinOff className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
              <span className="truncate">{t('locationDenied')}</span>
            </div>
            <button
              type="button"
              onClick={() => requestLocation(true)}
              className="text-primary font-bold hover:underline shrink-0 text-[12px] cursor-pointer"
            >
              {t('retry')}
            </button>
          </div>
        )}

        {userLocationStatus === 'prompting' && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50 text-blue-800 text-[12px] border border-blue-100">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-blue-600" />
            <span>{t('detectingLocation')}</span>
          </div>
        )}

        <div className="text-[13px] text-neutral-500 px-0.5 min-h-[24px] flex items-center justify-between">
          {isMapMoving || isPending ? (
            <div className="w-28 h-3.5 bg-neutral-200 rounded animate-pulse" />
          ) : (
            <>
              <p>
                <strong className="text-neutral-900">{listClasses.length + listAcademias.length}</strong>{' '}
                {zoneFilterActive
                  ? t('classesCountInArea', { count: listClasses.length + listAcademias.length })
                  : t('classesCount', { count: listClasses.length + listAcademias.length })}
              </p>
              {userLocation && (
                <span className="inline-flex items-center gap-1 text-[11px] leading-none font-bold text-blue-700 bg-blue-50 border border-blue-200/60 px-2.5 py-1 rounded-full shrink-0">
                  <Navigation className="w-3 h-3 text-blue-600 fill-blue-600 shrink-0" /> {t('nearYou')}
                </span>
              )}
            </>
          )}
        </div>

        {(isMapMoving || isPending) ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex gap-3 p-3 rounded-xl border border-neutral-100 animate-pulse bg-white">
                <div className="w-16 h-16 rounded-lg bg-neutral-200 shrink-0" />
                <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                  <div>
                    <div className="h-3.5 w-14 bg-neutral-200 rounded-full mb-1.5" />
                    <div className="h-4 w-3/4 bg-neutral-200 rounded mb-1" />
                    <div className="h-3 w-1/2 bg-neutral-100 rounded" />
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="h-3 w-20 bg-neutral-100 rounded" />
                    <div className="h-3.5 w-14 bg-neutral-200 rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : listEmpty ? (
          <div className="text-center py-10 px-4 animate-fade-in">
            <p className="text-[13px] text-neutral-500">{t('emptyArea')}</p>
            {sortedClasses.length > 0 && sortedClasses[0].distanceStr && (
              <p className="text-[12px] text-neutral-400 mt-1">
                {t('nearestClass', { distance: sortedClasses[0].distanceStr })}
              </p>
            )}
          </div>
        ) : (
          <>
            {listClasses.map(cls => {
              const id = `clase-${cls.id}`;
              return (
                <div
                  key={id}
                  ref={el => { if (el) itemRefs.current.set(id, el); }}
                  onClick={() => setSelectedId(id)}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(cur => (cur === id ? null : cur))}
                  className={`flex gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    selectedId === id ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0">
                    <SmartImage src={cls.coverImage || '/logo.png'} alt={cls.title} fill sizes="64px" className="object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    {(() => {
                      const mainLabel = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
                      const secLabels = (cls.secondaryStyles ?? []).map(s => translateStyleName(s, locale)).filter(Boolean);
                      const visibleSec = secLabels.slice(0, 2);
                      const extraSec = secLabels.length - visibleSec.length;
                      return (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-primary-dark bg-primary-bg px-2 py-0.5 rounded-full">{mainLabel}</span>
                          {visibleSec.map(label => (
                            <span key={label} className="text-[10px] font-medium text-neutral-700 bg-neutral-100 px-1.5 py-0.5 rounded-full">
                              {label}
                            </span>
                          ))}
                          {extraSec > 0 && (
                            <span className="text-[10px] font-semibold text-neutral-600 bg-neutral-100 px-1.5 py-0.5 rounded-full" title={secLabels.slice(2).join(', ')}>
                              +{extraSec}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    <Link href={classUrl(cls)} onClick={() => handleSelectClass(cls)} className="block font-bold text-neutral-900 text-[14px] leading-snug hover:underline line-clamp-1 mt-1">
                      {cls.title}
                    </Link>
                    <p className="text-[12px] text-neutral-500 mt-0.5">{cls.teacher.name}</p>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[12px] text-neutral-500 flex items-center gap-1 truncate mr-2">
                        <MapPinIcon className="w-3 h-3 shrink-0" /> {cls.district}
                        {cls.distanceStr && (
                          <span className="text-primary font-semibold shrink-0">· {t('distanceAway', { distance: cls.distanceStr })}</span>
                        )}
                      </span>
                      <span className="text-[12px] font-bold text-neutral-900 shrink-0">{formatPrice(cls.priceType, cls.price, cls.currency, locale)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
            {listAcademias.map(academia => {
              const id = `academia-${academia.id}`;
              return (
                <div
                  key={id}
                  ref={el => { if (el) itemRefs.current.set(id, el); }}
                  onClick={() => setSelectedId(id)}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(cur => (cur === id ? null : cur))}
                  className={`flex gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    selectedId === id ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-neutral-100 flex items-center justify-center">
                    {academia.photo ? (
                      <SmartImage src={academia.photo} alt={academia.name} fill sizes="64px" className="object-cover" />
                    ) : (
                      <Building2 className="w-5 h-5 text-neutral-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <Link href={`/academias/${academia.slug}`} onClick={() => handleSelectAcademia(academia)} className="font-bold text-neutral-900 text-[14px] leading-snug hover:underline line-clamp-1">
                      {academia.name}
                    </Link>
                    <span className="badge-pink text-[10px] mt-0.5 inline-block">{t('academyBadge')}</span>
                    <p className="text-[12px] text-neutral-500 flex items-center gap-1 mt-1 truncate">
                      <MapPinIcon className="w-3 h-3 shrink-0" /> {academia.venueDistrict}
                      {academia.distanceStr && (
                        <span className="text-primary font-semibold shrink-0">· {t('distanceAway', { distance: academia.distanceStr })}</span>
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="relative rounded-none lg:rounded-xl overflow-hidden border-0 lg:border lg:border-neutral-200 block h-full">
        <GoogleMap
          pins={pins}
          userLocation={userLocation}
          userLocationStatus={userLocationStatus}
          fallbackLocation={fallbackLocation}
          onLocateUser={() => requestLocation(true)}
          selectedPinId={selectedId}
          hoveredPinId={hoveredId}
          onPinClick={handlePinClick}
          onVisibleChange={handleVisibleChange}
          onMapMoving={setIsMapMoving}
          renderPopup={renderPopup}
          gestureHandling="greedy"
          recenterTrigger={recenterTrigger}
          onUserDrag={onUserDrag}
        />
        <label className="absolute left-3 top-3 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full border border-neutral-900 bg-white text-[12px] font-bold cursor-pointer shadow-[0_2px_8px_rgba(13,13,13,.1)]">
          <input
            type="checkbox"
            checked={searchOnMove}
            onChange={e => setSearchOnMove(e.target.checked)}
            className="w-[14px] h-[14px] accent-primary cursor-pointer"
          />
          {t('searchAsIMove')}
        </label>
      </div>

      {/* Botón flotante — solo mobile (el panel de la izquierda no existe
          ahí). Su contraparte simétrica es el botón "Mapa" que ClassBrowser
          muestra sobre su grilla normal cuando está en Lista — un solo
          botón por pantalla para cruzar a la otra vista. */}
      <button
        type="button"
        onClick={onShowList}
        className="lg:hidden fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-neutral-900 text-white text-[13px] font-semibold px-4 py-2.5 rounded-full shadow-lg active:scale-[0.97] transition-transform"
      >
        <List className="w-4 h-4" /> {t('listButton')}
      </button>
    </div>
  );
}
