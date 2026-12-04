import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { RecurringCommitment } from '../../types/finance';
import { fmtBRL } from '../../utils/format';
import { SpendingTypeLabel } from '../SpendingTypeLabel';

interface RecorrentesTabProps {
  recurrings: RecurringCommitment[];
  onOpenNewRecurring: () => void;
  onEditRecurring?: (rec: RecurringCommitment) => void;
  onDeleteRecurring?: (rec: RecurringCommitment) => void;
}

export const RecorrentesTab: React.FC<RecorrentesTabProps> = ({
  recurrings,
  onOpenNewRecurring,
  onEditRecurring,
  onDeleteRecurring,
}) => {
  const [search, setSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'todos' | 'Receita' | 'Despesa'>(
    'todos'
  );

  const totals = useMemo(() => {
    const receitas = recurrings
      .filter((r) => r.tipo === 'Receita')
      .reduce((a, b) => a + b.val, 0);
    const despesas = recurrings
      .filter((r) => r.tipo === 'Despesa')
      .reduce((a, b) => a + b.val, 0);
    return {
      receitas,
      despesas,
      saldo: receitas - despesas,
    };
  }, [recurrings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recurrings.filter((r) => {
      if (tipoFilter !== 'todos' && r.tipo !== tipoFilter) return false;
      if (
        q &&
        !(
          r.desc.toLowerCase().includes(q) ||
          r.cat.toLowerCase().includes(q) ||
          r.via.toLowerCase().includes(q) ||
          r.obs.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [recurrings, search, tipoFilter]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Receitas Recorrentes / Mês</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {fmtBRL(totals.receitas)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Despesas Fixas / Mês</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {fmtBRL(totals.despesas)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Margem Fixa Mensal</p>
          <p
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              totals.saldo >= 0
                ? 'text-indigo-700 dark:text-indigo-400'
                : 'text-red-600 dark:text-rose-400'
            }`}
          >
            {fmtBRL(totals.saldo)}
          </p>
        </div>
      </div>

      {/* Filters & Action */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar compromisso recorrente, categoria ou conta..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['todos', 'Receita', 'Despesa'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTipoFilter(t)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tipoFilter === t
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {t === 'todos' ? 'Todos' : `${t}s`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenNewRecurring}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Recorrente
          </button>
        </div>
      </div>

      {/* Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Nenhum compromisso recorrente encontrado
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adicione receitas ou despesas fixas mensais para projetar automaticamente seus próximos meses.
            </p>
            <button
              type="button"
              onClick={onOpenNewRecurring}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar Recorrente
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="py-3 pl-5 pr-3">Descrição</th>
                  <th className="py-3 px-3 hidden md:table-cell">Tipo de gasto</th>
                  <th className="py-3 px-3 hidden sm:table-cell">
                    Entidade · Meio
                  </th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">
                    Dia
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    Valor Mensal
                  </th>
                  {(onEditRecurring || onDeleteRecurring) && (
                    <th className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                      Ações
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <td className="py-3 pl-5 pr-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{item.desc}</p>
                      <div className="md:hidden mt-1">
                        <SpendingTypeLabel
                          cat={item.cat}
                          desc={item.desc}
                          via={item.via}
                          tipo={item.tipo}
                          compact
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <span
                          className={
                            item.tipo === 'Receita'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-red-600 dark:text-rose-400 font-medium'
                          }
                        >
                          {item.tipo}
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span>{item.status}</span>
                        {item.obs && (
                          <>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                            <span>{item.obs}</span>
                          </>
                        )}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300 hidden md:table-cell">
                      <div className="space-y-0.5">
                        <SpendingTypeLabel
                          cat={item.cat}
                          desc={item.desc}
                          via={item.via}
                          tipo={item.tipo}
                        />
                        {item.cat && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.cat}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 hidden sm:table-cell whitespace-nowrap">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {item.ent}
                      </span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                      <span>{item.via}</span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {item.diaVencimento}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        item.tipo === 'Receita'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {item.tipo === 'Receita' ? '+ ' : '- '}
                      {fmtBRL(item.val)}
                    </td>
                    {(onEditRecurring || onDeleteRecurring) && (
                      <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {onEditRecurring && (
                            <button
                              type="button"
                              onClick={() => onEditRecurring(item)}
                              title="Editar conta fixa (todos os meses)"
                              aria-label={`Editar ${item.desc}`}
                              className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onDeleteRecurring && (
                            <button
                              type="button"
                              onClick={() => onDeleteRecurring(item)}
                              title="Excluir conta fixa"
                              aria-label={`Excluir ${item.desc}`}
                              className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
