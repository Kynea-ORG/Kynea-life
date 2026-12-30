-- ============================================================
-- 109 — _class_effective_end_time con cruce de medianoche
--
-- Corrige public._class_effective_end_time(p_class_id, p_end_date) para que,
-- cuando una clase tiene múltiples bloques horarios el mismo día y uno cruza
-- medianoche (ej. 14:00-16:00 y 22:00-03:00), elija el bloque que termina más
-- tarde en tiempo efectivo (+1 día cuando end_time < start_time), en lugar de
-- comparar solo cs.end_time DESC (que elegía 16:00 sobre 03:00).
-- ============================================================

CREATE OR REPLACE FUNCTION public._class_effective_end_time(
  p_class_id uuid,
  p_end_date date DEFAULT NULL
)
RETURNS time
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT cs.end_time
  FROM public.class_schedules cs
  WHERE cs.class_id = p_class_id
  ORDER BY
    CASE
      WHEN p_end_date IS NOT NULL AND cs.day_of_week = (EXTRACT(ISODOW FROM p_end_date)::int - 1)
      THEN 0
      ELSE 1
    END,
    cs.day_of_week DESC,
    (
      CASE
        WHEN cs.end_time < cs.start_time THEN interval '1 day'
        ELSE interval '0'
      END
      + cs.end_time::interval
    ) DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public._class_effective_end_time(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public._class_effective_end_time(uuid, date) TO service_role;
