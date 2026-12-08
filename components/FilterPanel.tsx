'use client';
import { useState } from 'react';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { ChevronDown, Sparkles, X, Search } from 'lucide-react';
import { findCountryByCode, normalizeSearchText } from '@/lib/countries';
import {
  translateClassType,
  translateDay,
  translateLevel,
  translateModality,
  translateStyleName,
  translateTimeOfDay,
} from '@/lib/i18n/catalog';
import type { StyleTranslations } from '@/lib/types';

export interface Filters {
  city: string;
  district: string;
  // ISO 3166-1 alpha-2 (venues.country_code), see migration 48.
  country: string;
  styles: string[];
  levels: string[];
  days: string[];
  timesOfDay: string[];
  modalities: string[];
  priceMax: number | null;
  types: string[];
  withSpots: boolean;
  /** Solo clases dictadas por profesoras (etiquetadas por un admin). */
  withWomenTeachers: boolean;
}

export const MAX_PRICE = 300;

// "Estilo de baile" arranca colapsado a este tamaño de grupo y crece de a
// tantos estilos por click en "Ver más" — evita que el filtro completo
// (40+ estilos) ocupe toda la pantalla por defecto.
const STYLES_GROUP_SIZE = 12;

interface FilterPanelProps {
  filters: Filters;
  onChange: (f: Filters) => void;
  className?: string;
  danceStyles?: string[];
  styleTranslations?: Record<string, StyleTranslations>;
  levels?: string[];
  hideStyles?: boolean;
  /** ISO codes with at least one published class — see fetchClassCountries.
   * The "País" section only renders when there's more than one, since a
   * single-country catalog has nothing to filter. Sits right under "Estilo
   * de baile" so it's visible without scrolling. */
  countries?: string[];
}

export const EMPTY_FILTERS: Filters = {
  city: '', district: '', country: '', styles: [], levels: [], days: [],
  timesOfDay: [], modalities: [], priceMax: null, types: [], withSpots: false, withWomenTeachers: false,
};

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
// Special day-filter value: matches by date (today), not by weekday name —
// mutually exclusive with the weekday tags (see toggleDay in FilterPanel).
export const TODAY_TAG = 'Hoy';
const TIMES_OF_DAY = ['Mañana (6–12)', 'Tarde (12–18)', 'Noche (18–23)'];
const MODALITIES = ['Presencial', 'Online'];
// value matches ClassType from crear-clase; presentation translated via catalog.types
const TYPE_VALUES = [
  'clase-suelta',
  'taller',
  'programa',
  'masterclass',
  'evento',
  'workshop',
] as const;

// Variante local del chip activo — el mismo tamaño/forma que `.tag-active`
// (clase global, usada también fuera de /clases — ver PerfilClient.tsx) pero
// en morado en vez de negro, para alinear con el resto del rediseño del
// buscador/mapa. Se define acá en vez de tocar la clase global para no
// arrastrar el cambio a pantallas que no pidieron este rediseño.
function chipClass(active: boolean) {
  return active
    ? 'inline-flex items-center text-[11px] font-medium px-3 py-1 rounded-full border border-primary bg-primary text-white cursor-pointer transition-colors duration-150'
    : 'tag text-[11px] px-3 py-1';
}

