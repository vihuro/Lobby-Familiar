import {
  Installment,
  RecurringCommitment,
  Transaction,
} from '../types/finance';
import { normalizeText, toCanonicalMonthKey } from './format';

export interface CardBrandDef {
  key: string;
  label: string;
  patterns: RegExp[];
  tokens: string[];
}

const KNOWN_CARDS: CardBrandDef[] = [
  {
    key: 'c6',
    label: 'Cartão C6',
    patterns: [/\bc6\b/, /\bc6\s*bank\b/, /\bc6\s*carbon\b/],
    tokens: ['c6', 'bank', 'carbon'],
  },
  {
    key: 'nubank',
    label: 'Cartão Nubank',
    patterns: [/\bnubank\b/, /\bnu\s*bank\b/, /\broxinho\b/, /\bultravioleta\b/],
    tokens: ['nubank', 'nu', 'bank', 'roxinho', 'ultravioleta'],
  },
  {
    key: 'santander',
    label: 'Cartão Santander',
    patterns: [/\bsantander\b/, /\bsx\b/, /\bunique\b/],
    tokens: ['santander', 'sx', 'unique'],
  },
  {
    key: 'mercado_pago',
    label: 'Cartão Mercado Pago',
    patterns: [/\bmercado\s*pago\b/, /\bmp\b/],
    tokens: ['mercado', 'pago', 'mp'],
  },
  {
    key: 'next',
    label: 'Cartão Next',
    patterns: [/\bnext\b/],
    tokens: ['next'],
  },
  {
    key: 'btg',
    label: 'Cartão BTG',
    patterns: [/\bbtg\b/, /\bpactual\b/],
    tokens: ['btg', 'pactual'],
  },
  {
    key: 'itau',
    label: 'Cartão Itaú',
    patterns: [/\bitau\b/, /\bcredicard\b/, /\bpersonnalite\b/],
    tokens: ['itau', 'credicard', 'personnalite'],
  },
  {
    key: 'bradesco',
    label: 'Cartão Bradesco',
    patterns: [/\bbradesco\b/],
    tokens: ['bradesco'],
  },
  {
    key: 'inter',
    label: 'Cartão Inter',
    patterns: [/\binter\b/, /\bbanco\s*inter\b/],
    tokens: ['inter', 'banco'],
  },
  {
    key: 'xp',
    label: 'Cartão XP',
    patterns: [/\bxp\b/],
    tokens: ['xp'],
  },
  {
    key: 'bb',
    label: 'Cartão Banco do Brasil',
    patterns: [/\bbanco\s*do\s*brasil\b/, /\bourocard\b/, /\bbb\b/],
    tokens: ['banco', 'brasil', 'ourocard', 'bb'],
  },
  {
    key: 'caixa',
    label: 'Cartão Caixa',
    patterns: [/\bcaixa\b/],
    tokens: ['caixa'],
  },
  {
    key: 'picpay',
    label: 'Cartão PicPay',
    patterns: [/\bpicpay\b/, /\bpic\s*pay\b/],
    tokens: ['picpay', 'pic', 'pay'],
  },
  {
    key: 'will',
    label: 'Cartão Will',
    patterns: [/\bwill\b/],
    tokens: ['will'],
  },
  {
    key: 'amex',
    label: 'Cartão Amex',
    patterns: [/\bamex\b/, /\bamerican\s*express\b/],
    tokens: ['amex', 'american', 'express'],
  },
];


const NON_INVOICE_KEYWORDS_RE =
  /\b(fatura\s+protegida|seguro\s+fatura|seguro\s+cartao|anuidade|iof|juros|multa|encargos|resgate|aplicacao|cdb|investimento|caixinha|reserva|aporte|poupanca|transferencia\s+entre|rendimento|cashback|estorno|emprestimo|financiamento|consorcio|tarifa)\b/;

