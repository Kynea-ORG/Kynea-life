# KYN-6 — TTFB del Home sin esperar a Gemini

## Qué cambia en el camino del render

Antes: en cache miss el Home hacía `await generateCatalogAiSuggestions(...)`, que
llamaba al LLM y persistía la fila antes de responder.

Ahora: el render solo hace una lectura de `daily_search_suggestions`; si no hay
fila para esa combinación fecha/hora/ciudad/idioma, sirve el fallback determinista
calculado en memoria (`buildLocalCatalogAiSuggestions`) y programa el refresco real
con `after()` de `next/server` (`refreshCatalogAiSuggestions`).

Guardas del refresco en background:

- Refrescos en vuelo de la misma combinación se deduplican en el proceso.
- Si la generación o la persistencia fallan, la combinación entra en backoff en
  memoria de 15 minutos (`REFRESH_FAILURE_BACKOFF_MS`): una escritura rota no se
  convierte en una llamada al LLM por visita. Con escritura sana, la siguiente
  visita recibe cache hit y no se refresca de nuevo.

## Medición con stub del proveedor de IA (sin deploy)

### Protocolo

1. Stub OpenAI-compatible con 3 s de delay:

   ```sh
   STUB_DELAY_MS=3000 node scripts/stub-ai-provider.mjs 3199
   ```

2. App construida y arrancada contra el stub (nunca `next dev`):

   ```sh
   npm run build
   AI_PROVIDER=openai-compatible AI_API_KEY=stub-key \
   AI_BASE_URL=http://127.0.0.1:3199/v1 AI_SEARCH_MODEL=stub-model \
   npx next start -p 3102
   node scripts/measure-home-ttfb.mjs http://127.0.0.1:3102/ 12
   ```

3. "Antes": copia limpia de `origin/develop` fuera del repo, sin `git worktree`:

   ```sh
   tmp=$(mktemp -d /tmp/kyn6-baseline.XXXXXX)
   git archive origin/develop | tar -x -C "$tmp"
   cp -al node_modules "$tmp/node_modules"   # hardlinks, no duplica disco
   cp .env.local "$tmp/.env.local"
   cd "$tmp" && ./node_modules/.bin/next build
   AI_PROVIDER=openai-compatible AI_API_KEY=stub-key \
   AI_BASE_URL=http://127.0.0.1:3199/v1 AI_SEARCH_MODEL=stub-model \
   ./node_modules/.bin/next start -p 3101
   node scripts/measure-home-ttfb.mjs http://127.0.0.1:3101/ 10
   # al terminar: rm -rf "$tmp"
   ```

Formato del stub verificado contra `generateDynamicDaySuggestions`: con
`STUB_DELAY_MS=150` el endpoint del cron devolvió exactamente las 5 sugerencias
del stub (`💃 Salsa para principiantes en Miraflores`, …), así que el JSON
`{"suggestions": [...]}` es el esperado por el cliente.

### Resultados (2026-12-12, `next build && next start`, Supabase de dev)

En dev la tabla `daily_search_suggestions` no tiene la columna `locale` (la
migración 69 figura aplicada pero el esquema no la tiene), así que **todas** las
escrituras fallan y **todas** las peticiones fueron cache miss real — el peor caso.

| Escenario | n | TTFB avg | p50 | min | max |
| --- | --- | --- | --- | --- | --- |
| Antes (`await` LLM en render) | 10 | 9078.3 ms | 9204.8 ms | 8371.7 ms | 10067.0 ms |
| Después (fallback local + refresh en `after`) | 12 | 1206.2 ms | 1216.7 ms | 954.4 ms | 1639.9 ms |

Nota sobre el "antes": el stub tarda 3 s, pero el cliente OpenAI corta a los
2.5 s y prueba hasta 3 modelos, por eso el bloqueo medido es ~3 × 2.5 s ≈ 7.5 s
(una llamada real a Gemini no reintenta así; el orden de magnitud es el mismo).
El "después" no incluye la latencia del LLM: el stub solo recibió 3 llamadas
(las del primer miss) y el backoff evitó el resto durante la tanda de 12
peticiones.

### Limitación

No se midió contra un deploy real (la tarea prohíbe commit/push/PR). Para el PR,
repetir el mismo protocolo contra el preview de la rama y del commit base.
