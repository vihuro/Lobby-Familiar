import React, { useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Landmark,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  BankBalance,
  CategorySpend,
  Installment,
  MonthlyProjection,
  RecurringCommitment,
  SheetKpiItem,
  TabId,
  Transaction,
} from '../../types/finance';
import { InteractiveDonutChart } from '../charts/InteractiveDonutChart';
import { SpendingTypeLabel } from '../SpendingTypeLabel';
import { formatShortActor } from '../../utils/auditAuthor';
import { getCategoryColor } from '../../utils/financeEnums';
import { isPendingBalanceNote } from '../../types/receipt';
import {
  fmtAxisBRL,
  fmtBRL,
  fmtPercent,
  maskCurrencyText,
  normalizeText,
  toCanonicalMonthKey,
} from '../../utils/format';
import {
  splitBankAndBenefitBalances,
  summarizeInvestmentTransactions,
} from '../../utils/bankAccounts';
import {
  computeMonthLedger,
  shouldIncludeUnlaunchedRecurrings,
} from '../../utils/monthlyLedger';

interface ResumoTabProps {
  hideValues?: boolean;
  isDark?: boolean;
  kpisFromResumo: SheetKpiItem[];
  bankBalances: BankBalance[];
  monthlyProjections: MonthlyProjection[];
  resumoCategories: CategorySpend[];
  transactions: Transaction[];
  recurrings?: RecurringCommitment[];
  installments?: Installment[];
  activeMonthIdx?: number;
  onChangeMonthIdx?: (idx: number) => void;
  onRequestPayRecurring?: (rec: RecurringCommitment, monthLabel: string) => void;
  onOpenMonth: (monthIndex: number) => void;
  onJumpTab: (tab: TabId) => void;
  onEditTransaction: (tx: Transaction) => void;
  onRequestToggleStatus: (tx: Transaction) => void;
  onRequestDeleteTransaction: (tx: Transaction) => void;
  onOpenAddAccountBalance: () => void;
  onOpenAddInvestmentAccount?: () => void;
  onEditAccountBalance: (account: BankBalance) => void;
  onDeleteAccountBalance: (account: BankBalance) => void;
}

interface SelectedSlice {
  chart: 'gerais' | 'cartao' | 'receitas' | 'saldos';
  idx: number;
  cat: string;
}

const OTHER_CAT_LABEL = 'Outras categorias';
const OTHER_ACCOUNT_LABEL = 'Outras contas';
const CARD_CONSOLIDATED_LABEL = 'Cartão de Crédito';

const INCOME_PALETTE = [
  '#059669', // emerald-600
  '#0D9488', // teal-600
  '#0284C7', // sky-600
  '#4F46E5', // indigo-600
  '#10B981', // emerald-500
  '#0891B2', // cyan-600
  '#65A30D', // lime-600
  '#7C3AED', // violet-600
  '#D97706', // amber-600
];

const BALANCE_PALETTE = [
  '#4F46E5', // indigo-600
  '#059669', // emerald-600
  '#0284C7', // sky-600
  '#7C3AED', // violet-600
  '#0D9488', // teal-600
  '#2563EB', // blue-600
  '#D97706', // amber-600
  '#DB2777', // pink-600
  '#475569', // slate-600
];

function isGenericCardCategory(cat: string): boolean {
  const n = normalizeText(cat);
  return (
    n === 'cartao de credito' ||
    n === 'cartao' ||
    n === 'cartoes' ||
    n === 'cartoes de credito'
  );
}

function buildGroupedDonutData(
  items: Transaction[],
  keyExtractor: (tx: Transaction) => string,
  colorOffset = 0,
  maxNamed = 9
): CategorySpend[] {
  if (items.length === 0) return [];
  const map = new Map<string, { val: number; count: number }>();
  for (const tx of items) {
    const key = keyExtractor(tx) || 'Outros';
    const prev = map.get(key) || { val: 0, count: 0 };
    prev.val += tx.val;
    prev.count += 1;
    map.set(key, prev);
  }

  const sorted = Array.from(map.entries())
    .filter(([, info]) => info.val > 0.005)
    .sort((a, b) => b[1].val - a[1].val);

  if (sorted.length <= maxNamed + 1) {
    return sorted.map(([cat, info], idx) => ({
      cat,
      val: Number(info.val.toFixed(2)),
      itemsCount: info.count,
      color: getCategoryColor(cat, idx + colorOffset),
    }));
  }

  const head = sorted.slice(0, maxNamed).map(([cat, info], idx) => ({
    cat,
    val: Number(info.val.toFixed(2)),
    itemsCount: info.count,
    color: getCategoryColor(cat, idx + colorOffset),
  }));

  const tail = sorted.slice(maxNamed).reduce(
    (acc, [, info]) => ({
      val: acc.val + info.val,
      count: acc.count + info.count,
    }),
    { val: 0, count: 0 }
  );

  if (tail.val > 0.005) {
    head.push({
      cat: OTHER_CAT_LABEL,
      val: Number(tail.val.toFixed(2)),
      itemsCount: tail.count,
      color: '#94A3B8',
    });
  }

  return head;
}

