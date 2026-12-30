'use client';
import { useState, useRef, useTransition, useMemo, useEffect } from 'react';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import {
  ChevronLeft, ChevronRight, Plus, Trash2, Save,
  Upload, MapPin, Monitor, Loader2, X, Shield, Building2, UserCheck, ExternalLink,
  Star, Search, Check,
} from 'lucide-react';
import { createClass, updateClassFromForm } from '@/lib/classes/actions';
import type { AssignableProfile } from '@/lib/classes/queries';
import { trackCreateClassStepComplete, trackClassCreated, trackCreateClassBlocked } from '@/lib/analytics';
import { startRouteProgress, stopRouteProgress } from '@/lib/navigation/progress';
import { uploadClassImage } from '@/lib/classes/imageActions';
import ImagePositionPicker from '@/components/ImagePositionPicker';
import { getImageDimensions, MIN_IMAGE_DIMENSION } from '@/lib/imageDimensions';
import { compressImage } from '@/lib/images/compressImage';
import {
  MAX_FULL_DESC, validateForPublish, formDataToValidationInput, parsePublishError, profileFixHref,
} from '@/lib/classes/validation';
import { overnightDurationLabel } from '@/lib/classes/detailInfo';
import PlacesAddressField from '@/components/PlacesAddressField';
import CurrencySelect from '@/components/CurrencySelect';
import { getCurrencySymbol } from '@/lib/currencies';
import { translateDay, translateLevel, translateStyleName } from '@/lib/i18n/catalog';
import { getIntlLocale } from '@/lib/i18n/format';
import { getLocalizedShortMonth } from '@/lib/i18n/actionErrors';
import type { DanceClass, DbDanceStyle, StyleTranslations } from '@/lib/types';
import WizardShell from './WizardShell';
import YearMonthPicker from './YearMonthPicker';
import AssignableProfileSelect from './AssignableProfileSelect';
import { limaToday, parseSeriesMonths } from '@/lib/classes/series';
import { slugifyTitle, sanitizeSlugInput } from '@/lib/classes/slug';
import { useFeatureFlag } from '@/components/FeatureFlagsProvider';

// Maps a validator field name to the wizard step where it's editable, so a
// blocked publish attempt can jump the user straight to the offending step.
const FIELD_STEP: Record<string, number> = {
  title: 0, style: 0, level: 0, fullDesc: 0, coverImage: 0,
  assignedTeacherId: 0, externalOrganizerName: 0, externalInfoUrl: 0,
  schedule: 1, startDate: 1, endDate: 1, modality: 1, address: 1, city: 1, district: 1, accessLink: 1,
  price: 2,
};

// ─── Constants ────────────────────────────────────────────────────────────────

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

type Slot = { startDate?: string; endDate?: string; days: string[]; startTime: string; endTime: string };

function isRedirectError(err: unknown): boolean {
  if (err instanceof Error && err.message === 'NEXT_REDIRECT') return true;
  if (typeof err === 'object' && err !== null && 'digest' in err) {
    const digest = (err as { digest?: unknown }).digest;
    return typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT');
  }
  return false;
}

