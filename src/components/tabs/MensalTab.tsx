import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  BankBalance,
  Installment,
  MonthlyProjection,
  RecurringCommitment,
  Transaction,
} from '../../types/finance';
import { formatShortActor } from '../../utils/auditAuthor';
import { splitBankAndBenefitBalances } from '../../utils/bankAccounts';
import { fmtBRL, normalizeText } from '../../utils/format';
import {
  computeMonthLedger,
  MonthLedgerResult,
  shouldIncludeUnlaunchedRecurrings,
} from '../../utils/monthlyLedger';
import { SpendingTypeLabel } from '../SpendingTypeLabel';

interface MensalTabProps {
  monthlyProjections: MonthlyProjection[];
  activeMonthIdx: number;
  onChangeMonthIdx: (idx: number) => void;
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  installments?: Installment[];
  bankBalances?: BankBalance[];
  onOpenAudit?: () => void;
  onOpenNewTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onRequestToggleStatus: (tx: Transaction) => void;
  onRequestDeleteTransaction: (tx: Transaction) => void;
  onRequestPayRecurring?: (rec: RecurringCommitment, monthLabel: string) => void;
  onEditRecurringForMonth?: (rec: RecurringCommitment, monthLabel: string) => void;
  onRequestDeleteRecurring?: (rec: RecurringCommitment) => void;
}

interface MonthlyEntryItem {
  id: string;
  desc: string;
  cat: string;
  meta: string;
  val: number;
  isPaid: boolean;
  isCartao: boolean;
  tx?: Transaction;
  recurring?: RecurringCommitment;
}

