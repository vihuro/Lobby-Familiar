import { RecurringCommitment, Transaction } from '../types/finance';
import { normViaEnum } from './financeEnums';
import { normalizeText } from './format';

export interface CreditCardIdentity {
  cardKey: string;
  cardLabel: string;
}

export interface CardInvoiceGroupPayload {
  cardKey: string;
  cardLabel: string;
  monthLabel: string;
  compKey: string;
  invoiceTx?: Transaction;
  invoiceRecurring?: RecurringCommitment;
  pendingTxs: Transaction[];
  paidTxs: Transaction[];
  unlaunchedRecurrings: RecurringCommitment[];
  hasConsolidatedInvoice: boolean;
  totalVal: number;
  mode: 'pay' | 'reopen';
}

const CARD_LABEL_BY_KEY: Record<string, string> = {
  CARTAO_C6: 'Cartão C6',
  CARTAO_NUBANK: 'Cartão Nubank',
  CARTAO_SANTANDER: 'Cartão Santander',
  CARTAO_BTG: 'Cartão BTG',
  CARTAO_MERCADO_PAGO: 'Cartão Mercado Pago',
  CARTAO_NEXT: 'Cartão Next',
  CARTAO_ITAU: 'Cartão Itaú',
  CARTAO_INTER: 'Cartão Inter',
  CARTAO_XP: 'Cartão XP',
  CARTAO_BRADESCO: 'Cartão Bradesco',
  CARTAO_BB: 'Cartão Banco do Brasil',
  CARTAO_CAIXA: 'Cartão Caixa',
  CARTAO_PICPAY: 'Cartão PicPay',
  CARTAO_GENERICO: 'Cartão de Crédito',
};

function isSwileOrBenefit(text: string): boolean {
  return (
    text.includes('swile') ||
    text.includes('vale aliment') ||
    text.includes('vale refei')
  );
}

function detectCardBrandKey(text: string): string | null {
  if (!text) return null;
  if (text.includes('nubank') || text.includes('nuconta') || /\bnu\b/.test(text)) {
    return 'CARTAO_NUBANK';
  }
  if (text.includes('c6')) return 'CARTAO_C6';
  if (text.includes('santander')) return 'CARTAO_SANTANDER';
  if (text.includes('btg')) return 'CARTAO_BTG';
  const hasMp = text.includes('mercado pago') || /\bmp\b/.test(text);
  const hasNext = /\bnext\b/.test(text);
  if (hasNext && !hasMp) return 'CARTAO_NEXT';
  if (hasMp) return 'CARTAO_MERCADO_PAGO';
  if (text.includes('itau')) return 'CARTAO_ITAU';
  if (text.includes('inter')) return 'CARTAO_INTER';
  if (/\bxp\b/.test(text)) return 'CARTAO_XP';
  if (text.includes('bradesco')) return 'CARTAO_BRADESCO';
  if (text.includes('banco do brasil') || /\bbb\b/.test(text)) return 'CARTAO_BB';
  if (text.includes('caixa')) return 'CARTAO_CAIXA';
  if (text.includes('picpay')) return 'CARTAO_PICPAY';
  return null;
}

function hasCardWord(text: string): boolean {
  return (
    text.includes('cartao') ||
    text.includes('cartoes') ||
    text.includes('credito') ||
    text.includes('credit') ||
    text.includes('fatura') ||
    text.includes('mastercard') ||
    text.includes('visa') ||
    text.includes('elo') ||
    text.includes('amex') ||
    /\bcc\b/.test(text)
  );
}

