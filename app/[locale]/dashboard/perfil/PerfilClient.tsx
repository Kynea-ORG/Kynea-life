'use client';
import { useState, useTransition, useRef, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Save, Upload, Loader2, LogOut, X, Building2, Lock } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { updateProfile } from '@/lib/profiles/actions';
import { uploadProfileImage } from '@/lib/profiles/imageActions';
import { createClient } from '@/lib/supabase/client';
import ImagePositionPicker from '@/components/ImagePositionPicker';
import SmartImage from '@/components/SmartImage';
import CountrySelect from '@/components/CountrySelect';
import PhoneCountrySelect from '@/components/PhoneCountrySelect';
import { parsePhonePrefix, getPhonePlaceholder, getPhoneExample } from '@/lib/countries';
import { validateOnboardingWhatsApp } from '@/lib/onboarding/validation';
import { getImageDimensions, MIN_IMAGE_DIMENSION } from '@/lib/imageDimensions';
import { compressImage } from '@/lib/images/compressImage';
import { DEFAULT_ACADEMIA_COVER, extractSocialHandle, buildWebsiteUrl } from '@/lib/utils';
import ErrorBanner from '@/components/ErrorBanner';
import SocialHandleInput from '@/components/SocialHandleInput';
import { startRouteProgress } from '@/lib/navigation/progress';
import { translateStyleName } from '@/lib/i18n/catalog';
import type { DbDanceStyle, StyleTranslations } from '@/lib/types';

// Extracts the storage object path from a public Supabase Storage URL
// (".../object/public/class-images/<path>" -> "<path>") so a replaced or
// removed photo's old file can be cleaned up instead of left orphaned.
function storagePathFromUrl(url: string): string | null {
  const marker = '/object/public/class-images/';
  const idx = url.indexOf(marker);
  return idx === -1 ? null : url.slice(idx + marker.length);
}


interface ProfileStyleRow {
  style_id: number;
  dance_styles: { name: string; translations?: StyleTranslations | null } | null;
}

interface Profile {
  name: string | null;
  bio: string | null;
  nationality: string | null;
  years_experience: number | null;
  ruc: string | null;
  whatsapp: string | null;
  instagram: string | null;
  tiktok: string | null;
  youtube: string | null;
  website: string | null;
  photo_url: string | null;
  photo_position: string | null;
  photo_zoom: number | null;
  team_size: string | null;
  branch_count: string | null;
  cover_image_url: string | null;
  cover_image_position: string | null;
  cover_image_zoom: number | null;
  profile_styles: ProfileStyleRow[] | null;
}

interface PrimaryVenue {
  address: string | null;
  district: string | null;
  city: string | null;
}

type Role = 'alumno' | 'profesor' | 'academia';

