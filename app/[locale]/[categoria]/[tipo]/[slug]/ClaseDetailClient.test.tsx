// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import commonMessages from '@/messages/es/common.json';
import catalogMessages from '@/messages/es/catalog.json';
import classDetailMessages from '@/messages/es/classDetail.json';
import bookingMessages from '@/messages/es/booking.json';
import enCommonMessages from '@/messages/en/common.json';
import enCatalogMessages from '@/messages/en/catalog.json';
import enClassDetailMessages from '@/messages/en/classDetail.json';
import enBookingMessages from '@/messages/en/booking.json';
import ClaseDetailClient, { ClaseDetailDesktop } from './ClaseDetailClient';
import type { DanceClass } from '@/lib/types';

const esMessages = {
  common: commonMessages,
  catalog: catalogMessages,
  classDetail: classDetailMessages,
  booking: bookingMessages,
};
const enMessages = {
  common: enCommonMessages,
  catalog: enCatalogMessages,
  classDetail: enClassDetailMessages,
  booking: enBookingMessages,
};
function render(ui: React.ReactElement, locale: 'es' | 'en' = 'es') {
  const messages = locale === 'en' ? enMessages : esMessages;
  const result = rtlRender(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
  return {
    ...result,
    rerender: (nextUi: React.ReactElement) =>
      result.rerender(
        <NextIntlClientProvider locale={locale} messages={messages}>
          {nextUi}
        </NextIntlClientProvider>,
      ),
  };
}

const push = vi.fn();
const back = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, back, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));
vi.mock('@/components/Header', () => ({ default: ({ className }: { className?: string }) => <header data-testid="site-header" className={className} /> }));
vi.mock('@/components/Footer', () => ({ default: () => <footer /> }));
vi.mock('@/components/ContactModal', () => ({ default: () => <div data-testid="contact-modal" /> }));
vi.mock('@/components/MapPreview', () => ({ default: () => <div data-testid="map-preview" /> }));
vi.mock('@/components/SmartImage', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) }),
    rpc: async () => ({}),
  }),
}));
let authState: { user: { id: string } | null; isLoggedIn: boolean } = { user: null, isLoggedIn: false };
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => authState }));
vi.mock('@/lib/analytics', () => ({
  trackGenerateLead: vi.fn(), trackAuthCtaClick: vi.fn(), trackViewItem: vi.fn(),
  trackSaveClass: vi.fn(), trackTeacherSocialClick: vi.fn(), trackSelectProfile: vi.fn(),
}));

function makeClass(over: Partial<DanceClass> = {}): DanceClass {
  return {
    id: 'c1', slug: 'flamenco-castanuelas', styleSlug: 'flamenco', type: 'taller', title: 'Flamenco Castañuelas Nivel Básico',
    style: 'Flamenco', level: 'Básico', shortDescription: '', fullDescription: 'Descubre el arte de las castañuelas.',
    startDate: '2099-09-06', recurrence: 'semanal',
    timeSlots: [{ days: ['Domingo'], startTime: '11:00:00', endTime: '12:00:00' }],
    priceType: 'Mensual', price: 240, offerPrice: 230, currency: 'PEN', modality: 'Presencial',
    city: 'Lima', district: 'Miraflores', venueName: 'Garage Studio', address: 'Av. Ernesto Diez Canseco', reference: 'Detrás de la catedral',
    lat: -12.12, lng: -77.03, mapImageUrl: 'https://maps.example/static.png',
    coverImage: 'cover.jpg', coverImagePosition: '50% 50%', coverImageZoom: 1,
    availableSpots: 7, maxSpots: 7, status: 'published', contactMode: 'whatsapp',
    requirements: ['Evaluación previa'], footwear: ['Zapatillas'], toBring: ['Agua'],
    teacher: {
      id: 't1', slug: 'atempo', name: 'ATEMPO - Studio de Baile Flamenco', type: 'academia', photo: '', photoPosition: '50% 50%', photoZoom: 1,
      bio: 'Soy María, directora de ATEMPO.', experience: 10, styles: [], whatsapp: '51999999999', showSpots: true, email: '',
    },
    ...over,
  } as unknown as DanceClass;
}

