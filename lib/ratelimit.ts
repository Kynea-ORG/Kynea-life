import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const hasCredentials = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
);

const redis = hasCredentials
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
      retry: false,
    })
  : null;

const envPrefix = process.env.NODE_ENV === 'production' ? 'prod' : 'dev';

/**
 * IP del cliente usada como identificador de rate limit.
 * Prioriza headers que el edge de la plataforma fija (x-real-ip,
 * x-vercel-forwarded-for) sobre x-forwarded-for, que un cliente puede
 * falsificar para rotar de identificador y saltarse el límite.
 */
export function getClientIpFromHeaders(headers: { get(name: string): string | null }): string {
  const realIp = headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  const vercelForwardedFor = headers.get('x-vercel-forwarded-for');
  if (vercelForwardedFor) return vercelForwardedFor.split(',')[0].trim();

  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) return forwardedFor.split(',')[0].trim();

  return '127.0.0.1';
}

/**
 * Rate limiter para rutas públicas de autenticación (/login, /registro, /confirmar-email, etc.).
 * 20 peticiones por minuto por IP.
 * ephemeralCache bloquea ráfagas repetidas en memoria sin consumir comandos de Upstash Redis.
 */
export const authRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, '60 s'),
      prefix: `${envPrefix}:rl:auth`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

/**
 * Rate limiter para subida de imágenes a Supabase Storage (clases y perfiles).
 * 15 subidas por hora por usuario autenticado.
 */
export const imageUploadRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(15, '1 h'),
      prefix: `${envPrefix}:rl:image`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

/**
 * Rate limiter para creación de clases.
 * 20 clases por día por profesor/academia.
 */
export const classCreationRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, '1 d'),
      prefix: `${envPrefix}:rl:class`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

/**
 * Rate limiter estricto para búsqueda inteligente con IA (/resultados).
 * 10 peticiones por minuto por IP con ventana deslizante.
 * Protege la cuota RPM de Gemini y mitiga ataques de denegación de servicio.
 */
export const searchAiRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '60 s'),
      prefix: `${envPrefix}:rl:search_ai`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

/**
 * Reservas de clases (reserve_booking). 10 intentos por minuto por usuario: frena a quien
 * intente acaparar cupos o probar la API en bucle.
 */
export const bookingRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '60 s'),
      prefix: `${envPrefix}:rl:booking`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

/**
 * Límite por sesión autenticada para /resultados (defensa en profundidad).
 * El límite por IP del proxy se puede evadir rotando x-forwarded-for; este
 * límite va por usuario (o por IP en visitantes anónimos) para que un usuario
 * con sesión no pueda multiplicar su cuota de Gemini cambiando de IP.
 * 20 peticiones por minuto: holgado frente al límite de IP (10/min), pero
 * corta la rotación de IP de una misma sesión.
 */
export const searchAiSessionRateLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(20, '60 s'),
      prefix: `${envPrefix}:rl:search_ai_session`,
      analytics: false,
      ephemeralCache: new Map(),
    })
  : null;

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

/**
 * Ejecuta la verificación de rate limit con política Fail-Open:
 * Si Redis no está configurado, o si la llamada falla por timeout o error de red,
 * se permite la solicitud (success: true) para no degradar la experiencia de usuarios legítimos.
 */
export async function checkRateLimit(
  limiter: Ratelimit | null,
  identifier: string
): Promise<RateLimitResult> {
  if (!limiter) {
    return { success: true, limit: 0, remaining: 0, reset: 0 };
  }

  try {
    const result = await limiter.limit(identifier);
    return {
      success: result.success,
      limit: result.limit,
      remaining: result.remaining,
      reset: result.reset,
    };
  } catch (err) {
    console.warn('[RateLimit] Error contactando Upstash Redis, permitiendo petición (fail-open):', err);
    return { success: true, limit: 0, remaining: 0, reset: 0 };
  }
}
