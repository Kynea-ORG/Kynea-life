'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { ArrowRight, Music, Search, UserRound } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { useSearchSuggestions } from '@/lib/hooks/useSearchSuggestions';
import { translateClassType, translateStyleName } from '@/lib/i18n/catalog';
import type { SearchStyleOption, SuggestedClass, SuggestedProfile } from '@/lib/search/suggest';
import type { SuggestionNavigation } from '@/lib/search/suggestionNavigation';

const lists = {
  hero: 'home_search_autocomplete',
  compact: 'home_compact_autocomplete',
  mobile: 'home_mobile_autocomplete',
  resultados: 'resultados_search_autocomplete',
} as const;

type Option =
  | { kind: 'style'; item: SearchStyleOption }
  | { kind: 'class'; item: SuggestedClass }
  | { kind: 'profile'; item: SuggestedProfile }
  | { kind: 'see-all' };

type Props = {
  instanceId: keyof typeof lists;
  query: string;
  styles: SearchStyleOption[];
  enabled: boolean;
  navigation: SuggestionNavigation;
  onChange: (text: string) => void;
  onSubmit: () => void;
  requireEdit?: boolean;
  /** El overlay móvil permanece abierto al ocultar el teclado virtual. */
  dismissOnBlur?: boolean;
};

function optionId(instance: string, option: Option) {
  const suffix = option.kind === 'see-all' ? option.kind : `${option.kind}-${option.item.id}`;
  return `${instance}-opt-${suffix}`;
}

// Una sola máquina de teclado para los cuatro inputs. La opción activa se
// identifica por entidad para que la llegada de filas no cambie la selección.
export function useSearchCombobox({
  instanceId, query, styles, enabled, navigation, onChange, onSubmit, requireEdit = false, dismissOnBlur = true,
}: Props) {
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [hasUserTyped, setHasUserTyped] = useState(false);
  const [composing, setComposing] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const expanded = enabled && !dismissed && !composing && !!query.trim()
    && (focused || !dismissOnBlur) && (!requireEdit || hasUserTyped);
  const results = useSearchSuggestions({ query, styles, enabled: expanded });
  const listboxId = `${instanceId}-listbox`;
  // Anclar Ver todos arriba evita que se mueva bajo el puntero al llegar la RPC.
  const options: Option[] = [
    { kind: 'see-all' },
    ...results.styles.map(item => ({ kind: 'style' as const, item })),
    ...results.classes.map(item => ({ kind: 'class' as const, item })),
    ...results.profiles.map(item => ({ kind: 'profile' as const, item })),
  ];
  const active = expanded ? options.find(option => optionId(instanceId, option) === selectedId) : undefined;

  function dismiss() {
    setDismissed(true);
    setSelectedId(undefined);
  }

  function close() {
    dismiss();
    setHasUserTyped(false);
  }

  if (!enabled && (focused || dismissed || composing || hasUserTyped)) {
    setDismissed(false);
    setSelectedId(undefined);
    setHasUserTyped(false);
    setFocused(false);
    setComposing(false);
  }

  useEffect(() => {
    if (!enabled) inputRef.current?.blur();
  }, [enabled]);

  function change(value: string) {
    onChange(value);
    setSelectedId(undefined);
    setHasUserTyped(focused && !!value.trim());
    setDismissed(false);
  }

  function choose(option: Option) {
    if (!enabled || composing) return;
    close();
    const list = lists[instanceId];
    switch (option.kind) {
      case 'style': return navigation.goToStyle(option.item, query, list);
      case 'class': return navigation.goToClass(option.item, query, list);
      case 'profile': return navigation.goToProfile(option.item, query, list);
      case 'see-all': return onSubmit();
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    choose({ kind: 'see-all' });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      if (expanded) event.preventDefault();
      // Conserva la edición durante el foco actual para reabrir con las flechas.
      dismiss();
    } else if (event.key === 'Tab' && dismissOnBlur) {
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!query.trim() || !enabled || (requireEdit && !hasUserTyped)) return;
      event.preventDefault();
      if (!expanded) return setDismissed(false);
      const down = event.key === 'ArrowDown';
      // Desde el input, ↓ salta a la primera entidad y ↑ a Ver todos.
      const index = active ? options.indexOf(active) : down ? 0 : 1;
      const next = (index + (down ? 1 : -1) + options.length) % options.length;
      setSelectedId(optionId(instanceId, options[next]));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active ?? { kind: 'see-all' });
    }
  }

  function clear() {
    change('');
    inputRef.current?.focus();
  }

  return {
    focused, expanded, close, submit, clear,
    inputProps: {
      ref: inputRef, role: 'combobox', autoComplete: 'off', 'aria-autocomplete': 'list' as const,
      'aria-expanded': expanded, 'aria-controls': expanded ? listboxId : undefined,
      'aria-activedescendant': active ? selectedId : undefined,
      onFocus: () => { setFocused(true); setDismissed(false); },
      onBlur: () => {
        setFocused(false);
        setComposing(false);
        if (dismissOnBlur) close();
        else setSelectedId(undefined);
      },
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => change(event.target.value),
      onCompositionStart: () => { setComposing(true); setSelectedId(undefined); },
      onCompositionEnd: () => setComposing(false),
      onKeyDown,
    },
    dropdown: (
      <SearchSuggestionsDropdown
        instanceId={instanceId} expanded={expanded} options={options} status={results.status} query={query.trim()}
        activeId={active ? selectedId : undefined} onSelect={choose}
      />
    ),
  };
}

