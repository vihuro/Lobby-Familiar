import {
  BankBalance,
  Installment,
  MonthlyProjection,
  RecurringCommitment,
  Transaction,
} from '../types/finance';
import {
  getCardDisplayName,
  getCardExpenseCardKey,
  getInstallmentCardKey,
  getInvoiceCardKey,
  getRecurringCardKey,
  isCardInvoiceRecurring,
  isCardInvoiceTransaction,
} from './cardLinking';
import {
  isBenefitCardExpense,
  isBenefitVoucherCredit,
  splitBankAndBenefitBalances,
} from './bankAccounts';
import { normCatEnum, normViaEnum } from './financeEnums';
import { fmtBRL, normalizeText, toCanonicalMonthKey } from './format';
import { classifySpendingType, SpendingTypeMeta } from './spendingTypes';

export type ChecklistStatus = 'pago' | 'pendente_lancado' | 'falta_lancar';

export interface CardSubscriptionLine {
  id: string;
  title: string;
  cat: string;
  via: string;
  dueDay?: string;
  val: number;
  spendingType: SpendingTypeMeta;
  recurring: RecurringCommitment;
  matchedTx?: Transaction;
  isSettledViaTx: boolean;
}

export interface CardExpenseLine {
  id: string;
  title: string;
  cat: string;
  data: string;
  val: number;
  spendingType: SpendingTypeMeta;
  transaction: Transaction;
  isPaid: boolean;
}

export interface CardStatementData {
  cardKey: string;
  cardLabel: string;
  isVirtualInvoice?: boolean;
  subscriptions: CardSubscriptionLine[];
  expenses: CardExpenseLine[];
  installments: Installment[];
  extraPaidInvoices: Transaction[];
  pendingSheetTxs: Transaction[];
  subscriptionsTotal: number;
  expensesTotal: number;
  installmentsMonthlyTotal: number;
  demonstrativoTotal: number;
  totalItemsCount: number;
}

export interface ChecklistItem {
  id: string;
  title: string;
  tipo: 'Despesa' | 'Receita';
  cat: string;
  via: string;
  ent: string;
  dueDay?: string;
  expectedVal: number;
  actualVal: number;
  status: ChecklistStatus;
  source: 'recorrente' | 'lancamento' | 'cartao_agrupado';
  matchedTx?: Transaction;
  recurring?: RecurringCommitment;
  obs?: string;
  spendingType: SpendingTypeMeta;
  cardStatement?: CardStatementData;
  isBenefit?: boolean;
}

export interface CrossMonthCarryoverOutflow {
  id: string;
  tx: Transaction;
  paidDateIso: string;
  originalComp: string;
  val: number;
  reason: string;
}

export interface MonthLedgerResult {
  checklist: ChecklistItem[];
  monthTransactions: Transaction[];
  effectiveExpenses: ChecklistItem[];
  effectiveIncomes: ChecklistItem[];
  effectiveBenefits: ChecklistItem[];
  benefitExpenses: ChecklistItem[];
  effectiveExpenseTxs: Transaction[];
  effectiveIncomeTxs: Transaction[];
  cardDetailTransactions: Transaction[];
  totalReceitas: number;
  receitasRecebidas: number;
  receitasPendentes: number;
  totalDespesas: number;
  despesasPagas: number;
  despesasPendentes: number;
  totalBeneficios: number;
  beneficiosRecebidos: number;
  beneficiosPendentes: number;
  totalDespesasBeneficios: number;
  saldoMes: number;
  earlyIncomeDateIso?: string;
  crossMonthOutflows: CrossMonthCarryoverOutflow[];
  crossMonthOutflowsTotal: number;
  adjustedSaldoMes: number;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function tokenizeSignificant(str: string): string[] {
  const stop = new Set([
    'de',
    'da',
    'do',
    'das',
    'dos',
    'em',
    'na',
    'no',
    'para',
    'com',
    'por',
    'mensal',
    'pagamento',
    'conta',
    'fatura',
    'pix',
  ]);
  return normalizeText(str)
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 3 && !stop.has(tok));
}

export function parseDueDayNumber(dayStr?: string): number {
  if (!dayStr) return 99;
  const match = dayStr.match(/\d+/);
  return match ? parseInt(match[0], 10) : 99;
}

export function parseTxDateToIso(dataStr?: string): string | null {
  if (!dataStr) return null;
  const s = dataStr.trim();
  if (!s || s === '-') return null;

  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (brMatch) {
    const dd = brMatch[1].padStart(2, '0');
    const mm = brMatch[2].padStart(2, '0');
    const yyyy = brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3];
    const mNum = parseInt(mm, 10);
    const dNum = parseInt(dd, 10);
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }

  return null;
}

