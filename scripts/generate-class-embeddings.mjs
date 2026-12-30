#!/usr/bin/env node
// node scripts/generate-class-embeddings.mjs --dev|--prod [--dry-run] [--all]
// Sin --all sólo procesa faltantes, versiones antiguas y cambios de modelo.
// --dry-run lee el índice sin llamar al proveedor ni escribir en la base de datos.
import { existsSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

const args = process.argv.slice(2);
if (args.includes('--dev') === args.includes('--prod') ||
    args.some(arg => !['--dev', '--prod', '--dry-run', '--all'].includes(arg))) {
  throw new Error('Indica --dev o --prod y, opcionalmente, --dry-run o --all.');
}
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const dev = args.includes('--dev');
process.env.NEXT_PUBLIC_SUPABASE_URL = dev
  ? 'https://uibigobubqrolozvrkzd.supabase.co'
  : 'https://hmvonvxgmvwfnhlmrgpg.supabase.co';
if (dev && process.env.DEV_SUPABASE_SERVICE_ROLE_KEY) {
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.DEV_SUPABASE_SERVICE_ROLE_KEY;
}
const dryRun = args.includes('--dry-run');
if (!dryRun && !process.env.AI_API_KEY?.trim()) throw new Error('Falta AI_API_KEY.');

const { createAdminClient } = await tsImport('../lib/supabase/admin.ts', import.meta.url);
const { reindexAllPublishedClassesEmbeddings } = await tsImport('../lib/ai/reindex.ts', import.meta.url);
const result = await reindexAllPublishedClassesEmbeddings(createAdminClient(), {
  force: args.includes('--all'), dryRun,
});
console.log(result);
if (result.failed) process.exitCode = 1;
