import React, { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { LiveSpreadsheetState } from '../../types/finance';
import { columnIndexToLetter } from '../../utils/tablePreview';
import { maskCurrencyText } from '../../utils/format';

interface PlanilhaAoVivoTabProps {
  liveSheet: LiveSpreadsheetState;
  isSyncing: boolean;
  onOpenSqliteManager?: () => void;
  onSyncNow: () => void;
}

export const PlanilhaAoVivoTab: React.FC<PlanilhaAoVivoTabProps> = ({
  liveSheet,
  isSyncing,
  onOpenSqliteManager,
  onSyncNow,
}) => {
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [searchRow, setSearchRow] = useState('');

  const safeTabIdx =
    activeTabIndex < liveSheet.tabs.length ? activeTabIndex : 0;
  const activeTab = liveSheet.tabs[safeTabIdx];

  const indexedRows = useMemo(() => {
    if (!activeTab) return [];
    const mapped = activeTab.rows
      .map((cells, idx) => ({ rowNumber: idx + 1, cells }))
      .filter((r) => r.cells.some((c) => c && c.trim() !== ''));

    const q = searchRow.trim().toLowerCase();
    if (!q) return mapped;
    return mapped.filter((r) =>
      r.cells.some((cell) => (cell || '').toLowerCase().includes(q))
    );
  }, [activeTab, searchRow]);

  const maxCols = useMemo(() => {
    return Math.min(
      16,
      Math.max(1, ...indexedRows.slice(0, 80).map((r) => r.cells.length))
    );
  }, [indexedRows]);

  return (
    <div className="space-y-5">
      {/* Connected Data Source Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Atualizado às {liveSheet.lastSyncedAt} · Visualização das tabelas do banco de dados
          </p>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {liveSheet.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {liveSheet.tabs.length} tabelas carregadas diretamente do banco de dados (para editar, use as abas Extrato, Contas ou Início)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
            />
            Recarregar Banco
          </button>
          {onOpenSqliteManager && (
            <button
              type="button"
              onClick={onOpenSqliteManager}
              className="px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Backup / Restaurar
            </button>
          )}
        </div>
      </div>

      {/* Table Selector + Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {liveSheet.tabs.map((tab, idx) => (
              <button
                key={tab.sheetId}
                type="button"
                onClick={() => {
                  setActiveTabIndex(idx);
                  setSearchRow('');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  safeTabIdx === idx
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.title}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchRow}
              onChange={(e) => setSearchRow(e.target.value)}
              placeholder="Buscar nesta tabela..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>
        </div>

        {indexedRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum registro encontrado nesta tabela.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                  <th className="py-2 pl-4 pr-2">#</th>
                  {Array.from({ length: maxCols }).map((_, cIdx) => (
                    <th key={cIdx} className="py-2 px-3 font-medium">
                      {columnIndexToLetter(cIdx)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {indexedRows.slice(0, 150).map((rowObj) => (
                  <tr
                    key={rowObj.rowNumber}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
                  >
                    <td className="py-2 pl-4 pr-2 font-mono text-[11px] text-slate-400 dark:text-slate-500 select-none whitespace-nowrap">
                      {rowObj.rowNumber}
                    </td>
                    {Array.from({ length: maxCols }).map((_, cIdx) => {
                      const val = rowObj.cells[cIdx] || '';
                      const looksNumeric = /R\$|%|\d,\d{2}/.test(val);
                      return (
                        <td
                          key={cIdx}
                          className={`py-1.5 px-2 whitespace-nowrap ${
                            looksNumeric ? 'text-right' : ''
                          }`}
                        >
                          <span
                            className={`inline-block px-1.5 py-0.5 max-w-[280px] truncate ${
                              looksNumeric ? 'font-mono tabular-nums' : ''
                            }`}
                          >
                            {val ? maskCurrencyText(val) : '—'}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
