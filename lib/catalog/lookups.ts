import type { SupabaseClient } from '@supabase/supabase-js';

export async function lookupLevelId(supabase: SupabaseClient, name: string): Promise<number | null> {
  if (!name) return null;
  const { data } = await supabase.from('class_levels').select('id').eq('name', name).single();
  return data?.id ?? null;
}

export async function lookupStyleId(
  supabase: SupabaseClient,
  name: string,
  options?: { includeDeleted?: boolean },
): Promise<number | null> {
  if (!name) return null;
  let query = supabase.from('dance_styles').select('id').eq('name', name);
  if (!options?.includeDeleted) {
    query = query.is('deleted_at', null);
  }
  const { data } = await query.single();
  return data?.id ?? null;
}

export async function lookupStyleIds(
  supabase: SupabaseClient,
  names: string[],
  options?: { preservedNames?: Set<string> },
): Promise<Map<string, number>> {
  const unique = [...new Set(names.map(n => n.trim()).filter(Boolean))];
  if (!unique.length) return new Map();

  const { data } = await supabase
    .from('dance_styles')
    .select('id, name, deleted_at')
    .in('name', unique);

  const map = new Map<string, number>();
  for (const row of data ?? []) {
    const isDeleted = Boolean(row.deleted_at);
    if (!isDeleted || options?.preservedNames?.has(row.name)) {
      map.set(row.name, row.id);
    }
  }
  return map;
}
