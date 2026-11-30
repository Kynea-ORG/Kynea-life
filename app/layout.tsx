import type { Metadata } from "next";
import Script from "next/script";
import localFont from "next/font/local";
import ImageProviderHealthCheck from "@/components/ImageProviderHealthCheck";
import LoginSuccessListener from "@/components/LoginSuccessListener";
import RouteProgressBar from "@/components/RouteProgressBar";
import { AuthProvider } from "@/components/AuthProvider";
import AdSenseScript from "@/components/ads/AdSenseScript";
import ConsentBanner from "@/components/ads/ConsentBanner";
import { adsConfig } from "@/lib/ads/config";
import { SITE_URL } from "@/lib/constants";
import "./globals.css";

// GTM only fires in the real production environment — NEXT_PUBLIC_APP_ENV is
// set per Vercel environment (Production/Preview/Development), so local dev
// and preview deploys never send traffic to the live GTM container.
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
const GTM_ENABLED = process.env.NEXT_PUBLIC_APP_ENV === "production" && !!GTM_ID;

const hanken = localFont({
  src: "./fonts/hanken-grotesk-latin.woff2",
  variable: "--font-hanken",
  weight: "400 900",
  display: "swap",
});

const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  variable: "--font-figtree-loaded",
  weight: "400 600",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Kynea – La primera plataforma integral de danza en Latinoamérica",
    template: "%s",
  },
  description: "Encuentra clases de baile, audiciones, shows y academias verificadas en Latinoamérica. Donde la pasión por la danza cobra vida.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Kynea – Plataforma de clases de baile en Latinoamérica",
    description: "Encuentra clases de baile, audiciones y talleres con los mejores profesores y academias de danza en Latinoamérica.",
    url: SITE_URL,
    siteName: "Kynea",
    locale: "es_PE",
    type: "website",
  },
  other: {
    "facebook-domain-verification": "slfge5n6asfeu1iy16dq2bbf7hg2nr",
    // Verificación del sitio en AdSense sin cargar su script (solo producción con ID válido).
    ...(adsConfig.client && { "google-adsense-account": adsConfig.client }),
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${hanken.variable} ${figtree.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <RouteProgressBar />
        <ImageProviderHealthCheck />
        <LoginSuccessListener />
        <AdSenseScript />
        <ConsentBanner />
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
