import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { isAiConfigured } from './config';
import { indexPublishedClass } from './reindex';

export async function syncClassEmbedding(classId: string): Promise<boolean> {
  if (!isAiConfigured()) return false;
  try {
    return await indexPublishedClass(createAdminClient(), classId);
  } catch {
    // La publicación ya terminó. M112 conserva la versión pendiente de reconciliar.
    console.warn('[syncClassEmbedding] Pendiente de reconciliación', classId);
    return false;
  }
}
