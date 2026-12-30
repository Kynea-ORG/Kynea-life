'use client';
import { useState, useEffect, useRef, Suspense } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { ChevronRight, ChevronLeft, Upload, Loader2, PartyPopper, Lock } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  buildWhatsAppVerifiedMetadata,
  isWhatsAppMetadataVerified,
} from '@/lib/auth/whatsappMetadata';
import { updateProfile, upgradeToProfesor } from '@/lib/profiles/actions';
import { uploadProfileImage } from '@/lib/profiles/imageActions';
import ImagePositionPicker from '@/components/ImagePositionPicker';
import { validateStep } from '@/lib/onboarding/validation';
import CountrySelect from '@/components/CountrySelect';
import PhoneCountrySelect from '@/components/PhoneCountrySelect';
import { parsePhonePrefix, getPhonePlaceholder, getPhoneExample } from '@/lib/countries';
import { getImageDimensions, MIN_IMAGE_DIMENSION } from '@/lib/imageDimensions';
import { compressImage } from '@/lib/images/compressImage';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { trackSignUp, trackOnboardingStepComplete, trackOnboardingComplete } from '@/lib/analytics';
import { safeRedirectPath, DEFAULT_ACADEMIA_COVER, extractSocialHandle, formatSocialHandle, buildWebsiteUrl } from '@/lib/utils';
import { stripLocaleFromPath } from '@/lib/i18n/paths';
import { buildStyleTranslationsMap, translateStyleName } from '@/lib/i18n/catalog';
import type { StyleTranslations } from '@/lib/types';
import SmartImage from '@/components/SmartImage';
import PlacesAddressField from '@/components/PlacesAddressField';
import SocialHandleInput from '@/components/SocialHandleInput';
import AlumnoWelcome from './AlumnoWelcome';
import CompleteWhatsAppView from './CompleteWhatsAppView';
import ProfesorUpgradeModal, { TOTAL_PREPARING_MIN_TIME_MS } from './ProfesorUpgradeModal';

const STEP_KEYS_PROFESOR = ['publicData', 'contact', 'specialty', 'validation'] as const;
// Academia inserta un paso propio "Tu academia" antes de Validación — así
// los índices 0/1/2 (Datos públicos, Contacto, Especialidad) quedan
// idénticos entre roles y validateStep() no necesita saber de role.
const STEP_KEYS_ACADEMIA = ['publicData', 'contact', 'specialty', 'yourAcademy', 'validation'] as const;

