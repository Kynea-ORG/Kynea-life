import { headers } from 'next/headers';
import { after } from 'next/server';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { fetchPublishedClasses } from '@/lib/classes/queries';
import { selectHomeRecommendedClasses } from '@/lib/classes/homeRecommendations';
import {
  pickHomeClientMessages,
  slimHomeClass,
  slimHomeDanceStyle,
  slimHomeProfile,
} from '@/lib/classes/homePayload';
import { fetchFeaturedProfiles } from '@/lib/profiles/queries';
import { fetchDanceStyles } from '@/lib/catalog/queries';
import { fetchHomeStats } from '@/lib/stats/queries';
import { getHomeCatalogAiSuggestions, refreshCatalogAiSuggestions } from '@/lib/search/catalogSignals';
import { getPublicClient } from '@/lib/supabase/public';
import { fetchPublishedPosts } from '@/lib/blog/queries';
import { toBlogHighlight } from '@/lib/blog/highlight';
import { fetchWomanTeacherIds, countClassesTaughtBy, shouldShowWomenSection } from '@/lib/profiles/women';
import { createClient } from '@/lib/supabase/server';
import { SITE_URL } from '@/lib/constants';
import { safeJsonLd } from '@/lib/utils';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedUrl } from '@/lib/i18n/metadata';
import HomeClient from './HomeClient';
import AuthErrorBanner from '@/components/AuthErrorBanner';

// Un estilo con más de este número de clases publicadas (como estilo
// principal o secundario) se gana su propia fila destacada en el Home —
// dinámico según el catálogo real, en vez de una lista fija a mano.
const MIN_CLASSES_FOR_FEATURED_ROW = 4;

const HOME_JSON_LD_COPY: Record<
  AppLocale,
  {
    websiteDescription: string;
    navigationName: string;
    navItems: { name: string; description: string; path: string }[];
    faqs: { question: string; answer: string }[];
  }
