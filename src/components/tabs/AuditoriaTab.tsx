import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Plus,
  Scale,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  AuditItem,
  BankBalance,
  BankReconciliationCard,
  Installment,
  MonthlyProjection,
  PjFiscalSummary,
  RecurringCommitment,
  RiskLevel,
  SheetTabData,
  Transaction,
} from '../../types/finance';
import { isPendingBalanceNote } from '../../types/receipt';
import { fmtBRL, maskCurrencyText } from '../../utils/format';
import {
  isBenefitBalanceAccount,
  splitBankAndBenefitBalances,
} from '../../utils/bankAccounts';
import {
  buildMonthAuditReport,
  formatAuditReportText,
} from '../../utils/monthlyLedger';

interface AuditoriaTabProps {
  pjFiscal: PjFiscalSummary;
  bankReconciliations: BankReconciliationCard[];
  bankBalances: BankBalance[];
  auditItems: AuditItem[];
  rawAuditTab?: SheetTabData;
  monthlyProjections?: MonthlyProjection[];
  rawResumoProjections?: MonthlyProjection[];
  activeMonthIdx?: number;
  onChangeMonthIdx?: (idx: number) => void;
  transactions?: Transaction[];
  recurrings?: RecurringCommitment[];
  installments?: Installment[];
  onRequestToggleAuditItem?: (item: AuditItem) => void;
  onOpenAddAccountBalance?: () => void;
  onOpenReceiptAnalyzer?: () => void;
}

