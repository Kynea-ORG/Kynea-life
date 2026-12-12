import { NextResponse, type NextRequest } from 'next/server';
import { LOCALES, type AppLocale } from '@/i18n/routing';
import { fetchPublishedClasses } from '@/lib/classes/queries';
import { normalizeAiLocale } from '@/lib/ai/locale';
import {
  DEFAULT_SUGGESTION_CITY,
  SUGGESTION_CITIES,
  normalizeSuggestionCity,
} from '@/lib/catalog/cities';
import {
  generateCatalogAiSuggestions,
  getTodayLimaDateStr,
  getTodayWeekdayName,
  fetchDailySuggestionsFromDb,
  type AiSuggestions,
} from '@/lib/search/catalogSignals';
import { getPublicClient } from '@/lib/supabase/public';
import type { DanceClass } from '@/lib/types';

export const dynamic = 'force-dynamic';

type LocaleWarmResult = {
  locale: AppLocale;
  status: 'already_cached' | 'generated_and_saved' | 'save_failed';
  weekday: string;
  suggestions: AiSuggestions;
  error?: string;
};

function validationError(field: 'city' | 'force', message: string) {
  return NextResponse.json(
    { ok: false, error: 'Parámetro inválido', errors: [{ field, message }] },
    { status: 400 },
  );
}

/** `true`/`false`/`1`/`0` explícitos; ausente se interpreta como `false`. */
function parseForceParam(value: string | null): boolean | null {
  if (value === null) return false;
  switch (value.trim().toLowerCase()) {
    case 'true':
    case '1':
      return true;
    case 'false':
    case '0':
      return false;
    default:
      return null;
  }
}

export async function GET(request: NextRequest) {
  // Verificación de seguridad de Vercel Cron mediante CRON_SECRET.
  // Fail-closed: sin secreto configurado el endpoint no atiende a nadie.
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);

  const rawForce = searchParams.get('force');
  const force = parseForceParam(rawForce);
  if (force === null) {
    return validationError('force', 'Debe ser true, false, 1 o 0.');
  }

  const rawCity = searchParams.get('city')?.trim();
  const city = rawCity ? normalizeSuggestionCity(rawCity) : DEFAULT_SUGGESTION_CITY;
  if (!city) {
    return validationError(
      'city',
      `Ciudad no soportada. Valores permitidos: ${SUGGESTION_CITIES.join(', ')}.`,
    );
  }

  const rawLocaleParam = searchParams.get('locale');
  const targetLocales: AppLocale[] = rawLocaleParam
    ? [normalizeAiLocale(rawLocaleParam)]
    : [...LOCALES];

  const todayDateStr = getTodayLimaDateStr();

  try {
    const supabase = getPublicClient();
    let cachedClasses: DanceClass[] | null = null;
    const getClassesOnce = async () => {
      if (!cachedClasses) {
        cachedClasses = await fetchPublishedClasses();
      }
      return cachedClasses;
    };

    const results: LocaleWarmResult[] = [];
    for (const locale of targetLocales) {
      const todayWeekday = getTodayWeekdayName(new Date(), locale);

      if (!force) {
        const existing = await fetchDailySuggestionsFromDb(supabase, todayDateStr, city, undefined, locale);
        if (existing) {
          results.push({
            locale,
            status: 'already_cached',
            weekday: todayWeekday,
            suggestions: existing,
          });
          continue;
        }
      }

      const classes = await getClassesOnce();
      let saveError: string | undefined;
      const suggestions = await generateCatalogAiSuggestions(classes, supabase, {
        force,
        city,
        locale,
        onSaveError: (err) => {
          saveError = err;
        },
      });
      results.push({
        locale,
        status: saveError ? 'save_failed' : 'generated_and_saved',
        ...(saveError ? { error: saveError } : {}),
        weekday: todayWeekday,
        suggestions,
      });
    }

    const primary = results[0];
    if (rawLocaleParam) {
      const ok = primary.status !== 'save_failed';
      return NextResponse.json(
        {
          ok,
          status: primary.status,
          ...(primary.error ? { error: primary.error } : {}),
          date: todayDateStr,
          weekday: primary.weekday,
          city,
          locale: primary.locale,
          suggestions: primary.suggestions,
        },
        { status: ok ? 200 : 500 },
      );
    }

    const hasSaveFailure = results.some(r => r.status === 'save_failed');
    const overallStatus = hasSaveFailure
      ? 'save_failed'
      : results.every(r => r.status === 'already_cached')
        ? 'already_cached'
        : 'generated_and_saved';

    return NextResponse.json(
      {
        ok: !hasSaveFailure,
        status: overallStatus,
        date: todayDateStr,
        weekday: primary.weekday,
        city,
        locale: primary.locale,
        locales: targetLocales,
        suggestions: primary.suggestions,
        byLocale: Object.fromEntries(
          results.map(r => [
            r.locale,
            {
              status: r.status,
              ...(r.error ? { error: r.error } : {}),
              weekday: r.weekday,
              suggestions: r.suggestions,
            },
          ]),
        ),
      },
      { status: hasSaveFailure ? 500 : 200 },
    );
  } catch (error) {
    console.error('[cron/daily-suggestions] Error ejecutando cron diario:', error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Error desconocido',
      },
      { status: 500 }
    );
  }
}
