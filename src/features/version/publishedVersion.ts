import { z } from 'zod';

const publishedSchema = z.object({ version: z.string(), commit: z.string() });

export type VersionStatus = 'current' | 'outdated' | 'unknown';

/** Compara o que está aberto neste aparelho com o que está publicado no site. */
export async function checkPublishedVersion(
  open: { version: string; commit: string } = { version: __APP_VERSION__, commit: __APP_COMMIT__ },
  fetcher: typeof fetch = fetch,
): Promise<VersionStatus> {
  try {
    const response = await fetcher('/version.json', { cache: 'no-store' });
    if (!response.ok) return 'unknown';
    const published = publishedSchema.parse(await response.json());
    return published.version === open.version && published.commit === open.commit ? 'current' : 'outdated';
  } catch {
    return 'unknown';
  }
}

const SWAP_TIMEOUT_MS = 15_000;

/**
 * Busca a versão publicada e recarrega. O service worker entrega a página
 * guardada: sem esperar a troca dele, recarregar abriria a versão antiga.
 */
export async function updateApp(
  sw: ServiceWorkerContainer | undefined = navigator.serviceWorker,
  reload: () => void = () => window.location.reload(),
): Promise<void> {
  try {
    const registration = await sw?.getRegistration();
    if (sw && registration) {
      const swapped = new Promise<void>(resolve => {
        sw.addEventListener('controllerchange', () => resolve(), { once: true });
        setTimeout(resolve, SWAP_TIMEOUT_MS);
      });
      await registration.update();
      if (registration.installing ?? registration.waiting) await swapped;
    }
  } catch { /* sem rede ou sem service worker: recarrega mesmo assim */ }
  reload();
}
