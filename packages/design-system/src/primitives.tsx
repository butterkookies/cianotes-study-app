import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { X } from 'lucide-react';

export type ThemeName = 'muji-light' | 'night-desk';

export interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (next: ThemeName) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(storageKey: string): ThemeName | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'muji-light' || raw === 'night-desk') return raw;
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
  return null;
}

export interface ThemeProviderProps {
  defaultTheme?: ThemeName;
  theme?: ThemeName;
  onThemeChange?: (next: ThemeName) => void;
  storageKey?: string;
  children: ReactNode;
}

export function ThemeProvider({
  defaultTheme = 'muji-light',
  theme: controlledTheme,
  onThemeChange,
  storageKey = 'cianotes-theme',
  children,
}: ThemeProviderProps): React.JSX.Element {
  const [internalTheme, setInternalTheme] = useState<ThemeName>(
    () => controlledTheme ?? readStoredTheme(storageKey) ?? defaultTheme,
  );

  const activeTheme = controlledTheme ?? internalTheme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', activeTheme);
    }
  }, [activeTheme]);

  const setTheme = useCallback(
    (next: ThemeName) => {
      if (controlledTheme === undefined) {
        setInternalTheme(next);
      }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, next);
        } catch {
          // Ignore storage write errors.
        }
      }
      onThemeChange?.(next);
    },
    [controlledTheme, onThemeChange, storageKey],
  );

  const toggleTheme = useCallback(() => {
    setTheme(activeTheme === 'muji-light' ? 'night-desk' : 'muji-light');
  }, [activeTheme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme: activeTheme, setTheme, toggleTheme }),
    [activeTheme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>
      <div className="cia-theme-root" data-theme={activeTheme}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  active?: boolean;
  iconOnly?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    active = false,
    iconOnly = false,
    type = 'button',
    className,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-active={active ? 'true' : undefined}
      className={cx(
        'cia-btn',
        variant !== 'secondary' ? `cia-btn--${variant}` : undefined,
        variant === 'secondary' && 'cia-btn--secondary',
        size === 'sm' && 'cia-btn--sm',
        iconOnly && 'cia-btn--icon',
        className,
      )}
      {...rest}
    />
  );
});

export interface RailProps extends HTMLAttributes<HTMLElement> {
  side?: 'left' | 'right' | 'top';
  width?: number | string;
  as?: 'aside' | 'nav' | 'header';
}

export function Rail({
  side = 'left',
  width,
  as: Tag = 'aside',
  className,
  style,
  ...rest
}: RailProps): React.JSX.Element {
  const computedStyle =
    side === 'top' || width === undefined
      ? style
      : { width: typeof width === 'number' ? `${width}px` : width, ...style };

  return (
    <Tag
      className={cx('cia-rail', `cia-rail--${side}`, className)}
      style={computedStyle}
      {...rest}
    />
  );
}

export interface DrawerProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  side?: 'left' | 'right';
  width?: number | string;
  children: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  width = 360,
  children,
  footer,
  ariaLabel,
}: DrawerProps): React.JSX.Element | null {
  useEffect(() => {
    if (!open || !onClose) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cx('cia-drawer-scrim', `cia-drawer-scrim--${side}`)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title ?? 'Drawer'}
        className={cx('cia-drawer', `cia-drawer--${side}`)}
        style={{ width: typeof width === 'number' ? `${width}px` : width }}
      >
        {(title !== undefined || onClose !== undefined) && (
          <div className="cia-drawer__header">
            <h2 className="cia-drawer__title">{title ?? ''}</h2>
            {onClose && (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={onClose}
                aria-label="Close drawer"
              >
                <X size={14} strokeWidth={1.75} />
              </Button>
            )}
          </div>
        )}
        <div className="cia-drawer__body">{children}</div>
        {footer && <div className="cia-drawer__footer">{footer}</div>}
      </div>
    </div>
  );
}

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface TabStripProps<T extends string = string> {
  tabs: readonly TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function TabStrip<T extends string = string>({
  tabs,
  activeId,
  onChange,
  ariaLabel = 'Tabs',
  size = 'md',
  className,
}: TabStripProps<T>): React.JSX.Element {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const enabled = tabs.filter((t) => !t.disabled);
    if (enabled.length === 0) return;
    const currentIdx = enabled.findIndex((t) => t.id === activeId);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (currentIdx + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = enabled.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const target = enabled[nextIdx];
      if (target) onChange(target.id);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cx('cia-tabstrip', className)}
    >
      {tabs.map((tab) => {
        const selected = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.id)}
            className={cx('cia-tab', size === 'sm' && 'cia-tab--sm')}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <>
                {' '}
                <span className="cia-tab__count">({tab.count})</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'crimson' | 'ok' | 'warn';
  tabular?: boolean;
}

export function Badge({
  variant = 'neutral',
  tabular = false,
  className,
  ...rest
}: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cx(
        'cia-badge',
        variant !== 'neutral' && `cia-badge--${variant}`,
        tabular && 'cia-tabular',
        className,
      )}
      {...rest}
    />
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx('cia-input', className)} {...rest} />;
});

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, ...rest },
  ref,
) {
  return <select ref={ref} className={cx('cia-select', className)} {...rest} />;
});

export interface DividerProps extends HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical';
}

export function Divider({
  orientation = 'horizontal',
  className,
  ...rest
}: DividerProps): React.JSX.Element {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cx('cia-divider', `cia-divider--${orientation}`, className)}
      {...rest}
    />
  );
}

export type SyncStatus = 'saved' | 'offline' | 'syncing';

export interface SyncStatusIndicatorProps {
  status: SyncStatus;
  className?: string;
}

const SYNC_LABELS: Record<SyncStatus, string> = {
  saved: 'Saved',
  offline: 'Offline · Saved locally',
  syncing: 'Syncing',
};

export function SyncStatusIndicator({
  status,
  className,
}: SyncStatusIndicatorProps): React.JSX.Element {
  return (
    <span
      className={cx('cia-sync', `cia-sync--${status}`, className)}
      role="status"
      aria-live="polite"
    >
      <span className="cia-sync__square" aria-hidden="true" />
      <span>{SYNC_LABELS[status]}</span>
    </span>
  );
}
