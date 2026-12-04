import { Transaction, TransactionType } from '../types/finance';
import { normalizeText, toCanonicalMonthKey } from './format';

const PT_MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Normalizes Brazilian or ISO dates to DD/MM/YYYY (zero-padded).
 * Returns empty string if unparseable.
 */
export function normalizeBrDate(raw?: string | null): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';

  const br = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (br) {
    const dd = br[1].padStart(2, '0');
    const mm = br[2].padStart(2, '0');
    const yyyy = br[3].length === 2 ? `20${br[3]}` : br[3];
    const dNum = Number(dd);
    const mNum = Number(mm);
    if (dNum >= 1 && dNum <= 31 && mNum >= 1 && mNum <= 12) {
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const yyyy = iso[1];
    const mm = iso[2].padStart(2, '0');
    const dd = iso[3].padStart(2, '0');
    const dNum = Number(dd);
    const mNum = Number(mm);
    if (dNum >= 1 && dNum <= 31 && mNum >= 1 && mNum <= 12) {
      return `${dd}/${mm}/${yyyy}`;
    }
  }

  return '';
}

/**
 * Parses a DD/MM/YYYY or YYYY-MM-DD date string into UTC midnight milliseconds.
 */
export function parseBrDateToUtcMs(raw?: string | null): number | null {
  const norm = normalizeBrDate(raw);
  if (!norm) return null;
  const [dd, mm, yyyy] = norm.split('/').map(Number);
  const ms = Date.UTC(yyyy, mm - 1, dd);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Derives the month competence label (e.g. "novembro/2026" or existing sheet format like "Nov/26")
 * from a date string, preferring an existing label in `availableMonths` that shares the same YYYY-MM key.
 */
export function deriveMonthCompFromDate(
  dateStr?: string | null,
  availableMonths: string[] = [],
  fallbackComp = ''
): string {
  const norm = normalizeBrDate(dateStr);
  if (!norm) return fallbackComp;
  const [, mmStr, yyyyStr] = norm.split('/');
  const mm = Number(mmStr);
  if (mm < 1 || mm > 12) return fallbackComp;

  const targetKey = `${yyyyStr}-${mmStr}`;
  const matchingExisting = availableMonths.find(
    (m) => toCanonicalMonthKey(m) === targetKey
  );
  if (matchingExisting) return matchingExisting;

  return `${PT_MONTH_NAMES[mm - 1]}/${yyyyStr}`;
}

/**
 * Sorts transactions newest-first regardless of whether the data source
 * returned them ascending (Google Sheets) or descending (database).
 */
export function sortTransactionsMostRecentFirst(
  transactions: Transaction[]
): Transaction[] {
  return [...transactions].sort((a, b) => {
    const msA = parseBrDateToUtcMs(a.data) ?? 0;
    const msB = parseBrDateToUtcMs(b.data) ?? 0;
    if (msA !== msB) return msB - msA;
    const ckA = a.compKey || toCanonicalMonthKey(a.comp) || '';
    const ckB = b.compKey || toCanonicalMonthKey(b.comp) || '';
    if (ckA !== ckB) return ckB.localeCompare(ckA);
    return (b.sheetRowNumber || 0) - (a.sheetRowNumber || 0);
  });
}

/**
 * Checks whether two transaction types represent compatible cashflow directions.
 * "Liquidação" (invoice settlement / investment / internal transfer) is often
 * imported from a bank CSV as either "Despesa" or "Receita", so it is compatible with both.
 */
export function areDirectionsCompatible(
  tipoA: TransactionType | string,
  tipoB: TransactionType | string
): boolean {
  const a = normalizeText(String(tipoA || ''));
  const b = normalizeText(String(tipoB || ''));
  if (!a || !b) return true;
  if (a === b) return true;
  if (a.includes('liquidac') || b.includes('liquidac')) return true;
  return false;
}

function tokenizeDescription(text: string): string[] {
  const stop = new Set([
    'pix',
    'enviado',
    'enviada',
    'recebido',
    'recebida',
    'para',
    'de',
    'da',
    'do',
    'das',
    'dos',
    'transf',
    'transferencia',
    'debito',
    'cartao',
    'compra',
    'pagamento',
    'pag',
    'boleto',
    'ted',
    'doc',
    'ltda',
    'me',
    'eireli',
    'sa',
  ]);
  return normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 3 && !stop.has(tok));
}

