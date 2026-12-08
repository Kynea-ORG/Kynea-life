'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { X, AlertTriangle } from 'lucide-react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { useDelayedUnmount } from '@/lib/hooks/useDelayedUnmount';

const KNOWN_NOTICES = ['cuenta_existente'] as const;
type NoticeKey = (typeof KNOWN_NOTICES)[number];

function isNoticeKey(key: string | null): key is NoticeKey {
  return key !== null && (KNOWN_NOTICES as readonly string[]).includes(key);
}

export default function NoticeBar() {
  const t = useTranslations('dashboard.noticeBar');
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [noticeKey] = useState<NoticeKey | null>(() => {
    const key = searchParams.get('notice');
    return isNoticeKey(key) ? key : null;
  });
  const [isOpen, setIsOpen] = useState(noticeKey !== null);
  const shouldRender = useDelayedUnmount(isOpen, 200);

  useEffect(() => {
    const key = searchParams.get('notice');
    if (isNoticeKey(key)) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('notice');
      const clean = params.size > 0 ? `${pathname}?${params}` : pathname;
      router.replace(clean);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClose = () => setIsOpen(false);

  if (!shouldRender || !noticeKey) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div
        className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ease-out starting:opacity-0 ${isOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={handleClose}
      />
      <div className={`relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 transition-[opacity,transform] duration-200 ease-out starting:opacity-0 starting:scale-95 ${isOpen ? 'opacity-100 scale-100' : 'opacity-0 scale-95'}`}>
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-700 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-amber-bg mb-4">
          <AlertTriangle className="w-6 h-6 text-amber-text" />
        </div>
        <h3 className="text-[17px] font-black text-neutral-900 mb-2">{t(`${noticeKey}.title`)}</h3>
        <p className="text-[14px] text-neutral-600 leading-relaxed mb-5">{t(`${noticeKey}.body`)}</p>
        <button
          onClick={handleClose}
          className="w-full bg-neutral-900 hover:bg-neutral-700 text-white font-bold py-3 rounded-xl text-sm transition-colors"
        >
          {t('understood')}
        </button>
      </div>
    </div>
  );
}
