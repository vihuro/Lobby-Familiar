import { Type } from '@google/genai';

export const onboardingChatResponseSchema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Resposta calorosa, clara e objetiva do assistente em português do Brasil.',
    },
    nextStage: {
      type: Type.STRING,
      description: 'Etapa recomendada: perfil, extratos, familia ou revisao.',
    },
    extractedProfile: {
      type: Type.OBJECT,
      properties: {
        familyName: {
          type: Type.STRING,
          description: 'Nome escolhido para a família ou espaço financeiro (vazio se ainda não informado).',
        },
        profileType: {
          type: Type.STRING,
          description: 'PF, PF_PJ ou string vazia se ainda não definido.',
        },
        banksMentioned: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Bancos ou cartões mencionados pela pessoa.',
        },
      },
      required: ['familyName', 'profileType', 'banksMentioned'],
    },
    extractedMembers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          email: { type: Type.STRING },
        },
        required: ['name', 'email'],
      },
      description: 'Familiares (nome e e-mail Google) mencionados na mensagem do usuário.',
    },
    suggestedQuickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 a 4 sugestões curtas de resposta rápida para o usuário clicar.',
    },
  },
  required: [
    'reply',
    'nextStage',
    'extractedProfile',
    'extractedMembers',
    'suggestedQuickReplies',
  ],
};

export const onboardingStatementsResponseSchema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Resumo amigável em português dos dados e recorrências encontrados.',
    },
    accounts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          institution: { type: Type.STRING },
          entity: { type: Type.STRING, description: 'PF ou PJ' },
          category: {
            type: Type.STRING,
            description:
              'Conta Corrente, Investimento, Reserva, Benefício / Carteira ou Outro',
          },
          balance: { type: Type.NUMBER },
          balanceConfirmed: { type: Type.BOOLEAN },
          detail: { type: Type.STRING },
        },
        required: [
          'label',
          'institution',
          'entity',
          'category',
          'balance',
          'balanceConfirmed',
          'detail',
        ],
      },
    },
    transactions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          data: { type: Type.STRING, description: 'DD/MM/YYYY' },
          comp: { type: Type.STRING, description: 'Ex.: Dezembro/2026' },
          desc: { type: Type.STRING },
          tipo: { type: Type.STRING, description: 'Receita, Despesa ou Liquidação' },
          cat: { type: Type.STRING },
          val: { type: Type.NUMBER },
          ent: { type: Type.STRING, description: 'PF, PJ ou Neutra' },
          via: { type: Type.STRING },
          obs: { type: Type.STRING },
        },
        required: ['data', 'comp', 'desc', 'tipo', 'cat', 'val', 'ent', 'via', 'obs'],
      },
    },
    detectedRecurrings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          desc: { type: Type.STRING },
          tipo: { type: Type.STRING, description: 'Receita ou Despesa' },
          cat: { type: Type.STRING },
          val: { type: Type.NUMBER },
          diaVencimento: { type: Type.STRING, description: 'Ex.: Dia 10' },
          ent: { type: Type.STRING, description: 'PF ou PJ' },
          via: { type: Type.STRING },
          confidence: { type: Type.STRING, description: 'alta ou media' },
          occurrencesCount: { type: Type.INTEGER },
          patternReason: {
            type: Type.STRING,
            description: 'Motivo claro pelo qual foi marcado como recorrência.',
          },
        },
        required: [
          'desc',
          'tipo',
          'cat',
          'val',
          'diaVencimento',
          'ent',
          'via',
          'confidence',
          'occurrencesCount',
          'patternReason',
        ],
      },
    },
    detectedInstallments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          cartao: { type: Type.STRING },
          desc: { type: Type.STRING },
          atual: { type: Type.INTEGER },
          total: { type: Type.INTEGER },
          valor: { type: Type.NUMBER },
          fim: { type: Type.STRING },
        },
        required: ['cartao', 'desc', 'atual', 'total', 'valor', 'fim'],
      },
    },
  },
  required: [
    'reply',
    'accounts',
    'transactions',
    'detectedRecurrings',
    'detectedInstallments',
  ],
};
