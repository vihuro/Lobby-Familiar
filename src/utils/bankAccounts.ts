import { BankBalance, Transaction } from '../types/finance';
import { normalizeText } from './format';

const BENEFIT_BRAND_RE =
  /\b(swile|alelo|sodexo|pluxee|caju|flash\s*benef|flash\s*vr|flash\s*va|ticket\s*(restaurante|alimentacao|car|flex|plus)?|ben\s*visa|vr\s*benef|ifood\s*benef|vale\s*aliment\w*|vale\s*refei\w*|vale\s*transp\w*|vale\s*combust\w*|vale\s*cultur\w*|auxilio\s*aliment\w*|auxilio\s*refei\w*|cartao\s*benef\w*|beneficio\w*|va|vr|vt)\b/;

const BENEFIT_BRAND_SIMPLE_RE =
  /\b(swile|alelo|sodexo|pluxee|caju|ben\s*visa|ifood\s*benef|vale\s*aliment\w*|vale\s*refei\w*|vale\s*transp\w*|vale\s*combust\w*|vale\s*cultur\w*|auxilio\s*aliment\w*|auxilio\s*refei\w*|cartao\s*benef\w*)\b/;

const BANK_ACCOUNT_GUARD_RE =
  /\b(conta\s*corrente|conta\s*pj|c6\s*bank|santander|btg|nubank|itau|bradesco|banco\s*do\s*brasil|caixa\s*economica|inter|xp\s*invest|picpay|mercado\s*pago)\b/;

const INVESTMENT_ACCOUNT_RE =
  /\b(invest\w*|cdb|rdb|lci|lca|tesouro|renda\s*fixa|acoes|fii|fundo|reserva|caixinha|poupanca|corretora|xp\s*invest\w*|rico|clear|avenue)\b/;

const INVESTMENT_TX_DESC_RE =
  /\b(aplicac\w*\s*(de|em|no|na)?\s*(cdb|rdb|lci|lca|tesouro|fundo|invest\w*|reserva|renda\s*fixa)?|cdb|rdb|tesouro\s*direto|lci|lca|investimento\w*|aporte\s*(em|no|na)?\s*(cdb|tesouro|invest\w*|reserva|fundo|acoes)|resgate\s*(de|do|da)?\s*(cdb|rdb|tesouro|invest\w*|reserva|fundo))\b/;

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Returns true if a BankBalance entry represents a meal/food/benefit card or voucher
 * (e.g. Swile, VA, VR, Alelo, Sodexo, Pluxee, Caju, Flash, Ticket, Benefício / Carteira).
 * Benefit balances are tracked separately and MUST NOT be counted as real bank cash.
 */
export function isBenefitBalanceAccount(
  account: Pick<BankBalance, 'label' | 'institution' | 'category'>
): boolean {
  if (account.category === 'Benefício / Carteira') return true;
  const hay = normalizeText(
    `${account.label || ''} ${account.institution || ''} ${account.category || ''}`
  );
  if (!hay) return false;
  if (BENEFIT_BRAND_SIMPLE_RE.test(hay)) return true;
  if (hay.includes('beneficio') || hay.includes('carteira')) return true;
  if (/\b(va|vr|vt|vale)\b/.test(hay) && !BANK_ACCOUNT_GUARD_RE.test(hay)) {
    return true;
  }
  return false;
}

/**
 * Returns true if a BankBalance entry represents an investment or reserve portfolio
 * (e.g. CDB, Tesouro, XP, BTG, Reserva). Tracked separately from liquid checking cash.
 */
export function isInvestmentBalanceAccount(
  account: Pick<BankBalance, 'label' | 'institution' | 'category'>
): boolean {
  if (isBenefitBalanceAccount(account)) return false;
  if (account.category === 'Investimento' || account.category === 'Reserva') {
    return true;
  }
  if (account.category === 'Conta Corrente') return false;
  const hay = normalizeText(
    `${account.label || ''} ${account.institution || ''}`
  );
  return Boolean(hay && INVESTMENT_ACCOUNT_RE.test(hay));
}

export interface InvestmentTxEntry {
  tx: Transaction;
  signedVal: number; // positive = aplicação/aporte, negative = resgate
  isRedemption: boolean;
}

export interface InvestmentTxSummary {
  entries: InvestmentTxEntry[];
  netTotal: number;
  appliedTotal: number;
  redeemedTotal: number;
}

/**
 * Identifies confirmed investment contributions and redemptions in Lançamentos.
 */