const hero = () => screen.getByTestId('detail-hero');

beforeEach(() => {
  authState = { user: null, isLoggedIn: false };
  Object.defineProperty(window.navigator, 'share', { value: undefined, configurable: true });
  Object.defineProperty(window.navigator, 'clipboard', { value: undefined, configurable: true });
});
afterEach(() => { cleanup(); push.mockReset(); back.mockReset(); });

describe('ClaseDetailClient · parte alta en mobile', () => {
  it('oculta el header del sitio en mobile (solo se ve desde lg)', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    expect(screen.getByTestId('site-header').className).toContain('max-lg:hidden');
  });

  it('la foto es una sola: sin contador ni puntos aunque la clase traiga galería', () => {
    render(<ClaseDetailDesktop cls={makeClass({ gallery: ['g1.jpg', 'g2.jpg'] })} />);
    expect(within(hero()).getAllByRole('img')).toHaveLength(1);
    expect(within(hero()).queryByText(/\d\s*\/\s*\d/)).toBeNull();
    // Los puntos de la galería, si llegaran a existir, nunca se muestran en mobile.
    const dots = hero().querySelector('[data-testid="gallery-dots"]');
    expect(dots === null || dots.className.includes('hidden')).toBe(true);
  });

  it('"atrás" vuelve a la pantalla anterior si hay historial', () => {
    window.history.pushState({}, '', '/a');
    window.history.pushState({}, '', '/b');
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(hero()).getByRole('button', { name: 'Volver' }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('"atrás" va a /clases cuando no hay historial (enlace compartido)', () => {
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(1);
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(hero()).getByRole('button', { name: 'Volver' }));
    expect(push).toHaveBeenCalledWith('/clases');
    expect(back).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('compartir usa el menú del celular cuando existe', async () => {
    const share = vi.fn(async () => {});
    Object.defineProperty(window.navigator, 'share', { value: share, configurable: true });
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(hero()).getByRole('button', { name: 'Compartir clase' }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Flamenco Castañuelas Nivel Básico', url: expect.stringContaining('http') }));
  });

  it('compartir copia el enlace y avisa si el navegador no tiene menú de compartir', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(hero()).getByRole('button', { name: 'Compartir clase' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Enlace copiado')).toBeInTheDocument();
  });

  it('guardar sin sesión lleva al login', async () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(hero()).getByRole('button', { name: 'Guardar clase' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
  });

  it('una clase finalizada no se puede guardar desde la foto', () => {
    render(<ClaseDetailDesktop cls={makeClass({ startDate: '2020-01-10', endDate: '2020-02-10' })} />);
    expect(within(hero()).queryByRole('button', { name: 'Guardar clase' })).toBeNull();
  });

  it('tiene un solo título (h1) con "por" + nombre de la academia como enlace al perfil', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const por = screen.getByTestId('title-by');
    expect(within(por).getByRole('link', { name: 'ATEMPO - Studio de Baile Flamenco' })).toHaveAttribute('href', '/academias/atempo');
  });

  it('muestra los chips de nivel y modalidad, y el de 1.ª clase gratis si aplica', () => {
    render(<ClaseDetailDesktop cls={makeClass({ isTrialFree: true })} />);
    const chips = screen.getByTestId('detail-chips');
    expect(within(chips).getByText('Nivel Básico')).toBeInTheDocument();
    expect(within(chips).getByText('Presencial')).toBeInTheDocument();
    expect(within(chips).getByText('1.ª clase gratis')).toBeInTheDocument();
  });

  it('fila de la academia tocable con tipo y experiencia', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const row = screen.getByTestId('teacher-row');
    expect(row).toHaveAttribute('href', '/academias/atempo');
    expect(within(row).getByText(/Academia · \+de 10 años de experiencia/)).toBeInTheDocument();
  });

  it('los recuadros de cuándo y mapa están bajo la foto', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const facts = screen.getByTestId('quick-facts');
    expect(within(facts).getByText('INICIA')).toBeInTheDocument();
    expect(within(facts).getByText('Garage Studio')).toBeInTheDocument();
  });

  it('una clase finalizada muestra el aviso debajo del título (además del banner de desktop)', () => {
    render(<ClaseDetailDesktop cls={makeClass({ startDate: '2020-01-10', endDate: '2020-02-10' })} />);
    expect(within(screen.getByTestId('expired-notice-mobile')).getByText(/Esta clase ya finalizó/)).toBeInTheDocument();
  });
});

describe('ClaseDetailClient · bloques de mobile más abajo', () => {
  it('"Dónde es" tiene el ancla que usa el recuadro del mapa y "Cómo llegar"', () => {
    render(<ClaseDetailDesktop cls={makeClass({ mapsUrl: undefined, placeId: 'abc' })} />);
    const where = document.getElementById('donde-es')!;
    expect(where).not.toBeNull();
    expect(within(where).getByText('Garage Studio')).toBeInTheDocument();
    expect(within(where).getByText('Detrás de la catedral')).toBeInTheDocument();
    expect(within(where).getByRole('link', { name: /Cómo llegar/ })).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
  });

  it('sin coordenadas ni dirección no hay bloque "Dónde es"', () => {
    render(<ClaseDetailDesktop cls={makeClass({ lat: undefined, lng: undefined, venueName: undefined, address: undefined, reference: undefined, modality: 'Online' })} />);
    expect(document.getElementById('donde-es')).toBeNull();
  });

  it('la biografía de la academia va recortada con "Ver perfil"', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const card = screen.getByTestId('teacher-card');
    expect(within(card).getByRole('link', { name: 'Ver perfil de la academia' })).toHaveAttribute('href', '/academias/atempo');
  });

  it('el bloque de preparación reúne requisitos y qué traer', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    // "Antes de ir" en desktop y bloque "Requisitos" en mobile
    expect(screen.getByRole('heading', { name: 'Antes de ir' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Requisitos' })).toBeInTheDocument();
    expect(screen.getAllByText('Evaluación previa').length).toBeGreaterThan(0);
  });
});

describe('ClaseDetailClient · barra fija inferior', () => {
  it('con oferta: precio vigente arriba y el anterior tachado debajo, sin la línea de nivel', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const bar = screen.getByTestId('sticky-bar');
    expect(within(bar).getByText('PEN 230/mes')).toBeInTheDocument();
    expect(within(bar).getByText('PEN 240/mes').className).toContain('line-through');
    expect(within(bar).queryByText(/Nivel/)).toBeNull();
  });

  it('sin oferta: una sola línea de precio', () => {
    render(<ClaseDetailDesktop cls={makeClass({ offerPrice: undefined })} />);
    const bar = screen.getByTestId('sticky-bar');
    expect(within(bar).getByText('PEN 240/mes')).toBeInTheDocument();
    expect(bar.querySelector('.line-through')).toBeNull();
  });

  it('mantiene el botón de WhatsApp y abre el modal de contacto sin sesión', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    fireEvent.click(within(screen.getByTestId('sticky-bar')).getByRole('button', { name: /WhatsApp/ }));
    expect(screen.getByTestId('contact-modal')).toBeInTheDocument();
  });
});

describe('ClaseDetailClient · cupos informativos', () => {
  it('chip de cupos en mobile (neutro y solo mobile) cuando el profesor los muestra', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const chip = within(screen.getByTestId('detail-chips')).getByText('7 cupos disponibles');
    expect(chip.className).toContain('lg:hidden');
    expect(chip.className).not.toMatch(/yellow|red/);
  });

  it('sin "mostrar cupos" no hay chip ni línea de cupos', () => {
    render(<ClaseDetailDesktop cls={makeClass({ teacher: { ...makeClass().teacher, showSpots: false } })} />);
    expect(within(screen.getByTestId('detail-chips')).queryByText(/cupos/)).toBeNull();
    expect(screen.queryByText(/cupos disponibles/)).toBeNull();
  });

  it('en la tarjeta de desktop los cupos son una línea de texto, sin barra de progreso', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getAllByText(/cupos disponibles/).length).toBeGreaterThan(0);
  });
});

