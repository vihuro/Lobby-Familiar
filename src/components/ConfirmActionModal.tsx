import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';

export interface PendingConfirmAction {
  kind: 'toggle-status' | 'delete-row';
  title: string;
  subtitle: string;
  warningText: string;
  extraWarning?: string;
  requireConfirmWord?: string;
  confirmLabel: string;
  tone: 'indigo' | 'danger';
  details: Array<{ label: string; value: string }>;
  onConfirm: () => Promise<void>;
}

interface ConfirmActionModalProps {
  action: PendingConfirmAction | null;
  onClose: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  action,
  onClose,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmInput, setConfirmInput] = useState('');

  useEffect(() => {
    setConfirmInput('');
    setError(null);
    setSubmitting(false);
  }, [action]);

  if (!action) return null;

  const requiredWord = action.requireConfirmWord?.trim().toUpperCase() || '';
  const isWordSatisfied =
    !requiredWord || confirmInput.trim().toUpperCase() === requiredWord;

  const handleConfirm = async () => {
    if (!isWordSatisfied) return;
    setSubmitting(true);
    setError(null);
    try {
      await action.onConfirm();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao executar a alteração na base de dados.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isDanger = action.tone === 'danger';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-action-title"
        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="confirm-action-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {action.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{action.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          <div
            className={`p-3.5 rounded-lg border flex items-start gap-3 text-xs ${
              isDanger
                ? 'bg-rose-50 dark:bg-rose-950/45 border-rose-200 dark:border-rose-800/60 text-rose-950 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/45 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200'
            }`}
          >
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                isDanger
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
            <p>{action.warningText}</p>
          </div>

          {action.extraWarning && (
            <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-amber-950 dark:text-amber-200 flex items-start gap-3 text-xs">
              <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="font-medium">{action.extraWarning}</p>
            </div>
          )}

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {action.details.map((row) => (
              <div
                key={row.label}
                className="px-4 py-2.5 flex justify-between gap-4"
              >
                <span className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 text-right font-mono tabular-nums break-words">
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          {requiredWord && (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
              <label
                htmlFor="confirm-delete-word"
                className="block font-semibold text-slate-800 dark:text-slate-200"
              >
                Confirmação de segurança: digite{' '}
                <span className="font-mono text-rose-700 dark:text-rose-400">{requiredWord}</span>{' '}
                para liberar a exclusão
              </label>
              <input
                id="confirm-delete-word"
                type="text"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                disabled={submitting}
                autoComplete="off"
                placeholder={`Digite ${requiredWord}`}
                className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800/60 text-xs text-red-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={submitting || !isWordSatisfied}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors ${
                isDanger
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Validando e aplicando...
                </>
              ) : isDanger ? (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  {action.confirmLabel}
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  {action.confirmLabel}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
