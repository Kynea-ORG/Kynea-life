'use client';
import { useState, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ChevronLeft, ChevronRight, Plus, Trash2, Save,
  Upload, MapPin, Monitor, Loader2, X, Shield, Building2, UserCheck, ExternalLink,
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
import PlacesAddressField from '@/components/PlacesAddressField';
import CurrencySelect from '@/components/CurrencySelect';
import { getCurrencySymbol } from '@/lib/currencies';
import type { DanceClass } from '@/lib/types';
import WizardShell from './WizardShell';
import YearMonthPicker from './YearMonthPicker';
import AssignableProfileSelect from './AssignableProfileSelect';
import { limaToday, monthLabel, parseSeriesMonths } from '@/lib/classes/series';
import { slugifyTitle, sanitizeSlugInput } from '@/lib/classes/slug';
import { useFeatureFlag } from '@/components/FeatureFlagsProvider';

// Maps a validator field name to the wizard step where it's editable, so a
// blocked publish attempt can jump the user straight to the offending step.
const FIELD_STEP: Record<string, number> = {
  title: 0, style: 0, level: 0, fullDesc: 0, coverImage: 0,
  assignedTeacherId: 0, externalOrganizerName: 0, externalInfoUrl: 0,
  schedule: 1, startDate: 1, endDate: 1, modality: 1, address: 1, city: 1, district: 1, accessLink: 1,
  price: 2, maxSpots: 2,
};

// ─── Constants ────────────────────────────────────────────────────────────────

const STEPS = [
  { label: 'Información básica' },
  { label: 'Horario y ubicación' },
  { label: 'Precio y detalles' },
  { label: 'Revisión y publicación' },
];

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
      style: '',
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
  return {
    type: editClass.type ?? 'taller',
    title: editClass.title ?? '',
    slug: editClass.slug ?? '',
    style: editClass.style ?? '',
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
  danceStyles: string[];
  levels: string[];
  academiaPending?: boolean;
  isSuperuser?: boolean;
  assignableProfiles?: AssignableProfile[];
  bookingsEnabled?: boolean;
}

export default function CrearClaseForm({
  classId,
  editClass,
  danceStyles,
  levels,
  academiaPending = false,
  isSuperuser = false,
  assignableProfiles = [],
  bookingsEnabled,
}: Props) {
  useRouter();
  const contextBookingsEnabled = useFeatureFlag('bookings');
  const canConfigureBookings = bookingsEnabled ?? contextBookingsEnabled;
  const isEdit = Boolean(classId);
  const [step, setStep] = useState(0);
  const [isPending, startTransition] = useTransition();
  const [pendingAction, setPendingAction] = useState<'draft' | 'published' | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [contactGateError, setContactGateError] = useState<{ message: string; href: string } | null>(null);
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

  const set = (k: keyof typeof form, v: unknown) => setForm(f => ({ ...f, [k]: v }));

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
    if (file.size > 5 * 1024 * 1024) { setUploadError('Imagen mayor a 5MB'); return; }
    setUploadError('');
    try {
      const { width, height } = await getImageDimensions(file);
      if (Math.min(width, height) < MIN_IMAGE_DIMENSION) {
        setUploadError(`La imagen es muy pequeña (${width}×${height}px). Sube una de al menos ${MIN_IMAGE_DIMENSION}×${MIN_IMAGE_DIMENSION}px para que se vea bien en las tarjetas.`);
        return;
      }
    } catch {
      setUploadError('No se pudo leer la imagen. Intenta con otro archivo.');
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
        setUploadError(err instanceof Error ? err.message : 'Error al subir imagen');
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
    trackCreateClassStepComplete({ stepNumber: step, stepName: STEPS[step].label, isEdit: Boolean(classId) });
    setStep(s => Math.min(s + 1, STEPS.length - 1));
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
        fd.set('style', form.style);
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
        // Sin flag 'bookings' solo se crea en 'none' (al editar, el servidor preserva el modo existente).
        // Organizador externo nunca acepta reservas; clase de fecha única se reserva completa.
        const effectiveBookingMode = !canConfigureBookings
          ? (isEdit ? form.bookingMode : 'none')
          : isSuperuser && form.superuserMode === 'external'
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
            setFieldErrors({ assignedTeacherId: 'Selecciona un profesor o academia registrado' });
            setSubmitError('Selecciona a qué profesor o academia pertenece esta clase.');
            setStep(0);
            return;
          }
          if (form.superuserMode === 'external' && !form.externalOrganizerName.trim()) {
            setFieldErrors({ externalOrganizerName: 'El nombre del organizador externo es obligatorio' });
            setSubmitError('Ingresa el nombre del organizador externo.');
            setStep(0);
            return;
          }
        }

        // Draft saves stay permissive — only publish attempts are gated.
        if (status === 'published') {
          const result = validateForPublish(formDataToValidationInput(fd), { isEdit: Boolean(classId) });
          if (!result.ok) {
            const errorsByField: Record<string, string> = {};
            result.errors.forEach(e => { errorsByField[e.field] = e.message; });
            setFieldErrors(errorsByField);
            setSubmitError('Completa los campos obligatorios antes de publicar.');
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
              trackClassCreated({ status, classType: form.type, classStyle: form.style });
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
          if (payload.code === 'ACADEMIA_NOT_APPROVED') {
            trackCreateClassBlocked({ isEdit: Boolean(classId) });
            setSubmitError(payload.message);
            return;
          }
          setSubmitError(payload.message || 'Error al guardar');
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
        if (payload?.code === 'ACADEMIA_NOT_APPROVED') {
          trackCreateClassBlocked({ isEdit: Boolean(classId) });
          setSubmitError(payload.message);
          return;
        }
        setSubmitError(payload?.message ?? (err instanceof Error ? err.message : 'Error al guardar'));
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
              Asignación de la clase (Modo Superusuario)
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
                <p className="text-[13px] font-bold text-neutral-900 leading-tight">Asignar a cuenta registrada</p>
                <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
                  Profesor o academia con cuenta en Kynea
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                set('superuserMode', 'external');
                set('bookingMode', 'none');
              }}
              className={`text-left px-3 py-2.5 rounded-xl border-2 transition-colors flex items-start gap-2.5 ${
                form.superuserMode === 'external'
                  ? 'border-primary bg-primary-bg'
                  : 'border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <Building2 className={`w-4 h-4 mt-0.5 shrink-0 ${form.superuserMode === 'external' ? 'text-primary' : 'text-neutral-400'}`} />
              <div>
                <p className="text-[13px] font-bold text-neutral-900 leading-tight">Organizador externo (informativo)</p>
                <p className="text-[11px] text-neutral-600 leading-snug mt-0.5">
                  Entidad sin cuenta (ej. Ministerio de Cultura)
                </p>
              </div>
            </button>
          </div>

          {form.superuserMode === 'assigned' ? (
            <div className="space-y-2 pt-1">
              <FieldLabel>Profesor o academia asignado *</FieldLabel>
              <AssignableProfileSelect
                value={form.assignedTeacherId}
                onChange={profileId => set('assignedTeacherId', profileId)}
                profiles={assignableProfiles}
                error={fieldErrors.assignedTeacherId}
              />
              {selectedAssignableProfile && (
                <p className="text-[11px] text-neutral-600">
                  Asignada a <span className="font-bold text-neutral-900">{selectedAssignableProfile.name}</span> ({selectedAssignableProfile.role === 'academia' ? 'Academia' : 'Profesor'}).
                  {!selectedAssignableProfile.hasWhatsapp && !selectedAssignableProfile.hasInstagram && (
                    <span className="text-red font-semibold ml-1">
                      Atención: esta cuenta aún no tiene WhatsApp ni Instagram configurado en su perfil (solo podrás guardar como borrador).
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
                <FieldLabel>Nombre del organizador externo *</FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalOrganizerName}
                  onChange={e => set('externalOrganizerName', e.target.value)}
                  placeholder="Ej: Ministerio de Cultura"
                  maxLength={100}
                />
                {fieldErrors.externalOrganizerName && (
                  <p className="text-xs text-red mt-1">{fieldErrors.externalOrganizerName}</p>
                )}
              </div>
              <div>
                <FieldLabel>Enlace oficial para más información *</FieldLabel>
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
                <FieldLabel>Enlace de WhatsApp <span className="font-normal text-neutral-400">(opcional)</span></FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalWhatsapp}
                  onChange={e => set('externalWhatsapp', e.target.value)}
                  placeholder="https://wa.me/..."
                />
              </div>
              <div>
                <FieldLabel>Enlace de Instagram <span className="font-normal text-neutral-400">(opcional)</span></FieldLabel>
                <input
                  className="input bg-white"
                  value={form.externalInstagram}
                  onChange={e => set('externalInstagram', e.target.value)}
                  placeholder="https://www.instagram.com/p/..."
                />
              </div>
              <p className="sm:col-span-2 text-[11px] text-neutral-500">
                Esta publicación se mostrará de forma informativa con el botón hacia el canal oficial, y opcionalmente botones adicionales de WhatsApp e Instagram si los completas.
              </p>
            </div>
          )}
        </div>
      )}

      <div>
        <FieldLabel>Tipo de publicación</FieldLabel>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {[
            { value: 'clase-suelta', label: 'Clase suelta', desc: 'Sesión única', emoji: '🎯' },
            { value: 'taller', label: 'Taller', desc: 'Taller puntual', emoji: '🛠️' },
            { value: 'programa', label: 'Programa', desc: 'Programa completo', emoji: '📚' },
            { value: 'masterclass', label: 'Masterclass', desc: 'Clase magistral', emoji: '⭐' },
            { value: 'evento', label: 'Evento', desc: 'Varios días seguidos', emoji: '🔥' },
            { value: 'workshop', label: 'Workshop', desc: 'Sesión intensiva', emoji: '🚀' },
          ].map(opt => (
            <button key={opt.value} type="button" onClick={() => set('type', opt.value)}
              title={opt.desc}
              className={`text-left px-3 py-2 rounded-xl border-2 transition-[border-color,background-color] ${
                form.type === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
              }`}>
              <p className="font-bold text-[13px] text-neutral-900 leading-tight">
                <span className="mr-1">{opt.emoji}</span>{opt.label}
              </p>
              <p className="hidden sm:block text-[11px] text-neutral-600 leading-tight mt-0.5">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-x-4 gap-y-4">
        <div>
          <CountLabel count={form.title.length} max={80}>Título de la clase *</CountLabel>
          <input className="input" value={form.title} onChange={e => onTitleChange(e.target.value)}
            placeholder="Ej: Salsa Básico desde cero" maxLength={80} />
          {fieldErrors.title && <p className="text-xs text-red mt-1">{fieldErrors.title}</p>}
        </div>

        <div>
          <FieldLabel>URL de la clase</FieldLabel>
          {isEdit && editClass && (
            <div className="space-y-0.5 mb-1">
              <p className="text-[11px] text-neutral-500 truncate">
                URL actual: /{editClass.styleSlug}/{editClass.type}/<span className="font-semibold text-neutral-700">{editClass.slug}</span>
              </p>
              {form.slug.trim() && form.slug.trim() !== editClass.slug && (
                <p className="text-[11px] text-primary truncate">
                  Nueva URL: /{editClass.styleSlug}/{editClass.type}/<span className="font-semibold">{form.slug.trim()}</span>
                </p>
              )}
              {!form.slug.trim() && (
                <p className="text-[11px] text-amber-600 truncate">
                  Se regenerará automáticamente a partir del título actual.
                </p>
              )}
            </div>
          )}
          <input className="input" value={form.slug}
            onChange={e => {
              set('slug', sanitizeSlugInput(e.target.value));
              setSlugTouched(true);
            }}
            placeholder={isEdit ? 'Vacío = regenerar del título actual' : 'Se crea sola al escribir el título'} />
          <Hint>
            {isEdit
              ? 'Cambiarla mueve la URL: los links ya compartidos con la anterior dejarán de funcionar.'
              : (
                <>
                  Se crea sola con el título; puedes ajustarla (ej: mi-clase-02).
                  {slugTouched && form.slug !== autoSlug && (
                    <button type="button" className="ml-1 font-semibold text-primary hover:underline"
                      onClick={() => { set('slug', autoSlug); setSlugTouched(false); }}>
                      Volver a la del título
                    </button>
                  )}
                </>
              )}
          </Hint>
        </div>

        <div>
          <FieldLabel>Estilo de baile *</FieldLabel>
          <NativeSelect value={form.style} onChange={e => set('style', e.target.value)}>
            <option value="">Seleccionar estilo…</option>
            {danceStyles.map(s => <option key={s}>{s}</option>)}
          </NativeSelect>
          {fieldErrors.style && <p className="text-xs text-red mt-1">{fieldErrors.style}</p>}
        </div>
        <div>
          <FieldLabel>Nivel *</FieldLabel>
          <NativeSelect value={form.level} onChange={e => set('level', e.target.value)}>
            <option value="">Seleccionar nivel…</option>
            {levels.map(l => <option key={l}>{l}</option>)}
          </NativeSelect>
          {fieldErrors.level && <p className="text-xs text-red mt-1">{fieldErrors.level}</p>}
        </div>
      </div>

      <div>
        <CountLabel count={form.shortDesc.length} max={120}>
          Descripción corta <span className="font-normal text-neutral-400">(se muestra en la tarjeta)</span>
        </CountLabel>
        <input className="input" value={form.shortDesc} onChange={e => set('shortDesc', e.target.value)}
          placeholder="Aprende los fundamentos en un ambiente divertido…" maxLength={120} />
      </div>

      {/* Descripción completa + portada lado a lado en pantallas grandes */}
      <div className="grid lg:grid-cols-[1fr_20rem] gap-x-4 gap-y-4">
        <div className="flex flex-col">
          <CountLabel count={form.fullDesc.length} max={MAX_FULL_DESC}>Descripción completa</CountLabel>
          <textarea rows={4} value={form.fullDesc} onChange={e => set('fullDesc', e.target.value)}
            placeholder="Cuéntanos todo sobre la clase: qué aprenderán, para quién es, dinámica, requisitos…"
            maxLength={MAX_FULL_DESC}
            className="input resize-none flex-1 lg:min-h-[10.5rem]" />
          {fieldErrors.fullDesc && <p className="text-xs text-red mt-1">{fieldErrors.fullDesc}</p>}
        </div>

        {/* Cover image upload */}
        <div>
          <FieldLabel>Imagen de portada *</FieldLabel>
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
                aria-label="Quitar imagen de portada"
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
                  {uploadingImage ? 'Subiendo imagen…' : 'Arrastra tu imagen o haz clic'}
                </p>
                <p className="text-[11px] text-neutral-400">PNG, JPG, WebP · Máx. 5 MB · 1200×630 px</p>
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
        <FieldLabel>Tipo de recurrencia</FieldLabel>
        <div className="flex flex-wrap gap-2">
          {[
            { value: 'unica', label: 'Clase única' },
            { value: 'mensual', label: 'Mensual' },
            { value: 'personalizado', label: 'Personalizado', disabled: true, badge: 'Próximamente' },
          ].map(opt => (
            <Pill key={opt.value} active={form.recurrence === opt.value} disabled={opt.disabled} badge={opt.badge} onClick={() => {
              if (opt.disabled || form.recurrence === opt.value) return;
              set('recurrence', opt.value);
              if (opt.value === 'unica' && form.bookingMode === 'session') {
                set('bookingMode', 'class');
              }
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
              <FieldLabel>Fecha de la clase</FieldLabel>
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
              <FieldLabel>Hora inicio</FieldLabel>
              <input type="time" className="input" value={slots[0].startTime}
                onChange={e => updateSlot(0, 'startTime', e.target.value)} />
            </div>
            <div>
              <FieldLabel>Hora fin</FieldLabel>
              <input type="time" className="input" value={slots[0].endTime}
                onChange={e => updateSlot(0, 'endTime', e.target.value)} />
            </div>
          </div>
          {form.startDate && (
            <p className="text-xs text-neutral-600">
              1 sesión el <span className="font-semibold">
                {new Date(form.startDate + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })}
              </span> de {slots[0].startTime} a {slots[0].endTime}
            </p>
          )}
        </>
      )}

      {/* MENSUAL */}
      {form.recurrence === 'mensual' && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel>Fecha de inicio</FieldLabel>
              <input type="date" className="input" value={form.startDate}
                onChange={e => set('startDate', e.target.value)} />
              {fieldErrors.startDate && <p className="text-xs text-red mt-1">{fieldErrors.startDate}</p>}
            </div>
            <div>
              <FieldLabel>Fecha de fin</FieldLabel>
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
                    <p className="text-xs font-bold text-neutral-700">Horario {i + 1}</p>
                    <button type="button" onClick={() => removeSlot(i)} className="text-neutral-400 hover:text-red transition-colors">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <div className="grid md:grid-cols-[1fr_21rem] gap-x-4 gap-y-3 items-end">
                  <div>
                    <p className="text-xs font-semibold text-neutral-600 mb-1">Días de la semana</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map(d => (
                        <button key={d} type="button" onClick={() => toggleSlotDay(i, d)}
                          className={`text-xs px-2.5 py-1.5 rounded-full border-2 font-semibold transition-colors ${
                            slot.days.includes(d) ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-200 text-neutral-600 hover:border-neutral-900'
                          }`}>
                          {d.slice(0, 3)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <FieldLabel>Hora inicio</FieldLabel>
                      <input type="time" className="input" value={slot.startTime}
                        onChange={e => updateSlot(i, 'startTime', e.target.value)} />
                    </div>
                    <div>
                      <FieldLabel>Hora fin</FieldLabel>
                      <input type="time" className="input" value={slot.endTime}
                        onChange={e => updateSlot(i, 'endTime', e.target.value)} />
                    </div>
                  </div>
                </div>
                {slot.days.length > 0 && (
                  <p className="text-xs text-neutral-600">
                    Los <span className="font-semibold">{slot.days.join(', ')}</span> de {slot.startTime} a {slot.endTime}
                  </p>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={addSlot}
            className="flex items-center gap-1.5 text-xs text-neutral-900 font-semibold hover:bg-neutral-100 px-3 py-1.5 rounded-lg transition-colors border border-neutral-200">
            <Plus className="w-3.5 h-3.5" /> Agregar otro horario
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
              <FieldLabel>Inicio del rango</FieldLabel>
              <input type="date" className="input" value={form.startDate}
                onChange={e => set('startDate', e.target.value)} />
            </div>
            <div>
              <FieldLabel>Fin del rango</FieldLabel>
              <input type="date" className="input" value={form.endDate}
                onChange={e => set('endDate', e.target.value)} />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold text-neutral-700">Segmentos de horario</p>
              <button type="button" onClick={addSlot}
                className="flex items-center gap-1.5 text-xs text-neutral-900 font-semibold hover:bg-neutral-100 px-3 py-1.5 rounded-lg transition-colors border border-neutral-200">
                <Plus className="w-3.5 h-3.5" /> Agregar segmento
              </button>
            </div>
            <p className="text-xs text-neutral-400 mb-3">
              Cada segmento define un rango de fechas + días + horario. Útil para saltar semanas o cambiar horarios dentro del período.
            </p>
            <div className="space-y-4">
              {slots.map((slot, i) => (
                <div key={i} className="border border-neutral-200 rounded-xl p-4 space-y-4 bg-neutral-50/50">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-neutral-700">Segmento {i + 1}</p>
                    {slots.length > 1 && (
                      <button type="button" onClick={() => removeSlot(i)} className="text-neutral-400 hover:text-red transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">Desde</p>
                      <input type="date" className="input" value={slot.startDate ?? ''}
                        onChange={e => updateSlot(i, 'startDate', e.target.value)} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">Hasta</p>
                      <input type="date" className="input" value={slot.endDate ?? ''}
                        onChange={e => updateSlot(i, 'endDate', e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-neutral-600 mb-2">Días</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map(d => (
                        <button key={d} type="button" onClick={() => toggleSlotDay(i, d)}
                          className={`text-xs px-2.5 py-1.5 rounded-full border border-neutral-900 font-semibold transition-colors ${
                            slot.days.includes(d) ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-50'
                          }`}>
                          {d.slice(0, 3)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">Hora inicio</p>
                      <input type="time" className="input" value={slot.startTime}
                        onChange={e => updateSlot(i, 'startTime', e.target.value)} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-neutral-600 mb-1.5">Hora fin</p>
                      <input type="time" className="input" value={slot.endTime}
                        onChange={e => updateSlot(i, 'endTime', e.target.value)} />
                    </div>
                  </div>
                  {(slot.startDate || slot.days.length > 0) && (
                    <p className="text-xs text-neutral-600 bg-white px-3 py-2.5 rounded-lg border border-neutral-200">
                      {slot.startDate && <>Del {slot.startDate} al {slot.endDate || slot.startDate}, </>}
                      {slot.days.length > 0 && <>los <span className="font-semibold">{slot.days.join(', ')}</span> </>}
                      de {slot.startTime} a {slot.endTime}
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
        <FieldLabel>Modalidad</FieldLabel>
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          {[
            { value: 'Presencial', label: 'Presencial', desc: 'En un estudio o academia', icon: MapPin },
            { value: 'Online', label: 'Online', desc: 'Por videollamada', icon: Monitor },
          ].map(opt => (
            <button key={opt.value} type="button" onClick={() => set('modality', opt.value)}
              className={`text-left px-3 py-2.5 rounded-xl border-2 transition-[border-color,background-color] flex items-center gap-3 ${
                form.modality === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
              }`}>
              <opt.icon className={`w-5 h-5 shrink-0 ${form.modality === opt.value ? 'text-primary' : 'text-neutral-400'}`} />
              <div>
                <p className="font-bold text-sm text-neutral-900">{opt.label}</p>
                <p className="hidden sm:block text-xs text-neutral-600">{opt.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Location — address first */}
      {form.modality !== 'Online' && (
        <div className="space-y-3 border border-neutral-200 rounded-xl p-3 sm:p-4 bg-neutral-50/50">
          <p className="text-xs font-bold text-neutral-700">Ubicación presencial</p>
          <div>
            <FieldLabel>Dirección</FieldLabel>
            <PlacesAddressField
              value={form.address}
              placeholder="Ej: Av. Benavides 1234, piso 3"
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
              <p className="text-xs text-red mt-1">No se pudo determinar la ciudad/distrito de esa dirección — elegí otra opción de la lista de Google.</p>
            )}
          </div>
          {addressFallback && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>Ciudad</FieldLabel>
                <input className="input" value={form.city} onChange={e => set('city', e.target.value)}
                  placeholder="Ej: Lima" />
                {fieldErrors.city && <p className="text-xs text-red mt-1">{fieldErrors.city}</p>}
              </div>
              <div>
                <FieldLabel>Distrito</FieldLabel>
                <input className="input" value={form.district} onChange={e => set('district', e.target.value)}
                  placeholder="Ej: Miraflores" />
                {fieldErrors.district && <p className="text-xs text-red mt-1">{fieldErrors.district}</p>}
              </div>
              <p className="col-span-2 text-xs text-neutral-400">
                No pudimos cargar el buscador de direcciones — completa ciudad y distrito manualmente.
              </p>
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <FieldLabel>Nombre del local <span className="font-normal text-neutral-400">(opcional)</span></FieldLabel>
              <input className="input" value={form.venueName} onChange={e => set('venueName', e.target.value)}
                placeholder="Ej: Danxestudio" />
            </div>
            <div>
              <FieldLabel>Referencia <span className="font-normal text-neutral-400">(opcional)</span></FieldLabel>
              <input className="input" value={form.reference} onChange={e => set('reference', e.target.value)}
                placeholder="Ej: Frente al parque Kennedy" />
            </div>
          </div>
        </div>
      )}

      {form.modality !== 'Presencial' && (
        <div className="space-y-3 border border-neutral-200 rounded-xl p-3 sm:p-4 bg-neutral-50/50">
          <p className="text-xs font-bold text-neutral-700">Acceso online</p>
          <div className="grid md:grid-cols-[14rem_1fr] gap-x-4 gap-y-3">
          <div>
            <FieldLabel>Plataforma</FieldLabel>
            <NativeSelect value={form.platform} onChange={e => set('platform', e.target.value)}>
              <option value="">Seleccionar…</option>
              <option>Zoom</option>
              <option>Google Meet</option>
              <option>Otra</option>
            </NativeSelect>
          </div>
          <div>
            <FieldLabel>Enlace de acceso</FieldLabel>
            <input className="input" value={form.accessLink} onChange={e => set('accessLink', e.target.value)}
              placeholder="https://zoom.us/j/..." />
            {fieldErrors.accessLink && <p className="text-xs text-red mt-1">{fieldErrors.accessLink}</p>}
          </div>
          </div>
          <Hint>Por seguridad, este enlace es privado y no se muestra en el perfil público. Compártelo con los alumnos confirmados.</Hint>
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
          <ColTitle>Precio y cupos</ColTitle>

          <div>
            <FieldLabel>Tipo de precio</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {['Gratis', 'Por clase', 'Mensual', 'Paquete'].map(pt => (
                <Pill key={pt} active={form.priceType === pt} onClick={() => set('priceType', pt)}>{pt}</Pill>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {form.priceType !== 'Gratis' && (
              <>
                <div>
                  <FieldLabel>Precio base</FieldLabel>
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
                  <FieldLabel>Moneda</FieldLabel>
                  <CurrencySelect
                    value={form.currency}
                    onChange={val => set('currency', val)}
                  />
                </div>
                <div>
                  <FieldLabel>Precio preventa <span className="font-normal text-neutral-400">(opcional)</span></FieldLabel>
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
              <FieldLabel>Cupos máximos</FieldLabel>
              <input type="number" className="input" value={form.maxSpots}
                onChange={e => set('maxSpots', e.target.value)} placeholder="Ej: 20" min={1} />
            </div>
            {form.priceType !== 'Gratis' && (
              <p className="col-span-2 text-[11px] text-neutral-400 -mt-1">Preventa: deja vacío si no hay descuento; el precio base se mostrará tachado.</p>
            )}
          </div>

          {canConfigureBookings && !(isSuperuser && form.superuserMode === 'external') && (
            <div className="border border-neutral-200 rounded-xl p-3.5 sm:p-4 space-y-3">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-neutral-900">Reservas en Kynea</p>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Deja que los alumnos aparten su cupo desde la ficha de la clase. Las clases gratuitas se confirman al instante;
                  en clases de pago la solicitud llega pendiente para que coordines el pago y la confirmes en 1 clic.
                </p>
              </div>
              <div className="grid sm:grid-cols-3 gap-2">
                {([
                  { value: 'none', label: 'Solo contacto', desc: 'Como hasta ahora' },
                  { value: 'class', label: 'Reservar la clase completa', desc: 'Talleres, cursos y eventos' },
                  ...(form.recurrence !== 'unica'
                    ? [{ value: 'session', label: 'Reservar por fecha', desc: 'Cada clase semanal por separado' }]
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
                    <FieldLabel>Política de cancelación</FieldLabel>
                    <select className="input" value={form.cancellationPolicy}
                      onChange={e => set('cancellationPolicy', e.target.value)}>
                      <option value="flexible">Flexible: hasta 24 horas antes</option>
                      <option value="moderada">Moderada: hasta 48 horas antes</option>
                      <option value="estricta">Estricta: hasta 7 días antes</option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel>Recordatorio para confirmar</FieldLabel>
                    {form.priceType === 'Gratis' ? (
                      <p className="text-xs text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-btn px-3 py-2.5">
                        En clases gratuitas las reservas se confirman al instante.
                      </p>
                    ) : (
                      <>
                        <select className="input" value={form.reminderHoursBefore}
                          onChange={e => set('reminderHoursBefore', e.target.value)}>
                          <option value="48">48 horas antes</option>
                          <option value="24">24 horas antes (recomendado)</option>
                          <option value="12">12 horas antes</option>
                          <option value="4">4 horas antes</option>
                          <option value="2">2 horas antes</option>
                          <option value="1">1 hora antes</option>
                        </select>
                        <p className="text-[11px] text-neutral-500 mt-1">
                          Te enviamos un correo resumen si quedan reservas por confirmar antes de la clase.
                        </p>
                      </>
                    )}
                  </div>
                  {!form.maxSpots && (
                    <p className="sm:col-span-2 text-xs text-red">Define los cupos máximos arriba para aceptar reservas.</p>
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
                Publicación informativa (Organizador externo)
              </p>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Canal oficial:{' '}
                <span className="font-semibold text-neutral-900 break-all">{form.externalInfoUrl || '(define el enlace en el Paso 1)'}</span>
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
              <FieldLabel>Modalidad de contacto</FieldLabel>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'whatsapp', label: 'WhatsApp', desc: 'Los alumnos te contactan por WhatsApp' },
                  { value: 'instagram', label: 'Instagram', desc: 'Los alumnos te escriben por Instagram' },
                  { value: 'both', label: 'Ambos', desc: 'Los alumnos pueden contactarte por WhatsApp e Instagram' },
                ].map(opt => (
                  <label key={opt.value} title={opt.desc}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-[border-color,background-color] ${
                      form.contactMode === opt.value ? 'border-primary bg-primary-bg' : 'border-neutral-200 hover:bg-neutral-50'
                    }`}>
                    <input type="radio" name="contactMode" value={opt.value}
                      checked={form.contactMode === opt.value} onChange={() => set('contactMode', opt.value)}
                      className="accent-primary shrink-0" />
                    <span className="text-[13px] font-semibold text-neutral-900 leading-tight">{opt.label}</span>
                  </label>
                ))}
              </div>
              <Hint>
                {isSuperuser
                  ? 'El profesor o academia asignado debe tener configurado su WhatsApp o Instagram en el perfil.'
                  : 'Debes tener configurado tu WhatsApp o Instagram en el perfil.'}
              </Hint>
            </div>
          )}
        </div>

        {/* Columna derecha: detalles de la clase */}
        <div className="space-y-4">
          <ColTitle>Detalles de la clase</ColTitle>

          <div>
            <FieldLabel>Calzado recomendado</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {['Zapatillas', 'Tacos / heels', 'Medias', 'Zapatos de salsa', 'Zapatos de ballet', 'Otro'].map(opt => (
                <Pill key={opt} active={form.footwear.includes(opt)} onClick={() => {
                  const list = form.footwear.includes(opt)
                    ? form.footwear.filter(x => x !== opt)
                    : [...form.footwear, opt];
                  set('footwear', list);
                }}>{opt}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>Ropa recomendada</FieldLabel>
            <input className="input" value={form.clothing} onChange={e => set('clothing', e.target.value)}
              placeholder="Ej: Ropa cómoda y transpirable" />
          </div>

          <div>
            <FieldLabel>Requisitos previos</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {['Sin experiencia previa', 'Experiencia previa', 'Evaluación previa'].map(opt => (
                <Pill key={opt} active={form.prerequisites.includes(opt)} onClick={() => {
                  const list = form.prerequisites.includes(opt)
                    ? form.prerequisites.filter(x => x !== opt)
                    : [...form.prerequisites, opt];
                  set('prerequisites', list);
                }}>{opt}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>Edad recomendada</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {['Apto para todos', 'Niños', 'Mayor +18 años'].map(opt => (
                <Pill key={opt} active={form.ageGroup === opt} onClick={() => set('ageGroup', form.ageGroup === opt ? '' : opt)}>{opt}</Pill>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>Qué llevar</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {['Agua', 'Toalla', 'Rodilleras', 'Mat', 'Otro'].map(opt => (
                <Pill key={opt} active={form.toBring.includes(opt)} onClick={() => {
                  const list = form.toBring.includes(opt)
                    ? form.toBring.filter(x => x !== opt)
                    : [...form.toBring, opt];
                  set('toBring', list);
                  if (opt === 'Otro' && form.toBring.includes('Otro')) setCustomToBring('');
                }}>{opt}</Pill>
              ))}
            </div>
            {otherSelected && (
              <div className="mt-2">
                <input
                  className="input"
                  value={customToBring}
                  onChange={e => setCustomToBring(e.target.value)}
                  placeholder="Especificar qué llevar…"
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
    const seriesLabels = seriesValid.map(m => monthLabel(m, { short: true })).join(', ');
    const currSymbol = getCurrencySymbol(form.currency);
    const space = /[a-zA-Z]$/.test(currSymbol) ? ' ' : '';
    const priceLabel = form.priceType === 'Gratis'
      ? 'Gratis'
      : form.price
        ? `${currSymbol}${space}${form.price} (${form.priceType})${form.offerPrice ? ` → preventa ${currSymbol}${space}${form.offerPrice}` : ''}`
        : '—';
    const locationLabel = form.modality !== 'Online'
      ? [form.address, form.district, form.city].filter(Boolean).join(', ') || '—'
      : form.platform || '—';
    const slotsLabel = slots.map(s => {
      // "Clase única" doesn't collect a weekday — derive it from startDate to
      // match what the server stores, instead of showing a blank "—".
      let days = s.days.join(', ');
      if (!days && form.recurrence === 'unica' && form.startDate) {
        const dayOfWeek = (new Date(`${form.startDate}T12:00:00`).getDay() + 6) % 7;
        days = DAYS[dayOfWeek];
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
                    label: 'Asignación',
                    value:
                      form.superuserMode === 'external'
                        ? `${form.externalOrganizerName || '—'} (Organizador externo)`
                        : selectedAssignableProfile
                          ? `${selectedAssignableProfile.name} (${selectedAssignableProfile.role === 'academia' ? 'Academia' : 'Profesor'})`
                          : '—',
                  },
                ]
              : []),
            { label: 'Tipo', value: form.type },
            { label: 'Título', value: form.title || '—' },
            { label: 'Estilo', value: form.style || '—' },
            { label: 'Nivel', value: form.level || '—' },
            ...(seriesCount > 0
              ? [{ label: 'Copias', value: `${seriesCount} ${seriesCount === 1 ? 'mes' : 'meses'}: ${seriesLabels}` }]
              : []),
            { label: 'Recurrencia', value: form.recurrence === 'unica' ? 'Clase única' : form.recurrence === 'mensual' ? 'Mensual' : 'Personalizado' },
            { label: 'Modalidad', value: form.modality },
            { label: 'Ubicación', value: locationLabel },
            { label: 'Horarios', value: slotsLabel },
            { label: 'Precio', value: priceLabel },
            {
              label: isSuperuser && form.superuserMode === 'external' ? 'Más info' : 'Contacto',
              value:
                isSuperuser && form.superuserMode === 'external'
                  ? [
                      form.externalInfoUrl,
                      form.externalWhatsapp ? `WA: ${form.externalWhatsapp}` : '',
                      form.externalInstagram ? `IG: ${form.externalInstagram}` : '',
                    ].filter(Boolean).join(' · ') || '—'
                  : form.contactMode === 'both'
                    ? 'WhatsApp e Instagram'
                    : form.contactMode === 'instagram'
                      ? 'Instagram'
                      : 'WhatsApp',
            },
            { label: 'Cupos', value: form.maxSpots ? `${form.maxSpots} cupos` : '—' },
          ].map(row => (
            <div key={row.label} className="flex gap-3 px-3 py-2 border-b border-neutral-100 last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
              <span className="text-xs font-bold text-neutral-600 w-20 shrink-0 pt-0.5">{row.label}</span>
              <span className="text-[13px] text-neutral-800 break-words min-w-0 flex-1">{row.value}</span>
            </div>
          ))}
        </div>
        {seriesCount > 0 && (
          <p className="text-[11px] leading-snug text-neutral-500">
            Al publicar, las copias quedan en borrador y se publican solas 14 días antes de cada inicio. Si guardas como borrador, tampoco se publican solas.
          </p>
        )}
        </div>

        <div className="space-y-4">
          {coverImageUrl ? (
            <div>
              <p className="text-[11px] font-bold text-neutral-600 uppercase tracking-wider mb-1.5">Imagen de portada</p>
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
              La imagen de portada es obligatoria para publicar. Agrega una foto en el paso &quot;Información básica&quot;.
            </p>
          )}

          {academiaPending ? (
            <div className="bg-amber-bg border border-amber rounded-xl p-3 flex items-start gap-3">
              <span className="text-xl shrink-0">⏳</span>
              <div>
                <p className="text-xs font-bold text-amber-text mb-0.5">Academia en proceso de revisión</p>
                <p className="text-xs text-amber-text leading-relaxed">
                  Tu cuenta de academia está siendo revisada por el equipo de Kynea. Por ahora solo puedes guardar tus clases como borrador. En cuanto sea aprobada, podrás publicarlas con un solo clic.
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-amber-bg border border-amber rounded-xl p-3">
              <p className="text-xs font-bold text-amber-text mb-1">💡 Consejo</p>
              <p className="text-xs text-amber-text">
                Puedes guardar como borrador y publicar después. Una vez activa, tu clase aparecerá en el buscador de Kynea.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const isLastStep = step === STEPS.length - 1;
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
            Completar perfil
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
        <Link href="/dashboard/mis-clases" className={`btn-outline ${BTN}`}>Cancelar</Link>
      ) : (
        <button type="button" onClick={goBack} aria-label="Atrás" className={`btn-outline flex items-center gap-2 ${BTN}`}>
          <ChevronLeft className="w-4 h-4" /> <span className="hidden sm:inline">Atrás</span>
        </button>
      )}

      {!showFinalize ? (
        <button type="button" onClick={goNext} className={`btn-dark flex items-center gap-2 ${BTN}`}>
          Continuar <ChevronRight className="w-4 h-4" />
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
                  ? (classId ? 'Guardando cambios…' : 'Guardando borrador…')
                  : (classId ? 'Guardar cambios' : 'Guardar borrador')}
              </button>
              <button
                type="button"
                disabled
                title="Tu cuenta de academia está en proceso de revisión"
                className={`btn-outline flex items-center gap-2 ${BTN}`}
              >
                Publicar clase <span className="text-[10px] bg-amber-bg text-amber-text font-bold px-1.5 py-0.5 rounded">En revisión</span>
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
                  ? (classId ? 'Guardando cambios…' : 'Guardando borrador…')
                  : (classId ? 'Guardar cambios' : 'Guardar borrador')}
              </button>
              <button
                type="button"
                onClick={() => handlePublish('published')}
                disabled={isPending}
                className={`btn-dark flex items-center gap-2 ${BTN} ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {pendingAction === 'published' && <Loader2 className="w-4 h-4 animate-spin" />}
                {pendingAction === 'published'
                  ? (classId ? 'Guardando y publicando…' : 'Publicando clase…')
                  : (classId ? 'Guardar y publicar' : 'Publicar clase')}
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
            {pendingAction === 'draft' ? 'Guardando cambios…' : 'Guardar cambios'}
          </button>
          <button type="button" onClick={goNext} className={`btn-dark flex items-center gap-2 ${BTN}`}>
            Continuar <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <WizardShell
      title={classId ? 'Editar clase' : 'Crear clase'}
      steps={STEPS}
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