describe('ClaseDetailClient · recuadros y desktop', () => {
  it('el recuadro "Cuándo" separa INICIA de HORARIO', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const tile = screen.getByTestId('when-tile');
    expect(within(tile).getByText('INICIA')).toBeInTheDocument();
    expect(within(tile).getByText('HORARIO')).toBeInTheDocument();
    expect(within(tile).getByText('11:00 – 12:00')).toBeInTheDocument();
  });

  it('desktop: migas de pan con inicio, clases y estilo', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const nav = screen.getByRole('navigation', { name: 'Migas de pan' });
    expect(within(nav).getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Clases' })).toHaveAttribute('href', '/clases');
    expect(within(nav).getByRole('link', { name: 'Flamenco' })).toHaveAttribute('href', '/clases?estilo=Flamenco');
  });

  it('desktop: compartir y guardar arriba a la derecha', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const nav = screen.getByRole('navigation', { name: 'Migas de pan' });
    const row = nav.parentElement!;
    expect(within(row).getByRole('button', { name: /Compartir/ })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /Guardar/ })).toBeInTheDocument();
  });

  it('desktop: la línea del local va bajo el título y las secciones nuevas existen', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    expect(screen.getByTestId('title-venue')).toHaveTextContent('Garage Studio · Miraflores, Lima');
    expect(screen.getByTestId('class-schedule')).toBeInTheDocument();
  });

  it('desktop: la tarjeta de reserva muestra INICIA, HORARIO y LUGAR con su etiqueta y el precio', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const box = screen.getByTestId('booking-when');
    expect(within(box).getByText('INICIA')).toBeInTheDocument();
    expect(within(box).getByText('HORARIO')).toBeInTheDocument();
    expect(within(box).getByText('Domingo · 11:00 – 12:00')).toBeInTheDocument();
    expect(within(box).getByText('LUGAR')).toBeInTheDocument();
    expect(within(box).getByText(/Garage Studio/)).toBeInTheDocument();
  });

  it('desktop: autoría en la columna principal y en el sidebar', () => {
    render(<ClaseDetailDesktop cls={makeClass()} />);
    const byline = screen.getByTestId('title-by');
    expect(within(byline).getByText('ATEMPO - Studio de Baile Flamenco')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-teacher')).toHaveAttribute('href', '/academias/atempo');
  });
});