const INVOICE_FILLER_TOKENS = new Set([
  'fatura',
  'faturas',
  'cartao',
  'cartoes',
  'credito',
  'credit',
  'card',
  'pgto',
  'pagto',
  'pag',
  'pagamento',
  'pagamentos',
  'liquidacao',
  'quitacao',
  'quitar',
  'boleto',
  'pix',
  'debito',
  'automatico',
  'conta',
  'contas',
  'banco',
  'bank',
  'mensal',
  'mes',
  'parcial',
  'total',
  'restante',
  'complemento',
  'saldo',
  'acerto',
  'fechamento',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'e',
  'com',
  'ref',
  'referente',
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
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
  'pf',
  'pj',
  'pessoal',
  'familia',
  'familiar',
]);

const KNOWN_CARD_SUBSCRIPTION_RE =
  /\b(google\s*one|google\s*workspace|google\s*cloud|hostinger|netflix|spotify|chatgpt|openai|claude|anthropic|apple|icloud|youtube|amazon\s*prime|prime\s*video|disney|hbo|max|adobe|canva|github|cursor|vercel|figma|dropbox|microsoft\s*365|office\s*365|globoplay|paramount|crunchyroll|deezer|playstation|psn|xbox|game\s*pass|steam|audible|kindle|notion|linear|slack|zoom|cloudflare|godaddy|namecheap|digitalocean|aws|wellhub|gympass|totalpass|strava|duolingo|uber\s*one|meli\s*\+|rappi\s*prime|assinatura|streaming|midjourney|perplexity|elevenlabs|copilot|gemini)\b/;

/**
 * Normalizes text and turns underscores/punctuation into spaces so ENUM values
 * like "CARTAO_SANTANDER" and "CARTAO_C6" match word-boundary (\b) regexes.
 */
function cleanText(raw?: string): string {
  return normalizeText(raw || '')
    .replace(/[_./\\|·+-]+/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasExplicitNonCardMethod(
  forma?: string,
  via?: string,
  obs?: string
): boolean {
  const combined = `${cleanText(forma)} ${cleanText(via)}`;
  if (
    /\b(cartao|cartoes|credito|credit|card|mastercard|visa|elo|amex)\b/.test(
      combined
    )
  ) {
    return false;
  }
  const obsClean = cleanText(obs);
  if (/\b(no\s+cartao|cartao|cartoes|fatura|credito)\b/.test(obsClean)) {
    return false;
  }
  return /\b(pix|boleto|debito|dinheiro|transferencia|ted|doc|especie|saque)\b/.test(
    combined
  );
}

function isLikelyCardSubscription(
  desc?: string,
  cat?: string,
  obs?: string
): boolean {
  const descClean = cleanText(desc);
  const catClean = cleanText(cat);
  const obsClean = cleanText(obs);

  if (
    /\b(aluguel|condominio|luz|energia|agua|gas|iptu|ipva|salario|pro\s*labore|das|inss|darf|escola|mensalidade\s+escolar|financiamento|emprestimo|consorcio|plano\s+de\s+saude)\b/.test(
      descClean
    )
  ) {
    return false;
  }

  return (
    KNOWN_CARD_SUBSCRIPTION_RE.test(descClean) ||
    KNOWN_CARD_SUBSCRIPTION_RE.test(obsClean) ||
    /\b(assinatura|assinaturas|software|streaming|saas|apps)\b/.test(catClean)
  );
}

function isPureCardBrandOrPaymentTitle(descClean: string): boolean {
  if (!descClean) return false;
  if (!extractCardKey(descClean)) return false;

  const matchedBrandTokens = new Set<string>();
  for (const card of KNOWN_CARDS) {
    if (card.patterns.some((re) => re.test(descClean))) {
      for (const tok of card.tokens) {
        matchedBrandTokens.add(tok);
      }
    }
  }

  const tokens = descClean.split(' ').filter(Boolean);
  const leftover = tokens.filter(
    (tok) =>
      !/^\d+$/.test(tok) &&
      !INVOICE_FILLER_TOKENS.has(tok) &&
      !matchedBrandTokens.has(tok)
  );
  return leftover.length === 0;
}

function tokenizeForHistoryMatch(str: string): string[] {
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
    'cartao',
    'pix',
    'assinatura',
  ]);
  return cleanText(str)
    .split(' ')
    .filter((tok) => tok.length >= 3 && !stop.has(tok));
}

