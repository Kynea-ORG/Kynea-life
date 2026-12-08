import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/constants';
import { isProductionDeployment } from '@/lib/env';

const PRIVATE_ROUTES = [
  '/dashboard',
  '/onboarding',
  '/completar-registro',
  // Carry PII/tokens in the query string (email, recovery token) — never index.
  '/confirmar-email',
  '/reset-password',
  '/coming-soon',
] as const;

export default function robots(): MetadataRoute.Robots {
  if (!isProductionDeployment()) {
    return {
      rules: {
        userAgent: '*',
        disallow: '/',
      },
    };
  }

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: PRIVATE_ROUTES.flatMap(route => [route, `/*${route}`]),
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
