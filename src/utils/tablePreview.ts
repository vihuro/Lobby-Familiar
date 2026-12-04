import {
  BankAccountCategory,
  DetectedSheetSchema,
  EntityType,
  TransactionOrigin,
  TransactionType,
} from '../types/finance';
import {
  composeObsWithAudit,
  composeUserColumnCell,
} from './auditAuthor';
import { normalizeText } from './format';

export const SALDOS_DEFAULT_TAB_TITLE = 'Saldos';
export const SALDOS_DEFAULT_HEADERS = [
  'Conta / Banco',
  'Entidade',
  'Tipo',
  'Saldo Atual',
  'Atualizado em',
  'Atualizado por',
  'Observação',
];

function findColIndex(
  normHeaders: string[],
  keywords: string[],
  exclude: number[] = []
): number {
  for (const kw of keywords) {
    const idx = normHeaders.findIndex(
      (h, i) => !exclude.includes(i) && h === kw
    );
    if (idx >= 0) return idx;
  }
  for (const kw of keywords) {
    const idx = normHeaders.findIndex(
      (h, i) => !exclude.includes(i) && h.includes(kw)
    );
    if (idx >= 0) return idx;
  }
  return -1;
}

function buildAlignedRow(
  headers: string[] | undefined,
  fieldMap: Array<{ keywords: string[]; value: string | number }>,
  existingRawRow?: string[]
): Array<string | number> {
  if (!headers || headers.length === 0) {
    return fieldMap.map((f) => f.value);
  }
  const normHeaders = headers.map(normalizeText);
  const row: Array<string | number> = normHeaders.map((_, idx) =>
    existingRawRow && existingRawRow[idx] !== undefined
      ? existingRawRow[idx]
      : ''
  );
  const usedCols: number[] = [];

  for (const field of fieldMap) {
    const colIdx = findColIndex(normHeaders, field.keywords, usedCols);
    if (colIdx >= 0) {
      row[colIdx] = field.value;
      usedCols.push(colIdx);
    }
  }
  return row;
}

export interface NewTransactionPayload {
  data: string;
  comp: string;
  desc: string;
  tipo: TransactionType;
  cat: string;
  val: number;
  ent: EntityType;
  via: string;
  status: string;
  obs: string;
  origem?: TransactionOrigin;
  usuario?: string;
  existingAutor?: string;
  auditMode?: 'create' | 'edit';
  lockValue?: boolean;
}