/**
 * Extracts a canonical card identifier from a via, card, description, or obs string.
 * Returns null if no specific card brand can be identified.
 */
export function extractCardKey(rawText?: string): string | null {
  const norm = cleanText(rawText);
  if (!norm) return null;

  // Prefer the card brand that appears EARLIEST in the text (e.g. "Fatura Santander (PIX C6 Bank)" -> santander, not c6)
  let bestKey: string | null = null;
  let bestIndex = Number.POSITIVE_INFINITY;

  for (const card of KNOWN_CARDS) {
    for (const re of card.patterns) {
      const m = re.exec(norm);
      if (m && m.index < bestIndex) {
        bestIndex = m.index;
        bestKey = card.key;
      }
    }
  }

  if (bestKey) return bestKey;

  // Fallback for custom card names like "Cartão Porto", "Cartão Renner", "Fatura Sicredi"
  const customMatch = norm.match(
    /(?:cartao|cartoes|fatura)\s+(?:de\s+credito\s+)?([a-z0-9]{3,})/
  );
  if (customMatch) {
    const token = customMatch[1];
    if (
      token !== 'credito' &&
      token !== 'debito' &&
      token !== 'mensal' &&
      token !== 'total' &&
      token !== 'geral' &&
      token !== 'protegida'
    ) {
      return `custom_${token}`;
    }
  }

  return null;
}

export function getCardDisplayName(
  cardKey: string,
  fallback?: string
): string {
  const found = KNOWN_CARDS.find((c) => c.key === cardKey);
  if (found) return found.label;
  if (cardKey.startsWith('custom_')) {
    const suffix = cardKey.replace(/^custom_/, '');
    return `Cartão ${suffix.charAt(0).toUpperCase()}${suffix.slice(1)}`;
  }
  return fallback || 'Cartão de Crédito';
}

/**
 * Determines whether a payment method / recurring / transaction is billed on a credit card
 * (as opposed to bank account PIX/debit/boleto).
 */
export function isCreditCardVia(
  via?: string,
  desc?: string,
  obs?: string,
  cat?: string
): boolean {
  const viaClean = cleanText(via);
  const descClean = cleanText(desc);
  const obsClean = cleanText(obs);
  const catClean = cleanText(cat);

  const explicitCardSignal =
    /\b(cartao|cartoes|credito|credit|card|mastercard|visa|elo|amex)\b/.test(
      viaClean
    ) ||
    /\b(no\s+cartao|cartao|cartoes|fatura|credito)\b/.test(obsClean) ||
    /\b(no\s+cartao|cartao|cartoes)\b/.test(descClean) ||
    /\b(cartao|cartoes)\b/.test(catClean);

  if (explicitCardSignal) return true;

  const explicitNonCardPayment =
    /\b(pix|debito|boleto|dinheiro|transferencia|ted|doc|especie|saque)\b/.test(
      viaClean
    );
  if (explicitNonCardPayment) return false;

  // Digital subscriptions whose via is a bank brand (even "Conta Santander" / "Conta C6"
  // produced by enum normalization) are credit-card billed unless explicitly marked PIX/boleto/débito.
  if (
    viaClean &&
    extractCardKey(viaClean) &&
    isLikelyCardSubscription(desc, cat, obs)
  ) {
    return true;
  }

  if (/\bconta\b/.test(viaClean)) return false;

  // Bare bank names like "C6", "Santander", "Nubank", "BTG", "Inter" are full checking/PIX banks,
  // so do NOT assume they are credit cards unless explicitly tagged with Cartão/Crédito or digital subscription.
  return false;
}