describe('ClaseDetailClient · mobile vs desktop', () => {
  it('monta el diseño anterior para mobile (lg:hidden) y el actual solo para desktop (max-lg:hidden)', () => {
    const { container } = render(<ClaseDetailClient cls={makeClass()} />);
    expect(container.querySelector('.lg\\:hidden.min-h-screen')).not.toBeNull();
    expect(container.querySelector('.max-lg\\:hidden.min-h-screen')).not.toBeNull();
  });

  it('muestra el micro-badge de idioma original solo cuando sourceLocale difiere del locale activo', () => {
    render(<ClaseDetailDesktop cls={makeClass({ sourceLocale: 'es' })} />, 'es');
    expect(screen.queryByTestId('source-locale-badge')).toBeNull();

    cleanup();
    const { rerender } = render(<ClaseDetailDesktop cls={makeClass({ sourceLocale: 'es' })} />, 'en');
    expect(screen.getByTestId('source-locale-badge')).toHaveTextContent('Originally posted in Spanish');

    rerender(<ClaseDetailDesktop cls={makeClass({ sourceLocale: 'en' })} />);
    expect(screen.queryByTestId('source-locale-badge')).toBeNull();
  });

  it('muestra estilos secundarios traducidos y agrupa con +N cuando hay más de 2', () => {
    render(
      <ClaseDetailDesktop
        cls={makeClass({
          secondaryStyles: [
            { name: 'Salsa', slug: 'salsa', translations: { en: 'Salsa' } },
            { name: 'Danza Contemporánea', slug: 'danza-contemporanea', translations: { en: 'Contemporary Dance' } },
            { name: 'Bachata', slug: 'bachata', translations: { en: 'Bachata' } },
          ],
        })}
      />,
      'en',
    );
    expect(screen.getAllByText('Salsa').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Contemporary Dance').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Bachata')).not.toBeInTheDocument();
    expect(screen.getAllByText('+1').length).toBeGreaterThanOrEqual(1);
  });
});

