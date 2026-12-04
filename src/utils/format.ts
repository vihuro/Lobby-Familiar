export const HIDDEN_VALUE_MASK = 'R$ •••••';

let valuesHidden = true;

export function setValuesHidden(hidden: boolean): void {
  valuesHidden = hidden;
}

export function getValuesHidden(): boolean {
  return valuesHidden;
}

export function fmtBRL(
  value: number,
  options?: { forceVisible?: boolean }
): string {
  if (valuesHidden && !options?.forceVisible) {
    return HIDDEN_VALUE_MASK;
  }
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function fmtAxisBRL(value: number, compactK = false): string {
  if (valuesHidden) return '••••';
  return compactK ? `R$ ${(value / 1000).toFixed(0)}k` : `R$ ${value}`;
}

export function maskCurrencyText(text: string): string {
  if (!valuesHidden || !text) return text;
  if (/R\$/i.test(text)) {
    return text.replace(/-?\s*R\$\s*[\d.,]+/gi, HIDDEN_VALUE_MASK);
  }
  if (/^-?\s*\d{1,3}(?:\.\d{3})*,\d{2}$/.test(text.trim())) {
    return HIDDEN_VALUE_MASK;
  }
  return text;
}

export function fmtPercent(value: number): string {
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function parseNumericToken(token: string, hadCurrencySymbol: boolean): number {
  const trimmed = token.trim();
  if (!trimmed) return 0;

  let sign = 1;
  let body = trimmed;
  if (body.startsWith('-')) {
    sign = -1;
    body = body.slice(1).trim();
  } else if (body.startsWith('+')) {
    body = body.slice(1).trim();
  }

  // Strip trailing separators (e.g. sentence period at end of "R$ 150,00.")
  body = body.replace(/[.,]+$/, '');
  if (!body || !/\d/.test(body)) return 0;

  const hasComma = body.includes(',');
  const hasDot = body.includes('.');

  let normalized = body;

  if (hasComma && hasDot) {
    const lastComma = body.lastIndexOf(',');
    const lastDot = body.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Brazilian / European: 1.234,56 or 1.234.567,89
      normalized = body.replace(/\./g, '').replace(',', '.');
    } else {
      // US / International: 1,234.56 or 1,234,567.89
      normalized = body.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (body.match(/,/g) || []).length;
    if (commaCount > 1 && /^\d{1,3}(,\d{3})+$/.test(body)) {
      // US thousands-only integer: 1,234,567
      normalized = body.replace(/,/g, '');
    } else {
      // Brazilian decimal: 1234,56 or 1,5
      const lastCommaIdx = body.lastIndexOf(',');
      normalized =
        body.slice(0, lastCommaIdx).replace(/,/g, '') +
        '.' +
        body.slice(lastCommaIdx + 1);
    }
  } else if (hasDot) {
    const dotCount = (body.match(/\./g) || []).length;
    if (dotCount > 1) {
      if (/^\d{1,3}(\.\d{3})+$/.test(body)) {
        // Brazilian thousands-only integer: 1.234.567
        normalized = body.replace(/\./g, '');
      } else {
        normalized = body.split('.').slice(0, 2).join('.');
      }
    } else {
      // Single dot: ONLY treat as thousands separator when strictly 1-3 non-zero digits
      // followed by exactly 3 digits (e.g. "R$ 1.500" or "12.000").
      // NEVER strip dot for floats like "4813.386", "48.13386", "0.500", or "123.45".
      const looksLikeBrThousands =
        /^[1-9]\d{0,2}\.\d{3}$/.test(body) &&
        (hadCurrencySymbol || body.endsWith('00'));
      normalized = looksLikeBrThousands ? body.replace(/\./g, '') : body;
    }
  }

  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) ? sign * parsed : 0;
}

export function parseBRL(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;

  let text = String(raw).trim();
  if (!text) return 0;

  // Accounting negative notation: "(R$ 150,00)" or "(1.234,56)"
  let isAccountingNeg = false;
  if (/^\(.+\)$/.test(text)) {
    const inner = text.slice(1, -1).trim();
    if (/^[+-]?\s*(?:R\$|US\$|\$)?\s*\d/.test(inner)) {
      isAccountingNeg = true;
      text = inner;
    }
  }

  // 1. Explicit currency symbol (R$, US$, $): extract ONLY the amount right after it
  //    so unrelated digits in the same cell (dates, card suffix 4813, parcel 4/12) are never concatenated.
  const leadingNegCurr = text.match(
    /^-\s*(?:R\$|US\$|\$)\s*(\d[\d.,]*)/i
  );
  if (leadingNegCurr) {
    const val = parseNumericToken(`-${leadingNegCurr[1]}`, true);
    return isAccountingNeg ? -Math.abs(val) : val;
  }

  const inlineCurr = text.match(
    /(-)?(?:R\$|US\$|\$)\s*(-)?\s*(\d[\d.,]*)/i
  );
  if (inlineCurr) {
    const neg = Boolean(inlineCurr[1] || inlineCurr[2]);
    const val = parseNumericToken(`${neg ? '-' : ''}${inlineCurr[3]}`, true);
    return isAccountingNeg ? -Math.abs(val) : val;
  }

  // 2. Pure numeric string (standard spreadsheet / CSV / form cell)
  const pureMatch = text.match(/^([+-])?\s*(\d[\d.,]*)$/);
  if (pureMatch) {
    const val = parseNumericToken(
      `${pureMatch[1] || ''}${pureMatch[2]}`,
      false
    );
    return isAccountingNeg ? -Math.abs(val) : val;
  }

  // 3. Mixed text without currency symbol: strip dates, ratios (4/12), and percentages first
  const sanitized = text
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d+\s*\/\s*\d+\b/g, ' ')
    .replace(/[+-]?\d+(?:[.,]\d+)?\s*%/g, ' ');

  // Prefer a formatted decimal currency token if present
  const decimalMatch = sanitized.match(
    /(?:^|[\s:(])([+-]?\d{1,3}(?:\.\d{3})*,\d{1,2}|[+-]?\d+,\d{1,2}|[+-]?\d{1,3}(?:,\d{3})*\.\d{1,2})(?=$|[\s),;])/
  );
  if (decimalMatch) {
    const val = parseNumericToken(decimalMatch[1], false);
    return isAccountingNeg ? -Math.abs(val) : val;
  }

  // Fallback: take ONLY the first standalone numeric token (never glue multiple numbers together)
  const fallbackMatch = sanitized.match(/([+-]?\d[\d.,]*)/);
  if (!fallbackMatch) return 0;

  const val = parseNumericToken(fallbackMatch[1], false);
  return isAccountingNeg ? -Math.abs(val) : val;
}