/**
 * Detects whether a transaction represents a credit card INVOICE (fatura) payment/bill,
 * as opposed to an individual purchase made on the card.
 */
export function isCardInvoiceTransaction(tx: Transaction): boolean {
  if (tx.tipo === 'Receita') return false;

  const descClean = cleanText(tx.desc);
  const catClean = cleanText(tx.cat);
  const obsClean = cleanText(tx.obsLimpa || tx.obs);
  const viaClean = cleanText(tx.viaEnum || tx.via);

  if (!descClean) return false;
  if (NON_INVOICE_KEYWORDS_RE.test(descClean)) return false;

  const isTransferOrFeeCat =
    tx.catEnum === 'TRANSFERENCIA_NEUTRA' ||
    tx.catEnum === 'INVESTIMENTO_ATIVO' ||
    tx.catEnum === 'TARIFAS_BANCARIAS' ||
    tx.catEnum === 'JUROS_ENCARGOS' ||
    /\b(transferencia|neutra|investimento|aplicacao|resgate|reserva|tarifa|juros|encargos)\b/.test(
      catClean
    );

  const isCardCat =
    !isTransferOrFeeCat &&
    (tx.catEnum === 'CARTAO_CREDITO' ||
      /\b(cartao|cartoes|fatura)\b/.test(catClean));

  const hasExplicitCardInObs = /\b(faturas?|cartao|cartoes)\b/.test(obsClean);
  const hasExplicitCardInVia = /\b(cartao|cartoes|fatura)\b/.test(viaClean);

  if (/\bfaturas?\b/.test(descClean)) return true;

  if (
    /(?:pgto|pagto|pag|pagamento|liquidacao|quitacao|quitar)\s+(?:do\s+|da\s+|de\s+|dos\s+|das\s+)?(?:faturas?|carto(?:es|ao))/.test(
      descClean
    )
  ) {
    return true;
  }

  // Matches entries titled simply "Cartão C6", "Cartões C6", "Cartão Nubank", "Cartão MP + Next"
  if (
    /^carto(?:es|ao)\b/.test(descClean) &&
    !isTransferOrFeeCat &&
    (isCardCat || descClean.split(' ').length <= 5)
  ) {
    return true;
  }

  // Never classify neutral transfers, investments, or bank fees as card invoices
  // unless they explicitly matched a card/fatura title above.
  if (isTransferOrFeeCat) return false;
  if (/\btransferencia\b/.test(descClean)) return false;

  // Matches "Pagamento Santander", "Pgto C6", "Boleto Santander",
  // or bare "Santander" / "C6 Bank" when no unrelated merchant words appear
  if (isPureCardBrandOrPaymentTitle(descClean)) {
    const hasCardWordInDesc = /\b(faturas?|cartao|cartoes|credito)\b/.test(
      descClean
    );
    const hasExplicitPayWordInDesc =
      /\b(pgto|pagto|pag|pagamento|liquidacao|quitacao|quitar|boleto)\b/.test(
        descClean
      );
    const hasPixOrAccountWordInDesc = /\b(pix|conta|contas)\b/.test(descClean);

    if (hasCardWordInDesc) return true;
    if (isCardCat) return true;
    if (hasExplicitCardInObs || hasExplicitCardInVia) return true;
    if (tx.ent === 'Neutra') return false;
    if (hasExplicitPayWordInDesc) return true;
    if (!hasPixOrAccountWordInDesc) return true;
    return false;
  }

  // Explicit Liquidação with Cartão category (even if description is generic like "Acerto mensal")
  if (
    tx.tipo === 'Liquidação' &&
    isCardCat &&
    Boolean(
      extractCardKey(tx.desc) ||
        extractCardKey(tx.viaEnum) ||
        extractCardKey(tx.via) ||
        extractCardKey(tx.obsLimpa || tx.obs)
    )
  ) {
    return true;
  }

  // Liquidação whose via is explicitly a card enum (e.g. CARTAO_SANTANDER) and not neutral/transfer
  if (
    tx.tipo === 'Liquidação' &&
    tx.ent !== 'Neutra' &&
    hasExplicitCardInVia
  ) {
    return true;
  }

  return false;
}

