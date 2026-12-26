import { invoke } from '@tauri-apps/api/core';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';

export const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'mailto:']);

export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function isAllowedOAuthCallbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'cianotes:' && parsed.host === 'auth' && parsed.pathname === '/callback') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      parsed.hostname === '127.0.0.1' &&
      parsed.port !== '' &&
      parsed.pathname === '/auth/callback'
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Opens Google OAuth in the OS default browser via tauri-plugin-opener
 * (never navigates the main Tauri WebView away from bundled local origin).
 */
export async function openExternalOAuthUrl(authUrl: string): Promise<void> {
  if (!isAllowedExternalUrl(authUrl) || !authUrl.startsWith('https://')) {
    throw new Error('Blocked non-HTTPS OAuth URL.');
  }
  await openUrl(authUrl);
}

export async function verifyOAuthCallbackOnHost(callbackUrl: string): Promise<boolean> {
  if (!isAllowedOAuthCallbackUrl(callbackUrl)) {
    return false;
  }
  return invoke<boolean>('validate_oauth_callback', { callbackUrl });
}

/**
 * Subscribes to OS deep-link OAuth callbacks and forwards only allowlisted URLs
 * verified by the Rust host command.
 */
export async function subscribeDesktopOAuthCallbacks(
  onValidCallback: (url: string) => void,
): Promise<() => void> {
  return onOpenUrl((urls) => {
    for (const rawUrl of urls) {
      if (!isAllowedOAuthCallbackUrl(rawUrl)) {
        continue;
      }
      void verifyOAuthCallbackOnHost(rawUrl)
        .then((valid) => {
          if (valid) {
            onValidCallback(rawUrl);
          }
        })
        .catch(() => {
          // Ignore rejected or unverifiable deep-link callbacks.
        });
    }
  });
}
