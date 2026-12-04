import React, { useMemo, useState } from 'react';
import {
  Download,
  Lock,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Split,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Transaction } from '../../types/finance';
import { formatShortActor } from '../../utils/auditAuthor';
import { buildDbJsonExport } from '../../utils/financeEnums';
import { fmtBRL } from '../../utils/format';
import { SpendingTypeLabel } from '../SpendingTypeLabel';

interface LancamentosTabProps {
  transactions: Transaction[];
  onOpenNewTransaction: () => void;
  onOpenImportCsv: () => void;
  onOpenReceiptAnalyzer?: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onSplitTransaction?: (tx: Transaction) => void;
  onRequestToggleStatus: (tx: Transaction) => void;
  onRequestDeleteTransaction: (tx: Transaction) => void;
  onExportedJson?: (count: number) => void;
}

export const LancamentosTab: React.FC<LancamentosTabProps> = ({
  transactions,
  onOpenNewTransaction,
  onOpenImportCsv,
  onOpenReceiptAnalyzer,
  onEditTransaction,
  onSplitTransaction,
  onRequestToggleStatus,
  onRequestDeleteTransaction,
  onExportedJson,
}) => {
  const [search, setSearch] = useState('');
  const [compFilter, setCompFilter] = useState('todos');
  const [origemFilter, setOrigemFilter] = useState<
    'todos' | 'MANUAL' | 'EXPORTADO'
  >('todos');
  const [autorFilter, setAutorFilter] = useState('todos');
  const [entFilter, setEntFilter] = useState('todos');
  const [tipoFilter, setTipoFilter] = useState('todos');
  const [meioFilter, setMeioFilter] = useState<'todos' | 'cartao' | 'conta'>(
    'todos'
  );
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const availableComps = useMemo(() => {
    const map = new Map<string, string>();
    transactions.forEach((t) => {
      const key = t.compKey || t.comp;
      if (key && !map.has(key)) {
        map.set(key, t.comp || key);
      }
    });
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [transactions]);

  const availableAuthors = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach((t) => {
      if (t.autor) set.add(t.autor);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const activeAdvancedCount = useMemo(() => {
    let n = 0;
    if (origemFilter !== 'todos') n++;
    if (autorFilter !== 'todos') n++;
    if (entFilter !== 'todos') n++;
    if (meioFilter !== 'todos') n++;
    return n;
  }, [origemFilter, autorFilter, entFilter, meioFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((item) => {
      if (compFilter !== 'todos') {
        const itemKey = item.compKey || item.comp;
        if (itemKey !== compFilter) return false;
      }
      if (origemFilter !== 'todos' && item.origem !== origemFilter) return false;
      if (autorFilter !== 'todos' && item.autor !== autorFilter) return false;
      if (entFilter !== 'todos' && item.ent !== entFilter) return false;
      if (tipoFilter !== 'todos' && item.tipo !== tipoFilter) return false;
      if (meioFilter === 'cartao' && !item.isCartao) return false;
      if (meioFilter === 'conta' && item.isCartao) return false;
      if (
        q &&
        !(
          item.desc.toLowerCase().includes(q) ||
          item.cat.toLowerCase().includes(q) ||
          item.obs.toLowerCase().includes(q) ||
          item.via.toLowerCase().includes(q) ||
          (item.autor || '').toLowerCase().includes(q) ||
          (item.atualizadoPor || '').toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    transactions,
    search,
    compFilter,
    origemFilter,
    autorFilter,
    entFilter,
    tipoFilter,
    meioFilter,
  ]);

  const filteredBalance = useMemo(() => {
    return filtered.reduce((acc, x) => {
      if (x.tipo === 'Receita') return acc + x.val;
      if (x.tipo === 'Despesa') return acc - x.val;
      return acc;
    }, 0);
  }, [filtered]);

  const handleExportJson = () => {
    const payload = buildDbJsonExport(
      filtered.length > 0 ? filtered : transactions
    );
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lancamentos_padronizados_db.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onExportedJson?.(payload.records.length);
  };

  const resetAllFilters = () => {
    setSearch('');
    setCompFilter('todos');
    setTipoFilter('todos');
    setOrigemFilter('todos');
    setAutorFilter('todos');
    setEntFilter('todos');
    setMeioFilter('todos');
  };

  return (
    <div className="space-y-4">
      {/* Simplified Filter & Action Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        {/* Row 1: Search + Month + Quick Type Switch */}
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, categoria, banco ou cartão..."
              className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={compFilter}
              onChange={(e) => setCompFilter(e.target.value)}
              aria-label="Filtrar mês"
              className="flex-1 md:flex-initial min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 capitalize"
            >
              <option value="todos">Todos os meses</option>
              {availableComps.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              aria-expanded={showAdvancedFilters}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                showAdvancedFilters || activeAdvancedCount > 0
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>
                Filtros
                {activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Row 2: Quick Type Switch + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="grid grid-cols-3 sm:inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-1">
            {(
              [
                { id: 'todos', label: 'Tudo' },
                { id: 'Despesa', label: 'Saídas' },
                { id: 'Receita', label: 'Entradas' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTipoFilter(opt.id)}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tipoFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {onOpenReceiptAnalyzer && (
              <button
                type="button"
                onClick={onOpenReceiptAnalyzer}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Comprovante IA
              </button>
            )}

            <button
              type="button"
              onClick={onOpenImportCsv}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              Importar CSV
            </button>

            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo lançamento
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Filters */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={meioFilter}
              onChange={(e) =>
                setMeioFilter(e.target.value as 'todos' | 'cartao' | 'conta')
              }
              aria-label="Filtrar meio de pagamento"
              className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="todos">Conta e Cartão</option>
              <option value="cartao">Só Cartão de Crédito</option>
              <option value="conta">Só Conta / Pix / Débito</option>
            </select>

            <select
              value={entFilter}
              onChange={(e) => setEntFilter(e.target.value)}
              aria-label="Filtrar PF ou PJ"
              className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="todos">PF e PJ</option>
              <option value="PF">Só PF</option>
              <option value="PJ">Só PJ</option>
              <option value="Neutra">Neutra</option>
            </select>

            <select
              value={origemFilter}
              onChange={(e) =>
                setOrigemFilter(
                  e.target.value as 'todos' | 'MANUAL' | 'EXPORTADO'
                )
              }
              aria-label="Filtrar origem"
              className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              <option value="todos">Todas origens</option>
              <option value="MANUAL">Lançado manualmente</option>
              <option value="EXPORTADO">Importado de extrato</option>
            </select>

            {availableAuthors.length > 0 && (
              <select
                value={autorFilter}
                onChange={(e) => setAutorFilter(e.target.value)}
                aria-label="Filtrar por quem lançou"
                className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value="todos">Todos os usuários</option>
                {availableAuthors.map((a) => (
                  <option key={a} value={a}>
                    Por: {formatShortActor(a)}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleExportJson}
              title="Exportar lançamentos em formato JSON"
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar JSON
            </button>

            {(activeAdvancedCount > 0 ||
              search ||
              compFilter !== 'todos' ||
              tipoFilter !== 'todos') && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center justify-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
        )}

        {/* Quiet Summary Line */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {filtered.length}{' '}
            {filtered.length === 1 ? 'lançamento' : 'lançamentos'}
          </span>
          <span className="font-medium text-slate-600 dark:text-slate-400">
            Saldo filtrado:{' '}
            <strong
              className={`font-mono tabular-nums ${
                filteredBalance >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-rose-400'
              }`}
            >
              {fmtBRL(filteredBalance)}
            </strong>
          </span>
        </div>
      </div>

      {/* Ledger List (Mobile Cards + Desktop Table) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Nenhum lançamento encontrado
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ajuste os filtros acima ou registre um novo lançamento.
            </p>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo lançamento
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Card Rows (Zero horizontal scroll!) */}
            <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((item) => {
                const isEstorno = item.tipo === 'Despesa' && item.val < 0;
                const isIncome = item.tipo === 'Receita' || isEstorno;
                const typeColor = isIncome
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : item.tipo === 'Despesa'
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400';
                const prefix = isIncome
                  ? '+ '
                  : item.tipo === 'Despesa'
                    ? '- '
                    : '';

                return (
                  <div key={item.id} className="px-4 py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug min-w-0 flex-1">
                        {item.desc}
                      </p>
                      <span
                        className={`text-sm font-mono font-bold tabular-nums shrink-0 ${typeColor}`}
                      >
                        {prefix}
                        {fmtBRL(Math.abs(item.val))}
                      </span>
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                      <SpendingTypeLabel
                        cat={item.cat}
                        desc={item.desc}
                        via={item.via}
                        tipo={item.tipo}
                        obs={item.obsLimpa}
                        compact
                      />
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span>{item.data}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span>{item.cat}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span
                        className={
                          item.isCartao
                            ? 'text-indigo-700 dark:text-indigo-400 font-medium'
                            : ''
                        }
                      >
                        {item.via}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onRequestToggleStatus(item)}
                        className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                          item.statusEnum === 'CONFIRMADO'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                            : item.statusEnum === 'PENDENTE'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {item.statusEnum === 'CONFIRMADO'
                          ? isIncome
                            ? 'Recebido'
                            : 'Pago'
                          : 'Pendente'}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onEditTransaction(item)}
                          aria-label={`Editar ${item.desc}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {item.origem === 'MANUAL' && onSplitTransaction && (
                          <button
                            type="button"
                            onClick={() => onSplitTransaction(item)}
                            title="Separar em 2 ou mais contas"
                            aria-label={`Separar ${item.desc}`}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                          >
                            <Split className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {item.origem === 'MANUAL' ? (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteTransaction(item)}
                            aria-label={`Excluir ${item.desc}`}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900 text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span
                            title="Importado de extrato (protegido contra exclusão)"
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-300 dark:text-slate-600"
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop High-Density Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-3 pl-5 pr-3 whitespace-nowrap">Data</th>
                    <th className="py-3 px-3">Descrição</th>
                    <th className="py-3 px-3 hidden md:table-cell">
                      Tipo / Categoria
                    </th>
                    <th className="py-3 px-3">Conta / Cartão</th>
                    <th className="py-3 px-3 hidden lg:table-cell">Status</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      Valor
                    </th>
                    <th className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((item) => {
                    const isEstorno = item.tipo === 'Despesa' && item.val < 0;
                    const isIncome = item.tipo === 'Receita' || isEstorno;
                    const typeColor = isIncome
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : item.tipo === 'Despesa'
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400';
                    const prefix = isIncome
                      ? '+ '
                      : item.tipo === 'Despesa'
                        ? '- '
                        : '';
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap align-top">
                          {item.data}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {item.desc}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span
                              className={
                                isIncome
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : item.tipo === 'Despesa'
                                    ? 'text-red-600 dark:text-rose-400 font-medium'
                                    : 'text-slate-500 dark:text-slate-400 font-medium'
                              }
                            >
                              {isEstorno
                                ? 'Estorno'
                                : isIncome
                                  ? 'Entrada'
                                  : 'Saída'}
                            </span>
                            <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                            <span className="capitalize">{item.comp}</span>
                            {item.autor && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span
                                  title={`Lançado por: ${item.autor}`}
                                  className="text-slate-600 dark:text-slate-300 font-medium"
                                >
                                  {formatShortActor(item.autor)}
                                </span>
                              </>
                            )}
                            {(item.obsLimpa ?? item.obs) && (
                              <>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span>{item.obsLimpa ?? item.obs}</span>
                              </>
                            )}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300 hidden md:table-cell align-top">
                          <div className="space-y-0.5">
                            <SpendingTypeLabel
                              cat={item.cat}
                              desc={item.desc}
                              via={item.via}
                              tipo={item.tipo}
                              obs={item.obsLimpa}
                              compact
                              className="text-[11px]"
                            />
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {item.cat}
                            </p>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400 align-top whitespace-nowrap">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {item.ent}
                          </span>
                          <span className="mx-1.5 text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span
                            className={
                              item.isCartao
                                ? 'text-indigo-700 dark:text-indigo-400 font-medium'
                                : ''
                            }
                          >
                            {item.via}
                          </span>
                        </td>
                        <td className="py-3 px-3 hidden lg:table-cell align-top whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onRequestToggleStatus(item)}
                            title="Clique para alternar entre Pago/Recebido e Pendente"
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                              item.statusEnum === 'CONFIRMADO'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                                : item.statusEnum === 'PENDENTE'
                                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                  : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50'
                            }`}
                          >
                            {item.statusEnum === 'CONFIRMADO'
                              ? isIncome
                                ? 'Recebido'
                                : 'Pago'
                              : 'Pendente'}
                          </button>
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top ${typeColor}`}
                        >
                          {prefix}
                          {fmtBRL(Math.abs(item.val))}
                        </td>
                        <td className="py-2.5 pl-2 pr-5 text-right whitespace-nowrap align-top">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditTransaction(item)}
                              title="Editar lançamento"
                              aria-label={`Editar ${item.desc}`}
                              className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {item.origem === 'MANUAL' && onSplitTransaction && (
                              <button
                                type="button"
                                onClick={() => onSplitTransaction(item)}
                                title="Separar em 2 ou mais contas"
                                aria-label={`Separar ${item.desc}`}
                                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                              >
                                <Split className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {item.origem === 'MANUAL' ? (
                              <button
                                type="button"
                                onClick={() => onRequestDeleteTransaction(item)}
                                title="Excluir lançamento manual"
                                aria-label={`Excluir ${item.desc}`}
                                className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span
                                title="Registro importado de extrato (protegido contra exclusão)"
                                className="p-1.5 text-slate-300 dark:text-slate-600 inline-flex"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
