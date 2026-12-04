import { Type } from '@google/genai';

// Compact JSON schema for multi-turn voice/chat financial assistant.
// Strictly supports only adicionar_divida and registrar_pagamento (never delete).
export const voiceChatResponseSchema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Resposta curta e natural em PT-BR (máx 280 chars).',
    },
    needsClarification: {
      type: Type.BOOLEAN,
      description: 'true se ainda falta informação essencial ou há ambiguidade.',
    },
    blockedReason: {
      type: Type.STRING,
      description:
        'Motivo curto se o pedido foi bloqueado (ex: tentativa de exclusão), ou ""',
    },
    proposedItems: {
      type: Type.ARRAY,
      description:
        'Itens prontos para confirmação do usuário (vazio se needsClarification=true ou bloqueado).',
      items: {
        type: Type.OBJECT,
        properties: {
          intent: {
            type: Type.STRING,
            description: 'adicionar_divida | registrar_pagamento',
          },
          data: { type: Type.STRING, description: 'DD/MM/AAAA' },
          comp: { type: Type.STRING, description: 'Padrão de MESES (ex: Abr/26)' },
          desc: { type: Type.STRING, description: 'Descrição curta PT-BR' },
          tipo: { type: Type.STRING, description: 'Receita | Despesa | Liquidação' },
          cat: { type: Type.STRING, description: 'Categoria de CATEGORIAS' },
          val: { type: Type.NUMBER, description: 'Valor positivo BRL' },
          ent: { type: Type.STRING, description: 'PF | PJ | Neutra' },
          via: { type: Type.STRING, description: 'Conta/cartão de CONTAS' },
          obs: { type: Type.STRING, description: 'Observação curta ou ""' },
          matchedTransactionId: {
            type: Type.STRING,
            description: 'ID exato de PENDENTES ou ""',
          },
          matchedRecurringId: {
            type: Type.STRING,
            description: 'ID exato de RECORRENTES ou ""',
          },
          reason: {
            type: Type.STRING,
            description: 'Explicação curta em 1 frase PT-BR',
          },
        },
        required: [
          'intent',
          'data',
          'comp',
          'desc',
          'tipo',
          'cat',
          'val',
          'ent',
          'via',
          'obs',
          'matchedTransactionId',
          'matchedRecurringId',
          'reason',
        ],
      },
    },
  },
  required: ['reply', 'needsClarification', 'blockedReason', 'proposedItems'],
};