export function buildTransactionRowPreview(
  schema: DetectedSheetSchema | undefined,
  tx: NewTransactionPayload,
  existingRawRow?: string[]
): { headers: string[]; values: Array<string | number> } {
  const origemVal: TransactionOrigin = tx.origem || 'MANUAL';
  const auditMode: 'create' | 'edit' =
    tx.auditMode || (existingRawRow ? 'edit' : 'create');
  const shouldLockValue = Boolean(tx.lockValue && existingRawRow);

  if (schema?.headers && schema.headers.length > 0 && schema.columnIndices) {
    const values: Array<string | number> = schema.headers.map((_, idx) =>
      existingRawRow && existingRawRow[idx] !== undefined
        ? existingRawRow[idx]
        : ''
    );
    const ci = schema.columnIndices;
    const hasDedicatedUserCol = ci.usuario !== undefined;
    if (ci.data !== undefined) values[ci.data] = tx.data;
    if (ci.comp !== undefined) values[ci.comp] = tx.comp;
    if (ci.desc !== undefined) values[ci.desc] = tx.desc;
    if (ci.tipo !== undefined) values[ci.tipo] = tx.tipo;
    if (ci.cat !== undefined) values[ci.cat] = tx.cat;
    if (ci.val !== undefined && !shouldLockValue) values[ci.val] = tx.val;
    if (ci.ent !== undefined) values[ci.ent] = tx.ent;
    if (ci.via !== undefined) values[ci.via] = tx.via;
    else if (ci.forma !== undefined) values[ci.forma] = tx.via;
    else if (ci.cartao !== undefined) values[ci.cartao] = tx.via;
    if (ci.status !== undefined) values[ci.status] = tx.status;
    if (ci.origem !== undefined) values[ci.origem] = origemVal;
    if (ci.usuario !== undefined && tx.usuario) {
      const prevUserVal =
        existingRawRow && existingRawRow[ci.usuario] !== undefined
          ? existingRawRow[ci.usuario]
          : tx.existingAutor;
      values[ci.usuario] = composeUserColumnCell(
        prevUserVal,
        tx.usuario,
        auditMode
      );
    }
    if (ci.obs !== undefined) {
      values[ci.obs] = composeObsWithAudit(tx.obs, {
        hasDedicatedUserCol,
        actorLabel: tx.usuario,
        existingAutor: tx.existingAutor,
        mode: auditMode,
      });
    }
    return { headers: schema.headers, values };
  }

  const normalizedHeaders = (schema?.headers || []).map(normalizeText);
  const hasDedicatedUserCol =
    !schema?.headers ||
    schema.headers.length === 0 ||
    findColIndex(normalizedHeaders, [
      'lancado por',
      'criado por',
      'registrado por',
      'alterado por',
      'atualizado por',
      'quem lancou',
      'usuario',
      'responsavel',
      'autor',
    ]) >= 0;

  const userColVal = tx.usuario
    ? composeUserColumnCell(tx.existingAutor, tx.usuario, auditMode)
    : '';
  const finalObs = composeObsWithAudit(tx.obs, {
    hasDedicatedUserCol,
    actorLabel: tx.usuario,
    existingAutor: tx.existingAutor,
    mode: auditMode,
  });

  const fieldMap: Array<{ keywords: string[]; value: string | number }> = [
    { keywords: ['data', 'dt', 'vencimento'], value: tx.data },
    { keywords: ['competencia', 'compet', 'mes/ano', 'mes'], value: tx.comp },
    {
      keywords: ['descricao', 'desc', 'historico', 'lancamento', 'item'],
      value: tx.desc,
    },
    { keywords: ['tipo', 'natureza', 'movimento'], value: tx.tipo },
    { keywords: ['categoria', 'categ', 'grupo'], value: tx.cat },
    ...(shouldLockValue
      ? []
      : [{ keywords: ['valor', 'total', 'quantia'], value: tx.val }]),
    { keywords: ['entidade', 'pf/pj', 'esfera'], value: tx.ent },
    {
      keywords: [
        'conta/cartao',
        'conta / cartao',
        'cartao',
        'forma de pagamento',
        'meio de pagamento',
        'forma',
        'meio',
        'conta',
        'banco',
        'via',
      ],
      value: tx.via,
    },
    { keywords: ['status', 'situacao', 'pago'], value: tx.status },
    { keywords: ['origem', 'fonte origem'], value: origemVal },
    {
      keywords: [
        'lancado por',
        'criado por',
        'registrado por',
        'alterado por',
        'atualizado por',
        'quem lancou',
        'usuario',
        'responsavel',
        'autor',
      ],
      value: userColVal,
    },
    {
      keywords: ['observacao', 'obs', 'nota', 'detalhe', 'comprovante'],
      value: finalObs,
    },
  ];

  const headers =
    schema?.headers && schema.headers.length > 0
      ? schema.headers
      : [
          'Data',
          'Competência',
          'Descrição',
          'Tipo',
          'Categoria',
          'Valor',
          'Entidade',
          'Conta/Cartão',
          'Status',
          'Origem',
          'Lançado por',
          'Observação',
        ];

  return {
    headers,
    values: buildAlignedRow(schema?.headers, fieldMap, existingRawRow),
  };
}

export function buildInstallmentRowPreview(
  schema: DetectedSheetSchema | undefined,
  inst: {
    cartao: string;
    desc: string;
    atual: number;
    total: number;
    valor: number;
    fim: string;
    status: string;
    usuario?: string;
  }
): { headers: string[]; values: Array<string | number> } {
  const saldoDevedor = Number(
    (Math.max(0, inst.total - inst.atual) * inst.valor).toFixed(2)
  );
  const fieldMap = [
    { keywords: ['cartao', 'banco', 'origem', 'meio'], value: inst.cartao },
    {
      keywords: ['descricao', 'desc', 'compra', 'estabelecimento', 'item'],
      value: inst.desc,
    },
    {
      keywords: ['parcela atual', 'parcelas', 'parcela', 'progresso'],
      value: `${inst.atual}/${inst.total}`,
    },
    { keywords: ['atual', 'paga', 'pagas'], value: inst.atual },
    { keywords: ['total parcelas', 'qtd'], value: inst.total },
    {
      keywords: ['valor parcela', 'valor mensal', 'valor', 'mensal'],
      value: inst.valor,
    },
    {
      keywords: ['saldo devedor', 'restante', 'saldo'],
      value: saldoDevedor,
    },
    {
      keywords: ['termino', 'fim', 'quitacao', 'ultima', 'final'],
      value: inst.fim,
    },
    { keywords: ['status', 'situacao'], value: inst.status },
    ...(inst.usuario
      ? [
          {
            keywords: [
              'lancado por',
              'criado por',
              'usuario',
              'responsavel',
              'autor',
            ],
            value: inst.usuario,
          },
        ]
      : []),
  ];

  const headers =
    schema?.headers && schema.headers.length > 0
      ? schema.headers
      : [
          'Cartão',
          'Descrição',
          'Parcela',
          'Valor',
          'Saldo Devedor',
          'Término',
          'Status',
          ...(inst.usuario ? ['Lançado por'] : []),
        ];

  return {
    headers,
    values: buildAlignedRow(schema?.headers, fieldMap),
  };
}