// Buscador tipo tag para el filtro de país — a diferencia de una lista plana
// de chips, no crece sin control a medida que Kynea suma países (hoy 2, pero
// pensado para cuando sean muchos más).
function CountryFilterSearch({ countries, value, onChange }: { countries: string[]; value: string; onChange: (code: string) => void }) {
  const t = useTranslations('catalog');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);

  const selected = value ? findCountryByCode(value) : undefined;

  if (selected) {
    return (
      <div className="inline-flex items-center gap-2 text-[13px] font-medium px-3 py-1.5 rounded-full border border-primary bg-primary text-white">
        <span>{selected.flag} {selected.name}</span>
        <button onClick={() => onChange('')} aria-label={t('filters.removeCountryFilter', { country: selected.name })}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const matches = countries
    .map(code => findCountryByCode(code))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .filter(c => !search.trim() || normalizeSearchText(c.name).includes(normalizeSearchText(search)));

  return (
    // In-flow, not absolutely-positioned: the parent Section collapses via a
    // CSS grid-rows animation with overflow-hidden (see Section below), which
    // would clip an absolute dropdown instead of just letting it show/scroll.
    <div>
      <div className="flex items-center gap-2 border border-neutral-200 rounded-full px-3 py-1.5 focus-within:border-neutral-900 transition-colors">
        <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
        <input
          type="text"
          value={search}
          onChange={e => { setSearch(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder={t('filters.searchCountry')}
          className="flex-1 min-w-0 text-[13px] text-neutral-800 placeholder:text-neutral-400 outline-none"
        />
      </div>
      {open && matches.length > 0 && (
        <div className="mt-1.5 max-h-48 overflow-y-auto bg-white border border-neutral-200 rounded-xl shadow-sm py-1">
          {matches.map(c => (
            <button
              key={c.code}
              // onMouseDown (not onClick) fires before the input's onBlur closes the dropdown.
              onMouseDown={e => { e.preventDefault(); onChange(c.code); setSearch(''); setOpen(false); }}
              className="w-full text-left px-3 py-2 text-[13px] text-neutral-700 hover:bg-neutral-50"
            >
              {c.flag} {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Hasta este número de países se muestran como chips (un toque, sin
// escribir); con más, el buscador evita una lista que crece sin control.
const COUNTRY_CHIPS_MAX = 5;

function CountryFilter({ countries, value, onChange }: { countries: string[]; value: string; onChange: (code: string) => void }) {
  if (countries.length > COUNTRY_CHIPS_MAX) {
    return <CountryFilterSearch countries={countries} value={value} onChange={onChange} />;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {countries
        .map(code => findCountryByCode(code))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map(c => (
          <button
            key={c.code}
            onClick={() => onChange(value === c.code ? '' : c.code)}
            aria-pressed={value === c.code}
            className={chipClass(value === c.code)}
          >
            {c.flag} {c.name}
          </button>
        ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-b border-neutral-100 pb-4 mb-4">
      <button
        className="flex items-center justify-between w-full text-[13px] font-semibold text-neutral-800 mb-3 active:opacity-70"
        onClick={() => setOpen(!open)}
      >
        {title}
        <ChevronDown className={`w-4 h-4 text-neutral-400 transition-transform duration-200 ease-out ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

export default function FilterPanel({ filters, onChange, className = '', danceStyles = [], styleTranslations, levels = [], hideStyles = false, countries = [] }: FilterPanelProps) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const [visibleStylesCount, setVisibleStylesCount] = useState(STYLES_GROUP_SIZE);
  const set = (key: keyof Filters, value: unknown) => onChange({ ...filters, [key]: value });

  const toggleIn = (key: 'styles' | 'levels' | 'timesOfDay' | 'modalities' | 'types', v: string) => {
    const arr = filters[key].includes(v)
      ? filters[key].filter(x => x !== v)
      : [...filters[key], v];
    set(key, arr);
  };

  // 'Hoy' matches by date rather than weekday name, so it's mutually
  // exclusive with the weekday tags instead of just adding to the OR set.
  const toggleDay = (d: string) => {
    if (d === TODAY_TAG) {
      set('days', filters.days.includes(TODAY_TAG) ? [] : [TODAY_TAG]);
      return;
    }
    const withoutToday = filters.days.filter(x => x !== TODAY_TAG);
    const arr = withoutToday.includes(d)
      ? withoutToday.filter(x => x !== d)
      : [...withoutToday, d];
    set('days', arr);
  };

  const activeCount =
    filters.styles.length + filters.levels.length + filters.days.length +
    filters.timesOfDay.length + filters.modalities.length + (filters.priceMax !== null ? 1 : 0) +
    filters.types.length + (filters.withSpots ? 1 : 0) + (filters.withWomenTeachers ? 1 : 0) +
    [filters.city, filters.district, filters.country].filter(Boolean).length;

  // Los estilos ya seleccionados siempre se muestran (aunque el grupo visible
  // los hubiera dejado afuera) — nunca se esconde un filtro activo.
  const selectedStyles = danceStyles.filter(s => filters.styles.includes(s));
  const unselectedStyles = danceStyles.filter(s => !filters.styles.includes(s));
  const visibleStyles = [
    ...selectedStyles,
    ...unselectedStyles.slice(0, Math.max(visibleStylesCount - selectedStyles.length, 0)),
  ];
  const hasMoreStyles = visibleStyles.length < danceStyles.length;

  const todayActive = filters.days.includes(TODAY_TAG);

  return (
    <div className={`bg-white ${className}`}>
      <button
        onClick={() => toggleDay(TODAY_TAG)}
        className={`w-full flex items-center gap-3 rounded-xl border-2 px-4 py-3 mb-5 text-left cursor-pointer transition-colors ${
          todayActive
            ? 'bg-primary border-primary text-white'
            : 'bg-primary-bg border-primary/30 text-neutral-900 hover:border-primary animate-pulse-soft-primary'
        }`}
      >
        <span className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center ${todayActive ? 'bg-white/20' : 'bg-white'}`}>
          <Sparkles className={`w-4 h-4 ${todayActive ? 'text-white' : 'text-primary'}`} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-2">
            <span className="font-bold text-[14px]">{t('filters.todayTitle')}</span>
            <span className={`text-[9px] font-black uppercase tracking-wide rounded-full px-1.5 py-0.5 ${
              todayActive ? 'bg-white/25 text-white' : 'bg-primary text-white'
            }`}>
              {t('filters.todayNew')}
            </span>
          </span>
          <span className={`block text-[12px] ${todayActive ? 'text-white/80' : 'text-neutral-600'}`}>
            {t('filters.todaySubtitle')}
          </span>
        </span>
      </button>

      {activeCount > 0 && (
        <div className="flex items-center justify-between mb-4">
          <span className="text-[13px] text-neutral-600">{t('filters.activeCount', { count: activeCount })}</span>
          <button
            className="text-[13px] text-neutral-900 font-semibold flex items-center gap-1 hover:underline"
            onClick={() => onChange(EMPTY_FILTERS)}
          >
            <X className="w-3 h-3" /> {t('filters.clearAll')}
          </button>
        </div>
      )}

      {!hideStyles && (
        <Section title={t('filters.danceStyle')}>
          <div className="flex flex-wrap gap-2">
            {visibleStyles.map(s => (
              <button
                key={s}
                onClick={() => toggleIn('styles', s)}
                className={chipClass(filters.styles.includes(s))}
              >
                {translateStyleName({ name: s, translations: styleTranslations?.[s] }, locale)}
              </button>
            ))}
            {hasMoreStyles && (
              <button
                onClick={() => setVisibleStylesCount(c => c + STYLES_GROUP_SIZE)}
                className="text-[11px] font-semibold text-primary border border-primary/30 rounded-full px-3 py-1 hover:bg-primary-bg transition-colors"
              >
                {t('filters.seeMore')}
              </button>
            )}
          </div>
        </Section>
      )}

      {countries.length > 1 && (
        <Section title={t('filters.country')}>
          <CountryFilter countries={countries} value={filters.country} onChange={code => set('country', code)} />
        </Section>
      )}

      <Section title={t('filters.level')}>
        <div className="flex flex-wrap gap-2">
          {levels.map(l => (
            <button
              key={l}
              onClick={() => toggleIn('levels', l)}
              className={chipClass(filters.levels.includes(l))}
            >
              {translateLevel(messages, l)}
            </button>
          ))}
        </div>
      </Section>

      <Section title={t('filters.dayOfWeek')}>
        <div className="flex flex-wrap items-center gap-2">
          {DAYS.map(d => (
            <button
              key={d}
              onClick={() => toggleDay(d)}
              className={chipClass(filters.days.includes(d))}
            >
              {translateDay(messages, d, true)}
            </button>
          ))}
        </div>
      </Section>

      <Section title={t('filters.schedule')}>
        {TIMES_OF_DAY.map(slot => (
          <label key={slot} className="flex items-center gap-2 cursor-pointer mb-2">
            <input
              type="checkbox"
              checked={filters.timesOfDay.includes(slot)}
              onChange={() => toggleIn('timesOfDay', slot)}
              className="accent-neutral-900 w-4 h-4"
            />
            <span className="text-[13px] text-neutral-700">{translateTimeOfDay(messages, slot)}</span>
          </label>
        ))}
      </Section>

      <Section title={t('filters.modality')}>
        {MODALITIES.map(m => (
          <label key={m} className="flex items-center gap-2 cursor-pointer mb-2">
            <input
              type="checkbox"
              checked={filters.modalities.includes(m)}
              onChange={() => toggleIn('modalities', m)}
              className="accent-neutral-900 w-4 h-4"
            />
            <span className="text-[13px] text-neutral-700">{translateModality(messages, m)}</span>
          </label>
        ))}
      </Section>

      <Section title={t('filters.price')}>
        <div className="px-0.5">
          <input
            type="range"
            min={0}
            max={MAX_PRICE}
            step={10}
            value={filters.priceMax ?? MAX_PRICE}
            onChange={e => {
              const v = Number(e.target.value);
              set('priceMax', v >= MAX_PRICE ? null : v);
            }}
            className="w-full accent-primary cursor-pointer"
          />
          <div className="flex items-center justify-between mt-1.5">
            <span className="text-[11px] text-neutral-400">PEN 0</span>
            <span className="text-[13px] font-semibold text-neutral-900">
              {filters.priceMax === null ? t('filters.anyPrice') : t('filters.upToPrice', { price: filters.priceMax })}
            </span>
            <span className="text-[11px] text-neutral-400">PEN {MAX_PRICE}+</span>
          </div>
        </div>
      </Section>

      <Section title={t('filters.classType')}>
        {TYPE_VALUES.map(typeValue => (
          <label key={typeValue} className="flex items-center gap-2 cursor-pointer mb-2">
            <input
              type="checkbox"
              checked={filters.types.includes(typeValue)}
              onChange={() => toggleIn('types', typeValue)}
              className="accent-neutral-900 w-4 h-4"
            />
            <span className="text-[13px] text-neutral-700">{translateClassType(messages, typeValue)}</span>
          </label>
        ))}
      </Section>

      <label className="flex items-center gap-3 cursor-pointer mb-3">
        <input
          type="checkbox"
          checked={filters.withWomenTeachers}
          onChange={e => set('withWomenTeachers', e.target.checked)}
          className="accent-neutral-900 w-4 h-4"
        />
        <span className="text-[13px] font-medium text-neutral-700">{t('filters.womenTeachers')}</span>
      </label>

      <label className="flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={filters.withSpots}
          onChange={e => set('withSpots', e.target.checked)}
          className="accent-neutral-900 w-4 h-4"
        />
        <span className="text-[13px] font-medium text-neutral-700">{t('filters.spotsOnly')}</span>
      </label>
    </div>
  );
}