export const MensalTab: React.FC<MensalTabProps> = ({
  monthlyProjections,
  activeMonthIdx,
  onChangeMonthIdx,
  transactions,
  recurrings,
  installments = [],
  bankBalances = [],
  onOpenAudit,
  onOpenNewTransaction,
  onEditTransaction,
  onRequestToggleStatus,
  onRequestDeleteTransaction,
  onRequestPayRecurring,
  onEditRecurringForMonth,
  onRequestDeleteRecurring,
}) => {
  const [entradasSearch, setEntradasSearch] = useState('');
  const [entradasStatus, setEntradasStatus] = useState<'todos' | 'CONFIRMADO' | 'PENDENTE'>('todos');
  const [saidasSearch, setSaidasSearch] = useState('');
  const [saidasStatus, setSaidasStatus] = useState<'todos' | 'CONFIRMADO' | 'PENDENTE' | 'CARTAO'>('todos');

  const safeIdx = Math.min(
    Math.max(0, activeMonthIdx),
    Math.max(0, monthlyProjections.length - 1)
  );
  const currentMonth = monthlyProjections[safeIdx];

  const { ledger, entradas, saidas, usingRecurringFallback } = useMemo<{
    ledger: MonthLedgerResult | null;
    entradas: MonthlyEntryItem[];
    saidas: MonthlyEntryItem[];
    usingRecurringFallback: boolean;
  }>(() => {
    if (!currentMonth) {
      return {
        ledger: null,
        entradas: [],
        saidas: [],
        usingRecurringFallback: false,
      };
    }

    const includeUnlaunched = shouldIncludeUnlaunchedRecurrings(
      currentMonth,
      transactions
    );
    const computedLedger = computeMonthLedger({
      monthLabel: currentMonth.label,
      transactions,
      recurrings,
      installments,
      includeUnlaunchedRecurrings: includeUnlaunched,
    });

    const toEntry = (
      item: (typeof computedLedger.effectiveIncomes)[number]
    ): MonthlyEntryItem => {
      const tx = item.matchedTx;
      const metaParts = [item.cat, item.via];
      if (!tx && item.recurring) metaParts.push('Conta fixa prevista');
      else if (!tx && item.cardStatement) metaParts.push('Fatura agrupada');
      return {
        id: item.id,
        desc: item.title,
        cat: item.cat,
        meta: metaParts.filter(Boolean).join(' · '),
        val: item.actualVal,
        isPaid: item.status === 'pago',
        isCartao: Boolean(item.cardStatement) || Boolean(tx?.isCartao),
        tx,
        recurring: item.recurring,
      };
    };

    return {
      ledger: computedLedger,
      entradas: computedLedger.effectiveIncomes.map(toEntry),
      saidas: computedLedger.effectiveExpenses.map(toEntry),
      usingRecurringFallback:
        computedLedger.monthTransactions.length === 0 &&
        (computedLedger.effectiveIncomes.length > 0 ||
          computedLedger.effectiveExpenses.length > 0),
    };
  }, [currentMonth, transactions, recurrings, installments]);

  const cashForecast = useMemo(() => {
    if (!currentMonth || !ledger || currentMonth.tipo !== 'Em Andamento') {
      return null;
    }
    const split = splitBankAndBenefitBalances(bankBalances);
    if (split.cashAccounts.length === 0) return null;
    const currentBank = split.cashTotal;
    const projectedEndCash =
      Math.round(
        (currentBank + ledger.receitasPendentes - ledger.despesasPendentes) *
          100
      ) / 100;
    return {
      currentBank,
      pendingIncomes: ledger.receitasPendentes,
      pendingExpenses: ledger.despesasPendentes,
      projectedEndCash,
    };
  }, [currentMonth, ledger, bankBalances]);

  const filteredEntradas = useMemo(() => {
    const q = normalizeText(entradasSearch);
    return entradas.filter((item) => {
      if (entradasStatus === 'CONFIRMADO' && !item.isPaid) return false;
      if (entradasStatus === 'PENDENTE' && item.isPaid) return false;
      if (q) {
        const hay = normalizeText(`${item.desc} ${item.meta} ${item.tx?.obsLimpa || ''}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entradas, entradasSearch, entradasStatus]);

  const filteredSaidas = useMemo(() => {
    const q = normalizeText(saidasSearch);
    return saidas.filter((item) => {
      if (saidasStatus === 'CARTAO') {
        if (!item.isCartao && !normalizeText(item.meta).includes('cartao')) {
          return false;
        }
      } else if (saidasStatus === 'CONFIRMADO' && !item.isPaid) {
        return false;
      } else if (saidasStatus === 'PENDENTE' && item.isPaid) {
        return false;
      }
      if (q) {
        const hay = normalizeText(`${item.desc} ${item.meta} ${item.tx?.obsLimpa || ''}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [saidas, saidasSearch, saidasStatus]);

  const filteredEntradasTotal = useMemo(
    () => Number(filteredEntradas.reduce((s, i) => s + i.val, 0).toFixed(2)),
    [filteredEntradas]
  );

  const filteredSaidasTotal = useMemo(
    () => Number(filteredSaidas.reduce((s, i) => s + i.val, 0).toFixed(2)),
    [filteredSaidas]
  );

  if (!currentMonth) {
    return (
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          Nenhuma competência mensal encontrada na planilha
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Adicione lançamentos ou verifique a aba Resumo Geral no Google Sheets.
        </p>
        <button
          type="button"
          onClick={onOpenNewTransaction}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Novo Lançamento
        </button>
      </section>
    );
  }

  const receitas = ledger ? ledger.totalReceitas : currentMonth.rec;
  const despesas = ledger ? ledger.totalDespesas : currentMonth.desp;
  const competenciaSaldo = Math.round((receitas - despesas) * 100) / 100;
  const hasVirada = Boolean(ledger && ledger.crossMonthOutflowsTotal > 0);
  const resultado = hasVirada ? ledger!.adjustedSaldoMes : competenciaSaldo;
  const fourthCardValue = cashForecast
    ? cashForecast.projectedEndCash
    : currentMonth.saldoAcumulado;

  const renderEntryRow = (item: MonthlyEntryItem, tone: 'in' | 'out') => {
    const tx = item.tx;
    return (
      <div
        key={item.id}
        className="px-4 sm:px-5 py-3 space-y-1.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug min-w-0 flex-1">
            {item.desc}
          </p>
          <span
            className={`text-xs sm:text-sm font-mono font-bold tabular-nums shrink-0 ${
              tone === 'in' || item.val < 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {fmtBRL(item.val)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {tone === 'out' && (
              <>
                <SpendingTypeLabel
                  cat={item.cat}
                  desc={item.desc}
                  via={tx?.via}
                  tipo={tx?.tipo || 'Despesa'}
                  obs={tx?.obsLimpa}
                  compact
                />
                <span className="text-slate-300 dark:text-slate-700">·</span>
              </>
            )}
            <span className="truncate">{item.meta}</span>
            {tx?.origem === 'EXPORTADO' && (
              <span
                title="Importado de extrato"
                className="inline-flex items-center text-slate-400 dark:text-slate-500"
              >
                <Lock className="w-2.5 h-2.5" />
              </span>
            )}
            {tx?.autor && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span
                  title={`Lançado por: ${tx.autor}`}
                  className="text-slate-600 dark:text-slate-300 font-medium"
                >
                  {formatShortActor(tx.autor)}
                </span>
              </>
            )}
          </div>

          {tx && tx.sheetRowNumber > 0 ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onRequestToggleStatus(tx)}
                title="Alternar status entre Pago/Confirmado e Pendente"
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                  tx.statusEnum === 'CONFIRMADO'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    : tx.statusEnum === 'PENDENTE'
                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                      : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50'
                }`}
              >
                {tx.statusEnum === 'CONFIRMADO'
                  ? tone === 'in'
                    ? 'Recebido'
                    : 'Pago'
                  : 'Pendente'}
              </button>
              <button
                type="button"
                onClick={() => onEditTransaction(tx)}
                title="Editar lançamento"
                aria-label={`Editar ${tx.desc}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              {tx.origem === 'MANUAL' && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteTransaction(tx)}
                  title="Excluir lançamento manual"
                  aria-label={`Excluir ${tx.desc}`}
                  className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : item.recurring && currentMonth ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {onRequestPayRecurring && (
                <button
                  type="button"
                  onClick={() =>
                    onRequestPayRecurring(item.recurring!, currentMonth.label)
                  }
                  className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors shrink-0"
                >
                  {tone === 'in' ? 'Confirmar entrada' : 'Marcar pago'}
                </button>
              )}
              {onEditRecurringForMonth && (
                <button
                  type="button"
                  onClick={() =>
                    onEditRecurringForMonth(item.recurring!, currentMonth.label)
                  }
                  title={`Ajustar valor/detalhes só para ${currentMonth.label}`}
                  aria-label={`Ajustar ${item.desc} só para ${currentMonth.label}`}
                  className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              {onRequestDeleteRecurring && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteRecurring(item.recurring!)}
                  title="Excluir conta fixa"
                  aria-label={`Excluir conta fixa ${item.desc}`}
                  className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${
                item.isPaid
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                  : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
              }`}
            >
              {item.isPaid
                ? tone === 'in'
                  ? 'Recebido'
                  : 'Pago'
                : 'Previsto'}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Month Navigator Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onChangeMonthIdx(Math.max(0, safeIdx - 1))}
            disabled={safeIdx <= 0}
            aria-label="Mês anterior"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            value={safeIdx}
            onChange={(e) => onChangeMonthIdx(Number(e.target.value))}
            aria-label="Selecionar mês"
            className="flex-1 sm:flex-initial min-w-0 min-h-[40px] px-3 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600 capitalize"
          >
            {monthlyProjections.map((m, idx) => (
              <option key={`${m.id}-${idx}`} value={idx}>
                {m.label} ({m.tipo})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              onChangeMonthIdx(
                Math.min(monthlyProjections.length - 1, safeIdx + 1)
              )
            }
            disabled={safeIdx >= monthlyProjections.length - 1}
            aria-label="Próximo mês"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {currentMonth.tipo}
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span
              className={`font-semibold ${
                (cashForecast ? cashForecast.projectedEndCash : resultado) >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-rose-400'
              }`}
            >
              {cashForecast
                ? cashForecast.projectedEndCash >= 0
                  ? 'Caixa fecha no azul'
                  : 'Caixa fecha no vermelho'
                : resultado >= 0
                  ? 'Sobrou no mês'
                  : hasVirada
                    ? 'Virada consumiu o saldo'
                    : 'Gastou mais que entrou'}
            </span>
          </div>
          {onOpenAudit && (
            <button
              type="button"
              onClick={onOpenAudit}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Ver Raio-X
            </button>
          )}
        </div>
      </div>

      {/* 4 Summary Metrics (2x2 on mobile, 4-col on desktop) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div className="p-4 sm:p-5 border-b lg:border-b-0 border-r border-slate-200 dark:border-slate-800">
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            Entrou no mês
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {fmtBRL(receitas)}
          </p>
          {ledger && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Recebido: {fmtBRL(ledger.receitasRecebidas)}
            </p>
          )}
        </div>
        <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            Saiu no mês
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {fmtBRL(despesas)}
          </p>
          {ledger && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Pago: {fmtBRL(ledger.despesasPagas)} · Falta:{' '}
              {fmtBRL(ledger.despesasPendentes)}
            </p>
          )}
        </div>
        <div className="p-4 sm:p-5 border-r border-slate-200 dark:border-slate-800">
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {hasVirada ? 'Saldo do mês (ajustado)' : 'Saldo do mês'}
          </p>
          <p
            className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums truncate ${
              resultado >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-rose-400'
            }`}
          >
            {fmtBRL(resultado)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {hasVirada
              ? `Competência ${fmtBRL(competenciaSaldo)} − ${fmtBRL(ledger!.crossMonthOutflowsTotal)} de virada`
              : resultado >= 0
                ? 'Sobrou no mês'
                : 'Gastou mais que entrou'}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {cashForecast ? 'Caixa previsto (fim do mês)' : 'Saldo acumulado'}
          </p>
          <p
            className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums truncate ${
              fourthCardValue >= 0
                ? cashForecast
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-indigo-700 dark:text-indigo-400'
                : 'text-red-600 dark:text-rose-400'
            }`}
          >
            {fmtBRL(fourthCardValue)}
          </p>
          {cashForecast && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Em conta {fmtBRL(cashForecast.currentBank)} + a receber − a pagar
            </p>
          )}
        </div>
      </div>

      {usingRecurringFallback && (entradas.length > 0 || saidas.length > 0) && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Mostrando suas <strong>Contas Fixas</strong> previstas para este mês
          futuro.
        </p>
      )}

      {/* Side-by-side Entradas & Saídas with dedicated filters */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2 capitalize min-w-0 truncate">
                <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                Entradas ({currentMonth.label})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {fmtBRL(filteredEntradasTotal)}
                </strong>
              </span>
            </div>

            {entradas.length > 0 && (
              <div className="space-y-2 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={entradasSearch}
                    onChange={(e) => setEntradasSearch(e.target.value)}
                    placeholder="Buscar entrada..."
                    className="w-full min-h-[38px] pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  {entradasSearch && (
                    <button
                      type="button"
                      onClick={() => setEntradasSearch('')}
                      aria-label="Limpar busca de entradas"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 sm:inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] shrink-0">
                  {(
                    [
                      { id: 'todos', label: 'Todas' },
                      { id: 'CONFIRMADO', label: 'Recebidas' },
                      { id: 'PENDENTE', label: 'A receber' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEntradasStatus(opt.id)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                        entradasStatus === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {filteredEntradas.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              {entradas.length === 0
                ? 'Nenhuma entrada registrada para este mês.'
                : 'Nenhuma entrada corresponde ao filtro.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
              {filteredEntradas.map((item) => renderEntryRow(item, 'in'))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2 capitalize min-w-0 truncate">
                <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-rose-400 shrink-0" />
                Saídas ({currentMonth.label})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                <strong className="text-slate-900 dark:text-slate-100">
                  {fmtBRL(filteredSaidasTotal)}
                </strong>
              </span>
            </div>

            {saidas.length > 0 && (
              <div className="space-y-2 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={saidasSearch}
                    onChange={(e) => setSaidasSearch(e.target.value)}
                    placeholder="Buscar saída..."
                    className="w-full min-h-[38px] pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  {saidasSearch && (
                    <button
                      type="button"
                      onClick={() => setSaidasSearch('')}
                      aria-label="Limpar busca de saídas"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 sm:inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] shrink-0">
                  {(
                    [
                      { id: 'todos', label: 'Todas' },
                      { id: 'CONFIRMADO', label: 'Pagas' },
                      { id: 'PENDENTE', label: 'Falta' },
                      { id: 'CARTAO', label: 'Cartão' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSaidasStatus(opt.id)}
                      className={`min-h-[32px] px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                        saidasStatus === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {filteredSaidas.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
              {saidas.length === 0
                ? 'Nenhuma saída registrada para este mês.'
                : 'Nenhuma saída corresponde ao filtro.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
              {filteredSaidas.map((item) => renderEntryRow(item, 'out'))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
