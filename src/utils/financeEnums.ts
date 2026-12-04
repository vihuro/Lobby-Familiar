import {
  StatusEnum,
  Transaction,
  TransactionOrigin,
} from '../types/finance';

export const ENUM_LABELS = {
  tipo: {
    RECEITA: 'Receita',
    DESPESA: 'Despesa',
    LIQUIDACAO: 'Liquidação',
  } as Record<string, string>,
  status: {
    CONFIRMADO: 'Confirmado',
    PENDENTE: 'Pendente',
    PROJETADO: 'Projetado',
  } as Record<StatusEnum, string>,
  origem: {
    EXPORTADO: 'Exportado',
    MANUAL: 'Manual',
  } as Record<TransactionOrigin, string>,
  cat: {
    ALIMENTACAO: 'Alimentação',
    HABITACAO: 'Habitação',
    TRANSPORTE: 'Transporte',
    EDUCACAO: 'Educação',
    SAUDE: 'Saúde',
    CUIDADO_BEM_ESTAR: 'Cuidado e Bem-estar',
    ASSINATURAS_SOFTWARE: 'Assinaturas / Software',
    COMPRAS_PESSOAIS: 'Compras Pessoais',
    IMPOSTOS_SERVICOS: 'Impostos / Serviços',
    JUROS_ENCARGOS: 'Juros / Encargos',
    TARIFAS_BANCARIAS: 'Tarifas Bancárias',
    CARTAO_CREDITO: 'Cartão de Crédito',
    FATURAMENTO_PJ: 'Faturamento PJ',
    SALARIO: 'Salário',
    DECIMO_TERCEIRO: '13º Salário',
    OUTRAS_RECEITAS: 'Outras Receitas',
    TRANSFERENCIA_NEUTRA: 'Transferência Neutra',
    INVESTIMENTO_ATIVO: 'Investimento / Ativo',
    OUTROS: 'Outros',
  } as Record<string, string>,
  via: {
    CONTA_C6: 'Conta C6',
    CONTA_SANTANDER: 'Conta Santander',
    CONTA_BTG: 'Conta BTG',
    CONTA_NUBANK: 'Conta Nubank',
    CONTA_ITAU: 'Conta Itaú',
    CONTA_INTER: 'Conta Inter',
    CONTA_BRADESCO: 'Conta Bradesco',
    CONTA_XP: 'Conta XP',
    CONTA_MERCADO_PAGO: 'Mercado Pago',
    CONTA_NEXT: 'Conta Next',
    CONTA_BB: 'Banco do Brasil',
    CONTA_CAIXA: 'Caixa Econômica',
    CONTA_PICPAY: 'PicPay',
    CONTA_PJ: 'Conta PJ',
    CARTAO_C6: 'Cartão C6',
    CARTAO_NUBANK: 'Cartão Nubank',
    CARTAO_SANTANDER: 'Cartão Santander',
    CARTAO_BTG: 'Cartão BTG',
    CARTAO_MERCADO_PAGO: 'Cartão Mercado Pago',
    CARTAO_NEXT: 'Cartão Next',
    SWILE_VA: 'Swile VA',
    RESERVA_INVESTIMENTO: 'Reserva / Investimentos',
  } as Record<string, string>,
};

