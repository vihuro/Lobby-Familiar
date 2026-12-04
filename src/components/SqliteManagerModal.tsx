import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SqliteStatusSummary } from '../services/sqliteClient';

interface SqliteManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sqliteStatus: SqliteStatusSummary | null;
  onDownloadBackup: () => Promise<void>;
  onRestoreBackup: (backupJson: Record<string, unknown>) => Promise<{
    accountsCount: number;
    transactionsCount: number;
    recurringsCount: number;
    installmentsCount: number;
  }>;
  onClearAllData: () => Promise<void>;
  onResetAndRestartOnboarding?: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
}

export const SqliteManagerModal: React.FC<SqliteManagerModalProps> = ({
  isOpen,
  onClose,
  sqliteStatus,
  onDownloadBackup,
  onRestoreBackup,
  onClearAllData,
  onResetAndRestartOnboarding,
  onRefreshStatus,
}) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Ocorreu um erro ao executar a operação.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    await runAction('restore', async () => {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await onRestoreBackup(parsed);
      setFeedback({
        tone: 'ok',
        text: `Backup restaurado: ${res.transactionsCount} lançamentos, ${res.accountsCount} contas, ${res.recurringsCount} fixas e ${res.installmentsCount} parcelamentos.`,
      });
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Banco de Dados e Backup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Base isolada em nuvem da sua conta, exportação e restauração JSON
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Status Header */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Registros na sua base dedicada
            </span>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runAction('refresh', onRefreshStatus)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${busyAction === 'refresh' ? 'animate-spin' : ''}`}
              />
              Atualizar contagem
            </button>
          </div>

          {/* Counts */}
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Contas', value: sqliteStatus?.accountsCount ?? 0 },
              {
                label: 'Lançamentos',
                value: sqliteStatus?.transactionsCount ?? 0,
              },
              { label: 'Fixas', value: sqliteStatus?.recurringsCount ?? 0 },
              {
                label: 'Parcelas',
                value: sqliteStatus?.installmentsCount ?? 0,
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-center"
              >
                <p className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {stat.value}
                </p>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>

          {/* Backup & Restore */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Backup e Restauração (JSON)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Todos os dados ficam salvos automaticamente no banco de dados em
                nuvem. Use o backup JSON sempre que quiser guardar uma cópia no
                seu computador ou restaurar registros.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  runAction('backup', async () => {
                    await onDownloadBackup();
                    setFeedback({
                      tone: 'ok',
                      text: 'Backup JSON gerado e baixado com sucesso.',
                    });
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {busyAction === 'backup' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Baixar backup (.json)
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleRestoreFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
              >
                {busyAction === 'restore' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Restaurar backup (.json)
              </button>
            </div>
          </div>

          {/* Clean Reset */}
          <div className="p-4 rounded-xl border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/30 dark:bg-rose-950/20 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Limpar registros da minha base
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Apaga todas as contas, lançamentos, contas fixas e parcelamentos
                da sua conta, mantendo o plano de contas padrão pronto para
                recomeçar do zero.
              </p>
            </div>

            {!confirmingClear ? (
              <div className="flex flex-wrap gap-2">
                {onResetAndRestartOnboarding && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runAction('restart', async () => {
                        await onResetAndRestartOnboarding();
                        onClose();
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 transition-colors disabled:opacity-50"
                  >
                    {busyAction === 'restart' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    Limpar tudo e refazer chat inicial
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction !== null || !sqliteStatus?.hasData}
                  onClick={() => {
                    setFeedback(null);
                    setConfirmingClear(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Zerar apenas registros
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 space-y-2.5 text-xs">
                <p className="text-rose-900 dark:text-rose-200 font-semibold">
                  Tem certeza? Essa ação apaga todos os seus lançamentos e
                  contas salvos na nuvem.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmingClear(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runAction('clear', async () => {
                        await onClearAllData();
                        setConfirmingClear(false);
                        setFeedback({
                          tone: 'ok',
                          text: 'Todos os registros foram removidos. Seu banco de dados está limpo.',
                        });
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                  >
                    {busyAction === 'clear' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    Confirmar limpeza
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Feedback banner */}
          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                feedback.tone === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
              }`}
            >
              {feedback.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