describe('ClaseDetailClient · clases activas similares (finalizadas)', () => {
  const similarClass = makeClass({
    id: 'c-similar',
    slug: 'flamenco-activo',
    type: 'taller',
    styleSlug: 'flamenco',
    title: 'Flamenco Activo',
    startDate: '2099-10-01',
  });

  it('muestra cards de clases activas similares en una clase finalizada', () => {
    render(
      <ClaseDetailDesktop
        cls={makeClass({ startDate: '2020-01-10', endDate: '2020-02-10' })}
        similarClasses={[similarClass]}
      />,
    );
    const section = screen.getByTestId('similar-classes');
    expect(within(section).getByText('Clases activas similares')).toBeInTheDocument();
    const link = within(section).getByRole('link', { name: /Flamenco Activo/ });
    expect(link).toHaveAttribute('href', '/flamenco/taller/flamenco-activo');
  });

  it('no muestra el bloque de similares en una clase activa', () => {
    render(<ClaseDetailDesktop cls={makeClass()} similarClasses={[similarClass]} />);
    expect(screen.queryByTestId('similar-classes')).toBeNull();
  });

  it('pasa las clases similares también a la vista mobile', () => {
    render(
      <ClaseDetailClient
        cls={makeClass({ startDate: '2020-01-10', endDate: '2020-02-10' })}
        similarClasses={[similarClass]}
      />,
    );
    expect(screen.getAllByTestId('similar-classes')).toHaveLength(2);
  });
});

describe('ClaseDetailClient · duración de sesión (incluye cruce de medianoche)', () => {
  it('muestra "5 h" para horario 22:00 – 03:00 en desktop y mobile', () => {
    render(
      <ClaseDetailClient
        cls={makeClass({
          type: 'evento',
          timeSlots: [{ days: ['Martes'], startTime: '22:00:00', endTime: '03:00:00' }],
        })}
      />,
    );
    expect(within(screen.getByTestId('class-schedule')).getByText('5 h')).toBeInTheDocument();
    expect(within(screen.getByTestId('booking-when')).getByTestId('booking-when-duration')).toHaveTextContent('5 h');
    expect(within(screen.getByTestId('legacy-booking-when')).getByTestId('legacy-booking-when-duration')).toHaveTextContent('5 h');
    expect(within(screen.getByTestId('when-tile')).getByTestId('when-tile-duration')).toHaveTextContent('5 h');
  });

  it('muestra duraciones mixtas en cada fila de horario y omite el badge ambiguo en el resumen de una línea', () => {
    render(
      <ClaseDetailClient
        cls={makeClass({
          timeSlots: [
            { days: ['Lunes'], startTime: '19:00:00', endTime: '20:30:00' },
            { days: ['Martes'], startTime: '22:00:00', endTime: '03:00:00' },
          ],
        })}
      />,
    );
    const schedule = screen.getByTestId('class-schedule');
    expect(within(schedule).getByText('1 h 30 min')).toBeInTheDocument();
    expect(within(schedule).getByText('5 h')).toBeInTheDocument();
    expect(within(screen.getByTestId('booking-when')).queryByTestId('booking-when-duration')).toBeNull();
    expect(within(screen.getByTestId('legacy-booking-when')).queryByTestId('legacy-booking-when-duration')).toBeNull();
  });
});
