'use client';

import { useState, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Search, MapPin, ArrowLeft, X } from 'lucide-react';
import { useSearchCombobox } from '@/components/search/SearchSuggestionsDropdown';
import { translateStyleName } from '@/lib/i18n/catalog';
import type { DbDanceStyle } from '@/lib/types';
import type { SuggestionNavigation } from '@/lib/search/suggestionNavigation';

export interface MobileStyleSearchOverlayProps extends SuggestionNavigation {
  isOpen: boolean;
  shouldRender: boolean;
  initialQuery: string;
  isAiMode: boolean;
  /** Sugerencias salidas del catálogo real; si falta, se usan los textos base. */
  quickPrompts?: string[];
  toggleAiMode: () => void;
  isLoading: boolean;
  danceStylesWithClasses: DbDanceStyle[];
  onClose: (finalQuery: string) => void;
  onSearch: (finalQuery: string) => void;
  pickStyle: (name: string) => void;
  rotatingPlaceholder: string;
}

export function MobileStyleSearchOverlay({
  isOpen,
  shouldRender,
  initialQuery,
  isAiMode,
  quickPrompts,
  isLoading,
  danceStylesWithClasses,
  onClose,
  onSearch,
  pickStyle,
  goToStyle,
  goToClass,
  goToProfile,
  rotatingPlaceholder,
}: MobileStyleSearchOverlayProps) {
  const t = useTranslations('home');
  const locale = useLocale();
  const resolvedQuickPrompts = quickPrompts ?? (t.raw('search.aiFallbackPrompts') as string[]);
  // Estado local aislado: escribir aquí NO re-renderiza HomeClient ni las 50+ tarjetas
  const [localQuery, setLocalQuery] = useState(initialQuery);
  const search = useSearchCombobox({
    instanceId: 'mobile', dismissOnBlur: false, query: localQuery, styles: danceStylesWithClasses,
    enabled: shouldRender && isOpen && !isLoading,
    onChange: setLocalQuery, onSubmit: () => onSearch(localQuery),
    navigation: { goToClass, goToProfile, goToStyle: isAiMode ? goToStyle : style => pickStyle(style.name) },
  });

  if (!shouldRender) return null;

  return (
    <div
      className={`md:hidden fixed inset-0 z-[60] bg-white flex flex-col isolate transform-gpu transition-transform duration-200 ease-out starting:translate-y-full ${
        isOpen ? 'translate-y-0' : 'translate-y-full'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-neutral-100 shrink-0">
        <button type="button" onClick={() => onClose(localQuery)} aria-label={t('search.back')}>
          <ArrowLeft className="w-5 h-5 text-neutral-900" />
        </button>
        <div className="flex-1 p-[2px] rounded-[14px] ai-border-gradient animate-ai-shimmer relative overflow-hidden">
          {isLoading && (
            <div className="absolute top-0 left-3 right-3 h-[2px] bg-primary/15 rounded-full overflow-hidden z-20">
              <div className="h-full w-1/3 bg-gradient-to-r from-primary via-purple-500 to-pink-500 rounded-full animate-indeterminate" />
            </div>
          )}
          <div className="w-full flex items-center gap-2.5 bg-neutral-50 rounded-[12px] px-3.5 py-2">
            <Search className="w-[17px] h-[17px] text-primary shrink-0" />
            <input
              autoFocus={isOpen}
              disabled={isLoading || !isOpen}
              type="text"
              aria-label={t('search.ariaInput')}
              placeholder={search.focused ? '' : (isAiMode ? t('search.mobileAiPlaceholder') : (rotatingPlaceholder || t('search.classicStyleLabel')))}
              value={localQuery}
              {...search.inputProps}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              className="flex-1 min-w-0 min-h-[22px] text-[16px] placeholder:text-[13px] sm:placeholder:text-[14px] leading-[22px] text-neutral-900 placeholder:text-neutral-500 outline-none bg-transparent"
            />
            {localQuery.length > 0 && (
              <button
                type="button"
                onClick={search.clear}
                aria-label={t('search.clear')}
                className="text-neutral-400 hover:text-neutral-600 p-1 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-8">
        {/* Sugerencias de búsqueda rápida cuando el input está vacío */}
        {isAiMode && resolvedQuickPrompts.length > 0 && localQuery.trim().length === 0 && (
          <div className="px-5 pt-4 pb-2">
            <p className="pb-2 text-[12.5px] font-semibold text-neutral-700">
              {t('search.quickPromptsTitle')}
            </p>
            <div className="flex flex-col gap-2">
              {resolvedQuickPrompts.map(prompt => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isLoading}
                  onClick={() => onSearch(prompt)}
                  className="flex items-center justify-between p-3.5 rounded-xl bg-neutral-50 hover:bg-primary/5 active:bg-primary/10 text-left border border-neutral-100 transition-colors disabled:opacity-50 disabled:cursor-wait"
                >
                  <span className="text-[14px] text-neutral-800 font-medium">{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {search.dropdown}
        {!search.expanded && localQuery.trim() && (
          <button type="button" onClick={() => search.submit()} disabled={!isOpen || isLoading}
            className="block mx-auto mt-4 rounded-full bg-primary px-6 py-3 font-bold text-white">
            {isLoading ? t('search.submitting') : t('search.submit')}
          </button>
        )}
        {!isAiMode && !localQuery.trim() && danceStylesWithClasses.length > 0 && (
          <div className="pt-4">
            <p className="px-5 pb-1.5 text-[11px] font-extrabold tracking-widest uppercase text-neutral-400">{t('search.stylesHeading')}</p>
            {danceStylesWithClasses.slice(0, 4).map(s => (
              <button
                key={s.id}
                type="button"
                onClick={() => pickStyle(s.name)}
                className="w-full flex items-center gap-3 px-5 py-2.5 hover:bg-neutral-50 transition-colors text-left"
              >
                <div className="w-[34px] h-[34px] rounded-[10px] bg-primary-bg flex items-center justify-center shrink-0">
                  <Search className="w-[17px] h-[17px] text-primary" />
                </div>
                <span className="text-[14.5px] text-neutral-900">{translateStyleName(s, locale)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function MobileCitySearchOverlay({
  isOpen,
  shouldRender,
  initialCity,
  cityNames,
  onClose,
  onPickCity,
}: {
  isOpen: boolean;
  shouldRender: boolean;
  initialCity: string;
  cityNames: string[];
  onClose: (finalCity: string) => void;
  onPickCity: (city: string) => void;
}) {
  const t = useTranslations('home');
  const [localCity, setLocalCity] = useState(initialCity);

  const filtered = useMemo(() => {
    const c = localCity.trim().toLowerCase();
    return cityNames.filter(name => name.toLowerCase().includes(c)).slice(0, 8);
  }, [localCity, cityNames]);

  if (!shouldRender) return null;

  return (
    <div
      className={`md:hidden fixed inset-0 z-[60] bg-white flex flex-col isolate transform-gpu transition-transform duration-200 ease-out starting:translate-y-full ${
        isOpen ? 'translate-y-0' : 'translate-y-full'
      }`}
    >
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-neutral-100 shrink-0">
        <button type="button" onClick={() => onClose(localCity)} aria-label={t('search.back')}>
          <ArrowLeft className="w-5 h-5 text-neutral-900" />
        </button>
        <div className="flex-1 flex items-center gap-2.5 bg-neutral-50 border-2 border-primary rounded-xl px-3.5 py-2.5">
          <MapPin className="w-[17px] h-[17px] text-primary shrink-0" />
          <input
            autoFocus
            type="text"
            placeholder={t('search.citySearchPlaceholder')}
            value={localCity}
            onChange={e => setLocalCity(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            className="flex-1 min-w-0 text-[16px] text-neutral-900 outline-none bg-transparent"
          />
          {localCity.length > 0 && (
            <button
              type="button"
              onClick={() => setLocalCity('')}
              aria-label={t('search.clearCity')}
              className="text-neutral-400 hover:text-neutral-600 p-1 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto pt-2 pb-8">
        <p className="px-5 pt-3 pb-1.5 text-[11px] font-extrabold tracking-widest uppercase text-neutral-400">{t('search.citiesHeading')}</p>
        {filtered.length === 0 ? (
          <p className="px-5 py-3 text-[14px] text-neutral-400">{t('search.noResults', { query: localCity })}</p>
        ) : (
          filtered.map(c => (
            <button
              key={c}
              type="button"
              onClick={() => onPickCity(c)}
              className="w-full flex items-center gap-3 px-5 py-3 hover:bg-neutral-50 transition-colors text-left"
            >
              <div className="w-[34px] h-[34px] rounded-[10px] bg-primary-bg flex items-center justify-center shrink-0">
                <MapPin className="w-[17px] h-[17px] text-primary" />
              </div>
              <span className="text-[14.5px] text-neutral-900">{c}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
