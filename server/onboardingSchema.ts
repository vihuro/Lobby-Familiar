import { Type, type Schema } from '@google/genai';

export const onboardingChatResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Resposta acolhedora, natural e objetiva em português do Brasil (2 a 4 frases) conduzindo o usuário na conversa.',
    },
    nextStage: {
      type: Type.STRING,
      description:
        'Etapa sugerida para continuar: "perfil", "extratos", "familia" ou "revisao".',
    },
    requestStatementUpload: {
      type: Type.BOOLEAN,
      description:
        'Marque true SOMENTE quando você estiver pedindo agora ao usuário para enviar um extrato, fatura ou comprovante (ex.: primeiro pedido na etapa extratos, ou quando pedir extrato PJ / outro mês / outro banco). Marque false durante a etapa perfil inicial ou quando estiver apenas esclarecendo familiares/revisão.',
    },
    triggerSummary: {
      type: Type.BOOLEAN,
      description:
        'Marque true quando o perfil, os extratos (ou decisão de seguir sem mais extratos) e a família já foram conversados e agora é hora de apresentar o Resumo Financeiro da IA antes de criar o sistema.',
    },
    extractedProfile: {
      type: Type.OBJECT,
      description:
        'Dados de perfil extraídos do que o usuário contou até agora (mantenha valores já conhecidos se não mudaram).',
      properties: {
        familyName: {
          type: Type.STRING,
          description:
            'Nome do espaço familiar informado pelo usuário (ex.: "Família Silva", "Casa da Ana"). Vazio se ainda não informado.',
        },
        profileType: {
          type: Type.STRING,
          description:
            '"PF" se controla apenas finanças pessoais/familiares, "PF_PJ" se também controla empresa/MEI, ou "" se ainda não respondeu.',
        },
        banksMentioned: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Lista de bancos ou cartões citados pelo usuário (ex.: ["Nubank", "Itaú"]).',
        },
      },
      required: ['familyName', 'profileType', 'banksMentioned'],
    },
    extractedMembers: {
      type: Type.ARRAY,
      description:
        'Familiares confirmados ou citados pelo usuário na conversa (com nome, parentesco e e-mail Google se informado).',
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Nome do familiar (ex.: "Maria", "Lucas").',
          },
          relationship: {
            type: Type.STRING,
            description:
              'Parentesco informado (ex.: "Esposa", "Marido", "Filho", "Filha", "Mãe", "Pai", "Outro"). Vazio se não informado.',
          },
          email: {
            type: Type.STRING,
            description:
              'E-mail Google válido se informado, ou string vazia "" se o usuário citou o familiar sem informar e-mail ainda.',
          },
        },
        required: ['name', 'relationship', 'email'],
      },
    },
    resolvedHolderNames: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Nomes de titulares detectados em extratos (de pendingHolders) que o usuário acabou de esclarecer nesta mensagem (tanto se confirmou como familiar quanto se disse que não é da família).',
    },
    suggestedQuickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Até 3 botões curtos (máx. 45 caracteres cada) de resposta rápida coerentes com a pergunta feita.',
    },
  },
  required: [
    'reply',
    'nextStage',
    'requestStatementUpload',
    'triggerSummary',
    'extractedProfile',
    'extractedMembers',
    'resolvedHolderNames',
    'suggestedQuickReplies',
  ],
};

