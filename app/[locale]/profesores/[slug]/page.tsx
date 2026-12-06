import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { fetchTeacherClasses } from '@/lib/classes/queries';
import { isClassActive } from '@/lib/classes/helpers';
import { fetchTeacherBySlug } from '@/lib/profiles/queries';
import { SITE_URL } from '@/lib/constants';
import { truncateForMeta, buildInstagramUrl, buildTikTokUrl, buildYouTubeUrl, safeJsonLd } from '@/lib/utils';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { localizePath } from '@/lib/i18n/paths';
import ProfesorDetailClient from './ProfesorDetailClient';

const PROFILE_CLIENT_NAMESPACES = ['common', 'header', 'booking'] as const;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const teacher = await fetchTeacherBySlug(slug);
  if (!teacher || (teacher.type === 'academia' && !teacher.academiaApprovedAt)) return { title: 'Perfil no encontrado — Kynea' };

  if (teacher.type === 'academia') {
    return {
      title: `${teacher.name} — Academia de danza en Kynea`,
      alternates: { canonical: `${SITE_URL}/academias/${slug}` },
    };
  }

  const title = `${teacher.name} — Profesor de danza en Kynea`;
  const description = teacher.bio
    ? truncateForMeta(teacher.bio)
    : `Conoce a ${teacher.name}${teacher.styles.length ? `, especialista en ${teacher.styles.join(', ')}` : ''} en Kynea.`;
  const image = teacher.photo;
  const canonical = `${SITE_URL}/profesores/${slug}`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'profile',
      ...(image && { images: [{ url: image.startsWith('http') ? image : `${SITE_URL}${image}` }] }),
    },
  };
}

export default async function ProfesorPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const teacher = await fetchTeacherBySlug(slug);
  if (!teacher) notFound();

  if (teacher.type === 'academia') {
    permanentRedirect(localizePath(`/academias/${slug}`, locale));
  }

  const [allClasses, allMessages] = await Promise.all([
    fetchTeacherClasses(teacher.id),
    getMessages(),
  ]);
  const classes = allClasses.filter(c => isClassActive(c));
  const catalogStyles = (allMessages.catalog as Record<string, unknown> | undefined)?.styles;
  const profileMessages = {
    ...pickNamespaces(allMessages, PROFILE_CLIENT_NAMESPACES),
    ...(catalogStyles ? { catalog: { styles: catalogStyles } } : {}),
  };

  const profileUrl = `${SITE_URL}/profesores/${slug}`;
  const sameAs = [
    teacher.instagram && buildInstagramUrl(teacher.instagram),
    teacher.tiktok && buildTikTokUrl(teacher.tiktok),
    teacher.youtube && buildYouTubeUrl(teacher.youtube),
    teacher.website,
  ].filter((url): url is string => Boolean(url));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: teacher.name,
    url: profileUrl,
    ...(teacher.photo && { image: teacher.photo }),
    ...(teacher.bio && { description: teacher.bio }),
    ...(sameAs.length > 0 && { sameAs }),
  };

  return (
    <NextIntlClientProvider locale={locale} messages={profileMessages}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <ProfesorDetailClient teacher={teacher} classes={classes} />
    </NextIntlClientProvider>
  );
}