function OnboardingContent() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth');
  const searchParams = useSearchParams();
  const rawRedirectTarget = safeRedirectPath(searchParams.get('redirect'));
  const redirectTarget = rawRedirectTarget ? stripLocaleFromPath(rawRedirectTarget) : null;
  // Un alumno pasando a profesor llega acá con ?upgrade=profesor (ver
  // BecomeTeacherModal.tsx) — ve el wizard normal de profesor en vez del
  // carrusel de AlumnoWelcome. Ver migración 45 y el plan de esta feature.
  const isUpgradeToProfesor = searchParams.get('upgrade') === 'profesor';
  // Distinto del flag de arriba: solo se prende si el perfil cargado desde
  // la DB era realmente 'alumno' — así, si alguien que ya no es alumno (un
  // profesor real, con perfil incompleto) visita la URL con el param a
  // mano, handleFinish no intenta voltear un rol que no corresponde y
  // simplemente termina su onboarding normal, tal cual.
  const [pendingRoleFlip, setPendingRoleFlip] = useState(false);
  const [whatsappOnlyMode, setWhatsappOnlyMode] = useState(false);
  const [initialShowWhatsapp, setInitialShowWhatsapp] = useState(true);
  const [upgradeModalStage, setUpgradeModalStage] = useState<'idle' | 'preparing' | 'success'>('idle');
  const [step, setStep] = useState(0);
  const [role, setRole] = useState('');
  const STEP_KEYS = role === 'academia' ? STEP_KEYS_ACADEMIA : STEP_KEYS_PROFESOR;
  const STEPS = STEP_KEYS.map(key => t(`onboarding.steps.${key}`));

  const translateValidationError = (field: string, fallback: string) => {
    if (field === 'publicName') return t('onboarding.validation.publicNameRequired');
    if (field === 'nationality') return t('onboarding.validation.nationalityRequired');
    if (field === 'whatsapp') return fallback;
    if (field === 'styles') return t('onboarding.validation.stylesRequired');
    return fallback;
  };
  const [form, setForm] = useState({
    publicName: '',
    representante: '',
    ruc: '',
    teamSize: '',
    branchCount: '',
    address: '',
    placeId: '',
    lat: '',
    lng: '',
    district: '',
    city: 'Lima',
    nationality: '',
    bio: '',
    instagram: '',
    tiktok: '',
    youtube: '',
    website: '',
    styles: [] as string[],
    experience: '',
    rulesAccepted: false,
  });
  const [waCode, setWaCode] = useState('+51');
  const [waNumber, setWaNumber] = useState('');
  const [showWhatsappPublic, setShowWhatsappPublic] = useState(true);

  const [photoUrl, setPhotoUrl] = useState('');
  const [photoPosition, setPhotoPosition] = useState('50% 50%');
  const [photoZoom, setPhotoZoom] = useState(1);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Portada — solo academia. Arranca vacía (nada se persiste) y el picker
  // muestra DEFAULT_ACADEMIA_COVER como preview no interactiva hasta que
  // suben su propia imagen, para que vean que pueden reemplazarla.
  const [coverUrl, setCoverUrl] = useState('');
  const [coverPosition, setCoverPosition] = useState('50% 50%');
  const [coverZoom, setCoverZoom] = useState(1);
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [availableStyles, setAvailableStyles] = useState<string[]>([]);
  const [styleTranslations, setStyleTranslations] = useState<Record<string, StyleTranslations>>({});
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { baseColor, revealId, revealStyle, shift } = useFunFocusBackground();

  const set = (key: keyof typeof form, val: unknown) => setForm(f => ({ ...f, [key]: val }));

  const toggleStyle = (s: string) => {
    set('styles', form.styles.includes(s) ? form.styles.filter(x => x !== s) : [...form.styles, s]);
  };

  useEffect(() => {
    async function init() {
      const supabase = createClient();
      const [{ data: { user } }, stylesResult] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('dance_styles').select('name, translations').is('deleted_at', null).order('name', { ascending: true }),
      ]);
      const styleRows = (stylesResult.data ?? []) as { name: string; translations?: StyleTranslations | null }[];
      setAvailableStyles(styleRows.map(r => r.name));
      setStyleTranslations(buildStyleTranslationsMap(styleRows));
      if (!user) { setInitializing(false); return; }
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, is_admin, name, bio, whatsapp, show_whatsapp, instagram, tiktok, youtube, website, years_experience, nationality, photo_url, photo_position, photo_zoom')
        .eq('id', user.id)
        .single();
      if (profile?.role) {
        // Un alumno en modo upgrade se trata como profesor de acá en
        // adelante (pasos, validación, campos de handleFinish) — el rol
        // real en la DB sigue siendo 'alumno' hasta que upgradeToProfesor()
        // lo voltee al terminar el wizard.
        const isAlumnoUpgrade = isUpgradeToProfesor && profile.role === 'alumno';
        if (isAlumnoUpgrade) setPendingRoleFlip(true);
        setRole(isAlumnoUpgrade ? 'profesor' : profile.role);
        // `new=1` is only ever set by the four signup completion points
        // (registro, confirmar-email, completar-registro, auth/callback) —
        // proxy.ts's own redirect back here for an unfinished onboarding
        // never includes it, so this can't double-fire on a later revisit.
        // Strip it from the URL right after firing — otherwise a refresh
        // during the wizard/carousel (before onboarding_done is set) would
        // re-fire sign_up on the exact same registration.
        if (searchParams.get('new') === '1') {
          trackSignUp({ role: profile.role, method: (user.app_metadata?.provider as string) ?? 'email' });
          // Preserve redirectTarget when stripping `new` — otherwise a
          // refresh right after this replace would lose track of where
          // AlumnoWelcome should send the user once they finish.
          router.replace(redirectTarget ? `/onboarding?redirect=${encodeURIComponent(redirectTarget)}` : '/onboarding');
        }
        const hasWhatsapp = Boolean(profile.whatsapp && profile.whatsapp.trim());
        const isAdmin = profile.is_admin === true;
        if (profile.role === 'alumno' && !isUpgradeToProfesor) {
          if (user.user_metadata?.onboarding_done === true || isAdmin) {
            if (hasWhatsapp) {
              if (!isWhatsAppMetadataVerified(user.user_metadata) || (isAdmin && user.user_metadata?.onboarding_done !== true)) {
                await supabase.auth.updateUser({
                  data: buildWhatsAppVerifiedMetadata(isAdmin ? { onboarding_done: true } : undefined),
                });
              }
              router.replace(redirectTarget ?? '/clases');
              return;
            }
            // Existing alumno (or admin) who completed onboarding before WhatsApp was mandatory:
            // show simplified WhatsApp completion card instead of replaying the carousel.
            setInitialShowWhatsapp(false);
            setWhatsappOnlyMode(true);
            setInitializing(false);
            return;
          }
          setInitializing(false);
          return;
        }
        // Existing profesor/academia (or admin) who already completed onboarding:
        // redirect to dashboard if WhatsApp is saved, or show simplified WhatsApp card.
        const alreadyOnboarded =
          user.user_metadata?.onboarding_done === true ||
          isAdmin ||
          Boolean(profile.bio || profile.whatsapp || profile.years_experience);
        if (!isAlumnoUpgrade && alreadyOnboarded) {
          if (hasWhatsapp) {
            const syncPayload = buildWhatsAppVerifiedMetadata({ onboarding_done: true });
            const { error: syncErr } = await supabase.auth.updateUser({ data: syncPayload });
            if (syncErr) {
              const { error: retryErr } = await supabase.auth.updateUser({ data: syncPayload });
              if (retryErr && user.user_metadata?.onboarding_done !== true) {
                setError(t('errors.syncSessionError'));
                setInitializing(false);
                return;
              }
            }
            router.replace(redirectTarget ?? '/dashboard');
            return;
          }
          setInitialShowWhatsapp(profile.show_whatsapp ?? true);
          setWhatsappOnlyMode(true);
          setInitializing(false);
          return;
        }
        if (!isAlumnoUpgrade && typeof profile.show_whatsapp === 'boolean') {
          setShowWhatsappPublic(profile.show_whatsapp);
        }
        // Pre-fill fields from existing profile (especially valuable in alumno->profesor upgrade)
        setForm(f => ({
          ...f,
          ...(profile.name && { publicName: profile.name }),
          ...(profile.nationality && { nationality: profile.nationality }),
          ...(profile.bio && { bio: profile.bio }),
          ...(profile.instagram && { instagram: profile.instagram }),
          ...(profile.tiktok && { tiktok: profile.tiktok }),
          ...(profile.youtube && { youtube: profile.youtube }),
          ...(profile.website && { website: profile.website }),
        }));
        if (profile.whatsapp) {
          const { code, number } = parsePhonePrefix(profile.whatsapp);
          setWaCode(code);
          setWaNumber(number);
        }
        if (profile.photo_url) {
          setPhotoUrl(profile.photo_url);
          if (profile.photo_position) setPhotoPosition(profile.photo_position);
          if (profile.photo_zoom) setPhotoZoom(profile.photo_zoom);
        }
        // Pre-fill representante from user metadata if previously set (email signup)
        const rep = user.user_metadata?.representante as string | undefined;
        if (rep) setForm(f => ({ ...f, representante: rep }));
      } else {
        router.replace('/completar-registro');
        return;
      }
      setInitializing(false);
    }
    init();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handlePhotoUpload(file: File) {
    if (file.size > 5 * 1024 * 1024) { setError(t('errors.imageTooLarge')); return; }
    setError('');
    try {
      const { width, height } = await getImageDimensions(file);
      if (Math.min(width, height) < MIN_IMAGE_DIMENSION) {
        setError(t('errors.imageTooSmall', { width, height, min: MIN_IMAGE_DIMENSION }));
        return;
      }
    } catch {
      setError(t('errors.imageReadError'));
      return;
    }
    setUploadingPhoto(true);
    try {
      const fileToUpload = await compressImage(file);
      const formData = new FormData();
      formData.set('file', fileToUpload);
      const { url } = await uploadProfileImage(formData, 'photo');
      setPhotoUrl(url);
      setPhotoPosition('50% 50%');
      setPhotoZoom(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.imageUploadError'));
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleCoverUpload(file: File) {
    if (file.size > 5 * 1024 * 1024) { setError(t('errors.imageTooLarge')); return; }
    setError('');
    setUploadingCover(true);
    try {
      const fileToUpload = await compressImage(file);
      const formData = new FormData();
      formData.set('file', fileToUpload);
      const { url } = await uploadProfileImage(formData, 'cover');
      setCoverUrl(url);
      setCoverPosition('50% 50%');
      setCoverZoom(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.coverUploadError'));
    } finally {
      setUploadingCover(false);
    }
  }

  function handleNext() {
    const result = validateStep(step, form, { waNumber }, locale);
    if (!result.ok) {
      setError(translateValidationError(result.errors[0].field, result.errors[0].message));
      return;
    }
    setError('');
    trackOnboardingStepComplete({ role, stepNumber: step, stepName: STEPS[step] });
    setStep(s => s + 1);
    shift();
  }

  const back = () => { setError(''); setStep(s => s - 1); shift(); };

  async function handleFinish() {
    // Valida todos los pasos de contenido excepto el último (Validación,
    // que solo depende del checkbox rulesAccepted, chequeado abajo). Cubre
    // "Tu academia" para role === 'academia' sin que validateStep necesite
    // saber de role: ese paso no tiene campos obligatorios, así que pasa
    // trivialmente igual que el resto de índices sin case explícito.
    for (let s = 0; s < STEPS.length - 1; s++) {
      const result = validateStep(s, form, { waNumber }, locale);
      if (!result.ok) {
        const msg = translateValidationError(result.errors[0].field, result.errors[0].message);
        setError(t('errors.reviewStep', { step: s + 1, message: msg }));
        setStep(s);
        return;
      }
    }
    if (!form.rulesAccepted) {
      setError(t('errors.rulesRequired'));
      return;
    }
    if (pendingRoleFlip) {
      setUpgradeModalStage('preparing');
    } else {
      setLoading(true);
    }
    setError('');
    shift();
    try {
      const supabase = createClient();
      const saveProfileAndUpgrade = async () => {
        // Voltea el rol antes que nada — si esto falla (p.ej. ya no es
        // alumno, la cuenta cambió en otra pestaña), el catch de abajo corta
        // acá y no llega a tocar el resto del perfil.
        if (pendingRoleFlip) {
          await upgradeToProfesor();
        }
        // Persist representante in user metadata for academia accounts (no DB column needed)
        if (role === 'academia' && form.representante) {
          await supabase.auth.updateUser({ data: { representante: form.representante } });
        }
        const yearsMap: Record<string, number> = { '1-2': 1, '3-5': 3, '5-10': 5, '10+': 10 };
        const expKey = form.experience ? form.experience.split(' ')[0] : '';
        await updateProfile({
          name:             form.publicName || undefined,
          bio:              form.bio || undefined,
          nationality:      form.nationality || undefined,
          ruc:              role === 'academia' && form.ruc ? form.ruc : undefined,
          whatsapp:         waNumber ? `${waCode}${waNumber.trim()}` : undefined,
          show_whatsapp:    showWhatsappPublic,
          instagram:        form.instagram ? extractSocialHandle(form.instagram, 'instagram') : undefined,
          tiktok:           form.tiktok ? extractSocialHandle(form.tiktok, 'tiktok') : undefined,
          youtube:          form.youtube ? extractSocialHandle(form.youtube, 'youtube') : undefined,
          website:          form.website ? buildWebsiteUrl(form.website) : undefined,
          style_names:      form.styles.length ? form.styles : undefined,
          years_experience: expKey ? yearsMap[expKey] : undefined,
          photo_url:        photoUrl || undefined,
          photo_position:   photoUrl ? photoPosition : undefined,
          photo_zoom:       photoUrl ? photoZoom : undefined,
          team_size:            role === 'academia' && form.teamSize ? form.teamSize : undefined,
          branch_count:         role === 'academia' && form.branchCount ? form.branchCount : undefined,
          cover_image_url:      role === 'academia' && coverUrl ? coverUrl : undefined,
          cover_image_position: role === 'academia' && coverUrl ? coverPosition : undefined,
          cover_image_zoom:     role === 'academia' && coverUrl ? coverZoom : undefined,
          primary_venue: role === 'academia' && form.address.trim() ? {
            address: form.address.trim(),
            district: form.district.trim() || undefined,
            city: form.city.trim() || undefined,
            placeId: form.placeId || undefined,
            lat: form.lat ? Number(form.lat) : undefined,
            lng: form.lng ? Number(form.lng) : undefined,
          } : undefined,
        });

        // Mark onboarding & WhatsApp as done so proxy.ts allows full navigation
        const completedMetadata = buildWhatsAppVerifiedMetadata({ onboarding_done: true });
        const { error: authError } = await supabase.auth.updateUser({ data: completedMetadata });
        if (authError) {
          const { error: retryError } = await supabase.auth.updateUser({ data: completedMetadata });
          if (retryError) {
            throw new Error(t('errors.syncSessionError'));
          }
        }

        // Academia-only: solicitud de aprobación. Se crea siempre, aunque la
        // dirección quede vacía — sin esta fila el admin nunca vería que esta
        // cuenta necesita revisión (ver docs/TASKS.md sección 8 y
        // assertAcademiaApproved en publishGuard.ts). La sede principal ya
        // quedó creada/actualizada arriba, dentro del updateProfile de encima
        // (primary_venue) — no duplicar esa lógica acá.
        if (role === 'academia') {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const { error: requestError } = await supabase.from('academia_requests').insert({
              profile_id: user.id,
              kind: 'signup',
              ruc: form.ruc || null,
            });
            // 23505 = academia_requests_one_pending_per_profile: same retry case.
            if (requestError && requestError.code !== '23505') throw requestError;
          }
        }

        trackOnboardingComplete({ role, skipped: false });
      };

      if (pendingRoleFlip) {
        // Ejecutamos en paralelo la mutación y la duración mínima para
        // garantizar que se muestren los 3 mensajes completos exactamente 1 vez,
        // incluso si la operación del backend termina antes.
        await Promise.all([
          saveProfileAndUpgrade(),
          new Promise(resolve => setTimeout(resolve, TOTAL_PREPARING_MIN_TIME_MS)),
        ]);
        setUpgradeModalStage('success');
      } else {
        await saveProfileAndUpgrade();
        router.push(redirectTarget ?? '/dashboard');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('errors.saveProfileError'));
      setLoading(false);
      setUpgradeModalStage('idle');
    }
  }

  if (initializing) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
      </div>
    );
  }

  if (whatsappOnlyMode) {
    return (
      <CompleteWhatsAppView
        role={role}
        redirectTo={redirectTarget ?? (role === 'alumno' ? '/clases' : '/dashboard')}
        initialShowWhatsapp={initialShowWhatsapp}
      />
    );
  }

  if (role === 'alumno') {
    return <AlumnoWelcome redirectTo={redirectTarget ?? '/clases'} />;
  }

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col">
      <div aria-hidden className="absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0" style={{ backgroundColor: baseColor }} />
        <div key={revealId} style={revealStyle} />
      </div>

      <div className="relative z-10 flex flex-col flex-1">
        {/* Solid white bar — the purple logo needs to stay legible regardless
            of which hue the background is currently cycled to. */}
        <header className="bg-white border-b border-neutral-200 px-6 py-4 flex items-center justify-center">
          <Image src="/logo.png" alt="Kynea" width={100} height={32} />
        </header>

        <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-xl animate-fade-in">

        {/* Progress */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-neutral-700">
              {t('onboarding.stepProgress', { current: step + 1, total: STEPS.length, name: STEPS[step] })}
            </span>
            <span className="text-xs text-neutral-400">{Math.round(((step + 1) / STEPS.length) * 100)}%</span>
          </div>
          <div className="flex gap-1.5">
            {STEPS.map((_, i) => (
              <div
                key={i}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= step ? 'bg-primary' : 'bg-neutral-200'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="bg-white rounded-[20px] border border-neutral-900 shadow-xl p-8">
          {/* Step 0: Public data */}
          {step === 0 && (
            <div className="animate-fade-in">
              <h2 className="text-xl font-black text-neutral-900 mb-2">{t('onboarding.step0.title')}</h2>
              <p className="text-sm text-neutral-600 mb-6">{t('onboarding.step0.subtitle')}</p>
              <div className="space-y-4">
                <div className="flex flex-col items-center gap-3 mb-4">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f); }}
                  />
                  {photoUrl ? (
                    <ImagePositionPicker
                      src={photoUrl}
                      value={photoPosition}
                      onChange={setPhotoPosition}
                      zoom={photoZoom}
                      onZoomChange={setPhotoZoom}
                      onRemove={() => {
                        setPhotoUrl('');
                        setPhotoPosition('50% 50%');
                        setPhotoZoom(1);
                        if (photoInputRef.current) photoInputRef.current.value = '';
                      }}
                      frameClassName="w-20 h-20 rounded-full border-2 border-dashed border-neutral-300"
                      sizes="80px"
                      compact
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={uploadingPhoto}
                      className="w-20 h-20 rounded-full overflow-hidden border-2 border-dashed border-neutral-300 hover:border-neutral-500 transition-colors relative"
                    >
                      {uploadingPhoto ? (
                        <div className="w-full h-full bg-neutral-100 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
                        </div>
                      ) : (
                        <div className="w-full h-full bg-neutral-100 flex items-center justify-center">
                          <Upload className="w-6 h-6 text-neutral-400" />
                        </div>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={uploadingPhoto}
                    className="text-xs font-semibold text-primary hover:text-primary-dark"
                  >
                    {photoUrl ? t('onboarding.step0.changePhoto') : t('onboarding.step0.uploadPhoto')}
                  </button>
                  <p className="text-[11px] text-neutral-400 text-center">{t('onboarding.step0.photoHint')}</p>
                </div>
                {[
                  { key: 'publicName', label: role === 'academia' ? t('onboarding.step0.academyName') : t('onboarding.step0.publicName'), placeholder: role === 'academia' ? t('onboarding.step0.academyNamePlaceholder') : t('onboarding.step0.publicNamePlaceholder'), required: true },
                  ...(role === 'academia' ? [{ key: 'representante', label: t('onboarding.step0.representative'), placeholder: t('onboarding.step0.representativePlaceholder') }] : []),
                  { key: 'bio', label: t('onboarding.step0.bio'), placeholder: t('onboarding.step0.bioPlaceholder'), type: 'textarea' },
                ].map(field => (
                  <div key={field.key}>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                      {field.label}
                      {field.required && <span className="text-red ml-0.5">*</span>}
                    </label>
                    {field.type === 'textarea' ? (
                      <textarea
                        rows={3}
                        placeholder={field.placeholder}
                        value={(form as Record<string, unknown>)[field.key] as string}
                        onChange={e => set(field.key as keyof typeof form, e.target.value)}
                        className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary resize-none"
                      />
                    ) : (
                      <input
                        type="text"
                        placeholder={field.placeholder}
                        value={(form as Record<string, unknown>)[field.key] as string}
                        onChange={e => set(field.key as keyof typeof form, e.target.value)}
                        className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                      />
                    )}
                  </div>
                ))}
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    {t('onboarding.step0.nationality')} <span className="text-red">*</span>
                  </label>
                  <CountrySelect
                    value={form.nationality}
                    onChange={val => {
                      set('nationality', val);
                      setError('');
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 1: Contact */}
          {step === 1 && (
            <div className="animate-fade-in">
              <h2 className="text-xl font-black text-neutral-900 mb-2">{t('onboarding.step1.title')}</h2>
              <p className="text-sm text-neutral-600 mb-6">{t('onboarding.step1.subtitle')}</p>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    {t('onboarding.step1.whatsapp')} <span className="text-red">*</span>
                  </label>
                  <div className="flex gap-2">
                    <PhoneCountrySelect
                      value={waCode}
                      onChange={setWaCode}
                    />
                    <input
                      type="tel"
                      value={waNumber}
                      onChange={e => { setWaNumber(e.target.value.replace(/\D/g, '')); setError(''); }}
                      placeholder={getPhonePlaceholder(waCode)}
                      className="flex-1 border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                  <p className="text-xs text-neutral-400 mt-1">{t('onboarding.step1.whatsappHint', { example: getPhoneExample(waCode) })}</p>
                  <div className="flex items-start gap-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl mt-2.5">
                    <Lock className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-xs text-neutral-600 leading-relaxed">
                      {t('onboarding.step1.whatsappPrivacy')}
                    </p>
                  </div>
                  <label className="flex items-center gap-2.5 cursor-pointer mt-2.5 select-none">
                    <input
                      type="checkbox"
                      checked={showWhatsappPublic}
                      onChange={e => setShowWhatsappPublic(e.target.checked)}
                      className="w-4 h-4 accent-neutral-900 shrink-0"
                    />
                    <span className="text-xs text-neutral-700">
                      {t('onboarding.step1.showWhatsappPublic')}
                    </span>
                  </label>
                </div>
                {[
                  { key: 'instagram' as const, label: t('onboarding.step1.instagram'), platform: 'instagram' as const },
                  { key: 'tiktok' as const, label: t('onboarding.step1.tiktok'), platform: 'tiktok' as const },
                  { key: 'youtube' as const, label: t('onboarding.step1.youtube'), platform: 'youtube' as const },
                  { key: 'website' as const, label: t('onboarding.step1.website'), platform: 'website' as const },
                ].map(f => (
                  <SocialHandleInput
                    key={f.key}
                    platform={f.platform}
                    label={f.label}
                    value={form[f.key]}
                    onChange={val => { set(f.key, val); setError(''); }}
                  />
                ))}
              </div>
              <p className="text-xs text-neutral-400 mt-4"><span className="text-red">*</span> {t('onboarding.step1.whatsappRequiredNote')}</p>
            </div>
          )}

          {/* Step 2: Specialty */}
          {step === 2 && (
            <div className="animate-fade-in">
              <h2 className="text-xl font-black text-neutral-900 mb-2">{t('onboarding.step2.title')}</h2>
              <p className="text-sm text-neutral-600 mb-4">
                {t('onboarding.step2.subtitle')} <span className="text-red">*</span>
              </p>
              <div className="flex flex-wrap gap-2 mb-6">
                {availableStyles.map(s => (
                  <button
                    key={s}
                    onClick={() => toggleStyle(s)}
                    className={`text-xs px-3 py-1.5 rounded-full border border-neutral-900 transition-colors active:scale-95 ${
                      form.styles.includes(s)
                        ? 'bg-primary text-white'
                        : 'text-neutral-600 hover:bg-neutral-50'
                    }`}
                  >
                    {translateStyleName({ name: s, translations: styleTranslations[s] }, locale)}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step2.experienceLabel')}</label>
                <select
                  value={form.experience}
                  onChange={e => set('experience', e.target.value)}
                  className="w-full border border-neutral-200 rounded-xl px-4 py-3 text-sm text-neutral-800 outline-none bg-white"
                >
                  <option value="">{t('onboarding.step2.selectPlaceholder')}</option>
                  {['1-2', '3-5', '5-10', '10+'].map(v => (
                    <option key={v} value={`${v} años`}>{t('onboarding.step2.yearsOption', { range: v })}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Paso "Tu academia" — solo role === 'academia', ver STEPS_ACADEMIA */}
          {role === 'academia' && step === 3 && (
            <div className="animate-fade-in">
              <h2 className="text-xl font-black text-neutral-900 mb-2">{t('onboarding.step3.title')}</h2>
              <p className="text-sm text-neutral-600 mb-6">{t('onboarding.step3.subtitle')}</p>
              <div className="space-y-4">
                {[
                  { key: 'ruc', label: t('onboarding.step3.ruc'), placeholder: '20123456789' },
                ].map(field => (
                  <div key={field.key}>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{field.label}</label>
                    <input
                      type="text"
                      placeholder={field.placeholder}
                      value={(form as Record<string, unknown>)[field.key] as string}
                      onChange={e => set(field.key as keyof typeof form, e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                ))}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step3.teamSize')}</label>
                    <select
                      value={form.teamSize}
                      onChange={e => set('teamSize', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none bg-white"
                    >
                      <option value="">{t('onboarding.step2.selectPlaceholder')}</option>
                      <option value="1-2">{t('onboarding.step3.teamSize12')}</option>
                      <option value="3-5">{t('onboarding.step3.teamSize35')}</option>
                      <option value="6+">{t('onboarding.step3.teamSize6')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step3.branchCount')}</label>
                    <select
                      value={form.branchCount}
                      onChange={e => set('branchCount', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none bg-white"
                    >
                      <option value="">{t('onboarding.step2.selectPlaceholder')}</option>
                      <option value="1">{t('onboarding.step3.branch1')}</option>
                      <option value="2-3">{t('onboarding.step3.branch23')}</option>
                      <option value="4+">{t('onboarding.step3.branch4')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step3.address')}</label>
                  <PlacesAddressField
                    value={form.address}
                    placeholder="Av. Benavides 1234"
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
                      if (selection.city) set('city', selection.city);
                      if (selection.district) set('district', selection.district);
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step3.district')}</label>
                    <input
                      type="text"
                      placeholder={t('onboarding.step3.districtPlaceholder')}
                      value={form.district}
                      onChange={e => set('district', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('onboarding.step3.city')}</label>
                    <input
                      type="text"
                      placeholder="Lima"
                      value={form.city}
                      onChange={e => set('city', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-neutral-700">{t('onboarding.step3.coverLabel')}</label>
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        disabled={uploadingCover}
                        className="text-xs font-semibold text-primary hover:text-primary-dark"
                      >
                        {uploadingCover ? t('onboarding.step3.uploading') : t('onboarding.step3.changeCover')}
                      </button>
                    )}
                  </div>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleCoverUpload(f); }}
                  />
                  {coverUrl ? (
                    <ImagePositionPicker
                      src={coverUrl}
                      value={coverPosition}
                      onChange={setCoverPosition}
                      zoom={coverZoom}
                      onZoomChange={setCoverZoom}
                      frameClassName="w-full h-32 rounded-xl border-2 border-neutral-200"
                      sizes="500px"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => coverInputRef.current?.click()}
                      disabled={uploadingCover}
                      className="relative w-full h-32 rounded-xl overflow-hidden border-2 border-dashed border-neutral-300 hover:border-neutral-500 transition-colors group"
                    >
                      <SmartImage src={DEFAULT_ACADEMIA_COVER} alt={t('onboarding.step3.coverAlt')} fill sizes="500px" className="object-cover opacity-60 group-hover:opacity-40 transition-opacity" />
                      <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/10">
                        {uploadingCover ? (
                          <Loader2 className="w-5 h-5 animate-spin text-white" />
                        ) : (
                          <span className="text-xs font-semibold text-white bg-neutral-900/70 px-3 py-1.5 rounded-full flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5" /> {t('onboarding.step3.uploadCover')}
                          </span>
                        )}
                      </div>
                    </button>
                  )}
                  <p className="text-[11px] text-neutral-400 mt-1.5">{t('onboarding.step3.coverHint')}</p>
                </div>
              </div>
            </div>
          )}

          {/* Step de confirmación — siempre el último, ver STEPS_PROFESOR/STEPS_ACADEMIA */}
          {step === STEPS.length - 1 && (
            <div className="animate-fade-in">
              <h2 className="text-xl font-black text-neutral-900 mb-2">{t('onboarding.step4.title')}</h2>
              <p className="text-sm text-neutral-600 mb-6">{t('onboarding.step4.subtitle')}</p>
              <div className="space-y-3">
                {form.publicName && (
                  <div className="flex justify-between p-3 bg-neutral-50 rounded-xl text-sm">
                    <span className="text-neutral-600">{t('onboarding.step4.summaryName')}</span>
                    <span className="font-semibold text-neutral-900">{form.publicName}</span>
                  </div>
                )}
                {form.nationality && (
                  <div className="flex justify-between p-3 bg-neutral-50 rounded-xl text-sm">
                    <span className="text-neutral-600">{t('onboarding.step4.summaryNationality')}</span>
                    <span className="font-semibold text-neutral-900">{form.nationality}</span>
                  </div>
                )}
                {form.styles.length > 0 && (
                  <div className="flex justify-between p-3 bg-neutral-50 rounded-xl text-sm">
                    <span className="text-neutral-600">{t('onboarding.step4.summaryStyles')}</span>
                    <span className="font-semibold text-neutral-900">{form.styles.map(s => translateStyleName({ name: s, translations: styleTranslations[s] }, locale)).join(', ')}</span>
                  </div>
                )}
                {waNumber && (
                  <div className="flex justify-between p-3 bg-neutral-50 rounded-xl text-sm">
                    <span className="text-neutral-600">{t('onboarding.step4.summaryWhatsapp')}</span>
                    <span className="font-semibold text-neutral-900">{waCode} {waNumber}</span>
                  </div>
                )}
                {(form.instagram || form.tiktok || form.youtube) && (
                  <div className="flex justify-between p-3 bg-neutral-50 rounded-xl text-sm">
                    <span className="text-neutral-600">{t('onboarding.step4.summarySocials')}</span>
                    <span className="font-semibold text-neutral-900">
                      {[
                        form.instagram && formatSocialHandle(form.instagram, 'instagram'),
                        form.tiktok && formatSocialHandle(form.tiktok, 'tiktok'),
                        form.youtube && formatSocialHandle(form.youtube, 'youtube'),
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                )}
              </div>
              <label className="flex items-start gap-3 cursor-pointer p-4 border-2 border-neutral-200 rounded-xl mt-4">
                <input
                  type="checkbox"
                  checked={form.rulesAccepted}
                  onChange={e => set('rulesAccepted', e.target.checked)}
                  className="mt-1 accent-neutral-900"
                />
                <span className="text-sm text-neutral-600">
                  {t('onboarding.step4.acceptRulesPrefix')}{' '}
                  <Link href="/terminos-publicacion" target="_blank" rel="noopener noreferrer" className="text-neutral-900 underline hover:text-neutral-700">
                    {t('onboarding.step4.publishingRulesLink')}
                  </Link>{' '}
                  {t('onboarding.step4.acceptRulesSuffix')}
                </span>
              </label>
              <div className="mt-4 p-4 bg-primary-bg rounded-xl">
                <p className="text-sm font-semibold text-primary-dark mb-1 flex items-center gap-1.5">
                  <PartyPopper className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  {t('onboarding.step4.almostThereTitle')}
                </p>
                <p className="text-xs text-primary-dark/80">{t('onboarding.step4.almostThereDesc')}</p>
              </div>
            </div>
          )}

          {/* Navigation */}
          {error && (
            <p className="mt-6 text-xs text-red font-medium bg-red-bg border border-red rounded-xl px-4 py-3 animate-fade-in">{error}</p>
          )}
          <div className="flex gap-3 mt-4">
            {step > 0 && (
              <button
                onClick={back}
                className="flex items-center gap-2 px-5 py-3 border border-neutral-900 rounded-btn text-sm font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors active:scale-[0.97]"
              >
                <ChevronLeft className="w-4 h-4" /> {t('onboarding.nav.back')}
              </button>
            )}
            <button
              onClick={step === STEPS.length - 1 ? handleFinish : handleNext}
              disabled={loading}
              className="btn-dark flex-1"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? t('onboarding.nav.saving') : step === STEPS.length - 1 ? t('onboarding.nav.saveAndEnter') : t('onboarding.nav.continue')}
              {!loading && <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
        </div>
        </div>
      </div>
      {upgradeModalStage !== 'idle' && (
        <ProfesorUpgradeModal
          stage={upgradeModalStage}
          name={form.publicName}
          onGoToDashboard={() => router.push(redirectTarget ?? '/dashboard')}
        />
      )}
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <div className="w-5 h-5 border-2 border-neutral-300 border-t-neutral-900 rounded-full animate-spin" />
      </div>
    }>
      <OnboardingContent />
    </Suspense>
  );
}