export function normalizeText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const MONTH_PREFIXES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/**
 * Normalizes month/year strings like "novembro/2026", "Nov/26", "nov-2026",
 * "11/2026", "2026-11", or "15/11/2026" into a canonical "YYYY-MM" key.
 */
export function toCanonicalMonthKey(input: string): string {
  const norm = normalizeText(input);
  if (!norm) return '';

  // Format: YYYY-MM or YYYY/MM
  const isoMatch = norm.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}`;
  }

  // Format: DD/MM/YYYY or DD/MM/YY
  const brDateMatch = norm.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (brDateMatch) {
    const year =
      brDateMatch[3].length === 2 ? `20${brDateMatch[3]}` : brDateMatch[3];
    const month = brDateMatch[2].padStart(2, '0');
    return `${year}-${month}`;
  }

  // Format: MM/YYYY or MM/YY
  const mmYyyyMatch = norm.match(/^(\d{1,2})[-/](\d{2,4})$/);
  if (mmYyyyMatch) {
    const mNum = parseInt(mmYyyyMatch[1], 10);
    if (mNum >= 1 && mNum <= 12) {
      const year =
        mmYyyyMatch[2].length === 2 ? `20${mmYyyyMatch[2]}` : mmYyyyMatch[2];
      return `${year}-${String(mNum).padStart(2, '0')}`;
    }
  }

  // Format: "novembro/2026", "nov/26", "novembro de 2026", "nov 2026"
  const textMonthMatch = norm.match(
    /^([a-z]{3,})\s*(?:\/|-|de|\s)\s*(\d{2,4})$/
  );
  if (textMonthMatch) {
    const prefix = textMonthMatch[1].slice(0, 3);
    const mIdx = MONTH_PREFIXES.indexOf(prefix);
    if (mIdx >= 0) {
      const year =
        textMonthMatch[2].length === 2
          ? `20${textMonthMatch[2]}`
          : textMonthMatch[2];
      return `${year}-${String(mIdx + 1).padStart(2, '0')}`;
    }
  }

  return norm;
}

const MONTH_FULL_PT = [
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

/**
 * Formats a canonical YYYY-MM key (or month string) into the full lowercase
 * Portuguese label expected by Google Sheets formulas (e.g. "dezembro/2026").
 */
export function monthKeyToFullLabel(input: string): string {
  const key = /^\d{4}-\d{2}$/.test(input) ? input : toCanonicalMonthKey(input);
  const m = key.match(/^(\d{4})-(\d{2})$/);
  if (!m) return input;
  const idx = parseInt(m[2], 10) - 1;
  if (idx < 0 || idx > 11) return input;
  return `${MONTH_FULL_PT[idx]}/${m[1]}`;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export function formatShortTime(date: Date): string {
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