export function buildRecurringRowPreview(
  schema: DetectedSheetSchema | undefined,
  rec: {
    desc: string;
    tipo: 'Receita' | 'Despesa';
    cat: string;
    val: number;
    diaVencimento: string;
    ent: string;
    via: string;
    status: string;
    obs: string;
    usuario?: string;
    auditMode?: 'create' | 'edit';
  },
  existingRawRow?: string[]
): { headers: string[]; values: Array<string | number> } {
  const normHeaders = (schema?.headers || []).map(normalizeText);
  const hasDedicatedUserCol =
    findColIndex(normHeaders, [
      'lancado por',
      'criado por',
      'usuario',
      'responsavel',
      'autor',
    ]) >= 0;

  const finalObs = composeObsWithAudit(rec.obs, {
    hasDedicatedUserCol,
    actorLabel: rec.usuario,
    mode: rec.auditMode || 'create',
  });

  const fieldMap = [
    {
      keywords: ['descricao', 'desc', 'compromisso', 'item', 'nome'],
      value: rec.desc,
    },
    { keywords: ['tipo', 'natureza'], value: rec.tipo },
    { keywords: ['categoria', 'categ'], value: rec.cat },
    { keywords: ['valor', 'mensal'], value: rec.val },
    { keywords: ['dia', 'vencimento', 'data'], value: rec.diaVencimento },
    { keywords: ['entidade', 'pf/pj'], value: rec.ent },
    { keywords: ['conta', 'cartao', 'meio', 'forma'], value: rec.via },
    { keywords: ['status', 'ativo', 'situacao'], value: rec.status },
    ...(hasDedicatedUserCol && rec.usuario
      ? [
          {
            keywords: [
              'lancado por',
              'criado por',
              'usuario',
              'responsavel',
              'autor',
            ],
            value: rec.usuario,
          },
        ]
      : []),
    { keywords: ['obs', 'nota', 'regra'], value: finalObs },
  ];

  const headers =
    schema?.headers && schema.headers.length > 0
      ? schema.headers
      : [
          'Descrição',
          'Tipo',
          'Categoria',
          'Valor',
          'Dia',
          'Entidade',
          'Meio',
          'Status',
          'Observação',
        ];

  const aligned = buildAlignedRow(schema?.headers, fieldMap);
  if (existingRawRow && existingRawRow.length > 0) {
    const merged: Array<string | number> = [...existingRawRow];
    while (merged.length < aligned.length) merged.push('');
    aligned.forEach((cellVal, idx) => {
      if (cellVal !== '' && cellVal !== undefined) {
        merged[idx] = cellVal;
      }
    });
    return { headers, values: merged };
  }

  return {
    headers,
    values: aligned,
  };
}

export interface AccountBalancePayload {
  label: string;
  entity: 'PF' | 'PJ';
  category: BankAccountCategory;
  value: number;
  updatedAt: string;
  updatedBy?: string;
  obs?: string;
}

export function buildAccountBalanceRowPreview(
  schema: DetectedSheetSchema | undefined,
  payload: AccountBalancePayload,
  existingRawRow?: string[]
): { headers: string[]; values: Array<string | number> } {
  if (schema?.headers && schema.headers.length > 0 && schema.columnIndices) {
    const values: Array<string | number> = schema.headers.map((_, idx) =>
      existingRawRow && existingRawRow[idx] !== undefined
        ? existingRawRow[idx]
        : ''
    );
    const ci = schema.columnIndices;
    if (ci.label !== undefined) values[ci.label] = payload.label;
    if (ci.ent !== undefined) values[ci.ent] = payload.entity;
    if (ci.tipo !== undefined) values[ci.tipo] = payload.category;
    if (ci.saldo !== undefined) values[ci.saldo] = payload.value;
    if (ci.updatedAt !== undefined) values[ci.updatedAt] = payload.updatedAt;
    if (ci.updatedBy !== undefined && payload.updatedBy) {
      values[ci.updatedBy] = payload.updatedBy;
    }
    if (ci.obs !== undefined) values[ci.obs] = payload.obs || '';
    return { headers: schema.headers, values };
  }

  return {
    headers: SALDOS_DEFAULT_HEADERS,
    values: [
      payload.label,
      payload.entity,
      payload.category,
      payload.value,
      payload.updatedAt,
      payload.updatedBy || '',
      payload.obs || '',
    ],
  };
}

export function columnIndexToLetter(col: number): string {
  let letter = '';
  let temp = col;
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter;
}