> = {
  es: {
    websiteDescription: 'Plataforma para buscar y descubrir clases de baile en Latinoamérica.',
    navigationName: 'Navegación principal',
    navItems: [
      {
        name: 'Clases de baile',
        description: 'Explora y filtra clases de danza por estilo, nivel y ciudad.',
        path: '/clases',
      },
      {
        name: 'Profesores y Academias',
        description: 'Descubre instructores y academias de baile verificadas.',
        path: '/profesores',
      },
      {
        name: 'Únete como profesor',
        description: 'Publica tus clases de baile gratis y conecta con nuevos alumnos.',
        path: '/unete',
      },
      {
        name: 'Registra tu academia',
        description: 'Gestiona la oferta de tu estudio de baile en un solo lugar.',
        path: '/academias',
      },
      {
        name: 'Iniciar sesión',
        description: 'Accede a tu cuenta de Kynea.',
        path: '/login',
      },
    ],
    faqs: [
      {
        question: '¿Qué es Kynea y para qué sirve?',
        answer:
          'Kynea es la plataforma líder en Latinoamérica para buscar y descubrir clases de baile. Conecta a alumnos directamente con profesores independientes y academias verificadas sin intermediarios ni comisiones.',
      },
      {
        question: '¿Cómo me contacto con un profesor o academia en Kynea?',
        answer:
          'El contacto es 100% directo. En cada clase o perfil de profesor encontrarás enlaces para comunicarte al instante por WhatsApp o Instagram.',
      },
      {
        question: '¿Cómo puedo publicar mis clases de danza en Kynea?',
        answer:
          'Solo debes registrarte como profesor o academia desde la sección "Únete", completar tu perfil profesional y publicar tus clases con horarios, estilos y ubicación.',
      },
      {
        question: '¿Tiene algún costo para los alumnos buscar clases?',
        answer:
          'No, para los alumnos buscar y explorar clases en Kynea es completamente gratuito.',
      },
    ],
  },
  en: {
    websiteDescription: 'Platform to search and discover dance classes across Latin America.',
    navigationName: 'Main navigation',
    navItems: [
      {
        name: 'Dance classes',
        description: 'Explore and filter dance classes by style, level, and city.',
        path: '/clases',
      },
      {
        name: 'Teachers & Academies',
        description: 'Discover verified dance instructors and studios.',
        path: '/profesores',
      },
      {
        name: 'Join as a teacher',
        description: 'Publish your dance classes for free and connect with new students.',
        path: '/unete',
      },
      {
        name: 'Register your academy',
        description: 'Manage your dance studio offerings in one place.',
        path: '/academias',
      },
      {
        name: 'Log in',
        description: 'Sign in to your Kynea account.',
        path: '/login',
      },
    ],
    faqs: [
      {
        question: 'What is Kynea and how does it work?',
        answer:
          'Kynea is a platform across Latin America for searching and discovering dance classes. It connects students directly with independent teachers and verified dance academies with no intermediaries or commissions.',
      },
      {
        question: 'How do I contact a teacher or academy on Kynea?',
        answer:
          'Contact is 100% direct. On every class or teacher profile you will find links to message them instantly via WhatsApp or Instagram.',
      },
      {
        question: 'How can I publish my dance classes on Kynea?',
        answer:
          'Simply sign up as a teacher or academy in the "Join" section, complete your profile, and publish your classes with schedules, styles, and location.',
      },
      {
        question: 'Is there any cost for students to search for classes?',
        answer: 'No, searching and exploring dance classes on Kynea is completely free for students.',
      },
    ],
  },
  pt: {
    websiteDescription: 'Plataforma para buscar e descobrir aulas de dança na América Latina.',
    navigationName: 'Navegação principal',
    navItems: [
      {
        name: 'Aulas de dança',
        description: 'Explore e filtre aulas de dança por estilo, nível e cidade.',
        path: '/clases',
      },
      {
        name: 'Professores e Academias',
        description: 'Descubra instrutores e academias de dança verificados.',
        path: '/profesores',
      },
      {
        name: 'Junte-se como professor',
        description: 'Publique suas aulas de dança grátis e conecte-se com novos alunos.',
        path: '/unete',
      },
      {
        name: 'Cadastre sua academia',
        description: 'Gerencie a oferta do seu estúdio de dança em um só lugar.',
        path: '/academias',
      },
      {
        name: 'Entrar',
        description: 'Acesse sua conta na Kynea.',
        path: '/login',
      },
    ],
    faqs: [
      {
        question: 'O que é a Kynea e para que serve?',
        answer:
          'A Kynea é a plataforma na América Latina para buscar e descobrir aulas de dança. Ela conecta alunos diretamente a professores independentes e academias verificadas, sem intermediários nem comissões.',
      },
      {
        question: 'Como entro em contato com um professor ou academia na Kynea?',
        answer:
          'O contato é 100% direto. Em cada aula ou perfil de professor você encontra links para conversar na hora pelo WhatsApp ou Instagram.',
      },
      {
        question: 'Como posso publicar minhas aulas de dança na Kynea?',
        answer:
          'Basta se cadastrar como professor ou academia na seção "Junte-se", completar seu perfil profissional e publicar suas aulas com horários, estilos e localização.',
      },
      {
        question: 'Há algum custo para os alunos buscarem aulas?',
        answer: 'Não, buscar e explorar aulas na Kynea é totalmente gratuito para os alunos.',
      },
    ],
  },
};

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const supabase = await createClient();
  const [classes, teachers, academias, danceStyles, stats, womanTeacherIds, posts, { data: { user } }, allMessages] = await Promise.all([
    fetchPublishedClasses(),
    fetchFeaturedProfiles('profesor', 6),
    fetchFeaturedProfiles('academia', 4),
    fetchDanceStyles(),
    fetchHomeStats(),
    fetchWomanTeacherIds(getPublicClient()),
    fetchPublishedPosts().catch(() => []),
    supabase.auth.getUser(),
    getMessages(),
  ]);

  let userRole: 'alumno' | 'profesor' | 'academia' | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();
    userRole = profile?.role ?? null;
  }

  const styleNamesWithClasses = new Set<string>();
  const classesByStyle = new Map<string, typeof classes>();
  for (const cls of classes) {
    if (cls.style) styleNamesWithClasses.add(cls.style);
    for (const style of [cls.style, ...(cls.secondaryStyles ?? []).map(s => s.name)]) {
      if (!style) continue;
      styleNamesWithClasses.add(style);
      const existing = classesByStyle.get(style);
      if (existing) existing.push(cls);
      else classesByStyle.set(style, [cls]);
    }
  }

  const featuredDanceStyles = (
    danceStyles.some(s => s.is_featured === true)
      ? danceStyles.filter(s => s.is_featured === true)
      : danceStyles.slice(0, 9)
  ).map(s => slimHomeDanceStyle(s, locale, { includeImage: true, includeFeatured: true }));

  const danceStylesWithClasses = danceStyles
    .filter(s => styleNamesWithClasses.has(s.name))
    .map(s => slimHomeDanceStyle(s, locale));

  const styleTranslationsByName = new Map(
    danceStyles
      .filter(s => s.translations?.[locale]?.trim())
      .map(s => [s.name, { [locale]: s.translations![locale]!.trim() }]),
  );

  const featuredCategories = [...classesByStyle.entries()]
    .filter(([, styleClasses]) => styleClasses.length > MIN_CLASSES_FOR_FEATURED_ROW)
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([style, styleClasses]) => ({
      style,
      ...(styleTranslationsByName.has(style) ? { styleTranslations: styleTranslationsByName.get(style) } : {}),
      classes: styleClasses.map(cls => slimHomeClass(cls, locale)),
    }));

  // "Clases de baile para ti" — un subset acotado y con tope por profesor.
  // Ya no se serializan todas las clases al cliente, ahorrando ~81 KB de payload.
  const recommendedClasses = selectHomeRecommendedClasses(classes).map(cls => slimHomeClass(cls, locale));
  const slimTeachers = teachers.map(t => slimHomeProfile(t, locale, 'profesor'));
  const slimAcademias = academias.map(a => slimHomeProfile(a, locale, 'academia'));

  // Detección de ciudad por IP del visitante para sugerencias hiperlocales u online
  const headerList = await headers();
  const rawCity = headerList.get('x-vercel-ip-city') || 'Lima';
  let userCity = 'Lima';
  try {
    userCity = decodeURIComponent(rawCity).trim() || 'Lima';
  } catch {
    userCity = 'Lima';
  }

  const isCallao = userCity.toLowerCase() === 'callao';
  const hasClassesInCity = classes.some(c =>
    c.city?.toLowerCase() === userCity.toLowerCase() ||
    (isCallao && c.city?.toLowerCase() === 'lima')
  );

  const effectiveCity = hasClassesInCity ? (isCallao ? 'Lima' : userCity) : 'Online';

  // Sugerencias del buscador con IA: dinámicas según las clases de hoy, la ubicación y la hora actual.
  // El render solo lee la caché del día (o un fallback local determinista); si la
  // combinación hora/ciudad/idioma aún no está cacheada, el LLM se refresca en
  // background con `after()` para no pagar su latencia en el TTFB del Home.
  const blogHighlight = toBlogHighlight(posts);
  const { suggestions: aiSuggestions, source: aiSuggestionsSource } = await getHomeCatalogAiSuggestions(
    classes,
    supabase,
    { city: effectiveCity, locale },
  );
  if (aiSuggestionsSource === 'local') {
    after(() =>
      refreshCatalogAiSuggestions(classes, getPublicClient(), {
        city: effectiveCity,
        locale,
      }),
    );
  }

  // Sección "Clases con profesoras mujeres": solo si hay clases de profesoras etiquetadas (o en desarrollo).
  const womenClassCount = countClassesTaughtBy(classes, womanTeacherIds);
  const womenTeachersClassCount = shouldShowWomenSection(womenClassCount, process.env.NEXT_PUBLIC_APP_ENV)
    ? womenClassCount
    : null;

  const homeLdCopy = HOME_JSON_LD_COPY[locale];
  const homeUrl = buildLocalizedUrl('/', locale);
  const searchUrl = buildLocalizedUrl('/buscar', locale);
  const homeJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${homeUrl}/#website`,
        url: homeUrl,
        name: 'Kynea',
        description: homeLdCopy.websiteDescription,
        inLanguage: locale,
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: `${searchUrl}?q={search_term_string}`,
          },
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Kynea',
        url: SITE_URL,
        logo: `${SITE_URL}/logo.png`,
        sameAs: [
          'https://www.instagram.com/kynea.dance/',
          'https://www.youtube.com/@kynea-dance',
          'https://www.tiktok.com/@kynea.dance',
          'https://open.spotify.com/show/5vXXsP2kPsyxzUdeArxyJf',
        ],
      },
      {
        '@type': 'ItemList',
        '@id': `${homeUrl}/#navigation`,
        name: homeLdCopy.navigationName,
        itemListElement: homeLdCopy.navItems.map((item, idx) => ({
          '@type': 'SiteNavigationElement',
          position: idx + 1,
          name: item.name,
          description: item.description,
          url: buildLocalizedUrl(item.path, locale),
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${homeUrl}/#faq`,
        inLanguage: locale,
        mainEntity: homeLdCopy.faqs.map(faq => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  const homeClientMessages = pickHomeClientMessages(allMessages as Record<string, unknown>);

  return (
    <>
      <link rel="preconnect" href="https://ik.imagekit.io" crossOrigin="anonymous" />
      <link rel="dns-prefetch" href="https://ik.imagekit.io" />

      <link
        rel="preload"
        as="image"
        type="image/webp"
        href="/Background-Mobile.webp"
        media="(max-width: 767px)"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        type="image/webp"
        href="/Background.webp"
        media="(min-width: 768px)"
        fetchPriority="high"
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(homeJsonLd) }}
      />
      <AuthErrorBanner />
      <NextIntlClientProvider locale={locale} messages={homeClientMessages}>
        <HomeClient
          recommendedClasses={recommendedClasses}
          featuredCategories={featuredCategories}
          initialTeachers={slimTeachers}
          initialAcademias={slimAcademias}
          danceStyles={featuredDanceStyles}
          danceStylesWithClasses={danceStylesWithClasses}
          stats={stats}
          userRole={userRole}
          aiSuggestions={aiSuggestions}
          womenTeachersClassCount={womenTeachersClassCount}
          blogHighlight={blogHighlight}
        />
      </NextIntlClientProvider>
    </>
  );
}