export default function SearchSuggestionsDropdown({ instanceId, expanded, options, status, query, activeId, onSelect }: {
  instanceId: Props['instanceId'];
  expanded: boolean;
  options: Option[];
  status: ReturnType<typeof useSearchSuggestions>['status'];
  query: string;
  activeId?: string;
  onSelect: (option: Option) => void;
}) {
  const t = useTranslations('common.searchPredict');
  const locale = useLocale();
  const messages = useMessages();
  const headings = { style: t('stylesHeading'), class: t('classesHeading'), profile: t('teachersHeading') };
  const announcement = !expanded ? '' : status === 'loading' ? t('searching')
    : status === 'success' && options.length === 1 ? t('noMatches') : '';

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function content(option: Option) {
    if (option.kind === 'see-all') {
      return <><ArrowRight className="size-4 shrink-0" /><span className="truncate">{t('seeAllResults', { query })}</span></>;
    }
    if (option.kind === 'style') {
      return <><Search className="size-4 text-primary shrink-0" /><span className="truncate">{translateStyleName(option.item, locale)}</span></>;
    }
    const isClass = option.kind === 'class';
    const Icon = isClass ? Music : UserRound;
    const detail = isClass
      ? [option.item.mainStyle && translateStyleName(option.item.mainStyle, locale), translateClassType(messages, option.item.type)].filter(Boolean).join(' · ')
      : t(option.item.role === 'academia' ? 'roleAcademy' : 'roleTeacher');
    return <>
      {!isClass && option.item.photo && /^https:\/\//i.test(option.item.photo) ? (
        <span className="relative size-8 rounded-full overflow-hidden shrink-0">
          <SmartImage src={option.item.photo} alt="" fill sizes="32px" className="object-cover" />
        </span>
      ) : <Icon className="size-4 text-primary shrink-0" />}
      <span className="min-w-0">
        <span className="block truncate">{isClass ? option.item.title : option.item.name}</span>
        <span className="block truncate text-xs font-normal text-neutral-500">{detail}</span>
      </span>
    </>;
  }

  return (
    <div className={!expanded ? 'contents' : instanceId === 'mobile' ? 'px-3 py-2' : 'absolute inset-x-0 top-full z-30 mt-2 max-h-[min(54dvh,26rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-2 text-left shadow-xl ring-1 ring-black/5'}>
      {expanded && (
        <div role="listbox" aria-label={t('listboxAria')} id={`${instanceId}-listbox`} onMouseDown={event => event.preventDefault()}>
          {options.map((option, index) => {
            const id = optionId(instanceId, option);
            const heading = option.kind !== 'see-all' && options[index - 1]?.kind !== option.kind && headings[option.kind];
            return (
              <div key={id} role="presentation">
                {heading && <div aria-hidden="true" className="px-3 pt-3 pb-1 text-xs font-bold text-neutral-500">{heading}</div>}
                <div id={id} role="option" aria-selected={activeId === id} onClick={() => onSelect(option)}
                  className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer rounded-xl text-sm font-semibold hover:bg-neutral-50 aria-selected:bg-primary-bg ${option.kind === 'see-all' ? 'text-primary' : 'text-neutral-900'}`}>
                  {content(option)}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div aria-live="polite" className="text-sm text-neutral-500 not-empty:px-3 not-empty:py-2">{announcement}</div>
    </div>
  );
}