export const ResumoTab: React.FC<ResumoTabProps> = ({
  hideValues,
  isDark = false,
  kpisFromResumo,
  bankBalances,
  monthlyProjections,
  resumoCategories,
  transactions,
  recurrings = [],
  installments = [],
  activeMonthIdx,
  onChangeMonthIdx,
  onRequestPayRecurring,
  onOpenMonth,
  onJumpTab,
  onEditTransaction,
  onRequestToggleStatus,
  onRequestDeleteTransaction,
  onOpenAddAccountBalance,
  onOpenAddInvestmentAccount,
  onEditAccountBalance,
  onDeleteAccountBalance,
}) => {
  const drilldownRef = useRef<HTMLElement | null>(null);
  const [showAccountsBreakdown, setShowAccountsBreakdown] = useState(false);
  const [showInvestmentsBreakdown, setShowInvestmentsBreakdown] =
    useState(false);
  const [accountEntityFilter, setAccountEntityFilter] = useState<'todos' | 'PF' | 'PJ'>('todos');

  // Independent quick-filters for Entradas and Saídas on Resumo Geral
  const [entradasSearch, setEntradasSearch] = useState('');
  const [entradasStatus, setEntradasStatus] = useState<'todos' | 'CONFIRMADO' | 'PENDENTE'>('todos');
  const [saidasSearch, setSaidasSearch] = useState('');
  const [saidasStatus, setSaidasStatus] = useState<'todos' | 'CONFIRMADO' | 'PENDENTE' | 'CARTAO'>('todos');
  // Detect if spreadsheet has a next-year projection block (e.g. 2027)
  const projectionYearGroup = useMemo(() => {
    const byYear = new Map<string, MonthlyProjection[]>();
    monthlyProjections.forEach((m) => {
      const key = toCanonicalMonthKey(m.label);
      const yr = key.slice(0, 4);
      if (/^\d{4}$/.test(yr)) {
        const list = byYear.get(yr) || [];
        list.push(m);
        byYear.set(yr, list);
      }
    });
    // Pick the first year with >= 6 projected months (e.g. 2027)
    for (const [yr, list] of byYear.entries()) {
      if (list.length >= 6 && list.every((x) => x.tipo === 'Projeção')) {
        return { year: yr, months: list };
      }
    }
    return null;
  }, [monthlyProjections]);

  const syncedActiveMonth =
    activeMonthIdx !== undefined &&
    activeMonthIdx >= 0 &&
    activeMonthIdx < monthlyProjections.length
      ? monthlyProjections[activeMonthIdx]
      : undefined;

  // Build dynamic period options from the spreadsheet's monthly projections
  const periodOptions = useMemo(() => {
    const opts: Array<{ id: string; label: string }> = [];
    // Show the most recent non-projected (closed/current) months, plus the synced active month if outside that window
    const activeMonths = monthlyProjections.filter((m) => m.tipo !== 'Projeção');
    const featuredBase =
      activeMonths.length > 0
        ? activeMonths.slice(-3)
        : monthlyProjections.slice(0, 3);

    const featured = [...featuredBase];
    if (
      syncedActiveMonth &&
      !featured.some((m) => m.id === syncedActiveMonth.id)
    ) {
      featured.push(syncedActiveMonth);
    }

    featured.forEach((m) => {
      opts.push({ id: m.id, label: m.label });
    });

    if (projectionYearGroup) {
      opts.push({
        id: `proj-${projectionYearGroup.year}`,
        label: `Projeção ${projectionYearGroup.year}`,
      });
    }

    if (monthlyProjections.length > 1) {
      opts.push({ id: 'consolidado', label: 'Consolidado Total' });
    }
    return opts;
  }, [monthlyProjections, projectionYearGroup, syncedActiveMonth]);

  const defaultPeriodId = useMemo(() => {
    if (
      syncedActiveMonth &&
      periodOptions.some((p) => p.id === syncedActiveMonth.id)
    ) {
      return syncedActiveMonth.id;
    }
    const emAndamento = monthlyProjections.find(
      (m) => m.tipo === 'Em Andamento'
    );
    if (emAndamento && periodOptions.some((p) => p.id === emAndamento.id)) {
      return emAndamento.id;
    }
    return periodOptions[0]?.id || 'consolidado';
  }, [syncedActiveMonth, monthlyProjections, periodOptions]);

  const [selectedPeriodId, setSelectedPeriodId] =
    useState<string>(defaultPeriodId);
  const [donutView, setDonutView] = useState<'despesas' | 'receitas_saldos'>(
    'despesas'
  );
  const [geraisMode, setGeraisMode] = useState<'consolidado' | 'categoria'>(
    'consolidado'
  );
  const [cartaoMode, setCartaoMode] = useState<'categoria' | 'cartao'>(
    'categoria'
  );
  const [receitasMode, setReceitasMode] = useState<'categoria' | 'conta'>(
    'categoria'
  );
  const [saldosChartMode, setSaldosChartMode] = useState<'conta' | 'entidade'>(
    'conta'
  );
  const [mobileChart, setMobileChart] = useState<'gerais' | 'cartao'>('gerais');
  const [mobileReceitasChart, setMobileReceitasChart] = useState<
    'receitas' | 'saldos'
  >('receitas');
  const [selectedSlice, setSelectedSlice] = useState<SelectedSlice | null>(null);

  const activePeriodId = periodOptions.some((p) => p.id === selectedPeriodId)
    ? selectedPeriodId
    : defaultPeriodId;

  const activeMonthRow = useMemo(() => {
    if (
      activePeriodId === 'consolidado' ||
      activePeriodId.startsWith('proj-')
    ) {
      return undefined;
    }
    return monthlyProjections.find((m) => m.id === activePeriodId);
  }, [monthlyProjections, activePeriodId]);

  const isProjectionYearSelected =
    projectionYearGroup !== null &&
    activePeriodId === `proj-${projectionYearGroup.year}`;

  // Authoritative monthly ledger for the selected single month (identical to Contas do Mês & Fluxo Mensal)
  const activeMonthLedger = useMemo(() => {
    if (!activeMonthRow) return null;
    const includeUnlaunched = shouldIncludeUnlaunchedRecurrings(
      activeMonthRow,
      transactions
    );
    return computeMonthLedger({
      monthLabel: activeMonthRow.label,
      transactions,
      recurrings,
      installments,
      includeUnlaunchedRecurrings: includeUnlaunched,
    });
  }, [activeMonthRow, transactions, recurrings, installments]);

  // Compute primary 4 KPIs 100% from the live reconciled monthly ledger
  const kpis = useMemo(() => {
    if (activeMonthRow) {
      const rec = activeMonthLedger
        ? activeMonthLedger.totalReceitas
        : activeMonthRow.rec;
      const desp = activeMonthLedger
        ? activeMonthLedger.totalDespesas
        : activeMonthRow.desp;
      const saldo = Number((rec - desp).toFixed(2));
      const margem = rec > 0 ? (saldo / rec) * 100 : 0;
      return [
        {
          label: `Entradas (${activeMonthRow.label})`,
          value: fmtBRL(rec),
          detail: activeMonthLedger
            ? activeMonthLedger.totalBeneficios > 0
              ? `Recebido: ${fmtBRL(activeMonthLedger.receitasRecebidas)} · +${fmtBRL(activeMonthLedger.totalBeneficios)} benefício à parte`
              : `Recebido: ${fmtBRL(activeMonthLedger.receitasRecebidas)}`
            : 'Tudo o que entrou',
          tone: 'default' as const,
        },
        {
          label: `Saídas (${activeMonthRow.label})`,
          value: fmtBRL(desp),
          detail: activeMonthLedger
            ? `Pago: ${fmtBRL(activeMonthLedger.despesasPagas)} · Falta: ${fmtBRL(activeMonthLedger.despesasPendentes)}`
            : 'Tudo o que saiu',
          tone: 'default' as const,
        },
        {
          label: 'Saldo do mês',
          value: fmtBRL(
            activeMonthLedger && activeMonthLedger.crossMonthOutflowsTotal > 0
              ? activeMonthLedger.adjustedSaldoMes
              : saldo
          ),
          detail:
            activeMonthLedger && activeMonthLedger.crossMonthOutflowsTotal > 0
              ? `Competência ${fmtBRL(saldo)} − ${fmtBRL(activeMonthLedger.crossMonthOutflowsTotal)} de contas anteriores pagas na virada`
              : saldo >= 0
                ? 'Sobrou no mês'
                : 'Gastou mais que entrou',
          tone:
            (activeMonthLedger && activeMonthLedger.crossMonthOutflowsTotal > 0
              ? activeMonthLedger.adjustedSaldoMes
              : saldo) >= 0
              ? ('positive' as const)
              : ('negative' as const),
        },
        {
          label:
            activeMonthRow.tipo === 'Em Andamento' &&
            splitBankAndBenefitBalances(bankBalances).cashAccounts.length > 0
              ? 'Caixa previsto (fim do mês)'
              : 'Economia',
          value:
            activeMonthRow.tipo === 'Em Andamento' &&
            splitBankAndBenefitBalances(bankBalances).cashAccounts.length > 0
              ? fmtBRL(activeMonthRow.saldoAcumulado)
              : fmtPercent(margem),
          detail:
            activeMonthRow.tipo === 'Em Andamento' &&
            splitBankAndBenefitBalances(bankBalances).cashAccounts.length > 0
              ? `Em conta + a receber − a pagar · Margem ${fmtPercent(margem)}`
              : `Acumulado: ${fmtBRL(activeMonthRow.saldoAcumulado)}`,
          tone:
            activeMonthRow.tipo === 'Em Andamento' &&
            splitBankAndBenefitBalances(bankBalances).cashAccounts.length > 0
              ? activeMonthRow.saldoAcumulado >= 0
                ? ('positive' as const)
                : ('negative' as const)
              : margem >= 0
                ? ('accent' as const)
                : ('negative' as const),
        },
      ];
    }

    if (isProjectionYearSelected && projectionYearGroup) {
      const list = projectionYearGroup.months;
      const totRec = list.reduce((a, b) => a + b.rec, 0);
      const totDesp = list.reduce((a, b) => a + b.desp, 0);
      const saldo = totRec - totDesp;
      const mesesPositivos = list.filter((m) => m.rec - m.desp >= 0).length;
      return [
        {
          label: `Entradas ${projectionYearGroup.year}`,
          value: fmtBRL(totRec),
          detail: `Previsão de ${list.length} meses`,
          tone: 'default' as const,
        },
        {
          label: `Saídas ${projectionYearGroup.year}`,
          value: fmtBRL(totDesp),
          detail: 'Inclui queda das parcelas',
          tone: 'default' as const,
        },
        {
          label: `Saldo ${projectionYearGroup.year}`,
          value: fmtBRL(saldo),
          detail: `${mesesPositivos} de ${list.length} meses positivos`,
          tone: saldo >= 0 ? ('positive' as const) : ('negative' as const),
        },
        {
          label: 'Economia prevista',
          value: totRec > 0 ? fmtPercent((saldo / totRec) * 100) : '0,0%',
          detail: `Final: ${fmtBRL(
            list[list.length - 1]?.saldoAcumulado ?? saldo
          )}`,
          tone: 'accent' as const,
        },
      ];
    }

    if (monthlyProjections.length > 0) {
      const totRec = monthlyProjections.reduce((a, b) => a + b.rec, 0);
      const totDesp = monthlyProjections.reduce((a, b) => a + b.desp, 0);
      const saldo = totRec - totDesp;
      const mesesPositivos = monthlyProjections.filter(
        (m) => m.rec - m.desp >= 0
      ).length;
      return [
        {
          label: `Entradas (${monthlyProjections.length}m)`,
          value: fmtBRL(totRec),
          detail: 'Soma de todos os meses',
          tone: 'default' as const,
        },
        {
          label: `Saídas (${monthlyProjections.length}m)`,
          value: fmtBRL(totDesp),
          detail: 'Soma de todos os meses',
          tone: 'default' as const,
        },
        {
          label: 'Saldo geral',
          value: fmtBRL(saldo),
          detail: saldo >= 0 ? 'Resultado positivo' : 'Resultado negativo',
          tone: saldo >= 0 ? ('positive' as const) : ('negative' as const),
        },
        {
          label: 'Meses positivos',
          value: `${mesesPositivos} / ${monthlyProjections.length}`,
          detail: `Economia média: ${
            totRec > 0 ? fmtPercent((saldo / totRec) * 100) : '0,0%'
          }`,
          tone: 'accent' as const,
        },
      ];
    }

    return kpisFromResumo.slice(0, 4).map((k) => ({
      label: k.label,
      value: maskCurrencyText(k.value),
      detail: maskCurrencyText(k.note || 'Resumo Geral'),
      tone: 'default' as const,
    }));
  }, [
    hideValues,
    activeMonthRow,
    activeMonthLedger,
    bankBalances,
    isProjectionYearSelected,
    projectionYearGroup,
    monthlyProjections,
    kpisFromResumo,
  ]);

  // Identify the richest detailed month in Lançamentos (used as clean reference when viewing future projection years)
  const mostDetailedMonth = useMemo(() => {
    const expenses = transactions.filter((t) => t.tipo === 'Despesa');
    const counts = new Map<string, { label: string; count: number }>();
    for (const t of expenses) {
      const key = t.compKey || normalizeText(t.comp);
      if (!key) continue;
      const prev = counts.get(key) || { label: t.comp || key, count: 0 };
      prev.count += 1;
      counts.set(key, prev);
    }
    let best: { key: string; label: string; count: number } | null = null;
    for (const [key, info] of counts.entries()) {
      if (!best || info.count > best.count) {
        best = { key, label: info.label, count: info.count };
      }
    }
    return best;
  }, [transactions]);

  // Transactions scoped to the active period via the unified monthly ledger
  // (guarantees Donut totals, Entradas/Saídas lists, and KPIs match Contas do Mês 100%)
  const {
    scopedExpenses,
    scopedIncomes,
    scopedCardDetails,
    recurringBySyntheticId,
    scopeLabel,
  } = useMemo(() => {
    const recMap = new Map<string, RecurringCommitment>();

    if (activeMonthRow && activeMonthLedger) {
      for (const item of activeMonthLedger.checklist) {
        if (!item.matchedTx && item.recurring) {
          recMap.set(item.id, item.recurring);
        }
      }
      return {
        scopedExpenses: activeMonthLedger.effectiveExpenseTxs,
        scopedIncomes: activeMonthLedger.effectiveIncomeTxs,
        scopedCardDetails: activeMonthLedger.cardDetailTransactions,
        recurringBySyntheticId: recMap,
        scopeLabel: activeMonthRow.label,
      };
    }

    const monthsToAggregate =
      isProjectionYearSelected && projectionYearGroup
        ? projectionYearGroup.months
        : monthlyProjections;

    const aggregatedExp: Transaction[] = [];
    const aggregatedInc: Transaction[] = [];
    const aggregatedCardDetails: Transaction[] = [];

    for (const m of monthsToAggregate) {
      const mKey = toCanonicalMonthKey(m.label) || m.id;
      const ledger = computeMonthLedger({
        monthLabel: m.label,
        transactions,
        recurrings,
        installments,
        includeUnlaunchedRecurrings: shouldIncludeUnlaunchedRecurrings(
          m,
          transactions
        ),
      });
      if (ledger.monthTransactions.length === 0 && m.tipo === 'Projeção') {
        continue;
      }
      for (const item of ledger.checklist) {
        if (!item.matchedTx && item.recurring) {
          recMap.set(`${mKey}-${item.id}`, item.recurring);
        }
      }
      for (const tx of ledger.effectiveExpenseTxs) {
        aggregatedExp.push(
          tx.sheetRowNumber === 0 ? { ...tx, id: `${mKey}-${tx.id}` } : tx
        );
      }
      for (const tx of ledger.effectiveIncomeTxs) {
        aggregatedInc.push(
          tx.sheetRowNumber === 0 ? { ...tx, id: `${mKey}-${tx.id}` } : tx
        );
      }
      for (const tx of ledger.cardDetailTransactions) {
        aggregatedCardDetails.push(
          tx.sheetRowNumber === 0 ? { ...tx, id: `${mKey}-${tx.id}` } : tx
        );
      }
    }

    if (aggregatedExp.length > 0 || aggregatedInc.length > 0) {
      return {
        scopedExpenses: aggregatedExp,
        scopedIncomes: aggregatedInc,
        scopedCardDetails: aggregatedCardDetails,
        recurringBySyntheticId: recMap,
        scopeLabel:
          isProjectionYearSelected && projectionYearGroup
            ? `Projeção ${projectionYearGroup.year}`
            : 'Consolidado (todos os meses)',
      };
    }

    // For pure future projection years without live transactions yet, use the most detailed month cleanly
    if (mostDetailedMonth) {
      const refMonth = monthlyProjections.find(
        (m) =>
          (toCanonicalMonthKey(m.label) || normalizeText(m.label)) ===
          mostDetailedMonth.key
      );
      const refLedger = computeMonthLedger({
        monthLabel: refMonth?.label || mostDetailedMonth.label,
        transactions,
        recurrings,
        installments,
        includeUnlaunchedRecurrings: refMonth
          ? shouldIncludeUnlaunchedRecurrings(refMonth, transactions)
          : false,
      });
      return {
        scopedExpenses: refLedger.effectiveExpenseTxs,
        scopedIncomes: refLedger.effectiveIncomeTxs,
        scopedCardDetails: refLedger.cardDetailTransactions,
        recurringBySyntheticId: recMap,
        scopeLabel: `Referência detalhada: ${mostDetailedMonth.label}`,
      };
    }

    return {
      scopedExpenses: [] as Transaction[],
      scopedIncomes: [] as Transaction[],
      scopedCardDetails: [] as Transaction[],
      recurringBySyntheticId: recMap,
      scopeLabel: 'Base consolidada',
    };
  }, [
    activeMonthRow,
    activeMonthLedger,
    isProjectionYearSelected,
    projectionYearGroup,
    monthlyProjections,
    transactions,
    recurrings,
    installments,
    mostDetailedMonth,
  ]);

  // Consolidated multi-account balance totals & filters (excluding Investments and Swile / Vales from liquid bank cash)
  const accountsSummary = useMemo(() => {
    const split = splitBankAndBenefitBalances(bankBalances);
    const {
      cashAccounts,
      investmentAccounts,
      benefitAccounts,
      cashTotal: total,
      cashTotalPf: totalPf,
      cashTotalPj: totalPj,
      investmentTotal,
      benefitTotal,
    } = split;
    const hasPf = cashAccounts.some((b) => b.entity === 'PF');
    const hasPj = cashAccounts.some((b) => b.entity === 'PJ');
    const positiveSum = cashAccounts.reduce(
      (sum, b) => sum + (b.value > 0 ? b.value : 0),
      0
    );

    const visibleAccounts = cashAccounts
      .filter((b) =>
        accountEntityFilter === 'todos' ? true : b.entity === accountEntityFilter
      )
      .sort((a, b) => b.value - a.value);

    const sortedInvestments = [...investmentAccounts].sort(
      (a, b) => b.value - a.value
    );
    const sortedBenefits = [...benefitAccounts].sort((a, b) => b.value - a.value);

    return {
      total,
      totalPf,
      totalPj,
      hasPf,
      hasPj,
      positiveSum,
      cashAccounts,
      visibleAccounts,
      investmentAccounts: sortedInvestments,
      investmentTotal,
      benefitAccounts: sortedBenefits,
      benefitTotal,
    };
  }, [bankBalances, accountEntityFilter]);

  const investmentTxSummary = useMemo(
    () => summarizeInvestmentTransactions(transactions),
    [transactions]
  );

  const displayInvestmentTotal =
    accountsSummary.investmentAccounts.length > 0
      ? accountsSummary.investmentTotal
      : investmentTxSummary.netTotal;

  const hasInvestmentDetails =
    accountsSummary.investmentAccounts.length > 0 ||
    investmentTxSummary.entries.length > 0;

  const filteredResumoEntradas = useMemo(() => {
    const q = normalizeText(entradasSearch);
    return scopedIncomes.filter((t) => {
      if (entradasStatus === 'CONFIRMADO' && t.statusEnum !== 'CONFIRMADO') {
        return false;
      }
      if (entradasStatus === 'PENDENTE' && t.statusEnum === 'CONFIRMADO') {
        return false;
      }
      if (q) {
        const hay = normalizeText(
          `${t.desc} ${t.cat} ${t.via} ${t.ent} ${t.data} ${t.obsLimpa || t.obs}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedIncomes, entradasSearch, entradasStatus]);

  const filteredResumoSaidas = useMemo(() => {
    const q = normalizeText(saidasSearch);
    return scopedExpenses.filter((t) => {
      if (saidasStatus === 'CARTAO') {
        if (!t.isCartao) return false;
      } else if (
        saidasStatus === 'CONFIRMADO' &&
        t.statusEnum !== 'CONFIRMADO'
      ) {
        return false;
      } else if (saidasStatus === 'PENDENTE' && t.statusEnum === 'CONFIRMADO') {
        return false;
      }
      if (q) {
        const hay = normalizeText(
          `${t.desc} ${t.cat} ${t.via} ${t.ent} ${t.data} ${t.obsLimpa || t.obs}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedExpenses, saidasSearch, saidasStatus]);

  const filteredResumoEntradasTotal = useMemo(
    () =>
      Number(
        filteredResumoEntradas.reduce((acc, t) => acc + t.val, 0).toFixed(2)
      ),
    [filteredResumoEntradas]
  );

  const filteredResumoSaidasTotal = useMemo(
    () =>
      Number(
        filteredResumoSaidas.reduce((acc, t) => acc + t.val, 0).toFixed(2)
      ),
    [filteredResumoSaidas]
  );

  const cardExpenses = useMemo(
    () => scopedExpenses.filter((t) => t.isCartao),
    [scopedExpenses]
  );

  // Separate itemized card purchases/subscriptions (inside credit card statements) from consolidated invoice totals
  const detailedCardExpenses = useMemo(
    () => scopedCardDetails.filter((t) => !isGenericCardCategory(t.cat)),
    [scopedCardDetails]
  );

  const effectiveCartaoMode: 'categoria' | 'cartao' =
    cartaoMode === 'categoria' && detailedCardExpenses.length === 0
      ? 'cartao'
      : cartaoMode;

  // Donut 1: Gastos Gerais (default = Cartão Consolidado so ALL card spending is summed into "Cartão de Crédito")
  const gastosGeraisData: CategorySpend[] = useMemo(() => {
    if (scopedExpenses.length > 0) {
      if (geraisMode === 'consolidado') {
        return buildGroupedDonutData(
          scopedExpenses,
          (tx) => (tx.isCartao ? CARD_CONSOLIDATED_LABEL : tx.cat || 'Outros'),
          0,
          9
        );
      }
      return buildGroupedDonutData(
        scopedExpenses,
        (tx) => tx.cat || 'Outros',
        0,
        9
      );
    }
    return resumoCategories;
  }, [scopedExpenses, geraisMode, resumoCategories]);

  // Donut 2: Dentro do Cartão de Crédito (Detalhado por categoria real OR Por cartão/origem)
  const gastosCartaoData: CategorySpend[] = useMemo(() => {
    if (cardExpenses.length === 0 && detailedCardExpenses.length === 0) {
      return [];
    }
    if (effectiveCartaoMode === 'cartao') {
      return buildGroupedDonutData(
        cardExpenses,
        (tx) => tx.via || 'Cartão de Crédito',
        2,
        9
      );
    }
    return buildGroupedDonutData(
      detailedCardExpenses,
      (tx) => tx.cat || 'Outros',
      2,
      9
    );
  }, [cardExpenses, detailedCardExpenses, effectiveCartaoMode]);

  const totalGerais = useMemo(
    () =>
      Number(
        scopedExpenses.reduce((acc, tx) => acc + tx.val, 0).toFixed(2)
      ) || gastosGeraisData.reduce((a, b) => a + b.val, 0),
    [scopedExpenses, gastosGeraisData]
  );

  const totalAllCards = useMemo(
    () =>
      Number(cardExpenses.reduce((acc, tx) => acc + tx.val, 0).toFixed(2)),
    [cardExpenses]
  );

  const totalDetailedCards = useMemo(
    () =>
      Number(
        detailedCardExpenses.reduce((acc, tx) => acc + tx.val, 0).toFixed(2)
      ),
    [detailedCardExpenses]
  );

  const totalUnitemizedCards = useMemo(
    () => Math.max(0, Number((totalAllCards - totalDetailedCards).toFixed(2))),
    [totalAllCards, totalDetailedCards]
  );

  const totalCartaoShown =
    effectiveCartaoMode === 'cartao' ? totalAllCards : totalDetailedCards;

  // Donut 3 (Receitas & Saldos tab): Composição de Receitas no período ativo
  const receitasDonutData: CategorySpend[] = useMemo(() => {
    if (scopedIncomes.length === 0) return [];
    const grouped = buildGroupedDonutData(
      scopedIncomes,
      (tx) =>
        receitasMode === 'conta'
          ? tx.via || tx.ent || 'Conta Principal'
          : tx.cat || 'Receita',
      0,
      9
    );
    return grouped.map((item, idx) => ({
      ...item,
      color:
        item.cat === OTHER_CAT_LABEL
          ? '#94A3B8'
          : INCOME_PALETTE[idx % INCOME_PALETTE.length],
    }));
  }, [scopedIncomes, receitasMode]);

  const totalReceitasDonut = useMemo(
    () =>
      Number(scopedIncomes.reduce((acc, tx) => acc + tx.val, 0).toFixed(2)) ||
      receitasDonutData.reduce((a, b) => a + b.val, 0),
    [scopedIncomes, receitasDonutData]
  );

  // Donut 4 (Receitas & Saldos tab): Distribuição de Saldos Positivos por Conta / Entidade (apenas contas bancárias reais)
  const { saldosDonutData, totalSaldosPositivos, nonPositiveAccounts } =
    useMemo(() => {
      const cashOnly = accountsSummary.cashAccounts;
      const positives = cashOnly
        .filter((b) => b.value > 0.005)
        .sort((a, b) => b.value - a.value);
      const nonPositives = cashOnly.filter((b) => b.value <= 0.005);

      if (positives.length === 0) {
        return {
          saldosDonutData: [] as CategorySpend[],
          totalSaldosPositivos: 0,
          nonPositiveAccounts: nonPositives,
        };
      }

      if (saldosChartMode === 'entidade') {
        const pfItems = positives.filter((b) => b.entity === 'PF');
        const pjItems = positives.filter((b) => b.entity === 'PJ');
        const list: CategorySpend[] = [];
        if (pfItems.length > 0) {
          list.push({
            cat: 'Pessoa Física (PF)',
            val: Number(
              pfItems.reduce((s, b) => s + b.value, 0).toFixed(2)
            ),
            itemsCount: pfItems.length,
            color: '#4F46E5',
          });
        }
        if (pjItems.length > 0) {
          list.push({
            cat: 'Pessoa Jurídica (PJ)',
            val: Number(
              pjItems.reduce((s, b) => s + b.value, 0).toFixed(2)
            ),
            itemsCount: pjItems.length,
            color: '#059669',
          });
        }
        list.sort((a, b) => b.val - a.val);
        return {
          saldosDonutData: list,
          totalSaldosPositivos: Number(
            list.reduce((s, item) => s + item.val, 0).toFixed(2)
          ),
          nonPositiveAccounts: nonPositives,
        };
      }

      // Group by individual account label
      const maxNamed = 9;
      let slices: CategorySpend[];
      if (positives.length <= maxNamed + 1) {
        slices = positives.map((b, idx) => ({
          cat: b.label,
          val: Number(b.value.toFixed(2)),
          itemsCount: 1,
          color: BALANCE_PALETTE[idx % BALANCE_PALETTE.length],
        }));
      } else {
        const head = positives.slice(0, maxNamed).map((b, idx) => ({
          cat: b.label,
          val: Number(b.value.toFixed(2)),
          itemsCount: 1,
          color: BALANCE_PALETTE[idx % BALANCE_PALETTE.length],
        }));
        const tail = positives.slice(maxNamed);
        const tailVal = Number(
          tail.reduce((s, b) => s + b.value, 0).toFixed(2)
        );
        if (tailVal > 0.005) {
          head.push({
            cat: OTHER_ACCOUNT_LABEL,
            val: tailVal,
            itemsCount: tail.length,
            color: '#94A3B8',
          });
        }
        slices = head;
      }

      return {
        saldosDonutData: slices,
        totalSaldosPositivos: Number(
          positives.reduce((s, b) => s + b.value, 0).toFixed(2)
        ),
        nonPositiveAccounts: nonPositives,
      };
    }, [accountsSummary.cashAccounts, saldosChartMode]);

  const handleSliceClick = (
    chart: 'gerais' | 'cartao' | 'receitas' | 'saldos',
    idx: number,
    cat: string
  ) => {
    if (selectedSlice?.chart === chart && selectedSlice.idx === idx) {
      setSelectedSlice(null);
      return;
    }
    setSelectedSlice({ chart, idx, cat });
    setTimeout(() => {
      drilldownRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 60);
  };

  // Matching bank balance accounts when drilling down on the Saldos por Conta donut
  const drilldownAccounts = useMemo(() => {
    if (!selectedSlice || selectedSlice.chart !== 'saldos') return [];
    const { cat } = selectedSlice;
    const normCat = normalizeText(cat);
    const positives = accountsSummary.cashAccounts
      .filter((b) => b.value > 0.005)
      .sort((a, b) => b.value - a.value);

    if (saldosChartMode === 'entidade') {
      const targetEntity = normCat.includes('pj') ? 'PJ' : 'PF';
      return positives.filter((b) => b.entity === targetEntity);
    }

    if (cat === OTHER_ACCOUNT_LABEL) {
      const named = new Set(
        saldosDonutData
          .filter((c) => c.cat !== OTHER_ACCOUNT_LABEL)
          .map((c) => normalizeText(c.cat))
      );
      return positives.filter((b) => !named.has(normalizeText(b.label)));
    }

    return positives.filter((b) => normalizeText(b.label) === normCat);
  }, [selectedSlice, accountsSummary.cashAccounts, saldosChartMode, saldosDonutData]);

  const drilldownMatches = useMemo(() => {
    if (!selectedSlice) return [];
    const { chart, cat } = selectedSlice;
    const normCat = normalizeText(cat);

    if (chart === 'gerais') {
      if (geraisMode === 'consolidado') {
        if (cat === CARD_CONSOLIDATED_LABEL) {
          return cardExpenses;
        }
        const nonCard = scopedExpenses.filter((x) => !x.isCartao);
        if (cat === OTHER_CAT_LABEL) {
          const named = new Set(
            gastosGeraisData
              .filter(
                (c) =>
                  c.cat !== OTHER_CAT_LABEL &&
                  c.cat !== CARD_CONSOLIDATED_LABEL
              )
              .map((c) => normalizeText(c.cat))
          );
          return nonCard.filter((x) => !named.has(normalizeText(x.cat)));
        }
        return nonCard.filter((x) => normalizeText(x.cat) === normCat);
      }

      // geraisMode === 'categoria'
      if (cat === OTHER_CAT_LABEL) {
        const named = new Set(
          gastosGeraisData
            .filter((c) => c.cat !== OTHER_CAT_LABEL)
            .map((c) => normalizeText(c.cat))
        );
        return scopedExpenses.filter((x) => !named.has(normalizeText(x.cat)));
      }
      return scopedExpenses.filter((x) => normalizeText(x.cat) === normCat);
    }

    if (chart === 'receitas') {
      if (receitasMode === 'conta') {
        if (cat === OTHER_CAT_LABEL) {
          const named = new Set(
            receitasDonutData
              .filter((c) => c.cat !== OTHER_CAT_LABEL)
              .map((c) => normalizeText(c.cat))
          );
          return scopedIncomes.filter(
            (x) => !named.has(normalizeText(x.via || x.ent || 'Conta Principal'))
          );
        }
        return scopedIncomes.filter(
          (x) => normalizeText(x.via || x.ent || 'Conta Principal') === normCat
        );
      }

      if (cat === OTHER_CAT_LABEL) {
        const named = new Set(
          receitasDonutData
            .filter((c) => c.cat !== OTHER_CAT_LABEL)
            .map((c) => normalizeText(c.cat))
        );
        return scopedIncomes.filter((x) => !named.has(normalizeText(x.cat)));
      }
      return scopedIncomes.filter((x) => normalizeText(x.cat) === normCat);
    }

    if (chart === 'saldos') {
      const allScoped = [...scopedIncomes, ...scopedExpenses];
      if (saldosChartMode === 'entidade') {
        const targetEntity = normCat.includes('pj') ? 'PJ' : 'PF';
        return allScoped.filter((tx) => {
          const ent = normalizeText(tx.ent);
          const via = normalizeText(tx.via);
          if (targetEntity === 'PJ') {
            return ent.includes('pj') || via.includes('pj');
          }
          return !ent.includes('pj') && !via.includes('pj');
        });
      }

      const keywords = drilldownAccounts
        .flatMap((acc) => [
          normalizeText(acc.institution),
          normalizeText(acc.label),
        ])
        .flatMap((text) =>
          text
            .split(/[\s\-()\/]+/)
            .filter(
              (tok) =>
                tok.length >= 2 &&
                ![
                  'conta',
                  'banco',
                  'corrente',
                  'saldo',
                  'poupanca',
                  'investimento',
                  'reserva',
                  'pf',
                  'pj',
                  'de',
                  'da',
                  'do',
                ].includes(tok)
            )
        );
      const uniqueKeywords = Array.from(new Set(keywords));
      if (uniqueKeywords.length === 0) return [];
      return allScoped.filter((tx) => {
        const hay = normalizeText(`${tx.via} ${tx.ent} ${tx.desc}`);
        return uniqueKeywords.some((kw) => hay.includes(kw));
      });
    }

    // chart === 'cartao'
    if (effectiveCartaoMode === 'cartao') {
      if (cat === OTHER_CAT_LABEL) {
        const named = new Set(
          gastosCartaoData
            .filter((c) => c.cat !== OTHER_CAT_LABEL)
            .map((c) => normalizeText(c.cat))
        );
        return cardExpenses.filter((x) => !named.has(normalizeText(x.via)));
      }
      return cardExpenses.filter((x) => normalizeText(x.via) === normCat);
    }

    // effectiveCartaoMode === 'categoria'
    if (cat === OTHER_CAT_LABEL) {
      const named = new Set(
        gastosCartaoData
          .filter((c) => c.cat !== OTHER_CAT_LABEL)
          .map((c) => normalizeText(c.cat))
      );
      return detailedCardExpenses.filter(
        (x) => !named.has(normalizeText(x.cat))
      );
    }
    return detailedCardExpenses.filter((x) => normalizeText(x.cat) === normCat);
  }, [
    selectedSlice,
    geraisMode,
    effectiveCartaoMode,
    receitasMode,
    saldosChartMode,
    scopedExpenses,
    scopedIncomes,
    cardExpenses,
    detailedCardExpenses,
    gastosGeraisData,
    gastosCartaoData,
    receitasDonutData,
    drilldownAccounts,
  ]);

  const drilldownTotal = useMemo(() => {
    if (selectedSlice?.chart === 'saldos') {
      return Number(
        drilldownAccounts.reduce((a, b) => a + b.value, 0).toFixed(2)
      );
    }
    return Number(drilldownMatches.reduce((a, b) => a + b.val, 0).toFixed(2));
  }, [selectedSlice, drilldownAccounts, drilldownMatches]);

  const barChartData = useMemo(() => {
    return monthlyProjections.slice(0, 12).map((m) => ({
      mes: m.label.includes('/')
        ? `${m.label.slice(0, 3)}/${m.label.slice(-2)}`
        : m.label.slice(0, 6),
      Receitas: m.rec,
      Despesas: m.desp,
    }));
  }, [monthlyProjections]);

  const consolidatedTotals = useMemo(() => {
    const rec = monthlyProjections.reduce((a, b) => a + b.rec, 0);
    const desp = monthlyProjections.reduce((a, b) => a + b.desp, 0);
    return { rec, desp, res: rec - desp };
  }, [monthlyProjections]);

  const hasAnyDonutSection =
    gastosGeraisData.length > 0 ||
    gastosCartaoData.length > 0 ||
    receitasDonutData.length > 0 ||
    bankBalances.length > 0;

  return (
    <div className="space-y-6">
      {/* 1. Liquid Bank Cash + Separate Investments & Reserves side-by-side */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-2 gap-4 ${
          !showAccountsBreakdown && !showInvestmentsBreakdown
            ? 'items-stretch'
            : 'items-start'
        }`}
      >
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0 flex flex-col">
        <div className="px-4 sm:px-5 py-4 flex-1 flex flex-col justify-between gap-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
              <Landmark className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Quanto tenho em contas
                </p>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  · Saldo disponível
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-0.5">
                <p
                  className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
                    accountsSummary.total >= 0
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-red-600 dark:text-rose-400'
                  }`}
                >
                  {fmtBRL(accountsSummary.total)}
                </p>
              </div>
              {accountsSummary.cashAccounts.length > 0 ? (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {accountsSummary.cashAccounts.length}{' '}
                    {accountsSummary.cashAccounts.length === 1
                      ? 'conta'
                      : 'contas'}
                  </span>
                  {accountsSummary.hasPf && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        PF:{' '}
                        <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {fmtBRL(accountsSummary.totalPf)}
                        </strong>
                      </span>
                    </>
                  )}
                  {accountsSummary.hasPj && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        PJ:{' '}
                        <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {fmtBRL(accountsSummary.totalPj)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Adicione suas contas bancárias para somar o saldo total
                </p>
              )}
              {accountsSummary.benefitAccounts.length > 0 && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Benefícios / Vales (à parte, fora do saldo em conta):{' '}
                  <strong className="font-mono tabular-nums text-violet-700 dark:text-violet-400">
                    {fmtBRL(accountsSummary.benefitTotal)}
                  </strong>{' '}
                  <span className="text-slate-400 dark:text-slate-500">
                    (
                    {accountsSummary.benefitAccounts
                      .map((b) => b.label)
                      .join(', ')}
                    )
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {(accountsSummary.cashAccounts.length > 0 ||
              accountsSummary.benefitAccounts.length > 0) && (
              <button
                type="button"
                onClick={() => setShowAccountsBreakdown((prev) => !prev)}
                aria-expanded={showAccountsBreakdown}
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {showAccountsBreakdown ? (
                  <>
                    Ocultar contas
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Ver contas (
                    {accountsSummary.cashAccounts.length +
                      accountsSummary.benefitAccounts.length}
                    )
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAddAccountBalance}
              className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar conta
            </button>

            <button
              type="button"
              onClick={() => onJumpTab('pendencias')}
              className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Contas a pagar
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Pending Complete-Statement Balance Alert */}
        {bankBalances.some((b) => isPendingBalanceNote(b.detail)) && (
          <button
            type="button"
            onClick={() => setShowAccountsBreakdown(true)}
            className="w-full text-left px-5 py-2.5 bg-amber-50/80 dark:bg-amber-950/40 border-t border-amber-200/80 dark:border-amber-800/60 flex items-start sm:items-center gap-2 text-xs text-amber-900 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/60 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-snug">
              <strong>Nota pendente de saldo:</strong>{' '}
              {bankBalances
                .filter((b) => isPendingBalanceNote(b.detail))
                .map((b) => b.label)
                .join(', ')}{' '}
              — falta o extrato completo com o saldo da conta para confirmar o
              saldo real.
            </span>
          </button>
        )}

        {/* Expandable Per-Account Breakdown */}
        {showAccountsBreakdown && bankBalances.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40">
            <div className="px-5 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {bankBalances.some((b) => b.source === 'saldos_tab')
                  ? 'Detalhamento por instituição · Origem: aba Saldos Contas'
                  : 'Lido automaticamente da planilha · Clique no lápis para salvar seus saldos reais em Saldos Contas'}
              </span>
              {accountsSummary.hasPf && accountsSummary.hasPj && (
                <div className="inline-flex p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md text-[11px]">
                  {(['todos', 'PF', 'PJ'] as const).map((entOpt) => (
                    <button
                      key={entOpt}
                      type="button"
                      onClick={() => setAccountEntityFilter(entOpt)}
                      className={`px-2.5 py-0.5 rounded font-semibold transition-colors ${
                        accountEntityFilter === entOpt
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {entOpt === 'todos' ? 'Todas' : entOpt}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {accountsSummary.visibleAccounts.map((acc) => {
                const sharePct =
                  accountsSummary.positiveSum > 0 && acc.value > 0
                    ? (acc.value / accountsSummary.positiveSum) * 100
                    : 0;
                const originHint = acc.tabTitle
                  ? acc.sheetRowNumber
                    ? `${acc.tabTitle} (L${acc.sheetRowNumber})`
                    : acc.tabTitle
                  : '';
                return (
                  <div
                    key={acc.id}
                    className="px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-white dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc.label}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {acc.entity}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{acc.category}</span>
                        {originHint && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {originHint}
                            </span>
                          </>
                        )}
                        {acc.detail &&
                          !isPendingBalanceNote(acc.detail) &&
                          acc.detail !== acc.tabTitle && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{acc.detail}</span>
                            </>
                          )}
                        {acc.updatedBy && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Por: {formatShortActor(acc.updatedBy)}</span>
                          </>
                        )}
                      </div>
                      {isPendingBalanceNote(acc.detail) && (
                        <p className="mt-1 inline-flex items-start gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            Saldo estimado · Falta o extrato completo com o saldo
                            da conta para confirmar o valor real.
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {sharePct > 0 && (
                        <div className="hidden md:flex items-center gap-2 w-28">
                          <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                              style={{ width: `${Math.min(100, sharePct)}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 w-10 text-right">
                            {fmtPercent(sharePct)}
                          </span>
                        </div>
                      )}

                      <span
                        className={`text-sm font-mono font-bold tabular-nums min-w-[100px] text-right ${
                          acc.value < 0
                            ? 'text-red-600 dark:text-rose-400'
                            : acc.value > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {fmtBRL(acc.value)}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditAccountBalance(acc)}
                          title="Atualizar saldo desta conta"
                          aria-label={`Atualizar saldo de ${acc.label}`}
                          className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {acc.source === 'saldos_tab' && (
                          <button
                            type="button"
                            onClick={() => onDeleteAccountBalance(acc)}
                            title="Remover conta da aba Saldos Contas"
                            aria-label={`Remover ${acc.label}`}
                            className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {accountsSummary.benefitAccounts.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 bg-violet-50/40 dark:bg-violet-950/20">
                <div className="px-5 py-2 border-b border-violet-200/70 dark:border-violet-900/50 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-violet-900 dark:text-violet-300">
                    Benefícios &amp; Vales (à parte — não somados ao dinheiro em
                    conta)
                  </span>
                  <span className="font-mono font-bold tabular-nums text-violet-800 dark:text-violet-300">
                    {fmtBRL(accountsSummary.benefitTotal)}
                  </span>
                </div>
                <div className="divide-y divide-violet-200/50 dark:divide-violet-900/40">
                  {accountsSummary.benefitAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="px-5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-white/70 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          Benefício / Vale · Não entra no saldo bancário
                          {acc.detail && acc.detail !== acc.tabTitle
                            ? ` · ${acc.detail}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-mono font-bold tabular-nums text-violet-700 dark:text-violet-300 min-w-[100px] text-right">
                          {fmtBRL(acc.value)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditAccountBalance(acc)}
                            title="Atualizar saldo deste benefício"
                            aria-label={`Atualizar saldo de ${acc.label}`}
                            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {acc.source === 'saldos_tab' && (
                            <button
                              type="button"
                              onClick={() => onDeleteAccountBalance(acc)}
                              title="Remover benefício da aba Saldos Contas"
                              aria-label={`Remover ${acc.label}`}
                              className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Dedicated Investments & Reserves Card (strictly separated from liquid cash) */}
      <section className="bg-white dark:bg-slate-900 border border-emerald-200/90 dark:border-emerald-900/60 rounded-xl overflow-hidden min-w-0 flex flex-col">
        <div className="px-4 sm:px-5 py-4 flex-1 flex flex-col justify-between gap-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Investimentos &amp; Reservas
                </p>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  · Fora do saldo em conta
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-0.5">
                <p className="text-2xl font-bold font-mono tabular-nums tracking-tight text-emerald-700 dark:text-emerald-400">
                  {fmtBRL(displayInvestmentTotal)}
                </p>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {accountsSummary.investmentAccounts.length > 0 ? (
                  <>
                    {accountsSummary.investmentAccounts.length}{' '}
                    {accountsSummary.investmentAccounts.length === 1
                      ? 'carteira cadastrada'
                      : 'carteiras cadastradas'}
                    {investmentTxSummary.entries.length > 0 && (
                      <>
                        {' '}
                        · Aportes registrados:{' '}
                        <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {fmtBRL(investmentTxSummary.netTotal)}
                        </strong>
                      </>
                    )}
                  </>
                ) : investmentTxSummary.entries.length > 0 ? (
                  <>
                    {investmentTxSummary.entries.length}{' '}
                    {investmentTxSummary.entries.length === 1
                      ? 'aplicação registrada'
                      : 'aplicações registradas'}{' '}
                    nos lançamentos
                  </>
                ) : (
                  'Cadastre CDB, Tesouro ou corretora à parte do caixa'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {hasInvestmentDetails && (
              <button
                type="button"
                onClick={() => setShowInvestmentsBreakdown((prev) => !prev)}
                aria-expanded={showInvestmentsBreakdown}
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/50 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {showInvestmentsBreakdown ? (
                  <>
                    Ocultar detalhes
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Ver detalhes (
                    {accountsSummary.investmentAccounts.length > 0
                      ? accountsSummary.investmentAccounts.length
                      : investmentTxSummary.entries.length}
                    )
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={
                onOpenAddInvestmentAccount || onOpenAddAccountBalance
              }
              className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {accountsSummary.investmentAccounts.length > 0
                ? 'Adicionar carteira'
                : 'Cadastrar carteira'}
            </button>
          </div>
        </div>

        {/* Expandable Investments Breakdown (Registered Investment Accounts + Recorded Applications) */}
        {showInvestmentsBreakdown && hasInvestmentDetails && (
          <div className="border-t border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/25 dark:bg-emerald-950/15 divide-y divide-emerald-200/50 dark:divide-emerald-900/40">
            {accountsSummary.investmentAccounts.length > 0 && (
              <div>
                <div className="px-4 py-2 text-[11px] font-semibold text-emerald-900 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/35">
                  Carteiras de investimento ({accountsSummary.investmentAccounts.length})
                </div>
                <div className="divide-y divide-emerald-200/40 dark:divide-emerald-900/30">
                  {accountsSummary.investmentAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-white/70 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {acc.entity} · {acc.category}
                          {acc.detail && acc.detail !== acc.tabTitle
                            ? ` · ${acc.detail}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs sm:text-sm font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {fmtBRL(acc.value)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditAccountBalance(acc)}
                          title="Atualizar saldo deste investimento"
                          aria-label={`Atualizar ${acc.label}`}
                          className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {acc.source === 'saldos_tab' && (
                          <button
                            type="button"
                            onClick={() => onDeleteAccountBalance(acc)}
                            title="Remover carteira"
                            aria-label={`Remover ${acc.label}`}
                            className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {investmentTxSummary.entries.length > 0 && (
              <div>
                <div className="px-4 py-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-900/50">
                  <span>
                    Aplicações registradas ({investmentTxSummary.entries.length})
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtBRL(investmentTxSummary.netTotal)}
                  </span>
                </div>
                <div className="divide-y divide-slate-200/60 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {investmentTxSummary.entries.map(({ tx, isRedemption }) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tx.desc}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {tx.data} · {tx.via}
                          {isRedemption ? ' · Resgate' : ' · Aplicação'}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
                          isRedemption
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isRedemption ? '− ' : '+ '}
                        {fmtBRL(tx.val)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      </div>

      {/* 2. Dynamic Period Switcher */}
      {periodOptions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Período do resumo"
            className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto no-scrollbar max-w-full"
          >
            {periodOptions.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activePeriodId === item.id}
                onClick={() => {
                  setSelectedPeriodId(item.id);
                  setSelectedSlice(null);
                  if (
                    onChangeMonthIdx &&
                    item.id !== 'consolidado' &&
                    !item.id.startsWith('proj-')
                  ) {
                    const idx = monthlyProjections.findIndex(
                      (m) => m.id === item.id
                    );
                    if (idx >= 0) onChangeMonthIdx(idx);
                  }
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 capitalize ${
                  activePeriodId === item.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. Primary KPI Strip (2x2 on mobile, 4-column on desktop) */}
      {kpis.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
          {kpis.map((kpi, idx) => (
            <div
              key={kpi.label}
              className={`p-4 sm:p-5 border-slate-200 dark:border-slate-800 ${
                idx < 2 ? 'border-b lg:border-b-0' : ''
              } ${idx % 2 === 0 ? 'border-r' : 'lg:border-r'} ${
                idx === kpis.length - 1 ? 'lg:border-r-0' : ''
              }`}
            >
              <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 capitalize truncate">
                {kpi.label}
              </p>
              <p
                className={`mt-1 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-tight truncate ${
                  kpi.tone === 'positive'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : kpi.tone === 'negative'
                      ? 'text-red-600 dark:text-rose-400'
                      : kpi.tone === 'accent'
                        ? 'text-indigo-700 dark:text-indigo-400'
                        : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {kpi.value}
              </p>
              <p className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {kpi.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 4. Interactive Donut Showcase with Segmented Tabs: Despesas & Cartões vs Receitas & Saldos */}
      {hasAnyDonutSection && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Visão dos gráficos de composição"
              className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-full sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={donutView === 'despesas'}
                onClick={() => {
                  setDonutView('despesas');
                  setSelectedSlice(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  donutView === 'despesas'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Gastos e Cartões</span>
                <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {fmtBRL(totalGerais)}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={donutView === 'receitas_saldos'}
                onClick={() => {
                  setDonutView('receitas_saldos');
                  setSelectedSlice(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  donutView === 'receitas_saldos'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Receitas e Saldos</span>
                <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                  {fmtBRL(
                    totalReceitasDonut > 0
                      ? totalReceitasDonut
                      : accountsSummary.total
                  )}
                </span>
              </button>
            </div>
          </div>

          {donutView === 'despesas' ? (
            (gastosGeraisData.length > 0 || gastosCartaoData.length > 0) ? (
              <>
                {gastosGeraisData.length > 0 && gastosCartaoData.length > 0 && (
                  <div className="lg:hidden flex p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setMobileChart('gerais')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                        mobileChart === 'gerais'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      1. Gastos Gerais
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileChart('cartao')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                        mobileChart === 'cartao'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      2. Dentro do Cartão
                    </button>
                  </div>
                )}

                <div
                  className={`grid grid-cols-1 ${
                    gastosCartaoData.length > 0 ? 'lg:grid-cols-2' : ''
                  } gap-6`}
                >
                  {gastosGeraisData.length > 0 && (
                    <section
                      className={`${
                        mobileChart === 'gerais' ||
                        gastosCartaoData.length === 0
                          ? 'block'
                          : 'hidden lg:block'
                      } bg-white dark:bg-slate-900 border rounded-xl p-5 transition-all duration-300 ease-out ${
                        selectedSlice?.chart === 'gerais'
                          ? 'border-indigo-500 ring-1 ring-indigo-500/25 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            1. Gastos Gerais{' '}
                            <span className="font-medium text-slate-500 dark:text-slate-400">
                              (
                              {geraisMode === 'consolidado'
                                ? 'Cartão Consolidado'
                                : 'Por Categoria'}
                              )
                            </span>
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                            {scopeLabel} · {scopedExpenses.length} despesas ·
                            Clique para detalhar
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setGeraisMode('consolidado');
                                setSelectedSlice(null);
                              }}
                              className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                                geraisMode === 'consolidado'
                                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              Consolidado
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setGeraisMode('categoria');
                                setSelectedSlice(null);
                              }}
                              className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                                geraisMode === 'categoria'
                                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              Categoria
                            </button>
                          </div>
                          <span className="text-xs font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                            {fmtBRL(totalGerais)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-center">
                        <div className="sm:col-span-2">
                          <InteractiveDonutChart
                            data={gastosGeraisData}
                            isDark={isDark}
                            selectedIdx={
                              selectedSlice?.chart === 'gerais'
                                ? selectedSlice.idx
                                : null
                            }
                            totalLabel="Total"
                            totalValue={totalGerais}
                            totalValueClassName="text-slate-900 dark:text-slate-100"
                            onSelectSlice={(idx, cat) =>
                              handleSliceClick('gerais', idx, cat)
                            }
                          />
                        </div>

                        <div className="sm:col-span-3 divide-y divide-slate-100 dark:divide-slate-800">
                          {gastosGeraisData.map((item, idx) => {
                            const isSelected =
                              selectedSlice?.chart === 'gerais' &&
                              selectedSlice.idx === idx;
                            const pct =
                              totalGerais > 0
                                ? (item.val / totalGerais) * 100
                                : 0;
                            return (
                              <button
                                key={item.cat}
                                type="button"
                                onClick={() =>
                                  handleSliceClick('gerais', idx, item.cat)
                                }
                                className={`w-full py-1.5 px-2 text-left flex items-center justify-between gap-2 text-xs rounded transition-colors ${
                                  isSelected
                                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 font-semibold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: item.color }}
                                  />
                                  <span className="truncate">{item.cat}</span>
                                </span>
                                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                  {fmtBRL(item.val)}{' '}
                                  <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                                    ({fmtPercent(pct)})
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>
                  )}

                  {gastosCartaoData.length > 0 && (
                    <section
                      className={`${
                        mobileChart === 'cartao' ? 'block' : 'hidden lg:block'
                      } bg-white dark:bg-slate-900 border rounded-xl p-5 transition-all duration-300 ease-out ${
                        selectedSlice?.chart === 'cartao'
                          ? 'border-indigo-500 ring-1 ring-indigo-500/25 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            2. Dentro do Cartão de Crédito{' '}
                            <span className="font-medium text-slate-500 dark:text-slate-400">
                              (
                              {effectiveCartaoMode === 'categoria'
                                ? 'Detalhado'
                                : 'Por Cartão'}
                              )
                            </span>
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {effectiveCartaoMode === 'categoria'
                              ? `${detailedCardExpenses.length} compras detalhadas · Clique para filtrar`
                              : `${cardExpenses.length} lançamentos no cartão · Clique para filtrar`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {detailedCardExpenses.length > 0 && (
                            <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  setCartaoMode('categoria');
                                  setSelectedSlice(null);
                                }}
                                className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                                  effectiveCartaoMode === 'categoria'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                Detalhado
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCartaoMode('cartao');
                                  setSelectedSlice(null);
                                }}
                                className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                                  effectiveCartaoMode === 'cartao'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                Por Cartão
                              </button>
                            </div>
                          )}
                          <span className="text-xs font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
                            {fmtBRL(totalCartaoShown)}
                          </span>
                        </div>
                      </div>

                      {effectiveCartaoMode === 'categoria' &&
                        totalUnitemizedCards > 0.05 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                            Detalhado por categoria:{' '}
                            <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {fmtBRL(totalDetailedCards)}
                            </strong>{' '}
                            · Faturas sem abertura:{' '}
                            <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {fmtBRL(totalUnitemizedCards)}
                            </strong>{' '}
                            · Total cartões:{' '}
                            <strong className="font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                              {fmtBRL(totalAllCards)}
                            </strong>
                          </p>
                        )}

                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-center">
                        <div className="sm:col-span-2">
                          <InteractiveDonutChart
                            data={gastosCartaoData}
                            isDark={isDark}
                            selectedIdx={
                              selectedSlice?.chart === 'cartao'
                                ? selectedSlice.idx
                                : null
                            }
                            totalLabel="Cartões"
                            totalValue={totalCartaoShown}
                            totalValueClassName="text-indigo-700 dark:text-indigo-400"
                            onSelectSlice={(idx, cat) =>
                              handleSliceClick('cartao', idx, cat)
                            }
                          />
                        </div>

                        <div className="sm:col-span-3 divide-y divide-slate-100 dark:divide-slate-800">
                          {gastosCartaoData.map((item, idx) => {
                            const isSelected =
                              selectedSlice?.chart === 'cartao' &&
                              selectedSlice.idx === idx;
                            const pct =
                              totalCartaoShown > 0
                                ? (item.val / totalCartaoShown) * 100
                                : 0;
                            return (
                              <button
                                key={item.cat}
                                type="button"
                                onClick={() =>
                                  handleSliceClick('cartao', idx, item.cat)
                                }
                                className={`w-full py-1.5 px-2 text-left flex items-center justify-between gap-2 text-xs rounded transition-colors ${
                                  isSelected
                                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 font-semibold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: item.color }}
                                  />
                                  <span className="truncate">{item.cat}</span>
                                </span>
                                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                  {fmtBRL(item.val)}{' '}
                                  <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                                    ({fmtPercent(pct)})
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhuma despesa registrada neste período.
              </div>
            )
          ) : (
            /* Receitas & Saldos Interactive Dual Donut Showcase */
            <>
              <div className="lg:hidden flex p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMobileReceitasChart('receitas')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    mobileReceitasChart === 'receitas'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  1. Receitas
                </button>
                <button
                  type="button"
                  onClick={() => setMobileReceitasChart('saldos')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    mobileReceitasChart === 'saldos'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  2. Saldos por Conta
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Donut 1: Receitas do Período */}
                <section
                  className={`${
                    mobileReceitasChart === 'receitas'
                      ? 'block'
                      : 'hidden lg:block'
                  } bg-white dark:bg-slate-900 border rounded-xl p-5 transition-all duration-300 ease-out ${
                    selectedSlice?.chart === 'receitas'
                      ? 'border-emerald-500 ring-1 ring-emerald-500/25 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        1. Receitas do Período{' '}
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          (
                          {receitasMode === 'categoria'
                            ? 'Por Categoria'
                            : 'Por Conta / Origem'}
                          )
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                        {scopeLabel} · {scopedIncomes.length}{' '}
                        {scopedIncomes.length === 1 ? 'entrada' : 'entradas'} ·
                        Clique para detalhar
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setReceitasMode('categoria');
                            setSelectedSlice(null);
                          }}
                          className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                            receitasMode === 'categoria'
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          Categoria
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReceitasMode('conta');
                            setSelectedSlice(null);
                          }}
                          className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                            receitasMode === 'conta'
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          Por Conta
                        </button>
                      </div>
                      <span className="text-xs font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {fmtBRL(totalReceitasDonut)}
                      </span>
                    </div>
                  </div>

                  {receitasDonutData.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-center">
                      <div className="sm:col-span-2">
                        <InteractiveDonutChart
                          data={receitasDonutData}
                          isDark={isDark}
                          selectedIdx={
                            selectedSlice?.chart === 'receitas'
                              ? selectedSlice.idx
                              : null
                          }
                          totalLabel="Receitas"
                          totalValue={totalReceitasDonut}
                          totalValueClassName="text-emerald-700 dark:text-emerald-400"
                          onSelectSlice={(idx, cat) =>
                            handleSliceClick('receitas', idx, cat)
                          }
                        />
                      </div>

                      <div className="sm:col-span-3 divide-y divide-slate-100 dark:divide-slate-800">
                        {receitasDonutData.map((item, idx) => {
                          const isSelected =
                            selectedSlice?.chart === 'receitas' &&
                            selectedSlice.idx === idx;
                          const pct =
                            totalReceitasDonut > 0
                              ? (item.val / totalReceitasDonut) * 100
                              : 0;
                          return (
                            <button
                              key={item.cat}
                              type="button"
                              onClick={() =>
                                handleSliceClick('receitas', idx, item.cat)
                              }
                              className={`w-full py-1.5 px-2 text-left flex items-center justify-between gap-2 text-xs rounded transition-colors ${
                                isSelected
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-semibold'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: item.color }}
                                />
                                <span className="truncate">{item.cat}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                {fmtBRL(item.val)}{' '}
                                <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                                  ({fmtPercent(pct)})
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhuma receita registrada neste período.
                    </div>
                  )}
                </section>

                {/* Donut 2: Saldos por Conta */}
                <section
                  className={`${
                    mobileReceitasChart === 'saldos'
                      ? 'block'
                      : 'hidden lg:block'
                  } bg-white dark:bg-slate-900 border rounded-xl p-5 transition-all duration-300 ease-out ${
                    selectedSlice?.chart === 'saldos'
                      ? 'border-indigo-500 ring-1 ring-indigo-500/25 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        2. Saldos por Conta{' '}
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          (
                          {saldosChartMode === 'conta'
                            ? 'Por Instituição'
                            : 'PF vs PJ'}
                          )
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {accountsSummary.cashAccounts.length}{' '}
                        {accountsSummary.cashAccounts.length === 1
                          ? 'conta bancária'
                          : 'contas bancárias'}{' '}
                        · Sem vales/benefícios · Clique para inspecionar
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {accountsSummary.hasPf && accountsSummary.hasPj && (
                        <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setSaldosChartMode('conta');
                              setSelectedSlice(null);
                            }}
                            className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                              saldosChartMode === 'conta'
                                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            Por Conta
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSaldosChartMode('entidade');
                              setSelectedSlice(null);
                            }}
                            className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                              saldosChartMode === 'entidade'
                                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            PF vs PJ
                          </button>
                        </div>
                      )}
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums ${
                          accountsSummary.total >= 0
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-red-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(accountsSummary.total)}
                      </span>
                    </div>
                  </div>

                  {nonPositiveAccounts.length > 0 && saldosDonutData.length > 0 && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                      Saldos positivos no gráfico:{' '}
                      <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {fmtBRL(totalSaldosPositivos)}
                      </strong>{' '}
                      · {nonPositiveAccounts.length}{' '}
                      {nonPositiveAccounts.length === 1
                        ? 'conta zerada/negativa'
                        : 'contas zeradas/negativas'}{' '}
                      · Líquido total:{' '}
                      <strong
                        className={`font-mono tabular-nums ${
                          accountsSummary.total >= 0
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-red-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(accountsSummary.total)}
                      </strong>
                    </p>
                  )}

                  {saldosDonutData.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-center">
                      <div className="sm:col-span-2">
                        <InteractiveDonutChart
                          data={saldosDonutData}
                          isDark={isDark}
                          selectedIdx={
                            selectedSlice?.chart === 'saldos'
                              ? selectedSlice.idx
                              : null
                          }
                          totalLabel="Em Contas"
                          totalValue={totalSaldosPositivos}
                          totalValueClassName="text-indigo-700 dark:text-indigo-400"
                          onSelectSlice={(idx, cat) =>
                            handleSliceClick('saldos', idx, cat)
                          }
                        />
                      </div>

                      <div className="sm:col-span-3 divide-y divide-slate-100 dark:divide-slate-800">
                        {saldosDonutData.map((item, idx) => {
                          const isSelected =
                            selectedSlice?.chart === 'saldos' &&
                            selectedSlice.idx === idx;
                          const pct =
                            totalSaldosPositivos > 0
                              ? (item.val / totalSaldosPositivos) * 100
                              : 0;
                          return (
                            <button
                              key={item.cat}
                              type="button"
                              onClick={() =>
                                handleSliceClick('saldos', idx, item.cat)
                              }
                              className={`w-full py-1.5 px-2 text-left flex items-center justify-between gap-2 text-xs rounded transition-colors ${
                                isSelected
                                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 font-semibold'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: item.color }}
                                />
                                <span className="truncate">{item.cat}</span>
                              </span>
                              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                {fmtBRL(item.val)}{' '}
                                <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                                  ({fmtPercent(pct)})
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="py-8 text-center space-y-3">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {accountsSummary.cashAccounts.length === 0
                          ? 'Nenhuma conta bancária cadastrada ainda para distribuir saldos.'
                          : 'Nenhuma conta bancária com saldo positivo disponível para o gráfico.'}
                      </p>
                      <button
                        type="button"
                        onClick={onOpenAddAccountBalance}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Adicionar conta
                      </button>
                    </div>
                  )}
                  {accountsSummary.benefitAccounts.length > 0 && (
                    <p className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      Benefícios / Vales à parte (fora do gráfico de contas):{' '}
                      <strong className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                        {fmtBRL(accountsSummary.benefitTotal)}
                      </strong>
                    </p>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      )}

      {/* Drill-down panel */}
      {selectedSlice && (
        <section
          key={`${selectedSlice.chart}-${selectedSlice.cat}`}
          ref={drilldownRef}
          className={`panel-reveal bg-white dark:bg-slate-900 border-2 rounded-xl overflow-hidden shadow-xs ${
            selectedSlice.chart === 'receitas'
              ? 'border-emerald-500/60'
              : 'border-indigo-500/60'
          }`}
        >
          <div
            className={`px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 ${
              selectedSlice.chart === 'receitas'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60'
                : 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/60'
            }`}
          >
            <div>
              <p
                className={`text-xs font-medium ${
                  selectedSlice.chart === 'receitas'
                    ? 'text-emerald-800 dark:text-emerald-300'
                    : 'text-indigo-800 dark:text-indigo-300'
                }`}
              >
                {selectedSlice.chart === 'gerais'
                  ? 'Gastos Gerais'
                  : selectedSlice.chart === 'cartao'
                    ? 'Dentro do Cartão'
                    : selectedSlice.chart === 'receitas'
                      ? 'Receitas do Período'
                      : 'Saldo em Conta'}{' '}
                · {selectedSlice.cat}
              </p>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {selectedSlice.chart === 'saldos'
                  ? `${drilldownAccounts.length} ${
                      drilldownAccounts.length === 1 ? 'conta' : 'contas'
                    } · ${drilldownMatches.length} ${
                      drilldownMatches.length === 1
                        ? 'movimentação no período'
                        : 'movimentações no período'
                    }`
                  : `${drilldownMatches.length} ${
                      drilldownMatches.length === 1
                        ? 'comprovante encontrado'
                        : 'comprovantes encontrados'
                    }`}
              </h3>
            </div>
            <div className="flex items-center gap-4">
              <span
                className={`text-sm font-mono font-bold tabular-nums ${
                  selectedSlice.chart === 'receitas'
                    ? 'text-emerald-800 dark:text-emerald-300'
                    : 'text-indigo-800 dark:text-indigo-300'
                }`}
              >
                {fmtBRL(drilldownTotal)}
              </span>
              <button
                type="button"
                onClick={() => setSelectedSlice(null)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg transition-colors"
              >
                Limpar filtro
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {selectedSlice.chart === 'saldos' && drilldownAccounts.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40">
              {drilldownAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {acc.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {acc.entity}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{acc.category}</span>
                      {acc.detail && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{acc.detail}</span>
                        </>
                      )}
                      {acc.updatedBy && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Por: {formatShortActor(acc.updatedBy)}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtBRL(acc.value)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditAccountBalance(acc)}
                      title="Atualizar saldo desta conta"
                      aria-label={`Atualizar saldo de ${acc.label}`}
                      className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {drilldownMatches.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                {selectedSlice.chart === 'saldos'
                  ? 'Nenhuma movimentação vinculada a esta conta no período selecionado.'
                  : 'Nenhum lançamento detalhado encontrado na aba Lançamentos para esta fatia.'}
              </p>
            ) : (
              drilldownMatches.map((m) => (
                <div
                  key={m.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {m.desc}
                      </p>
                      <SpendingTypeLabel
                        cat={m.cat}
                        desc={m.desc}
                        via={m.via}
                        tipo={m.tipo}
                        compact
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate flex items-center gap-1.5 flex-wrap">
                      <span>{m.data}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>{m.via}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>{m.cat}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span
                        className={
                          m.origem === 'MANUAL'
                            ? 'text-amber-700 dark:text-amber-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5'
                        }
                      >
                        {m.origem === 'EXPORTADO' && (
                          <Lock className="w-2.5 h-2.5 inline" />
                        )}
                        {m.origem === 'MANUAL' ? 'Manual' : 'Exportado'}
                      </span>
                      {m.autor && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span
                            title={`Lançado por: ${m.autor}`}
                            className="text-slate-600 dark:text-slate-300 font-medium"
                          >
                            Por: {formatShortActor(m.autor)}
                          </span>
                        </>
                      )}
                      {(m.obsLimpa ?? m.obs) ? (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="truncate">
                            {m.obsLimpa ?? m.obs}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {m.sheetRowNumber > 0 ? (
                      <button
                        type="button"
                        onClick={() => onRequestToggleStatus(m)}
                        title="Alternar status entre Confirmado e Pendente"
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                          m.statusEnum === 'CONFIRMADO'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            : m.statusEnum === 'PENDENTE'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                              : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60'
                        }`}
                      >
                        {m.status}
                      </button>
                    ) : recurringBySyntheticId.get(m.id) && onRequestPayRecurring ? (
                      <button
                        type="button"
                        onClick={() =>
                          onRequestPayRecurring(
                            recurringBySyntheticId.get(m.id)!,
                            m.comp
                          )
                        }
                        className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
                      >
                        {m.tipo === 'Receita' ? 'Confirmar' : 'Marcar pago'}
                      </button>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300">
                        {m.status}
                      </span>
                    )}
                    <span
                      className={`font-mono font-bold tabular-nums min-w-[78px] text-right ${
                        m.tipo === 'Receita' || m.val < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m.tipo === 'Receita' ? `+ ${fmtBRL(m.val)}` : fmtBRL(m.val)}
                    </span>
                    {m.sheetRowNumber > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditTransaction(m)}
                          title="Editar lançamento na planilha"
                          aria-label={`Editar ${m.desc}`}
                          className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {m.origem === 'MANUAL' && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteTransaction(m)}
                            title="Excluir lançamento manual"
                            aria-label={`Excluir ${m.desc}`}
                            className="p-1.5 rounded-md text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Receitas vs Despesas Bar Chart */}
      {barChartData.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Receitas vs. Despesas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Comparativo mensal direto da sua planilha
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-700 dark:bg-indigo-500" />
                Receitas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                Despesas
              </span>
            </div>
          </div>

          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={barChartData}
                margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                />
                <XAxis
                  dataKey="mes"
                  tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                  axisLine={{ stroke: isDark ? '#334155' : '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => fmtAxisBRL(Number(v ?? 0), true)}
                  tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                />
                <Tooltip
                  formatter={(value) => fmtBRL(Number(value ?? 0))}
                  cursor={{
                    fill: isDark
                      ? 'rgba(148, 163, 184, 0.08)'
                      : 'rgba(15, 23, 42, 0.04)',
                  }}
                  contentStyle={{
                    borderRadius: '8px',
                    border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    color: isDark ? '#f1f5f9' : '#0f172a',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: isDark ? '#e2e8f0' : '#0f172a' }}
                />
                <Bar
                  dataKey="Receitas"
                  fill={isDark ? '#6366F1' : '#3730A3'}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
                <Bar
                  dataKey="Despesas"
                  fill="#E11D48"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Dedicated Side-by-Side Entradas & Saídas Quick Filters */}
      {(scopedIncomes.length > 0 || scopedExpenses.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Entradas with Independent Filter */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2 capitalize">
                    <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    Entradas ({scopeLabel})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {filteredResumoEntradas.length} de {scopedIncomes.length}{' '}
                    {scopedIncomes.length === 1 ? 'item' : 'itens'} ·{' '}
                    <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {fmtBRL(filteredResumoEntradasTotal)}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="space-y-2 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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
                      aria-label="Limpar filtro de entradas"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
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
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredResumoEntradas.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                Nenhuma entrada encontrada com este filtro.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {filteredResumoEntradas.map((tx) => (
                  <div
                    key={tx.id}
                    className="px-4 sm:px-5 py-3 space-y-1.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug min-w-0 flex-1">
                        {tx.desc}
                      </p>
                      <span className="text-xs sm:text-sm font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                        {fmtBRL(tx.val)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {tx.data} · {tx.cat} · {tx.via}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {tx.sheetRowNumber > 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onRequestToggleStatus(tx)}
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                                tx.statusEnum === 'CONFIRMADO'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                              }`}
                            >
                              {tx.statusEnum === 'CONFIRMADO'
                                ? 'Recebido'
                                : 'Pendente'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Editar ${tx.desc}`}
                              className="p-1.5 rounded text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : recurringBySyntheticId.get(tx.id) &&
                          onRequestPayRecurring ? (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestPayRecurring(
                                recurringBySyntheticId.get(tx.id)!,
                                tx.comp
                              )
                            }
                            className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
                          >
                            Confirmar
                          </button>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300">
                            Previsto
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Saídas with Independent Filter */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2 capitalize">
                    <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-rose-400 shrink-0" />
                    Saídas ({scopeLabel})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {filteredResumoSaidas.length} de {scopedExpenses.length}{' '}
                    {scopedExpenses.length === 1 ? 'item' : 'itens'} ·{' '}
                    <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {fmtBRL(filteredResumoSaidasTotal)}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="space-y-2 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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
                      aria-label="Limpar filtro de saídas"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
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
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredResumoSaidas.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                Nenhuma saída encontrada com este filtro.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {filteredResumoSaidas.map((tx) => (
                  <div
                    key={tx.id}
                    className="px-4 sm:px-5 py-3 space-y-1.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {tx.desc}
                        </p>
                        <SpendingTypeLabel
                          cat={tx.cat}
                          desc={tx.desc}
                          via={tx.via}
                          tipo={tx.tipo}
                          compact
                        />
                      </div>
                      <span
                        className={`text-xs sm:text-sm font-mono font-bold tabular-nums shrink-0 ${
                          tx.val < 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {fmtBRL(tx.val)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {tx.data} · {tx.cat} · {tx.via}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {tx.sheetRowNumber > 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onRequestToggleStatus(tx)}
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                                tx.statusEnum === 'CONFIRMADO'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                              }`}
                            >
                              {tx.statusEnum === 'CONFIRMADO' ? 'Pago' : 'Falta'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Editar ${tx.desc}`}
                              className="p-1.5 rounded text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : recurringBySyntheticId.get(tx.id) &&
                          onRequestPayRecurring ? (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestPayRecurring(
                                recurringBySyntheticId.get(tx.id)!,
                                tx.comp
                              )
                            }
                            className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
                          >
                            Marcar pago
                          </button>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              tx.statusEnum === 'CONFIRMADO'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {tx.statusEnum === 'CONFIRMADO' ? 'Pago' : 'Previsto'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Levantamento Mensal Table */}
      {monthlyProjections.length > 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Levantamento Mensal e Projeção
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Clique em qualquer mês para abrir o detalhamento na Visão Mensal
              </p>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {monthlyProjections.length} competências na planilha
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="py-3 pl-5 pr-3">Mês / Ano</th>
                  <th className="py-3 px-3 text-right">Receitas</th>
                  <th className="py-3 px-3 text-right">Despesas</th>
                  <th className="py-3 px-3 text-right">Saldo do Mês</th>
                  <th className="py-3 px-3 text-right hidden sm:table-cell">
                    Saldo Acumulado
                  </th>
                  <th className="py-3 pl-3 pr-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {monthlyProjections.map((row, idx) => {
                  const ok = row.saldoMes >= 0;
                  return (
                    <tr
                      key={`${row.id}-${idx}`}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <td className="py-2.5 pl-5 pr-3">
                        <button
                          type="button"
                          onClick={() => onOpenMonth(idx)}
                          className="font-semibold text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 hover:underline capitalize inline-flex items-center gap-1"
                        >
                          {row.label}
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtBRL(row.rec)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {fmtBRL(row.desp)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                          ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(row.saldoMes)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums hidden sm:table-cell ${
                          row.saldoAcumulado >= 0
                            ? 'text-slate-700 dark:text-slate-300'
                            : 'text-red-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(row.saldoAcumulado)}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            ok
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-rose-400'
                          }`}
                        >
                          {ok ? 'Positivo' : 'Negativo'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 font-bold text-slate-900 dark:text-slate-100">
                  <td className="py-3 pl-5 pr-3 whitespace-nowrap">Total</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtBRL(consolidatedTotals.rec)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtBRL(consolidatedTotals.desp)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      consolidatedTotals.res >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtBRL(consolidatedTotals.res)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums hidden sm:table-cell whitespace-nowrap">
                    {fmtBRL(consolidatedTotals.res)}
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                    <span
                      className={`text-[11px] font-semibold ${
                        consolidatedTotals.res >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-rose-400'
                      }`}
                    >
                      {consolidatedTotals.res >= 0 ? 'Positivo' : 'Negativo'}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ) : (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Nenhuma tabela de projeção mensal encontrada na aba Resumo
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Abra a aba &ldquo;Planilha ao Vivo&rdquo; para conferir todas as abas
            lidas do seu Google Sheets.
          </p>
        </section>
      )}
    </div>
  );
};
