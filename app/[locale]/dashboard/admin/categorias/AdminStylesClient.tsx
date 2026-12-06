'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Tags,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { DEFAULT_LOCALE, LOCALES, type AppLocale } from '@/i18n/routing';
import ErrorBanner from '@/components/ErrorBanner';
import { normalizeStyleSlug } from '@/lib/i18n/catalog';
import {
  createDanceStyle,
  restoreDanceStyle,
  softDeleteDanceStyle,
  updateDanceStyle,
  uploadDanceStyleImage,
  type StyleActionErrorCode,
} from '@/lib/admin/styles-actions';
import type { AdminDanceStyle } from '@/lib/types';

type StatusFilter = 'active' | 'deleted' | 'all';

const PAGE_SIZE = 15;
const TRANSLATABLE_LOCALES: readonly AppLocale[] = LOCALES.filter(
  locale => locale !== DEFAULT_LOCALE,
);

function buildTranslationsState(
  source?: Partial<Record<string, string>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const locale of TRANSLATABLE_LOCALES) {
    next[locale] = source?.[locale] ?? '';
  }
  return next;
}

function getPageNumbers(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  if (currentPage > 3) pages.push('ellipsis');
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let i = start; i <= end; i += 1) {
    pages.push(i);
  }
  if (currentPage < totalPages - 2) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

interface StyleFormState {
  name: string;
  slug: string;
  translations: Record<string, string>;
  emoji: string;
  is_featured: boolean;
  image_url: string;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function sortStyles(list: AdminDanceStyle[]): AdminDanceStyle[] {
  return [...list].sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
  );
}

