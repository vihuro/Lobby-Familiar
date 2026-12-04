import { Type } from '@google/genai';

// Compact JSON schema for receipt/statement extraction.
// Descriptions are intentionally concise to minimize input token overhead on every request.
export const receiptResponseSchema = {
  type: Type.OBJECT,
  properties: {
    documentType: {
      type: Type.STRING,
      description:
        'comprovante_pagamento | comprovante_recebimento | boleto_fatura | extrato_bancario | outro',
    },
    documentLabel: {
      type: Type.STRING,
      description: 'Rótulo curto PT-BR (ex: Comprovante PIX, Extrato C6)',
    },
    summary: {
      type: Type.STRING,
      description: 'Resumo curto em 1-2 frases PT-BR simples (máx 220 chars)',
    },
    confidence: {
      type: Type.STRING,
      description: 'alta | media | baixa',
    },
    detectedAccountBalance: {
      type: Type.OBJECT,
      nullable: true,
      description: 'Apenas se o documento exibir saldo final/disponível da conta.',
      properties: {
        bankName: { type: Type.STRING },
        entity: { type: Type.STRING, description: 'PF | PJ' },
        balance: { type: Type.NUMBER },
        matchedBankBalanceId: {
          type: Type.STRING,
          description: 'ID exato de SALDOS ou ""',
        },
        note: { type: Type.STRING },
      },
      required: ['bankName', 'entity', 'balance', 'matchedBankBalanceId', 'note'],
    },
    statementWithoutBalance: {
      type: Type.OBJECT,
      nullable: true,
      description:
        'Apenas para extrato bancário SEM saldo final visível (null se detectedAccountBalance existir).',
      properties: {
        bankName: { type: Type.STRING },
        entity: { type: Type.STRING, description: 'PF | PJ' },
        matchedBankBalanceId: {
          type: Type.STRING,
          description: 'ID exato de SALDOS ou ""',
        },
        periodHint: { type: Type.STRING },
        note: { type: Type.STRING },
      },
      required: ['bankName', 'entity', 'matchedBankBalanceId', 'periodHint', 'note'],
    },
    items: {
      type: Type.ARRAY,
      description: 'Lançamentos extraídos (vazio se não houver dados financeiros válidos).',
      items: {
        type: Type.OBJECT,
        properties: {
          data: { type: Type.STRING, description: 'DD/MM/AAAA' },
          comp: { type: Type.STRING, description: 'Padrão de MESES (ex: Abr/26)' },
          desc: { type: Type.STRING, description: 'Descrição curta PT-BR' },
          tipo: { type: Type.STRING, description: 'Receita | Despesa | Liquidação' },
          cat: { type: Type.STRING, description: 'Categoria de CATEGORIAS' },
          val: { type: Type.NUMBER, description: 'Valor positivo BRL' },
          ent: { type: Type.STRING, description: 'PF | PJ | Neutra' },
          via: { type: Type.STRING, description: 'Conta/cartão de CONTAS' },
          status: { type: Type.STRING, description: 'Confirmado | Pendente' },
          obs: { type: Type.STRING, description: 'Detalhe curto útil ou ""' },
          matchDecision: {
            type: Type.STRING,
            description:
              'quitar_pendente | quitar_recorrente | novo_lancamento | possivel_duplicidade',
          },
          matchedTransactionId: {
            type: Type.STRING,
            description: 'ID exato de PENDENTES/CONFIRMADOS ou ""',
          },
          matchedRecurringId: {
            type: Type.STRING,
            description: 'ID exato de RECORRENTES ou ""',
          },
          matchConfidence: { type: Type.STRING, description: 'alta | media | baixa' },
          reason: { type: Type.STRING, description: 'Motivo curto (1 frase PT-BR)' },
        },
        required: [
          'data',
          'comp',
          'desc',
          'tipo',
          'cat',
          'val',
          'ent',
          'via',
          'status',
          'obs',
          'matchDecision',
          'matchedTransactionId',
          'matchedRecurringId',
          'matchConfidence',
          'reason',
        ],
      },
    },
  },
  required: ['documentType', 'documentLabel', 'summary', 'confidence', 'items'],
};
