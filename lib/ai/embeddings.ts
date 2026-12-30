// lib/ai/embeddings.ts
import type { ClassEmbeddingInput } from './types';

/**
 * Convierte todos los campos relevantes de una clase en un único texto
 * enriquecido listo para ser vectorizado por el modelo de embeddings.
 */
export function buildClassEmbeddingContent(input: ClassEmbeddingInput): string {
  const parts: string[] = [];

  parts.push(`Clase: ${input.title.trim()}`);

  if (input.teacherName) parts.push(`Docente: ${input.teacherName}`);
  if (input.externalOrganizerName) parts.push(`Organiza: ${input.externalOrganizerName}`);
  if (input.type) parts.push(`Tipo: ${input.type}`);

  if (input.styles.length > 0) {
    parts.push(`Estilos de baile: ${input.styles.join(', ')}`);
  }

  const meta: string[] = [];
  if (input.level) meta.push(`Nivel: ${input.level}`);
  if (input.modality) meta.push(`Modalidad: ${input.modality}`);
  if (input.ageGroup) meta.push(`Grupo etario: ${input.ageGroup}`);
  if (meta.length > 0) parts.push(meta.join(' | '));

  const location: string[] = [];
  if (input.venueName) location.push(input.venueName);
  if (input.district) location.push(input.district);
  if (input.city) location.push(input.city);
  if (location.length > 0) parts.push(`Ubicación: ${location.join(', ')}`);

  if (input.price !== undefined && input.price !== null) {
    parts.push(`Precio: ${input.currency ?? 'PEN'} ${input.price}`);
  }

  if (input.toBring?.length) parts.push(`Traer: ${input.toBring.join(', ')}`);
  if (input.footwear?.length) parts.push(`Calzado: ${input.footwear.join(', ')}`);
  if (input.clothing) parts.push(`Ropa: ${input.clothing}`);

  if (input.whatYouLearn && input.whatYouLearn.length > 0) {
    const cleanList = input.whatYouLearn.filter(item => Boolean(item?.trim()));
    if (cleanList.length > 0) {
      parts.push(`Qué aprenderás: ${cleanList.join('. ')}`);
    }
  }

  if (input.forWhom?.trim()) {
    parts.push(`Para quién es: ${input.forWhom.trim()}`);
  }

  if (input.requirements) {
    if (Array.isArray(input.requirements)) {
      const cleanReqs = input.requirements.filter(item => Boolean(item?.trim()));
      if (cleanReqs.length > 0) {
        parts.push(`Requisitos: ${cleanReqs.join('. ')}`);
      }
    } else if (typeof input.requirements === 'string' && input.requirements.trim()) {
      parts.push(`Requisitos: ${input.requirements.trim()}`);
    }
  }

  if (input.shortDescription?.trim()) {
    parts.push(`Resumen: ${input.shortDescription.trim()}`);
  }

  if (input.fullDescription?.trim()) {
    parts.push(`Detalles: ${input.fullDescription.trim()}`);
  }

  return parts.join('\n');
}