export function summarizeInvestmentTransactions(
  transactions: Transaction[]
): InvestmentTxSummary {
  const entries: InvestmentTxEntry[] = [];
  let appliedTotal = 0;
  let redeemedTotal = 0;

  for (const tx of transactions) {
    if (tx.statusEnum !== 'CONFIRMADO' || tx.val <= 0) continue;
    const catNorm = normalizeText(tx.cat || '');
    const descNorm = normalizeText(tx.desc || '');
    const isInvCat =
      tx.catEnum === 'INVESTIMENTO_ATIVO' ||
      catNorm.includes('investimento') ||
      catNorm.includes('reserva') ||
      catNorm.includes('aplicacao');
    const isInvDesc = INVESTMENT_TX_DESC_RE.test(descNorm);

    if (!isInvCat && !isInvDesc) continue;

    const isRedemption =
      descNorm.includes('resgate') ||
      (tx.tipo === 'Receita' && !descNorm.includes('aplicac'));

    const signedVal = isRedemption ? -Math.abs(tx.val) : Math.abs(tx.val);
    if (isRedemption) redeemedTotal += Math.abs(tx.val);
    else appliedTotal += Math.abs(tx.val);

    entries.push({
      tx,
      signedVal: round2(signedVal),
      isRedemption,
    });
  }

  return {
    entries,
    netTotal: round2(Math.max(0, appliedTotal - redeemedTotal)),
    appliedTotal: round2(appliedTotal),
    redeemedTotal: round2(redeemedTotal),
  };
}

export interface SplitBankBalancesResult {
  cashAccounts: BankBalance[];
  investmentAccounts: BankBalance[];
  benefitAccounts: BankBalance[];
  cashTotal: number;
  cashTotalPf: number;
  cashTotalPj: number;
  investmentTotal: number;
  benefitTotal: number;
}

/**
 * Splits BankBalance items into liquid checking cash vs. investments/reserves vs.
 * benefit/voucher cards (Swile, VA, VR, etc.), so cash totals never mix them.
 */
export function splitBankAndBenefitBalances(
  bankBalances: BankBalance[]
): SplitBankBalancesResult {
  const cashAccounts: BankBalance[] = [];
  const investmentAccounts: BankBalance[] = [];
  const benefitAccounts: BankBalance[] = [];

  for (const acc of bankBalances) {
    if (isBenefitBalanceAccount(acc)) {
      benefitAccounts.push(acc);
    } else if (isInvestmentBalanceAccount(acc)) {
      investmentAccounts.push(acc);
    } else {
      cashAccounts.push(acc);
    }
  }

  const cashTotal = round2(cashAccounts.reduce((sum, b) => sum + b.value, 0));
  const cashTotalPf = round2(
    cashAccounts
      .filter((b) => b.entity === 'PF')
      .reduce((sum, b) => sum + b.value, 0)
  );
  const cashTotalPj = round2(
    cashAccounts
      .filter((b) => b.entity === 'PJ')
      .reduce((sum, b) => sum + b.value, 0)
  );
  const investmentTotal = round2(
    investmentAccounts.reduce((sum, b) => sum + b.value, 0)
  );
  const benefitTotal = round2(
    benefitAccounts.reduce((sum, b) => sum + b.value, 0)
  );

  return {
    cashAccounts,
    investmentAccounts,
    benefitAccounts,
    cashTotal,
    cashTotalPf,
    cashTotalPj,
    investmentTotal,
    benefitTotal,
  };
}

/**
 * Detects whether a Receita / monthly credit item is a benefit/voucher reload
 * (e.g. Swile, Vale Alimentação, Vale Refeição, Alelo, Flash, Caju, Sodexo, Pluxee, Ticket).
 * These credits stay on the benefit card and do NOT enter real bank accounts.
 */
export function isBenefitVoucherCredit(item: {
  title?: string;
  desc?: string;
  cat?: string;
  via?: string;
  viaEnum?: string;
  obs?: string;
}): boolean {
  if (item.viaEnum === 'SWILE_VA') return true;

  const titleText = normalizeText(`${item.title || ''} ${item.desc || ''}`);
  const catText = normalizeText(item.cat || '');
  const viaText = normalizeText(item.via || '');
  const obsText = normalizeText(item.obs || '');
  const combined = `${titleText} ${catText} ${viaText}`;

  if (BENEFIT_BRAND_SIMPLE_RE.test(combined)) return true;
  if (BENEFIT_BRAND_RE.test(viaText)) return true;
  if (
    /\b(vale\s*aliment\w*|vale\s*refei\w*|vale\s*transp\w*|vale\s*combust\w*|vale\s*cultur\w*|beneficio\w*)\b/.test(
      `${titleText} ${catText}`
    )
  ) {
    return true;
  }
  if (/\b(va|vr)\b/.test(titleText) && !BANK_ACCOUNT_GUARD_RE.test(viaText)) {
    return true;
  }
  if (BENEFIT_BRAND_SIMPLE_RE.test(obsText) && !BANK_ACCOUNT_GUARD_RE.test(viaText)) {
    return true;
  }
  return false;
}

/**
 * Detects whether an expense was paid directly using a benefit/voucher card
 * (e.g. via Swile VA, Alelo, Ticket, VR/VA) rather than a real bank account or credit card.
 */
export function isBenefitCardExpense(item: {
  via?: string;
  viaEnum?: string;
  formaPagamento?: string;
}): boolean {
  if (item.viaEnum === 'SWILE_VA') return true;
  const viaClean = normalizeText(
    `${item.via || ''} ${item.formaPagamento || ''}`
  );
  if (!viaClean) return false;
  if (BENEFIT_BRAND_SIMPLE_RE.test(viaClean)) return true;
  if (/\b(va|vr|vale|beneficio\w*)\b/.test(viaClean) && !BANK_ACCOUNT_GUARD_RE.test(viaClean)) {
    return true;
  }
  return false;
}
