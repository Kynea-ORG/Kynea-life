import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { isProductionDeployment } from "./lib/env";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // geolocation=(self): el mapa pide la ubicación del usuario (useUserLocation);
  // con `()` el navegador la bloquea antes de preguntar y siempre queda "denegado".
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  // Evita que buscadores indexen Staging, Sandbox o Previews aunque usen dominio propio.
  ...(!isProductionDeployment()
    ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
    : []),
];

const actionTokenHeaders = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cache-Control', value: 'no-store' },
];

const nextConfig: NextConfig = {
  experimental: {
    // Server Actions default to a 1MB body limit. uploadClassImage()
    // (lib/classes/imageActions.ts) accepts raw files up to the client's
    // 5MB check — without this, anything over 1MB 500s at the framework
    // level before the action's own validation ever runs.
    serverActions: {
      bodySizeLimit: '6mb',
    },
  },
  images: {
    // Custom loader: sirve las imágenes vía wsrv.nl/ImageKit en vez del
    // optimizador built-in de Vercel (402 por cuota agotada en plan Hobby).
    // Ver image-loader.ts y "Optimización de imágenes" en el README.
    loader: 'custom',
    loaderFile: './image-loader.ts',
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
      {
        protocol: 'https',
        hostname: '*.googleusercontent.com',
      },
    ],
  },
  async redirects() {
    return [
      { source: '/buscar', destination: '/clases', permanent: true },
      { source: '/clase/:id', destination: '/clases/:id', permanent: true },
      { source: '/auth', destination: '/login', permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        source: '/reservas/accion',
        headers: actionTokenHeaders,
      },
      {
        source: '/:locale(es|en|pt)/reservas/accion',
        headers: actionTokenHeaders,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