export const CAT_COLORS: Record<string, string> = {
  // Canonical ENUMs
  CARTAO_CREDITO: '#4f46e5',
  TRANSPORTE: '#0ea5e9',
  HABITACAO: '#10b981',
  COMPRAS_PESSOAIS: '#f59e0b',
  EDUCACAO: '#8b5cf6',
  IMPOSTOS_SERVICOS: '#64748b',
  ALIMENTACAO: '#ef4444',
  SAUDE: '#ec4899',
  CUIDADO_BEM_ESTAR: '#0d9488',
  ASSINATURAS_SOFTWARE: '#a855f7',
  JUROS_ENCARGOS: '#dc2626',
  TARIFAS_BANCARIAS: '#475569',
  FATURAMENTO_PJ: '#10b981',
  SALARIO: '#059669',
  DECIMO_TERCEIRO: '#14b8a6',
  OUTRAS_RECEITAS: '#22c55e',
  TRANSFERENCIA_NEUTRA: '#94a3b8',
  INVESTIMENTO_ATIVO: '#6366f1',
  OUTROS: '#6b7280',
  // Friendly / legacy sheet names
  'Cartão de Crédito': '#4f46e5',
  Transporte: '#0ea5e9',
  Habitação: '#10b981',
  'Compras Pessoais (Débito)': '#f59e0b',
  'Compras Pessoais': '#f59e0b',
  Educação: '#8b5cf6',
  'Impostos/Serviços': '#64748b',
  'Impostos / Serviços': '#64748b',
  'Alimentação (Débito/Pix)': '#ef4444',
  Alimentação: '#ef4444',
  'Outros + Saúde + Util.': '#ec4899',
  Saúde: '#10b981',
  'Fatura Protegida (3/3)': '#6366f1',
  'Juros / Reorganização': '#dc2626',
  'Juros / Encargos': '#dc2626',
  'Assinaturas / Software': '#8b5cf6',
  'Cuidados Pessoais / Acad.': '#ec4899',
  'Cuidados Pessoais / Academia': '#ec4899',
  'Cuidado e Bem-estar': '#0d9488',
  'Outros + Tarifas + Casa': '#64748b',
  'Tarifas Bancárias': '#475569',
  Outros: '#94a3b8',
  // Cards
  CARTAO_C6: '#4f46e5',
  CARTAO_NUBANK: '#7c3aed',
  CARTAO_SANTANDER: '#dc2626',
  CARTAO_MERCADO_PAGO: '#0284c7',
  CARTAO_NEXT: '#10b981',
  'Cartão C6': '#4f46e5',
  'Cartão Nubank': '#7c3aed',
  'Cartão Santander': '#dc2626',
  'Cartão Mercado Pago': '#0284c7',
  'Cartão Next': '#10b981',
};

const FALLBACK_COLORS = [
  '#4f46e5',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ef4444',
  '#ec4899',
  '#64748b',
  '#0d9488',
  '#ea580c',
  '#6366f1',
  '#65a30d',
];

export function stripAccents(str: string | undefined | null): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normTipoEnum(val: string | undefined | null): 'RECEITA' | 'DESPESA' | 'LIQUIDACAO' {
  const s = stripAccents(val).trim().toUpperCase();
  if (s === 'RECEITA' || s.includes('RECEIT') || s.includes('ENTRAD')) return 'RECEITA';
  if (s === 'LIQUIDACAO' || s.includes('LIQUID') || s.includes('NEUTR')) return 'LIQUIDACAO';
  return 'DESPESA';
}

export function normEntEnum(val: string | undefined | null): 'PF' | 'PJ' | 'NEUTRA' {
  const s = stripAccents(val).trim().toUpperCase();
  if (s === 'PJ' || s.includes('PJ')) return 'PJ';
  if (s === 'NEUTRA' || s === 'NEUTRO' || s.includes('NEUTR')) return 'NEUTRA';
  return 'PF';
}

export function normStatusEnum(val: string | undefined | null): StatusEnum {
  const s = stripAccents(val).trim().toUpperCase();
  if (s === 'PENDENTE' || s.includes('ABERTO') || s.includes('PEND')) return 'PENDENTE';
  if (s === 'PROJETADO' || s.includes('PREV') || s.includes('PROJET')) return 'PROJETADO';
  return 'CONFIRMADO';
}

export function normOrigemEnum(val: string | undefined | null): TransactionOrigin {
  return stripAccents(val).trim().toUpperCase() === 'MANUAL'
    ? 'MANUAL'
    : 'EXPORTADO';
}

