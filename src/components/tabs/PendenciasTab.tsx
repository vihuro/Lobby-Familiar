import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Landmark,
  Layers,
  Mic,
  Pencil,
  Plus,
  Receipt,
  Repeat,
  RotateCcw,
  Search,
  Sparkles,
  Split,
  Tag,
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
import { isVoicePendingProofNote } from '../../types/receipt';
import {
  looksLikeCombinedAccount,
  SplitTarget,
} from '../SplitTransactionModal';
import {
  fmtBRL,
  fmtPercent,
  normalizeText,
} from '../../utils/format';
import {
  FILTERABLE_SPENDING_TYPES,
  SpendingTypeId,
} from '../../utils/spendingTypes';
import { SpendingTypeLabel } from '../SpendingTypeLabel';
import { splitBankAndBenefitBalances } from '../../utils/bankAccounts';
import {
  ChecklistItem,
  computeMonthLedger,
  shouldIncludeUnlaunchedRecurrings,
} from '../../utils/monthlyLedger';

interface PendenciasTabProps {
  monthlyProjections: MonthlyProjection[];
  activeMonthIdx: number;
  onChangeMonthIdx: (idx: number) => void;
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  installments?: Installment[];
  bankBalances?: BankBalance[];
  onOpenAudit?: () => void;
  onRequestToggleStatus: (tx: Transaction) => void;
  onRequestPayRecurring: (rec: RecurringCommitment, monthLabel: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onRequestDeleteTransaction?: (tx: Transaction) => void;
  onRequestDeleteRecurring?: (rec: RecurringCommitment) => void;
  onOpenNewTransaction: () => void;
  onOpenNewRecurring: () => void;
  onOpenReceiptAnalyzer?: () => void;
  onSplitItem?: (target: SplitTarget) => void;
  onSyncPaidInvoiceItems?: (
    invoiceTitle: string,
    cardLabel: string,
    pendingTxs: Transaction[]
  ) => void;
}

export const PendenciasTab: React.FC<PendenciasTabProps> = ({
  monthlyProjections,
  activeMonthIdx,
  onChangeMonthIdx,
  transactions,
  recurrings,
  installments = [],
  bankBalances = [],
  onOpenAudit,
  onRequestToggleStatus,
  onRequestPayRecurring,
  onEditTransaction,
  onRequestDeleteTransaction,
  onRequestDeleteRecurring,
  onOpenNewTransaction,
  onOpenNewRecurring,
  onOpenReceiptAnalyzer,
  onSplitItem,
  onSyncPaidInvoiceItems,
}) => {
  const [viewMode, setViewMode] = useState<'ambos' | 'pendentes' | 'pagos'>(
    'ambos'
  );
  const [flowType, setFlowType] = useState<'Despesa' | 'Receita'>('Despesa');
  const [spendingTypeFilter, setSpendingTypeFilter] = useState<
    SpendingTypeId | 'todos'
  >('todos');
  const [search, setSearch] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>(
    {}
  );
  const [pendingSectionOpen, setPendingSectionOpen] = useState(true);
  const [paidSectionOpen, setPaidSectionOpen] = useState(true);

  const toggleCardExpanded = (itemId: string) => {
    setExpandedCards((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const monthsList = useMemo(() => {
    if (monthlyProjections.length > 0) {
      return monthlyProjections.map((m) => ({
        id: m.id,
        label: m.label,
        tipo: m.tipo,
      }));
    }
    const seen = new Map<string, string>();
    for (const tx of transactions) {
      const key = tx.compKey || normalizeText(tx.comp);
      if (key && !seen.has(key)) {
        seen.set(key, tx.comp);
      }
    }
    return Array.from(seen.entries()).map(([key, label]) => ({
      id: key,
      label,
      tipo: 'Em Andamento' as const,
    }));
  }, [monthlyProjections, transactions]);

  const safeIdx = Math.min(
    Math.max(0, activeMonthIdx),
    Math.max(0, monthsList.length - 1)
  );
  const currentMonth = monthsList[safeIdx];

  const monthLedger = useMemo(() => {
    if (!currentMonth) return null;
    const includeUnlaunched = shouldIncludeUnlaunchedRecurrings(
      currentMonth,
      transactions
    );
    return computeMonthLedger({
      monthLabel: currentMonth.label,
      transactions,
      recurrings,
      installments,
      includeUnlaunchedRecurrings: includeUnlaunched,
    });
  }, [currentMonth, transactions, recurrings, installments]);

  const checklist = useMemo<ChecklistItem[]>(
    () => monthLedger?.checklist ?? [],
    [monthLedger]
  );

  // Compute spending type counts for quick filtering (expenses only)
  const availableTypeFilters = useMemo(() => {
    const counts = new Map<SpendingTypeId, number>();
    for (const item of checklist) {
      if (item.tipo !== 'Despesa') continue;
      counts.set(
        item.spendingType.id,
        (counts.get(item.spendingType.id) || 0) + 1
      );
      if (item.cardStatement) {
        const innerTypes = new Set<SpendingTypeId>();
        item.cardStatement.subscriptions.forEach((s) =>
          innerTypes.add(s.spendingType.id)
        );
        item.cardStatement.expenses.forEach((e) =>
          innerTypes.add(e.spendingType.id)
        );
        innerTypes.forEach((tid) => {
          if (tid !== item.spendingType.id) {
            counts.set(tid, (counts.get(tid) || 0) + 1);
          }
        });
      }
    }
    return FILTERABLE_SPENDING_TYPES.filter((t) => (counts.get(t.id) || 0) > 0).map(
      (t) => ({ ...t, count: counts.get(t.id) || 0 })
    );
  }, [checklist]);

  const scopedItems = useMemo(() => {
    const q = normalizeText(search);
    return checklist.filter((item) => {
      if (item.isBenefit) return false;
      if (item.tipo !== flowType) return false;

      if (flowType === 'Despesa' && spendingTypeFilter !== 'todos') {
        const matchesDirect = item.spendingType.id === spendingTypeFilter;
        const matchesInsideCard = item.cardStatement
          ? item.cardStatement.subscriptions.some(
              (s) => s.spendingType.id === spendingTypeFilter
            ) ||
            item.cardStatement.expenses.some(
              (e) => e.spendingType.id === spendingTypeFilter
            )
          : false;
        if (!matchesDirect && !matchesInsideCard) return false;
      }

      if (q) {
        const hay = normalizeText(
          `${item.title} ${item.cat} ${item.via} ${item.ent} ${item.obs || ''} ${item.spendingType.label}`
        );
        const matchesDirect = hay.includes(q);
        const matchesInsideCard = item.cardStatement
          ? item.cardStatement.subscriptions.some((s) =>
              normalizeText(
                `${s.title} ${s.cat} ${s.via} ${s.spendingType.label}`
              ).includes(q)
            ) ||
            item.cardStatement.expenses.some((e) =>
              normalizeText(
                `${e.title} ${e.cat} ${e.spendingType.label}`
              ).includes(q)
            ) ||
            item.cardStatement.installments.some((inst) =>
              normalizeText(`${inst.desc} ${inst.cartao}`).includes(q)
            )
          : false;
        if (!matchesDirect && !matchesInsideCard) return false;
      }

      return true;
    });
  }, [checklist, flowType, search, spendingTypeFilter]);

  const pendingItems = useMemo(
    () => scopedItems.filter((i) => i.status !== 'pago'),
    [scopedItems]
  );

  const paidItems = useMemo(
    () => scopedItems.filter((i) => i.status === 'pago'),
    [scopedItems]
  );

  const summary = useMemo(() => {
    const allOfFlow = checklist.filter(
      (i) => i.tipo === flowType && !i.isBenefit
    );
    const paidList = allOfFlow.filter((i) => i.status === 'pago');
    const pendingList = allOfFlow.filter((i) => i.status !== 'pago');

    const totalVal = allOfFlow.reduce((s, i) => s + i.actualVal, 0);
    const paidVal = paidList.reduce((s, i) => s + i.actualVal, 0);
    const pendingVal = pendingList.reduce((s, i) => s + i.actualVal, 0);
    const pctVal = totalVal > 0 ? (paidVal / totalVal) * 100 : 100;

    const allExpenses = checklist.filter(
      (i) => i.tipo === 'Despesa' && !i.isBenefit
    );
    const pendingExpensesCount = allExpenses.filter(
      (i) => i.status !== 'pago'
    ).length;
    const allIncomes = checklist.filter(
      (i) => i.tipo === 'Receita' && !i.isBenefit
    );
    const pendingIncomesCount = allIncomes.filter(
      (i) => i.status !== 'pago'
    ).length;

    const cardInvoicesCount = allExpenses.filter((i) => i.cardStatement).length;
    const linkedSubsCount = allExpenses.reduce(
      (acc, i) => acc + (i.cardStatement?.subscriptions.length || 0),
      0
    );

    return {
      totalCount: allOfFlow.length,
      paidCount: paidList.length,
      pendingCount: pendingList.length,
      totalVal,
      paidVal,
      pendingVal,
      pctVal,
      isComplete: allOfFlow.length > 0 && pendingList.length === 0,
      pendingExpensesCount,
      pendingIncomesCount,
      incomesCount: allIncomes.length,
      cardInvoicesCount,
      linkedSubsCount,
    };
  }, [checklist, flowType]);

  const filteredPendingSum = useMemo(
    () => pendingItems.reduce((acc, i) => acc + i.actualVal, 0),
    [pendingItems]
  );
  const filteredPaidSum = useMemo(
    () => paidItems.reduce((acc, i) => acc + i.actualVal, 0),
    [paidItems]
  );

  const getItemDayNumber = (item: ChecklistItem): number | null => {
    const parseCandidate = (raw?: string | null): number | null => {
      if (!raw) return null;
      const s = raw.trim();
      if (!s) return null;
      const brDate = s.match(/^(\d{1,2})[/-]\d{1,2}[/-]\d{2,4}$/);
      if (brDate) {
        const d = parseInt(brDate[1], 10);
        return d >= 1 && d <= 31 ? d : null;
      }
      const isoDate = s.match(/^\d{4}-\d{1,2}-(\d{1,2})/);
      if (isoDate) {
        const d = parseInt(isoDate[1], 10);
        return d >= 1 && d <= 31 ? d : null;
      }
      const m = s.match(/\d+/);
      if (m) {
        const d = parseInt(m[0], 10);
        return d >= 1 && d <= 31 ? d : null;
      }
      return null;
    };
    return (
      parseCandidate(item.dueDay) ??
      parseCandidate(item.recurring?.diaVencimento) ??
      parseCandidate(item.matchedTx?.data)
    );
  };

  const buildDueDateGroups = (items: ChecklistItem[]) => {
    const ate5: ChecklistItem[] = [];
    const ate15: ChecklistItem[] = [];
    const apos15: ChecklistItem[] = [];

    for (const item of items) {
      const day = getItemDayNumber(item);
      if (day !== null && day <= 5) {
        ate5.push(item);
      } else if (day !== null && day <= 15) {
        ate15.push(item);
      } else {
        apos15.push(item);
      }
    }

    const sortByDayAsc = (a: ChecklistItem, b: ChecklistItem) => {
      const da = getItemDayNumber(a) ?? 99;
      const db = getItemDayNumber(b) ?? 99;
      if (da !== db) return da - db;
      return b.actualVal - a.actualVal;
    };

    ate5.sort(sortByDayAsc);
    ate15.sort(sortByDayAsc);
    apos15.sort(sortByDayAsc);

    const sum = (list: ChecklistItem[]) =>
      Math.round(list.reduce((acc, i) => acc + i.actualVal, 0) * 100) / 100;

    return [
      {
        key: 'ate5' as const,
        label: 'Até o dia 5',
        shortLabel: 'Até dia 5',
        hint: 'Vencimento de 1 a 5',
        accentBorder: 'border-l-amber-500 dark:border-l-amber-400',
        headerBg: 'bg-amber-50/40 dark:bg-amber-950/20',
        badgeText: 'text-amber-800 dark:text-amber-300',
        items: ate5,
        total: sum(ate5),
      },
      {
        key: 'ate15' as const,
        label: 'Do dia 6 até o dia 15',
        shortLabel: 'Dia 6 a 15',
        hint: 'Vencimento de 6 a 15',
        accentBorder: 'border-l-indigo-500 dark:border-l-indigo-400',
        headerBg: 'bg-indigo-50/40 dark:bg-indigo-950/20',
        badgeText: 'text-indigo-800 dark:text-indigo-300',
        items: ate15,
        total: sum(ate15),
      },
      {
        key: 'apos15' as const,
        label: 'Após o dia 15 ou sem vencimento',
        shortLabel: 'Após dia 15',
        hint: 'Dia 16+ ou sem data fixa',
        accentBorder: 'border-l-slate-400 dark:border-l-slate-500',
        headerBg: 'bg-slate-50/80 dark:bg-slate-800/40',
        badgeText: 'text-slate-700 dark:text-slate-300',
        items: apos15,
        total: sum(apos15),
      },
    ];
  };

  const pendingDueGroups = useMemo(
    () => buildDueDateGroups(pendingItems),
    [pendingItems]
  );
  const paidDueGroups = useMemo(
    () => buildDueDateGroups(paidItems),
    [paidItems]
  );

  const benefitItemsForFlow = useMemo(() => {
    const base =
      flowType === 'Receita'
        ? monthLedger?.effectiveBenefits ?? []
        : monthLedger?.benefitExpenses ?? [];
    const q = normalizeText(search);
    if (!q) return base;
    return base.filter((item) =>
      normalizeText(
        `${item.title} ${item.cat} ${item.via} ${item.ent} ${item.obs || ''}`
      ).includes(q)
    );
  }, [monthLedger, flowType, search]);

  const cashForecast = useMemo(() => {
    if (!monthLedger || bankBalances.length === 0) return null;
    const split = splitBankAndBenefitBalances(bankBalances);
    if (split.cashAccounts.length === 0) return null;
    const currentBank = split.cashTotal;
    const projectedEndCash =
      Math.round(
        (currentBank +
          monthLedger.receitasPendentes -
          monthLedger.despesasPendentes) *
          100
      ) / 100;
    return {
      currentBank,
      benefitBalanceTotal: split.benefitTotal,
      pendingIncomes: monthLedger.receitasPendentes,
      pendingExpenses: monthLedger.despesasPendentes,
      projectedEndCash,
      cashGap: Math.round((monthLedger.saldoMes - projectedEndCash) * 100) / 100,
    };
  }, [monthLedger, bankBalances]);

  if (!currentMonth) {
    return (
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Nenhum mês encontrado no banco de dados
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Cadastre seus primeiros lançamentos ou contas fixas para acompanhar o
          que já pagou e o que falta pagar.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={onOpenNewRecurring}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors"
          >
            Nova conta fixa
          </button>
          <button
            type="button"
            onClick={onOpenNewTransaction}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            Novo lançamento
          </button>
        </div>
      </section>
    );
  }

  const isExpenseView = flowType === 'Despesa';

  const renderCardInvoiceRow = (item: ChecklistItem) => {
    const statement = item.cardStatement!;
    const isPaid = item.status === 'pago';
    const q = normalizeText(search);
    const autoExpandFromFilter =
      (spendingTypeFilter !== 'todos' &&
        item.spendingType.id !== spendingTypeFilter) ||
      (Boolean(q) &&
        !normalizeText(`${item.title} ${item.cat} ${item.via}`).includes(q));
    const isExpanded =
      expandedCards[item.id] !== undefined
        ? expandedCards[item.id]
        : autoExpandFromFilter;

    const dateHint =
      item.matchedTx?.data && item.matchedTx.data !== '-'
        ? isPaid
          ? `Pago em ${item.matchedTx.data}`
          : `Vencimento ${item.matchedTx.data}`
        : item.dueDay
          ? `Vence dia ${item.dueDay}`
          : null;

    const subsCount = statement.subscriptions.length;
    const expsCount = statement.expenses.length;
    const instsCount = statement.installments.length;

    return (
      <div
        key={item.id}
        className="bg-white dark:bg-slate-900 transition-colors"
      >
        {/* Expandable Header Row */}
        <div className="px-4 sm:px-5 py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Clickable Left Area to toggle demonstrativo */}
            <button
              type="button"
              onClick={() => toggleCardExpanded(item.id)}
              aria-expanded={isExpanded}
              className="flex items-start gap-3 min-w-0 flex-1 text-left group"
            >
              <div className="mt-0.5 shrink-0 flex items-center gap-1">
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-transform duration-200 ${
                    isExpanded ? 'rotate-0' : '-rotate-90'
                  }`}
                />
                {isPaid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <p
                    className={`text-sm font-semibold leading-snug break-words group-hover:text-indigo-700 dark:group-hover:text-indigo-300 transition-colors ${
                      isPaid
                        ? 'text-slate-600 dark:text-slate-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {item.title}
                  </p>
                  <span
                    className={`sm:hidden text-sm font-mono font-bold tabular-nums shrink-0 ${
                      isPaid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {fmtBRL(item.actualVal)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <SpendingTypeLabel type={item.spendingType} />
                  {dateHint && (
                    <>
                      <span
                        className="text-slate-300 dark:text-slate-700"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span>{dateHint}</span>
                    </>
                  )}
                  <span
                    className="text-slate-300 dark:text-slate-700"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="font-medium text-indigo-700 dark:text-indigo-300">
                    {isExpanded ? 'Ocultar demonstrativo' : 'Ver demonstrativo'}
                    {statement.totalItemsCount > 0
                      ? ` (${statement.totalItemsCount} ${
                          statement.totalItemsCount === 1 ? 'item' : 'itens'
                        })`
                      : ''}
                  </span>
                </div>

                {subsCount > 0 && (
                  <p className="mt-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                    <Repeat className="w-3 h-3 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span>
                      {isPaid
                        ? `Inclui ${subsCount} ${
                            subsCount === 1
                              ? 'assinatura quitada'
                              : 'assinaturas quitadas'
                          } com esta fatura`
                        : `Quitar esta fatura também quita ${subsCount} ${
                            subsCount === 1 ? 'assinatura' : 'assinaturas'
                          } do cartão`}
                    </span>
                  </p>
                )}

                {statement.isVirtualInvoice && (
                  <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                    Agrupado pelos gastos do cartão · lance a fatura fechada quando chegar
                  </p>
                )}

                {!isPaid && looksLikeCombinedAccount(item.title) && (
                  <p className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-md">
                    <Split className="w-3 h-3 shrink-0" />
                    Contas juntas · clique em Separar para dividir os cartões
                  </p>
                )}
              </div>
            </button>

            {/* Right: Value + Pay / Undo / Split / Edit actions */}
            <div className="flex items-center justify-end gap-2 shrink-0 pl-9 sm:pl-0">
              <span
                className={`hidden sm:inline-block text-sm font-mono font-bold tabular-nums min-w-[96px] text-right ${
                  isPaid
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {fmtBRL(item.actualVal)}
              </span>

              {item.matchedTx ? (
                <>
                  <button
                    type="button"
                    onClick={() => onRequestToggleStatus(item.matchedTx!)}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      isPaid
                        ? 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        : 'text-white bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isPaid ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Voltar p/ aberto
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Pagar fatura
                      </>
                    )}
                  </button>
                  {!isPaid && onSplitItem && (
                    <button
                      type="button"
                      onClick={() =>
                        onSplitItem({
                          kind: 'transaction',
                          transaction: item.matchedTx!,
                        })
                      }
                      title="Separar esta fatura em 2 ou mais lançamentos"
                      aria-label={`Separar ${item.title}`}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg border transition-colors shrink-0 ${
                        looksLikeCombinedAccount(item.title)
                          ? 'px-2.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                          : 'min-w-[38px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800'
                      }`}
                    >
                      <Split className="w-3.5 h-3.5 shrink-0" />
                      {looksLikeCombinedAccount(item.title) && (
                        <span>Separar</span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEditTransaction(item.matchedTx!)}
                    title="Editar lançamento da fatura"
                    aria-label={`Editar ${item.title}`}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800 transition-colors shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {item.matchedTx.origem !== 'EXPORTADO' &&
                    onRequestDeleteTransaction && (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestDeleteTransaction(item.matchedTx!)
                        }
                        title="Excluir lançamento manual do banco de dados"
                        aria-label={`Excluir ${item.title}`}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                </>
              ) : item.recurring ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestPayRecurring(item.recurring!, currentMonth.label)
                    }
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Pagar fatura
                  </button>
                  {onSplitItem && (
                    <button
                      type="button"
                      onClick={() =>
                        onSplitItem({
                          kind: 'recurring',
                          recurring: item.recurring!,
                        })
                      }
                      title="Separar esta fatura fixa em 2 ou mais contas"
                      aria-label={`Separar ${item.title}`}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg border transition-colors shrink-0 ${
                        looksLikeCombinedAccount(item.title)
                          ? 'px-2.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                          : 'min-w-[38px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800'
                      }`}
                    >
                      <Split className="w-3.5 h-3.5 shrink-0" />
                      {looksLikeCombinedAccount(item.title) && (
                        <span>Separar</span>
                      )}
                    </button>
                  )}
                  {onRequestDeleteRecurring && (
                    <button
                      type="button"
                      onClick={() => onRequestDeleteRecurring(item.recurring!)}
                      title="Excluir conta fixa da aba Recorrentes"
                      aria-label={`Excluir ${item.title}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onOpenNewTransaction}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Lançar fatura
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Expanded Card Demonstrativo Panel */}
        {isExpanded && (
          <div className="px-4 sm:px-5 pb-4 pt-1 bg-slate-50/80 dark:bg-slate-950/50 border-t border-slate-100 dark:border-slate-800">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {/* Demonstrativo Summary Bar */}
              <div className="px-4 py-2.5 bg-indigo-50/50 dark:bg-indigo-950/30 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                  <Receipt className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>Demonstrativo · {statement.cardLabel}</span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                  {subsCount > 0 && (
                    <span>
                      {subsCount} {subsCount === 1 ? 'assinatura' : 'assinaturas'}
                    </span>
                  )}
                  {expsCount > 0 && (
                    <span>
                      {expsCount} {expsCount === 1 ? 'lançamento' : 'lançamentos'}
                    </span>
                  )}
                  {instsCount > 0 && (
                    <span>
                      {instsCount}{' '}
                      {instsCount === 1 ? 'parcela ativa' : 'parcelas ativas'}
                    </span>
                  )}
                </div>
              </div>

              {isPaid &&
                statement.pendingSheetTxs.length > 0 &&
                onSyncPaidInvoiceItems && (
                  <div className="px-4 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-amber-900 dark:text-amber-200">
                      Esta fatura já foi paga, mas{' '}
                      <strong>{statement.pendingSheetTxs.length}</strong>{' '}
                      {statement.pendingSheetTxs.length === 1
                        ? 'lançamento deste cartão ainda está'
                        : 'lançamentos deste cartão ainda estão'}{' '}
                      como Pendente no banco de dados.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onSyncPaidInvoiceItems(
                          item.title,
                          statement.cardLabel,
                          statement.pendingSheetTxs
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Confirmar no banco ({statement.pendingSheetTxs.length})
                    </button>
                  </div>
                )}

              {statement.extraPaidInvoices.length > 0 && (
                <div className="px-4 py-2 bg-emerald-50/50 dark:bg-emerald-950/20 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800 dark:text-emerald-300">
                  <span>
                    Fatura consolidada com +{statement.extraPaidInvoices.length}{' '}
                    {statement.extraPaidInvoices.length === 1
                      ? 'pagamento adicional'
                      : 'pagamentos adicionais'}{' '}
                    neste mês (
                    {statement.extraPaidInvoices
                      .map((t) => `${t.desc}: ${fmtBRL(Math.abs(t.val))}`)
                      .join(' · ')}
                    )
                  </span>
                </div>
              )}

              {statement.totalItemsCount === 0 ? (
                <div className="px-4 py-5 text-center space-y-1">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nenhum item detalhado vinculado a {statement.cardLabel} neste mês
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Quando você cadastrar assinaturas, gastos ou parcelas com meio{' '}
                    &ldquo;{statement.cardLabel}&rdquo;, eles aparecem aqui e são quitados
                    junto com a fatura.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {/* 1. Assinaturas vinculadas ao cartão */}
                  {subsCount > 0 && (
                    <div className="p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Repeat className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                          Assinaturas vinculadas ({subsCount})
                        </p>
                        <span className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {fmtBRL(statement.subscriptionsTotal)}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-100 dark:border-slate-800 rounded-lg overflow-hidden">
                        {statement.subscriptions.map((sub) => {
                          const subSettled = isPaid || sub.isSettledViaTx;
                          return (
                            <div
                              key={sub.id}
                              className="px-3 py-2.5 bg-slate-50/40 dark:bg-slate-800/30 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                {subSettled ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <p
                                    className={`font-semibold truncate ${
                                      subSettled
                                        ? 'text-slate-600 dark:text-slate-400'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {sub.title}
                                  </p>
                                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    <SpendingTypeLabel
                                      type={sub.spendingType}
                                      compact
                                    />
                                    <span
                                      className="text-slate-300 dark:text-slate-700"
                                      aria-hidden="true"
                                    >
                                      ·
                                    </span>
                                    <span>{sub.cat}</span>
                                    {sub.dueDay && (
                                      <>
                                        <span
                                          className="text-slate-300 dark:text-slate-700"
                                          aria-hidden="true"
                                        >
                                          ·
                                        </span>
                                        <span>Dia {sub.dueDay}</span>
                                      </>
                                    )}
                                    <span
                                      className="text-slate-300 dark:text-slate-700"
                                      aria-hidden="true"
                                    >
                                      ·
                                    </span>
                                    <span
                                      className={
                                        subSettled
                                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                          : 'text-indigo-700 dark:text-indigo-300'
                                      }
                                    >
                                      {isPaid
                                        ? 'Quitada com a fatura'
                                        : sub.isSettledViaTx
                                          ? 'Confirmada'
                                          : 'Quita junto com a fatura'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                  {fmtBRL(sub.val)}
                                </span>
                                {sub.matchedTx && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onEditTransaction(sub.matchedTx!)
                                    }
                                    title="Editar lançamento"
                                    aria-label={`Editar ${sub.title}`}
                                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                )}
                                {sub.matchedTx ? (
                                  sub.matchedTx.origem !== 'EXPORTADO' &&
                                  onRequestDeleteTransaction && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onRequestDeleteTransaction(
                                          sub.matchedTx!
                                        )
                                      }
                                      title="Excluir lançamento manual"
                                      aria-label={`Excluir ${sub.title}`}
                                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:border-rose-200 dark:hover:border-rose-800 transition-colors"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )
                                ) : (
                                  onRequestDeleteRecurring && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onRequestDeleteRecurring(sub.recurring)
                                      }
                                      title="Excluir assinatura fixa da aba Recorrentes"
                                      aria-label={`Excluir ${sub.title}`}
                                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:border-rose-200 dark:hover:border-rose-800 transition-colors"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. Gastos avulsos lançados no cartão neste mês */}
                  {expsCount > 0 && (
                    <div className="p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          Compras e gastos no cartão ({expsCount})
                        </p>
                        <span className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {fmtBRL(statement.expensesTotal)}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-100 dark:border-slate-800 rounded-lg overflow-hidden">
                        {statement.expenses.map((exp) => {
                          const expSettled = isPaid || exp.isPaid;
                          return (
                            <div
                              key={exp.id}
                              className="px-3 py-2.5 bg-slate-50/40 dark:bg-slate-800/30 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                {expSettled ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {exp.title}
                                  </p>
                                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    <SpendingTypeLabel
                                      type={exp.spendingType}
                                      compact
                                    />
                                    <span
                                      className="text-slate-300 dark:text-slate-700"
                                      aria-hidden="true"
                                    >
                                      ·
                                    </span>
                                    <span>{exp.cat}</span>
                                    {exp.data && exp.data !== '-' && (
                                      <>
                                        <span
                                          className="text-slate-300 dark:text-slate-700"
                                          aria-hidden="true"
                                        >
                                          ·
                                        </span>
                                        <span>{exp.data}</span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                  {fmtBRL(exp.val)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onEditTransaction(exp.transaction)
                                  }
                                  title="Editar lançamento"
                                  aria-label={`Editar ${exp.title}`}
                                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                {exp.transaction.origem !== 'EXPORTADO' &&
                                  onRequestDeleteTransaction && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onRequestDeleteTransaction(
                                          exp.transaction
                                        )
                                      }
                                      title="Excluir lançamento manual"
                                      aria-label={`Excluir ${exp.title}`}
                                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:border-rose-200 dark:hover:border-rose-800 transition-colors"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3. Parcelas ativas neste cartão */}
                  {instsCount > 0 && (
                    <div className="p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          Parcelas ativas neste cartão ({instsCount})
                        </p>
                        <span className="text-xs font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {fmtBRL(statement.installmentsMonthlyTotal)}/mês
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-100 dark:border-slate-800 rounded-lg overflow-hidden">
                        {statement.installments.map((inst) => (
                          <div
                            key={inst.id}
                            className="px-3 py-2 bg-slate-50/40 dark:bg-slate-800/30 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {inst.desc}
                              </p>
                              <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                <SpendingTypeLabel
                                  desc={inst.desc}
                                  cat="Parcelamento"
                                  compact
                                />
                                <span
                                  className="text-slate-300 dark:text-slate-700"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span>
                                  Parcela {inst.atual}/{inst.total}
                                  {inst.fim ? ` (fim ${inst.fim})` : ''}
                                </span>
                              </div>
                            </div>
                            <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200 shrink-0">
                              {fmtBRL(inst.valor)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Footer Comparison Row */}
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 dark:text-slate-400">
                      Soma dos itens detalhados no demonstrativo
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {fmtBRL(statement.demonstrativoTotal)}
                      </span>
                      {!statement.isVirtualInvoice &&
                        item.actualVal > statement.demonstrativoTotal + 0.5 && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            (outros gastos na fatura:{' '}
                            {fmtBRL(
                              item.actualVal - statement.demonstrativoTotal
                            )}
                            )
                          </span>
                        )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderChecklistRow = (item: ChecklistItem) => {
    if (item.cardStatement) {
      return renderCardInvoiceRow(item);
    }

    const isPaid = item.status === 'pago';
    const isExpense = item.tipo === 'Despesa';

    const dateHint =
      item.matchedTx?.data && item.matchedTx.data !== '-'
        ? isPaid
          ? `${isExpense ? 'Pago' : 'Recebido'} em ${item.matchedTx.data}`
          : `Data ${item.matchedTx.data}`
        : item.dueDay
          ? `Vence dia ${item.dueDay}`
          : null;

    return (
      <div
        key={item.id}
        className={`px-4 sm:px-5 py-3.5 transition-colors ${
          isPaid
            ? 'bg-white dark:bg-slate-900'
            : 'bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Left: Status icon + Title + Simple Metadata */}
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="mt-0.5 shrink-0">
              {isPaid ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <p
                  className={`text-sm font-semibold leading-snug break-words ${
                    isPaid
                      ? 'text-slate-600 dark:text-slate-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {item.title}
                </p>
                {/* Mobile value right-aligned next to title */}
                <span
                  className={`sm:hidden text-sm font-mono font-bold tabular-nums shrink-0 ${
                    isPaid
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : isExpense
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {fmtBRL(item.actualVal)}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-1">
                <SpendingTypeLabel type={item.spendingType} />
                <span
                  className="text-slate-300 dark:text-slate-700"
                  aria-hidden="true"
                >
                  ·
                </span>
                {item.source === 'recorrente' && (
                  <>
                    <span className="inline-flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-400">
                      <Repeat className="w-3 h-3" />
                      Fixa
                    </span>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                  </>
                )}
                {dateHint && (
                  <>
                    <span>{dateHint}</span>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                  </>
                )}
                <span>{item.cat}</span>
                {item.via && (
                  <>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span>{item.via}</span>
                  </>
                )}
              </div>

              {!isPaid &&
                isVoicePendingProofNote(item.obs || item.matchedTx?.obs) && (
                  <p className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-md">
                    <Mic className="w-3 h-3 shrink-0" />
                    Informado por voz/chat · aguarda comprovante ou confirmação manual
                  </p>
                )}

              {!isPaid && looksLikeCombinedAccount(item.title) && (
                <p className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-md">
                  <Split className="w-3 h-3 shrink-0" />
                  Contas juntas · clique em Separar para pagar com comprovantes individuais
                </p>
              )}

              {item.matchedTx &&
                item.recurring &&
                Math.abs(item.actualVal - item.expectedVal) > 0.05 && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-0.5">
                    Valor previsto: {fmtBRL(item.expectedVal)}
                  </p>
                )}
            </div>
          </div>

          {/* Right: Desktop value + Action buttons */}
          <div className="flex items-center justify-end gap-2 shrink-0 pl-7 sm:pl-0">
            <span
              className={`hidden sm:inline-block text-sm font-mono font-bold tabular-nums min-w-[96px] text-right ${
                isPaid
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : isExpense
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {fmtBRL(item.actualVal)}
            </span>

            {item.matchedTx ? (
              <>
                <button
                  type="button"
                  onClick={() => onRequestToggleStatus(item.matchedTx!)}
                  className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    isPaid
                      ? 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                      : 'text-white bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isPaid ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      Voltar p/ aberto
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      {isExpense ? 'Marcar pago' : 'Confirmar entrada'}
                    </>
                  )}
                </button>
                {!isPaid && onSplitItem && (
                  <button
                    type="button"
                    onClick={() =>
                      onSplitItem({
                        kind: 'transaction',
                        transaction: item.matchedTx!,
                      })
                    }
                    title="Separar esta conta em 2 ou mais lançamentos individuais"
                    aria-label={`Separar ${item.title}`}
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg border transition-colors shrink-0 ${
                      looksLikeCombinedAccount(item.title)
                        ? 'px-2.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                        : 'min-w-[38px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800'
                    }`}
                  >
                    <Split className="w-3.5 h-3.5 shrink-0" />
                    {looksLikeCombinedAccount(item.title) && (
                      <span>Separar</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onEditTransaction(item.matchedTx!)}
                  title="Editar lançamento"
                  aria-label={`Editar ${item.title}`}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800 transition-colors shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                {item.matchedTx.origem !== 'EXPORTADO' &&
                  onRequestDeleteTransaction && (
                    <button
                      type="button"
                      onClick={() =>
                        onRequestDeleteTransaction(item.matchedTx!)
                      }
                      title="Excluir lançamento manual do banco de dados"
                      aria-label={`Excluir ${item.title}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
              </>
            ) : (
              item.recurring && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestPayRecurring(item.recurring!, currentMonth.label)
                    }
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isExpense ? 'Pagar conta' : 'Confirmar entrada'}
                  </button>
                  {onSplitItem && (
                    <button
                      type="button"
                      onClick={() =>
                        onSplitItem({
                          kind: 'recurring',
                          recurring: item.recurring!,
                        })
                      }
                      title="Separar esta conta fixa em 2 ou mais contas individuais"
                      aria-label={`Separar ${item.title}`}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg border transition-colors shrink-0 ${
                        looksLikeCombinedAccount(item.title)
                          ? 'px-2.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                          : 'min-w-[38px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 hover:border-indigo-200 dark:hover:border-indigo-800'
                      }`}
                    >
                      <Split className="w-3.5 h-3.5 shrink-0" />
                      {looksLikeCombinedAccount(item.title) && (
                        <span>Separar</span>
                      )}
                    </button>
                  )}
                  {onRequestDeleteRecurring && (
                    <button
                      type="button"
                      onClick={() => onRequestDeleteRecurring(item.recurring!)}
                      title="Excluir conta fixa da aba Recorrentes"
                      aria-label={`Excluir ${item.title}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-800 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. Month Selector + Big Clear Paid vs Pending Hero Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        {/* Month Navigation Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
              {monthsList.map((m, idx) => (
                <option key={`${m.id}-${idx}`} value={idx}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                onChangeMonthIdx(Math.min(monthsList.length - 1, safeIdx + 1))
              }
              disabled={safeIdx >= monthsList.length - 1}
              aria-label="Próximo mês"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Plain-language Month Status */}
          <div className="text-xs font-semibold">
            {summary.totalCount === 0 ? (
              <span className="text-slate-500 dark:text-slate-400">
                Sem registros neste mês
              </span>
            ) : summary.isComplete ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                {isExpenseView
                  ? 'Mês finalizado — todas as contas pagas'
                  : 'Todas as entradas recebidas'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                {isExpenseView
                  ? `Mês em aberto · falta pagar ${summary.pendingCount} ${
                      summary.pendingCount === 1 ? 'conta' : 'contas'
                    }`
                  : `Falta receber ${summary.pendingCount} ${
                      summary.pendingCount === 1 ? 'entrada' : 'entradas'
                    }`}
              </span>
            )}
          </div>
        </div>

        {/* Crystal-Clear 2-Column Comparison: Falta Pagar vs Já Paguei */}
        <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 bg-amber-50/40 dark:bg-amber-950/25">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              {isExpenseView ? 'Ainda falta pagar' : 'Ainda falta receber'}
            </p>
            <p
              className={`mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight ${
                summary.pendingVal > 0
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {fmtBRL(summary.pendingVal)}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {summary.pendingCount === 0
                ? 'Tudo em dia'
                : `${summary.pendingCount} ${
                    summary.pendingCount === 1
                      ? isExpenseView
                        ? 'conta aberta'
                        : 'entrada pendente'
                      : isExpenseView
                        ? 'contas abertas'
                        : 'entradas pendentes'
                  }`}
            </p>
          </div>

          <div className="p-4 sm:p-5 bg-emerald-50/40 dark:bg-emerald-950/25">
            <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
              {isExpenseView ? 'Já paguei' : 'Já recebi'}
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-emerald-700 dark:text-emerald-400">
              {fmtBRL(summary.paidVal)}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {summary.paidCount} de {summary.totalCount}{' '}
              {isExpenseView ? 'pagas' : 'confirmadas'}
            </p>
          </div>
        </div>

        {/* Clean Progress Bar */}
        {summary.totalCount > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Total do mês:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtBRL(summary.totalVal)}
                </strong>
                {isExpenseView && summary.linkedSubsCount > 0 && (
                  <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
                    {' '}
                    · {summary.linkedSubsCount}{' '}
                    {summary.linkedSubsCount === 1
                      ? 'assinatura vinculada a cartão'
                      : 'assinaturas vinculadas a cartões'}
                  </span>
                )}
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {fmtPercent(summary.pctVal)}{' '}
                {isExpenseView ? 'pago' : 'recebido'}
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  summary.isComplete ? 'bg-emerald-600' : 'bg-indigo-600'
                }`}
                style={{
                  width: `${Math.min(100, Math.max(0, summary.pctVal))}%`,
                }}
              />
            </div>
            {monthLedger && (
              <div className="space-y-1 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span>
                    Resumo do mês (competência): Entradas{' '}
                    <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtBRL(monthLedger.totalReceitas)}
                    </strong>{' '}
                    − Saídas{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {fmtBRL(monthLedger.totalDespesas)}
                    </strong>
                  </span>
                  <span>
                    Saldo do mês:{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        monthLedger.saldoMes >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtBRL(monthLedger.saldoMes)}
                    </strong>
                  </span>
                </div>
                {monthLedger.crossMonthOutflowsTotal > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-amber-800 dark:text-amber-300">
                    <span>
                      Virada de mês: −{' '}
                      <strong className="font-mono tabular-nums">
                        {fmtBRL(monthLedger.crossMonthOutflowsTotal)}
                      </strong>{' '}
                      ({monthLedger.crossMonthOutflows.length}{' '}
                      {monthLedger.crossMonthOutflows.length === 1
                        ? 'conta de mês anterior paga'
                        : 'contas de mês anterior pagas'}{' '}
                      com a entrada deste mês)
                    </span>
                    <span>
                      Saldo ajustado:{' '}
                      <strong
                        className={`font-mono tabular-nums ${
                          monthLedger.adjustedSaldoMes >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(monthLedger.adjustedSaldoMes)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            )}

            {cashForecast && (
              <div
                className={`mt-2.5 rounded-lg border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                  cashForecast.projectedEndCash < 0
                    ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
                    : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <Landmark
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      cashForecast.projectedEndCash < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-indigo-600 dark:text-indigo-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Previsão real de caixa no fim do mês:{' '}
                      <strong
                        className={`font-mono tabular-nums ${
                          cashForecast.projectedEndCash >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(cashForecast.projectedEndCash)}
                      </strong>
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      Em contas {fmtBRL(cashForecast.currentBank)} + a receber{' '}
                      {fmtBRL(cashForecast.pendingIncomes)} − a pagar{' '}
                      {fmtBRL(cashForecast.pendingExpenses)}
                    </p>
                  </div>
                </div>

                {onOpenAudit && (
                  <button
                    type="button"
                    onClick={onOpenAudit}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Abrir Auditoria (Raio-X)
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Filter Bar (View Mode + Flow Type + Search + Spending Type Filter) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
        {/* Top Row: View Mode & Flow Type */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="grid grid-cols-3 sm:inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-1">
            {(
              [
                { id: 'ambos', label: 'Ver tudo' },
                {
                  id: 'pendentes',
                  label: isExpenseView
                    ? `Falta (${summary.pendingCount})`
                    : `A receber (${summary.pendingCount})`,
                },
                {
                  id: 'pagos',
                  label: isExpenseView
                    ? `Pagas (${summary.paidCount})`
                    : `Recebidas (${summary.paidCount})`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`min-h-[36px] px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap truncate ${
                  viewMode === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-1">
            <button
              type="button"
              onClick={() => setFlowType('Despesa')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                flowType === 'Despesa'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Contas a pagar
            </button>
            <button
              type="button"
              onClick={() => {
                setFlowType('Receita');
                setSpendingTypeFilter('todos');
              }}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                flowType === 'Receita'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Entradas ({summary.incomesCount})
            </button>
          </div>
        </div>

        {/* Bottom Row: Search + Spending Type Select + Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isExpenseView
                  ? 'Buscar conta, assinatura, tipo de gasto ou cartão...'
                  : 'Buscar entrada, salário ou banco...'
              }
              className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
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

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {isExpenseView && availableTypeFilters.length > 0 && (
              <div className="relative flex-1 sm:flex-initial">
                <Tag className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={spendingTypeFilter}
                  onChange={(e) =>
                    setSpendingTypeFilter(
                      e.target.value as SpendingTypeId | 'todos'
                    )
                  }
                  aria-label="Filtrar por tipo de gasto"
                  className="w-full sm:w-auto min-h-[40px] pl-8 pr-7 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="todos">Todos os tipos de gasto</option>
                  {availableTypeFilters.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.count})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {onOpenReceiptAnalyzer && (
              <button
                type="button"
                onClick={onOpenReceiptAnalyzer}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Comprovante IA</span>
                <span className="sm:hidden">Comprovante</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNewRecurring}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Conta fixa</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. Section A: FALTA PAGAR */}
      {(viewMode === 'ambos' || viewMode === 'pendentes') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setPendingSectionOpen((prev) => !prev)}
            aria-expanded={pendingSectionOpen}
            className={`w-full px-4 sm:px-5 py-3.5 bg-amber-50/60 dark:bg-amber-950/30 hover:bg-amber-50 dark:hover:bg-amber-950/45 transition-colors flex items-center justify-between gap-3 text-left ${
              pendingSectionOpen
                ? 'border-b border-amber-200/70 dark:border-amber-900/60'
                : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ChevronDown
                className={`w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 transition-transform duration-200 ${
                  pendingSectionOpen ? '' : '-rotate-90'
                }`}
              />
              <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {isExpenseView ? 'Falta pagar' : 'Falta receber'} (
                {pendingItems.length})
              </h2>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-sm font-mono font-bold tabular-nums text-amber-800 dark:text-amber-300">
                {fmtBRL(filteredPendingSum)}
              </span>
              <span className="hidden sm:inline text-[11px] font-medium text-amber-700/80 dark:text-amber-400/80">
                {pendingSectionOpen ? 'Recolher' : 'Expandir'}
              </span>
            </div>
          </button>

          {pendingSectionOpen &&
            (pendingItems.length === 0 ? (
              <div className="p-7 text-center space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {search || spendingTypeFilter !== 'todos'
                    ? 'Nenhuma conta em aberto com esse filtro'
                    : isExpenseView
                      ? `Tudo pago em ${currentMonth.label}!`
                      : `Todas as entradas de ${currentMonth.label} já foram confirmadas!`}
                </p>
                {!search && spendingTypeFilter === 'todos' && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Confira abaixo a lista do que já foi quitado neste mês.
                  </p>
                )}
              </div>
            ) : isExpenseView ? (
              <div>
                {/* Quick period totals bar */}
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800">
                  {pendingDueGroups.map((group) => (
                    <div
                      key={group.key}
                      className="px-4 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
                          {group.shortLabel}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {group.items.length}{' '}
                          {group.items.length === 1 ? 'conta' : 'contas'}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
                          group.total > 0
                            ? group.badgeText
                            : 'text-slate-400 dark:text-slate-600'
                        }`}
                      >
                        {fmtBRL(group.total)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Grouped items */}
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {pendingDueGroups
                    .filter((g) => g.items.length > 0)
                    .map((group) => (
                      <div
                        key={group.key}
                        className={`border-l-4 ${group.accentBorder}`}
                      >
                        <div
                          className={`px-4 py-2 ${group.headerBg} border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Calendar
                              className={`w-3.5 h-3.5 shrink-0 ${group.badgeText}`}
                            />
                            <span
                              className={`text-xs font-bold truncate ${group.badgeText}`}
                            >
                              {group.label} ({group.items.length})
                            </span>
                            <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
                              · {group.hint}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-mono font-bold tabular-nums shrink-0 ${group.badgeText}`}
                          >
                            {fmtBRL(group.total)}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {group.items.map(renderChecklistRow)}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {pendingItems.map(renderChecklistRow)}
              </div>
            ))}
        </section>
      )}

      {/* 4. Section B: JÁ PAGUEI */}
      {(viewMode === 'ambos' || viewMode === 'pagos') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setPaidSectionOpen((prev) => !prev)}
            aria-expanded={paidSectionOpen}
            className={`w-full px-4 sm:px-5 py-3.5 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/45 transition-colors flex items-center justify-between gap-3 text-left ${
              paidSectionOpen
                ? 'border-b border-emerald-200/70 dark:border-emerald-900/60'
                : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ChevronDown
                className={`w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 transition-transform duration-200 ${
                  paidSectionOpen ? '' : '-rotate-90'
                }`}
              />
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {isExpenseView ? 'Já paguei' : 'Já recebi'} ({paidItems.length})
              </h2>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-sm font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {fmtBRL(filteredPaidSum)}
              </span>
              <span className="hidden sm:inline text-[11px] font-medium text-emerald-700/80 dark:text-emerald-400/80">
                {paidSectionOpen ? 'Recolher' : 'Expandir'}
              </span>
            </div>
          </button>

          {paidSectionOpen &&
            (paidItems.length === 0 ? (
              <div className="p-7 text-center space-y-1">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {search || spendingTypeFilter !== 'todos'
                    ? 'Nenhum item quitado encontrado com esse filtro'
                    : isExpenseView
                      ? 'Nenhuma conta marcada como paga ainda neste mês'
                      : 'Nenhuma entrada confirmada ainda neste mês'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Conforme você clicar em &ldquo;Marcar pago&rdquo; ou &ldquo;Pagar fatura&rdquo;
                  acima, os itens aparecem aqui automaticamente.
                </p>
              </div>
            ) : isExpenseView ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {paidDueGroups
                  .filter((g) => g.items.length > 0)
                  .map((group) => (
                    <div
                      key={group.key}
                      className={`border-l-4 ${group.accentBorder}`}
                    >
                      <div
                        className={`px-4 py-2 ${group.headerBg} border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Calendar
                            className={`w-3.5 h-3.5 shrink-0 ${group.badgeText}`}
                          />
                          <span
                            className={`text-xs font-bold truncate ${group.badgeText}`}
                          >
                            {group.label} ({group.items.length})
                          </span>
                        </div>
                        <span className="text-xs font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                          {fmtBRL(group.total)}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {group.items.map(renderChecklistRow)}
                      </div>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {paidItems.map(renderChecklistRow)}
              </div>
            ))}
        </section>
      )}

      {/* 5. Separate Section: Benefícios & Vales (Swile / VA / VR — never mixed with bank cash) */}
      {benefitItemsForFlow.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-900/60 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-violet-50/60 dark:bg-violet-950/30 border-b border-violet-200/70 dark:border-violet-900/60 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-violet-950 dark:text-violet-200 truncate">
                {isExpenseView
                  ? `Gastos no Cartão de Benefício / Vale (${benefitItemsForFlow.length})`
                  : `Benefícios / Vales do Mês (${benefitItemsForFlow.length})`}
              </h2>
              <p className="text-[11px] text-violet-800/80 dark:text-violet-300/80">
                Valor à parte (Swile / VA / VR) — não entra na soma do saldo em
                conta nem no caixa do mês
              </p>
            </div>
            <span className="text-sm font-mono font-bold tabular-nums text-violet-800 dark:text-violet-300 shrink-0">
              {fmtBRL(
                benefitItemsForFlow.reduce((sum, i) => sum + i.actualVal, 0)
              )}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {benefitItemsForFlow.map(renderChecklistRow)}
          </div>
        </section>
      )}
    </div>
  );
};
