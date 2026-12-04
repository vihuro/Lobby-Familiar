import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { AccountPlanRow, SheetTabData } from '../../types/finance';

interface PlanoContasTabProps {
  accountPlan: AccountPlanRow[];
  rawPlanTab?: SheetTabData;
}

export const PlanoContasTab: React.FC<PlanoContasTabProps> = ({
  accountPlan,
  rawPlanTab,
}) => {
  const [search, setSearch] = useState('');

  const filteredPlan = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accountPlan;
    return accountPlan.filter(
      (p) =>
        p.cod.toLowerCase().includes(q) ||
        p.conta.toLowerCase().includes(q) ||
        p.ent.toLowerCase().includes(q) ||
        p.tipo.toLowerCase().includes(q) ||
        p.fiscal.toLowerCase().includes(q)
    );
  }, [accountPlan, search]);

  const rawRows = useMemo(() => {
    if (!rawPlanTab) return [];
    return rawPlanTab.rows.filter((r) => r.some((c) => c && c.trim() !== ''));
  }, [rawPlanTab]);

  return (
    <div className="space-y-6">
      {accountPlan.length > 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Plano de Contas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {filteredPlan.length}{' '}
                {filteredPlan.length === 1
                  ? 'conta exibida'
                  : 'contas exibidas'}
              </p>
            </div>
            <div className="relative sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar código, conta ou regra fiscal..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="py-3 pl-5 pr-3 whitespace-nowrap">Código</th>
                  <th className="py-3 px-3">Conta / Categoria</th>
                  <th className="py-3 px-3 whitespace-nowrap">Entidade</th>
                  <th className="py-3 pl-3 pr-5">Tratamento Fiscal / Obs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPlan.map((row, idx) => (
                  <tr
                    key={`${row.cod}-${idx}`}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <td className="py-3 pl-5 pr-3 font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                      {row.cod}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {row.conta}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {row.ent}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-slate-600 dark:text-slate-400">
                      {row.fiscal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : rawRows.length > 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {rawPlanTab?.title || 'Plano de Contas'}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rawRows.slice(0, 120).map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="py-2.5 px-4 whitespace-nowrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Nenhuma aba de Plano de Contas encontrada
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Verifique todas as abas disponíveis em &ldquo;Planilha ao Vivo&rdquo;.
          </p>
        </section>
      )}
    </div>
  );
};
