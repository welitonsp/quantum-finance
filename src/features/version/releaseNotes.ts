import { z } from 'zod';
import { compareVersions } from './versionNumber';

const releaseNoteSchema = z.object({
  /** Dia da publicação, AAAA-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Qual IA fez a mudança. */
  by: z.array(z.enum(['Claude', 'ChatGPT'])).min(1),
  title: z.string().min(1).max(80),
  changes: z.array(z.string().min(1).max(220)).min(1).max(8),
}).strict();

export type ReleaseNote = z.infer<typeof releaseNoteSchema> & { version: string };

const files = import.meta.glob<unknown>('./notes/*.json', { eager: true, import: 'default' });

/** Uma nota por arquivo; o nome do arquivo é o número da versão. Mais nova primeiro. */
export const RELEASE_NOTES: readonly ReleaseNote[] = Object.entries(files)
  .map(([path, content]) => ({
    version: path.replace('./notes/', '').replace('.json', ''),
    ...releaseNoteSchema.parse(content),
  }))
  .sort((a, b) => compareVersions(b.version, a.version));
