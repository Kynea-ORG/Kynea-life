import { notFound } from 'next/navigation';
import { fetchClassBySlugOrId } from '@/lib/classes/queries';

/**
 * Next.js empieza a transmitir en cuanto `loading.tsx` muestra su skeleton; a
 * partir de ahí la respuesta ya lleva status 200 y un `notFound()` en la página
 * solo cambia el HTML, no el código HTTP (ver "Status codes" en la doc de
 * loading.js). La comprobación de existencia vive en este layout, que se
 * resuelve antes que el boundary de carga, para que un slug inexistente (o una
 * clase no publicada) responda 404 de verdad.
 */
export default async function ClaseDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cls = await fetchClassBySlugOrId(slug);
  if (!cls || cls.status !== 'published') notFound();
  return children;
}
