import { describe, expect, it } from 'vitest';
import type { DanceClass, DbDanceStyle, Teacher } from '@/lib/types';
import {
  pickHomeClientMessages,
  slimHomeClass,
  slimHomeDanceStyle,
  slimHomeProfile,
} from './homePayload';

const FULL_TEACHER: Teacher = {
  id: 't1',
  slug: 'maria-villegas',
  name: 'María Villegas',
  type: 'profesor',
  photo: 'https://ik.imagekit.io/kynea/t1.jpg',
  photoPosition: '50% 50%',
  photoZoom: 1,
  nationality: 'Perú',
  bio: 'Biografía extensa de más de 400 caracteres que no se renderiza en las tarjetas del Home.',
  experience: 8,
  styles: ['Flamenco', 'Salsa', 'Bachata', 'Heels'],
  styleTranslations: {
    Flamenco: { en: 'Flamenco EN', pt: 'Flamenco PT' },
    Salsa: { en: 'Salsa EN', pt: 'Salsa PT' },
    Bachata: { en: 'Bachata EN', pt: 'Bachata PT' },
    Heels: { en: 'Heels EN', pt: 'Heels PT' },
  },
  whatsapp: '+51999111222',
  showSpots: true,
  email: 'maria@example.com',
  instagram: '@maria',
  tiktok: '@maria',
  youtube: 'https://youtube.com/@maria',
  website: 'https://maria.dance',
  rating: 4.9,
  totalClasses: 12,
  coverImage: 'https://ik.imagekit.io/kynea/cover.jpg',
};

const FULL_CLASS: DanceClass = {
  id: 'c1',
  type: 'taller',
  title: 'Flamenco Inicial',
  slug: 'flamenco-inicial',
  style: 'Flamenco',
  styleSlug: 'flamenco',
  styleTranslations: { en: 'Flamenco EN', pt: 'Flamenco PT' },
  secondaryStyles: [{ name: 'Heels', slug: 'heels', translations: { en: 'Heels EN', pt: 'Heels PT' } }],
  level: 'Principiante',
  shortDescription: 'Descripción corta no usada en tarjetas compactas.',
  fullDescription: 'Descripción completa muy larga que infla el payload SSR.',
  whatYouLearn: ['Compás', 'Zapateo'],
  requirements: ['Zapatos cómodos'],
  startDate: '2026-12-01',
  endDate: '2026-12-20',
  recurrence: 'Semanal',
  timeSlots: [{ days: ['Lunes'], startTime: '19:00', endTime: '20:30' }],
  priceType: 'Por clase',
  price: 50,
  offerPrice: 40,
  currency: 'PEN',
  maxSpots: 15,
  availableSpots: 3,
  modality: 'Presencial',
  city: 'Lima',
  district: 'Miraflores',
  countryCode: 'PE',
  venueName: 'Studio Centro',
  address: 'Av. Larco 123',
  coverImage: 'https://ik.imagekit.io/kynea/c1.jpg',
  coverImagePosition: '50% 50%',
  coverImageZoom: 1,
  contactMode: 'both',
  status: 'published',
  teacher: FULL_TEACHER,
  metrics: { views: 100, contacts: 10, saved: 5 },
  createdAt: '2026-01-01T00:00:00Z',
};

describe('homePayload serializers', () => {
  it('pickHomeClientMessages incluye solo registerGate y contactModal de booking', () => {
    const picked = pickHomeClientMessages({
      common: { brand: 'Kynea' },
      header: { login: 'Entrar' },
      home: { hero: {} },
      booking: {
        registerGate: { title: 'Regístrate' },
        contactModal: { title: 'Contactar' },
        accionPage: { kicker: 'No debe viajar al Home' },
        calendar: { title: 'No debe viajar al Home' },
      },
      dashboard: { title: 'No debe viajar' },
    });

    expect(Object.keys(picked).sort()).toEqual(['booking', 'common', 'header', 'home']);
    expect(picked.booking).toEqual({
      registerGate: { title: 'Regístrate' },
      contactModal: { title: 'Contactar' },
    });
  });

  it('slimHomeClass conserva los campos de tarjeta y elimina descripciones largas y bio del profesor', () => {
    const slimEs = slimHomeClass(FULL_CLASS, 'es');
    expect(slimEs.id).toBe('c1');
    expect(slimEs.title).toBe('Flamenco Inicial');
    expect(slimEs.offerPrice).toBe(40);
    expect(slimEs.availableSpots).toBe(3);
    expect(slimEs.teacher).toEqual({
      id: 't1',
      name: 'María Villegas',
      photo: 'https://ik.imagekit.io/kynea/t1.jpg',
      whatsapp: '+51999111222',
      instagram: '@maria',
      showSpots: true,
    });
    expect('fullDescription' in slimEs).toBe(false);
    expect('shortDescription' in slimEs).toBe(false);
    expect('requirements' in slimEs).toBe(false);
    expect('metrics' in slimEs).toBe(false);
    expect('styleTranslations' in slimEs).toBe(false);
    expect('bio' in slimEs.teacher).toBe(false);

    const slimEn = slimHomeClass(FULL_CLASS, 'en');
    expect(slimEn.styleTranslations).toEqual({ en: 'Flamenco EN' });
    expect(slimEn.secondaryStyles).toEqual([
      { name: 'Heels', slug: 'heels', translations: { en: 'Heels EN' } },
    ]);
  });

  it('slimHomeProfile recorta bio y campos no usados en carruseles de profesores y academias', () => {
    const teacherEn = slimHomeProfile(FULL_TEACHER, 'en', 'profesor');
    expect(teacherEn.styles).toEqual(['Flamenco', 'Salsa']);
    expect(teacherEn.styleTranslations).toEqual({
      Flamenco: { en: 'Flamenco EN' },
      Salsa: { en: 'Salsa EN' },
    });
    expect(teacherEn.experience).toBe(8);
    expect('bio' in teacherEn).toBe(false);
    expect('whatsapp' in teacherEn).toBe(false);

    const academiaPt = slimHomeProfile(FULL_TEACHER, 'pt', 'academia');
    expect(academiaPt.styles).toEqual(['Flamenco', 'Salsa', 'Bachata', 'Heels']);
    expect(academiaPt.styleTranslations).toEqual({
      Flamenco: { pt: 'Flamenco PT' },
      Salsa: { pt: 'Salsa PT' },
      Bachata: { pt: 'Bachata PT' },
    });
    expect(academiaPt.rating).toBe(4.9);
    expect(academiaPt.totalClasses).toBe(12);
    expect('bio' in academiaPt).toBe(false);
  });

  it('slimHomeDanceStyle omite emoji y traducciones de otros idiomas', () => {
    const style: DbDanceStyle = {
      id: 1,
      name: 'Contemporáneo',
      slug: 'contemporaneo',
      emoji: '🩰',
      is_featured: true,
      image_url: 'https://ik.imagekit.io/kynea/contemp.jpg',
      translations: { en: 'Contemporary', pt: 'Contemporâneo' },
    };

    const slimEs = slimHomeDanceStyle(style, 'es', { includeImage: true, includeFeatured: true });
    expect(slimEs).toEqual({
      id: 1,
      name: 'Contemporáneo',
      slug: 'contemporaneo',
      is_featured: true,
      image_url: 'https://ik.imagekit.io/kynea/contemp.jpg',
    });

    const slimEnNoImg = slimHomeDanceStyle(style, 'en');
    expect(slimEnNoImg).toEqual({
      id: 1,
      name: 'Contemporáneo',
      slug: 'contemporaneo',
      translations: { en: 'Contemporary' },
    });
  });
});