export default function AdminStylesClient({
  initialStyles,
}: {
  initialStyles: AdminDanceStyle[];
}) {
  const t = useTranslations('dashboard.admin.categorias');
  const localeLabels = t.raw('locales') as Record<string, string> | undefined;
  const translationPlaceholders = t.raw('modal.translationPlaceholders') as
    | Record<string, string>
    | undefined;
  const router = useRouter();

  const [prevInitialStyles, setPrevInitialStyles] = useState(initialStyles);
  const [styles, setStyles] = useState<AdminDanceStyle[]>(() => sortStyles(initialStyles));
  if (prevInitialStyles !== initialStyles) {
    setPrevInitialStyles(initialStyles);
    setStyles(sortStyles(initialStyles));
  }
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('active');
  const [page, setPage] = useState(1);
  const [pageError, setPageError] = useState('');
  const [processingId, setProcessingId] = useState<number | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStyle, setEditingStyle] = useState<AdminDanceStyle | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState<StyleFormState>(() => ({
    name: '',
    slug: '',
    translations: buildTranslationsState(),
    emoji: '',
    is_featured: false,
    image_url: '',
  }));
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Soft delete confirmation dialog state
  const [deletingStyle, setDeletingStyle] = useState<AdminDanceStyle | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!modalOpen && !deletingStyle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!submitting && !uploadingImage && modalOpen) setModalOpen(false);
        if (!deleting && deletingStyle) setDeletingStyle(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, deletingStyle, submitting, uploadingImage, deleting]);

  const counts = useMemo(() => {
    let active = 0;
    let deleted = 0;
    for (const s of styles) {
      if (s.deleted_at) deleted += 1;
      else active += 1;
    }
    return { total: styles.length, active, deleted };
  }, [styles]);

  const filteredStyles = useMemo(() => {
    const q = normalizeSearchText(search);
    return styles.filter(style => {
      if (filter === 'active' && style.deleted_at) return false;
      if (filter === 'deleted' && !style.deleted_at) return false;
      if (!q) return true;
      const haystack = normalizeSearchText(
        [
          style.name,
          style.slug,
          ...TRANSLATABLE_LOCALES.map(locale => style.translations?.[locale] ?? ''),
        ].join(' '),
      );
      return haystack.includes(q);
    });
  }, [styles, search, filter]);

  const totalPages = Math.max(1, Math.ceil(filteredStyles.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const paginatedStyles = useMemo(
    () => filteredStyles.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredStyles, startIndex],
  );
  const showingFrom = filteredStyles.length === 0 ? 0 : startIndex + 1;
  const showingTo = Math.min(startIndex + PAGE_SIZE, filteredStyles.length);
  const pageNumbers = useMemo(
    () => getPageNumbers(currentPage, totalPages),
    [currentPage, totalPages],
  );

  function handleSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function handleFilterChange(nextFilter: StatusFilter) {
    setFilter(nextFilter);
    setPage(1);
  }

  function resolveActionError(code?: StyleActionErrorCode, fallback?: string): string {
    if (code) {
      return t(`errors.${code}`);
    }
    return fallback || t('errors.generic');
  }

  function renderTranslationItems(style: AdminDanceStyle) {
    return TRANSLATABLE_LOCALES.map(locale => {
      const value = style.translations?.[locale]?.trim() ?? '';
      const code = locale.toUpperCase();
      return (
        <span
          key={locale}
          title={`${code}: ${value || t('translations.missing')}`}
          className="inline-flex items-center gap-1.5 min-w-0"
        >
          <span
            className={`text-[10px] font-semibold uppercase tracking-wide rounded px-1.5 py-0.5 shrink-0 ${
              value
                ? 'bg-purple-50 text-purple-700 border border-purple-200/70'
                : 'bg-gray-100 text-gray-400 border border-gray-200/70'
            }`}
          >
            {code}
          </span>
          {value ? (
            <span className="text-xs text-gray-700 truncate max-w-[140px]">
              {value}
            </span>
          ) : (
            <span className="text-xs text-gray-400">—</span>
          )}
        </span>
      );
    });
  }

  function openCreateModal() {
    setEditingStyle(null);
    setSlugTouched(false);
    setModalError('');
    setImageError('');
    setUploadingImage(false);
    setForm({
      name: '',
      slug: '',
      translations: buildTranslationsState(),
      emoji: '',
      is_featured: false,
      image_url: '',
    });
    setModalOpen(true);
  }

  function openEditModal(style: AdminDanceStyle) {
    setEditingStyle(style);
    setSlugTouched(true);
    setModalError('');
    setImageError('');
    setUploadingImage(false);
    setForm({
      name: style.name,
      slug: style.slug,
      translations: buildTranslationsState(style.translations),
      emoji: style.emoji ?? '',
      is_featured: Boolean(style.is_featured),
      image_url: style.image_url ?? '',
    });
    setModalOpen(true);
  }

  async function handleImageFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageError('');
    if (file.size <= 0) {
      setImageError(t('errors.EMPTY_FILE'));
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setImageError(t('errors.INVALID_IMAGE_TYPE'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageError(t('errors.IMAGE_TOO_LARGE'));
      return;
    }

    setUploadingImage(true);
    try {
      const fd = new FormData();
      fd.set('file', file);
      const slugCandidate = form.slug.trim() || form.name.trim();
      if (slugCandidate) fd.set('slug', slugCandidate);

      const res = await uploadDanceStyleImage(fd);
      if (!res.ok) {
        setImageError(t(`errors.${res.code}`));
        return;
      }
      setForm(prev => ({ ...prev, image_url: res.url }));
    } catch (err) {
      setImageError(err instanceof Error ? err.message : t('errors.UPLOAD_ERROR'));
    } finally {
      setUploadingImage(false);
    }
  }

  function handleNameChange(value: string) {
    setForm(prev => ({
      ...prev,
      name: value,
      slug: !editingStyle && !slugTouched ? normalizeStyleSlug(value) : prev.slug,
    }));
  }

  function handleSlugChange(value: string) {
    setSlugTouched(true);
    setForm(prev => ({ ...prev, slug: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || uploadingImage) return;
    setModalError('');
    setSubmitting(true);

    const payload = {
      name: form.name,
      slug: form.slug,
      translations: form.translations,
      emoji: form.emoji || null,
      is_featured: form.is_featured,
      image_url: form.image_url.trim() || null,
    };

    try {
      const res = editingStyle
        ? await updateDanceStyle(editingStyle.id, payload)
        : await createDanceStyle(payload);

      if (!res.ok) {
        setModalError(resolveActionError(res.code, res.error));
        return;
      }

      if (editingStyle) {
        setStyles(prev =>
          sortStyles(
            prev.map(item =>
              item.id === editingStyle.id
                ? {
                    ...res.style,
                    classCount: item.classCount,
                    profileCount: item.profileCount,
                  }
                : item,
            ),
          ),
        );
      } else {
        setStyles(prev => sortStyles([...prev, res.style]));
      }

      setModalOpen(false);
      router.refresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmSoftDelete() {
    if (!deletingStyle) return;
    setDeleting(true);
    setPageError('');
    try {
      const res = await softDeleteDanceStyle(deletingStyle.id);
      if (!res.ok) {
        setPageError(resolveActionError(res.code, res.error));
        return;
      }
      setStyles(prev =>
        prev.map(item =>
          item.id === deletingStyle.id
            ? { ...item, deleted_at: res.style.deleted_at }
            : item,
        ),
      );
      if (filter === 'active') {
        const nextTotalPages = Math.max(1, Math.ceil((filteredStyles.length - 1) / PAGE_SIZE));
        setPage(prev => Math.min(prev, nextTotalPages));
      }
      setDeletingStyle(null);
      router.refresh();
    } catch (err) {
      setPageError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setDeleting(false);
    }
  }

  async function handleRestore(style: AdminDanceStyle) {
    setProcessingId(style.id);
    setPageError('');
    try {
      const res = await restoreDanceStyle(style.id);
      if (!res.ok) {
        setPageError(resolveActionError(res.code, res.error));
        return;
      }
      setStyles(prev =>
        prev.map(item =>
          item.id === style.id ? { ...item, deleted_at: null } : item,
        ),
      );
      if (filter === 'deleted') {
        const nextTotalPages = Math.max(1, Math.ceil((filteredStyles.length - 1) / PAGE_SIZE));
        setPage(prev => Math.min(prev, nextTotalPages));
      }
      router.refresh();
    } catch (err) {
      setPageError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setProcessingId(null);
    }
  }

  const filterTabs: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'active', label: t('filters.active'), count: counts.active },
    { key: 'deleted', label: t('filters.deleted'), count: counts.deleted },
    { key: 'all', label: t('filters.all'), count: counts.total },
  ];

  return (
    <div className="p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
          <p className="text-neutral-600 text-sm mt-1">
            {t('subtitle', {
              total: counts.total,
              active: counts.active,
              deleted: counts.deleted,
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-1.5 text-sm font-bold px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-btn transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {t('newButton')}
        </button>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 mb-5">
        <div className="flex-1 flex items-center gap-2 border border-neutral-200 rounded-xl px-3 py-2 bg-white focus-within:border-neutral-900 transition-colors">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={e => handleSearchChange(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchAria')}
            className="flex-1 min-w-0 text-sm outline-none bg-transparent text-neutral-900 placeholder:text-neutral-400"
          />
          {search && (
            <button
              type="button"
              onClick={() => handleSearchChange('')}
              aria-label={t('clearSearch')}
              className="text-neutral-400 hover:text-neutral-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5" role="group">
          {filterTabs.map(tab => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleFilterChange(tab.key)}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-btn border transition-colors ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full ${
                    active ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {pageError && <ErrorBanner className="mb-4">{pageError}</ErrorBanner>}

      {/* Empty State */}
      {filteredStyles.length === 0 ? (
        <div className="bg-white rounded-xl border border-neutral-200 text-center py-16 px-6">
          <div className="w-11 h-11 rounded-full bg-neutral-100 flex items-center justify-center mx-auto mb-3">
            <Tags className="w-5 h-5 text-neutral-500" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-neutral-900 mb-1">{t('empty.title')}</h3>
          <p className="text-sm text-neutral-600">
            {styles.length === 0 ? t('empty.initial') : t('empty.filtered')}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div
            role="table"
            aria-label={t('title')}
            className="hidden lg:block bg-white rounded-xl shadow-sm border border-neutral-900 overflow-hidden"
          >
            <div
              role="row"
              className="grid gap-3 px-5 py-3.5 border-b border-neutral-100 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
              style={{ gridTemplateColumns: '1.8fr 1.1fr 1.3fr 120px 150px' }}
            >
              <span role="columnheader">{t('columns.nameEs')}</span>
              <span role="columnheader">{t('columns.translations')}</span>
              <span role="columnheader">{t('columns.slug')}</span>
              <span role="columnheader">{t('columns.status')}</span>
              <span role="columnheader" className="text-right">
                {t('columns.actions')}
              </span>
            </div>

            <div role="rowgroup" className="divide-y divide-neutral-100">
              {paginatedStyles.map(style => {
                const isDeleted = Boolean(style.deleted_at);
                const isProcessing = processingId === style.id;
                return (
                  <div
                    key={style.id}
                    role="row"
                    className={`grid gap-3 items-center px-5 py-3.5 ${
                      isDeleted ? 'bg-neutral-50/70' : ''
                    }`}
                    style={{ gridTemplateColumns: '1.8fr 1.1fr 1.3fr 120px 150px' }}
                  >
                    <div role="cell" className="min-w-0 flex items-center gap-3">
                      {style.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={style.image_url}
                          alt={style.name}
                          className="w-9 h-9 rounded-lg object-cover border border-gray-200 shrink-0"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-9 h-9 rounded-lg bg-gray-50 border border-gray-200/80 flex items-center justify-center shrink-0"
                        >
                          <ImageIcon className="w-4 h-4 text-gray-300" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="font-semibold text-sm text-neutral-900 truncate">
                            {style.name}
                          </p>
                          {style.is_featured && (
                            <span
                              title={t('badges.featured')}
                              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200/80"
                            >
                              <Star className="w-3 h-3 text-purple-600 fill-current" aria-hidden="true" />
                              {t('badges.featured')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-[11px] text-neutral-400">
                          <span className="inline-flex items-center gap-1">
                            <BookOpen className="w-3 h-3" aria-hidden="true" />
                            {t('usage.classes', { count: style.classCount })}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3" aria-hidden="true" />
                            {t('usage.profiles', { count: style.profileCount })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div role="cell" className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {renderTranslationItems(style)}
                    </div>

                    <div role="cell" className="min-w-0">
                      <code className="text-[11px] bg-neutral-100 text-neutral-700 px-2 py-0.5 rounded font-mono truncate block max-w-full">
                        {style.slug}
                      </code>
                    </div>

                    <div role="cell">
                      {isDeleted ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-neutral-200/80 text-neutral-700">
                          <Archive className="w-3 h-3" aria-hidden="true" />
                          {t('status.deleted')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-green-bg text-green-dark">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          {t('status.active')}
                        </span>
                      )}
                    </div>

                    <div role="cell" className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(style)}
                        disabled={isProcessing}
                        className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 border border-neutral-900 text-neutral-800 hover:bg-neutral-50 rounded-btn transition-colors disabled:opacity-50"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('actions.edit')}
                      </button>

                      {isDeleted ? (
                        <button
                          type="button"
                          onClick={() => handleRestore(style)}
                          disabled={isProcessing}
                          aria-label={t('actions.restore')}
                          title={t('actions.restore')}
                          className="inline-flex items-center justify-center w-8 h-8 border border-neutral-900 text-neutral-800 hover:bg-neutral-900 hover:text-white rounded-btn transition-colors disabled:opacity-50"
                        >
                          {isProcessing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletingStyle(style)}
                          disabled={isProcessing}
                          aria-label={t('actions.delete')}
                          title={t('actions.delete')}
                          className="inline-flex items-center justify-center w-8 h-8 border border-neutral-200 text-neutral-500 hover:border-red hover:text-red rounded-btn transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile / Tablet Cards */}
          <div className="lg:hidden space-y-3">
            {paginatedStyles.map(style => {
              const isDeleted = Boolean(style.deleted_at);
              const isProcessing = processingId === style.id;
              return (
                <div
                  key={style.id}
                  className={`bg-white rounded-xl border border-neutral-900 p-4 shadow-sm ${
                    isDeleted ? 'opacity-85' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {style.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={style.image_url}
                          alt={style.name}
                          className="w-9 h-9 rounded-lg object-cover border border-gray-200 shrink-0"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-9 h-9 rounded-lg bg-gray-50 border border-gray-200/80 flex items-center justify-center shrink-0"
                        >
                          <ImageIcon className="w-4 h-4 text-gray-300" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="font-bold text-neutral-900 text-sm truncate">
                            {style.name}
                          </h3>
                          {style.is_featured && (
                            <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200/80">
                              <Star className="w-3 h-3 text-purple-600 fill-current" aria-hidden="true" />
                              {t('badges.featured')}
                            </span>
                          )}
                        </div>
                        <code className="text-[11px] text-neutral-500 font-mono mt-1 block truncate">
                          {style.slug}
                        </code>
                      </div>
                    </div>
                    {isDeleted ? (
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-neutral-200/80 text-neutral-700">
                        <Archive className="w-3 h-3" aria-hidden="true" />
                        {t('status.deleted')}
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-green-bg text-green-dark">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        {t('status.active')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-3">
                    {renderTranslationItems(style)}
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-neutral-100">
                    <div className="flex items-center gap-3 text-[11px] text-neutral-500">
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3 h-3" aria-hidden="true" />
                        {t('usage.classes', { count: style.classCount })}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3" aria-hidden="true" />
                        {t('usage.profiles', { count: style.profileCount })}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(style)}
                        disabled={isProcessing}
                        className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 border border-neutral-900 text-neutral-800 rounded-btn"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('actions.edit')}
                      </button>
                      {isDeleted ? (
                        <button
                          type="button"
                          onClick={() => handleRestore(style)}
                          disabled={isProcessing}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 bg-neutral-900 text-white rounded-btn disabled:opacity-50"
                        >
                          {isProcessing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {t('actions.restore')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletingStyle(style)}
                          disabled={isProcessing}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 border border-red/40 text-red rounded-btn"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {t('actions.delete')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          <nav
            aria-label={t('pagination.ariaLabel')}
            className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <p className="text-xs text-neutral-500">
              {t('pagination.showing', {
                from: showingFrom,
                to: showingTo,
                total: filteredStyles.length,
              })}
            </p>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  aria-label={t('pagination.previous')}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-400 rounded-btn transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('pagination.previous')}</span>
                </button>

                {pageNumbers.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      aria-hidden="true"
                      className="px-1.5 text-xs text-neutral-400 select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      aria-label={t('pagination.page', { page: item })}
                      aria-current={item === currentPage ? 'page' : undefined}
                      className={`min-w-8 h-8 px-2 text-xs font-semibold rounded-btn border transition-colors ${
                        item === currentPage
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                      }`}
                    >
                      {item}
                    </button>
                  ),
                )}

                <button
                  type="button"
                  onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  aria-label={t('pagination.next')}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-400 rounded-btn transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <span className="hidden sm:inline">{t('pagination.next')}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </nav>
        </>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="style-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="bg-white rounded-2xl border border-neutral-900 shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100">
              <h2 id="style-modal-title" className="text-lg font-black text-neutral-900">
                {editingStyle ? t('modal.editTitle') : t('modal.createTitle')}
              </h2>
              <button
                type="button"
                onClick={() => !submitting && !uploadingImage && setModalOpen(false)}
                aria-label={t('modal.closeAria')}
                className="text-neutral-400 hover:text-neutral-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {modalError && <ErrorBanner>{modalError}</ErrorBanner>}

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                  {t('modal.nameLabel')} <span className="text-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.name}
                  onChange={e => handleNameChange(e.target.value)}
                  placeholder={t('modal.namePlaceholder')}
                  className="w-full border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-neutral-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                  {t('modal.slugLabel')} <span className="text-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.slug}
                  onChange={e => handleSlugChange(e.target.value)}
                  placeholder={t('modal.slugPlaceholder')}
                  className="w-full border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm font-mono text-neutral-900 outline-none focus:border-neutral-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {TRANSLATABLE_LOCALES.map(locale => {
                  const code = locale.toUpperCase();
                  const language = localeLabels?.[locale] ?? code;
                  const placeholder =
                    translationPlaceholders?.[locale] ??
                    t('modal.translationPlaceholderFallback', { code });

                  return (
                    <div key={locale}>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        {t('modal.translationLabel', { language, code })}
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={form.translations[locale] ?? ''}
                        onChange={e =>
                          setForm(prev => ({
                            ...prev,
                            translations: {
                              ...prev.translations,
                              [locale]: e.target.value,
                            },
                          }))
                        }
                        placeholder={placeholder}
                        className="w-full border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-neutral-900"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                  {t('modal.imageLabel')}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageFileChange}
                  disabled={uploadingImage || submitting}
                  className="hidden"
                />
                <div className="flex items-center gap-4 rounded-xl border border-neutral-200 p-3 bg-neutral-50/60">
                  <div className="relative w-28 h-20 rounded-lg overflow-hidden border border-neutral-200 bg-neutral-100 shrink-0 flex items-center justify-center">
                    {form.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={form.image_url}
                        alt={form.name || t('modal.imagePreviewAlt')}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-neutral-400" aria-hidden="true" />
                    )}
                    {uploadingImage && (
                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 text-white animate-spin" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadingImage || submitting}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 border border-neutral-900 text-neutral-900 bg-white hover:bg-neutral-100 rounded-btn transition-colors disabled:opacity-50"
                      >
                        {uploadingImage ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {uploadingImage
                          ? t('modal.imageUploading')
                          : form.image_url
                            ? t('modal.imageChange')
                            : t('modal.imageUpload')}
                      </button>

                      {form.image_url && (
                        <button
                          type="button"
                          onClick={() => {
                            setImageError('');
                            setForm(prev => ({ ...prev, image_url: '' }));
                          }}
                          disabled={uploadingImage || submitting}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 border border-red/40 text-red bg-white hover:bg-red-bg rounded-btn transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {t('modal.imageRemove')}
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1.5">{t('modal.imageHint')}</p>
                  </div>
                </div>
                {imageError && <p className="text-xs text-red mt-1.5">{imageError}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2 h-[42px] bg-neutral-50/60">
                  <span
                    id="style-featured-label"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900"
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${form.is_featured ? 'text-purple-600 fill-purple-600' : 'text-neutral-400'}`}
                      aria-hidden="true"
                    />
                    {t('modal.featuredLabel')}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.is_featured}
                    aria-labelledby="style-featured-label"
                    onClick={() => setForm(prev => ({ ...prev, is_featured: !prev.is_featured }))}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      form.is_featured ? 'bg-purple-600' : 'bg-neutral-300'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        form.is_featured ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    {t('modal.emojiLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    value={form.emoji}
                    onChange={e => setForm(prev => ({ ...prev, emoji: e.target.value }))}
                    placeholder={t('modal.emojiPlaceholder')}
                    className="w-full h-[42px] border border-neutral-300 rounded-xl px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-neutral-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting || uploadingImage}
                  className="text-xs font-semibold px-4 py-2.5 border border-neutral-300 text-neutral-700 hover:bg-neutral-50 rounded-btn transition-colors disabled:opacity-50"
                >
                  {t('modal.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploadingImage}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-btn transition-colors disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {submitting
                    ? t('modal.saving')
                    : editingStyle
                      ? t('modal.save')
                      : t('modal.create')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Soft Delete Confirmation Dialog */}
      {deletingStyle && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-style-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="bg-white rounded-2xl border border-neutral-900 shadow-xl w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-bg text-red flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="delete-style-title" className="text-base font-black text-neutral-900">
                  {t('confirmDelete.title')}
                </h2>
                <p className="text-sm text-neutral-600 mt-1.5">
                  {t('confirmDelete.description', { name: deletingStyle.name })}
                </p>
                {(deletingStyle.classCount > 0 || deletingStyle.profileCount > 0) && (
                  <p className="text-xs font-medium text-neutral-700 bg-neutral-100 rounded-lg px-3 py-2 mt-3">
                    {t('confirmDelete.usageNotice', {
                      classes: deletingStyle.classCount,
                      profiles: deletingStyle.profileCount,
                    })}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setDeletingStyle(null)}
                disabled={deleting}
                className="text-xs font-semibold px-4 py-2.5 border border-neutral-300 text-neutral-700 hover:bg-neutral-50 rounded-btn transition-colors disabled:opacity-50"
              >
                {t('confirmDelete.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmSoftDelete}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 bg-red hover:opacity-90 text-white rounded-btn transition-opacity disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {deleting ? t('confirmDelete.deleting') : t('confirmDelete.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
