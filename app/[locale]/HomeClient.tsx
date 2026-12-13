'use client';
import dynamic from 'next/dynamic';
import SmartImage from '@/components/SmartImage';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  Search, MapPin, ArrowRight, Star, CalendarCheck,
  MessageCircle, ChevronLeft, ChevronRight, Loader2, X, Clock,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AdSlot from '@/components/ads/AdSlot';
import { hasAdSpace } from '@/lib/ads/config';
import { useAdsConfig } from '@/lib/ads/client-context';
import ClassCard from '@/components/ClassCard';
import { TopAnnouncementRibbon, BottomSignupRibbon } from '@/components/HomeRibbons';
import { translateStyleName } from '@/lib/i18n/catalog';
import { createClient } from '@/lib/supabase/client';
import { withPublicProfilesFallback } from '@/lib/profiles/publicView';
import HomeCompactSearch from '@/components/home/HomeCompactSearch';
import HomeFeatureCards from '@/components/home/HomeFeatureCards';
import type { BlogHighlight } from '@/lib/blog/highlight';
import { trackAuthCtaClick, trackSearch, trackSelectProfile, trackRecentSearchAdded, trackRecentSearchClicked } from '@/lib/analytics';
import { recordRecentSearch, getRecentSearches, type RecentSearch } from '@/lib/recentSearches';
import { resolveSearch } from '@/lib/search/resolveSearch';
import { startRouteProgress } from '@/lib/navigation/progress';
import type { AiSuggestions } from '@/lib/search/catalogSignals';
import { useDelayedUnmount } from '@/lib/hooks/useDelayedUnmount';
import { useRotatingPlaceholder } from '@/lib/hooks/useRotatingPlaceholder';
import { FALLBACK_CATEGORY_IMAGES, CATEGORY_GRADIENTS } from '@/lib/catalog/styleImages';
import type { DanceClass, DanceStyle, Teacher, DbDanceStyle, StyleTranslations } from '@/lib/types';
import type { HomeStats } from '@/lib/stats/queries';

export type SearchClass   = { id: string; slug: string; title: string; type: string; class_styles: { is_main: boolean; dance_styles: { name: string; slug: string; translations?: StyleTranslations | null } | null }[] | null };
export type SearchProfile = { id: string; slug: string; name: string; role: string; photo_url: string | null };

export function getMainStyle(cls: SearchClass) {
  const styleRow = cls.class_styles?.find(s => s.is_main) ?? cls.class_styles?.[0];
  return styleRow?.dance_styles ?? null;
}

// Estilo compartido por los dos campos-botón del buscador mobile (F1).
const MOBILE_SEARCH_TRIGGER_CLASS = 'w-full flex items-center gap-3 border border-neutral-200 rounded-2xl px-4 py-3 text-left cursor-pointer transition-[background-color,border-color,transform] duration-150 hover:border-neutral-300 active:scale-[0.98] active:bg-primary-bg active:border-primary/30';

const AVATAR_PALETTE = [
  { bg: 'bg-primary-bg',     text: 'text-primary' },
  { bg: 'bg-blue-pastel-bg', text: 'text-blue-pastel-dark' },
  { bg: 'bg-green-bg',       text: 'text-green-dark' },
  { bg: 'bg-yellow-bg',      text: 'text-yellow-dark' },
];

// ── Props ─────────────────────────────────────────────────────────────────
interface FeaturedCategory {
  style:   DanceStyle;
  styleTranslations?: StyleTranslations;
  classes: DanceClass[];
}

interface Props {
  recommendedClasses:     DanceClass[];
  featuredCategories:     FeaturedCategory[];
  initialTeachers:        Teacher[];
  initialAcademias:       Teacher[];
  danceStyles:            DbDanceStyle[];
  danceStylesWithClasses: DbDanceStyle[];
  stats:                  HomeStats;
  userRole:               'alumno' | 'profesor' | 'academia' | null;
  /** Sugerencias del buscador con IA salidas del catálogo real; si falta, se usan los textos base. */
  aiSuggestions?:         AiSuggestions;
  /** Clases dictadas por profesoras (etiquetadas por un admin). null/undefined = no mostrar la sección. */
  womenTeachersClassCount?: number | null;
  /** Último artículo publicado del blog para la tarjeta que invita a leerlo. null = no mostrar. */
  blogHighlight?: BlogHighlight | null;
}

// ── Featured category row (e.g. Heels, Contemporáneo) ────────────────────
// Each row owns its own scroll ref, so this can't be inlined in a .map() —
// hooks can't be called a variable number of times in a loop body.
// Exported for unit testing.
// Tarjeta final de los carruseles en mobile: reemplaza al botón "Ver todas las clases" de ancho completo.
function SeeAllTile({ href }: { href: string }) {
  const t = useTranslations('home');
  return (
    <Link
      href={href}
      prefetch={false}
      className="md:hidden shrink-0 self-start w-[120px] h-[189px] rounded-2xl border border-neutral-200 bg-white flex flex-col items-center justify-center gap-2 text-center active:scale-[0.97] transition-transform"
      style={{ scrollSnapAlign: 'start' }}
    >
      <span className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center">
        <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
      </span>
      <span className="text-[13.5px] font-extrabold leading-tight text-neutral-900 px-2">{t('recommended.seeAllClasses')}</span>
    </Link>
  );
}