function buildInitialForm(editClass: DanceClass | null) {
  if (!editClass) {
    return {
      type: 'taller',
      title: '',
      slug: '',
      styles: [] as string[],
      mainStyle: '',
      level: '',
      shortDesc: '',
      fullDesc: '',
      startDate: '',
      endDate: '',
      recurrence: 'mensual',
      priceType: 'Mensual',
      price: '',
      offerPrice: '',
      currency: 'PEN',
      maxSpots: '',
      bookingMode: 'none',
      cancellationPolicy: 'moderada',
      reminderHoursBefore: '24',
      contactMode: 'whatsapp',
      modality: 'Presencial',
      city: 'Lima',
      district: '',
      country: 'PE',
      address: '',
      venueName: '',
      reference: '',
      mapsUrl: '',
      placeId: '',
      lat: '',
      lng: '',
      platform: '',
      accessLink: '',
      videoUrl: '',
      footwear: [] as string[],
      clothing: '',
      prerequisites: [] as string[],
      ageGroup: '',
      toBring: [] as string[],
      status: 'draft',
      seriesMonths: [] as string[],
      superuserMode: 'assigned' as 'assigned' | 'external',
      assignedTeacherId: '',
      externalOrganizerName: '',
      externalInfoUrl: '',
      externalWhatsapp: '',
      externalInstagram: '',
    };
  }
  const initialMainStyle = editClass.style ?? '';
  const initialStyles = [
    ...new Set([
      ...(initialMainStyle ? [initialMainStyle] : []),
      ...(editClass.secondaryStyles ?? []).map(s => s.name),
    ]),
  ];
  return {
    type: editClass.type ?? 'taller',
    title: editClass.title ?? '',
    slug: editClass.slug ?? '',
    styles: initialStyles,
    mainStyle: initialMainStyle,
    level: editClass.level ?? '',
    shortDesc: editClass.shortDescription ?? '',
    fullDesc: editClass.fullDescription ?? '',
    startDate: editClass.startDate ?? '',
    endDate: editClass.endDate ?? '',
    recurrence: editClass.recurrence ?? 'mensual',
    priceType: editClass.priceType ?? 'Mensual',
    price: editClass.price ? String(editClass.price) : '',
    offerPrice: editClass.offerPrice ? String(editClass.offerPrice) : '',
    currency: editClass.currency ?? 'PEN',
    maxSpots: editClass.maxSpots ? String(editClass.maxSpots) : '',
    bookingMode: editClass.bookingMode ?? 'none',
    cancellationPolicy: editClass.cancellationPolicy ?? 'moderada',
    reminderHoursBefore: String(editClass.reminderHoursBefore ?? 24),
    contactMode: editClass.contactMode ?? 'whatsapp',
    modality: editClass.modality ?? 'Presencial',
    city: editClass.city ?? 'Lima',
    district: editClass.district ?? '',
    country: editClass.countryCode ?? 'PE',
    address: editClass.address ?? '',
    venueName: editClass.venueName ?? '',
    reference: editClass.reference ?? '',
    mapsUrl: editClass.mapsUrl ?? '',
    placeId: editClass.placeId ?? '',
    lat: editClass.lat != null ? String(editClass.lat) : '',
    lng: editClass.lng != null ? String(editClass.lng) : '',
    platform: editClass.platform ?? '',
    accessLink: editClass.accessLink ?? '',
    videoUrl: editClass.videoUrl ?? '',
    footwear: editClass.footwear ?? [],
    clothing: editClass.clothing ?? '',
    prerequisites: editClass.requirements ?? [],
    ageGroup: editClass.ageGroup ?? '',
    toBring: editClass.toBring ?? [],
    status: editClass.status ?? 'draft',
    seriesMonths: [] as string[],
    superuserMode: (editClass.externalOrganizer ? 'external' : 'assigned') as 'assigned' | 'external',
    assignedTeacherId: editClass.externalOrganizer ? '' : (editClass.teacher?.id ?? ''),
    externalOrganizerName: editClass.externalOrganizer?.name ?? '',
    externalInfoUrl: editClass.externalOrganizer?.infoUrl ?? '',
    externalWhatsapp: editClass.externalOrganizer?.whatsapp ?? '',
    externalInstagram: editClass.externalOrganizer?.instagram ?? '',
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Pill({ active, onClick, disabled, badge, children }: {
  active: boolean; onClick: () => void; disabled?: boolean; badge?: string; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full px-3.5 py-1.5 border text-[13px] font-semibold transition-[background-color,color] inline-flex items-center gap-1.5 ${
        disabled
          ? 'border-neutral-100 text-neutral-300 cursor-not-allowed opacity-60'
          : active
            ? 'bg-primary text-white border-neutral-900'
            : 'border-neutral-900 text-neutral-600 hover:bg-neutral-50'
      }`}
    >
      {children}
      {badge && (
        <span className="text-[10px] font-bold uppercase tracking-wide bg-neutral-100 text-neutral-400 rounded-full px-1.5 py-0.5">
          {badge}
        </span>
      )}
    </button>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-xs font-semibold text-neutral-700 mb-1">{children}</label>;
}

// Etiqueta con contador a la derecha: ahorra la línea de Hint "N/80 caracteres".
function CountLabel({ children, count, max }: { children: React.ReactNode; count: number; max: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 mb-1">
      <label className="block text-xs font-semibold text-neutral-700">{children}</label>
      <span className="text-[11px] text-neutral-400 tabular-nums">{count}/{max}</span>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] leading-snug text-neutral-400 mt-1">{children}</p>;
}

function NativeSelect({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className="input appearance-none cursor-pointer">
      {children}
    </select>
  );
}

// ─── Main form ────────────────────────────────────────────────────────────────

interface Props {
  classId: string | null;
  editClass: DanceClass | null;
  danceStyles: Pick<DbDanceStyle, 'name' | 'slug' | 'translations'>[];
  levels: string[];
  academiaPending?: boolean;
  showWhatsapp?: boolean;
  isSuperuser?: boolean;
  assignableProfiles?: AssignableProfile[];
}

export default function CrearClaseForm({
  classId,
  editClass,
  danceStyles,
  levels,
  academiaPending = false,
  showWhatsapp = true,
  isSuperuser = false,
  assignableProfiles = [],
}: Props) {
  useRouter();
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const t = useTranslations('dashboard.wizard');
  const isEdit = Boolean(classId);

  const steps = useMemo(
    () => [
      { label: t('steps.basic') },
      { label: t('steps.schedule') },
      { label: t('steps.pricing') },
      { label: t('steps.review') },
    ],
    [t],
  );

  const styleOptions = useMemo(() => {
    const base: Array<{ name: string; slug: string; translations?: StyleTranslations | null; archived?: boolean }> =
      danceStyles.map(s => ({ name: s.name, slug: s.slug, translations: s.translations }));
    if (isEdit && editClass) {
      if (editClass.style && !base.some(s => s.name === editClass.style)) {
        base.unshift({
          name: editClass.style,
          slug: editClass.styleSlug,
          translations: editClass.styleTranslations ?? null,
          archived: true,
        });
      }
      for (const sec of editClass.secondaryStyles ?? []) {
        if (sec.name && !base.some(s => s.name === sec.name)) {
          base.push({
            name: sec.name,
            slug: sec.slug,
            translations: sec.translations ?? null,
            archived: true,
          });
        }
      }
    }
    return base;
  }, [danceStyles, isEdit, editClass]);
  const [styleQuery, setStyleQuery] = useState('');
  const [styleDropdownOpen, setStyleDropdownOpen] = useState(false);
  const stylePickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!styleDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (stylePickerRef.current && !stylePickerRef.current.contains(e.target as Node)) {
        setStyleDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [styleDropdownOpen]);
  const [step, setStep] = useState(0);
  const [isPending, startTransition] = useTransition();
  const [pendingAction, setPendingAction] = useState<'draft' | 'published' | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [contactGateError, setContactGateError] = useState<{ message: string; href: string; linkLabel?: string } | null>(null);
  // Starts optimistic (assumes Google will load) — PlacesAddressField flips
  // this via onFallbackChange as soon as it knows better (synchronously for
  // "no API key", async for "script/widget failed to load").
  const [addressFallback, setAddressFallback] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [coverImageUrl, setCoverImageUrl] = useState(() => editClass?.coverImage ?? '');
  const [coverImagePosition, setCoverImagePosition] = useState(() => editClass?.coverImagePosition ?? '50% 50%');
  const [coverImageZoom, setCoverImageZoom] = useState(() => editClass?.coverImageZoom ?? 1);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const [customToBring, setCustomToBring] = useState('');

  const [slots, setSlots] = useState<Slot[]>(() =>
    editClass?.timeSlots?.length
      ? (editClass.timeSlots as Slot[])
      : [{ days: [], startTime: '19:00', endTime: '20:30' }]
  );

  const [form, setForm] = useState(() => buildInitialForm(editClass));
  const canConfigureBookings = useFeatureFlag('bookings');

  const set = (k: keyof typeof form, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  const toggleStyle = (name: string) => {
    setForm(f => {
      const exists = f.styles.includes(name);
      if (exists) {
        const nextStyles = f.styles.filter(s => s !== name);
        const nextMain = f.mainStyle === name ? (nextStyles[0] ?? '') : f.mainStyle;
        return { ...f, styles: nextStyles, mainStyle: nextMain };
      }
      const nextStyles = [...f.styles, name];
      const nextMain = f.mainStyle || name;
      return { ...f, styles: nextStyles, mainStyle: nextMain };
    });
  };

  const selectMainStyle = (name: string) => {
    setForm(f => (f.styles.includes(name) ? { ...f, mainStyle: name } : f));
  };

  const filteredStyleOptions = useMemo(() => {
    const norm = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const q = norm(styleQuery);
    if (!q) return styleOptions;
    return styleOptions.filter(opt => {
      const label = translateStyleName(opt, locale);
      return norm(opt.name).includes(q) || norm(label).includes(q);
    });
  }, [styleOptions, styleQuery, locale]);

  const previewStyleSlug = useMemo(() => {
    const opt = styleOptions.find(s => s.name === form.mainStyle);
    return opt?.slug ?? editClass?.styleSlug ?? '';
  }, [styleOptions, form.mainStyle, editClass?.styleSlug]);

  // URL: al crear una clase se genera sola mientras se escribe el título, y el
  // profesor puede retocarla (ej: mi-clase-02). Una vez que la edita a mano deja de
  // seguir al título. Al editar una clase existente NO se sincroniza: cambiar la
  // URL rompe los links ya compartidos.
  const [slugTouched, setSlugTouched] = useState(false);
  const autoSlug = slugifyTitle(form.title);
  const onTitleChange = (title: string) =>
    setForm(f => ({ ...f, title, ...(!isEdit && !slugTouched ? { slug: slugifyTitle(title) } : {}) }));

  const handleFileSelect = async (file: File) => {
    if (!file) return;
    // Fast client-side UX hint only — the server is the authoritative check
    // (re-validates size + MIME + magic bytes independently).
    if (file.size > 5 * 1024 * 1024) { setUploadError(t('errors.imageTooLarge')); return; }
    setUploadError('');
    try {
      const { width, height } = await getImageDimensions(file);
      if (Math.min(width, height) < MIN_IMAGE_DIMENSION) {
        setUploadError(t('errors.imageTooSmall', { width, height, min: MIN_IMAGE_DIMENSION }));
        return;
      }
    } catch {
      setUploadError(t('errors.imageReadError'));
      return;
    }
    setUploadingImage(true);
    try {
      const fileToUpload = await compressImage(file);
      const fd = new FormData();
      fd.set('file', fileToUpload);
      const res = await uploadClassImage(fd);
      if (res.error) {
        setUploadError(res.error);
        return;
      }
      if (res.url) {
        setCoverImageUrl(res.url);
        setCoverImagePosition('50% 50%');
        setCoverImageZoom(1);
      }
    } catch (err) {
      const payload = parsePublishError(err);
      if (payload?.code === 'INVALID_IMAGE') {
        setUploadError(payload.message);
      } else {
        setUploadError(err instanceof Error ? err.message : t('errors.uploadError'));
      }
    } finally {
      setUploadingImage(false);
    }
  };

  const addSlot = () => setSlots(s => [...s, { days: [], startTime: '19:00', endTime: '20:30' }]);
  const removeSlot = (i: number) => setSlots(s => s.filter((_, idx) => idx !== i));
  const updateSlot = (i: number, key: keyof Slot, val: unknown) =>
    setSlots(s => s.map((slot, idx) => (idx === i ? { ...slot, [key]: val } : slot)));
  const toggleSlotDay = (slotIdx: number, day: string) =>
    setSlots(s =>
      s.map((slot, idx) => {
        if (idx !== slotIdx) return slot;
        const days = slot.days.includes(day) ? slot.days.filter(d => d !== day) : [...slot.days, day];
        return { ...slot, days };
      })
    );

  const goNext = () => {
    trackCreateClassStepComplete({ stepNumber: step, stepName: steps[step].label, isEdit: Boolean(classId) });
    setStep(s => Math.min(s + 1, steps.length - 1));
  };
  const goBack = () => setStep(s => Math.max(s - 1, 0));

  const handlePublish = (status: string) => {
    setSubmitError('');
    setFieldErrors({});
    setContactGateError(null);
    setPendingAction(status === 'published' ? 'published' : 'draft');
    startTransition(async () => {
      try {
        const fd = new FormData();
        fd.set('status', status);
        fd.set('type', form.type);
        fd.set('title', form.title);
        fd.set('slug', form.slug);
        form.styles.forEach(s => fd.append('styles', s));
        fd.set('mainStyle', form.mainStyle);
        fd.set('style', form.mainStyle);
        fd.set('level', form.level);
        fd.set('shortDesc', form.shortDesc);
        fd.set('fullDesc', form.fullDesc);
        fd.set('recurrence', form.recurrence);
        fd.set('startDate', form.startDate);
        fd.set('endDate', form.recurrence === 'unica' ? form.startDate : form.endDate);
        fd.set('priceType', form.priceType);
        fd.set('price', form.price);
        fd.set('offerPrice', form.offerPrice);
        fd.set('currency', form.currency);
        fd.set('maxSpots', form.maxSpots);
        const effectiveBookingMode = (isSuperuser && form.superuserMode === 'external')
          ? 'none'
          : form.bookingMode === 'session' && form.recurrence === 'unica'
            ? 'class'
            : form.bookingMode;
        fd.set('bookingMode', effectiveBookingMode);
        fd.set('cancellationPolicy', form.cancellationPolicy);
        fd.set('reminderHoursBefore', form.reminderHoursBefore);
        fd.set('modality', form.modality);
        fd.set('city', form.city);
        fd.set('district', form.district);
        fd.set('country', form.country);
        fd.set('address', form.address);
        fd.set('venueName', form.venueName);
        fd.set('reference', form.reference);
        fd.set('placeId', form.placeId);
        fd.set('lat', form.lat);
        fd.set('lng', form.lng);
        fd.set('platform', form.platform);
        fd.set('accessLink', form.accessLink);
        fd.set('footwear', JSON.stringify(form.footwear));
        fd.set('clothing', form.clothing);
        fd.set('prerequisites', JSON.stringify(form.prerequisites));
        fd.set('ageGroup', form.ageGroup);
        fd.set('contactMode', form.contactMode);
        const finalToBring = form.toBring.map(x =>
          x === 'Otro' && customToBring.trim() ? customToBring.trim() : x
        ).filter(x => x !== 'Otro' || customToBring.trim());
        fd.set('toBring', JSON.stringify(finalToBring));
        fd.set('timeSlots', JSON.stringify(slots));
        // Copias mensuales: solo al crear una clase Mensual (el servidor las valida de nuevo).
        if (!classId && form.recurrence === 'mensual' && form.seriesMonths.length > 0) {
          fd.set('seriesMonths', JSON.stringify(form.seriesMonths));
        }
        if (coverImageUrl) fd.set('coverImage', coverImageUrl);
        if (coverImageUrl) fd.set('coverImagePosition', coverImagePosition);
        if (coverImageUrl) fd.set('coverImageZoom', String(coverImageZoom));
        if (isSuperuser) {
          fd.set('superuserMode', form.superuserMode);
          fd.set('assignedTeacherId', form.assignedTeacherId);
          fd.set('externalOrganizerName', form.externalOrganizerName);
          fd.set('externalInfoUrl', form.externalInfoUrl);
          fd.set('externalWhatsapp', form.externalWhatsapp);
          fd.set('externalInstagram', form.externalInstagram);

          if (form.superuserMode === 'assigned' && !form.assignedTeacherId.trim()) {
            setFieldErrors({ assignedTeacherId: t('errors.selectAssignedField') });
            setSubmitError(t('errors.selectAssignedSubmit'));
            setStep(0);
            return;
          }
          if (form.superuserMode === 'external' && !form.externalOrganizerName.trim()) {
            setFieldErrors({ externalOrganizerName: t('errors.externalNameField') });
            setSubmitError(t('errors.externalNameSubmit'));
            setStep(0);
            return;
          }
        }

        // Draft saves stay permissive — only publish attempts are gated.
        if (status === 'published') {
          const result = validateForPublish(formDataToValidationInput(fd), { isEdit: Boolean(classId), locale });
          if (!result.ok) {
            const errorsByField: Record<string, string> = {};
            result.errors.forEach(e => { errorsByField[e.field] = e.message; });
            setFieldErrors(errorsByField);
            setSubmitError(t('errors.completeRequired'));
            const firstStep = FIELD_STEP[result.errors[0].field] ?? 0;
            setStep(firstStep);
            return;
          }
        }

        let resultAction;
        if (classId) {
          startRouteProgress();
          resultAction = await updateClassFromForm(classId, fd);
        } else {
          // createClass() redirect()s on success (see lib/classes/actions.ts) —
          // that throws NEXT_REDIRECT and unwinds straight past this call, so
          // trackClassCreated() right after `await createClass(fd)` was dead
          // code: it could never run on a successful creation, only on a
          // validation failure that returns normally instead of redirecting.
          // GA4 showed 0 class_created events despite real classes being
          // published — this was the measurement bug, not a product bug.
          try {
            startRouteProgress();
            resultAction = await createClass(fd);
          } catch (err) {
            if (isRedirectError(err)) {
              trackClassCreated({ status, classType: form.type, classStyle: form.mainStyle });
            }
            throw err;
          }
        }

        if (resultAction && !resultAction.ok) {
          stopRouteProgress();
          const payload = resultAction.error;
          if (payload.code === 'VALIDATION' && payload.errors) {
            const errorsByField: Record<string, string> = {};
            payload.errors.forEach(e => { errorsByField[e.field] = e.message; });
            setFieldErrors(errorsByField);
            setSubmitError(payload.message);
            const firstStep = FIELD_STEP[payload.errors[0].field] ?? 0;
            setStep(firstStep);
            return;
          }
          if (payload.code === 'MISSING_CONTACT_CHANNEL') {
            trackCreateClassBlocked({ isEdit: Boolean(classId) });
            setContactGateError({ message: payload.message, href: profileFixHref(payload.missing ?? []) });
            setStep(2);
            return;
          }
          if (payload.code === 'WHATSAPP_HIDDEN') {
            trackCreateClassBlocked({ isEdit: Boolean(classId) });
            setContactGateError({
              message: payload.message,
              href: '/dashboard/configuracion',
              linkLabel: t('footer.openSettings'),
            });
            setStep(2);
            return;
          }
          if (payload.code === 'ACADEMIA_NOT_APPROVED') {
            trackCreateClassBlocked({ isEdit: Boolean(classId) });
            setSubmitError(payload.message);
            return;
          }
          setSubmitError(payload.message || t('errors.saveError'));
          return;
        }
      } catch (err: unknown) {
        if (isRedirectError(err)) throw err;
        stopRouteProgress();
        const payload = parsePublishError(err);
        if (payload?.code === 'VALIDATION' && payload.errors) {
          const errorsByField: Record<string, string> = {};
          payload.errors.forEach(e => { errorsByField[e.field] = e.message; });
          setFieldErrors(errorsByField);
          setSubmitError(payload.message);
          const firstStep = FIELD_STEP[payload.errors[0].field] ?? 0;
          setStep(firstStep);
          return;
        }
        if (payload?.code === 'MISSING_CONTACT_CHANNEL') {
          trackCreateClassBlocked({ isEdit: Boolean(classId) });
          setContactGateError({ message: payload.message, href: profileFixHref(payload.missing ?? []) });
          setStep(2);
          return;
        }
        if (payload?.code === 'WHATSAPP_HIDDEN') {
          trackCreateClassBlocked({ isEdit: Boolean(classId) });
          setContactGateError({
            message: payload.message,
            href: '/dashboard/configuracion',
            linkLabel: t('footer.openSettings'),
          });
          setStep(2);
          return;
        }
        if (payload?.code === 'ACADEMIA_NOT_APPROVED') {
          trackCreateClassBlocked({ isEdit: Boolean(classId) });
          setSubmitError(payload.message);
          return;
        }
        setSubmitError(payload?.message ?? (err instanceof Error ? err.message : t('errors.saveError')));
      } finally {
        setPendingAction(null);
      }
    });
  };

  // ── Step 1: Información básica ────────────────────────────────────────────
  const selectedAssignableProfile = assignableProfiles.find(p => p.id === form.assignedTeacherId);

  const renderStep0 = () => (
    <div className="space-y-4">
      {isSuperuser && (
        <div className="border border-neutral-200 rounded-xl p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary shrink-0" />
            <p className="text-xs font-extrabold uppercase tracking-wider text-neutral-900">
              {t('superuser.heading')}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => set('superuserMode', 'assigned')}
              className={`text-left px-3 py-2.5 rounded-xl border-2 transition-colors flex items-start gap-2.5 ${
                form.superuserMode === 'assigned'
                  ? 'border-primary bg-primary-bg'
                  : 'border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <UserCheck className={`w-4 h-4 mt-0.5 shrink-0 ${form.superuserMode === 'assigned' ? 'text-primary' : 'text-neutral-400'}`} />
              <div>
                <p className="text-[13px] font-bold text-neutral-900 leading-tight">{t('superuser.assignedTitle')}</p>
                <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
                  {t('superuser.assignedDesc')}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => set('superuserMode', 'external')}
              className={`text-left px-3 py-2.5 rounded-xl border-2 transition-colors flex items-start gap-2.5 ${
                form.superuserMode === 'external'
                  ? 'border-primary bg-primary-bg'
                  : 'border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <Building2 className={`w-4 h-4 mt-0.5 shrink-0 ${form.superuserMode === 'external' ? 'text-primary' : 'text-neutral-400'}`} />
              <div>
                <p className="text-[13px] font-bold text-neutral-900 leading-tight">{t('superuser.externalTitle')}</p>
                <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
                  {t('superuser.externalDesc')}
                </p>
              </div>
            </button>
          </div>

          {form.superuserMode === 'assigned' ? (
            <div className="space-y-2 pt-1">
              <FieldLabel>{t('superuser.assignedLabel')}</FieldLabel>
              <AssignableProfileSelect
                value={form.assignedTeacherId}
                onChange={profileId => set('assignedTeacherId', profileId)}
                profiles={assignableProfiles}
                error={fieldErrors.assignedTeacherId}
              />
              {selectedAssignableProfile && (
                <p className="text-[11px] text-neutral-600">
                  {t('superuser.assignedTo', {
                    name: selectedAssignableProfile.name,
                    role: selectedAssignableProfile.role === 'academia' ? t('superuser.roleAcademia') : t('superuser.roleProfesor'),
                  })}
                  {!selectedAssignableProfile.hasWhatsapp && !selectedAssignableProfile.hasInstagram && (
                    <span className="text-red font-semibold ml-1">
                      {t('superuser.missingContactWarning')}
                    </span>
                  )}
                </p>
              )}
              {fieldErrors.assignedTeacherId && (
                <p className="text-xs text-red mt-1">{fieldErrors.assignedTeacherId}</p>
              )}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div>
                <FieldLabel>{t('superuser.externalNameLabel')}</FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalOrganizerName}
                  onChange={e => set('externalOrganizerName', e.target.value)}
                  placeholder={t('superuser.externalNamePlaceholder')}
                  maxLength={100}
                />
                {fieldErrors.externalOrganizerName && (
                  <p className="text-xs text-red mt-1">{fieldErrors.externalOrganizerName}</p>
                )}
              </div>
              <div>
                <FieldLabel>{t('superuser.externalInfoUrlLabel')}</FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalInfoUrl}
                  onChange={e => set('externalInfoUrl', e.target.value)}
                  placeholder="https://www.gob.pe/cultura/..."
                />
                {fieldErrors.externalInfoUrl && (
                  <p className="text-xs text-red mt-1">{fieldErrors.externalInfoUrl}</p>
                )}
              </div>
              <div>
                <FieldLabel>{t('superuser.externalWhatsappLabel')} <span className="font-normal text-neutral-400">{t('superuser.optional')}</span></FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalWhatsapp}
                  onChange={e => set('externalWhatsapp', e.target.value)}
                  placeholder="https://wa.me/..."
                />
              </div>
              <div>
                <FieldLabel>{t('superuser.externalInstagramLabel')} <span className="font-normal text-neutral-400">{t('superuser.optional')}</span></FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalInstagram}
                  onChange={e => set('externalInstagram', e.target.value)}
                  placeholder="https://www.instagram.com/p/..."
                />
              </div>
              <p className="sm:col-span-2 text-[11px] text-neutral-500">
                {t('superuser.externalHint')}
              </p>
            </div>
          )}
        </div>
      )}

      <div>
        <FieldLabel>{t('step0.typeLabel')}</FieldLabel>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {[
            { value: 'clase-suelta', emoji: '🎯' },
            { value: 'taller', emoji: '🛠️' },
            { value: 'programa', emoji: '📚' },
            { value: 'masterclass', emoji: '⭐' },
            { value: 'evento', emoji: '🔥' },
            { value: 'workshop', emoji: '🚀' },
          ].map(opt => {
            const label = t(`step0.types.${opt.value}.label`);
            const desc = t(`step0.types.${opt.value}.desc`);
            return (
              <button key={opt.value} type="button" onClick={() => set('type', opt.value)}
                title={desc}
                className={`text-left px-3 py-2 rounded-xl border-2 transition-[border-color,background-color] ${
                  form.type === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
                }`}>
                <p className="font-bold text-[13px] text-neutral-900 leading-tight">
                  <span className="mr-1">{opt.emoji}</span>{label}
                </p>
                <p className="hidden sm:block text-[11px] text-neutral-600 leading-tight mt-0.5">{desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-x-4 gap-y-4">
        <div>
          <CountLabel count={form.title.length} max={80}>{t('step0.titleLabel')}</CountLabel>
          <input className="input" value={form.title} onChange={e => onTitleChange(e.target.value)}
            placeholder={t('step0.titlePlaceholder')} maxLength={80} />
          {fieldErrors.title && <p className="text-xs text-red mt-1">{fieldErrors.title}</p>}
        </div>

        <div>
          <FieldLabel>{t('step0.urlLabel')}</FieldLabel>
          {isEdit && editClass && (
            <div className="space-y-0.5 mb-1">
              <p className="text-[11px] text-neutral-500 truncate">
                {t('step0.currentUrl')} /{editClass.styleSlug}/{editClass.type}/<span className="font-semibold text-neutral-700">{editClass.slug}</span>
              </p>
              {form.slug.trim() && (form.slug.trim() !== editClass.slug || (previewStyleSlug && previewStyleSlug !== editClass.styleSlug)) && (
                <p className="text-[11px] text-primary truncate">
                  {t('step0.newUrl')} /{previewStyleSlug || editClass.styleSlug}/{editClass.type}/<span className="font-semibold">{form.slug.trim()}</span>
                </p>
              )}
              {!form.slug.trim() && (
                <p className="text-[11px] text-amber-600 truncate">
                  {t('step0.urlRegenerateNotice')}
                </p>
              )}
            </div>
          )}
          <input className="input" value={form.slug}
            onChange={e => {
              set('slug', sanitizeSlugInput(e.target.value));
              setSlugTouched(true);
            }}
            placeholder={isEdit ? t('step0.slugPlaceholderEdit') : t('step0.slugPlaceholderCreate')} />
          <Hint>
            {isEdit
              ? t('step0.slugHintEdit')
              : (
                <>
                  {t('step0.slugHintCreate')}
                  {slugTouched && form.slug !== autoSlug && (
                    <button type="button" className="ml-1 font-semibold text-primary hover:underline"
                      onClick={() => { set('slug', autoSlug); setSlugTouched(false); }}>
                      {t('step0.slugReset')}
                    </button>
                  )}
                </>
              )}
          </Hint>
        </div>

        <div ref={stylePickerRef} className="relative">
          <FieldLabel>{t('step0.styleLabel')}</FieldLabel>
          {form.styles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {form.styles.map(styleName => {
                const opt = styleOptions.find(s => s.name === styleName);
                const label = opt ? translateStyleName(opt, locale) : styleName;
                const isMain = form.mainStyle === styleName;
                return (
                  <span
                    key={styleName}
                    className={`inline-flex items-center gap-1 rounded-full border pl-2 pr-1.5 py-1 text-[12px] font-semibold transition-colors ${
                      isMain
                        ? 'bg-primary-bg border-primary/40 text-primary-dark'
                        : 'bg-neutral-50 border-neutral-200 text-neutral-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectMainStyle(styleName)}
                      aria-label={t('step0.setMainStyleAria', { style: label })}
                      aria-pressed={isMain}
                      title={isMain ? t('step0.styleMainBadge') : t('step0.setMainStyleAria', { style: label })}
                      className={`p-0.5 rounded-full transition-colors ${
                        isMain ? 'text-primary' : 'text-neutral-400 hover:text-primary'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${isMain ? 'fill-primary' : ''}`} />
                    </button>
                    <span>
                      {label}
                      {opt?.archived ? t('step0.archivedSuffix') : ''}
                    </span>
                    {isMain && form.styles.length > 1 && (
                      <span className="text-[10px] font-bold uppercase tracking-wide bg-primary/15 text-primary-dark px-1.5 py-0.5 rounded-full">
                        {t('step0.styleMainBadge')}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleStyle(styleName)}
                      aria-label={t('step0.removeStyleAria', { style: label })}
                      className="p-0.5 rounded-full text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/60 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              className="input pl-9"
              value={styleQuery}
              onFocus={() => setStyleDropdownOpen(true)}
              onChange={e => {
                setStyleQuery(e.target.value);
                setStyleDropdownOpen(true);
              }}
              onKeyDown={e => {
                if (e.key === 'Escape') setStyleDropdownOpen(false);
              }}
              placeholder={t('step0.styleSearchPlaceholder')}
              autoComplete="off"
            />
          </div>
          {styleDropdownOpen && (
            <div className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-lg py-1">
              {filteredStyleOptions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-neutral-500">{t('step0.styleEmptyResults')}</p>
              ) : (
                filteredStyleOptions.map(s => {
                  const selected = form.styles.includes(s.name);
                  const isMain = form.mainStyle === s.name;
                  const label = translateStyleName(s, locale);
                  return (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => {
                        toggleStyle(s.name);
                        setStyleQuery('');
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors ${
                        selected ? 'bg-primary-bg/50 text-neutral-900 font-semibold' : 'text-neutral-700 hover:bg-neutral-50'
                      }`}
                    >
                      <span className="truncate">
                        {label}{s.archived ? t('step0.archivedSuffix') : ''}
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isMain && (
                          <span className="text-[10px] font-bold text-primary-dark bg-primary/15 px-1.5 py-0.5 rounded-full">
                            {t('step0.styleMainBadge')}
                          </span>
                        )}
                        {selected && <Check className="w-4 h-4 text-primary" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
          <Hint>{t('step0.styleHint')}</Hint>
          {fieldErrors.style && <p className="text-xs text-red mt-1">{fieldErrors.style}</p>}
        </div>
        <div>
          <FieldLabel>{t('step0.levelLabel')}</FieldLabel>
          <NativeSelect value={form.level} onChange={e => set('level', e.target.value)}>
            <option value="">{t('step0.levelPlaceholder')}</option>
            {levels.map(l => <option key={l} value={l}>{translateLevel(messages, l)}</option>)}
          </NativeSelect>
          {fieldErrors.level && <p className="text-xs text-red mt-1">{fieldErrors.level}</p>}
        </div>
      </div>

      <div>
        <CountLabel count={form.shortDesc.length} max={120}>
          {t('step0.shortDescLabel')} <span className="font-normal text-neutral-400">{t('step0.shortDescHint')}</span>
        </CountLabel>
        <input className="input" value={form.shortDesc} onChange={e => set('shortDesc', e.target.value)}
          placeholder={t('step0.shortDescPlaceholder')} maxLength={120} />
      </div>

      {/* Descripción completa + portada lado a lado en pantallas grandes */}
      <div className="grid lg:grid-cols-[1fr_20rem] gap-x-4 gap-y-4">
        <div className="flex flex-col">
          <CountLabel count={form.fullDesc.length} max={MAX_FULL_DESC}>{t('step0.fullDescLabel')}</CountLabel>
          <textarea rows={4} value={form.fullDesc} onChange={e => set('fullDesc', e.target.value)}
            placeholder={t('step0.fullDescPlaceholder')}
            maxLength={MAX_FULL_DESC}
            className="input resize-none flex-1 lg:min-h-[10.5rem]" />
          {fieldErrors.fullDesc && <p className="text-xs text-red mt-1">{fieldErrors.fullDesc}</p>}
        </div>

        {/* Cover image upload */}
        <div>
          <FieldLabel>{t('step0.coverLabel')}</FieldLabel>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }}
          />

          {coverImageUrl ? (
            <div className="relative rounded-xl overflow-hidden border border-neutral-200">
              <ImagePositionPicker
                src={coverImageUrl}
                value={coverImagePosition}
                onChange={setCoverImagePosition}
                zoom={coverImageZoom}
                onZoomChange={setCoverImageZoom}
                frameClassName="w-full h-40"
                sizes="(max-width: 1024px) 100vw, 320px"
              />
              <button
                type="button"
                aria-label={t('step0.removeCoverAria')}
                onClick={() => {
                  setCoverImageUrl('');
                  setCoverImagePosition('50% 50%');
                  setCoverImageZoom(1);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white rounded-full p-1.5 transition-colors active:scale-90 z-10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-neutral-200 rounded-xl p-3 lg:p-0 lg:h-[10.5rem] flex lg:flex-col items-center justify-center gap-3 lg:gap-1.5 text-left lg:text-center hover:border-neutral-400 transition-colors cursor-pointer group"
            >
              {uploadingImage ? (
                <Loader2 className="w-7 h-7 text-neutral-400 shrink-0 animate-spin" />
              ) : (
                <Upload className="w-7 h-7 text-neutral-300 group-hover:text-neutral-400 shrink-0 transition-colors" />
              )}
              <div>
                <p className="text-sm font-semibold text-neutral-600">
                  {uploadingImage ? t('step0.uploadingImage') : t('step0.dropImage')}
                </p>
                <p className="text-[11px] text-neutral-400">{t('step0.imageHint')}</p>
              </div>
            </div>
          )}

          {uploadError && <p className="text-xs text-red mt-1 animate-fade-in">{uploadError}</p>}
          {fieldErrors.coverImage && <p className="text-xs text-red mt-1 animate-fade-in">{fieldErrors.coverImage}</p>}
        </div>
      </div>
    </div>
  );

  // ── Step 2: Horario y ubicación ───────────────────────────────────────────
  const renderStep1 = () => (
    <div className="space-y-4">

      {fieldErrors.schedule && (
        <p className="text-xs text-red bg-red-bg border border-red rounded-lg px-3 py-2">{fieldErrors.schedule}</p>
      )}

      {/* Recurrence type — FIRST */}
      <div>
        <FieldLabel>{t('step1.recurrenceLabel')}</FieldLabel>
        <div className="flex flex-wrap gap-2">
          {[
            { value: 'unica', label: t('step1.recurrence.unica') },
            { value: 'mensual', label: t('step1.recurrence.mensual') },
            { value: 'personalizado', label: t('step1.recurrence.personalizado'), disabled: true, badge: t('step1.comingSoon') },
          ].map(opt => (
            <Pill key={opt.value} active={form.recurrence === opt.value} disabled={opt.disabled} badge={opt.badge} onClick={() => {
              if (opt.disabled || form.recurrence === opt.value) return;
              set('recurrence', opt.value);
              if (opt.value === 'unica' && form.bookingMode === 'session') set('bookingMode', 'class');
              setSlots([{ days: [], startTime: '19:00', endTime: '20:30' }]);
            }}>
              {opt.label}
            </Pill>
          ))}
        </div>
      </div>

      {/* CLASE ÚNICA */}
      {form.recurrence === 'unica' && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="col-span-2 sm:col-span-1">
              <FieldLabel>{t('step1.classDateLabel')}</FieldLabel>
              <input type="date" className="input" value={form.startDate}
                onChange={e => {
                  set('startDate', e.target.value);
                  set('endDate', e.target.value);
                  // A "clase única" has no day picker — day_of_week is always
                  // derived from this date server-side. But `slots[0].days` is
                  // pre-populated from the class's existing schedule when
                  // editing, so without clearing it here the server keeps
                  // upserting the OLD weekday (only start/end time update).
                  updateSlot(0, 'days', []);
                }} />
              {fieldErrors.startDate && <p className="text-xs text-red mt-1">{fieldErrors.startDate}</p>}
            </div>
            <div>
              <FieldLabel>{t('step1.startTimeLabel')}</FieldLabel>
              <input type="time" className="input" value={slots[0].startTime}
                onChange={e => updateSlot(0, 'startTime', e.target.value)} />
            </div>
            <div>
              <FieldLabel>{t('step1.endTimeLabel')}</FieldLabel>
              <input type="time" className="input" value={slots[0].endTime}
                onChange={e => updateSlot(0, 'endTime', e.target.value)} />
            </div>
          </div>
          {(() => {
            const nextDayDuration = overnightDurationLabel(slots[0]);
            return nextDayDuration ? (
              <p className="text-xs font-medium text-amber-text bg-amber-bg border border-amber rounded-lg px-2.5 py-1.5 inline-flex items-center gap-1.5">
                <span aria-hidden="true">🌙</span>
                {t('step1.nextDayEndNotice', { duration: nextDayDuration })}
              </p>
            ) : null;
          })()}
          {form.startDate && (
            <p className="text-xs text-neutral-600">
              {t('step1.singleSessionSummary', {
                date: new Date(form.startDate + 'T12:00:00').toLocaleDateString(getIntlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' }),
                start: slots[0].startTime,
                end: slots[0].endTime,
              })}
            </p>
          )}
        </>
      )}

      {/* MENSUAL */}
      {form.recurrence === 'mensual' && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel>{t('step1.startDateLabel')}</FieldLabel>
              <input type="date" className="input" value={form.startDate}
                onChange={e => set('startDate', e.target.value)} />
              {fieldErrors.startDate && <p className="text-xs text-red mt-1">{fieldErrors.startDate}</p>}
            </div>
            <div>
              <FieldLabel>{t('step1.endDateLabel')}</FieldLabel>
              <input type="date" className="input" value={form.endDate}
                onChange={e => set('endDate', e.target.value)} />
              {fieldErrors.endDate && <p className="text-xs text-red mt-1">{fieldErrors.endDate}</p>}
            </div>
          </div>
          <div className="space-y-3">
            {slots.map((slot, i) => (
              <div key={i} className="border border-neutral-200 rounded-xl p-3 space-y-3 bg-neutral-50/50">
                {slots.length > 1 && (
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-neutral-700">{t('step1.scheduleNumber', { index: i + 1 })}</p>
                    <button type="button" onClick={() => removeSlot(i)} className="text-neutral-400 hover:text-red transition-colors">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <div className="grid md:grid-cols-[1fr_21rem] gap-x-4 gap-y-3 items-end">
                  <div>
                    <p className="text-xs font-semibold text-neutral-600 mb-1">{t('step1.daysOfWeekLabel')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map(d => (
                        <button key={d} type="button" onClick={() => toggleSlotDay(i, d)}
                          className={`text-xs px-2.5 py-1.5 rounded-full border-2 font-semibold transition-colors ${
                            slot.days.includes(d) ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-200 text-neutral-600 hover:border-neutral-900'
                          }`}>
                          {translateDay(messages, d, true)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <FieldLabel>{t('step1.startTimeLabel')}</FieldLabel>
                      <input type="time" className="input" value={slot.startTime}
                        onChange={e => updateSlot(i, 'startTime', e.target.value)} />
                    </div>
                    <div>
                      <FieldLabel>{t('step1.endTimeLabel')}</FieldLabel>
                      <input type="time" className="input" value={slot.endTime}
                        onChange={e => updateSlot(i, 'endTime', e.target.value)} />
                    </div>
                  </div>
                </div>
                {(() => {
                  const nextDayDuration = overnightDurationLabel(slot);
                  return nextDayDuration ? (
                    <p className="text-xs font-medium text-amber-text bg-amber-bg border border-amber rounded-lg px-2.5 py-1.5 inline-flex items-center gap-1.5">
                      <span aria-hidden="true">🌙</span>
                      {t('step1.nextDayEndNotice', { duration: nextDayDuration })}
                    </p>
                  ) : null;
                })()}
                {slot.days.length > 0 && (
                  <p className="text-xs text-neutral-600">
                    {t('step1.monthlySummary', {
                      days: slot.days.map(d => translateDay(messages, d)).join(', '),
                      start: slot.startTime,
                      end: slot.endTime,
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={addSlot}
            className="flex items-center gap-1.5 text-xs text-neutral-900 font-semibold hover:bg-neutral-100 px-3 py-1.5 rounded-lg transition-colors border border-neutral-200">
            <Plus className="w-3.5 h-3.5" /> {t('step1.addSchedule')}
          </button>
          {!isEdit && form.startDate && form.endDate && (
            <YearMonthPicker
              today={limaToday()}
              startDate={form.startDate}
              value={form.seriesMonths}
              onChange={months => set('seriesMonths', months)}
            />
          )}
        </>
      )}

      {/* PERSONALIZADO — reserved for a future custom-recurrence feature.
          The Pill above is disabled (see FIELD_STEP/Pill), so this branch is
          currently unreachable via the UI; kept intact rather than removed
          per design (do not delete, do not activate). */}
      {form.recurrence === 'personalizado' && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel>{t('step1.rangeStartLabel')}</FieldLabel>
              <input type="date" className="input" value={form.startDate}
                onChange={e => set('startDate', e.target.value)} />
            </div>
            <div>
              <FieldLabel>{t('step1.rangeEndLabel')}</FieldLabel>
              <input type="date" className="input" value={form.endDate}
                onChange={e => set('endDate', e.target.value)} />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold text-neutral-700">{t('step1.segmentsTitle')}</p>
              <button type="button" onClick={addSlot}
                className="flex items-center gap-1.5 text-xs text-neutral-900 font-semibold hover:bg-neutral-100 px-3 py-1.5 rounded-lg transition-colors border border-neutral-200">
                <Plus className="w-3.5 h-3.5" /> {t('step1.addSegment')}
              </button>
            </div>
            <p className="text-xs text-neutral-400 mb-3">
              {t('step1.segmentsHint')}
            </p>
            <div className="space-y-4">
              {slots.map((slot, i) => (
                <div key={i} className="border border-neutral-200 rounded-xl p-4 space-y-4 bg-neutral-50/50">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-neutral-700">{t('step1.segmentNumber', { index: i + 1 })}</p>
                    {slots.length > 1 && (
                      <button type="button" onClick={() => removeSlot(i)} className="text-neutral-400 hover:text-red transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">{t('step1.fromLabel')}</p>
                      <input type="date" className="input" value={slot.startDate ?? ''}
                        onChange={e => updateSlot(i, 'startDate', e.target.value)} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">{t('step1.toLabel')}</p>
                      <input type="date" className="input" value={slot.endDate ?? ''}
                        onChange={e => updateSlot(i, 'endDate', e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-600 mb-2">{t('step1.daysLabel')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map(d => (
                        <button key={d} type="button" onClick={() => toggleSlotDay(i, d)}
                          className={`text-xs px-2.5 py-1.5 rounded-full border border-neutral-900 font-semibold transition-colors ${
                            slot.days.includes(d) ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-50'
                          }`}>
                          {translateDay(messages, d, true)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">{t('step1.startTimeLabel')}</p>
                      <input type="time" className="input" value={slot.startTime}
                        onChange={e => updateSlot(i, 'startTime', e.target.value)} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">{t('step1.endTimeLabel')}</p>
                      <input type="time" className="input" value={slot.endTime}
                        onChange={e => updateSlot(i, 'endTime', e.target.value)} />
                    </div>
                  </div>
                  {(() => {
                    const nextDayDuration = overnightDurationLabel(slot);
                    return nextDayDuration ? (
                      <p className="text-xs font-medium text-amber-text bg-amber-bg border border-amber rounded-lg px-2.5 py-1.5 inline-flex items-center gap-1.5">
                        <span aria-hidden="true">🌙</span>
                        {t('step1.nextDayEndNotice', { duration: nextDayDuration })}
                      </p>
                    ) : null;
                  })()}
                  {(slot.startDate || slot.days.length > 0) && (
                    <p className="text-xs text-neutral-600 bg-white px-3 py-2.5 rounded-lg border border-neutral-200">
                      {slot.startDate && t('step1.segmentDateRange', { start: slot.startDate, end: slot.endDate || slot.startDate })}
                      {slot.days.length > 0 && t('step1.segmentDaysPrefix', { days: slot.days.map(d => translateDay(messages, d)).join(', ') })}
                      {t('step1.segmentTimeRange', { start: slot.startTime, end: slot.endTime })}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Modality — 2 options only */}
      <div>
        <FieldLabel>{t('step1.modalityLabel')}</FieldLabel>
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          {[
            { value: 'Presencial', icon: MapPin },
            { value: 'Online', icon: Monitor },
          ].map(opt => (
            <button key={opt.value} type="button" onClick={() => set('modality', opt.value)}
              className={`text-left px-3 py-2.5 rounded-xl border-2 transition-[border-color,background-color] flex items-center gap-3 ${
                form.modality === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
              }`}>
              <opt.icon className={`w-5 h-5 shrink-0 ${form.modality === opt.value ? 'text-primary' : 'text-neutral-400'}`} />
              <div>
                <p className="font-bold text-sm text-neutral-900">{t(`step1.modalities.${opt.value}.label`)}</p>
                <p className="hidden sm:block text-xs text-neutral-600">{t(`step1.modalities.${opt.value}.desc`)}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Location — address first */}
      {form.modality !== 'Online' && (
        <div className="space-y-3 border border-neutral-200 rounded-xl p-3 sm:p-4 bg-neutral-50/50">
          <p className="text-xs font-bold text-neutral-700">{t('step1.inPersonLocationTitle')}</p>
          <div>
            <FieldLabel>{t('step1.addressLabel')}</FieldLabel>
            <PlacesAddressField
              value={form.address}
              placeholder={t('step1.addressPlaceholder')}
              onManualChange={v => {
                set('address', v);
                set('placeId', '');
                set('lat', '');
                set('lng', '');
              }}
              onPlaceSelect={selection => {
                set('address', selection.address);
                set('placeId', selection.placeId);
                set('lat', String(selection.lat));
                set('lng', String(selection.lng));
                // Google may not resolve a component for every address (rural
                // places, some edge cases) — don't clobber an already-typed
                // value with a blank on those.
                if (selection.city) set('city', selection.city);
                if (selection.district) set('district', selection.district);
                if (selection.country) set('country', selection.country);
              }}
              onFallbackChange={setAddressFallback}
            />
            {fieldErrors.address && <p className="text-xs text-red mt-1">{fieldErrors.address}</p>}
            {!addressFallback && (fieldErrors.city || fieldErrors.district) && (
              <p className="text-xs text-red mt-1">{t('step1.googleAddressError')}</p>
            )}
          </div>
          {addressFallback && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>{t('step1.cityLabel')}</FieldLabel>
                <input className="input" value={form.city} onChange={e => set('city', e.target.value)}
                  placeholder={t('step1.cityPlaceholder')} />
                {fieldErrors.city && <p className="text-xs text-red mt-1">{fieldErrors.city}</p>}
              </div>
              <div>
                <FieldLabel>{t('step1.districtLabel')}</FieldLabel>
                <input className="input" value={form.district} onChange={e => set('district', e.target.value)}
                  placeholder={t('step1.districtPlaceholder')} />
                {fieldErrors.district && <p className="text-xs text-red mt-1">{fieldErrors.district}</p>}
              </div>
              <p className="col-span-2 text-xs text-neutral-400">
                {t('step1.manualAddressHint')}
              </p>
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <FieldLabel>{t('step1.venueNameLabel')} <span className="font-normal text-neutral-400">{t('superuser.optional')}</span></FieldLabel>
              <input className="input" value={form.venueName} onChange={e => set('venueName', e.target.value)}
                placeholder={t('step1.venueNamePlaceholder')} />
            </div>
            <div>
              <FieldLabel>{t('step1.referenceLabel')} <span className="font-normal text-neutral-400">{t('superuser.optional')}</span></FieldLabel>
              <input className="input" value={form.reference} onChange={e => set('reference', e.target.value)}
                placeholder={t('step1.referencePlaceholder')} />
            </div>
          </div>
        </div>
      )}

      {form.modality !== 'Presencial' && (
        <div className="space-y-3 border border-neutral-200 rounded-xl p-3 sm:p-4 bg-neutral-50/50">
          <p className="text-xs font-bold text-neutral-700">{t('step1.onlineAccessTitle')}</p>
          <div className="grid md:grid-cols-[14rem_1fr] gap-x-4 gap-y-3">
          <div>
            <FieldLabel>{t('step1.platformLabel')}</FieldLabel>
            <NativeSelect value={form.platform} onChange={e => set('platform', e.target.value)}>
              <option value="">{t('step1.platformPlaceholder')}</option>
              <option value="Zoom">Zoom</option>
              <option value="Google Meet">Google Meet</option>
              <option value="Otra">{t('step1.platformOther')}</option>
            </NativeSelect>
          </div>
          <div>
            <FieldLabel>{t('step1.accessLinkLabel')}</FieldLabel>
            <input className="input" value={form.accessLink} onChange={e => set('accessLink', e.target.value)}
              placeholder="https://zoom.us/j/..." />
            {fieldErrors.accessLink && <p className="text-xs text-red mt-1">{fieldErrors.accessLink}</p>}
          </div>
          </div>
          <Hint>{t('step1.accessLinkHint')}</Hint>
        </div>
      )}
    </div>
  );

  // ── Step 3: Precio y detalles ─────────────────────────────────────────────
  const renderStep2 = () => {
    const otherSelected = form.toBring.includes('Otro');
    const currSymbol = getCurrencySymbol(form.currency);
    const symbolPadding = Math.max(40, currSymbol.length * 9 + 22);
    const ColTitle = ({ children }: { children: React.ReactNode }) => (
      <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-100 pb-1">{children}</p>
    );

    return (
      <div className="grid lg:grid-cols-2 gap-x-8 gap-y-5">
        {/* Columna izquierda: precio, cupos y contacto */}
        <div className="space-y-4">
          <ColTitle>{t('step2.pricingSection')}</ColTitle>

          <div>
            <FieldLabel>{t('step2.priceTypeLabel')}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['Gratis', 'Por clase', 'Mensual', 'Paquete'] as const).map(pt => (
                <Pill key={pt} active={form.priceType === pt} onClick={() => set('priceType', pt)}>{t(`step2.priceTypes.${pt}`)}</Pill>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {form.priceType !== 'Gratis' && (
              <>
                <div>
                  <FieldLabel>{t('step2.basePriceLabel')}</FieldLabel>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm text-neutral-600 font-bold pointer-events-none select-none">
                      {currSymbol}
                    </span>
                    <input
                      type="number"
                      className="input"
                      style={{ paddingLeft: `${symbolPadding}px` }}
                      value={form.price}
                      onChange={e => set('price', e.target.value)}
                      placeholder="0"
                      min={0}
                    />
                  </div>
                  {fieldErrors.price && <p className="text-xs text-red mt-1">{fieldErrors.price}</p>}
                </div>
                <div>
                  <FieldLabel>{t('step2.currencyLabel')}</FieldLabel>
                  <CurrencySelect
                    value={form.currency}
                    onChange={val => set('currency', val)}
                  />
                </div>
                <div>
                  <FieldLabel>{t('step2.offerPriceLabel')} <span className="font-normal text-neutral-400">{t('superuser.optional')}</span></FieldLabel>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm text-neutral-600 font-bold pointer-events-none select-none">
                      {currSymbol}
                    </span>
                    <input
                      type="number"
                      className="input"
                      style={{ paddingLeft: `${symbolPadding}px` }}
                      value={form.offerPrice}
                      onChange={e => set('offerPrice', e.target.value)}
                      placeholder="0"
                      min={0}
                    />
                  </div>
                </div>
              </>
            )}
            <div>
              <FieldLabel>{t('step2.maxSpotsLabel')}</FieldLabel>
              <input type="number" className="input" value={form.maxSpots}
                onChange={e => set('maxSpots', e.target.value)} placeholder={t('step2.maxSpotsPlaceholder')} min={1} />
            </div>
            {form.priceType !== 'Gratis' && (
              <p className="col-span-2 text-[11px] text-neutral-400 -mt-1">{t('step2.offerPriceHint')}</p>
            )}
          </div>

          {canConfigureBookings && !(isSuperuser && form.superuserMode === 'external') && (
            <div className="border border-neutral-200 rounded-xl p-3.5 sm:p-4 space-y-3">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-neutral-900">{t('booking.title')}</p>
                <p className="text-[11px] text-neutral-600 mt-0.5">{t('booking.help')}</p>
              </div>
              <div className="grid sm:grid-cols-3 gap-2">
                {([
                  { value: 'none', label: t('booking.modeNone'), desc: t('booking.modeNoneDesc') },
                  { value: 'class', label: t('booking.modeClass'), desc: t('booking.modeClassDesc') },
                  ...(form.recurrence !== 'unica'
                    ? [{ value: 'session', label: t('booking.modeSession'), desc: t('booking.modeSessionDesc') }]
                    : []),
                ] as { value: string; label: string; desc: string }[]).map(opt => (
                  <label key={opt.value}
                    className={`flex items-start gap-2 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-[border-color,background-color] ${
                      form.bookingMode === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
                    }`}>
                    <input type="radio" name="bookingMode" value={opt.value}
                      checked={form.bookingMode === opt.value} onChange={() => set('bookingMode', opt.value)}
                      className="accent-primary shrink-0 mt-0.5" />
                    <span>
                      <span className="block text-[13px] font-bold text-neutral-900 leading-tight">{opt.label}</span>
                      <span className="block text-[11px] text-neutral-600 leading-snug mt-0.5">{opt.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
              {form.bookingMode !== 'none' && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel>{t('booking.policyLabel')}</FieldLabel>
                    <NativeSelect value={form.cancellationPolicy}
                      onChange={e => set('cancellationPolicy', e.target.value)}>
                      <option value="flexible">{t('booking.policyFlexible')}</option>
                      <option value="moderada">{t('booking.policyModerate')}</option>
                      <option value="estricta">{t('booking.policyStrict')}</option>
                    </NativeSelect>
                  </div>
                  <div>
                    <FieldLabel>{t('booking.reminderLabel')}</FieldLabel>
                    {form.priceType === 'Gratis' ? (
                      <p className="text-xs text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-btn px-3 py-2.5">
                        {t('booking.freeInstant')}
                      </p>
                    ) : (
                      <>
                        <NativeSelect value={form.reminderHoursBefore}
                          onChange={e => set('reminderHoursBefore', e.target.value)}>
                          <option value="48">{t('booking.reminder48')}</option>
                          <option value="24">{t('booking.reminder24')}</option>
                          <option value="12">{t('booking.reminder12')}</option>
                          <option value="4">{t('booking.reminder4')}</option>
                          <option value="2">{t('booking.reminder2')}</option>
                          <option value="1">{t('booking.reminder1')}</option>
                        </NativeSelect>
                        <p className="text-[11px] text-neutral-500 mt-1">{t('booking.reminderHelp')}</p>
                      </>
                    )}
                  </div>
                  {!form.maxSpots && (
                    <p className="sm:col-span-2 text-xs text-red">{t('booking.spotsRequired')}</p>
                  )}
                  {fieldErrors.maxSpots && <p className="sm:col-span-2 text-xs text-red">{fieldErrors.maxSpots}</p>}
                </div>
              )}
            </div>
          )}

          {isSuperuser && form.superuserMode === 'external' ? (
            <div className="border border-neutral-200 rounded-xl p-3 space-y-1">
              <p className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                <ExternalLink className="w-3.5 h-3.5 text-primary" />
                {t('step2.externalInfoTitle')}
              </p>
              <p className="text-xs text-neutral-600 leading-relaxed">
                {t('step2.officialChannel')}{' '}
                <span className="font-semibold text-neutral-900 break-all">{form.externalInfoUrl || t('step2.defineInStep1')}</span>
                {form.externalWhatsapp && (
                  <>
                    {' · '}WhatsApp: <span className="font-semibold text-neutral-900">{form.externalWhatsapp}</span>
                  </>
                )}
                {form.externalInstagram && (
                  <>
                    {' · '}Instagram: <span className="font-semibold text-neutral-900">{form.externalInstagram}</span>
                  </>
                )}
              </p>
            </div>
          ) : (
            <div>
              <FieldLabel>{t('step2.contactModeLabel')}</FieldLabel>
              <div className="grid grid-cols-3 gap-2">
                {(['whatsapp', 'instagram', 'both'] as const).map(val => (
                  <label key={val} title={t(`step2.contactModes.${val}.desc`)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-[border-color,background-color] ${
                      form.contactMode === val ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
                    }`}>
                    <input type="radio" name="contactMode" value={val}
                      checked={form.contactMode === val} onChange={() => set('contactMode', val)}
                      className="accent-primary shrink-0" />
                    <span className="text-[13px] font-semibold text-neutral-900 leading-tight">{t(`step2.contactModes.${val}.label`)}</span>
                  </label>
                ))}
              </div>
              <Hint>
                {isSuperuser
                  ? t('step2.contactHintSuperuser')
                  : t('step2.contactHintSelf')}
              </Hint>
              {!isSuperuser && !showWhatsapp && (form.contactMode === 'whatsapp' || form.contactMode === 'both') && (
                <div role="status" className="mt-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 leading-relaxed">
                  <span>{t('step2.whatsappHiddenWarning')} </span>
                  <Link href="/dashboard/configuracion" className="font-bold underline whitespace-nowrap">
                    {t('footer.openSettings')}
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Columna derecha: detalles de la clase */}
        <div className="space-y-4">
          <ColTitle>{t('step2.detailsSection')}</ColTitle>

          <div>
            <FieldLabel>{t('step2.footwearLabel')}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['Zapatillas', 'Tacos / heels', 'Medias', 'Zapatos de salsa', 'Zapatos de ballet', 'Otro'] as const).map(opt => (
                <Pill key={opt} active={form.footwear.includes(opt)} onClick={() => {
                  const list = form.footwear.includes(opt)
                    ? form.footwear.filter(x => x !== opt)
                    : [...form.footwear, opt];
                  set('footwear', list);
                }}>{t(`step2.footwearOptions.${opt}`)}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>{t('step2.clothingLabel')}</FieldLabel>
            <input className="input" value={form.clothing} onChange={e => set('clothing', e.target.value)}
              placeholder={t('step2.clothingPlaceholder')} />
          </div>

          <div>
            <FieldLabel>{t('step2.prerequisitesLabel')}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['Sin experiencia previa', 'Experiencia previa', 'Evaluación previa'] as const).map(opt => (
                <Pill key={opt} active={form.prerequisites.includes(opt)} onClick={() => {
                  const list = form.prerequisites.includes(opt)
                    ? form.prerequisites.filter(x => x !== opt)
                    : [...form.prerequisites, opt];
                  set('prerequisites', list);
                }}>{t(`step2.prerequisitesOptions.${opt}`)}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>{t('step2.ageGroupLabel')}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['Apto para todos', 'Niños', 'Mayor +18 años'] as const).map(opt => (
                <Pill key={opt} active={form.ageGroup === opt} onClick={() => set('ageGroup', form.ageGroup === opt ? '' : opt)}>{t(`step2.ageGroupOptions.${opt}`)}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>{t('step2.toBringLabel')}</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {(['Agua', 'Toalla', 'Rodilleras', 'Mat', 'Otro'] as const).map(opt => (
                <Pill key={opt} active={form.toBring.includes(opt)} onClick={() => {
                  const list = form.toBring.includes(opt)
                    ? form.toBring.filter(x => x !== opt)
                    : [...form.toBring, opt];
                  set('toBring', list);
                  if (opt === 'Otro' && form.toBring.includes('Otro')) setCustomToBring('');
                }}>{t(`step2.toBringOptions.${opt}`)}</Pill>
              ))}
            </div>
            {otherSelected && (
              <div className="mt-2">
                <input
                  className="input"
                  value={customToBring}
                  onChange={e => setCustomToBring(e.target.value)}
                  placeholder={t('step2.customToBringPlaceholder')}
                  maxLength={60}
                  autoFocus
                />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ── Step 4: Revisión y publicación ────────────────────────────────────────
  const renderStep3 = () => {
    // Solo los meses que el servidor aceptaría (si cambió la fecha de inicio después de marcarlos).
    const seriesValid = !isEdit && form.recurrence === 'mensual'
      ? parseSeriesMonths(JSON.stringify(form.seriesMonths), limaToday(), form.startDate)
      : [];
    const seriesCount = seriesValid.length;
    const seriesLabels = seriesValid
      .map(m => getLocalizedShortMonth(Number(m.slice(5, 7)) - 1, locale))
      .join(', ');
    const currSymbol = getCurrencySymbol(form.currency);
    const space = /[a-zA-Z]$/.test(currSymbol) ? ' ' : '';
    const priceTypeLabel = t(`step2.priceTypes.${form.priceType}`);
    const priceLabel = form.priceType === 'Gratis'
      ? priceTypeLabel
      : form.price
        ? `${currSymbol}${space}${form.price} (${priceTypeLabel})${form.offerPrice ? t('step3.presaleArrow', { price: `${currSymbol}${space}${form.offerPrice}` }) : ''}`
        : '—';
    const locationLabel = form.modality !== 'Online'
      ? [form.address, form.district, form.city].filter(Boolean).join(', ') || '—'
      : (form.platform === 'Otra' ? t('step1.platformOther') : form.platform) || '—';
    const slotsLabel = slots.map(s => {
      // "Clase única" doesn't collect a weekday — derive it from startDate to
      // match what the server stores, instead of showing a blank "—".
      let days = s.days.map(d => translateDay(messages, d)).join(', ');
      if (!days && form.recurrence === 'unica' && form.startDate) {
        const dayOfWeek = (new Date(`${form.startDate}T12:00:00`).getDay() + 6) % 7;
        days = translateDay(messages, DAYS[dayOfWeek]);
      }
      days = days || '—';
      const range = s.startDate ? `${s.startDate}${s.endDate && s.endDate !== s.startDate ? ` – ${s.endDate}` : ''}, ` : '';
      return `${range}${days} · ${s.startTime}–${s.endTime}`;
    }).join(' | ') || '—';

    return (
      <div className="grid lg:grid-cols-[1fr_18rem] gap-x-6 gap-y-4">
        <div className="self-start space-y-2">
        <div className="border border-neutral-200 rounded-xl overflow-hidden grid sm:grid-cols-2">
          {[
            ...(isSuperuser
              ? [
                  {
                    label: t('step3.rows.assignment'),
                    value:
                      form.superuserMode === 'external'
                        ? `${form.externalOrganizerName || '—'} (${t('step3.externalOrganizerSuffix')})`
                        : selectedAssignableProfile
                          ? `${selectedAssignableProfile.name} (${selectedAssignableProfile.role === 'academia' ? t('superuser.roleAcademia') : t('superuser.roleProfesor')})`
                          : '—',
                  },
                ]
              : []),
            { label: t('step3.rows.type'), value: t(`step0.types.${form.type}.label`) },
            { label: t('step3.rows.title'), value: form.title || '—' },
            {
              label: t('step3.rows.style'),
              value: (() => {
                if (!form.styles.length) return '—';
                const labelOf = (name: string) => {
                  const opt = styleOptions.find(s => s.name === name);
                  return opt ? translateStyleName(opt, locale) : name;
                };
                const mainName = form.mainStyle || form.styles[0];
                const secondaryNames = form.styles.filter(s => s !== mainName);
                const mainLabel = labelOf(mainName);
                if (!secondaryNames.length) return mainLabel;
                return `${mainLabel} (${t('step0.styleMainBadge')}) · ${secondaryNames.map(labelOf).join(', ')}`;
              })(),
            },
            { label: t('step3.rows.level'), value: form.level ? translateLevel(messages, form.level) : '—' },
            ...(seriesCount > 0
              ? [{ label: t('step3.rows.copies'), value: t('step3.copiesValue', { count: seriesCount, labels: seriesLabels }) }]
              : []),
            { label: t('step3.rows.recurrence'), value: t(`step1.recurrence.${form.recurrence === 'unica' ? 'unica' : form.recurrence === 'mensual' ? 'mensual' : 'personalizado'}`) },
            { label: t('step3.rows.modality'), value: t(`step1.modalities.${form.modality === 'Online' ? 'Online' : 'Presencial'}.label`) },
            { label: t('step3.rows.location'), value: locationLabel },
            { label: t('step3.rows.schedules'), value: slotsLabel },
            { label: t('step3.rows.price'), value: priceLabel },
            {
              label: isSuperuser && form.superuserMode === 'external' ? t('step3.rows.moreInfo') : t('step3.rows.contact'),
              value:
                isSuperuser && form.superuserMode === 'external'
                  ? [
                      form.externalInfoUrl,
                      form.externalWhatsapp ? `WA: ${form.externalWhatsapp}` : '',
                      form.externalInstagram ? `IG: ${form.externalInstagram}` : '',
                    ].filter(Boolean).join(' · ') || '—'
                  : form.contactMode === 'both'
                    ? t('step3.contactBoth')
                    : form.contactMode === 'instagram'
                      ? 'Instagram'
                      : 'WhatsApp',
            },
            { label: t('step3.rows.spots'), value: form.maxSpots ? t('step3.spotsValue', { count: form.maxSpots }) : '—' },
          ].map(row => (
            <div key={row.label} className="flex gap-3 px-3 py-2 border-b border-neutral-100 last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
              <span className="text-xs font-bold text-neutral-600 w-20 shrink-0 pt-0.5">{row.label}</span>
              <span className="text-[13px] text-neutral-800 break-words min-w-0 flex-1">{row.value}</span>
            </div>
          ))}
        </div>
        {seriesCount > 0 && (
          <p className="text-[11px] leading-snug text-neutral-500">
            {t('step3.seriesPublishNote')}
          </p>
        )}
        </div>

        <div className="space-y-4">
          {coverImageUrl ? (
            <div>
              <p className="text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1.5">{t('step3.coverTitle')}</p>
              <div className="rounded-xl border border-neutral-200 overflow-hidden">
                <ImagePositionPicker
                  src={coverImageUrl}
                  value={coverImagePosition}
                  onChange={setCoverImagePosition}
                  zoom={coverImageZoom}
                  onZoomChange={setCoverImageZoom}
                  frameClassName="w-full h-36"
                  sizes="(max-width: 1024px) 100vw, 288px"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-red bg-red-bg border border-red rounded-lg px-3 py-2">
              {t('step3.coverRequired')}
            </p>
          )}

          {academiaPending ? (
            <div className="bg-amber-bg border border-amber rounded-xl p-3 flex items-start gap-3">
              <span className="text-xl shrink-0">⏳</span>
              <div>
                <p className="text-xs font-bold text-amber-text mb-0.5">{t('step3.academiaPendingTitle')}</p>
                <p className="text-xs text-amber-text leading-relaxed">
                  {t('step3.academiaPendingBody')}
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-amber-bg border border-amber rounded-xl p-3">
              <p className="text-xs font-bold text-amber-text mb-1">{t('step3.tipTitle')}</p>
              <p className="text-xs text-amber-text">
                {t('step3.tipBody')}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const isLastStep = step === steps.length - 1;
  // Editing (or duplicating, which lands here with a fresh classId) an
  // existing class shouldn't gate saving behind walking through every
  // remaining step — a one-field tweak on step 0 should be savable right away.
  const showFinalize = isLastStep || Boolean(classId);

  const footerNotice = (submitError || contactGateError) ? (
    <div className="space-y-0.5">
      {submitError && <p className="text-[13px] text-red font-medium animate-fade-in">{submitError}</p>}
      {contactGateError && (
        <p className="text-[13px] text-red font-medium flex items-center gap-1.5 animate-fade-in">
          {contactGateError.message}
          <Link href={contactGateError.href} className="underline font-bold whitespace-nowrap">
            {contactGateError.linkLabel ?? t('footer.completeProfile')}
          </Link>
        </p>
      )}
    </div>
  ) : null;

  // Botones del footer fijo: más bajos que los .btn-* globales (py-2.5) y con
  // "Atrás" solo ícono en mobile para que quepan Guardar borrador + Publicar en 360 px.
  const BTN = 'py-2.5 px-4 sm:px-5 whitespace-nowrap';

  const footer = (
    <div className="flex items-center justify-between gap-2 sm:gap-3">
      {step === 0 ? (
        <Link href="/dashboard/mis-clases" className={`btn-outline ${BTN}`}>{t('footer.cancel')}</Link>
      ) : (
        <button type="button" onClick={goBack} aria-label={t('footer.back')} className={`btn-outline flex items-center gap-2 ${BTN}`}>
          <ChevronLeft className="w-4 h-4" /> <span className="hidden sm:inline">{t('footer.back')}</span>
        </button>
      )}

      {!showFinalize ? (
        <button type="button" onClick={goNext} className={`btn-dark flex items-center gap-2 ${BTN}`}>
          {t('footer.continue')} <ChevronRight className="w-4 h-4" />
        </button>
      ) : isLastStep ? (
        <div className="flex gap-2 sm:gap-3 min-w-0">
          {academiaPending ? (
            <>
              <button
                type="button"
                onClick={() => handlePublish('draft')}
                disabled={isPending}
                className={`btn-dark flex items-center gap-2 ${BTN} ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {pendingAction === 'draft' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {pendingAction === 'draft'
                  ? (classId ? t('footer.savingChanges') : t('footer.savingDraft'))
                  : (classId ? t('footer.saveChanges') : t('footer.saveDraft'))}
              </button>
              <button
                type="button"
                disabled
                title={t('footer.academiaPendingTitle')}
                className={`btn-outline flex items-center gap-2 ${BTN}`}
              >
                {t('footer.publishClass')} <span className="text-[10px] bg-amber-bg text-amber-text font-bold px-1.5 py-0.5 rounded">{t('footer.inReview')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handlePublish(classId ? (editClass?.status ?? 'draft') : 'draft')}
                disabled={isPending}
                className={`btn-outline flex items-center gap-2 ${BTN} ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {pendingAction === 'draft' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {pendingAction === 'draft'
                  ? (classId ? t('footer.savingChanges') : t('footer.savingDraft'))
                  : (classId ? t('footer.saveChanges') : t('footer.saveDraft'))}
              </button>
              <button
                type="button"
                onClick={() => handlePublish('published')}
                disabled={isPending}
                className={`btn-dark flex items-center gap-2 ${BTN} ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {pendingAction === 'published' && <Loader2 className="w-4 h-4 animate-spin" />}
                {pendingAction === 'published'
                  ? (classId ? t('footer.savingAndPublishing') : t('footer.publishingClass'))
                  : (classId ? t('footer.saveAndPublish') : t('footer.publishClass'))}
                {pendingAction !== 'published' && <ChevronRight className="w-4 h-4" />}
              </button>
            </>
          )}
        </div>
      ) : (
        // Edit mode, not on the last step: a subtle quick-save link next to
        // the primary Continuar, instead of stacking full-weight buttons —
        // keeps the wizard's forward flow visually primary while still
        // letting a mid-wizard tweak save without walking every step.
        <div className="flex items-center gap-3 sm:gap-5">
          <button
            type="button"
            onClick={() => handlePublish(editClass?.status ?? 'draft')}
            disabled={isPending}
            className={`text-sm font-semibold text-neutral-600 hover:text-neutral-700 transition-colors disabled:opacity-50 flex items-center gap-1.5 ${isPending ? 'cursor-wait' : ''}`}
          >
            {pendingAction === 'draft' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {pendingAction === 'draft' ? t('footer.savingChanges') : t('footer.saveChanges')}
          </button>
          <button type="button" onClick={goNext} className={`btn-dark flex items-center gap-2 ${BTN}`}>
            {t('footer.continue')} <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <WizardShell
      title={classId ? t('editTitle') : t('createTitle')}
      steps={steps}
      step={step}
      cancelHref="/dashboard/mis-clases"
      bannerOffset={academiaPending}
      footerNotice={footerNotice}
      footer={footer}
    >
      {/* Densidad: inputs más bajos solo dentro del wizard (sin tocar .input global) */}
      <div className="bg-white rounded-xl border border-neutral-900 p-4 sm:p-5 shadow-sm [&_.input]:py-2.5">
        {step === 0 && renderStep0()}
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
      </div>
    </WizardShell>
  );
}