function descriptionOverlapScore(descA: string, descB: string): number {
  const normA = normalizeText(descA);
  const normB = normalizeText(descB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 40;
  if (
    (normA.length >= 6 && normB.includes(normA)) ||
    (normB.length >= 6 && normA.includes(normB))
  ) {
    return 30;
  }

  const tokA = tokenizeDescription(descA);
  const tokB = new Set(tokenizeDescription(descB));
  if (tokA.length === 0 || tokB.size === 0) return 0;

  let hits = 0;
  for (const t of tokA) {
    if (tokB.has(t)) hits++;
  }
  if (hits === 0) return 0;
  return Math.min(25, hits * 10);
}

export interface DuplicateCandidate {
  data?: string;
  comp?: string;
  desc: string;
  tipo: TransactionType | string;
  val: number;
  via?: string;
}

export interface DuplicateMatchOptions {
  /** Only consider existing transactions with statusEnum === 'CONFIRMADO' */
  onlyConfirmed?: boolean;
  /** Restrict to specific origem ('MANUAL' | 'EXPORTADO') */
  onlyOrigem?: 'MANUAL' | 'EXPORTADO';
  /** Maximum day distance allowed between candidate.data and tx.data (default 2) */
  maxDaysDiff?: number;
  /** Value tolerance in BRL (default 0.05) */
  valueTolerance?: number;
  /** Transaction IDs already consumed by earlier matches in the same batch */
  excludeIds?: Set<string>;
}

export interface DuplicateMatchResult {
  transaction: Transaction;
  score: number;
  daysDiff: number | null;
  reason: string;
}

/**
 * Finds the strongest duplicate match for a candidate entry against existing transactions
 * across ALL months (so cross-month postings like late-Nov paid/booked in Dec are still caught).
 */
export function findDuplicateTransaction(
  candidate: DuplicateCandidate,
  existingTransactions: Transaction[],
  options: DuplicateMatchOptions = {}
): DuplicateMatchResult | null {
  const {
    onlyConfirmed = false,
    onlyOrigem,
    maxDaysDiff = 2,
    valueTolerance = 0.05,
    excludeIds,
  } = options;

  const candVal = Math.abs(Number(candidate.val) || 0);
  if (candVal <= 0) return null;

  const candMs = parseBrDateToUtcMs(candidate.data);
  const candCompKey = toCanonicalMonthKey(candidate.comp || '');
  const candViaNorm = normalizeText(candidate.via || '');

  let best: DuplicateMatchResult | null = null;

  for (const tx of existingTransactions) {
    if (excludeIds?.has(tx.id)) continue;
    if (onlyConfirmed && tx.statusEnum !== 'CONFIRMADO') continue;
    if (onlyOrigem && tx.origem !== onlyOrigem) continue;
    if (!areDirectionsCompatible(candidate.tipo, tx.tipo)) continue;

    const valDiff = Math.abs(Math.abs(tx.val) - candVal);
    if (valDiff > valueTolerance) continue;

    const txMs = parseBrDateToUtcMs(tx.data);
    let daysDiff: number | null = null;

    if (candMs !== null && txMs !== null) {
      daysDiff = Math.round(Math.abs(candMs - txMs) / MS_PER_DAY);
      if (daysDiff > maxDaysDiff) continue;
    } else {
      // Fallback when one side lacks a parseable date: require same month
      const txCompKey = tx.compKey || toCanonicalMonthKey(tx.comp || '');
      if (!candCompKey || !txCompKey || candCompKey !== txCompKey) continue;
    }

    const descScore = descriptionOverlapScore(candidate.desc, tx.desc);

    // If dates are 2+ days apart, require at least some description overlap
    // (or exact value >= R$ 100 on adjacent day) to avoid false positives on small daily spend
    if (daysDiff !== null && daysDiff >= 2 && descScore === 0) {
      continue;
    }

    // Build confidence score
    let score = 100 - valDiff * 100;
    if (daysDiff === 0) score += 50;
    else if (daysDiff === 1) score += 25;
    else if (daysDiff === 2) score += 10;

    score += descScore;

    if (normalizeText(tx.tipo) === normalizeText(String(candidate.tipo))) {
      score += 12;
    }

    const txViaNorm = normalizeText(tx.via || '');
    if (candViaNorm && txViaNorm && (candViaNorm.includes(txViaNorm) || txViaNorm.includes(candViaNorm))) {
      score += 10;
    }

    if (!best || score > best.score) {
      const dateLabel = normalizeBrDate(tx.data) || tx.data || tx.comp;
      const reason =
        daysDiff === 0
          ? `Já existe em ${dateLabel} (${tx.comp}): "${tx.desc}" com o mesmo valor.`
          : `Lançamento compatível em ${dateLabel} (${tx.comp}): "${tx.desc}".`;
      best = {
        transaction: tx,
        score,
        daysDiff,
        reason,
      };
    }
  }

  return best;
}
