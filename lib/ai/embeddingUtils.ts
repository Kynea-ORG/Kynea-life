import { getAiConfig } from './config';

export type EmbeddingPurpose = 'query' | 'document';

export function embeddingModelKey() {
  const { provider, embeddingModel } = getAiConfig();
  return `${provider}:${embeddingModel}:768:v1`;
}

export function validEmbedding(vector: unknown): vector is number[] {
  return Array.isArray(vector) && vector.length === 768 && vector.every(Number.isFinite);
}

// Cota conservadora en bytes UTF-8, sin cortar un carácter multibyte.
// Gemini 001 admite 2048 tokens. Gemini 2 y text-embedding-3 admiten 8192.
export function sanitizeDocument(text: string, model: string) {
  const cleaned = text.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  // Reservar también el prefijo textual de tarea de Gemini 2.
  const limit = model.startsWith('gemini-embedding-2') ? 8160
    : model.startsWith('text-embedding-3') ? 8191 : 2048;
  const bytes = new TextEncoder().encode(cleaned.slice(0, limit));
  return new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }).trim();
}