export function extractCreditCardIdentity(params: {
  via?: string;
  viaEnum?: string;
  desc?: string;
  cat?: string;
  obs?: string;
  isCartao?: boolean;
}): CreditCardIdentity | null {
  const nVia = normalizeText(params.via || '');
  const nDesc = normalizeText(params.desc || '');
  const nCat = normalizeText(params.cat || '');
  const nObs = normalizeText(params.obs || '');
  const all = `${nVia} ${nDesc} ${nCat} ${nObs}`;

  if (isSwileOrBenefit(all)) return null;

  const resolvedViaEnum = params.viaEnum || normViaEnum(params.via);
  const viaIsExplicitCard =
    resolvedViaEnum.startsWith('CARTAO_') || hasCardWord(nVia);

  const isExplicitNonCardVia =
    !viaIsExplicitCard &&
    (nVia.includes('pix') ||
      nVia.includes('debito') ||
      nVia.includes('boleto') ||
      nVia.includes('dinheiro') ||
      nVia.startsWith('conta '));

  // If the item is paid via bank account, it is still a credit card invoice if its description or category clearly says Fatura / Cartão
  const descOrCatIsInvoice =
    hasCardWord(nDesc) ||
    hasCardWord(nCat) ||
    nObs.includes('fatura') ||
    nObs.includes('cartao');

  const isCard =
    Boolean(params.isCartao) ||
    viaIsExplicitCard ||
    descOrCatIsInvoice ||
    (!isExplicitNonCardVia && nVia.includes('nubank'));

  if (!isCard) return null;

  // Priority for identifying WHICH specific card:
  // 1. Explicit CARTAO_* enum from via (when via is not a bank account like Conta C6 paying a Nubank invoice)
  if (resolvedViaEnum.startsWith('CARTAO_') && CARD_LABEL_BY_KEY[resolvedViaEnum]) {
    // Double-check if description explicitly names a DIFFERENT card invoice (e.g. "Fatura Nubank" with mislabeled via)
    if (nDesc.includes('fatura') || nDesc.includes('cartao') || nDesc.includes('cartoes')) {
      const descBrand = detectCardBrandKey(nDesc);
      if (descBrand && CARD_LABEL_BY_KEY[descBrand]) {
        return { cardKey: descBrand, cardLabel: CARD_LABEL_BY_KEY[descBrand] };
      }
    }
    return {
      cardKey: resolvedViaEnum,
      cardLabel: CARD_LABEL_BY_KEY[resolvedViaEnum],
    };
  }

  // 2. If description mentions fatura/cartao + brand (e.g. "Fatura Cartão Nubank" paid from "Conta C6")
  if (descOrCatIsInvoice) {
    const descBrand = detectCardBrandKey(nDesc);
    if (descBrand && CARD_LABEL_BY_KEY[descBrand]) {
      return { cardKey: descBrand, cardLabel: CARD_LABEL_BY_KEY[descBrand] };
    }
  }

  // 3. Brand detected in via
  const viaBrand = detectCardBrandKey(nVia);
  if (viaBrand && CARD_LABEL_BY_KEY[viaBrand]) {
    return { cardKey: viaBrand, cardLabel: CARD_LABEL_BY_KEY[viaBrand] };
  }

  // 4. Brand detected in description or obs
  const fallbackBrand = detectCardBrandKey(`${nDesc} ${nObs}`);
  if (fallbackBrand && CARD_LABEL_BY_KEY[fallbackBrand]) {
    return {
      cardKey: fallbackBrand,
      cardLabel: CARD_LABEL_BY_KEY[fallbackBrand],
    };
  }

  return {
    cardKey: 'CARTAO_GENERICO',
    cardLabel: CARD_LABEL_BY_KEY.CARTAO_GENERICO,
  };
}

export function isCardInvoiceSummaryRow(params: {
  desc: string;
  cat: string;
  via: string;
  cardLabel: string;
}): boolean {
  const nDesc = normalizeText(params.desc);
  const nCat = normalizeText(params.cat);
  const nCard = normalizeText(params.cardLabel);

  // Specific card insurance/protection fees are itemized charges, not the monthly invoice total
  if (nDesc.includes('fatura protegida') || nDesc.includes('seguro fatura')) {
    return false;
  }

  if (nDesc.includes('fatura')) {
    return true;
  }

  const isGenericCardCat =
    nCat === 'cartao de credito' ||
    nCat === 'cartao' ||
    nCat === 'cartoes' ||
    nCat === 'cartoes de credito' ||
    nCat.includes('fatura');

  // E.g. "Cartão C6", "Pagamento Cartão Nubank"
  if (
    nDesc === nCard ||
    nDesc.startsWith('cartao ') ||
    nDesc.startsWith('cartoes ') ||
    nDesc.startsWith('pagamento cartao') ||
    nDesc.startsWith('pagto cartao') ||
    (isGenericCardCat &&
      (nDesc.includes('cartao') ||
        nDesc.includes('cartoes') ||
        nDesc.includes('credito')))
  ) {
    return true;
  }

  return false;
}

export function getTransactionCardIdentity(
  tx: Transaction
): CreditCardIdentity | null {
  if (tx.tipo !== 'Despesa') return null;
  return extractCreditCardIdentity({
    via: tx.via,
    viaEnum: tx.viaEnum,
    desc: tx.desc,
    cat: tx.cat,
    obs: tx.obsLimpa || tx.obs,
    isCartao: tx.isCartao,
  });
}

export function getRecurringCardIdentity(
  rec: RecurringCommitment
): CreditCardIdentity | null {
  if (rec.tipo !== 'Despesa') return null;
  return extractCreditCardIdentity({
    via: rec.via,
    desc: rec.desc,
    cat: rec.cat,
    obs: rec.obs,
  });
}