export function normCatEnum(val: string | undefined | null): string {
  const raw = stripAccents(val).trim().toUpperCase();
  const clean = raw.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (ENUM_LABELS.cat[clean]) return clean;
  if (raw.includes('ALIMENT') || raw.includes('IFOOD') || raw.includes('MERCAD')) return 'ALIMENTACAO';
  if (raw.includes('HABIT') || raw.includes('ALUGUEL') || raw.includes('CONDOM')) return 'HABITACAO';
  if (raw.includes('TRANSP') || raw.includes('UBER') || raw.includes('COMBUST')) return 'TRANSPORTE';
  if (raw.includes('EDUC') || raw.includes('ESCOLA') || raw.includes('FACUL')) return 'EDUCACAO';
  if (
    raw.includes('BEM ESTAR') ||
    raw.includes('BEM-ESTAR') ||
    raw.includes('CUIDAD') ||
    raw.includes('ACADEM') ||
    raw.includes('PILATES') ||
    raw.includes('TERAPIA')
  ) {
    return 'CUIDADO_BEM_ESTAR';
  }
  if (raw.includes('SAUD') || raw.includes('FARM')) return 'SAUDE';
  if (raw.includes('ASSIN') || raw.includes('SOFT')) return 'ASSINATURAS_SOFTWARE';
  if (raw.includes('COMPRA') || raw.includes('PESSO')) return 'COMPRAS_PESSOAIS';
  if (raw.includes('IMPOST') || raw.includes('DAS') || raw.includes('DARF') || raw.includes('SERVIC')) return 'IMPOSTOS_SERVICOS';
  if (raw.includes('JURO') || raw.includes('ENCARG') || raw.includes('REORG')) return 'JUROS_ENCARGOS';
  if (raw.includes('TARIF') || raw.includes('IOF')) return 'TARIFAS_BANCARIAS';
  if (raw.includes('CARTAO') || raw.includes('FATUR')) {
    return raw.includes('PJ') ? 'FATURAMENTO_PJ' : 'CARTAO_CREDITO';
  }
  if (raw.includes('13') || raw.includes('DECIMO')) return 'DECIMO_TERCEIRO';
  if (raw.includes('SALAR')) return 'SALARIO';
  if (raw.includes('RECEIT')) return 'OUTRAS_RECEITAS';
  if (raw.includes('TRANSF') || raw.includes('NEUTR')) return 'TRANSFERENCIA_NEUTRA';
  if (raw.includes('INVEST') || raw.includes('CDB') || raw.includes('ATIVO')) return 'INVESTIMENTO_ATIVO';
  return 'OUTROS';
}

export function normViaEnum(val: string | undefined | null): string {
  const raw = stripAccents(val).trim().toUpperCase();
  const clean = raw.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (ENUM_LABELS.via[clean]) return clean;
  if (raw.includes('SWILE')) return 'SWILE_VA';
  if (raw.includes('BTG')) {
    return raw.includes('CART') || raw.includes('CRED')
      ? 'CARTAO_BTG'
      : 'CONTA_BTG';
  }
  if (raw.includes('NUBANK') || raw.includes('NUCONTA')) {
    if (raw.includes('CART') || raw.includes('CRED')) {
      return 'CARTAO_NUBANK';
    }
    if (
      raw.includes('CONTA') ||
      raw.includes('SALDO') ||
      raw.includes('CAIXINHA') ||
      raw.includes('PIX') ||
      raw.includes('DEBIT')
    ) {
      return 'CONTA_NUBANK';
    }
    return 'CARTAO_NUBANK';
  }
  if (raw.includes('ITAU')) return 'CONTA_ITAU';
  if (raw.includes('INTER')) return 'CONTA_INTER';
  if (raw.includes('BRADESCO')) return 'CONTA_BRADESCO';
  if (/\bXP\b/.test(raw) || raw.includes('XP INVEST')) return 'CONTA_XP';
  if (raw.includes('PICPAY')) return 'CONTA_PICPAY';
  if (raw.includes('BANCO DO BRASIL') || /\bBB\b/.test(raw)) return 'CONTA_BB';
  if (raw.includes('CAIXA ECONOMICA') || raw === 'CAIXA' || raw.includes('CONTA CAIXA')) {
    return 'CONTA_CAIXA';
  }
  const hasMp = raw.includes('MERCADO PAGO') || /\bMP\b/.test(raw);
  const hasNext = /\bNEXT\b/.test(raw);
  if (hasNext && !hasMp) {
    return raw.includes('CART') || raw.includes('CRED') || raw.includes('FATUR')
      ? 'CARTAO_NEXT'
      : 'CONTA_NEXT';
  }
  if (hasMp && !hasNext) {
    return raw.includes('CART') || raw.includes('CRED') || raw.includes('FATUR')
      ? 'CARTAO_MERCADO_PAGO'
      : 'CONTA_MERCADO_PAGO';
  }
  if (hasMp && hasNext) {
    return raw.includes('CART') || raw.includes('CRED') || raw.includes('FATUR')
      ? 'CARTAO_MERCADO_PAGO'
      : 'CONTA_MERCADO_PAGO';
  }
  if (raw.includes('SANTANDER')) {
    return raw.includes('CART') || raw.includes('CRED')
      ? 'CARTAO_SANTANDER'
      : 'CONTA_SANTANDER';
  }
  if (raw.includes('PJ')) return 'CONTA_PJ';
  if (raw.includes('C6')) {
    return raw.includes('CART') || raw.includes('CRED')
      ? 'CARTAO_C6'
      : 'CONTA_C6';
  }
  if (raw.includes('RESERVA') || raw.includes('INVEST') || raw.includes('CDB')) {
    return 'RESERVA_INVESTIMENTO';
  }
  return 'CONTA_C6';
}

