import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, Divider, Input, TabStrip, type TabItem } from '@cianotes/design-system';
import { X } from 'lucide-react';
import {
  signInWithEmail,
  signUpWithEmail,
  type AuthSessionPayload,
} from './authClient.js';

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  apiAvailable: boolean;
  authMode?: 'better-auth' | 'local';
  session: AuthSessionPayload | null;
  onSignedIn: (session: AuthSessionPayload) => void | Promise<void>;
  onSignOutAndWipe: () => void | Promise<void>;
}

type AuthTab = 'sign-in' | 'sign-up';

const AUTH_TABS: readonly TabItem<AuthTab>[] = [
  { id: 'sign-in', label: 'Sign In' },
  { id: 'sign-up', label: 'Create Account' },
];

export function AuthModal({
  open,
  onClose,
  apiAvailable,
  authMode,
  session,
  onSignedIn,
  onSignOutAndWipe,
}: AuthModalProps): React.JSX.Element | null {
  const [tab, setTab] = useState<AuthTab>('sign-in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword('');
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setStatusMsg(null);
  }, [open, tab]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }
    if (tab === 'sign-up' && !name.trim()) {
      setErrorMsg('Enter your display name to create an account.');
      return;
    }

    setBusy(true);
    try {
      const nextSession =
        tab === 'sign-up'
          ? await signUpWithEmail({ email: trimmedEmail, password, name: name.trim() })
          : await signInWithEmail({ email: trimmedEmail, password });
      setPassword('');
      await onSignedIn(nextSession);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach authentication server.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onSignOutAndWipe();
      setStatusMsg('Signed out and cleared local account storage.');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-out encountered an error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        backgroundColor: 'var(--cia-scrim)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Account and Sync"
        style={{
          width: '100%',
          maxWidth: 420,
          maxHeight: '92vh',
          backgroundColor: 'var(--cia-bg-surface-elevated)',
          color: 'var(--cia-text-primary)',
          border: '1px solid var(--cia-border-strong)',
          borderRadius: 'var(--cia-radius-md)',
          boxShadow: 'var(--cia-shadow-sheet)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface)',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600, fontFamily: 'var(--cia-font-serif)' }}>
                Account & Sync
              </h2>
              {authMode && <Badge>{authMode === 'local' ? 'Local API' : 'Synced'}</Badge>}
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--cia-text-muted)' }}>
              {session ? 'Multi-device stationery desk active.' : 'Sign in to sync across devices.'}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close Account dialog"
          >
            <X size={14} strokeWidth={1.75} />
          </Button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                border: '1px solid var(--cia-accent-crimson)',
                borderRadius: 'var(--cia-radius-xs)',
                backgroundColor: 'var(--cia-accent-crimson-tint)',
                color: 'var(--cia-accent-crimson)',
                fontSize: 12,
              }}
            >
              {errorMsg}
            </div>
          )}

          {statusMsg && !errorMsg && (
            <div
              role="status"
              style={{
                padding: '8px 10px',
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-xs)',
                backgroundColor: 'var(--cia-bg-surface-subtle)',
                color: 'var(--cia-text-secondary)',
                fontSize: 12,
              }}
            >
              {statusMsg}
            </div>
          )}

          {session ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  padding: 12,
                  border: '1px solid var(--cia-border-hairline)',
                  borderRadius: 'var(--cia-radius-xs)',
                  backgroundColor: 'var(--cia-bg-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{session.user.name}</span>
                  <Badge variant={session.user.emailVerified ? 'ok' : 'neutral'}>
                    {session.user.emailVerified ? 'Verified' : 'Active'}
                  </Badge>
                </div>
                <div style={{ fontSize: 12, color: 'var(--cia-text-secondary)' }}>
                  {session.user.email}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 11.5, color: 'var(--cia-text-muted)', lineHeight: 1.5 }}>
                Signing out on a shared device removes this account&apos;s local IndexedDB database and OPFS blobs while leaving other local desks intact.
              </p>

              <Divider />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button variant="secondary" onClick={onClose} disabled={busy}>
                  Close
                </Button>
                <Button variant="danger" onClick={() => void handleSignOut()} disabled={busy}>
                  Sign Out & Wipe Local Data
                </Button>
              </div>
            </div>
          ) : (
            <>
              {!apiAvailable && (
                <div
                  role="status"
                  style={{
                    padding: '8px 10px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderRadius: 'var(--cia-radius-xs)',
                    backgroundColor: 'var(--cia-bg-surface-subtle)',
                    color: 'var(--cia-text-secondary)',
                    fontSize: 11.5,
                    lineHeight: 1.45,
                  }}
                >
                  Offline stationery desk mode is active. Start the CiaNotes API server to enable account sign-in and multi-device sync.
                </div>
              )}

              <TabStrip
                ariaLabel="Account mode"
                tabs={AUTH_TABS}
                activeId={tab}
                onChange={setTab}
                size="sm"
              />

              <form
                onSubmit={(e) => void handleSubmit(e)}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                {tab === 'sign-up' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                    <span style={{ color: 'var(--cia-text-secondary)' }}>Name</span>
                    <Input
                      type="text"
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      placeholder="Ada Lovelace"
                      aria-label="Name"
                    />
                  </label>
                )}

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  <span style={{ color: 'var(--cia-text-secondary)' }}>Email</span>
                  <Input
                    type="email"
                    autoFocus={tab === 'sign-in'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    placeholder="student@university.edu"
                    aria-label="Email"
                  />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  <span style={{ color: 'var(--cia-text-secondary)' }}>Password</span>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={tab === 'sign-up' ? 'new-password' : 'current-password'}
                    placeholder="At least 8 characters"
                    aria-label="Password"
                  />
                </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  <Button variant="ghost" onClick={onClose} disabled={busy}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy
                      ? tab === 'sign-up'
                        ? 'Creating...'
                        : 'Signing in...'
                      : tab === 'sign-up'
                        ? 'Create Account'
                        : 'Sign In'}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