export default function PerfilClient({
  role,
  profile,
  primaryVenue,
  danceStyles,
}: {
  role: Role;
  profile: Profile;
  primaryVenue: PrimaryVenue | null;
  danceStyles: Pick<DbDanceStyle, 'name' | 'translations'>[];
}) {
  const locale = useLocale();
  const t = useTranslations('dashboard.perfil');
  const tSidebar = useTranslations('dashboard.sidebar');
  const isTeacher = role !== 'alumno';
  const isAcademia = role === 'academia';
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const photoInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const waInputRef = useRef<HTMLInputElement>(null);
  const instagramInputRef = useRef<HTMLInputElement>(null);
  // Deep-link landing target from the contact-gating CTA (?missing=whatsapp,instagram#contacto).
  const [highlightField, setHighlightField] = useState<'whatsapp' | 'instagram' | null>(null);

  // Photo
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(profile.photo_url ?? '');
  const [photoPosition, setPhotoPosition] = useState(profile.photo_position ?? '50% 50%');
  const [photoZoom, setPhotoZoom] = useState(profile.photo_zoom ?? 1);

  // Cover (Academia)
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverUrl, setCoverUrl] = useState(profile.cover_image_url ?? '');
  const [coverPosition, setCoverPosition] = useState(profile.cover_image_position ?? '50% 50%');
  const [coverZoom, setCoverZoom] = useState(profile.cover_image_zoom ?? 1);

  // Basic Info
  const [name, setName] = useState(profile.name ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [nationality, setNationality] = useState(profile.nationality ?? '');
  const [years, setYears] = useState(String(profile.years_experience ?? ''));
  const [styles, setStyles] = useState<string[]>(
    (profile.profile_styles ?? []).map(ps => ps.dance_styles?.name ?? '').filter(Boolean)
  );

  // Corporate Info (Academia)
  const [ruc, setRuc] = useState(profile.ruc ?? '');
  const [teamSize, setTeamSize] = useState(profile.team_size ?? '');
  const [branchCount, setBranchCount] = useState(profile.branch_count ?? '');
  const [address, setAddress] = useState(primaryVenue?.address ?? '');
  const [district, setDistrict] = useState(primaryVenue?.district ?? '');
  const [city, setCity] = useState(primaryVenue?.city ?? 'Lima');

  const parsed = parsePhonePrefix(profile.whatsapp ?? '');
  const [waCode, setWaCode] = useState(parsed.code);
  const [waNumber, setWaNumber] = useState(parsed.number);
  const [instagram, setInstagram] = useState(profile.instagram ?? '');
  const [tiktok, setTiktok] = useState(profile.tiktok ?? '');
  const [youtube, setYoutube] = useState(profile.youtube ?? '');
  const [website, setWebsite] = useState(profile.website ?? '');

  const toggleStyle = (s: string) => {
    setStyles(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  };

  const handlePhotoUpload = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) { setError(t('errors.photoTooLarge')); return; }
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
      const previousPath = storagePathFromUrl(photoUrl);
      const formData = new FormData();
      formData.set('file', fileToUpload);
      const { url } = await uploadProfileImage(formData, 'photo');
      setPhotoUrl(url);
      setPhotoPosition('50% 50%');
      setPhotoZoom(1);
      await updateProfile({ photo_url: url, photo_position: '50% 50%', photo_zoom: 1 });
      if (previousPath) createClient().storage.from('class-images').remove([previousPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.uploadPhotoError'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePhotoPositionDragEnd = (position: string) => {
    updateProfile({ photo_position: position }).catch(err => {
      setError(err instanceof Error ? err.message : t('errors.savePhotoPositionError'));
    });
  };

  const handlePhotoZoomDragEnd = (zoom: number) => {
    updateProfile({ photo_zoom: zoom }).catch(err => {
      setError(err instanceof Error ? err.message : t('errors.savePhotoZoomError'));
    });
  };

  const handleRemovePhoto = async () => {
    const previousPath = storagePathFromUrl(photoUrl);
    setPhotoUrl('');
    setPhotoPosition('50% 50%');
    setPhotoZoom(1);
    if (photoInputRef.current) photoInputRef.current.value = '';
    try {
      await updateProfile({ photo_url: '', photo_position: '50% 50%', photo_zoom: 1 });
      if (previousPath) createClient().storage.from('class-images').remove([previousPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.removePhotoError'));
    }
  };

  const handleCoverUpload = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) { setError(t('errors.coverTooLarge')); return; }
    setUploadingCover(true);
    try {
      const fileToUpload = await compressImage(file);
      const previousPath = storagePathFromUrl(coverUrl);
      const formData = new FormData();
      formData.set('file', fileToUpload);
      const { url } = await uploadProfileImage(formData, 'cover');
      setCoverUrl(url);
      setCoverPosition('50% 50%');
      setCoverZoom(1);
      await updateProfile({ cover_image_url: url, cover_image_position: '50% 50%', cover_image_zoom: 1 });
      if (previousPath) createClient().storage.from('class-images').remove([previousPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.uploadCoverError'));
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverPositionDragEnd = (position: string) => {
    updateProfile({ cover_image_position: position }).catch(err => {
      setError(err instanceof Error ? err.message : t('errors.saveCoverPositionError'));
    });
  };

  const handleCoverZoomDragEnd = (zoom: number) => {
    updateProfile({ cover_image_zoom: zoom }).catch(err => {
      setError(err instanceof Error ? err.message : t('errors.saveCoverZoomError'));
    });
  };

  const handleRemoveCover = async () => {
    const previousPath = storagePathFromUrl(coverUrl);
    setCoverUrl('');
    setCoverPosition('50% 50%');
    setCoverZoom(1);
    if (coverInputRef.current) coverInputRef.current.value = '';
    try {
      await updateProfile({ cover_image_url: '', cover_image_position: '50% 50%', cover_image_zoom: 1 });
      if (previousPath) createClient().storage.from('class-images').remove([previousPath]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.removeCoverError'));
    }
  };

  // Land on the missing contact field(s) when arriving via the publish
  // contact-gating deep link (?missing=whatsapp,instagram#contacto).
  useEffect(() => {
    const missing = searchParams.get('missing');
    if (!missing) return;
    const fields = missing.split(',').filter((f): f is 'whatsapp' | 'instagram' => f === 'whatsapp' || f === 'instagram');
    const first = fields[0];
    const target = first === 'whatsapp' ? waInputRef.current : first === 'instagram' ? instagramInputRef.current : null;
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.focus();
    setHighlightField(first);
    const timer = setTimeout(() => setHighlightField(null), 2500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    setLoggingOut(true);
    startRouteProgress();
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/');
    router.refresh();
  };

  const handleSave = () => {
    setError('');
    setSaved(false);
    const cleanDigits = waNumber.trim();
    const waValidation = validateOnboardingWhatsApp(cleanDigits, locale);
    if (!waValidation.ok) {
      setError(waValidation.errors[0].message);
      return;
    }
    const whatsappFull = `${waCode}${cleanDigits}`;
    const cleanIg = extractSocialHandle(instagram, 'instagram');
    const cleanTt = extractSocialHandle(tiktok, 'tiktok');
    const cleanYt = extractSocialHandle(youtube, 'youtube');
    const cleanWeb = buildWebsiteUrl(website);
    startTransition(async () => {
      try {
        await updateProfile({
          name,
          bio,
          nationality,
          years_experience: years ? parseInt(years) : undefined,
          ruc: isAcademia ? (ruc || '') : undefined,
          team_size: isAcademia ? (teamSize || '') : undefined,
          branch_count: isAcademia ? (branchCount || '') : undefined,
          whatsapp: whatsappFull,
          instagram: cleanIg,
          tiktok: cleanTt,
          youtube: cleanYt,
          website: cleanWeb,
          style_names: styles,
          primary_venue: isAcademia ? {
            address: address.trim(),
            district: district.trim() || undefined,
            city: city.trim() || undefined,
          } : undefined,
        });
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t('errors.saveError'));
      }
    });
  };

  return (
    <div className="p-6 lg:p-8 max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">
          {t('subtitle')}
        </p>
      </div>

      <div className="space-y-6">
        {/* Photo / Logo */}
        <div className="bg-white card-dash p-6">
          <h2 className="text-lg font-bold text-neutral-900">{isAcademia ? t('photo.titleAcademia') : isTeacher ? t('photo.titleTeacher') : t('photo.titleStudent')}</h2>
          {isTeacher && (
            <p className="text-xs text-neutral-600 mt-0.5 mb-4">{t('photo.publicHint')}</p>
          )}
          <div className={`flex flex-col sm:flex-row items-start gap-6 ${isTeacher ? '' : 'mt-4'}`}>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f); }}
            />
            <div className="w-32 shrink-0">
              {photoUrl ? (
                <ImagePositionPicker
                  src={photoUrl}
                  value={photoPosition}
                  onChange={setPhotoPosition}
                  onDragEnd={handlePhotoPositionDragEnd}
                  zoom={photoZoom}
                  onZoomChange={setPhotoZoom}
                  onZoomDragEnd={handlePhotoZoomDragEnd}
                  onRemove={handleRemovePhoto}
                  frameClassName="w-32 h-32 rounded-xl border border-neutral-200"
                  sizes="128px"
                  compact
                />
              ) : (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={uploadingPhoto}
                  className="w-32 h-32 rounded-xl border-2 border-dashed border-neutral-300 hover:border-neutral-500 transition-colors flex items-center justify-center bg-neutral-50 disabled:opacity-50"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="w-6 h-6 text-neutral-400 animate-spin" />
                  ) : name ? (
                    <span className="text-3xl font-bold text-neutral-400">{name.charAt(0).toUpperCase()}</span>
                  ) : (
                    <Upload className="w-6 h-6 text-neutral-400" />
                  )}
                </button>
              )}
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                disabled={uploadingPhoto}
                className="btn-outline btn-sm"
              >
                {uploadingPhoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {uploadingPhoto ? t('photo.uploading') : photoUrl ? (isAcademia ? t('photo.changeLogo') : t('photo.changePhoto')) : (isAcademia ? t('photo.uploadLogo') : t('photo.uploadPhoto'))}
              </button>
              <p className="text-xs text-neutral-400 mt-2">{t('photo.formatHint')}</p>
            </div>
          </div>
        </div>

        {/* Cover Photo (Academia only) */}
        {isAcademia && (
          <div className="bg-white card-dash p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-neutral-900">{t('cover.title')}</h2>
                <p className="text-xs text-neutral-600 mt-0.5">{t('cover.subtitle')}</p>
              </div>
              {coverUrl && (
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingCover}
                  className="text-xs font-semibold text-primary hover:text-primary-dark"
                >
                  {uploadingCover ? t('cover.uploading') : t('cover.change')}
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
              <div className="relative">
                <ImagePositionPicker
                  src={coverUrl}
                  value={coverPosition}
                  onChange={setCoverPosition}
                  onDragEnd={handleCoverPositionDragEnd}
                  zoom={coverZoom}
                  onZoomChange={setCoverZoom}
                  onZoomDragEnd={handleCoverZoomDragEnd}
                  frameClassName="w-full h-40 rounded-xl border border-neutral-200"
                  sizes="600px"
                />
                <button
                  type="button"
                  onClick={handleRemoveCover}
                  className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white rounded-full p-1.5 transition-colors active:scale-90 z-10"
                  aria-label={t('cover.removeAria')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingCover}
                  className="relative w-full h-40 rounded-xl overflow-hidden border-2 border-dashed border-neutral-300 hover:border-neutral-500 transition-colors group"
                >
                  <SmartImage src={DEFAULT_ACADEMIA_COVER} alt={t('cover.defaultAlt')} fill sizes="600px" className="object-cover opacity-60 group-hover:opacity-40 transition-opacity" />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                    {uploadingCover ? (
                      <Loader2 className="w-6 h-6 animate-spin text-white" />
                    ) : (
                      <span className="text-xs font-semibold text-white bg-neutral-900/70 px-3.5 py-2 rounded-full flex items-center gap-1.5">
                        <Upload className="w-4 h-4" /> {t('cover.upload')}
                      </span>
                    )}
                  </div>
                </button>
                <p className="text-xs text-neutral-400 mt-2">{t('cover.formatHint')}</p>
              </div>
            )}
          </div>
        )}

        {/* Corporate details (Academia only) */}
        {isAcademia && (
          <div className="bg-white card-dash p-6 space-y-4">
            <div className="flex items-center gap-2 mb-1">
              <Building2 className="w-5 h-5 text-pink-600" />
              <h2 className="text-lg font-bold text-neutral-900">{t('corporate.title')}</h2>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.rucLabel')}</label>
              <input
                type="text"
                value={ruc}
                onChange={e => setRuc(e.target.value)}
                placeholder="20123456789"
                className="input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.teamSizeLabel')}</label>
                <select
                  value={teamSize}
                  onChange={e => setTeamSize(e.target.value)}
                  className="input appearance-none cursor-pointer bg-white"
                >
                  <option value="">{t('corporate.selectPlaceholder')}</option>
                  <option value="1-2">{t('corporate.team12')}</option>
                  <option value="3-5">{t('corporate.team35')}</option>
                  <option value="6+">{t('corporate.team6plus')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.branchCountLabel')}</label>
                <select
                  value={branchCount}
                  onChange={e => setBranchCount(e.target.value)}
                  className="input appearance-none cursor-pointer bg-white"
                >
                  <option value="">{t('corporate.selectPlaceholder')}</option>
                  <option value="1">{t('corporate.branch1')}</option>
                  <option value="2-3">{t('corporate.branch23')}</option>
                  <option value="4+">{t('corporate.branch4plus')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.addressLabel')}</label>
              <input
                type="text"
                value={address}
                onChange={e => setAddress(e.target.value)}
                placeholder={t('corporate.addressPlaceholder')}
                className="input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.districtLabel')}</label>
                <input
                  type="text"
                  value={district}
                  onChange={e => setDistrict(e.target.value)}
                  placeholder={t('corporate.districtPlaceholder')}
                  className="input"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('corporate.cityLabel')}</label>
                <input
                  type="text"
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  placeholder={t('corporate.cityPlaceholder')}
                  className="input"
                />
              </div>
            </div>
          </div>
        )}

        {/* Basic info */}
        <div className="bg-white card-dash p-6 space-y-4">
          <h2 className="text-lg font-bold text-neutral-900">{t('basic.title')}</h2>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
              {isAcademia ? t('basic.nameAcademia') : t('basic.namePublic')}
            </label>
            <input type="text" value={name} onChange={e => setName(e.target.value)}
              className="input" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('basic.bioLabel')}</label>
            <textarea rows={3} value={bio} onChange={e => setBio(e.target.value)}
              className="input resize-none" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('basic.nationalityLabel')}</label>
            <CountrySelect
              value={nationality}
              onChange={setNationality}
            />
          </div>
          {isTeacher && !isAcademia && (
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('basic.yearsLabel')}</label>
              <input type="number" min="0" value={years} onChange={e => setYears(e.target.value)}
                className="input" />
            </div>
          )}
        </div>

        {/* Styles */}
        {isTeacher && (
          <div className="bg-white card-dash p-6">
            <h2 className="text-lg font-bold text-neutral-900 mb-4">{isAcademia ? t('styles.titleAcademia') : t('styles.titleTeacher')}</h2>
            <div className="flex flex-wrap gap-2">
              {danceStyles.map(s => (
                <button key={s.name} type="button" onClick={() => toggleStyle(s.name)}
                  className={styles.includes(s.name) ? 'tag-active' : 'tag'}>
                  {translateStyleName(s, locale)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Contact & social */}
        <div id="contacto" className="bg-white card-dash p-6 space-y-4">
          <h2 className="text-lg font-bold text-neutral-900">{t('contact.title')}</h2>
          {isTeacher && (
            <p className="text-xs text-neutral-400"><span className="text-red">*</span> {t('contact.requiredNote')}</p>
          )}

          <div>
            <label htmlFor="field-whatsapp" className="block text-xs font-semibold text-neutral-700 mb-1.5">
              {t('contact.whatsappLabel')} <span className="text-red">*</span>
            </label>
            <div className="flex gap-2">
              <PhoneCountrySelect
                value={waCode}
                onChange={setWaCode}
              />
              <input
                ref={waInputRef}
                id="field-whatsapp"
                type="tel"
                inputMode="numeric"
                value={waNumber}
                onChange={e => { setWaNumber(e.target.value.replace(/\D/g, '')); setError(''); }}
                placeholder={getPhonePlaceholder(waCode)}
                className={`input flex-1 ${
                  highlightField === 'whatsapp' ? '!border-amber ring-2 ring-amber/40' : ''
                }`}
              />
            </div>
            <p className="text-xs text-neutral-400 mt-1">{t('contact.whatsappHint', { example: getPhoneExample(waCode) })}</p>
            {!isTeacher && (
              <div className="flex items-start gap-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl mt-2.5">
                <Lock className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-neutral-600 leading-relaxed">
                  {t('contact.whatsappPrivacyStudent')}
                </p>
              </div>
            )}
          </div>

          {isTeacher && (
            <>
              <SocialHandleInput
                platform="instagram"
                label="Instagram"
                required
                id="field-instagram"
                inputRef={instagramInputRef}
                value={instagram}
                onChange={setInstagram}
                highlighted={highlightField === 'instagram'}
              />

              <SocialHandleInput
                platform="tiktok"
                label="TikTok"
                value={tiktok}
                onChange={setTiktok}
              />

              <SocialHandleInput
                platform="youtube"
                label="YouTube"
                value={youtube}
                onChange={setYoutube}
              />

              <SocialHandleInput
                platform="website"
                label={t('contact.websiteLabel')}
                value={website}
                onChange={setWebsite}
              />
            </>
          )}
        </div>

        {error && <ErrorBanner>{error}</ErrorBanner>}

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <button
            onClick={handleSave}
            disabled={isPending}
            className={`btn-primary ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
          >
            {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saved ? t('saved') : isPending ? t('saving') : t('save')}
          </button>

          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className={`flex items-center gap-2 text-sm font-medium text-neutral-600 hover:text-red hover:bg-red-bg px-4 py-3 rounded-btn border border-neutral-200 transition-[background-color,color,transform] active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none ${loggingOut ? 'cursor-wait' : ''}`}
          >
            {loggingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
            {loggingOut ? tSidebar('loggingOut') : tSidebar('logout')}
          </button>
        </div>
      </div>
    </div>
  );
}
