'use client';
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Loader2, Upload, Building2 } from 'lucide-react';
import { requestAcademiaConversion } from '@/lib/profiles/actions';
import { uploadProfileImage } from '@/lib/profiles/imageActions';
import ImagePositionPicker from '@/components/ImagePositionPicker';
import SmartImage from '@/components/SmartImage';
import PlacesAddressField from '@/components/PlacesAddressField';
import { DEFAULT_ACADEMIA_COVER } from '@/lib/utils';
import { compressImage } from '@/lib/images/compressImage';
import { startRouteProgress } from '@/lib/navigation/progress';

// Pantalla propia (no un wizard inline en /dashboard) — la card de ahí es
// muy ancha para un formulario paso a paso; ver AcademiaConversionCard.tsx.
export default function ConvertirAcademiaClient({
  initialName,
  initialPhotoUrl,
  initialPhotoPosition,
  initialPhotoZoom,
}: {
  initialName: string;
  initialPhotoUrl: string;
  initialPhotoPosition: string;
  initialPhotoZoom: number;
}) {
  const router = useRouter();
  const t = useTranslations('auth.convertAcademy');
  const STEPS = [t('step1Title'), t('step2Title')];
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    name: initialName,
    ruc: '',
    teamSize: '',
    branchCount: '',
    address: '',
    placeId: '',
    lat: '',
    lng: '',
    district: '',
    city: 'Lima',
  });
  const set = (key: keyof typeof form, val: string) => setForm(f => ({ ...f, [key]: val }));

  const [photoUrl, setPhotoUrl] = useState(initialPhotoUrl);
  const [photoPosition, setPhotoPosition] = useState(initialPhotoPosition);
  const [photoZoom, setPhotoZoom] = useState(initialPhotoZoom);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [coverUrl, setCoverUrl] = useState('');
  const [coverPosition, setCoverPosition] = useState('50% 50%');
  const [coverZoom, setCoverZoom] = useState(1);
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  async function uploadTo(file: File, suffix: 'photo' | 'cover', onDone: (url: string) => void, setLoading: (v: boolean) => void) {
    setError('');
    setLoading(true);
    try {
      const fileToUpload = await compressImage(file);
      const formData = new FormData();
      formData.set('file', fileToUpload);
      const { url } = await uploadProfileImage(formData, suffix);
      onDone(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('imageUploadError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError('');
    try {
      await requestAcademiaConversion({
        name: form.name.trim() || undefined,
        ruc: form.ruc.trim() || undefined,
        teamSize: form.teamSize || undefined,
        branchCount: form.branchCount || undefined,
        address: form.address.trim() || undefined,
        placeId: form.placeId || undefined,
        lat: form.lat ? Number(form.lat) : undefined,
        lng: form.lng ? Number(form.lng) : undefined,
        district: form.district.trim() || undefined,
        city: form.city.trim() || undefined,
        photoUrl: photoUrl !== initialPhotoUrl ? photoUrl : undefined,
        photoPosition: photoUrl !== initialPhotoUrl ? photoPosition : undefined,
        photoZoom: photoUrl !== initialPhotoUrl ? photoZoom : undefined,
        coverImageUrl: coverUrl || undefined,
        coverImagePosition: coverUrl ? coverPosition : undefined,
        coverImageZoom: coverUrl ? coverZoom : undefined,
      });
      startRouteProgress();
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('submitError'));
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col">
      <header className="bg-white border-b border-neutral-200 px-6 py-4 flex items-center justify-center relative">
        <Image src="/logo.png" alt="Kynea" width={100} height={32} />
        <Link href="/dashboard" className="absolute left-6 top-1/2 -translate-y-1/2 text-sm text-neutral-600 hover:text-neutral-800 flex items-center gap-1">
          <ChevronLeft className="w-4 h-4" /> {t('backToDashboard')}
        </Link>
      </header>

      <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl">
          <div className="flex items-center gap-2 mb-6">
            <div className="w-9 h-9 bg-pink-50 rounded-lg flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-pink-600" />
            </div>
            <div>
              <h1 className="text-xl font-black text-neutral-900">{t('title')}</h1>
              <p className="text-sm text-neutral-600">{t('subtitle')}</p>
            </div>
          </div>

          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-neutral-700">
                {t('stepProgress', { current: step + 1, total: STEPS.length, label: STEPS[step] })}
              </span>
              <span className="text-xs text-neutral-400">{Math.round(((step + 1) / STEPS.length) * 100)}%</span>
            </div>
            <div className="flex gap-1.5">
              {STEPS.map((_, i) => (
                <div key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-primary' : 'bg-neutral-200'}`} />
              ))}
            </div>
          </div>

          <div className="bg-white rounded-[20px] border border-neutral-900 shadow-xl p-8">
            {error && (
              <p className="mb-4 text-xs text-red font-medium bg-red-bg border border-red rounded-xl px-4 py-3 animate-fade-in">{error}</p>
            )}

            {step === 0 && (
              <div className="animate-fade-in space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('nameLabel')}</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={e => set('name', e.target.value)}
                    className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('rucLabel')}</label>
                  <input
                    type="text"
                    value={form.ruc}
                    onChange={e => set('ruc', e.target.value)}
                    placeholder="20123456789"
                    className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('teamSizeLabel')}</label>
                    <select
                      value={form.teamSize}
                      onChange={e => set('teamSize', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none bg-white"
                    >
                      <option value="">{t('selectPlaceholder')}</option>
                      <option value="1-2">{t('teamSize1_2')}</option>
                      <option value="3-5">{t('teamSize3_5')}</option>
                      <option value="6+">{t('teamSize6Plus')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('branchCountLabel')}</label>
                    <select
                      value={form.branchCount}
                      onChange={e => set('branchCount', e.target.value)}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none bg-white"
                    >
                      <option value="">{t('selectPlaceholder')}</option>
                      <option value="1">{t('branch1')}</option>
                      <option value="2-3">{t('branch2_3')}</option>
                      <option value="4+">{t('branch4Plus')}</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="animate-fade-in space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('addressLabel')}</label>
                  <PlacesAddressField
                    value={form.address}
                    placeholder={t('addressPlaceholder')}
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
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('districtLabel')}</label>
                    <input
                      type="text"
                      value={form.district}
                      onChange={e => set('district', e.target.value)}
                      placeholder={t('districtPlaceholder')}
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('cityLabel')}</label>
                    <input
                      type="text"
                      value={form.city}
                      onChange={e => set('city', e.target.value)}
                      placeholder="Lima"
                      className="w-full border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('logoLabel')}</label>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) uploadTo(f, 'photo', url => { setPhotoUrl(url); setPhotoPosition('50% 50%'); setPhotoZoom(1); }, setUploadingPhoto); }}
                  />
                  <div className="flex items-center gap-3">
                    <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-neutral-200 bg-neutral-100 shrink-0 flex items-center justify-center">
                      {photoUrl
                        ? <SmartImage src={photoUrl} alt={t('logoLabel')} fill sizes="56px" className="object-cover" style={{ objectPosition: photoPosition, transform: `scale(${photoZoom})` }} />
                        : <span className="text-lg font-black text-neutral-400">{form.name.charAt(0) || '?'}</span>
                      }
                    </div>
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={uploadingPhoto}
                      className="text-xs font-semibold text-primary hover:text-primary-dark"
                    >
                      {uploadingPhoto ? t('uploading') : photoUrl ? t('changeLogo') : t('uploadLogo')}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-neutral-700">{t('coverLabel')}</label>
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        disabled={uploadingCover}
                        className="text-xs font-semibold text-primary hover:text-primary-dark"
                      >
                        {uploadingCover ? t('uploading') : t('changeCover')}
                      </button>
                    )}
                  </div>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) uploadTo(f, 'cover', url => { setCoverUrl(url); setCoverPosition('50% 50%'); setCoverZoom(1); }, setUploadingCover); }}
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
                      <SmartImage src={DEFAULT_ACADEMIA_COVER} alt={t('sampleCoverAlt')} fill sizes="500px" className="object-cover opacity-60 group-hover:opacity-40 transition-opacity" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                        {uploadingCover ? (
                          <Loader2 className="w-5 h-5 animate-spin text-white" />
                        ) : (
                          <span className="text-xs font-semibold text-white bg-neutral-900/70 px-3 py-1.5 rounded-full flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5" /> {t('uploadCover')}
                          </span>
                        )}
                      </div>
                    </button>
                  )}
                  <p className="text-[11px] text-neutral-400 mt-1.5">{t('sampleCoverHint')}</p>
                </div>
              </div>
            )}

            <div className="flex gap-3 mt-6">
              {step > 0 && (
                <button
                  onClick={() => setStep(s => s - 1)}
                  className="flex items-center gap-2 px-5 py-3 border border-neutral-900 rounded-btn text-sm font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors active:scale-[0.97]"
                >
                  <ChevronLeft className="w-4 h-4" /> {t('back')}
                </button>
              )}
              <button
                onClick={step === STEPS.length - 1 ? handleSubmit : () => setStep(s => s + 1)}
                disabled={submitting}
                className={`btn-dark flex-1 ${submitting ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? t('submitting') : step === STEPS.length - 1 ? t('submit') : t('continue')}
                {!submitting && <ChevronRight className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
