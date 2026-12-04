export type AppModuleId = 'lobby' | 'financas';

export type AppEnvironment = 'PROD' | 'QA' | 'DEV';

export interface EnvironmentSlotConfig {
  spreadsheetId: string;
  title: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type TabId =
  | 'resumo'
  | 'mensal'
  | 'pendencias'
  | 'lancamentos'
  | 'parcelas'
  | 'recorrentes'
  | 'auditoria'
  | 'plano'
  | 'planilha';

export interface MonthlyProjection {
  id: string;
  label: string;
  rec: number;
  desp: number;
  saldoMes: number;
  adjustedSaldoMes?: number;
  crossMonthOutflowsTotal?: number;
  saldoAcumulado: number;
  status: string;
  tipo: 'Fechado' | 'Em Andamento' | 'Projeção';
}

export interface CategorySpend {
  cat: string;
  val: number;
  color: string;
  pct?: number;
  itemsCount?: number;
}

export type TransactionType = 'Receita' | 'Despesa' | 'Liquidação';
export type EntityType = 'PF' | 'PJ' | 'Neutra';
export type TransactionOrigin = 'MANUAL' | 'EXPORTADO';
export type StatusEnum = 'CONFIRMADO' | 'PENDENTE' | 'PROJETADO';

export interface Transaction {
  id: string;
  sheetRowNumber: number; // 1-based row number in Google Sheets
  tabTitle: string;
  sheetId: number;
  data: string;
  comp: string;
  compKey: string; // canonical YYYY-MM
  desc: string;
  tipo: TransactionType;
  cat: string;
  catEnum: string;
  val: number;
  ent: EntityType;
  via: string;
  viaEnum: string;
  conta?: string;
  formaPagamento?: string;
  isCartao: boolean;
  status: string;
  statusEnum: StatusEnum;
  origem: TransactionOrigin;
  recurringId?: string;
  obs: string;
  obsLimpa?: string;
  autor?: string;
  atualizadoPor?: string;
}

export interface RecurringCommitment {
  id: string;
  sheetRowNumber: number;
  desc: string;
  tipo: 'Receita' | 'Despesa';
  cat: string;
  val: number;
  diaVencimento: string;
  ent: string;
  via: string;
  status: string;
  obs: string;
}

export interface Installment {
  id: string;
  sheetRowNumber: number;
  cartao: string;
  desc: string;
  atual: number;
  total: number;
  valor: number;
  saldoDevedor: number;
  fim: string;
  status: string;
}

export interface InstallmentSchedulePoint {
  mes: string;
  val: number;
}

export type RiskLevel = 'Alto' | 'Médio' | 'Baixo';

export interface AuditItem {
  id: string;
  sheetRowNumber: number;
  tabTitle?: string;
  statusColIdx?: number;
  risco: RiskLevel;
  title: string;
  val: number;
  desc: string;
  status: string;
  done: boolean;
}

export interface PjFiscalItem {
  id: string;
  desc: string;
  val: number;
  data?: string;
  status: string;
  statusEnum: StatusEnum;
  obs?: string;
}

export interface PjFiscalSummary {
  hasData: boolean;
  pendentesTotal: number;
  pagasTotal: number;
  projetadasTotal: number;
  saldoContaPj: number | null;
  aporteNecessario: number | null;
  items: PjFiscalItem[];
  sheetNotes: string[];
}

export interface BankReconciliationCard {
  id: string;
  bankName: string;
  subtitle: string;
  lines: Array<{
    label: string;
    value: string;
    tone?: 'positive' | 'negative' | 'neutral';
  }>;
  footerLabel: string;
  footerValue: string;
  footerTone?: 'positive' | 'negative' | 'neutral';
}

export interface AccountPlanRow {
  cod: string;
  conta: string;
  tipo: string;
  ent: string;
  fiscal: string;
}

export interface SheetKpiItem {
  label: string;
  value: string;
  note?: string;
}

export type BankAccountCategory =
  | 'Conta Corrente'
  | 'Investimento'
  | 'Reserva'
  | 'Benefício / Carteira'
  | 'Outro';

export type BankBalanceSource = 'saldos_tab' | 'auditoria_tab' | 'resumo_tab';

export interface BankBalance {
  id: string;
  label: string;
  institution: string;
  entity: 'PF' | 'PJ';
  category: BankAccountCategory;
  value: number;
  detail: string;
  updatedAt?: string;
  updatedBy?: string;
  source: BankBalanceSource;
  tabTitle?: string;
  sheetId?: number;
  sheetRowNumber?: number;
  valColIdx?: number;
}

export interface SpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabData {
  title: string;
  sheetId: number;
  rows: string[][];
  unformattedRows?: Array<Array<string | number | boolean>>;
}

export interface DetectedSheetSchema {
  tabTitle: string;
  sheetId: number;
  headerRowIndex: number; // 0-based
  headers: string[];
  mappedColumns?: Record<string, string>;
  columnIndices?: Record<string, number>;
}

export interface ParsedSpreadsheetData {
  kpisFromResumo: SheetKpiItem[];
  bankBalances: BankBalance[];
  monthlyProjections: MonthlyProjection[];
  rawResumoProjections?: MonthlyProjection[];
  resumoCategories: CategorySpend[];
  transactions: Transaction[];
  installments: Installment[];
  installmentSchedule: InstallmentSchedulePoint[];
  installmentScheduleFromSheet: boolean;
  recurrings: RecurringCommitment[];
  auditItems: AuditItem[];
  pjFiscal: PjFiscalSummary;
  bankReconciliations: BankReconciliationCard[];
  accountPlan: AccountPlanRow[];
  schemas: {
    lancamentos?: DetectedSheetSchema;
    parcelas?: DetectedSheetSchema;
    recorrentes?: DetectedSheetSchema;
    auditoria?: DetectedSheetSchema;
    plano?: DetectedSheetSchema;
    saldos?: DetectedSheetSchema;
  };
}

export interface LiveSpreadsheetState {
  id: string;
  title: string;
  webViewLink: string;
  modifiedTime?: string;
  lastSyncedAt: string;
  tabs: SheetTabData[];
  parsed: ParsedSpreadsheetData;
}
