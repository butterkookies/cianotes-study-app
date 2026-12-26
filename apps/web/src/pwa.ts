/**
 * Offline-first PWA helpers: persistent storage opt-in and quiet service-worker registration.
 * Zero /api/* responses are cached in CacheStorage (handled via workbox navigateFallbackDenylist & NetworkOnly).
 */
let persistentStorageRequested = false;

export async function requestPersistentStorage(): Promise<boolean> {
  if (persistentStorageRequested) return false;
  persistentStorageRequested = true;
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function registerOfflinePwa(
  onUpdateReady?: (registration: ServiceWorkerRegistration) => void,
): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    !import.meta.env.PROD ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    if (registration.waiting) {
      onUpdateReady?.(registration);
    }
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          onUpdateReady?.(registration);
        }
      });
    });
    return registration;
  } catch {
    return null;
  }
}

export function applyPendingPwaUpdate(registration: ServiceWorkerRegistration): void {
  const waiting = registration.waiting;
  if (!waiting) {
    return;
  }

  let reloaded = false;
  const handleControllerChange = () => {
    if (reloaded) return;
    reloaded = true;
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.addEventListener) {
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange, {
      once: true,
    });
  }

  waiting.postMessage({ type: 'SKIP_WAITING' });
}