export function FeaturedCategoryRow({ style, styleTranslations, classes }: FeaturedCategory) {
  const t = useTranslations('home');
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);
  if (classes.length === 0) return null;

  const displayStyle = translateStyleName({ name: style, translations: styleTranslations }, locale);

  return (
    <section className="bg-white py-6 md:py-16 border-t border-neutral-100">
      <div className="max-w-[1200px] mx-auto px-4 md:px-6">
        <div className="flex items-end justify-between gap-6 mb-3 md:mb-7 flex-wrap">
          <div>
            <h2 className="text-[20px] md:text-[27px] font-extrabold text-neutral-900 tracking-tight">{displayStyle}</h2>
            <p className="hidden md:block text-neutral-600 text-[15px] mt-1">{t('featuredRow.subtitle', { style: displayStyle })}</p>
          </div>
          <div className="flex items-center gap-3">
            <Link href={`/clases?style=${encodeURIComponent(style)}`} prefetch={false} className="inline-flex items-center gap-1 text-[15px] font-semibold text-primary hover:text-primary-dark transition-colors whitespace-nowrap">
              {t('featuredRow.seeAll')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <div className="hidden sm:flex items-center gap-2">
              <button
                onClick={() => scrollRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
                className="w-10 h-10 rounded-full border border-neutral-200 bg-white flex items-center justify-center hover:bg-primary-bg hover:border-primary transition-colors duration-150 ease-out active:scale-90"
                aria-label={t('recommended.prev')}
              >
                <ChevronLeft className="w-4.5 h-4.5 text-neutral-700" />
              </button>
              <button
                onClick={() => scrollRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
                className="w-10 h-10 rounded-full border border-neutral-200 bg-white flex items-center justify-center hover:bg-primary-bg hover:border-primary transition-colors duration-150 ease-out active:scale-90"
                aria-label={t('recommended.next')}
              >
                <ChevronRight className="w-4.5 h-4.5 text-neutral-700" />
              </button>
            </div>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex gap-3 md:gap-4 overflow-x-auto pb-3 pt-1 -mx-4 px-4 md:mx-0 md:px-0 scroll-pl-4 md:scroll-pl-0"
          style={{ scrollbarWidth: 'none', scrollSnapType: 'x mandatory', msOverflowStyle: 'none' } as React.CSSProperties}
        >
          {classes.map(cls => (
            <div key={cls.id} className="shrink-0 w-[252px] md:w-80" style={{ scrollSnapAlign: 'start' }}>
              <ClassCard cls={cls} compact mobileLayout="carousel" listName={`home_featured_${style}`} />
            </div>
          ))}
          <SeeAllTile href={`/clases?style=${encodeURIComponent(style)}`} />
        </div>
      </div>
    </section>
  );
}

const MobileStyleSearchOverlay = dynamic(
  () => import('@/components/home/MobileSearchOverlays').then(m => m.MobileStyleSearchOverlay),
  { ssr: false }
);

const MobileCitySearchOverlay = dynamic(
  () => import('@/components/home/MobileSearchOverlays').then(m => m.MobileCitySearchOverlay),
  { ssr: false }
);

// ── Page ──────────────────────────────────────────────────────────────────
export default function HomeClient({ recommendedClasses, featuredCategories, initialTeachers, initialAcademias = [], danceStyles, danceStylesWithClasses, stats, userRole, aiSuggestions, womenTeachersClassCount, blogHighlight }: Props) {
  const t = useTranslations('home');
  const locale = useLocale();
  const adsConfig = useAdsConfig();
  const aiPlaceholders = useMemo(() => t.raw('search.aiPlaceholders') as string[], [t]);
  const classicPlaceholders = useMemo(() => t.raw('search.classicPlaceholders') as string[], [t]);
  const fallbackQuickPrompts = useMemo(() => t.raw('search.aiFallbackPrompts') as string[], [t]);
  const aiQuickPrompts = useMemo(() => {
    if (locale === 'es' && aiSuggestions?.quickPrompts && aiSuggestions.quickPrompts.length > 0) {
      return aiSuggestions.quickPrompts.slice(0, 5);
    }
    return fallbackQuickPrompts.slice(0, 5);
  }, [locale, aiSuggestions, fallbackQuickPrompts]);
  const howItWorks = useMemo(() => [
    { step: '1', Icon: Search,        title: t('howItWorks.step1Title'), desc: t('howItWorks.step1Desc') },
    { step: '2', Icon: CalendarCheck, title: t('howItWorks.step2Title'), desc: t('howItWorks.step2Desc') },
    { step: '3', Icon: MessageCircle, title: t('howItWorks.step3Title'), desc: t('howItWorks.step3Desc') },
  ], [t]);
  const router = useRouter();
  const [query, setQuery]         = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  // Solo mientras navigateSearch() espera a resolveSearch() (un round-trip
  // corto a profiles) — evita un doble submit mientras decide a dónde ir.
  const [isResolvingSearch, setIsResolvingSearch] = useState(false);
  const [isNavigating, startTransition] = useTransition();
  const isLoading = isResolvingSearch || isNavigating;
  const [activePrompt, setActivePrompt] = useState<string | null>(null);
  const effectivePrompt = isLoading ? activePrompt : null;

  // Modo de búsqueda: siempre Búsqueda con IA por defecto
  const [isAiMode, setIsAiMode] = useState(true);
  useEffect(() => {
    try {
      localStorage.removeItem('kynea_search_ai_mode');
    } catch {}
  }, []);

  const toggleAiMode = () => {
    setIsAiMode(prev => !prev);
  };

  // Overlay de búsqueda a pantalla completa en mobile (patrón VRBO: tocar
  // un campo abre pantalla completa en vez de un dropdown chico). Un
  // useDelayedUnmount por overlay (mismo patrón que ya usa Header.tsx) en
  // vez de una sola bandera + ref "recordando" cuál estaba abierto.
  const [mobileSearch, setMobileSearch] = useState<null | 'style' | 'city'>(null);
  const shouldRenderStyleSearch = useDelayedUnmount(mobileSearch === 'style', 200);
  const shouldRenderCitySearch = useDelayedUnmount(mobileSearch === 'city', 200);

  // Pausar animaciones del placeholder brevemente durante la carga inicial
  const [isRotatingReady, setIsRotatingReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsRotatingReady(true), 800);
    return () => clearTimeout(timer);
  }, []);

  const isPlaceholderPaused = !isRotatingReady || isSearchFocused || query.trim().length > 0 || mobileSearch !== null;
  const rotatingPlaceholder = useRotatingPlaceholder(
    isAiMode ? aiPlaceholders : classicPlaceholders,
    isPlaceholderPaused
  );

  // Home category strip: estilos destacados desde BD (ya vienen ordenados
  // alfabéticamente por nombre). Fallback a los primeros 9 si ninguno está marcado.
  const displayedCategories = useMemo(() => {
    const featured = danceStyles.filter(s => s.is_featured === true);
    return featured.length > 0 ? featured : danceStyles.slice(0, 9);
  }, [danceStyles]);

  // Read only on mount (client-only, localStorage) — never during SSR, to
  // avoid a hydration mismatch. Empty on first paint is correct: it just
  // means this device has no recent-search history yet.
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  useEffect(() => {
    Promise.resolve().then(() => setRecentSearches(getRecentSearches()));
  }, []);

  // ── Search autocomplete ──
  const [suggestions, setSuggestions]       = useState<{ classes: SearchClass[]; profiles: SearchProfile[] }>({ classes: [], profiles: [] });
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching]       = useState(false);
  const [activeOptionIndex, setActiveOptionIndex] = useState(-1);
  const searchRef = useRef<HTMLDivElement>(null);

  // Desktop: cuando el buscador del hero sale por arriba de la pantalla, el
  // Header pasa a barra blanca fija con una versión compacta del buscador.
  // El margen de -64px es la altura del Header: se activa justo cuando el
  // buscador queda detrás de él. En mobile el hero está oculto (display:none),
  // su top es 0 y nunca se activa.
  const heroSearchRef = useRef<HTMLDivElement>(null);
  const [heroSearchOut, setHeroSearchOut] = useState(false);
  useEffect(() => {
    const el = heroSearchRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setHeroSearchOut(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { rootMargin: '-64px 0px 0px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const activeSuggestions = !isAiMode && query.trim().length >= 2 ? suggestions : { classes: [] as SearchClass[], profiles: [] as SearchProfile[] };

  // ── Ciudad (segundo campo del buscador) — filtro cliente sobre
  // stats.cityNames (ya viene de fetchHomeStats), sin query nueva.
  const [city, setCity] = useState('');



  // Bloqueo de scroll en body mientras el overlay mobile esté abierto
  useEffect(() => {
    if (mobileSearch) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [mobileSearch]);

  useEffect(() => {
    if (isAiMode) return;

    const q = query.trim();
    if (q.length < 2) return;

    let active = true;
    const safeQ = q.replace(/[,()%_\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (safeQ.length < 2) return;

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const supabase = createClient();
        const [{ data: classes }, { data: profiles }] = await Promise.all([
          supabase
            .from('classes')
            .select('id, slug, title, type, class_styles(is_main, dance_styles(name, slug, translations))')
            .eq('status', 'published')
            .or('end_date.is.null,end_date.gte.today')
            .ilike('title', `%${safeQ}%`)
            .limit(4),
          withPublicProfilesFallback(source =>
            supabase
              .from(source)
              .select('id, slug, name, role, photo_url')
              .in('role', ['profesor', 'academia'])
              .ilike('name', `%${safeQ}%`)
              .limit(3),
          ),
        ]);
        if (active) {
          setSuggestions({
            classes: (classes as unknown as SearchClass[]) ?? [],
            profiles: profiles ?? [],
          });
          setShowSuggestions(true);
        }
      } catch {
        if (active) {
          setSuggestions({ classes: [], profiles: [] });
        }
      } finally {
        if (active) {
          setIsSearching(false);
        }
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, isAiMode]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
        setActiveOptionIndex(-1);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // ── Teachers carousel ──
  const teachersScrollRef = useRef<HTMLDivElement>(null);
  const academiasScrollRef = useRef<HTMLDivElement>(null);

  // ── Carousel auto-scroll ──
  const carouselRef = useRef<HTMLDivElement>(null);
  const carouselPausedRef = useRef(false);
  const mobileSearchRef = useRef(mobileSearch);
  mobileSearchRef.current = mobileSearch;
  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;
    let interval: NodeJS.Timeout | null = null;
    const timeout = setTimeout(() => {
      interval = setInterval(() => {
        if (carouselPausedRef.current || mobileSearchRef.current !== null) return;
        if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 10) {
          el.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          el.scrollBy({ left: 320, behavior: 'smooth' });
        }
      }, 3500);
    }, 4000);
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  const numClasses = activeSuggestions.classes.length;
  const numProfiles = activeSuggestions.profiles.length;
  const hasSuggestions = numClasses > 0 || numProfiles > 0;
  const totalSearchOptions = hasSuggestions ? numClasses + numProfiles + 1 : 0;

  // Confirmar la búsqueda (botón "Buscar" / Enter sin sugerencia resaltada)
  // — a diferencia de clickear una sugerencia del dropdown, acá no sabemos
  // de antemano a qué apunta el texto. Antes, esto SIEMPRE mandaba a
  // /clases?q=texto (que solo filtra por título de clase) sin importar si el
  // texto era en realidad un profesor o academia — buscar "Zeus" daba
  // "0 clases" aunque el dropdown ya lo había encontrado segundos antes.
  // resolveSearch decide el destino real; ver lib/search/resolveSearch.ts.
  const navigateSearch = async (overrideQuery?: string | React.MouseEvent | React.FormEvent) => {
    const rawQuery = typeof overrideQuery === 'string' ? overrideQuery : query;
    const trimmedQuery = rawQuery.trim();
    const trimmedCity = city.trim();
    if (typeof overrideQuery === 'string') {
      setQuery(overrideQuery);
    }
    if (trimmedQuery || trimmedCity) trackSearch({ searchTerm: trimmedQuery, city: trimmedCity });
    setShowSuggestions(false);
    setActiveOptionIndex(-1);
    setMobileSearch(null);

    if (!trimmedQuery) {
      const params = new URLSearchParams();
      if (trimmedCity) params.set('city', trimmedCity);
      startRouteProgress();
      startTransition(() => {
        router.push(`/clases${params.size ? `?${params.toString()}` : ''}`);
      });
      return;
    }

    // Si el modo IA está activo, navegar con transición a /resultados (activa feedback inmediato y streaming)
    if (isAiMode) {
      const params = new URLSearchParams({ q: trimmedQuery });
      startTransition(() => {
        router.push(`/resultados?${params.toString()}`);
      });
      return;
    }

    setIsResolvingSearch(true);
    const resolution = await resolveSearch(trimmedQuery, danceStyles).catch(
      () => ({ type: 'ambiguous' as const })
    );

    if (resolution.type === 'style') {
      const params = new URLSearchParams({ style: resolution.styleName });
      if (trimmedCity) params.set('city', trimmedCity);
      const href = `/clases?${params.toString()}`;
      // Solo se guarda como "búsqueda reciente" si de verdad hay algo que
      // mostrar ahora mismo — un estilo real pero sin clases publicadas no
      // cuenta como búsqueda exitosa (igual navega ahí, solo no se recuerda).
      if (resolution.hasResults) {
        recordRecentSearch({ query: trimmedQuery, href, resultLabel: resolution.styleName });
        trackRecentSearchAdded({ query: trimmedQuery, classId: '', classStyle: resolution.styleName });
      }
      startRouteProgress();
      startTransition(() => {
        router.push(href);
      });
      return;
    }

    if (resolution.type === 'profile') {
      const href = resolution.role === 'academia' ? `/academias/${resolution.slug}` : `/profesores/${resolution.slug}`;
      recordRecentSearch({ query: trimmedQuery, href, resultLabel: resolution.name });
      trackRecentSearchAdded({ query: trimmedQuery, classId: '', classStyle: '' });
      startRouteProgress();
      startTransition(() => {
        router.push(href);
      });
      return;
    }

    // Ambiguo (parcial, varios tipos, o sin match) — agrupado por tipo,
    // nunca un "Sin resultados" genérico como el /clases?q= de antes. Acá
    // todavía no sabemos si /resultados tendrá algo que mostrar (esa cuenta
    // la hace la propia página con los datos que ya carga) — ResultadosClient
    // es quien decide si esto cuenta como "búsqueda exitosa" y la guarda.
    const params = new URLSearchParams({ q: trimmedQuery });
    if (trimmedCity) params.set('city', trimmedCity);
    const href = `/resultados?${params.toString()}`;
    startTransition(() => {
      router.push(href);
    });
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigateSearch();
  };

  const handleQueryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isAiMode) {
      if (e.key === 'Enter') {
        e.preventDefault();
        navigateSearch();
      }
      return;
    }

    if (!showSuggestions && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setShowSuggestions(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalSearchOptions > 0) {
        setActiveOptionIndex(prev => (prev + 1) % totalSearchOptions);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalSearchOptions > 0) {
        setActiveOptionIndex(prev => (prev <= 0 ? totalSearchOptions - 1 : prev - 1));
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
      setActiveOptionIndex(-1);
    } else if (e.key === 'Enter') {
      if (showSuggestions && activeOptionIndex >= 0) {
        e.preventDefault();
        if (activeOptionIndex < numClasses) {
          goToClass(activeSuggestions.classes[activeOptionIndex]);
        } else if (activeOptionIndex < numClasses + numProfiles) {
          goToProfile(activeSuggestions.profiles[activeOptionIndex - numClasses]);
        } else {
          navigateSearch();
        }
      }
    }
  };

  // Compartidos entre el dropdown desktop y el overlay mobile (G2): cierran
  // ambas UIs de búsqueda además de navegar.
  function goToClass(cls: SearchClass) {
    const mainStyle = getMainStyle(cls);
    const categorySlug = mainStyle?.slug || 'clase';
    const trimmedQuery = query.trim();
    const href = `/${categorySlug}/${cls.type}/${cls.slug}`;
    if (trimmedQuery) {
      recordRecentSearch({ query: trimmedQuery, href, resultLabel: cls.title });
      trackRecentSearchAdded({ query: trimmedQuery, classId: cls.id, classStyle: mainStyle?.name ?? '' });
    }
    router.push(href);
    setShowSuggestions(false);
    setActiveOptionIndex(-1);
    setMobileSearch(null);
  }
  function goToProfile(p: SearchProfile) {
    trackSelectProfile({
      role: p.role === 'academia' ? 'academia' : 'profesor',
      profileId: p.id, profileName: p.name, listName: 'home_search_autocomplete',
    });
    const trimmedQuery = query.trim();
    const href = p.role === 'academia' ? `/academias/${p.slug}` : `/profesores/${p.slug}`;
    if (trimmedQuery) {
      recordRecentSearch({ query: trimmedQuery, href, resultLabel: p.name });
      trackRecentSearchAdded({ query: trimmedQuery, classId: '', classStyle: '' });
    }
    router.push(href);
    setShowSuggestions(false);
    setActiveOptionIndex(-1);
    setMobileSearch(null);
  }
  function pickStyle(name: string) {
    setQuery(name);
    setShowSuggestions(false);
    setActiveOptionIndex(-1);
    setMobileSearch(null);
  }
  function pickCity(name: string) {
    setCity(name);
    setMobileSearch(null);
  }

  return (
    <main id="main-content" className="min-h-screen bg-white">
      <TopAnnouncementRibbon />

      {/* ── HERO — desktop (A1) ── */}
      <div className="hidden md:block relative bg-[#1A1A19] min-h-[400px] z-20">
        <div className="absolute inset-0 overflow-hidden">
          <picture className="w-full h-full">
            <source media="(max-width: 767px)" srcSet="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
            <source media="(min-width: 768px)" srcSet="/Background.webp" />
            <img
              src="/Background.webp"
              alt={t('hero.imageAlt')}
              width={1440}
              height={700}
              decoding="sync"
              className="w-full h-full object-cover"
              style={{ objectPosition: '50% 0%' }}
            />
          </picture>
          <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(13,13,13,.55) 0%, rgba(13,13,13,.35) 38%, rgba(13,13,13,.72) 100%)' }} />
          <div className="absolute inset-0" style={{ background: 'linear-gradient(100deg, rgba(138,17,188,.30) 0%, rgba(13,13,13,0) 55%)' }} />
        </div>

        <Header
          transparent
          homeNav
          compact={heroSearchOut}
          compactSearch={
            <HomeCompactSearch
              value={query}
              onChange={setQuery}
              onSubmit={navigateSearch}
              isAiMode={isAiMode}
              isLoading={isLoading}
              placeholder={isAiMode ? (rotatingPlaceholder || t('search.aiLabel')) : t('search.classicPlaceholder')}
            />
          }
        />

        <div className="relative z-10 max-w-[1240px] mx-auto px-6 pt-[84px] text-center">
          <h1 className="font-black text-[52px] leading-[1.08] tracking-[-0.03em] text-white mb-4">
            {t('hero.title')}
          </h1>
          <p className="text-[17px] text-white/80 max-w-[700px] mx-auto mb-10 leading-relaxed">
            {t('hero.subtitle')}
          </p>
        </div>

        <div ref={heroSearchRef} className="relative z-20 max-w-[880px] mx-auto px-6">
          <div className="relative group">
            <div
              aria-hidden="true"
              className="absolute -inset-[3.5px] rounded-[30px] ai-border-gradient animate-ai-shimmer blur-lg opacity-75 pointer-events-none"
            />
            <div className="relative p-[2.5px] rounded-[26px] ai-border-gradient animate-ai-shimmer shadow-[0_16px_48px_rgba(0,0,0,0.4)] overflow-hidden">
              {/* Barra de progreso fluida superior durante búsqueda inteligente */}
              {isLoading && (
                <div className="absolute top-0 left-6 right-6 h-[2.5px] bg-primary/10 rounded-full overflow-hidden z-30">
                  <div className="h-full w-1/3 bg-gradient-to-r from-primary via-purple-500 to-pink-500 rounded-full animate-indeterminate" />
                </div>
              )}
              <form
                onSubmit={handleSearch}
                className="w-full bg-white rounded-[23.5px] p-2 flex items-center gap-3 transition-all relative"
              >
                <div className="pl-3.5 shrink-0">
                  <Search className="w-5 h-5 text-primary shrink-0" />
                </div>

                <div className="text-left min-w-0 flex-1 py-1">
                  <p className="text-[11.5px] leading-[15px] font-bold text-primary select-none truncate">
                    {t('search.aiLabel')}
                  </p>
                  <input
                    type="text"
                    disabled={isLoading}
                    placeholder={isSearchFocused ? '' : rotatingPlaceholder}
                    value={query}
                    onChange={e => { setQuery(e.target.value); setActiveOptionIndex(-1); }}
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => setIsSearchFocused(false)}
                    onKeyDown={handleQueryKeyDown}
                    className="w-full text-[15px] md:text-[16px] placeholder:text-[13.5px] md:placeholder:text-[15px] font-normal leading-[22px] text-neutral-900 placeholder:text-neutral-400 outline-none bg-transparent truncate mt-0.5 disabled:cursor-wait"
                  />
                </div>

                {query.length > 0 && !isSearching && !isLoading && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => { setQuery(''); setActiveOptionIndex(-1); }}
                    aria-label={t('search.clear')}
                    className="text-neutral-400 hover:text-neutral-600 p-1.5 rounded-full transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="shrink-0 font-black text-[15px] px-8 py-3.5 rounded-2xl cursor-pointer transition-all active:scale-[0.98] disabled:opacity-85 disabled:cursor-wait text-white bg-primary hover:bg-primary-dark shadow-xs inline-flex items-center gap-2"
                >
                  {isLoading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>{isLoading ? t('search.submitting') : t('search.submit')}</span>
                </button>
              </form>
            </div>
          </div>

          {/* Sugerencias rápidas: Línea 1 (encabezado) / Línea 2 (frases) */}
          {aiQuickPrompts.length > 0 && (
            <div className="mt-4 space-y-2 text-left">
              <div className="flex items-center gap-1.5 px-1">
                <span className="text-white/85 font-semibold text-[13px] tracking-wide">
                  {t('search.quickPromptsTitle')}
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 [mask-image:linear-gradient(to_right,black_calc(100%-48px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,black_calc(100%-48px),transparent_100%)]">
                {aiQuickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setActivePrompt(prompt);
                      setQuery(prompt);
                      trackSearch({ searchTerm: prompt, city: '' });
                      const params = new URLSearchParams({ q: prompt });
                      startTransition(() => {
                        router.push(`/resultados?${params.toString()}`);
                      });
                    }}
                    className={`shrink-0 backdrop-blur-md border shadow-xs rounded-full px-3.5 py-1.5 transition-all text-[12.5px] font-medium cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 disabled:cursor-wait ${
                      effectivePrompt === prompt
                        ? 'bg-white/40 border-white text-white animate-pulse'
                        : 'bg-white/20 hover:bg-white/30 active:bg-white/40 border-white/30 hover:border-white/45 text-white disabled:opacity-40'
                    }`}
                  >
                    {effectivePrompt === prompt && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-white" />
                    )}
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="relative z-10 max-w-[880px] mx-auto px-6 text-center mt-[22px] pb-9">
          <Link href="/clases" prefetch={false} className="inline-flex items-center gap-2 font-bold text-[14.5px] text-white underline underline-offset-4 hover:text-white/80 transition-colors">
            {t('hero.exploreAll')}
            <ArrowRight className="w-[15px] h-[15px]" />
          </Link>
        </div>
      </div>

      {/* ── HERO — mobile (F1) ── */}
      <div className="md:hidden bg-white">
        <Header transparent homeNav />

        <div className="relative overflow-hidden pb-7 min-h-[380px]">
          <picture className="absolute inset-0 w-full h-full">
            <source media="(min-width: 768px)" srcSet="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
            <source media="(max-width: 767px)" srcSet="/Background-Mobile.webp" />
            <img
              src="/Background-Mobile.webp"
              alt={t('hero.imageAlt')}
              width={360}
              height={540}
              decoding="sync"
              className="absolute inset-0 w-full h-full object-cover"
              style={{ objectPosition: '55% 25%' }}
            />
          </picture>
          <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(13,13,13,.5) 0%, rgba(13,13,13,.15) 45%, rgba(13,13,13,0) 100%)' }} />

          <div className="relative z-10 px-6 pt-10">
            <h1 className="font-black text-[30px] leading-[1.1] tracking-[-0.03em] text-white">
              {t('hero.titleMobileLine1')}<br />{t('hero.titleMobileLine2')}<br />{t('hero.titleMobileLine3')}
            </h1>
          </div>

          <div className="relative z-10 mx-5 mt-7">
            <div className="bg-white rounded-[24px] p-4 shadow-xl border border-neutral-100 flex flex-col gap-2.5">
              <div className="p-[2.5px] rounded-[18px] ai-border-gradient animate-ai-shimmer">
                <button
                  type="button"
                  onClick={() => setMobileSearch('style')}
                  className="w-full flex items-center gap-3 bg-white rounded-[15.5px] px-3.5 py-2.5 text-left cursor-pointer transition-all active:scale-[0.99]"
                >
                    {isLoading ? (
                      <Loader2 className="w-[19px] h-[19px] text-primary shrink-0 animate-spin" />
                    ) : (
                      <Search className="w-[19px] h-[19px] text-primary shrink-0" />
                    )}
                    <div className="min-w-0 flex-1 min-h-[38px]">
                      <p className={`text-[11.5px] leading-[16px] font-bold ${isAiMode ? 'text-primary' : 'text-neutral-900'}`}>
                        {isAiMode ? t('search.aiLabel') : t('search.classicStyleLabel')}
                      </p>
                      <p className="text-[13px] sm:text-[14px] leading-[19px] mt-0.5 truncate">
                        {query
                          ? <span className="text-neutral-900">{query}</span>
                          : <span className="text-neutral-500">{rotatingPlaceholder}</span>
                        }
                      </p>
                    </div>
                  </button>
                </div>

                {!isAiMode && (
                  <button type="button" onClick={() => setMobileSearch('city')}
                    className={MOBILE_SEARCH_TRIGGER_CLASS}>
                    <MapPin className="w-[19px] h-[19px] text-primary shrink-0" />
                    <div className="min-w-0 flex-1 min-h-[38px]">
                      <p className="text-[11.5px] leading-[16px] font-bold text-neutral-900">{t('search.classicCityLabel')}</p>
                      <p className="text-[15px] leading-[20px] text-neutral-900 mt-0.5 truncate">
                        {city || t('search.classicCityPlaceholder')}
                      </p>
                    </div>
                  </button>
                )}

                <button
                  type="submit"
                  onClick={navigateSearch}
                  disabled={isLoading}
                  className="w-full font-black text-[15.5px] text-white rounded-full py-3.5 mt-1.5 cursor-pointer transition-[background-color,transform,box-shadow] duration-150 active:scale-[0.97] disabled:opacity-75 disabled:cursor-wait flex items-center justify-center bg-primary hover:bg-primary-dark active:bg-primary-dark shadow-[0_6px_16px_rgba(138,17,188,.35)] active:shadow-[0_2px_6px_rgba(138,17,188,.3)]"
                >
                  <span>{isLoading ? t('search.submitting') : t('search.submit')}</span>
                </button>

                <Link href="/clases" prefetch={false} className="block text-center font-bold text-[13.5px] text-primary mt-1 py-1 active:opacity-60 transition-opacity">
                  {t('hero.exploreShort')}
                </Link>
              </div>
            </div>
          </div>
        </div>

      {/* ── Overlay mobile: buscador de estilo (G2) ── */}
      {shouldRenderStyleSearch && (
        <MobileStyleSearchOverlay
          key={mobileSearch === 'style' ? 'style-open' : 'style-closed'}
          isOpen={mobileSearch === 'style'}
          shouldRender={shouldRenderStyleSearch}
          initialQuery={query}
          isAiMode={isAiMode}
          quickPrompts={aiQuickPrompts}
          toggleAiMode={toggleAiMode}
          isLoading={isLoading}
          danceStylesWithClasses={danceStylesWithClasses}
          onClose={(finalQuery) => {
            setQuery(finalQuery);
            setMobileSearch(null);
          }}
          onSearch={(finalQuery) => {
            navigateSearch(finalQuery);
          }}
          pickStyle={pickStyle}
          goToClass={goToClass}
          goToProfile={goToProfile}
          rotatingPlaceholder={rotatingPlaceholder}
        />
      )}

      {/* ── Overlay mobile: buscador de ciudad (G3) ── */}
      {shouldRenderCitySearch && (
        <MobileCitySearchOverlay
          key={mobileSearch === 'city' ? 'city-open' : 'city-closed'}
          isOpen={mobileSearch === 'city'}
          shouldRender={shouldRenderCitySearch}
          initialCity={city}
          cityNames={stats.cityNames}
          onClose={(finalCity) => {
            setCity(finalCity);
            setMobileSearch(null);
          }}
          onPickCity={pickCity}
        />
      )}

      {/* ── CATEGORÍAS ── */}
      <section className="bg-white py-8">
        <div className="max-w-[1200px] mx-auto px-6">
          <div className="flex items-end justify-between mb-4">
            <h2 className="text-[22px] font-extrabold text-neutral-900 tracking-tight">{t('categories.title')}</h2>
            <Link href="/categorias" prefetch={false} className="flex items-center gap-1 text-[15px] text-primary font-semibold hover:text-primary-dark transition-colors whitespace-nowrap">
              {t('categories.seeAll')} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div
            className="flex gap-3 overflow-x-auto pb-2"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' } as React.CSSProperties}
          >
            {displayedCategories.map((style, i) => (
              <Link
                key={style.id}
                href={`/clases?style=${encodeURIComponent(style.name)}`}
                prefetch={false}
                className="relative shrink-0 w-[168px] h-[152px] rounded-2xl border border-neutral-900 cursor-pointer group select-none block overflow-hidden"
              >
                {/* Background: curated photo per style, falls back to a generic one if not uploaded yet */}
                <div className="absolute inset-0 scale-100 group-hover:scale-110 transition-transform duration-200 ease-out">
                  <div
                    className="absolute inset-0 -z-10"
                    style={{ background: CATEGORY_GRADIENTS[i % CATEGORY_GRADIENTS.length] }}
                  />
                  <SmartImage
                    src={style.image_url || FALLBACK_CATEGORY_IMAGES[i % FALLBACK_CATEGORY_IMAGES.length]}
                    alt=""
                    aria-hidden="true"
                    fill
                    sizes="168px"
                    className="object-cover"
                  />
                </div>

                {/* Legibility + hover overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-primary/10 to-black/0 transition-opacity duration-200 group-hover:from-primary-dark/70" />

                {/* Content: name bottom-left */}
                <div className="relative z-10 p-4 h-full flex flex-col justify-end">
                  <p className="text-[17px] font-black text-white tracking-tight leading-none drop-shadow-sm transition-transform duration-300 group-hover:-translate-y-0.5">
                    {translateStyleName(style, locale)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ── BÚSQUEDAS RECIENTES ── */}
      {recentSearches.length > 0 && (
        <section className="bg-white pb-8">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex items-center gap-2 mb-4">
              <Clock className="w-4 h-4 text-neutral-400" />
              <h2 className="text-[15px] font-bold text-neutral-700">{t('recentSearches.title')}</h2>
            </div>
            <div
              className="flex gap-3 overflow-x-auto pb-2"
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' } as React.CSSProperties}
            >
              {recentSearches.map(s => (
                <button
                  key={`${s.query}-${s.timestamp}`}
                  onClick={() => {
                    trackRecentSearchClicked({ query: s.query });
                    router.push(s.href);
                  }}
                  className="shrink-0 text-left rounded-xl border border-neutral-200 bg-white px-4 py-2.5 hover:border-neutral-900 hover:shadow-sm transition-[border-color,box-shadow] duration-150 max-w-[220px]"
                >
                  <p className="text-[14px] font-bold text-neutral-900 truncate">{s.query}</p>
                  {s.resultLabel && (
                    <p className="text-[12px] text-neutral-500 truncate">{s.resultLabel}</p>
                  )}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── DESTACADOS: clases con profesoras (izquierda) + blog (derecha) ── */}
      <HomeFeatureCards womenClassCount={womenTeachersClassCount} blogHighlight={blogHighlight} />

      {/* ── CLASES ESTA SEMANA ── */}
      <section className="bg-neutral-50 py-6 md:py-16">
        <div className="max-w-[1200px] mx-auto px-4 md:px-6">
          <div className="flex items-end justify-between mb-3 md:mb-6">
            <div>
              <h2 className="text-[20px] md:text-[30px] font-extrabold text-neutral-900 tracking-snug">{t('recommended.title')}</h2>
              <p className="hidden md:block text-neutral-600 text-[15px] mt-1">{t('recommended.subtitle')}</p>
            </div>
            <div className="flex items-center gap-3">
              <Link href="/clases" prefetch={false} className="flex items-center gap-1 text-[13.5px] md:text-[15px] text-primary font-semibold hover:text-primary-dark transition-colors whitespace-nowrap">
                {t('recommended.seeAll')} <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {recommendedClasses.length === 0 ? (
            <div className="text-center py-16 text-neutral-400">
              <p className="text-[15px]">{t('recommended.emptyTitle')}</p>
              <p className="text-[13px] mt-1">{t('recommended.emptySubtitle')}</p>
            </div>
          ) : (
            <div className="relative">
              <button
                onClick={() => carouselRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
                className="absolute -left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-white border border-neutral-200 rounded-full shadow-sm items-center justify-center hover:bg-neutral-50 transition-colors duration-150 ease-out active:scale-90 hidden sm:flex"
                aria-label={t('recommended.prev')}
              >
                <ChevronLeft className="w-5 h-5 text-neutral-600" />
              </button>

              <div
                ref={carouselRef}
                className="flex gap-3 md:gap-4 overflow-x-auto pb-4 -mx-4 px-4 md:mx-0 md:px-0 scroll-pl-4 md:scroll-pl-0"
                style={{ scrollbarWidth: 'none', scrollSnapType: 'x mandatory', msOverflowStyle: 'none' } as React.CSSProperties}
                onMouseEnter={() => { carouselPausedRef.current = true; }}
                onMouseLeave={() => { carouselPausedRef.current = false; }}
              >
                {recommendedClasses.map(cls => (
                  <div key={cls.id} className="shrink-0 w-[252px] md:w-80" style={{ scrollSnapAlign: 'start' }}>
                    <ClassCard cls={cls} compact mobileLayout="carousel" listName="home_recommended" />
                  </div>
                ))}
                <SeeAllTile href="/clases" />
              </div>

              <button
                onClick={() => carouselRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
                className="absolute -right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-white border border-neutral-200 rounded-full shadow-sm items-center justify-center hover:bg-neutral-50 transition-colors duration-150 ease-out active:scale-90 hidden sm:flex"
                aria-label={t('recommended.next')}
              >
                <ChevronRight className="w-5 h-5 text-neutral-600" />
              </button>
            </div>
          )}

        </div>
      </section>

      {/* ── CATEGORÍAS DESTACADAS (Heels, Contemporáneo, …) ── */}
      {featuredCategories.map((cat, i) => (
        <FeaturedCategoryRow key={`${cat.style}-${i}`} style={cat.style} classes={cat.classes} />
      ))}

      {/* ── ACADEMIAS ── */}
      {/* Antes de Profesores/Cómo funciona, con fondo negro — el amarillo
          quedaba muy fuerte; neutral-900 es más elegante y además ya es el
          color que usa el banner de portada del perfil público de academia
          (ProfesorDetailClient), así que refuerza la misma identidad visual
          en vez de introducir un tercer tratamiento distinto. */}
      {initialAcademias.length > 0 && (
        <section className="bg-neutral-900 py-16">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex items-end justify-between gap-4 sm:gap-6 mb-7 sm:mb-8 flex-wrap">
              <div>
                <h2 className="text-[27px] sm:text-[30px] font-extrabold text-white tracking-snug">{t('academies.title')}</h2>
                <p className="text-white/60 text-[15px] mt-1">{t('academies.subtitle')}</p>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  href="/academias"
                  prefetch={false}
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-white hover:text-white/70 transition-colors whitespace-nowrap"
                >
                  {t('academies.seeAll')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    onClick={() => academiasScrollRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
                    className="w-10 h-10 rounded-full border border-white/15 bg-white/5 flex items-center justify-center hover:bg-white/10 hover:border-white/25 transition-colors duration-150 ease-out active:scale-90"
                    aria-label={t('recommended.prev')}
                  >
                    <ChevronLeft className="w-4.5 h-4.5 text-white" />
                  </button>
                  <button
                    onClick={() => academiasScrollRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
                    className="w-10 h-10 rounded-full border border-white/15 bg-white/5 flex items-center justify-center hover:bg-white/10 hover:border-white/25 transition-colors duration-150 ease-out active:scale-90"
                    aria-label={t('recommended.next')}
                  >
                    <ChevronRight className="w-4.5 h-4.5 text-white" />
                  </button>
                </div>
              </div>
            </div>

            {/* Cards-póster: la foto ocupa toda la tarjeta (no una miniatura al
                costado) — un carrusel horizontal como el de Profesores, pero
                con la composición "cover editorial" que ya usa el banner del
                perfil público de academia (ProfesorDetailClient: foto de fondo
                + degradado hacia negro), para que el Home anticipe esa misma
                identidad en vez de introducir un cuarto tratamiento distinto. */}
            <div
              ref={academiasScrollRef}
              className="flex gap-5 overflow-x-auto pb-3 pt-1 -mx-1 px-1"
              style={{ scrollbarWidth: 'none', scrollSnapType: 'x mandatory', msOverflowStyle: 'none' } as React.CSSProperties}
            >
              {initialAcademias.map(academia => (
                <Link
                  key={academia.id}
                  href={`/academias/${academia.slug}`}
                  prefetch={false}
                  onClick={() => trackSelectProfile({ role: 'academia', profileId: academia.id, profileName: academia.name, listName: 'home_academias' })}
                  className="group relative shrink-0 w-[250px] sm:w-[280px] aspect-[3/4] rounded-2xl overflow-hidden transition-transform duration-300 ease-out hover:-translate-y-1"
                  style={{ scrollSnapAlign: 'start' }}
                >
                  {academia.photo ? (
                    <SmartImage
                      src={academia.photo}
                      alt={academia.name}
                      fill
                      sizes="(min-width: 640px) 280px, 250px"
                      className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                      style={{ objectPosition: academia.photoPosition || '50% 50%', transform: `scale(${academia.photoZoom || 1})` }}
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-neutral-800 to-neutral-900 flex items-center justify-center">
                      <span className="text-[96px] font-black text-white/10 select-none leading-none">
                        {academia.name.charAt(0).toUpperCase()}
                      </span>
                    </div>
                  )}

                  {/* Degradado inferior — el mismo rol que el fade del banner
                      de perfil: asegura contraste para el texto sin importar
                      qué tan clara/oscura salga la foto de cada academia. */}
                  <div
                    className="absolute inset-0"
                    style={{ backgroundImage: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 30%, rgba(0,0,0,0) 62%)' }}
                  />

                  {academia.rating && (
                    <div className="absolute top-3.5 right-3.5 flex items-center gap-1 bg-black/40 backdrop-blur-sm rounded-full pl-2 pr-2.5 py-1">
                      <Star className="w-3 h-3 text-yellow-400 fill-yellow-400" />
                      <span className="text-[12px] font-bold text-white">{academia.rating}</span>
                    </div>
                  )}

                  <div className="absolute inset-x-0 bottom-0 p-5">
                    <h3 className="font-bold text-white text-[19px] leading-snug tracking-tight mb-1">{academia.name}</h3>
                    {academia.nationality && (
                      <p className="flex items-center gap-1 text-[12.5px] text-white/70 mb-2.5">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {academia.nationality}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {academia.styles.slice(0, 3).map(s => (
                        <span
                          key={s}
                          className="text-[10.5px] font-semibold text-white/90 border border-white/25 bg-white/5 rounded-full px-2.5 py-0.5"
                        >
                          {translateStyleName({ name: s, translations: academia.styleTranslations?.[s] }, locale)}
                        </span>
                      ))}
                      {academia.styles.length > 3 && (
                        <span className="text-[10.5px] text-white/50 px-1 py-0.5">+{academia.styles.length - 3}</span>
                      )}
                    </div>
                    {academia.totalClasses && (
                      <p className="text-[11.5px] text-white/40 mt-2.5">{t('academies.publishedClasses', { count: academia.totalClasses })}</p>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── PROFESORES DESTACADOS ── */}
      {initialTeachers.length > 0 && (
        <section className="bg-white py-16">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex items-end justify-between gap-6 mb-7 flex-wrap">
              <div>
                <h2 className="text-[27px] font-extrabold text-neutral-900 tracking-tight">{t('teachers.title')}</h2>
                <p className="text-neutral-600 text-[15px] mt-1">{t('teachers.subtitle')}</p>
              </div>
              <div className="flex items-center gap-3">
                <Link href="/profesores" prefetch={false} className="inline-flex items-center gap-1 text-[15px] font-semibold text-primary hover:text-primary-dark transition-colors whitespace-nowrap">
                  {t('teachers.seeAll')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    onClick={() => teachersScrollRef.current?.scrollBy({ left: -460, behavior: 'smooth' })}
                    className="w-10 h-10 rounded-full border border-neutral-200 bg-white flex items-center justify-center hover:bg-primary-bg hover:border-primary transition-colors duration-150 ease-out active:scale-90"
                    aria-label={t('recommended.prev')}
                  >
                    <ChevronLeft className="w-4.5 h-4.5 text-neutral-700" />
                  </button>
                  <button
                    onClick={() => teachersScrollRef.current?.scrollBy({ left: 460, behavior: 'smooth' })}
                    className="w-10 h-10 rounded-full border border-neutral-200 bg-white flex items-center justify-center hover:bg-primary-bg hover:border-primary transition-colors duration-150 ease-out active:scale-90"
                    aria-label={t('recommended.next')}
                  >
                    <ChevronRight className="w-4.5 h-4.5 text-neutral-700" />
                  </button>
                </div>
              </div>
            </div>

            <div
              ref={teachersScrollRef}
              className="flex gap-5 overflow-x-auto pb-3 pt-1 -mx-1 px-1"
              style={{ scrollbarWidth: 'none', scrollSnapType: 'x mandatory', msOverflowStyle: 'none' } as React.CSSProperties}
            >
              {initialTeachers.map((teacher, i) => {
                const avatar = AVATAR_PALETTE[i % AVATAR_PALETTE.length];
                return (
                  <Link
                    key={teacher.id}
                    href={`/profesores/${teacher.slug}`}
                    prefetch={false}
                    onClick={() => trackSelectProfile({ role: 'profesor', profileId: teacher.id, profileName: teacher.name, listName: 'home_profesores' })}
                    className="shrink-0 w-[210px] rounded-2xl border border-neutral-200 bg-white overflow-hidden transition-[box-shadow,border-color,transform] duration-150 ease-out hover:border-neutral-300 hover:shadow-[0_12px_28px_rgba(17,17,17,0.08)] hover:-translate-y-0.5 active:scale-[0.98]"
                    style={{ scrollSnapAlign: 'start' }}
                  >
                    <div className={`relative w-full aspect-square overflow-hidden flex items-center justify-center ${avatar.bg}`}>
                      {teacher.photo ? (
                        <SmartImage
                          src={teacher.photo}
                          alt={teacher.name}
                          fill
                          sizes="210px"
                          className="object-cover"
                          style={{ objectPosition: teacher.photoPosition || '50% 50%', transform: `scale(${teacher.photoZoom || 1})` }}
                        />
                      ) : (
                        <span className={`text-[56px] font-extrabold ${avatar.text} select-none`}>
                          {teacher.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      {teacher.experience > 0 && (
                        <span className="absolute top-2.5 left-2.5 bg-white/90 rounded-full px-2.5 py-1 text-[11px] font-semibold text-neutral-900 whitespace-nowrap">
                          {teacher.experience >= 10
                            ? t('teachers.experienceTenPlus')
                            : t('teachers.experienceYears', { count: teacher.experience })}
                        </span>
                      )}
                    </div>
                    <div className="px-4 pt-3.5 pb-4">
                      <h3 className="font-bold text-neutral-900 text-[16px] leading-tight mb-0.5 truncate">{teacher.name}</h3>
                      {teacher.nationality && <p className="text-[12.5px] text-neutral-500 font-medium mb-2.5 truncate">{teacher.nationality}</p>}
                      <div className="flex flex-wrap gap-1.5 mb-3 min-h-[26px]">
                        {teacher.styles.slice(0, 2).map(s => (
                          <span key={s} className="badge-pink text-[11.5px] px-2.5 py-1">{translateStyleName({ name: s, translations: teacher.styleTranslations?.[s] }, locale)}</span>
                        ))}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-primary">
                        {t('teachers.viewProfile')} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ── CÓMO FUNCIONA ── */}
      <section className="bg-white py-20">
        <div className="max-w-[1200px] mx-auto px-6">
          <div className="text-center mb-14">
            <h2 className="text-[30px] font-extrabold text-neutral-900 tracking-snug mb-2">{t('howItWorks.title')}</h2>
            <p className="text-neutral-600 text-[15px]">{t('howItWorks.subtitle')}</p>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 sm:gap-0">
            {howItWorks.map((item) => {
              const { Icon } = item;
              return (
                <div key={item.step} className="flex sm:flex-col items-start sm:items-center sm:text-center flex-1 gap-5 sm:gap-0 sm:px-8">
                  <div className="relative shrink-0 mb-0 sm:mb-6">
                    <div className="w-16 h-16 bg-neutral-900 text-white rounded-full flex items-center justify-center">
                      <Icon className="w-7 h-7" />
                    </div>
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-pink-400 rounded-full flex items-center justify-center text-[10px] font-black text-white">
                      {item.step}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-bold text-neutral-900 text-[17px] mb-1.5">{item.title}</h3>
                    <p className="text-[15px] text-neutral-600 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-center mt-12">
            <Link href="/clases" prefetch={false} className="btn-dark inline-flex items-center gap-2">
              {t('howItWorks.cta')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── CTA PROFESORES ── */}
      {userRole !== 'profesor' && userRole !== 'academia' && (
        <section className="hero-section py-20">
          <div className="max-w-[880px] mx-auto px-6 text-center">
            <h2 className="text-[38px] font-black tracking-snug text-white mb-4">
              {t('teacherCta.title')}
            </h2>
            <p className="text-[17px] text-white/80 mb-10 max-w-xl mx-auto leading-relaxed">
              {t('teacherCta.subtitle')}
            </p>
            <div className="flex justify-center">
              <Link href="/profesores/unete" prefetch={false} onClick={() => trackAuthCtaClick({ action: 'registro', location: 'home_teacher_cta' })} className="btn-hero inline-flex items-center gap-2">
                {t('teacherCta.cta')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Espacio publicitario (AdSense) debajo de la última sección, antes del footer. */}
      {hasAdSpace('home_bottom', adsConfig) && (
        <div className="max-w-[1200px] mx-auto px-6">
          <AdSlot placement="home_bottom" className="py-8" />
        </div>
      )}

      <Footer featuredStyles={danceStyles} />

      <BottomSignupRibbon />
    </main>
  );
}
