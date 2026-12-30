import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClassEmbeddingInput } from './types';
import { buildClassEmbeddingContent } from './embeddings';
import { embeddingModelKey, validEmbedding } from './embeddingUtils';
import { generateEmbedding } from './gateway';

interface IndexRow {
  class_id: string;
  content_version: string;
  embedding_version: string | null;
  embedding_model: string | null;
  embedding_input: ClassEmbeddingInput;
}

// M112 mantiene los documentos incluso en borradores. Al publicar (incluido
// el cron M62) entran en la próxima reconciliación sin depender de Next.after.
function publishedIndex(admin: SupabaseClient) {
  return admin.from('class_search_index')
    .select('class_id,content_version,embedding_version,embedding_model,embedding_input,classes!inner(status)')
    .eq('classes.status', 'published');
}

async function writeEmbedding(admin: SupabaseClient, row: IndexRow, model: string) {
  const vector = await generateEmbedding(buildClassEmbeddingContent(row.embedding_input), 'document');
  if (!validEmbedding(vector)) return false;
  const { data, error } = await admin.rpc('store_class_embedding', {
    p_id: row.class_id, p_version: row.content_version, p_model: model, p_embedding: vector,
  });
  return !error && data === true;
}

function isCurrent(row: IndexRow, model: string) {
  return row.embedding_version === row.content_version && row.embedding_model === model;
}

export async function indexPublishedClass(admin: SupabaseClient, classId: string) {
  const { data, error } = await publishedIndex(admin).eq('class_id', classId).maybeSingle<IndexRow>();
  if (error || !data) return false;
  const model = embeddingModelKey();
  return isCurrent(data, model) || writeEmbedding(admin, data, model);
}

export async function reindexAllPublishedClassesEmbeddings(
  admin: SupabaseClient,
  options: { force?: boolean; dryRun?: boolean } = {},
) {
  const result = { total: 0, pending: 0, succeeded: 0, failed: 0 };
  const model = embeddingModelKey();
  let cursor: string | undefined;
  for (;;) {
    let page = publishedIndex(admin).order('class_id').limit(100);
    if (cursor) page = page.gt('class_id', cursor);
    const { data, error } = await page.returns<IndexRow[]>();
    if (error) throw new Error(error.message);
    if (!data?.length) return result;
    for (const row of data) {
      cursor = row.class_id;
      result.total++;
      if (!options.force && isCurrent(row, model)) continue;
      result.pending++;
      if (options.dryRun) continue;
      try {
        if (await writeEmbedding(admin, row, model)) result.succeeded++;
        else result.failed++;
      } catch {
        result.failed++;
      }
    }
  }
}
