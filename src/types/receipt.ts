import { EntityType, TransactionType } from './finance';

export type ReceiptDocumentType =
  | 'comprovante_pagamento'
  | 'comprovante_recebimento'
  | 'boleto_fatura'
  | 'extrato_bancario'
  | 'outro';

export type ReceiptMatchDecision =
  | 'quitar_pendente'
  | 'quitar_recorrente'
  | 'novo_lancamento'
  | 'possivel_duplicidade';

export type ReceiptConfidence = 'alta' | 'media' | 'baixa';

export interface DetectedAccountBalance {
  bankName: string;
  entity: 'PF' | 'PJ';
  balance: number;
  matchedBankBalanceId?: string;
  note: string;
}

export interface StatementWithoutBalance {
  bankName: string;
  entity: 'PF' | 'PJ';
  matchedBankBalanceId?: string;
  periodHint?: string;
  note: string;
}

export interface AnalyzedReceiptItem {
  tempId: string;
  data: string;
  comp: string;
  desc: string;
  tipo: TransactionType;
  cat: string;
  val: number;
  ent: EntityType;
  via: string;
  status: 'Confirmado' | 'Pendente';
  obs: string;
  matchDecision: ReceiptMatchDecision;
  matchedTransactionId?: string;
  matchedRecurringId?: string;
  matchConfidence: ReceiptConfidence;
  reason: string;
  sourceFileName?: string;
  sourceDocumentLabel?: string;
}

export interface ReceiptAnalysisResult {
  documentType: ReceiptDocumentType;
  documentLabel: string;
  summary: string;
  confidence: ReceiptConfidence;
  detectedAccountBalance?: DetectedAccountBalance | null;
  statementWithoutBalance?: StatementWithoutBalance | null;
  items: AnalyzedReceiptItem[];
}

export interface ReceiptExecutionItem {
  item: AnalyzedReceiptItem;
  action: ReceiptMatchDecision | 'ignorar';
  matchedTransactionId?: string;
  matchedRecurringId?: string;
}

export interface ReceiptApplyPlan {
  fileName: string;
  documentLabel: string;
  items: ReceiptExecutionItem[];
  updateAccountBalance?: {
    bankName: string;
    entity: 'PF' | 'PJ';
    balance: number;
    matchedBankBalanceId?: string;
    note: string;
    isEstimated?: boolean;
  } | null;
}

export const PENDING_BALANCE_MARKER = '[SALDO PENDENTE]';

export function isPendingBalanceNote(detail?: string): boolean {
  if (!detail) return false;
  const lower = detail.toLowerCase();
  return (
    lower.includes('[saldo pendente]') ||
    lower.includes('falta o extrato completo') ||
    lower.includes('saldo estimado')
  );
}

// ==================== VOICE & CHAT ASSISTANT TYPES ====================

export type VoiceChatIntent = 'adicionar_divida' | 'registrar_pagamento';

export interface VoiceChatProposedItem {
  tempId: string;
  intent: VoiceChatIntent;
  data: string;
  comp: string;
  desc: string;
  tipo: TransactionType;
  cat: string;
  val: number;
  ent: EntityType;
  via: string;
  obs: string;
  matchedTransactionId?: string;
  matchedRecurringId?: string;
  reason: string;
}

export interface VoiceChatHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface VoiceChatApiResponse {
  transcribedText?: string;
  reply: string;
  needsClarification: boolean;
  blockedReason: string;
  proposedItems: VoiceChatProposedItem[];
}

export interface VoiceChatApplyPlan {
  items: VoiceChatProposedItem[];
}

export const VOICE_PAYMENT_PENDING_MARKER =
  '[VOZ/CHAT · AGUARDANDO COMPROVANTE]';
export const VOICE_DEBT_MANUAL_MARKER = '[VOZ/CHAT · MANUAL]';

export function isVoicePendingProofNote(detail?: string): boolean {
  if (!detail) return false;
  const lower = detail.toLowerCase();
  return (
    lower.includes('[voz/chat · aguardando comprovante]') ||
    lower.includes('aguardando comprovante')
  );
}