export function getFriendlyCatLabel(catOrEnum: string): string {
  if (!catOrEnum) return 'Outros';
  const upper = catOrEnum.trim().toUpperCase();
  if (ENUM_LABELS.cat[upper]) return ENUM_LABELS.cat[upper];
  return catOrEnum;
}

export function getFriendlyViaLabel(viaOrEnum: string): string {
  if (!viaOrEnum) return 'Conta';
  const upper = viaOrEnum.trim().toUpperCase();
  if (ENUM_LABELS.via[upper]) return ENUM_LABELS.via[upper];
  return viaOrEnum;
}

export function getFriendlyStatusLabel(status: string): string {
  const e = normStatusEnum(status);
  return ENUM_LABELS.status[e];
}

export function getCategoryColor(label: string, fallbackIndex = 0): string {
  if (CAT_COLORS[label]) return CAT_COLORS[label];
  const enumKey = normCatEnum(label);
  if (enumKey !== 'OUTROS' && CAT_COLORS[enumKey]) {
    return CAT_COLORS[enumKey];
  }
  const viaKey = normViaEnum(label);
  if (CAT_COLORS[viaKey] && stripAccents(label).toUpperCase().includes('CART')) {
    return CAT_COLORS[viaKey];
  }
  return FALLBACK_COLORS[fallbackIndex % FALLBACK_COLORS.length];
}

export function buildDbJsonExport(transactions: Transaction[]) {
  return {
    schema_version: '1.0',
    exported_at: new Date().toISOString(),
    enums: {
      tipo: ['RECEITA', 'DESPESA', 'LIQUIDACAO'],
      entidade: ['PF', 'PJ', 'NEUTRA'],
      status: ['CONFIRMADO', 'PENDENTE', 'PROJETADO'],
      origem: ['EXPORTADO', 'MANUAL'],
      categoria: Object.keys(ENUM_LABELS.cat),
      meio_pagamento: Object.keys(ENUM_LABELS.via),
    },
    records: transactions.map((x) => ({
      id: x.id,
      sheet_row: x.sheetRowNumber,
      data: x.data,
      competencia: x.comp,
      competencia_iso: x.compKey || null,
      descricao: x.desc,
      tipo_enum: normTipoEnum(x.tipo),
      categoria_enum: x.catEnum || normCatEnum(x.cat),
      valor: Number(x.val) || 0,
      entidade_enum: normEntEnum(x.ent),
      meio_pagamento_enum: x.viaEnum || normViaEnum(x.via),
      status_enum: x.statusEnum || normStatusEnum(x.status),
      origem_enum: x.origem || 'EXPORTADO',
      criado_por: x.autor || null,
      atualizado_por: x.atualizadoPor || null,
      observacoes: x.obsLimpa ?? x.obs ?? '',
    })),
  };
}
