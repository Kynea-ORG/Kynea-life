export type ClassStatus = 'published' | 'draft' | 'finished' | 'archived';
export const CLASS_TYPES = ['taller', 'clase-suelta', 'programa', 'masterclass', 'evento', 'workshop'] as const;
export type ClassType = typeof CLASS_TYPES[number];
export type DanceStyle = string;
export type Level = string;
export type Modality = 'Presencial' | 'Online';
export type PriceType = 'Gratis' | 'Por clase' | 'Mensual' | 'Paquete';

// Catalog types returned by fetch functions (DB tables)
export type StyleTranslations = Partial<Record<string, string>>;
export interface DanceStyleRef {
  name: DanceStyle;
  slug: string;
  translations?: StyleTranslations;
}
export interface DbDanceStyle {
  id: number;
  name: string;
  slug: string;
  emoji: string;
  translations?: StyleTranslations;
  is_featured?: boolean;
  image_url?: string | null;
  deleted_at?: string | null;
}
export interface AdminDanceStyle {
  id: number;
  name: string;
  slug: string;
  emoji: string | null;
  translations: StyleTranslations;
  is_featured: boolean;
  image_url: string | null;
  deleted_at: string | null;
  classCount: number;
  profileCount: number;
}
export interface DbLevel { id: number; name: string; }

export interface Teacher {
  id: string;
  slug: string;
  name: string;
  type: 'profesor' | 'academia';
  photo: string;
  photoPosition: string;
  photoZoom: number;
  nationality?: string;
  bio: string;
  experience: number;
  styles: DanceStyle[];
  styleTranslations?: Record<string, StyleTranslations>;
  whatsapp: string;
  showSpots: boolean;
  email: string;
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  website?: string;
  rating?: number;
  totalClasses?: number;
  // Campos corporativos de academia — siempre undefined para type === 'profesor'.
  teamSize?: string;
  branchCount?: string;
  coverImage?: string;
  coverImagePosition?: string;
  coverImageZoom?: number;
  venueAddress?: string;
  venueDistrict?: string;
  venueCity?: string;
  venueLat?: number;
  venueLng?: number;
  academiaApprovedAt?: string | null;
}

export interface TimeSlot {
  days: string[];
  startTime: string;
  endTime: string;
}

export interface ClassMetrics {
  views: number;
  contacts: number;
  saved: number;
}

export interface DanceClass {
  id: string;
  type: ClassType;
  title: string;
  slug: string;
  style: DanceStyle;
  styleSlug: string;
  styleTranslations?: StyleTranslations;
  secondaryStyles?: DanceStyleRef[];
  level: Level;
  shortDescription: string;
  fullDescription: string;
  whatYouLearn?: string[];
  forWhom?: string;
  requirements?: string[];

  startDate: string;
  endDate?: string;
  recurrence: string;
  timeSlots: TimeSlot[];

  priceType: PriceType;
  price: number;
  offerPrice?: number;
  currency: string;
  maxSpots?: number;
  availableSpots?: number;
  isTrialFree?: boolean;

  modality: Modality;
  city: string;
  district: string;
  // ISO 3166-1 alpha-2 of the venue's actual address — not the teacher's
  // nationality, see migration 48.
  countryCode?: string;
  venueName?: string;
  address?: string;
  reference?: string;
  mapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  /** Snapshot estático cacheado (Static Maps API) para el preview de
   * "Ubicación" — ver MapPreview.tsx / lib/maps/staticMap.ts. */
  mapImageUrl?: string;
  platform?: string;
  accessLink?: string;

  coverImage: string;
  coverImagePosition: string;
  coverImageZoom: number;
  gallery?: string[];
  videoUrl?: string;

  footwear?: string[];
  clothing?: string;
  toBring?: string[];
  ageGroup?: string;
  contactMode?: 'whatsapp' | 'instagram' | 'both';
  // Reservas (migración 82 / 88): 'none' = solo contacto; 'class' = clase completa; 'session' = por fecha.
  bookingMode?: 'none' | 'class' | 'session';
  cancellationPolicy?: 'flexible' | 'moderada' | 'estricta';
  reminderHoursBefore?: 1 | 2 | 4 | 12 | 24 | 48;

  status: ClassStatus;
  teacher: Teacher;
  metrics: ClassMetrics;
  createdAt: string;
  publishedAt?: string;
  // Series mensuales (migración 62): copias en borrador que se publican solas 14 días antes de su inicio.
  seriesId?: string;
  autoPublishAt?: string;
  autoPublishedAt?: string;
  autoPublishError?: string;
  // Superusuario y organizador externo (migración 67):
  createdBySuperuser?: boolean;
  externalOrganizer?: {
    name: string;
    infoUrl: string;
    whatsapp?: string;
    instagram?: string;
  };
  // Idioma original de publicación (fallback seguro 'es' si aún no existe columna en BD)
  sourceLocale?: 'es' | 'en' | 'pt';
}