function getPreviousMonthKey(monthKey: string): string | null {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  let y = parseInt(m[1], 10);
  let mo = parseInt(m[2], 10) - 1;
  if (mo < 1) {
    mo = 12;
    y -= 1;
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
}

/**
 * Detects confirmed expenses / card invoices belonging to a PRIOR competence month
 * (e.g. Novembro) that were actually paid on/after the early paycheck date of the
 * current competence month (e.g. salary received on 30/11 for Dezembro used to pay
 * an overdue Novembro C6 invoice on 30/11), OR paid inside the current calendar month.
 */
export function detectCrossMonthCarryoverOutflows(params: {
  monthLabel: string;
  transactions: Transaction[];
  effectiveIncomes: ChecklistItem[];
}): {
  earlyIncomeDateIso?: string;
  outflows: CrossMonthCarryoverOutflow[];
  total: number;
} {
  const { monthLabel, transactions, effectiveIncomes } = params;
  const targetKey = toCanonicalMonthKey(monthLabel);
  if (!targetKey || !/^\d{4}-\d{2}$/.test(targetKey)) {
    return { outflows: [], total: 0 };
  }

  const monthStartIso = `${targetKey}-01`;
  const prevKey = getPreviousMonthKey(targetKey);
  const earlyWindowStart = prevKey ? `${prevKey}-24` : monthStartIso;

  // Find earliest confirmed income of this competence month that arrived in late prior month (e.g. 30/11 for Dezembro)
  let earlyIncomeDateIso: string | undefined;
  for (const inc of effectiveIncomes) {
    if (inc.status !== 'pago' || !inc.matchedTx) continue;
    const iso = parseTxDateToIso(inc.matchedTx.data);
    if (!iso) continue;
    if (iso >= earlyWindowStart && iso < monthStartIso) {
      if (!earlyIncomeDateIso || iso < earlyIncomeDateIso) {
        earlyIncomeDateIso = iso;
      }
    }
  }

  const cutoffIso = earlyIncomeDateIso || monthStartIso;

  // Build index of paid card invoices per prior month so we never double-count itemized card purchases
  const paidInvoiceCardsByPriorMonth = new Map<string, Set<string>>();
  for (const tx of transactions) {
    if (!tx.compKey || tx.compKey >= targetKey) continue;
    if (tx.statusEnum !== 'CONFIRMADO') continue;
    if (!isCardInvoiceTransaction(tx)) continue;
    const ck = getInvoiceCardKey({
      desc: tx.desc,
      via: tx.via,
      viaEnum: tx.viaEnum,
      obs: tx.obsLimpa || tx.obs,
    });
    if (!ck) continue;
    const set = paidInvoiceCardsByPriorMonth.get(tx.compKey) || new Set<string>();
    set.add(ck);
    paidInvoiceCardsByPriorMonth.set(tx.compKey, set);
  }

  const outflows: CrossMonthCarryoverOutflow[] = [];

  for (const tx of transactions) {
    if (!tx.compKey || tx.compKey >= targetKey) continue;
    if (tx.statusEnum !== 'CONFIRMADO') continue;
    if (isBenefitCardExpense(tx)) continue;

    const isInvoice = isCardInvoiceTransaction(tx);
    if (tx.tipo !== 'Despesa' && !isInvoice) continue;

    // Only count real bank-account outflows (direct expenses or paid card invoices),
    // never individual credit-card swipes which do not debit bank cash directly.
    if (!isInvoice) {
      if (tx.isCartao) continue;
      const cardKey = getCardExpenseCardKey(tx);
      if (cardKey && paidInvoiceCardsByPriorMonth.get(tx.compKey)?.has(cardKey)) {
        continue;
      }
    }

    const paidDateIso = parseTxDateToIso(tx.data);
    if (!paidDateIso || paidDateIso < cutoffIso) continue;

    const val = tx.tipo === 'Despesa' ? tx.val : Math.abs(tx.val);
    if (val <= 0) continue;

    const reason =
      paidDateIso < monthStartIso && earlyIncomeDateIso
        ? `Pago em ${tx.data} (virada de mês com entrada de ${monthLabel} recebida em ${earlyIncomeDateIso.split('-').reverse().join('/')})`
        : `Conta de ${tx.comp || tx.compKey} paga dentro de ${monthLabel} (${tx.data})`;

    outflows.push({
      id: `carryover-${tx.id}`,
      tx,
      paidDateIso,
      originalComp: tx.comp || tx.compKey,
      val: round2(val),
      reason,
    });
  }

  outflows.sort((a, b) => a.paidDateIso.localeCompare(b.paidDateIso) || b.val - a.val);
  const total = round2(outflows.reduce((sum, item) => sum + item.val, 0));

  return {
    earlyIncomeDateIso,
    outflows,
    total,
  };
}

export function filterTransactionsByMonth(
  transactions: Transaction[],
  monthLabel: string
): Transaction[] {
  const targetKey = toCanonicalMonthKey(monthLabel);
  const normTarget = normalizeText(monthLabel);
  return transactions.filter((tx) =>
    targetKey && tx.compKey
      ? tx.compKey === targetKey
      : normalizeText(tx.comp) === normTarget
  );
}

/**
 * Decides whether a month should include unmatched active recurring bills ("falta lançar").
 * - Active / current / future months, months with pending transactions, or the latest
 *   month with activity ALWAYS include active recurrings.
 * - Strictly past closed months (older than the latest active month and with zero pending rows)
 *   only count real recorded transactions so historical months stay accurate.
 */
export function shouldIncludeUnlaunchedRecurrings(
  month: { label: string; tipo: MonthlyProjection['tipo'] },
  transactions: Transaction[]
): boolean {
  if (month.tipo !== 'Fechado') return true;

  const monthTxs = filterTransactionsByMonth(transactions, month.label);
  if (monthTxs.some((tx) => tx.statusEnum !== 'CONFIRMADO')) return true;

  const targetKey = toCanonicalMonthKey(month.label);
  if (!targetKey) return true;

  let latestKeyWithTx = '';
  for (const tx of transactions) {
    if (tx.compKey && tx.compKey > latestKeyWithTx) {
      latestKeyWithTx = tx.compKey;
    }
  }
  if (!latestKeyWithTx || targetKey >= latestKeyWithTx) return true;

  return false;
}

const GENERIC_BANK_BRAND_TOKENS = new Set([
  'santander',
  'nubank',
  'bradesco',
  'itau',
  'inter',
  'btg',
  'caixa',
  'banco',
  'bank',
  'cartao',
  'cartoes',
  'credito',
  'next',
  'mercadopago',
  'picpay',
  'xp',
]);

function scoreRecurringMatch(
  rec: RecurringCommitment,
  tx: Transaction
): number {
  if (tx.recurringId && tx.recurringId === rec.id) {
    return 100;
  }

  const recDescNorm = normalizeText(rec.desc);
  const recTokens = tokenizeSignificant(rec.desc);
  const recCatNorm = normalizeText(rec.cat);
  const recIsInvoice = isCardInvoiceRecurring(rec);
  const recInvoiceCardKey = recIsInvoice ? getInvoiceCardKey(rec) : null;
  const recCardKey = !recIsInvoice ? getRecurringCardKey(rec) : null;

  // Allow invoice recurrings (Despesa) to match Liquidação invoice transactions
  const compatibleType =
    tx.tipo === rec.tipo ||
    (recIsInvoice && isCardInvoiceTransaction(tx));
  if (!compatibleType) return 0;

  // Prevent non-invoice recurring from matching an invoice tx and vice versa
  if (recIsInvoice !== isCardInvoiceTransaction(tx)) return 0;

  // Prevent credit-card subscriptions (e.g. "Netflix (Santander)" on Cartão Santander)
  // from stealing non-card bank-account fees/bills or purchases on a DIFFERENT credit card
  // (e.g. "Mercado Pago" recurring must never match a "Mercadolivre" purchase on Cartão Nubank).
  if (recCardKey) {
    const txCardKey = getCardExpenseCardKey(tx);
    if (!tx.isCartao && !txCardKey) return 0;
    if (txCardKey && txCardKey !== recCardKey) return 0;
  }

  const txDescNorm = normalizeText(tx.desc);
  // Prevent "Mercado Pago" recurrings from ever matching "Mercado Livre / Mercadolivre" purchases
  if (/\bmercado\s*pago\b/.test(recDescNorm) && /mercado\s*livre/.test(txDescNorm)) {
    return 0;
  }
  const txCatNorm = normalizeText(tx.cat);
  const valDiff = Math.abs(Math.abs(tx.val) - Math.abs(rec.val));
  const valRatio = rec.val > 0 ? valDiff / rec.val : 1;
  const sameCloseValue = valDiff <= 15 || valRatio <= 0.12;
  const similarValue = valDiff <= 45 || valRatio <= 0.25;

  let score = 0;

  // Strong card-key boost when both are invoices of the same card
  if (recIsInvoice && recInvoiceCardKey) {
    const txCardKey = getInvoiceCardKey({
      desc: tx.desc,
      via: tx.via,
      viaEnum: tx.viaEnum,
      obs: tx.obsLimpa || tx.obs,
    });
    if (txCardKey && txCardKey === recInvoiceCardKey) {
      score += tx.statusEnum === 'CONFIRMADO' ? 9 : 8;
    } else if (txCardKey && txCardKey !== recInvoiceCardKey) {
      return 0;
    }
  }

  if (
    txDescNorm === recDescNorm ||
    (recDescNorm.length >= 5 && txDescNorm.includes(recDescNorm)) ||
    (txDescNorm.length >= 5 && recDescNorm.includes(txDescNorm))
  ) {
    score += 6;
  } else if (recTokens.length > 0) {
    const txTokens = new Set(tokenizeSignificant(tx.desc));
    const matchedTokens: string[] = [];
    for (const tok of recTokens) {
      if (txTokens.has(tok) || txDescNorm.includes(tok)) {
        matchedTokens.push(tok);
      }
    }
    const nonBankOverlap = matchedTokens.filter(
      (t) => !GENERIC_BANK_BRAND_TOKENS.has(t)
    ).length;

    if (matchedTokens.length >= 2 && nonBankOverlap >= 1) {
      score += 5;
    } else if (
      matchedTokens.length === 1 &&
      nonBankOverlap === 1 &&
      (recTokens.length === 1 || similarValue)
    ) {
      score += 3.5;
    }
  }

  if (
    recCatNorm &&
    txCatNorm &&
    (recCatNorm === txCatNorm || txCatNorm.includes(recCatNorm))
  ) {
    score += 1.5;
  }

  if (sameCloseValue) {
    score += 2.5;
  } else if (similarValue) {
    score += 1;
  }

  return score >= 4.5 ? score : 0;
}

export function matchRecurringToTransaction(
  rec: RecurringCommitment,
  candidates: Transaction[],
  usedTxIds: Set<string>
): Transaction | undefined {
  let bestTx: Transaction | undefined;
  let bestScore = 0;

  for (const tx of candidates) {
    if (usedTxIds.has(tx.id)) continue;
    const score = scoreRecurringMatch(rec, tx);
    if (score > bestScore) {
      bestScore = score;
      bestTx = tx;
    }
  }

  return bestTx;
}

/**
 * Checks whether an unmatched recurring commitment is already explicitly included inside
 * a combined transaction in the same month (e.g. "Financiamento Mercedes + Seguro" or
 * "Contabilidade + Tarifa Santander") so it is not double-counted as "Falta lançar".
 */
function isCoveredByCombinedTransaction(
  rec: RecurringCommitment,
  matchedTxs: Transaction[]
): boolean {
  if (isCardInvoiceRecurring(rec)) return false;
  const recCardKey = getRecurringCardKey(rec);
  const recDescNorm = normalizeText(rec.desc);
  const recSpecificTokens = tokenizeSignificant(rec.desc).filter(
    (t) => !GENERIC_BANK_BRAND_TOKENS.has(t)
  );
  if (recSpecificTokens.length === 0 && recDescNorm.length < 4) return false;

  for (const tx of matchedTxs) {
    if (tx.tipo !== rec.tipo) continue;
    if (recCardKey && !tx.isCartao && !getCardExpenseCardKey(tx)) continue;
    // Must be an explicitly combined entry ("A + B" or "A / B")
    if (!/[+/]/.test(tx.desc)) continue;

    const segments = tx.desc
      .split(/[+/]/)
      .map((s) => normalizeText(s))
      .filter((s) => s.length >= 3);
    if (segments.length < 2) continue;

    const txNorm = normalizeText(tx.desc);
    const matchesSegment = segments.some((seg) => {
      if (recDescNorm.length >= 4 && seg.includes(recDescNorm)) return true;
      if (recSpecificTokens.length > 0) {
        return recSpecificTokens.every((tok) => seg.includes(tok));
      }
      return false;
    });

    if (matchesSegment) return true;

    // Also cover case where all specific tokens appear in the combined title
    if (
      recSpecificTokens.length >= 2 &&
      recSpecificTokens.every((tok) => txNorm.includes(tok))
    ) {
      return true;
    }
  }

  return false;
}

export function checklistItemToTransaction(
  item: ChecklistItem,
  monthLabel: string
): Transaction {
  if (item.matchedTx) {
    return {
      ...item.matchedTx,
      val: item.actualVal,
      isCartao: Boolean(item.cardStatement) || item.matchedTx.isCartao,
    };
  }

  const catLabel =
    item.cat || (item.cardStatement ? 'Cartão de Crédito' : 'Outros');
  const viaLabel = item.via || 'Conta';

  return {
    id: item.id,
    tabTitle: item.recurring ? 'Recorrentes' : 'Contas do Mês',
    sheetId: 0,
    sheetRowNumber: 0, // 0 indicates forecast/grouped item not yet persisted as a Lançamentos row
    data: item.dueDay ? `Dia ${item.dueDay}` : '-',
    comp: monthLabel,
    compKey: toCanonicalMonthKey(monthLabel),
    desc: item.title,
    tipo: item.tipo,
    cat: catLabel,
    catEnum: normCatEnum(catLabel),
    val: item.actualVal,
    ent: normalizeText(item.ent).includes('pj') ? 'PJ' : 'PF',
    via: viaLabel,
    viaEnum: normViaEnum(viaLabel),
    status: item.status === 'pago' ? 'Confirmado' : 'Previsto (Fixa)',
    statusEnum: item.status === 'pago' ? 'CONFIRMADO' : 'PROJETADO',
    origem: 'MANUAL',
    isCartao: Boolean(item.cardStatement),
    obs: item.obs || '',
    obsLimpa: item.obs || '',
  };
}

/**
 * Single authoritative monthly ledger calculation shared across Visão Geral,
 * Contas do Mês, Detalhe Mensal, Início, and live spreadsheet parsing.
 * Guarantees that:
 *   Visão Geral Saídas === Contas do Mês (Já paguei + Falta pagar) === Detalhe Mensal Saídas
 *   Visão Geral Entradas === Contas do Mês Receitas === Detalhe Mensal Entradas
 *   Saldo do mês === Entradas - Saídas
 */
export function computeMonthLedger(params: {
  monthLabel: string;
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  installments?: Installment[];
  includeUnlaunchedRecurrings?: boolean;
}): MonthLedgerResult {
  const {
    monthLabel,
    transactions,
    recurrings,
    installments = [],
    includeUnlaunchedRecurrings = true,
  } = params;

  const monthTransactions = filterTransactionsByMonth(transactions, monthLabel);

  const activeRecurrings = recurrings.filter((r) => {
    const st = normalizeText(r.status);
    return (
      !st.includes('inativ') &&
      !st.includes('cancel') &&
      !st.includes('paus')
    );
  });

  const activeInstallments = installments.filter((inst) => {
    const st = normalizeText(inst.status);
    if (
      st.includes('quitad') ||
      st.includes('encerr') ||
      st.includes('cancel')
    ) {
      return false;
    }
    return inst.total <= 0 || inst.atual <= inst.total;
  });

  const usedTxIds = new Set<string>();
  const rawItems: ChecklistItem[] = [];

  // 1. Match active recurrings to month transactions globally by highest score first
  //    (prevents weaker alphabetical matches like "Netflix (Santander)" from stealing "Tarifa Pacote Santander")
  const candidatePairs: Array<{
    recIdx: number;
    tx: Transaction;
    score: number;
  }> = [];

  for (let i = 0; i < activeRecurrings.length; i++) {
    const rec = activeRecurrings[i];
    for (const tx of monthTransactions) {
      const score = scoreRecurringMatch(rec, tx);
      if (score > 0) {
        candidatePairs.push({ recIdx: i, tx, score });
      }
    }
  }

  candidatePairs.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // Tie-break: prefer confirmed transactions, then closer monetary value
    const aConf = a.tx.statusEnum === 'CONFIRMADO' ? 1 : 0;
    const bConf = b.tx.statusEnum === 'CONFIRMADO' ? 1 : 0;
    if (bConf !== aConf) return bConf - aConf;
    const aDiff = Math.abs(Math.abs(a.tx.val) - Math.abs(activeRecurrings[a.recIdx].val));
    const bDiff = Math.abs(Math.abs(b.tx.val) - Math.abs(activeRecurrings[b.recIdx].val));
    return aDiff - bDiff;
  });

  const matchedByRecIdx = new Map<number, Transaction>();
  for (const pair of candidatePairs) {
    if (matchedByRecIdx.has(pair.recIdx) || usedTxIds.has(pair.tx.id)) {
      continue;
    }
    matchedByRecIdx.set(pair.recIdx, pair.tx);
    usedTxIds.add(pair.tx.id);
  }

  const matchedMonthTxs = Array.from(matchedByRecIdx.values());

  for (let i = 0; i < activeRecurrings.length; i++) {
    const rec = activeRecurrings[i];
    const matched = matchedByRecIdx.get(i);
    if (matched) {
      const isPaid = matched.statusEnum === 'CONFIRMADO';
      const cat = matched.cat || rec.cat;
      const via = matched.via || rec.via;
      const obs = matched.obsLimpa || rec.obs || undefined;
      rawItems.push({
        id: `rec-${rec.id}`,
        title: rec.desc,
        tipo: rec.tipo,
        cat,
        via,
        ent: matched.ent || rec.ent,
        dueDay: rec.diaVencimento !== '-' ? rec.diaVencimento : undefined,
        expectedVal: rec.val,
        actualVal: matched.tipo === 'Despesa' ? matched.val : Math.abs(matched.val),
        status: isPaid ? 'pago' : 'pendente_lancado',
        source: 'recorrente',
        matchedTx: matched,
        recurring: rec,
        obs,
        spendingType: classifySpendingType({
          cat,
          desc: rec.desc,
          via,
          tipo: isCardInvoiceRecurring(rec) ? 'Liquidação' : rec.tipo,
          obs,
        }),
      });
    } else if (
      includeUnlaunchedRecurrings &&
      !isCoveredByCombinedTransaction(rec, matchedMonthTxs)
    ) {
      rawItems.push({
        id: `rec-${rec.id}`,
        title: rec.desc,
        tipo: rec.tipo,
        cat: rec.cat,
        via: rec.via,
        ent: rec.ent,
        dueDay: rec.diaVencimento !== '-' ? rec.diaVencimento : undefined,
        expectedVal: rec.val,
        actualVal: rec.val,
        status: 'falta_lancar',
        source: 'recorrente',
        recurring: rec,
        obs: rec.obs || undefined,
        spendingType: classifySpendingType({
          cat: rec.cat,
          desc: rec.desc,
          via: rec.via,
          tipo: isCardInvoiceRecurring(rec) ? 'Liquidação' : rec.tipo,
          obs: rec.obs,
        }),
      });
    }
  }

  // 2. Add remaining month transactions (including Liquidação card invoices!)
  for (const tx of monthTransactions) {
    if (usedTxIds.has(tx.id)) continue;
    const isInvoiceTx = isCardInvoiceTransaction(tx);
    if (tx.tipo !== 'Despesa' && tx.tipo !== 'Receita' && !isInvoiceTx) {
      continue;
    }
    const isPaid = tx.statusEnum === 'CONFIRMADO';
    const normalizedTipo: 'Despesa' | 'Receita' =
      tx.tipo === 'Receita' ? 'Receita' : 'Despesa';
    rawItems.push({
      id: `tx-${tx.id}`,
      title: tx.desc,
      tipo: normalizedTipo,
      cat: tx.cat,
      via: tx.via,
      ent: tx.ent,
      dueDay: tx.data !== '-' ? tx.data : undefined,
      expectedVal: tx.tipo === 'Despesa' ? tx.val : Math.abs(tx.val),
      actualVal: tx.tipo === 'Despesa' ? tx.val : Math.abs(tx.val),
      status: isPaid ? 'pago' : 'pendente_lancado',
      source: 'lancamento',
      matchedTx: tx,
      obs: tx.obsLimpa || undefined,
      spendingType: classifySpendingType({
        cat: tx.cat,
        desc: tx.desc,
        via: tx.via,
        tipo: isInvoiceTx ? 'Liquidação' : tx.tipo,
        obs: tx.obsLimpa,
      }),
    });
  }

  // 3. Group credit card invoices with their card-linked subscriptions, card expenses & installments
  const invoiceCandidatesByCard = new Map<string, ChecklistItem[]>();
  const invoiceByCardKey = new Map<string, ChecklistItem>();
  const extraPaidInvoicesByCard = new Map<string, Transaction[]>();
  const cardSubsMap = new Map<string, CardSubscriptionLine[]>();
  const cardExpensesMap = new Map<string, CardExpenseLine[]>();
  const consumedItemIds = new Set<string>();

  for (const item of rawItems) {
    if (item.tipo !== 'Despesa') continue;
    const isInvoice =
      (item.matchedTx && isCardInvoiceTransaction(item.matchedTx)) ||
      (item.recurring && isCardInvoiceRecurring(item.recurring));
    if (!isInvoice) continue;

    const cardKey = getInvoiceCardKey({
      desc: item.title,
      via: item.via,
      viaEnum: item.matchedTx?.viaEnum,
      obs: item.obs,
    });
    if (!cardKey) continue;
    const list = invoiceCandidatesByCard.get(cardKey) || [];
    list.push(item);
    invoiceCandidatesByCard.set(cardKey, list);
  }

  const statusPriority = (st: ChecklistStatus): number =>
    st === 'pago' ? 0 : st === 'pendente_lancado' ? 1 : 2;

  for (const [cardKey, candidates] of invoiceCandidatesByCard.entries()) {
    const sorted = [...candidates].sort((a, b) => {
      const pDiff = statusPriority(a.status) - statusPriority(b.status);
      if (pDiff !== 0) return pDiff;
      return b.actualVal - a.actualVal;
    });

    const primary = { ...sorted[0] };
    const extraPaidTxs: Transaction[] = [];

    for (const extra of sorted.slice(1)) {
      if (extra.status === 'falta_lancar' && primary.status !== 'falta_lancar') {
        consumedItemIds.add(extra.id);
        if (!primary.dueDay && extra.dueDay) primary.dueDay = extra.dueDay;
        if (!primary.recurring && extra.recurring) {
          primary.recurring = extra.recurring;
        }
      } else if (
        primary.status === 'pago' &&
        extra.status === 'pago' &&
        extra.matchedTx
      ) {
        consumedItemIds.add(extra.id);
        extraPaidTxs.push(extra.matchedTx);
        primary.actualVal = round2(primary.actualVal + extra.actualVal);
        primary.expectedVal = round2(primary.expectedVal + extra.expectedVal);
      }
    }

    invoiceByCardKey.set(cardKey, primary);
    if (extraPaidTxs.length > 0) {
      extraPaidInvoicesByCard.set(cardKey, extraPaidTxs);
    }
  }

  for (const item of rawItems) {
    if (item.tipo !== 'Despesa') continue;
    if (consumedItemIds.has(item.id)) continue;
    if (
      (item.matchedTx && isCardInvoiceTransaction(item.matchedTx)) ||
      (item.recurring && isCardInvoiceRecurring(item.recurring))
    ) {
      continue;
    }

    if (item.recurring) {
      // Never swallow an explicitly non-card bank payment (e.g. PIX/Conta C6 utility bill like Gás)
      // into a credit card invoice statement.
      const matchedIsNonCardBankTx =
        Boolean(item.matchedTx) &&
        !item.matchedTx!.isCartao &&
        getCardExpenseCardKey(item.matchedTx!) === null;
      const txExplicitCardKey = item.matchedTx
        ? getCardExpenseCardKey(item.matchedTx)
        : null;
      const recCardKey = matchedIsNonCardBankTx
        ? null
        : txExplicitCardKey ||
          getRecurringCardKey(item.recurring, transactions);
      if (recCardKey) {
        const list = cardSubsMap.get(recCardKey) || [];
        list.push({
          id: item.id,
          title: item.title,
          cat: item.cat,
          via: item.via,
          dueDay: item.dueDay,
          val: item.actualVal,
          spendingType: item.spendingType,
          recurring: item.recurring,
          matchedTx: item.matchedTx,
          isSettledViaTx: item.status === 'pago',
        });
        cardSubsMap.set(recCardKey, list);
        consumedItemIds.add(item.id);
        continue;
      }
    }

    if (item.matchedTx) {
      const txCardKey = getCardExpenseCardKey(item.matchedTx);
      if (txCardKey) {
        const list = cardExpensesMap.get(txCardKey) || [];
        list.push({
          id: item.id,
          title: item.title,
          cat: item.cat,
          data: item.matchedTx.data,
          val: item.actualVal,
          spendingType: item.spendingType,
          transaction: item.matchedTx,
          isPaid: item.status === 'pago',
        });
        cardExpensesMap.set(txCardKey, list);
        consumedItemIds.add(item.id);
      }
    }
  }

  const cardInstallmentsMap = new Map<string, Installment[]>();
  for (const inst of activeInstallments) {
    const k = getInstallmentCardKey(inst);
    if (!k) continue;
    const list = cardInstallmentsMap.get(k) || [];
    list.push(inst);
    cardInstallmentsMap.set(k, list);
  }

  const buildStatementForCard = (
    cardKey: string,
    isVirtualInvoice?: boolean
  ): CardStatementData => {
    const subs = cardSubsMap.get(cardKey) || [];
    const exps = cardExpensesMap.get(cardKey) || [];
    const insts = cardInstallmentsMap.get(cardKey) || [];
    const extraPaidInvoices = extraPaidInvoicesByCard.get(cardKey) || [];

    const pendingSheetTxMap = new Map<string, Transaction>();
    for (const s of subs) {
      if (s.matchedTx && s.matchedTx.statusEnum !== 'CONFIRMADO') {
        pendingSheetTxMap.set(s.matchedTx.id, s.matchedTx);
      }
    }
    for (const e of exps) {
      if (e.transaction.statusEnum !== 'CONFIRMADO') {
        pendingSheetTxMap.set(e.transaction.id, e.transaction);
      }
    }

    const subscriptionsTotal = round2(subs.reduce((s, i) => s + i.val, 0));
    const expensesTotal = round2(exps.reduce((s, i) => s + i.val, 0));
    const installmentsMonthlyTotal = round2(
      insts.reduce((s, i) => s + i.valor, 0)
    );
    return {
      cardKey,
      cardLabel: getCardDisplayName(cardKey),
      isVirtualInvoice,
      subscriptions: subs,
      expenses: exps,
      installments: insts,
      extraPaidInvoices,
      pendingSheetTxs: Array.from(pendingSheetTxMap.values()),
      subscriptionsTotal,
      expensesTotal,
      installmentsMonthlyTotal,
      demonstrativoTotal: round2(
        subscriptionsTotal + expensesTotal + installmentsMonthlyTotal
      ),
      totalItemsCount: subs.length + exps.length + insts.length,
    };
  };

  const finalItems: ChecklistItem[] = [];

  for (const item of rawItems) {
    if (consumedItemIds.has(item.id)) continue;

    let matchedPrimary: ChecklistItem | undefined;
    let attachedStatement: CardStatementData | undefined;
    for (const [cardKey, invItem] of invoiceByCardKey.entries()) {
      if (invItem.id === item.id) {
        matchedPrimary = invItem;
        attachedStatement = buildStatementForCard(cardKey, false);
        break;
      }
    }

    finalItems.push(
      attachedStatement && matchedPrimary
        ? { ...matchedPrimary, cardStatement: attachedStatement }
        : item
    );
  }

  const allCardKeysWithItems = new Set<string>([
    ...cardSubsMap.keys(),
    ...cardExpensesMap.keys(),
  ]);

  for (const cardKey of allCardKeysWithItems) {
    if (invoiceByCardKey.has(cardKey)) continue;
    const statement = buildStatementForCard(cardKey, true);
    const cardLabel = getCardDisplayName(cardKey);

    const paidSubs = statement.subscriptions.filter((s) => s.isSettledViaTx);
    const pendingSubs = statement.subscriptions.filter((s) => !s.isSettledViaTx);
    const paidExps = statement.expenses.filter((e) => e.isPaid);
    const pendingExps = statement.expenses.filter((e) => !e.isPaid);

    const hasPaid = paidSubs.length > 0 || paidExps.length > 0;
    const hasPending = pendingSubs.length > 0 || pendingExps.length > 0;

    if (hasPaid && hasPending) {
      // Split mixed virtual card group so "Já paguei" and "Ainda falta pagar" match item-for-item
      const pendingSubsTotal = round2(pendingSubs.reduce((s, i) => s + i.val, 0));
      const pendingExpsTotal = round2(pendingExps.reduce((s, i) => s + i.val, 0));
      const pendingSum = round2(pendingSubsTotal + pendingExpsTotal);
      const hasLaunchedPending =
        pendingSubs.some((s) => Boolean(s.matchedTx)) || pendingExps.length > 0;

      const pendingStatement: CardStatementData = {
        ...statement,
        subscriptions: pendingSubs,
        expenses: pendingExps,
        subscriptionsTotal: pendingSubsTotal,
        expensesTotal: pendingExpsTotal,
        demonstrativoTotal: round2(
          pendingSubsTotal + pendingExpsTotal + statement.installmentsMonthlyTotal
        ),
        totalItemsCount:
          pendingSubs.length + pendingExps.length + statement.installments.length,
      };

      finalItems.push({
        id: `card-group-${cardKey}-pending`,
        title: `Fatura ${cardLabel} (Em aberto)`,
        tipo: 'Despesa',
        cat: 'Cartão de Crédito',
        via: cardLabel,
        ent: 'PF',
        expectedVal: pendingSum,
        actualVal: pendingSum,
        status: hasLaunchedPending ? 'pendente_lancado' : 'falta_lancar',
        source: 'cartao_agrupado',
        spendingType: classifySpendingType({
          cat: 'Cartão de Crédito',
          desc: `Fatura ${cardLabel}`,
          tipo: 'Liquidação',
        }),
        cardStatement: pendingStatement,
      });

      const paidSubsTotal = round2(paidSubs.reduce((s, i) => s + i.val, 0));
      const paidExpsTotal = round2(paidExps.reduce((s, i) => s + i.val, 0));
      const paidSum = round2(paidSubsTotal + paidExpsTotal);

      const paidStatement: CardStatementData = {
        ...statement,
        subscriptions: paidSubs,
        expenses: paidExps,
        installments: [],
        pendingSheetTxs: [],
        subscriptionsTotal: paidSubsTotal,
        expensesTotal: paidExpsTotal,
        installmentsMonthlyTotal: 0,
        demonstrativoTotal: paidSum,
        totalItemsCount: paidSubs.length + paidExps.length,
      };

      finalItems.push({
        id: `card-group-${cardKey}-paid`,
        title: `Fatura ${cardLabel} (Já pago)`,
        tipo: 'Despesa',
        cat: 'Cartão de Crédito',
        via: cardLabel,
        ent: 'PF',
        expectedVal: paidSum,
        actualVal: paidSum,
        status: 'pago',
        source: 'cartao_agrupado',
        spendingType: classifySpendingType({
          cat: 'Cartão de Crédito',
          desc: `Fatura ${cardLabel}`,
          tipo: 'Liquidação',
        }),
        cardStatement: paidStatement,
      });
      continue;
    }

    const directSum = round2(
      statement.subscriptionsTotal + statement.expensesTotal
    );
    const allSettled = hasPaid && !hasPending;
    const hasLaunchedPending =
      pendingSubs.some((s) => Boolean(s.matchedTx)) || pendingExps.length > 0;

    finalItems.push({
      id: `card-group-${cardKey}`,
      title: `Fatura ${cardLabel}`,
      tipo: 'Despesa',
      cat: 'Cartão de Crédito',
      via: cardLabel,
      ent: 'PF',
      expectedVal: directSum,
      actualVal: directSum,
      status: allSettled
        ? 'pago'
        : hasLaunchedPending
          ? 'pendente_lancado'
          : 'falta_lancar',
      source: 'cartao_agrupado',
      spendingType: classifySpendingType({
        cat: 'Cartão de Crédito',
        desc: `Fatura ${cardLabel}`,
        tipo: 'Liquidação',
      }),
      cardStatement: statement,
    });
  }

  const checklist = finalItems.sort((a, b) => {
    const aPending = a.status !== 'pago' ? 0 : 1;
    const bPending = b.status !== 'pago' ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;
    const aIsCard = a.cardStatement ? 0 : 1;
    const bIsCard = b.cardStatement ? 0 : 1;
    if (aIsCard !== bIsCard) return aIsCard - bIsCard;
    if (a.source !== b.source) return a.source === 'recorrente' ? -1 : 1;
    return parseDueDayNumber(a.dueDay) - parseDueDayNumber(b.dueDay);
  });

  const taggedChecklist = checklist.map((item) => {
    const benefitFlag =
      item.tipo === 'Receita'
        ? isBenefitVoucherCredit({
            title: item.title,
            desc: item.matchedTx?.desc || item.recurring?.desc,
            cat: item.cat,
            via: item.via,
            viaEnum: item.matchedTx?.viaEnum,
            obs: item.obs,
          })
        : isBenefitCardExpense({
            via: item.via,
            viaEnum: item.matchedTx?.viaEnum,
            formaPagamento: item.matchedTx?.formaPagamento,
          });
    return benefitFlag ? { ...item, isBenefit: true } : item;
  });

  const effectiveIncomes = taggedChecklist.filter(
    (i) => i.tipo === 'Receita' && !i.isBenefit
  );
  const effectiveBenefits = taggedChecklist.filter(
    (i) => i.tipo === 'Receita' && Boolean(i.isBenefit)
  );
  const effectiveExpenses = taggedChecklist.filter(
    (i) => i.tipo === 'Despesa' && !i.isBenefit
  );
  const benefitExpenses = taggedChecklist.filter(
    (i) => i.tipo === 'Despesa' && Boolean(i.isBenefit)
  );

  const receitasRecebidas = round2(
    effectiveIncomes
      .filter((i) => i.status === 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const receitasPendentes = round2(
    effectiveIncomes
      .filter((i) => i.status !== 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const totalReceitas = round2(receitasRecebidas + receitasPendentes);

  const beneficiosRecebidos = round2(
    effectiveBenefits
      .filter((i) => i.status === 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const beneficiosPendentes = round2(
    effectiveBenefits
      .filter((i) => i.status !== 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const totalBeneficios = round2(beneficiosRecebidos + beneficiosPendentes);

  const despesasPagas = round2(
    effectiveExpenses
      .filter((i) => i.status === 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const despesasPendentes = round2(
    effectiveExpenses
      .filter((i) => i.status !== 'pago')
      .reduce((s, i) => s + i.actualVal, 0)
  );
  const totalDespesas = round2(despesasPagas + despesasPendentes);

  const totalDespesasBeneficios = round2(
    benefitExpenses.reduce((s, i) => s + i.actualVal, 0)
  );

  const effectiveIncomeTxs = effectiveIncomes.map((item) =>
    checklistItemToTransaction(item, monthLabel)
  );
  const effectiveExpenseTxs = effectiveExpenses.map((item) =>
    checklistItemToTransaction(item, monthLabel)
  );

  // Collect itemized card transactions for "Dentro do Cartão" category charts
  const cardDetailMap = new Map<string, Transaction>();
  for (const list of cardExpensesMap.values()) {
    for (const e of list) {
      cardDetailMap.set(e.transaction.id, e.transaction);
    }
  }
  for (const list of cardSubsMap.values()) {
    for (const s of list) {
      if (s.matchedTx) {
        cardDetailMap.set(s.matchedTx.id, s.matchedTx);
      } else {
        const subCat = s.cat || 'Assinaturas';
        const subVia = s.via || 'Cartão de Crédito';
        cardDetailMap.set(s.id, {
          id: s.id,
          tabTitle: 'Recorrentes',
          sheetId: 0,
          sheetRowNumber: 0,
          data: s.dueDay ? `Dia ${s.dueDay}` : '-',
          comp: monthLabel,
          compKey: toCanonicalMonthKey(monthLabel),
          desc: s.title,
          tipo: 'Despesa',
          cat: subCat,
          catEnum: normCatEnum(subCat),
          val: s.val,
          ent: normalizeText(s.recurring.ent).includes('pj') ? 'PJ' : 'PF',
          via: subVia,
          viaEnum: normViaEnum(subVia),
          status: 'Previsto (Fixa)',
          statusEnum: 'PROJETADO',
          origem: 'MANUAL',
          isCartao: true,
          obs: s.recurring.obs || '',
          obsLimpa: s.recurring.obs || '',
        });
      }
    }
  }
  const cardDetailTransactions =
    cardDetailMap.size > 0
      ? Array.from(cardDetailMap.values())
      : effectiveExpenseTxs.filter((tx) => tx.isCartao);

  const saldoMes = round2(totalReceitas - totalDespesas);
  const carryover = detectCrossMonthCarryoverOutflows({
    monthLabel,
    transactions,
    effectiveIncomes,
  });

  return {
    checklist: taggedChecklist,
    monthTransactions,
    effectiveExpenses,
    effectiveIncomes,
    effectiveBenefits,
    benefitExpenses,
    effectiveExpenseTxs,
    effectiveIncomeTxs,
    cardDetailTransactions,
    totalReceitas,
    receitasRecebidas,
    receitasPendentes,
    totalDespesas,
    despesasPagas,
    despesasPendentes,
    totalBeneficios,
    beneficiosRecebidos,
    beneficiosPendentes,
    totalDespesasBeneficios,
    saldoMes,
    earlyIncomeDateIso: carryover.earlyIncomeDateIso,
    crossMonthOutflows: carryover.outflows,
    crossMonthOutflowsTotal: carryover.total,
    adjustedSaldoMes: round2(saldoMes - carryover.total),
  };
}

/**
 * Reconciles the spreadsheet's MonthlyProjection array with live Lançamentos + Recorrentes
 * so deleting/editing/paying ANY row immediately updates Visão Geral, Detalhe Mensal,
 * Contas do Mês, and Início in lockstep.
 */
export function reconcileMonthlyProjections(params: {
  baseProjections: MonthlyProjection[];
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  installments: Installment[];
  bankBalances?: BankBalance[];
}): MonthlyProjection[] {
  const {
    baseProjections,
    transactions,
    recurrings,
    installments,
    bankBalances = [],
  } = params;

  const balanceSplit = splitBankAndBenefitBalances(bankBalances);
  const hasRealBankBalance = balanceSplit.cashAccounts.length > 0;
  const currentBankBalance = balanceSplit.cashTotal;

  const byKey = new Map<string, MonthlyProjection>();
  const orderedKeys: string[] = [];

  for (const m of baseProjections) {
    const key = toCanonicalMonthKey(m.label) || normalizeText(m.label);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, { ...m });
    orderedKeys.push(key);
  }

  // Ensure every month present in Lançamentos also exists in monthlyProjections
  for (const tx of transactions) {
    const key = tx.compKey || toCanonicalMonthKey(tx.comp) || normalizeText(tx.comp);
    if (!key || byKey.has(key)) continue;
    const label = tx.comp || key;
    const id = normalizeText(label).replace(/[^a-z0-9]/g, '') || key;
    byKey.set(key, {
      id,
      label,
      rec: 0,
      desp: 0,
      saldoMes: 0,
      saldoAcumulado: 0,
      status: 'NO AZUL',
      tipo: 'Em Andamento',
    });
    orderedKeys.push(key);
  }

  // Sort chronologically when canonical YYYY-MM keys are available
  orderedKeys.sort((a, b) => {
    const aIso = /^\d{4}-\d{2}$/.test(a);
    const bIso = /^\d{4}-\d{2}$/.test(b);
    if (aIso && bIso) return a.localeCompare(b);
    return 0;
  });

  let runningAcc = 0;
  const reconciled: MonthlyProjection[] = [];

  for (const key of orderedKeys) {
    const base = byKey.get(key)!;
    const monthTxs = filterTransactionsByMonth(transactions, base.label);
    const hasLiveTxs = monthTxs.length > 0;
    const isActiveMonth = base.tipo === 'Em Andamento';

    if (hasLiveTxs || isActiveMonth || (base.rec === 0 && base.desp === 0)) {
      const includeUnlaunched = shouldIncludeUnlaunchedRecurrings(
        base,
        transactions
      );
      const ledger = computeMonthLedger({
        monthLabel: base.label,
        transactions,
        recurrings,
        installments,
        includeUnlaunchedRecurrings: includeUnlaunched,
      });

      // Keep projected future month numbers if there are no live transactions AND no recurrings
      const useLedger =
        hasLiveTxs ||
        isActiveMonth ||
        ledger.totalReceitas > 0 ||
        ledger.totalDespesas > 0;

      const rec = useLedger ? ledger.totalReceitas : base.rec;
      const desp = useLedger ? ledger.totalDespesas : base.desp;
      const saldoMes = round2(rec - desp);

      // Anchor the active ("Em Andamento") month's accumulated cash balance to the real
      // bank proof-of-cash (currentBankBalance + receitasPendentes - despesasPendentes)
      // so Fluxo Mensal, Visão Geral, Contas do Mês, and Raio-X show the exact same projected cash.
      if (isActiveMonth && hasRealBankBalance && useLedger) {
        runningAcc = round2(
          currentBankBalance + ledger.receitasPendentes - ledger.despesasPendentes
        );
      } else {
        runningAcc = round2(runningAcc + saldoMes);
      }

      const effectiveMonthResult =
        useLedger && ledger.crossMonthOutflowsTotal > 0
          ? ledger.adjustedSaldoMes
          : saldoMes;

      reconciled.push({
        ...base,
        rec,
        desp,
        saldoMes,
        adjustedSaldoMes: effectiveMonthResult,
        crossMonthOutflowsTotal: useLedger ? ledger.crossMonthOutflowsTotal : 0,
        saldoAcumulado: runningAcc,
        status: effectiveMonthResult >= 0 ? 'NO AZUL' : 'NO VERMELHO',
      });
    } else {
      const saldoMes = round2(base.rec - base.desp);
      runningAcc = round2(runningAcc + saldoMes);
      reconciled.push({
        ...base,
        saldoMes,
        saldoAcumulado: runningAcc,
        status: saldoMes >= 0 ? 'NO AZUL' : 'NO VERMELHO',
      });
    }
  }

  return reconciled;
}

// ==================== LIVE MONTH AUDIT & CASH RECONCILIATION ====================

export interface CardAuditRow {
  id: string;
  cardKey: string;
  cardLabel: string;
  title: string;
  status: ChecklistStatus;
  isVirtualInvoice: boolean;
  sheetRowNumber?: number;
  invoiceVal: number;
  subscriptionsTotal: number;
  expensesTotal: number;
  installmentsTotal: number;
  swallowedCount: number;
  swallowedTotal: number;
  difference: number;
  swallowedItems: Array<{
    id: string;
    title: string;
    val: number;
    source: 'assinatura' | 'compra';
    sheetRowNumber?: number;
    status: string;
    via: string;
  }>;
}

export interface PossibleDuplicateAlert {
  id: string;
  kind: 'tx_pair' | 'unmatched_recurring_vs_tx';
  tipo: 'Receita' | 'Despesa';
  val: number;
  descA: string;
  sourceA: string;
  descB: string;
  sourceB: string;
  reason: string;
}

export interface MonthAuditReport {
  monthLabel: string;
  monthTipo: MonthlyProjection['tipo'];
  ledger: MonthLedgerResult;
  cashFlow: {
    hasBankBalances: boolean;
    currentBankBalance: number;
    benefitBalanceTotal: number;
    benefitAccountsCount: number;
    monthlyBenefitsTotal: number;
    pendingIncomes: number;
    pendingExpenses: number;
    projectedEndCash: number;
    paidIncomes: number;
    paidExpenses: number;
    paidNetCashFlow: number;
    competenciaSaldo: number;
    crossMonthOutflowsTotal: number;
    adjustedSaldoMes: number;
    cashGap: number;
    residualCashGap: number;
  };
  unmatchedRecurringIncomes: ChecklistItem[];
  unmatchedRecurringIncomesTotal: number;
  unmatchedRecurringExpenses: ChecklistItem[];
  unmatchedRecurringExpensesTotal: number;
  pjPfDoubleCount: {
    detected: boolean;
    pjIncomes: ChecklistItem[];
    pjIncomesTotal: number;
    proLaboreOrTransferIncomes: ChecklistItem[];
    proLaboreOrTransferIncomesTotal: number;
  };
  cardAudits: CardAuditRow[];
  excludedTransactions: Transaction[];
  excludedTotal: number;
  possibleDuplicates: PossibleDuplicateAlert[];
  resumoComparison: {
    hasResumo: boolean;
    resumoRec: number;
    resumoDesp: number;
    resumoSaldo: number;
    diffRec: number;
    diffDesp: number;
    diffSaldo: number;
  };
}

export function buildMonthAuditReport(params: {
  month: { label: string; tipo: MonthlyProjection['tipo'] };
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  installments?: Installment[];
  bankBalances?: BankBalance[];
  rawResumoProjections?: MonthlyProjection[];
}): MonthAuditReport {
  const {
    month,
    transactions,
    recurrings,
    installments = [],
    bankBalances = [],
    rawResumoProjections = [],
  } = params;

  const includeUnlaunched = shouldIncludeUnlaunchedRecurrings(
    month,
    transactions
  );

  const ledger = computeMonthLedger({
    monthLabel: month.label,
    transactions,
    recurrings,
    installments,
    includeUnlaunchedRecurrings: includeUnlaunched,
  });

  const balanceSplit = splitBankAndBenefitBalances(bankBalances);
  const hasBankBalances = balanceSplit.cashAccounts.length > 0;
  const currentBankBalance = balanceSplit.cashTotal;
  const projectedEndCash = round2(
    currentBankBalance + ledger.receitasPendentes - ledger.despesasPendentes
  );
  const paidNetCashFlow = round2(
    ledger.receitasRecebidas - ledger.despesasPagas
  );
  const cashGap = round2(ledger.saldoMes - projectedEndCash);
  const residualCashGap = round2(ledger.adjustedSaldoMes - projectedEndCash);

  const unmatchedRecurringIncomes = ledger.effectiveIncomes.filter(
    (item) => item.status === 'falta_lancar'
  );
  const unmatchedRecurringIncomesTotal = round2(
    unmatchedRecurringIncomes.reduce((s, i) => s + i.actualVal, 0)
  );

  const unmatchedRecurringExpenses = ledger.effectiveExpenses.filter(
    (item) => item.status === 'falta_lancar'
  );
  const unmatchedRecurringExpensesTotal = round2(
    unmatchedRecurringExpenses.reduce((s, i) => s + i.actualVal, 0)
  );

  // Detect possible PJ billing + Pró-labore / Distribuição de Lucros double-counting in Receitas
  const proLaboreRe =
    /\b(pro[\s-]*labore|distribuicao|lucros?|retirada\s+pj|transferencia|aporte|repasse)\b/;
  const proLaboreOrTransferIncomes = ledger.effectiveIncomes.filter((item) => {
    const hay = normalizeText(`${item.title} ${item.cat} ${item.obs || ''}`);
    return (
      proLaboreRe.test(hay) ||
      item.matchedTx?.catEnum === 'TRANSFERENCIA_NEUTRA'
    );
  });
  const proLaboreIds = new Set(proLaboreOrTransferIncomes.map((i) => i.id));
  const pjIncomes = ledger.effectiveIncomes.filter(
    (item) =>
      !proLaboreIds.has(item.id) &&
      (normalizeText(item.ent).includes('pj') ||
        item.matchedTx?.viaEnum === 'CONTA_PJ' ||
        /\bpj\b/.test(normalizeText(`${item.title} ${item.via}`)))
  );
  const pjIncomesTotal = round2(pjIncomes.reduce((s, i) => s + i.actualVal, 0));
  const proLaboreOrTransferIncomesTotal = round2(
    proLaboreOrTransferIncomes.reduce((s, i) => s + i.actualVal, 0)
  );

  // Card statement audit (Invoice vs. swallowed purchases/subscriptions)
  const cardAudits: CardAuditRow[] = ledger.effectiveExpenses
    .filter((item) => Boolean(item.cardStatement))
    .map((item) => {
      const st = item.cardStatement!;
      const swallowedItems: CardAuditRow['swallowedItems'] = [
        ...st.subscriptions.map((sub) => ({
          id: sub.id,
          title: sub.title,
          val: sub.val,
          source: 'assinatura' as const,
          sheetRowNumber: sub.matchedTx?.sheetRowNumber,
          status: sub.isSettledViaTx
            ? 'Confirmado'
            : sub.matchedTx
              ? sub.matchedTx.status
              : 'Fixa não lançada',
          via: sub.via,
        })),
        ...st.expenses.map((exp) => ({
          id: exp.id,
          title: exp.title,
          val: exp.val,
          source: 'compra' as const,
          sheetRowNumber: exp.transaction.sheetRowNumber,
          status: exp.isPaid ? 'Confirmado' : exp.transaction.status,
          via: exp.transaction.via,
        })),
      ];
      const swallowedTotal = round2(st.subscriptionsTotal + st.expensesTotal);
      return {
        id: item.id,
        cardKey: st.cardKey,
        cardLabel: st.cardLabel,
        title: item.title,
        status: item.status,
        isVirtualInvoice: Boolean(st.isVirtualInvoice),
        sheetRowNumber: item.matchedTx?.sheetRowNumber,
        invoiceVal: item.actualVal,
        subscriptionsTotal: st.subscriptionsTotal,
        expensesTotal: st.expensesTotal,
        installmentsTotal: st.installmentsMonthlyTotal,
        swallowedCount: swallowedItems.length,
        swallowedTotal,
        difference: round2(item.actualVal - swallowedTotal),
        swallowedItems,
      };
    });

  // Rows in this month that were excluded from Receitas/Despesas (Liquidação non-card, Transferência, Investimentos)
  const excludedTransactions = ledger.monthTransactions.filter(
    (tx) =>
      tx.tipo !== 'Receita' &&
      tx.tipo !== 'Despesa' &&
      !isCardInvoiceTransaction(tx)
  );
  const excludedTotal = round2(
    excludedTransactions.reduce((s, tx) => s + Math.abs(tx.val), 0)
  );

  // Detect possible duplicates: (1) tx-tx pairs in the month, (2) unmatched recurring vs launched tx
  const possibleDuplicates: PossibleDuplicateAlert[] = [];
  const countedTxs = ledger.monthTransactions.filter(
    (tx) => tx.tipo === 'Receita' || tx.tipo === 'Despesa'
  );
  for (let i = 0; i < countedTxs.length; i++) {
    for (let j = i + 1; j < countedTxs.length; j++) {
      const a = countedTxs[i];
      const b = countedTxs[j];
      if (a.tipo !== b.tipo) continue;
      const valA = Math.abs(a.val);
      const valB = Math.abs(b.val);
      if (valA <= 0 || Math.abs(valA - valB) > 0.05) continue;

      const normA = normalizeText(a.desc);
      const normB = normalizeText(b.desc);
      const tokA = tokenizeSignificant(a.desc);
      const tokB = new Set(tokenizeSignificant(b.desc));
      const sharedTokens = tokA.filter((t) => tokB.has(t)).length;
      const sameDate = a.data !== '-' && a.data === b.data;

      if (normA === normB || sharedTokens > 0 || sameDate) {
        possibleDuplicates.push({
          id: `dup-tx-${a.id}-${b.id}`,
          kind: 'tx_pair',
          tipo: a.tipo as 'Receita' | 'Despesa',
          val: valA,
          descA: a.desc,
          sourceA: `Linha ${a.sheetRowNumber} (${a.status})`,
          descB: b.desc,
          sourceB: `Linha ${b.sheetRowNumber} (${b.status})`,
          reason:
            normA === normB
              ? 'Mesma descrição e mesmo valor no mês'
              : sameDate
                ? 'Mesma data e mesmo valor no mês'
                : 'Descrição parecida e mesmo valor no mês',
        });
      }
    }
  }

  const allUnmatched = [
    ...unmatchedRecurringIncomes,
    ...unmatchedRecurringExpenses,
  ];
  for (const recItem of allUnmatched) {
    for (const tx of countedTxs) {
      if (tx.tipo !== recItem.tipo) continue;
      const valDiff = Math.abs(recItem.actualVal - Math.abs(tx.val));
      if (recItem.actualVal > 0 && valDiff <= 5) {
        possibleDuplicates.push({
          id: `dup-rec-${recItem.id}-${tx.id}`,
          kind: 'unmatched_recurring_vs_tx',
          tipo: recItem.tipo,
          val: recItem.actualVal,
          descA: recItem.title,
          sourceA: 'Fixa não casada (Recorrentes)',
          descB: tx.desc,
          sourceB: `Linha ${tx.sheetRowNumber} (${tx.status})`,
          reason:
            'Conta fixa somada como "Falta lançar" com valor igual/muito próximo a um lançamento já existente com nome diferente',
        });
      }
    }
  }

  // Compare with raw Resumo Geral tab if available
  const targetKey = toCanonicalMonthKey(month.label);
  const normLabel = normalizeText(month.label);
  const rawResumo = rawResumoProjections.find((m) =>
    targetKey
      ? toCanonicalMonthKey(m.label) === targetKey
      : normalizeText(m.label) === normLabel
  );
  const resumoRec = rawResumo ? round2(rawResumo.rec) : 0;
  const resumoDesp = rawResumo ? round2(rawResumo.desp) : 0;
  const resumoSaldo = round2(resumoRec - resumoDesp);

  return {
    monthLabel: month.label,
    monthTipo: month.tipo,
    ledger,
    cashFlow: {
      hasBankBalances,
      currentBankBalance,
      benefitBalanceTotal: balanceSplit.benefitTotal,
      benefitAccountsCount: balanceSplit.benefitAccounts.length,
      monthlyBenefitsTotal: ledger.totalBeneficios,
      pendingIncomes: ledger.receitasPendentes,
      pendingExpenses: ledger.despesasPendentes,
      projectedEndCash,
      paidIncomes: ledger.receitasRecebidas,
      paidExpenses: ledger.despesasPagas,
      paidNetCashFlow,
      competenciaSaldo: ledger.saldoMes,
      crossMonthOutflowsTotal: ledger.crossMonthOutflowsTotal,
      adjustedSaldoMes: ledger.adjustedSaldoMes,
      cashGap,
      residualCashGap,
    },
    unmatchedRecurringIncomes,
    unmatchedRecurringIncomesTotal,
    unmatchedRecurringExpenses,
    unmatchedRecurringExpensesTotal,
    pjPfDoubleCount: {
      detected:
        pjIncomes.length > 0 && proLaboreOrTransferIncomes.length > 0,
      pjIncomes,
      pjIncomesTotal,
      proLaboreOrTransferIncomes,
      proLaboreOrTransferIncomesTotal,
    },
    cardAudits,
    excludedTransactions,
    excludedTotal,
    possibleDuplicates,
    resumoComparison: {
      hasResumo: Boolean(rawResumo),
      resumoRec,
      resumoDesp,
      resumoSaldo,
      diffRec: rawResumo ? round2(ledger.totalReceitas - resumoRec) : 0,
      diffDesp: rawResumo ? round2(ledger.totalDespesas - resumoDesp) : 0,
      diffSaldo: rawResumo ? round2(ledger.saldoMes - resumoSaldo) : 0,
    },
  };
}

export function formatAuditReportText(report: MonthAuditReport): string {
  const money = (v: number) => fmtBRL(v, { forceVisible: true });
  const lines: string[] = [];

  lines.push(`=== RAIO-X DE AUDITORIA — ${report.monthLabel.toUpperCase()} (${report.monthTipo}) ===`);
  lines.push('');
  lines.push('1. TOTAIS DO MÊS (COMPETÊNCIA)');
  lines.push(
    `- Receitas: ${money(report.ledger.totalReceitas)} (Recebidas: ${money(report.ledger.receitasRecebidas)} | A receber: ${money(report.ledger.receitasPendentes)})`
  );
  lines.push(
    `- Despesas: ${money(report.ledger.totalDespesas)} (Pagas: ${money(report.ledger.despesasPagas)} | A pagar: ${money(report.ledger.despesasPendentes)})`
  );
  lines.push(`- Saldo do Mês (Receitas - Despesas): ${money(report.ledger.saldoMes)}`);
  if (report.resumoComparison.hasResumo) {
    lines.push(
      `- Aba Resumo Geral da planilha: Receitas ${money(report.resumoComparison.resumoRec)} (dif ${money(report.resumoComparison.diffRec)}) | Despesas ${money(report.resumoComparison.resumoDesp)} (dif ${money(report.resumoComparison.diffDesp)})`
    );
  }

  lines.push('');
  lines.push('2. PROVA REAL DO CAIXA (APENAS CONTAS BANCÁRIAS — SEM VALES/BENEFÍCIOS)');
  lines.push(`- Saldo atual em contas bancárias: ${money(report.cashFlow.currentBankBalance)}`);
  lines.push(`- (+) Falta receber no mês: ${money(report.cashFlow.pendingIncomes)}`);
  lines.push(`- (-) Falta pagar no mês: ${money(report.cashFlow.pendingExpenses)}`);
  lines.push(`- (=) Caixa previsto no fim do mês: ${money(report.cashFlow.projectedEndCash)}`);
  if (report.cashFlow.benefitAccountsCount > 0 || report.cashFlow.monthlyBenefitsTotal > 0) {
    lines.push(
      `- Benefícios / Vales à parte (fora do caixa): Saldo em cartão ${money(report.cashFlow.benefitBalanceTotal)} | Créditos no mês ${money(report.cashFlow.monthlyBenefitsTotal)}`
    );
  }
  if (report.cashFlow.crossMonthOutflowsTotal > 0) {
    lines.push(
      `- (-) Contas de mês anterior pagas na virada com entrada deste mês: ${money(report.cashFlow.crossMonthOutflowsTotal)} (${report.ledger.crossMonthOutflows.length} item(ns))`
    );
    report.ledger.crossMonthOutflows.forEach((c) => {
      lines.push(
        `    * Linha ${c.tx.sheetRowNumber} | ${c.tx.data} | ${c.tx.desc} (${money(c.val)}) | Comp. original: ${c.originalComp} — ${c.reason}`
      );
    });
    lines.push(
      `- Saldo do mês ajustado após contas de mês anterior: ${money(report.cashFlow.adjustedSaldoMes)}`
    );
    lines.push(
      `- Diferença residual (Saldo Ajustado vs Caixa Previsto): ${money(report.cashFlow.residualCashGap)}`
    );
  } else {
    lines.push(
      `- Diferença (Saldo do Mês vs Caixa Previsto): ${money(report.cashFlow.cashGap)} [= (Já recebido ${money(report.cashFlow.paidIncomes)} - Já pago ${money(report.cashFlow.paidExpenses)}) - Em contas ${money(report.cashFlow.currentBankBalance)}]`
    );
  }

  lines.push('');
  lines.push('3. ALERTAS DETECTADOS');
  if (
    report.unmatchedRecurringIncomes.length === 0 &&
    report.unmatchedRecurringExpenses.length === 0 &&
    !report.pjPfDoubleCount.detected &&
    report.possibleDuplicates.length === 0
  ) {
    lines.push('- Nenhuma anomalia automática óbvia detectada.');
  } else {
    if (report.unmatchedRecurringIncomes.length > 0) {
      lines.push(
        `- Receitas Fixas não casadas ("Falta lançar"): ${report.unmatchedRecurringIncomes.length} item(ns) somando ${money(report.unmatchedRecurringIncomesTotal)}`
      );
      report.unmatchedRecurringIncomes.forEach((i) =>
        lines.push(`    * ${i.title}: ${money(i.actualVal)} (${i.ent} | ${i.via})`)
      );
    }
    if (report.unmatchedRecurringExpenses.length > 0) {
      lines.push(
        `- Despesas Fixas não casadas ("Falta lançar"): ${report.unmatchedRecurringExpenses.length} item(ns) somando ${money(report.unmatchedRecurringExpensesTotal)}`
      );
      report.unmatchedRecurringExpenses.forEach((i) =>
        lines.push(`    * ${i.title}: ${money(i.actualVal)} (${i.ent} | ${i.via})`)
      );
    }
    if (report.pjPfDoubleCount.detected) {
      lines.push(
        `- Possível dupla contagem PJ -> PF: Receitas PJ (${money(report.pjPfDoubleCount.pjIncomesTotal)}) + Pró-labore/Transferência (${money(report.pjPfDoubleCount.proLaboreOrTransferIncomesTotal)})`
      );
    }
    if (report.possibleDuplicates.length > 0) {
      lines.push(`- Possíveis duplicidades (${report.possibleDuplicates.length}):`);
      report.possibleDuplicates.forEach((d) =>
        lines.push(
          `    * [${d.tipo}] ${money(d.val)}: "${d.descA}" (${d.sourceA}) vs "${d.descB}" (${d.sourceB}) — ${d.reason}`
        )
      );
    }
  }

  lines.push('');
  lines.push(`4. TODAS AS RECEITAS DO MÊS (${report.ledger.effectiveIncomes.length})`);
  report.ledger.effectiveIncomes.forEach((i) => {
    const src = i.matchedTx
      ? `Linha ${i.matchedTx.sheetRowNumber}`
      : 'Fixa não lançada';
    lines.push(
      `- [${i.status === 'pago' ? 'RECEBIDO' : 'PENDENTE'}] ${i.title} | ${money(i.actualVal)} | ${i.ent} | ${i.cat} | ${i.via} | ${src}`
    );
  });

  const paidExps = report.ledger.effectiveExpenses.filter((i) => i.status === 'pago');
  const pendingExps = report.ledger.effectiveExpenses.filter((i) => i.status !== 'pago');

  lines.push('');
  lines.push(`5. DESPESAS JÁ PAGAS (${paidExps.length} — Total ${money(report.ledger.despesasPagas)})`);
  paidExps.forEach((i) => {
    const src = i.matchedTx
      ? `Linha ${i.matchedTx.sheetRowNumber}`
      : i.source === 'cartao_agrupado'
        ? 'Cartão agrupado'
        : 'Fixa';
    lines.push(
      `- ${i.title} | ${money(i.actualVal)} | ${i.ent} | ${i.cat} | ${i.via} | ${src}`
    );
  });

  lines.push('');
  lines.push(`6. DESPESAS A PAGAR (${pendingExps.length} — Total ${money(report.ledger.despesasPendentes)})`);
  pendingExps.forEach((i) => {
    const src = i.matchedTx
      ? `Linha ${i.matchedTx.sheetRowNumber} (${i.matchedTx.status})`
      : i.source === 'cartao_agrupado'
        ? 'Cartão agrupado'
        : 'Fixa não lançada';
    lines.push(
      `- ${i.title} | ${money(i.actualVal)} | ${i.ent} | ${i.cat} | ${i.via} | ${src}`
    );
  });

  if (report.cardAudits.length > 0) {
    lines.push('');
    lines.push(`7. CARTÕES / FATURAS (${report.cardAudits.length})`);
    report.cardAudits.forEach((c) => {
      lines.push(
        `- ${c.title} [${c.status}] | Fatura: ${money(c.invoiceVal)} | Itens agrupados dentro: ${c.swallowedCount} (${money(c.swallowedTotal)}) | Dif: ${money(c.difference)}`
      );
      c.swallowedItems.forEach((s) =>
        lines.push(
          `    * (${s.source}) ${s.title}: ${money(s.val)} [${s.status}] ${s.sheetRowNumber ? `Linha ${s.sheetRowNumber}` : 'Recorrente'}`
        )
      );
    });
  }

  if (report.excludedTransactions.length > 0) {
    lines.push('');
    lines.push(
      `8. LANÇAMENTOS EXCLUÍDOS DO CÁLCULO DO MÊS (${report.excludedTransactions.length} — Soma ${money(report.excludedTotal)})`
    );
    report.excludedTransactions.forEach((tx) => {
      lines.push(
        `- Linha ${tx.sheetRowNumber} | [${tx.tipo}] ${tx.desc} | ${money(tx.val)} | ${tx.ent} | ${tx.cat} | ${tx.via} | ${tx.status}`
      );
    });
  }

  if (
    report.ledger.effectiveBenefits.length > 0 ||
    report.ledger.benefitExpenses.length > 0
  ) {
    lines.push('');
    lines.push(
      `9. BENEFÍCIOS / VALES À PARTE (NÃO SOMADOS AO CAIXA — Créditos: ${money(report.ledger.totalBeneficios)} | Uso no cartão: ${money(report.ledger.totalDespesasBeneficios)})`
    );
    report.ledger.effectiveBenefits.forEach((b) => {
      const src = b.matchedTx
        ? `Linha ${b.matchedTx.sheetRowNumber}`
        : 'Fixa não lançada';
      lines.push(
        `- [CRÉDITO ${b.status === 'pago' ? 'RECEBIDO' : 'PENDENTE'}] ${b.title} | ${money(b.actualVal)} | ${b.via} | ${src}`
      );
    });
    report.ledger.benefitExpenses.forEach((b) => {
      const src = b.matchedTx
        ? `Linha ${b.matchedTx.sheetRowNumber}`
        : 'Fixa não lançada';
      lines.push(
        `- [USO NO VALE] ${b.title} | ${money(b.actualVal)} | ${b.via} | ${src}`
      );
    });
  }

  return lines.join('\n');
}