export const onboardingStatementsResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Resumo amigável em português (3 a 5 frases) do que foi lido nos extratos, destacando recorrências, perguntando sobre outro titular diferente detectado (se houver) e perguntando se quer enviar mais extratos (por exemplo PJ se faltou PJ, ou outro mês/banco).',
    },
    detectedHolders: {
      type: Type.ARRAY,
      description:
        'Titulares (pessoas físicas ou empresas) identificados no cabeçalho ou identificação dos extratos/faturas enviados.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description:
              'Nome completo ou principal do titular impresso no documento (ex.: "Maria Oliveira", "Studio Silva LTDA").',
          },
          entity: {
            type: Type.STRING,
            description: '"PF" para pessoa física ou "PJ" para empresa/CNPJ.',
          },
          isDifferentFromUser: {
            type: Type.BOOLEAN,
            description:
              'true SOMENTE se for uma pessoa física (PF) cujo nome é claramente diferente do usuário logado (PRIMARY_USER_NAME) e ainda não está em KNOWN_FAMILY_NAMES.',
          },
          sourceFile: {
            type: Type.STRING,
            description: 'Nome do arquivo onde esse titular apareceu.',
          },
        },
        required: ['name', 'entity', 'isDifferentFromUser', 'sourceFile'],
      },
    },
    coveredEntities: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Quais perfis foram cobertos neste lote de extratos: valores permitidos "PF" e/ou "PJ".',
    },
    askForMoreStatements: {
      type: Type.BOOLEAN,
      description:
        'true se fizer sentido convidar o usuário a enviar mais extratos (ex.: escolheu PF_PJ e ainda falta PJ ou PF, ou enviou apenas 1 mês/conta).',
    },
    suggestedQuickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Até 3 respostas rápidas úteis (ex.: "Quero enviar o extrato PJ", "Enviar outro mês/banco", "Já enviei todos, continuar").',
    },
    accounts: {
      type: Type.ARRAY,
      description:
        'Contas bancárias, carteiras ou cartões identificados nos extratos enviados.',
      items: {
        type: Type.OBJECT,
        properties: {
          label: {
            type: Type.STRING,
            description:
              'Nome curto da conta (ex.: "Nubank PF", "Itaú Conta Corrente", "Inter PJ").',
          },
          institution: {
            type: Type.STRING,
            description: 'Nome do banco ou instituição (ex.: "Nubank", "Itaú").',
          },
          entity: {
            type: Type.STRING,
            description: '"PF" ou "PJ".',
          },
          category: {
            type: Type.STRING,
            description:
              'Uma entre: "Conta Corrente", "Investimento", "Reserva", "Benefício / Carteira", "Outro".',
          },
          balance: {
            type: Type.NUMBER,
            description:
              'Saldo final encontrado no extrato (ou 0 se o documento não informar saldo final).',
          },
          balanceConfirmed: {
            type: Type.BOOLEAN,
            description:
              'true se o extrato trouxe explicitamente o saldo final; false se não havia saldo.',
          },
          detail: {
            type: Type.STRING,
            description:
              'Nota curta sobre a conta (ex.: "Extrato Out/2026 — saldo final encontrado").',
          },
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
      description:
        'Lançamentos reais extraídos dos extratos enviados (máximo 180 mais relevantes).',
      items: {
        type: Type.OBJECT,
        properties: {
          data: {
            type: Type.STRING,
            description: 'Data no formato DD/MM/AAAA.',
          },
          comp: {
            type: Type.STRING,
            description: 'Competência no formato "Mês/AA" (ex.: "Nov/26").',
          },
          desc: {
            type: Type.STRING,
            description: 'Descrição limpa e legível do lançamento.',
          },
          tipo: {
            type: Type.STRING,
            description:
              'Um entre: "Receita", "Despesa", "Transferência", "Aporte / Investimento", "Pagamento Fatura".',
          },
          cat: {
            type: Type.STRING,
            description:
              'Categoria financeira clara (ex.: "Moradia", "Alimentação", "Supermercado", "Transporte", "Saúde", "Educação", "Assinaturas", "Contas da Casa", "Lazer", "Salário / Renda", "Impostos / PJ", "Outros").',
          },
          val: {
            type: Type.NUMBER,
            description: 'Valor positivo em reais.',
          },
          ent: {
            type: Type.STRING,
            description: '"PF" ou "PJ".',
          },
          via: {
            type: Type.STRING,
            description: 'Nome da conta ou cartão de origem.',
          },
          obs: {
            type: Type.STRING,
            description: 'Observação curta opcional (ou string vazia).',
          },
        },
        required: ['data', 'comp', 'desc', 'tipo', 'cat', 'val', 'ent', 'via', 'obs'],
      },
    },
    detectedRecurrings: {
      type: Type.ARRAY,
      description:
        'Padrões de gastos ou receitas recorrentes detectados nos extratos (assinaturas, contas fixas, aluguel, internet, energia, salário, academia, escola, planos, etc.).',
      items: {
        type: Type.OBJECT,
        properties: {
          desc: {
            type: Type.STRING,
            description: 'Nome limpo da conta recorrente (ex.: "Internet Vivo Fibra", "Aluguel", "Netflix").',
          },
          tipo: {
            type: Type.STRING,
            description: '"Receita" ou "Despesa".',
          },
          cat: {
            type: Type.STRING,
            description: 'Categoria financeira correspondente.',
          },
          val: {
            type: Type.NUMBER,
            description: 'Valor mensal típico (média ou último valor) positivo.',
          },
          diaVencimento: {
            type: Type.STRING,
            description: 'Dia típico no formato "Dia 05", "Dia 10", etc.',
          },
          ent: {
            type: Type.STRING,
            description: '"PF" ou "PJ".',
          },
          via: {
            type: Type.STRING,
            description: 'Conta ou cartão onde costuma cair.',
          },
          confidence: {
            type: Type.STRING,
            description:
              '"alta" se apareceu em múltiplos meses ou é conta fixa clássica inequívoca; "media" se é forte candidato mensal.',
          },
          occurrencesCount: {
            type: Type.INTEGER,
            description: 'Quantas ocorrências foram observadas nos extratos.',
          },
          patternReason: {
            type: Type.STRING,
            description:
              'Explicação curta em português do motivo de ser marcada como recorrente (ex.: "Apareceu em 2 meses seguidos por volta do dia 10" ou "Assinatura mensal recorrente").',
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
      description:
        'Compras parceladas detectadas (ex.: "LOJA X 03/10" em fatura de cartão).',
      items: {
        type: Type.OBJECT,
        properties: {
          cartao: {
            type: Type.STRING,
            description: 'Nome do cartão (ex.: "Nubank Crédito").',
          },
          desc: {
            type: Type.STRING,
            description: 'Descrição limpa da compra sem o sufixo da parcela.',
          },
          atual: {
            type: Type.INTEGER,
            description: 'Número da parcela atual (ex.: 3).',
          },
          total: {
            type: Type.INTEGER,
            description: 'Total de parcelas (ex.: 10).',
          },
          valor: {
            type: Type.NUMBER,
            description: 'Valor de cada parcela em reais.',
          },
          fim: {
            type: Type.STRING,
            description: 'Previsão de término no formato "Mês/AA" (ex.: "Jun/27") ou vazio.',
          },
        },
        required: ['cartao', 'desc', 'atual', 'total', 'valor', 'fim'],
      },
    },
  },
  required: [
    'reply',
    'detectedHolders',
    'coveredEntities',
    'askForMoreStatements',
    'suggestedQuickReplies',
    'accounts',
    'transactions',
    'detectedRecurrings',
    'detectedInstallments',
  ],
};

export const onboardingSummaryResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    headline: {
      type: Type.STRING,
      description:
        'Título curto e acolhedor para o resumo final da IA (ex.: "Resumo inicial da Família Silva").',
    },
    narrative: {
      type: Type.STRING,
      description:
        'Abertura calorosa (2 a 3 frases) contextualizando o retrato financeiro montado antes de criar o sistema.',
    },
    balanceExplanation: {
      type: Type.STRING,
      description:
        'Explicação clara sobre o total em conta encontrado (citando o valor exato de totalConfirmedBalance, diferença PF/PJ se houver, e avisando se alguma conta ficou com saldo a confirmar).',
    },
    spendingExplanation: {
      type: Type.STRING,
      description:
        'Explicação clara dos gastos e entradas analisados nos extratos, destacando as maiores categorias de gasto e o equilíbrio do período.',
    },
    recurringExplanation: {
      type: Type.STRING,
      description:
        'Explicação sobre o custo fixo mensal das recorrências selecionadas e parcelamentos encontrados (se houver).',
    },
    familyExplanation: {
      type: Type.STRING,
      description:
        'Resumo de quem faz parte da família (citando parentescos informados) e quem já terá acesso com conta Google.',
    },
    highlights: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'De 2 a 3 observações práticas, curtas e úteis para o usuário começar bem no Lobby Familiar.',
    },
    closingQuestion: {
      type: Type.STRING,
      description:
        'Frase final perguntando se está tudo certo para criar o Lobby Familiar agora ou se quer enviar mais algum extrato / ajustar algo.',
    },
  },
  required: [
    'headline',
    'narrative',
    'balanceExplanation',
    'spendingExplanation',
    'recurringExplanation',
    'familyExplanation',
    'highlights',
    'closingQuestion',
  ],
};
