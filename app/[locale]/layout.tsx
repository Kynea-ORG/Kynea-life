import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import Script from "next/script";
import localFont from "next/font/local";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import ImageProviderHealthCheck from "@/components/ImageProviderHealthCheck";
import LoginSuccessListener from "@/components/LoginSuccessListener";
import RouteProgressBar from "@/components/RouteProgressBar";
import { AuthProvider } from "@/components/AuthProvider";
import { FeaturedStylesProvider } from "@/components/FeaturedStylesProvider";
import AdSenseScript from "@/components/ads/AdSenseScript";
import AdsProvider from "@/components/ads/AdsProvider";
import ConsentBanner from "@/components/ads/ConsentBanner";
import { getServerAdsConfig } from "@/lib/ads/server-config";
import { CONSENT_COOKIE, parseConsent } from "@/lib/consent";
import { fetchDanceStyles } from "@/lib/catalog/queries";
import { SITE_URL } from "@/lib/constants";
import { DEFAULT_LOCALE, routing, type AppLocale } from "@/i18n/routing";
import { pickNamespaces } from "@/i18n/request";
import { buildAlternates, buildOpenGraph } from "@/lib/i18n/metadata";
import "../globals.css";

// GTM only fires in the real production environment — NEXT_PUBLIC_APP_ENV is
// set per Vercel environment (Production/Preview/Development), so local dev
// and preview deploys never send traffic to the live GTM container.
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
const GTM_ENABLED = process.env.NEXT_PUBLIC_APP_ENV === "production" && !!GTM_ID;

const hanken = localFont({
  src: "../fonts/hanken-grotesk-latin.woff2",
  variable: "--font-hanken",
  weight: "400 900",
  display: "swap",
});

const figtree = localFont({
  src: "../fonts/figtree-latin.woff2",
  variable: "--font-figtree-loaded",
  weight: "400 600",
  display: "swap",
  preload: false,
});

const ROOT_CLIENT_NAMESPACES = ["common", "header"] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale)
    ? rawLocale
    : DEFAULT_LOCALE;

  const t = await getTranslations({ locale, namespace: "common" });
  const title = t("meta.title");
  const description = t("meta.description");
  const adsConfig = getServerAdsConfig();

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: title,
      template: "%s",
    },
    description,
    alternates: buildAlternates("/", locale),
    openGraph: buildOpenGraph({
      locale,
      pathname: "/",
      title: t("meta.ogTitle"),
      description: t("meta.ogDescription"),
      type: "website",
    }),
    other: {
      "facebook-domain-verification": "slfge5n6asfeu1iy16dq2bbf7hg2nr",
      // Verificación del sitio en AdSense sin cargar su script (solo producción con ID válido).
      ...(adsConfig.client && { "google-adsense-account": adsConfig.client }),
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  // Solo serializar los namespaces compartidos globales al cliente raíz para
  // proteger LCP y mantener el documento HTML SSR por debajo de 35 KB gzipped.
  const [allMessages, allStyles] = await Promise.all([
    getMessages(),
    fetchDanceStyles().catch(() => []),
  ]);
  const clientMessages = pickNamespaces(allMessages, ROOT_CLIENT_NAMESPACES);
  const featuredStyles = allStyles.filter((s) => s.is_featured === true);
  const footerFeaturedStyles = (featuredStyles.length > 0 ? featuredStyles : allStyles)
    .slice(0, 6)
    .map(({ name, slug, translations }) => ({ name, slug, translations }));

  // Los anuncios y su consentimiento se calculan en servidor: la config nunca llega al cliente
  // desde `process.env` y la cookie permite que el primer render ya reserve el espacio del anuncio.
  const adsConfig = getServerAdsConfig();
  const consentCookie = adsConfig.enabled ? (await cookies()).get(CONSENT_COOKIE)?.value : undefined;
  const initialConsent = parseConsent(consentCookie ?? null);
  const consentT = await getTranslations({ locale, namespace: "legal.consent" });
  const consentLabels = {
    ariaLabel: consentT("ariaLabel"),
    message: consentT("message"),
    policyLabel: consentT("policyLabel"),
    accept: consentT("accept"),
    reject: consentT("reject"),
  };

  return (
    <html lang={locale} className={`${hanken.variable} ${figtree.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <NextIntlClientProvider locale={locale} messages={clientMessages}>
          <AdsProvider config={adsConfig} initialConsent={initialConsent}>
            <FeaturedStylesProvider styles={footerFeaturedStyles}>
              <RouteProgressBar />
              <ImageProviderHealthCheck />
              <LoginSuccessListener />
              <AdSenseScript />
              <ConsentBanner labels={consentLabels} />
              {GTM_ENABLED && (
                <noscript>
                  <iframe
                    src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
                    height="0"
                    width="0"
                    style={{ display: "none", visibility: "hidden" }}
                  />
                </noscript>
              )}
              <AuthProvider>
                {children}
              </AuthProvider>
            </FeaturedStylesProvider>
          </AdsProvider>
        </NextIntlClientProvider>
      </body>
      {GTM_ENABLED && (
        <Script id="gtm-base" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','${GTM_ID}');`}
        </Script>
      )}
    </html>
  );
}
