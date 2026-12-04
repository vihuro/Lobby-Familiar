import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ThemePreference } from '../hooks/useThemePreference';

interface ThemeToggleProps {
  preference: ThemePreference;
  isDark: boolean;
  onChangePreference: (next: ThemePreference) => void;
  variant?: 'segmented' | 'compact';
}

const OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'light', label: 'Tema claro', shortLabel: 'Claro', icon: Sun },
  { id: 'dark', label: 'Tema escuro', shortLabel: 'Escuro', icon: Moon },
  {
    id: 'system',
    label: 'Seguir tema do dispositivo',
    shortLabel: 'Auto',
    icon: Monitor,
  },
];

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  preference,
  isDark,
  onChangePreference,
  variant = 'compact',
}) => {
  if (variant === 'segmented') {
    return (
      <div
        role="group"
        aria-label="Escolher tema da tela"
        className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
      >
        {OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = preference === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangePreference(opt.id)}
              title={opt.label}
              aria-label={opt.label}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  // Compact header control: segmented 3-icon switcher on sm+, single smart button on mobile
  const nextPref: ThemePreference =
    preference === 'system'
      ? isDark
        ? 'light'
        : 'dark'
      : preference === 'dark'
        ? 'light'
        : 'system';

  const currentMeta =
    OPTIONS.find((o) => o.id === preference) || OPTIONS[2];
  const CurrentIcon = currentMeta.icon;

  return (
    <>
      {/* Mobile single cycle button */}
      <button
        type="button"
        onClick={() => onChangePreference(nextPref)}
        title={`${currentMeta.label} (clique para alternar)`}
        aria-label={`Alternar tema (atual: ${currentMeta.shortLabel})`}
        className="sm:hidden inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors shrink-0"
      >
        <CurrentIcon className="w-4 h-4 shrink-0" />
      </button>

      {/* Desktop compact 3-way icon switcher */}
      <div
        role="group"
        aria-label="Tema da tela"
        className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
      >
        {OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = preference === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangePreference(opt.id)}
              title={opt.label}
              aria-label={opt.label}
              aria-pressed={active}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors ${
                active
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
            </button>
          );
        })}
      </div>
    </>
  );
};