export const AuditoriaTab: React.FC<AuditoriaTabProps> = ({
  pjFiscal,
  bankReconciliations,
  bankBalances,
  auditItems,
  rawAuditTab,
  monthlyProjections = [],
  rawResumoProjections = [],
  activeMonthIdx = 0,
  onChangeMonthIdx,
  transactions = [],
  recurrings = [],
  installments = [],
  onRequestToggleAuditItem,
  onOpenAddAccountBalance,
  onOpenReceiptAnalyzer,
}) => {
  const [riskFilter, setRiskFilter] = useState<'todos' | RiskLevel>('todos');
  const [localDoneMap, setLocalDoneMap] = useState<Record<string, boolean>>({});
  const [showRawTab, setShowRawTab] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [openSection, setOpenSection] = useState<
    'none' | 'receitas' | 'despesas' | 'cartoes' | 'excluidos'
  >('none');

  const safeMonthIdx = Math.min(
    Math.max(0, activeMonthIdx),
    Math.max(0, monthlyProjections.length - 1)
  );
  const activeMonth = monthlyProjections[safeMonthIdx];

  const auditReport = useMemo(() => {
    if (!activeMonth) return null;
    return buildMonthAuditReport({
      month: activeMonth,
      transactions,
      recurrings,
      installments,
      bankBalances,
      rawResumoProjections,
    });
  }, [
    activeMonth,
    transactions,
    recurrings,
    installments,
    bankBalances,
    rawResumoProjections,
  ]);

  const handleCopyAuditReport = async () => {
    if (!auditReport) return;
    const text = formatAuditReportText(auditReport);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2600);
    } catch {
      // Fallback copy via temporary textarea (safe in iframes)
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedReport(true);
        setTimeout(() => setCopiedReport(false), 2600);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const resolvedAuditItems = useMemo(() => {
    return auditItems.map((item) => {
      if (
        item.statusColIdx === undefined &&
        localDoneMap[item.id] !== undefined
      ) {
        return { ...item, done: localDoneMap[item.id] };
      }
      return item;
    });
  }, [auditItems, localDoneMap]);

  const filteredItems = useMemo(() => {
    if (riskFilter === 'todos') return resolvedAuditItems;
    return resolvedAuditItems.filter((a) => a.risco === riskFilter);
  }, [resolvedAuditItems, riskFilter]);

  const completedCount = resolvedAuditItems.filter((a) => a.done).length;
  const openCount = resolvedAuditItems.length - completedCount;
  const openValueTotal = resolvedAuditItems
    .filter((a) => !a.done)
    .reduce((acc, a) => acc + a.val, 0);

  const rawRows = useMemo(() => {
    if (!rawAuditTab) return [];
    return rawAuditTab.rows.filter((r) => r.some((c) => c && c.trim() !== ''));
  }, [rawAuditTab]);

  const handleToggleItem = (item: AuditItem) => {
    if (item.tabTitle && item.statusColIdx !== undefined && onRequestToggleAuditItem) {
      onRequestToggleAuditItem(item);
      return;
    }
    setLocalDoneMap((prev) => ({
      ...prev,
      [item.id]: !(prev[item.id] ?? item.done),
    }));
  };

  const hasUrgentPjPending = pjFiscal.pendentesTotal > 0;
  const hasDeficit =
    pjFiscal.aporteNecessario !== null && pjFiscal.aporteNecessario < 0;
  const pendingBalanceAccounts = useMemo(
    () => bankBalances.filter((b) => isPendingBalanceNote(b.detail)),
    [bankBalances]
  );
  const bankBalanceSplit = useMemo(
    () => splitBankAndBenefitBalances(bankBalances),
    [bankBalances]
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* 00. Raio-X de Confronto da Planilha & Prova Real de Caixa */}
      {auditReport && activeMonth && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Scale className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  Raio-X de Confronto da Planilha — {auditReport.monthLabel}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Prova real entre o saldo real em conta, os lançamentos do mês,
                  as contas fixas e a aba Resumo Geral
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {monthlyProjections.length > 1 && onChangeMonthIdx && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMonthIdx(Math.max(0, safeMonthIdx - 1))
                    }
                    disabled={safeMonthIdx <= 0}
                    aria-label="Mês anterior"
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <select
                    value={safeMonthIdx}
                    onChange={(e) => onChangeMonthIdx(Number(e.target.value))}
                    aria-label="Selecionar mês para auditoria"
                    className="min-h-[36px] px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg capitalize"
                  >
                    {monthlyProjections.map((m, idx) => (
                      <option key={`${m.id}-${idx}`} value={idx}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeMonthIdx(
                        Math.min(monthlyProjections.length - 1, safeMonthIdx + 1)
                      )
                    }
                    disabled={safeMonthIdx >= monthlyProjections.length - 1}
                    aria-label="Próximo mês"
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleCopyAuditReport}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  copiedReport
                    ? 'bg-emerald-600 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                }`}
              >
                {copiedReport ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Relatório copiado!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar relatório completo
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Prova Real de Caixa vs Competência */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {/* Box A: Prova Real de Caixa */}
            <div
              className={`rounded-xl border p-4 space-y-2.5 min-w-0 ${
                auditReport.cashFlow.hasBankBalances &&
                auditReport.cashFlow.projectedEndCash < 0
                  ? 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60'
                  : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                  Prova Real do Caixa (Dinheiro na Mão)
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Saldo em contas + A receber − A pagar
                </span>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Saldo atual em contas:
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtBRL(auditReport.cashFlow.currentBankBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    (+) Ainda falta receber no mês:
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    + {fmtBRL(auditReport.cashFlow.pendingIncomes)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    (−) Ainda falta pagar no mês:
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                    − {fmtBRL(auditReport.cashFlow.pendingExpenses)}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Caixa previsto no fim do mês:
                </span>
                <span
                  className={`text-base font-mono font-bold tabular-nums ${
                    auditReport.cashFlow.projectedEndCash >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {fmtBRL(auditReport.cashFlow.projectedEndCash)}
                </span>
              </div>

              {(auditReport.cashFlow.benefitAccountsCount > 0 ||
                auditReport.cashFlow.monthlyBenefitsTotal > 0) && (
                <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-violet-800 dark:text-violet-300">
                  <span>Benefícios / Vales à parte (fora do caixa):</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {auditReport.cashFlow.benefitAccountsCount > 0
                      ? `Saldo ${fmtBRL(auditReport.cashFlow.benefitBalanceTotal)}`
                      : ''}
                    {auditReport.cashFlow.benefitAccountsCount > 0 &&
                    auditReport.cashFlow.monthlyBenefitsTotal > 0
                      ? ' · '
                      : ''}
                    {auditReport.cashFlow.monthlyBenefitsTotal > 0
                      ? `Crédito mês ${fmtBRL(auditReport.cashFlow.monthlyBenefitsTotal)}`
                      : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Box B: Competência & Explicação da Diferença */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                  Saldo do Mês (Competência) &amp; Diferença
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Total de entradas − saídas
                </span>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Entradas ({fmtBRL(auditReport.ledger.receitasRecebidas)} já
                    recebidas):
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtBRL(auditReport.ledger.totalReceitas)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Saídas ({fmtBRL(auditReport.ledger.despesasPagas)} já
                    pagas):
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtBRL(auditReport.ledger.totalDespesas)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Saldo de competência:
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      auditReport.ledger.saldoMes >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {fmtBRL(auditReport.ledger.saldoMes)}
                  </span>
                </div>
                {auditReport.cashFlow.crossMonthOutflowsTotal > 0 && (
                  <>
                    <div className="flex items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
                      <span>
                        (−) Contas de mês anterior pagas na virada (
                        {auditReport.ledger.crossMonthOutflows.length}):
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        − {fmtBRL(auditReport.cashFlow.crossMonthOutflowsTotal)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Saldo ajustado (após virada):
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          auditReport.cashFlow.adjustedSaldoMes >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {fmtBRL(auditReport.cashFlow.adjustedSaldoMes)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {auditReport.cashFlow.hasBankBalances && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-900 dark:text-amber-300">
                      {auditReport.cashFlow.crossMonthOutflowsTotal > 0
                        ? 'Diferença residual (Saldo Ajustado vs Caixa):'
                        : 'Diferença (Competência vs Caixa):'}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-amber-900 dark:text-amber-300">
                      {fmtBRL(
                        auditReport.cashFlow.crossMonthOutflowsTotal > 0
                          ? auditReport.cashFlow.residualCashGap
                          : auditReport.cashFlow.cashGap
                      )}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Já recebido ({fmtBRL(auditReport.cashFlow.paidIncomes)}) −
                    Já pago no mês ({fmtBRL(auditReport.cashFlow.paidExpenses)})
                    {auditReport.cashFlow.crossMonthOutflowsTotal > 0
                      ? ` − Contas anteriores na virada (${fmtBRL(auditReport.cashFlow.crossMonthOutflowsTotal)})`
                      : ''}{' '}
                    ={' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-300">
                      {fmtBRL(
                        auditReport.cashFlow.paidNetCashFlow -
                          auditReport.cashFlow.crossMonthOutflowsTotal
                      )}
                    </strong>
                    , contra{' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-300">
                      {fmtBRL(auditReport.cashFlow.currentBankBalance)}
                    </strong>{' '}
                    em conta.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Automatic Anomaly Alerts */}
          {(auditReport.ledger.crossMonthOutflows.length > 0 ||
            auditReport.unmatchedRecurringIncomes.length > 0 ||
            auditReport.unmatchedRecurringExpenses.length > 0 ||
            auditReport.pjPfDoubleCount.detected ||
            auditReport.possibleDuplicates.length > 0 ||
            (auditReport.resumoComparison.hasResumo &&
              (Math.abs(auditReport.resumoComparison.diffRec) > 0.05 ||
                Math.abs(auditReport.resumoComparison.diffDesp) > 0.05))) && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Pontos que explicam a diferença do caixa
              </p>

              {auditReport.ledger.crossMonthOutflows.length > 0 && (
                <div className="rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/25 p-3 text-xs space-y-1.5">
                  <p className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    Contas de mês anterior pagas na virada com a entrada deste
                    mês ({fmtBRL(auditReport.cashFlow.crossMonthOutflowsTotal)})
                  </p>
                  <p className="text-indigo-900/90 dark:text-indigo-200/80">
                    Esses pagamentos pertencem à competência do mês anterior,
                    mas saíram do seu caixa usando o dinheiro recebido para{' '}
                    <strong>{auditReport.monthLabel}</strong> — por isso já
                    foram descontados do Saldo Ajustado:
                  </p>
                  <ul className="space-y-1 text-indigo-950/90 dark:text-indigo-200/90">
                    {auditReport.ledger.crossMonthOutflows.map((c) => (
                      <li
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          • <strong>{c.tx.data}</strong> — {c.tx.desc} (
                          {c.originalComp} · Linha {c.tx.sheetRowNumber})
                        </span>
                        <span className="font-mono font-bold tabular-nums">
                          − {fmtBRL(c.val)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {auditReport.pjPfDoubleCount.detected && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 p-3 text-xs space-y-1">
                  <p className="font-bold text-rose-900 dark:text-rose-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Possível dupla contagem entre Receita PJ e Pró-labore /
                    Distribuição PF
                  </p>
                  <p className="text-rose-800/90 dark:text-rose-200/80">
                    Este mês soma{' '}
                    <strong className="font-mono">
                      {fmtBRL(auditReport.pjPfDoubleCount.pjIncomesTotal)}
                    </strong>{' '}
                    em receitas PJ e mais{' '}
                    <strong className="font-mono">
                      {fmtBRL(
                        auditReport.pjPfDoubleCount
                          .proLaboreOrTransferIncomesTotal
                      )}
                    </strong>{' '}
                    em Pró-labore/Distribuição/Transferência (
                    {auditReport.pjPfDoubleCount.proLaboreOrTransferIncomes
                      .map((i) => `${i.title} ${fmtBRL(i.actualVal)}`)
                      .join(', ')}
                    ). Se o dinheiro saiu da sua própria conta PJ para a PF,
                    marque a transferência como &ldquo;Transferência
                    Neutra&rdquo; para não inflar as receitas.
                  </p>
                </div>
              )}

              {(auditReport.unmatchedRecurringIncomes.length > 0 ||
                auditReport.unmatchedRecurringExpenses.length > 0) && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 p-3 text-xs space-y-1.5">
                  <p className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    Contas da aba &ldquo;Recorrentes&rdquo; somadas
                    automaticamente (ainda não casadas com nenhum lançamento)
                  </p>
                  {auditReport.unmatchedRecurringIncomes.length > 0 && (
                    <p className="text-amber-900 dark:text-amber-200/90">
                      <strong>
                        +{fmtBRL(auditReport.unmatchedRecurringIncomesTotal)} em
                        Receitas fixas não lançadas:
                      </strong>{' '}
                      {auditReport.unmatchedRecurringIncomes
                        .map((i) => `${i.title} (${fmtBRL(i.actualVal)})`)
                        .join(' · ')}
                    </p>
                  )}
                  {auditReport.unmatchedRecurringExpenses.length > 0 && (
                    <p className="text-amber-900 dark:text-amber-200/90">
                      <strong>
                        +{fmtBRL(auditReport.unmatchedRecurringExpensesTotal)} em
                        Despesas fixas não lançadas:
                      </strong>{' '}
                      {auditReport.unmatchedRecurringExpenses
                        .map((i) => `${i.title} (${fmtBRL(i.actualVal)})`)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {auditReport.possibleDuplicates.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 p-3 text-xs space-y-1">
                  <p className="font-bold text-amber-950 dark:text-amber-200">
                    Possíveis lançamentos duplicados ou fixa repetida (
                    {auditReport.possibleDuplicates.length})
                  </p>
                  <ul className="space-y-1 text-amber-900/90 dark:text-amber-200/80">
                    {auditReport.possibleDuplicates.slice(0, 8).map((dup) => (
                      <li key={dup.id}>
                        • [{dup.tipo}]{' '}
                        <strong className="font-mono">
                          {fmtBRL(dup.val)}
                        </strong>
                        : &ldquo;{dup.descA}&rdquo; ({dup.sourceA}) ↔ &ldquo;
                        {dup.descB}&rdquo; ({dup.sourceB}) — {dup.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {auditReport.resumoComparison.hasResumo &&
                (Math.abs(auditReport.resumoComparison.diffRec) > 0.05 ||
                  Math.abs(auditReport.resumoComparison.diffDesp) > 0.05) && (
                  <div className="rounded-lg border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/25 p-3 text-xs">
                    <p className="font-bold text-indigo-950 dark:text-indigo-200">
                      Diferença vs. aba &ldquo;Resumo Geral&rdquo; da planilha
                    </p>
                    <p className="text-indigo-900/90 dark:text-indigo-200/80 mt-0.5 font-mono tabular-nums">
                      Resumo Geral: Entradas{' '}
                      {fmtBRL(auditReport.resumoComparison.resumoRec)} (dif{' '}
                      {fmtBRL(auditReport.resumoComparison.diffRec)}) · Saídas{' '}
                      {fmtBRL(auditReport.resumoComparison.resumoDesp)} (dif{' '}
                      {fmtBRL(auditReport.resumoComparison.diffDesp)})
                    </p>
                  </div>
                )}
            </div>
          )}

          {/* Expandable Line-by-Line Inspection Tabs */}
          <div className="flex flex-wrap gap-2 pt-1">
            {(
              [
                {
                  id: 'receitas',
                  label: `Conferir Receitas (${auditReport.ledger.effectiveIncomes.length})`,
                },
                {
                  id: 'despesas',
                  label: `Conferir Despesas (${auditReport.ledger.effectiveExpenses.length})`,
                },
                {
                  id: 'cartoes',
                  label: `Cartões / Faturas (${auditReport.cardAudits.length})`,
                },
                {
                  id: 'excluidos',
                  label: `Excluídos do Mês (${auditReport.excludedTransactions.length})`,
                },
              ] as const
            ).map((btn) => {
              const active = openSection === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() =>
                    setOpenSection(active ? 'none' : btn.id)
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {btn.label}
                  {active ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              );
            })}
          </div>

          {openSection === 'receitas' && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2 px-3 font-semibold">Origem</th>
                    <th className="py-2 px-3 font-semibold">Descrição</th>
                    <th className="py-2 px-3 font-semibold">Esfera / Via</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditReport.ledger.effectiveIncomes.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {item.matchedTx
                          ? `Linha ${item.matchedTx.sheetRowNumber}`
                          : 'Fixa não lançada'}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                        {item.ent} · {item.via}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                            item.status === 'pago'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : item.status === 'falta_lancar'
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {item.status === 'pago'
                            ? 'Recebido'
                            : item.status === 'falta_lancar'
                              ? 'Fixa prevista'
                              : 'A receber'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {fmtBRL(item.actualVal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {openSection === 'despesas' && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2 px-3 font-semibold">Origem</th>
                    <th className="py-2 px-3 font-semibold">Descrição</th>
                    <th className="py-2 px-3 font-semibold">Categoria / Via</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditReport.ledger.effectiveExpenses.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {item.matchedTx
                          ? `Linha ${item.matchedTx.sheetRowNumber}`
                          : item.source === 'cartao_agrupado'
                            ? 'Cartão agrupado'
                            : 'Fixa não lançada'}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                        {item.cat} · {item.via}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                            item.status === 'pago'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : item.status === 'falta_lancar'
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {item.status === 'pago'
                            ? 'Pago'
                            : item.status === 'falta_lancar'
                              ? 'Fixa prevista'
                              : 'A pagar'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {fmtBRL(item.actualVal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {openSection === 'cartoes' && (
            <div className="space-y-2.5">
              {auditReport.cardAudits.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  Nenhuma fatura de cartão agrupada neste mês.
                </p>
              ) : (
                auditReport.cardAudits.map((card) => (
                  <div
                    key={card.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {card.title}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {card.sheetRowNumber
                            ? `Linha ${card.sheetRowNumber}`
                            : card.isVirtualInvoice
                              ? 'Agrupado automaticamente'
                              : 'Recorrente'}
                        </span>
                      </div>
                      <div className="font-mono tabular-nums text-right">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          Fatura: {fmtBRL(card.invoiceVal)}
                        </span>
                        {card.swallowedCount > 0 && (
                          <span className="ml-2 text-slate-500 dark:text-slate-400">
                            (Itens agrupados: {fmtBRL(card.swallowedTotal)} ·
                            Dif: {fmtBRL(card.difference)})
                          </span>
                        )}
                      </div>
                    </div>

                    {card.swallowedItems.length > 0 && (
                      <ul className="pl-6 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {card.swallowedItems.map((sub) => (
                          <li
                            key={sub.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              • [{sub.source}] {sub.title} ({sub.via} ·{' '}
                              {sub.sheetRowNumber
                                ? `Linha ${sub.sheetRowNumber}`
                                : sub.status}
                              )
                            </span>
                            <span className="font-mono tabular-nums shrink-0">
                              {fmtBRL(sub.val)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {openSection === 'excluidos' && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              {auditReport.excludedTransactions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 p-3">
                  Nenhum lançamento excluído neste mês (todas as linhas da
                  planilha entraram em Receitas, Despesas ou Cartões).
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2 px-3 font-semibold">Linha</th>
                      <th className="py-2 px-3 font-semibold">Tipo</th>
                      <th className="py-2 px-3 font-semibold">Descrição</th>
                      <th className="py-2 px-3 font-semibold">Categoria / Via</th>
                      <th className="py-2 px-3 font-semibold text-right">
                        Valor
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {auditReport.excludedTransactions.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Linha {tx.sheetRowNumber}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-700 dark:text-slate-300">
                          {tx.tipo}
                        </td>
                        <td className="py-2 px-3 text-slate-900 dark:text-slate-100">
                          {tx.desc}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                          {tx.cat} · {tx.via}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {fmtBRL(tx.val)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}

      {/* 0. Notas Pendentes de Extrato Completo com Saldo */}
      {pendingBalanceAccounts.length > 0 && (
        <section className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/35 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                  Pendência de confirmação de saldo ({pendingBalanceAccounts.length})
                </h2>
                <p className="text-xs text-amber-900/90 dark:text-amber-200/80 mt-0.5">
                  Estas contas foram atualizadas com extrato parcial (sem saldo
                  final). Falta enviar o extrato completo com o saldo da conta
                  para confirmar o valor real.
                </p>
              </div>
            </div>
            {onOpenReceiptAnalyzer && (
              <button
                type="button"
                onClick={onOpenReceiptAnalyzer}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Enviar extrato completo
              </button>
            )}
          </div>

          <div className="divide-y divide-amber-200/80 dark:divide-amber-800/60 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-lg overflow-hidden">
            {pendingBalanceAccounts.map((acc) => (
              <div
                key={acc.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 break-words">
                    {acc.label} ({acc.entity})
                  </p>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 break-words">
                    {acc.detail}
                  </p>
                </div>
                <div className="sm:text-right shrink-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo estimado</p>
                  <p className="text-sm font-mono font-bold tabular-nums text-amber-900 dark:text-amber-300">
                    {fmtBRL(acc.value)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 1. Pendência Fiscal PJ (Contabilizei / Impostos PJ) */}
      {pjFiscal.hasData && (
        <section
          className={`rounded-xl border p-5 space-y-4 ${
            hasUrgentPjPending
              ? 'bg-gradient-to-b from-amber-50/70 via-rose-50/20 to-white dark:from-amber-950/35 dark:via-rose-950/20 dark:to-slate-900 border-amber-200/90 dark:border-amber-800/60'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide ${
                    hasUrgentPjPending
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-700 text-white'
                  }`}
                >
                  <ShieldAlert className="w-3 h-3" />
                  {hasUrgentPjPending
                    ? 'Atenção · Pendências PJ em Aberto'
                    : 'Situação Fiscal PJ Regular'}
                </span>
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Pendência Fiscal PJ (Impostos &amp; Guias)
              </h2>
            </div>

            {pjFiscal.aporteNecessario !== null && (
              <div className="text-left sm:text-right">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {hasDeficit ? 'Aporte necessário' : 'Saldo após pendências'}
                </p>
                <p
                  className={`text-xl font-bold font-mono tabular-nums ${
                    hasDeficit
                      ? 'text-red-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {fmtBRL(pjFiscal.aporteNecessario)}
                </p>
              </div>
            )}
          </div>

          {/* 4 Metric Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pendentes / Vencidas
              </p>
              <p
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  pjFiscal.pendentesTotal > 0
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {fmtBRL(pjFiscal.pendentesTotal)}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo Conta PJ</p>
              <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {pjFiscal.saldoContaPj !== null
                  ? fmtBRL(pjFiscal.saldoContaPj)
                  : 'Não informado'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Pagas no Período</p>
              <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <span>{fmtBRL(pjFiscal.pagasTotal)}</span>
                {pjFiscal.pagasTotal > 0 && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Próximas / Projetadas
              </p>
              <p className="mt-1 text-base font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300">
                {fmtBRL(pjFiscal.projetadasTotal)}
              </p>
            </div>
          </div>

          {/* Itemized PJ Guides & Sheet Notes */}
          {(pjFiscal.items.length > 0 || pjFiscal.sheetNotes.length > 0) && (
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 pt-1">
              {pjFiscal.items.map((item) => {
                const isPaid = item.statusEnum === 'CONFIRMADO';
                const isProjected = item.statusEnum === 'PROJETADO';
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 leading-relaxed"
                  >
                    <span className="text-slate-400 dark:text-slate-600 select-none">•</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.desc}
                      {item.val > 0 ? ` (${fmtBRL(item.val)})` : ''}:
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isPaid
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isProjected
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-rose-400'
                      }`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="w-3.5 h-3.5 inline shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 inline shrink-0" />
                      )}
                      {item.status}
                    </span>
                    {item.data && (
                      <span className="text-slate-500 dark:text-slate-400">· {item.data}</span>
                    )}
                    {item.obs && (
                      <span className="text-slate-600 dark:text-slate-400">— {item.obs}</span>
                    )}
                  </li>
                );
              })}

              {pjFiscal.sheetNotes.map((note, idx) => (
                <li
                  key={`note-${idx}`}
                  className="flex items-baseline gap-1.5 text-slate-600 dark:text-slate-400 leading-relaxed"
                >
                  <span className="text-slate-400 dark:text-slate-600 select-none">•</span>
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 2. Conciliação Bancária Oficial */}
      {bankReconciliations.length > 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Conciliação Bancária Oficial
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Entradas, saídas e saldos consolidados a partir dos lançamentos e saldos auditados da planilha
                {bankBalanceSplit.cashAccounts.length > 0 && (
                  <>
                    {' '}
                    · Total em contas:{' '}
                    <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {fmtBRL(bankBalanceSplit.cashTotal)}
                    </strong>
                  </>
                )}
                {bankBalanceSplit.benefitAccounts.length > 0 && (
                  <>
                    {' '}
                    · Benefícios à parte:{' '}
                    <strong className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                      {fmtBRL(bankBalanceSplit.benefitTotal)}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenAddAccountBalance && (
                <button
                  type="button"
                  onClick={onOpenAddAccountBalance}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar conta
                </button>
              )}
              <Landmark className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {bankReconciliations.map((card) => {
              const footerColor =
                card.footerTone === 'positive'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : card.footerTone === 'negative'
                    ? 'text-red-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100';
              const maskedFooterVal = maskCurrencyText(card.footerValue);
              const isLongFooterNote = maskedFooterVal.length > 26;

              return (
                <div
                  key={card.id}
                  className="bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/90 dark:border-slate-800 rounded-lg p-4 flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate min-w-0">
                        {card.bankName}
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
                        {card.subtitle}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs min-w-0">
                      {card.lines.map((line, idx) => {
                        const lineColor =
                          line.tone === 'negative'
                            ? 'text-red-600 dark:text-rose-400 font-semibold'
                            : line.tone === 'positive'
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-slate-800 dark:text-slate-200 font-semibold';

                        return (
                          <div
                            key={`${card.id}-line-${idx}`}
                            className="flex items-center justify-between gap-2 min-w-0"
                          >
                            <span className="text-slate-600 dark:text-slate-400 truncate min-w-0">
                              {line.label}:
                            </span>
                            <span
                              className={`font-mono tabular-nums shrink-0 ${lineColor}`}
                            >
                              {maskCurrencyText(line.value)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {isLongFooterNote ? (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1 min-w-0">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {card.footerLabel}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {maskedFooterVal}
                      </p>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-2 text-xs min-w-0">
                      <span className={`font-bold truncate min-w-0 ${footerColor}`}>
                        {card.footerLabel}:
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums shrink-0 ${footerColor}`}
                      >
                        {maskedFooterVal}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        bankBalances.length > 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Conciliação Bancária Oficial
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Saldos extraídos diretamente da planilha conectada
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
              {bankBalances.map((b) => {
                const isBenefit = isBenefitBalanceAccount(b);
                return (
                  <div key={b.id} className="p-5">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {b.label}
                      {isBenefit ? ' (Benefício — à parte)' : ''}
                    </p>
                    <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {fmtBRL(b.value)}
                    </p>
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 truncate">
                      {b.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )
      )}

      {/* 3. Apontamentos de Auditoria & Documentação */}
      {resolvedAuditItems.length > 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Apontamentos de Auditoria &amp; Documentação
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {openCount} pendente{openCount === 1 ? '' : 's'} ·{' '}
                {completedCount} concluído{completedCount === 1 ? '' : 's'}
                {openValueTotal > 0
                  ? ` · Impacto em aberto: ${fmtBRL(openValueTotal)}`
                  : ''}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['todos', 'Alto', 'Médio', 'Baixo'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setRiskFilter(level)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    riskFilter === level
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {level === 'todos' ? 'Todas' : level}
                </button>
              ))}
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
              Nenhum apontamento encontrado para o filtro &ldquo;{riskFilter}
              &rdquo;.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredItems.map((item) => {
                const riskBadgeStyle =
                  item.risco === 'Alto'
                    ? 'bg-red-50 dark:bg-rose-950/60 text-red-700 dark:text-rose-300 border-red-200 dark:border-rose-800/60'
                    : item.risco === 'Médio'
                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60';

                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3.5 p-4 rounded-xl border transition-colors cursor-pointer ${
                      item.done
                        ? 'bg-slate-50/80 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 opacity-75'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => handleToggleItem(item)}
                      className="mt-1 w-4 h-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                    />

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${riskBadgeStyle}`}
                        >
                          Risco {item.risco}
                        </span>

                        {item.val > 0 && (
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {fmtBRL(item.val)}
                          </span>
                        )}

                        {item.status && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {item.done ? 'Concluído' : item.status}
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-sm font-semibold ${
                          item.done
                            ? 'line-through text-slate-500 dark:text-slate-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {item.title}
                      </p>

                      {item.desc && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {item.desc}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        !pjFiscal.hasData &&
        bankReconciliations.length === 0 &&
        rawRows.length === 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Nenhuma aba de Conciliação ou Auditoria encontrada
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verifique as abas da sua planilha em &ldquo;Planilha ao
              Vivo&rdquo;.
            </p>
          </section>
        )
      )}

      {/* Optional Collapsible Raw Audit Tab Inspector */}
      {rawRows.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRawTab((prev) => !prev)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  Ver linhas originais da aba &ldquo;
                  {rawAuditTab?.title || 'Conciliação & Auditoria'}&rdquo;
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {rawRows.length} linhas preenchidas lidas diretamente do
                  Google Sheets
                </p>
              </div>
            </div>
            {showRawTab ? (
              <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            )}
          </button>

          {showRawTab && (
            <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rawRows.slice(0, 120).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={
                        rIdx === 0
                          ? 'bg-slate-50 dark:bg-slate-950/60 font-semibold text-slate-800 dark:text-slate-200'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                      }
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`py-2 px-4 whitespace-nowrap ${
                            /R\$|%/.test(cell || '')
                              ? 'font-mono tabular-nums text-right'
                              : ''
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