/**
 * Detects whether a recurring commitment represents a credit card INVOICE (fatura)
 * rather than an individual subscription charged to a card.
 */
export function isCardInvoiceRecurring(rec: RecurringCommitment): boolean {
  if (rec.tipo === 'Receita') return false;

  const descClean = cleanText(rec.desc);
  const catClean = cleanText(rec.cat);
  const obsClean = cleanText(rec.obs);

  if (!descClean) return false;
  if (NON_INVOICE_KEYWORDS_RE.test(descClean)) return false;

  const isTransferOrFeeCat =
    /\b(transferencia|neutra|investimento|aplicacao|resgate|reserva|tarifa|juros|encargos)\b/.test(
      catClean
    );
  const isCardCat =
    !isTransferOrFeeCat && /\b(cartao|cartoes|fatura)\b/.test(catClean);

  if (/\bfaturas?\b/.test(descClean)) return true;
  if (
    /(?:pgto|pagto|pag|pagamento|liquidacao|quitacao|quitar)\s+(?:do\s+|da\s+|de\s+|dos\s+|das\s+)?(?:faturas?|carto(?:es|ao))/.test(
      descClean
    )
  ) {
    return true;
  }
  if (
    /^carto(?:es|ao)\b/.test(descClean) &&
    !isTransferOrFeeCat &&
    (isCardCat || descClean.split(' ').length <= 5)
  ) {
    return true;
  }
  if (isTransferOrFeeCat) return false;
  if (isPureCardBrandOrPaymentTitle(descClean)) {
    const hasCardOrPayWord =
      /\b(faturas?|cartao|cartoes|credito|pgto|pagto|pag|pagamento|boleto)\b/.test(
        descClean
      );
    if (
      hasCardOrPayWord ||
      isCardCat ||
      /\b(faturas?|cartao|cartoes)\b/.test(obsClean)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts the card key for a credit card invoice item.
 * Priority: desc -> explicit card via -> obs -> fallback via
 * (prevents attributing "Fatura Santander" paid via "Conta C6" to C6).
 */
export function getInvoiceCardKey(item: {
  desc: string;
  via?: string;
  viaEnum?: string;
  obs?: string;
}): string | null {
  // 1. Strip parenthetical payment-channel hints like "(PIX C6 Bank - 02/12/2026)"
  //    so "Pagamento Fatura Santander (PIX C6 Bank)" always resolves to "santander".
  const descWithoutPayChannel = (item.desc || '').replace(
    /\([^)]*\b(?:pix|boleto|ted|doc|debito|conta)\b[^)]*\)/gi,
    ' '
  );
  const descCleanNoChannel = cleanText(descWithoutPayChannel);

  // 2. Check explicit "<fatura|cartao|cartoes> <brand>" phrase first
  const explicitCardPhrase = descCleanNoChannel.match(
    /\b(?:faturas?|carto(?:es|ao))\s+(?:de\s+credito\s+)?([a-z0-9]+(?:\s+[a-z0-9]+){0,2})/
  );
  if (explicitCardPhrase) {
    const fromPhrase = extractCardKey(explicitCardPhrase[1]);
    if (fromPhrase) return fromPhrase;
  }

  const fromDescNoChannel = extractCardKey(descWithoutPayChannel);
  if (fromDescNoChannel) return fromDescNoChannel;

  const fromDesc = extractCardKey(item.desc);
  if (fromDesc) return fromDesc;

  if (item.viaEnum && item.viaEnum.startsWith('CARTAO_')) {
    const fromViaEnum = extractCardKey(item.viaEnum);
    if (fromViaEnum) return fromViaEnum;
  }

  const viaClean = cleanText(item.via);
  if (/\b(cartao|cartoes|credito)\b/.test(viaClean)) {
    const fromCardVia = extractCardKey(item.via);
    if (fromCardVia) return fromCardVia;
  }

  const fromObs = extractCardKey(item.obs);
  if (fromObs) return fromObs;

  return extractCardKey(item.viaEnum) || extractCardKey(item.via);
}

function isCombinedCardEnum(raw?: string): boolean {
  const c = cleanText(raw);
  return Boolean(c && /\bmp\b/.test(c) && /\bnext\b/.test(c));
}

/**
 * Extracts the card key for an individual credit card expense transaction (excluding invoices).
 */
export function getCardExpenseCardKey(tx: Transaction): string | null {
  if (tx.tipo === 'Receita') return null;
  if (isCardInvoiceTransaction(tx)) return null;

  const obsText = tx.obsLimpa || tx.obs;
  const explicitlyNonCard = hasExplicitNonCardMethod(
    tx.formaPagamento,
    tx.via,
    obsText
  );
  const explicitCardVia =
    (tx.viaEnum || '').startsWith('CARTAO_') ||
    /\b(cartao|cartoes|credito)\b/.test(cleanText(tx.via)) ||
    /\b(cartao|cartoes|credito)\b/.test(cleanText(tx.formaPagamento));

  if (explicitlyNonCard && !explicitCardVia) {
    return null;
  }

  const isCardSignal =
    tx.isCartao ||
    explicitCardVia ||
    isCreditCardVia(tx.via, tx.desc, obsText, tx.cat);

  const isDigitalSub =
    !explicitlyNonCard && isLikelyCardSubscription(tx.desc, tx.cat, obsText);

  if (!isCardSignal && !isDigitalSub) return null;

  // For legacy combined enums like "CARTAO_MP_NEXT", resolve from description/obs first
  // so Next bills are not misclassified as Mercado Pago.
  if (isCombinedCardEnum(tx.viaEnum) || isCombinedCardEnum(tx.via)) {
    const fromDescOrObs = extractCardKey(tx.desc) || extractCardKey(obsText);
    if (fromDescOrObs) return fromDescOrObs;
  }

  return (
    (tx.viaEnum?.startsWith('CARTAO_') ? extractCardKey(tx.viaEnum) : null) ||
    extractCardKey(tx.formaPagamento) ||
    extractCardKey(tx.via) ||
    extractCardKey(tx.conta) ||
    extractCardKey(obsText) ||
    extractCardKey(tx.tabTitle) ||
    extractCardKey(tx.desc)
  );
}

/**
 * Infers which credit card a recurring subscription belongs to by looking at
 * matching historical transactions across all months (most recent first).
 */
export function inferRecurringCardKeyFromHistory(
  rec: RecurringCommitment,
  allTransactions: Transaction[]
): string | null {
  if (!allTransactions.length) return null;
  const recDescClean = cleanText(rec.desc);
  if (!recDescClean) return null;
  const recTokens = tokenizeForHistoryMatch(rec.desc);

  let bestCardKey: string | null = null;
  let bestRank = -1;

  for (const tx of allTransactions) {
    if (tx.tipo === 'Receita') continue;
    if (isCardInvoiceTransaction(tx)) continue;

    const txCardKey = getCardExpenseCardKey(tx);
    if (!txCardKey) continue;

    const txDescClean = cleanText(tx.desc);
    if (!txDescClean) continue;

    let descScore = 0;
    if (
      txDescClean === recDescClean ||
      (recDescClean.length >= 5 && txDescClean.includes(recDescClean)) ||
      (txDescClean.length >= 5 && recDescClean.includes(txDescClean))
    ) {
      descScore = 3;
    } else if (recTokens.length > 0) {
      const txTokens = new Set(tokenizeForHistoryMatch(tx.desc));
      let overlap = 0;
      for (const tok of recTokens) {
        if (txTokens.has(tok) || txDescClean.includes(tok)) overlap++;
      }
      if (overlap >= 2) descScore = 2;
      else if (overlap === 1 && recTokens.length === 1) descScore = 1.5;
    }

    if (descScore <= 0) continue;

    // Prefer stronger match, and break ties by most recent month (compKey like "2026-04")
    const monthWeight = tx.compKey
      ? parseInt(tx.compKey.replace('-', ''), 10) || 0
      : 0;
    const rank = descScore * 1_000_000 + monthWeight;
    if (rank > bestRank) {
      bestRank = rank;
      bestCardKey = txCardKey;
    }
  }

  return bestCardKey;
}

/**
 * Extracts the card key for a subscription / recurring item charged on a credit card.
 * Returns null if the recurring item is NOT billed on a credit card or is itself an invoice.
 * Optionally accepts all historical transactions to infer the card when the Recorrentes row
 * has a generic payment method (e.g. "Cartão de Crédito" or "Conta").
 */
export function getRecurringCardKey(
  rec: RecurringCommitment,
  allTransactions?: Transaction[]
): string | null {
  if (rec.tipo === 'Receita') return null;
  if (isCardInvoiceRecurring(rec)) return null;

  const viaClean = cleanText(rec.via);
  const isCheckingAccountVia =
    /\bconta\b/.test(viaClean) &&
    !/\b(cartao|cartoes|credito|credit|card)\b/.test(viaClean);

  const explicitlyNonCard = hasExplicitNonCardMethod(
    undefined,
    rec.via,
    rec.obs
  );

  const directSignal =
    isCreditCardVia(rec.via, rec.desc, rec.obs, rec.cat) ||
    (!explicitlyNonCard && isLikelyCardSubscription(rec.desc, rec.cat, rec.obs));

  if (directSignal) {
    // If via is a checking account (e.g. "Conta C6" paying a credit card bill)
    // or a combined legacy enum ("CARTAO_MP_NEXT"), prefer the card brand in desc/obs first.
    const preferDescFirst = isCheckingAccountVia || isCombinedCardEnum(rec.via);
    const directKey = preferDescFirst
      ? extractCardKey(rec.desc) ||
        extractCardKey(rec.obs) ||
        extractCardKey(rec.via)
      : extractCardKey(rec.via) ||
        extractCardKey(rec.obs) ||
        extractCardKey(rec.desc);
    if (directKey) return directKey;
  }

  // Never infer a credit card from history for bills explicitly paid from a checking account
  // (e.g. Conta C6 -> Gás, Aluguel, Condomínio, Energia, Seguro, Tarifa)
  if (isCheckingAccountVia) return null;

  if (!explicitlyNonCard && allTransactions && allTransactions.length > 0) {
    return inferRecurringCardKeyFromHistory(rec, allTransactions);
  }

  return null;
}

/**
 * Extracts the card key for an active installment.
 */
export function getInstallmentCardKey(inst: Installment): string | null {
  return extractCardKey(inst.cartao) || extractCardKey(inst.desc);
}

/**
 * Finds all pending (unpaid) transactions in the same month that belong to the given card
 * (excluding the invoice transaction itself), so settling the card invoice also settles them.
 */
export function findPendingCardTransactionsForInvoice(params: {
  cardKey: string;
  monthLabel: string;
  transactions: Transaction[];
  excludeTxId?: string;
}): Transaction[] {
  const targetKey = toCanonicalMonthKey(params.monthLabel);
  const targetNorm = normalizeText(params.monthLabel);

  return params.transactions.filter((tx) => {
    if (params.excludeTxId && tx.id === params.excludeTxId) return false;
    if (tx.statusEnum === 'CONFIRMADO') return false;
    if (tx.tipo === 'Receita') return false;
    if (isCardInvoiceTransaction(tx)) return false;

    const sameMonth =
      targetKey && tx.compKey
        ? tx.compKey === targetKey
        : normalizeText(tx.comp) === targetNorm;
    if (!sameMonth) return false;

    const txCardKey = getCardExpenseCardKey(tx);
    return txCardKey === params.cardKey;
  });
}
