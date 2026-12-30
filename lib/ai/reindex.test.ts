import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { embeddingModelKey } from './embeddingUtils';
import { generateEmbedding } from './gateway';
import { indexPublishedClass, reindexAllPublishedClassesEmbeddings } from './reindex';

vi.mock('./gateway', () => ({ generateEmbedding: vi.fn() }));

function adminMock() {
  const row = {
    class_id: 'a', content_version: 'v2', embedding_version: 'v1', embedding_model: embeddingModelKey(),
    embedding_input: { title: 'Salsa', styles: ['Balé'], modality: 'Online', teacherName: 'Ana' },
  };
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row }),
    returns: vi.fn()
      .mockResolvedValueOnce({ data: [row, { ...row, class_id: 'b', embedding_version: 'v2' }] })
      .mockResolvedValueOnce({ data: [{ ...row, class_id: 'c', embedding_version: 'v2', embedding_model: 'old' }] })
      .mockResolvedValueOnce({ data: [] }),
  };
  const rpc = vi.fn().mockResolvedValue({ data: true });
  const admin = { from: vi.fn(() => query), rpc } as unknown as SupabaseClient;
  return { admin, query, rpc };
}

describe('reconciliación M112', () => {
  it('pagina por class_id y procesa sólo versiones o modelos antiguos', async () => {
    const { admin, query, rpc } = adminMock();
    const vector = Array(768).fill(0.3);
    vi.mocked(generateEmbedding).mockResolvedValue(vector);
    expect(await reindexAllPublishedClassesEmbeddings(admin)).toEqual({ total: 3, pending: 2, succeeded: 2, failed: 0 });
    expect(query.gt.mock.calls).toEqual([['class_id', 'b'], ['class_id', 'c']]);
    expect(query.eq).toHaveBeenCalledWith('classes.status', 'published');
    expect(generateEmbedding).toHaveBeenCalledWith(expect.stringContaining('Ana'), 'document');
    expect(rpc).toHaveBeenCalledWith('store_class_embedding', {
      p_id: 'a', p_version: 'v2', p_embedding: vector, p_model: embeddingModelKey(),
    });
  });

  it('dry-run no invoca IA ni escribe', async () => {
    const { admin, rpc } = adminMock();
    vi.mocked(generateEmbedding).mockClear();
    const summary = await reindexAllPublishedClassesEmbeddings(admin, { force: true, dryRun: true });
    expect(summary.pending).toBe(3);
    expect(generateEmbedding).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rechaza dimensiones incorrectas, valores no finitos y escrituras fuera de orden', async () => {
    const { admin, rpc } = adminMock();
    vi.mocked(generateEmbedding).mockResolvedValueOnce([1]).mockResolvedValueOnce(Array(768).fill(NaN));
    expect(await indexPublishedClass(admin, 'a')).toBe(false);
    expect(await indexPublishedClass(admin, 'a')).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    vi.mocked(generateEmbedding).mockResolvedValueOnce(Array(768).fill(0.5));
    rpc.mockResolvedValueOnce({ data: false });
    expect(await indexPublishedClass(admin, 'a')).toBe(false);
    expect(rpc).toHaveBeenCalledOnce();
  });
});
