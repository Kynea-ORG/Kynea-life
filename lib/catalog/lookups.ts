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
