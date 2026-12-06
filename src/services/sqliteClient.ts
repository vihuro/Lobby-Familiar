import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type {
  AccountPlanRow,
  AuditItem,
  BankAccountCategory,
  BankBalance,
  BankReconciliationCard,
  CategorySpend,
  Installment,
  InstallmentSchedulePoint,
  LiveSpreadsheetState,
  MonthlyProjection,
  ParsedSpreadsheetData,
  PjFiscalItem,
  PjFiscalSummary,
  RecurringCommitment,
  SheetTabData,
  StatusEnum,
  Transaction,
  TransactionOrigin,
  TransactionType,
} from '../types/finance';
import {
  formatShortTime,
  monthKeyToFullLabel,
  normalizeText,
  toCanonicalMonthKey,
} from '../utils/format';
import {
  computeMonthLedger,
  reconcileMonthlyProjections,
} from '../utils/monthlyLedger';
import {
  isBenefitCardExpense,
  splitBankAndBenefitBalances,
} from '../utils/bankAccounts';
import {
  findDuplicateTransaction,
  normalizeBrDate,
  type DuplicateMatchResult,
} from '../utils/deduplication';
import {
  normCatEnum,
  normStatusEnum,
  normViaEnum,
} from '../utils/financeEnums';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './googleAuth';

export const SQLITE_STATE_ID = 'firestore-clean-db';

export function isSqliteState(
  state: LiveSpreadsheetState | null | undefined
): boolean {
  return state?.id === SQLITE_STATE_ID;
}

export interface SqliteStatusSummary {
  hasData: boolean;
  dbVersion: string;
  accountsCount: number;
  transactionsCount: number;
  recurringsCount: number;
  installmentsCount: number;
  categoriesCount: number;
  lastUpdatedAt: string;
  lastMigratedFrom: string;
}

export type WorkspaceProfileType = 'PF' | 'PF_PJ';
export type FamilyRole = 'admin' | 'editor' | 'viewer';
export type FamilyPlan = 'free' | 'pro' | 'enterprise';
export type FamilyStatus = 'active' | 'suspended';

export interface FamilyMemberRecord {
  id: string;
  uid?: string;
  name: string;
  email: string;
  role: FamilyRole;
  status?: 'active' | 'pending';
}

export interface WorkspaceProfile {
  workspaceId: string;
  familyId: string;
  ownerId: string;
  isOwner: boolean;
  role: FamilyRole;
  plan: FamilyPlan;
  status: FamilyStatus;
  maxMembers: number;
  memberCount: number;
  familyName: string;
  profileType: WorkspaceProfileType;
  onboardingCompleted: boolean;
  memberEmails: string[];
  familyMembers: FamilyMemberRecord[];
  ownerName?: string;
}

export interface OnboardingAccountInput {
  label: string;
  institution?: string;
  entity: 'PF' | 'PJ';
  category: BankAccountCategory;
  balance: number;
  detail?: string;
}

export interface OnboardingTransactionInput {
  data: string;
  comp?: string;
  desc: string;
  tipo: Transaction['tipo'];
  cat: string;
  val: number;
  ent: Transaction['ent'];
  via: string;
  status?: string;
  obs?: string;
}

export interface OnboardingRecurringInput {
  desc: string;
  tipo: 'Receita' | 'Despesa';
  cat: string;
  val: number;
  diaVencimento: string;
  ent: 'PF' | 'PJ';
  via: string;
  obs?: string;
}

export interface OnboardingInstallmentInput {
  cartao: string;
  desc: string;
  atual: number;
  total: number;
  valor: number;
  fim?: string;
}

export interface CompleteOnboardingPayload {
  familyName: string;
  profileType: WorkspaceProfileType;
  accounts: OnboardingAccountInput[];
  transactions: OnboardingTransactionInput[];
  recurrings: OnboardingRecurringInput[];
  installments: OnboardingInstallmentInput[];
  familyMembers: Array<{ name: string; email: string }>;
}

interface SqliteAccountWire {
  id: string;
  label: string;
  institution: string;
  entity: 'PF' | 'PJ';
  category: BankBalance['category'];
  value: number;
  opening_balance: number;
  balance_mode: 'manual' | 'computed';
  detail: string;
  updated_at: string;
  updated_by: string;
}

interface SqliteTransactionWire {
  id: string;
  data: string;
  cash_date_iso: string;
  comp: string;
  comp_key: string;
  desc: string;
  tipo: Transaction['tipo'];
  movement_kind: string;
  transfer_group_id: string | null;
  account_id: string | null;
  counterparty_account_id: string | null;
  cat: string;
  cat_enum: string;
  val: number;
  ent: Transaction['ent'];
  via: string;
  via_enum: string;
  conta: string;
  forma_pagamento: string;
  is_cartao: number;
  status: string;
  status_enum: Transaction['statusEnum'];
  origem: Transaction['origem'];
  recurring_id: string | null;
  installment_id: string | null;
  obs: string;
  obs_limpa: string;
  autor: string;
  atualizado_por: string;
}

interface SqliteRecurringWire {
  id: string;
  desc: string;
  tipo: 'Receita' | 'Despesa';
  cat: string;
  val: number;
  dia_vencimento: string;
  ent: string;
  via: string;
  status: string;
  obs: string;
}

interface SqliteInstallmentWire {
  id: string;
  cartao: string;
  desc: string;
  atual: number;
  total: number;
  valor: number;
  saldo_devedor: number;
  fim: string;
  status: string;
}

interface SqliteCategoryWire {
  id: string;
  cod: string;
  conta: string;
  tipo: string;
  ent: string;
  fiscal: string;
}

interface SqliteAuditWire {
  id: string;
  risco: AuditItem['risco'];
  title: string;
  val: number;
  desc: string;
  status: string;
  done: number;
}

export interface SqliteStateSnapshot {
  meta: Record<string, string>;
  accounts: SqliteAccountWire[];
  transactions: SqliteTransactionWire[];
  recurrings: SqliteRecurringWire[];
  installments: SqliteInstallmentWire[];
  categories: SqliteCategoryWire[];
  auditNotes: SqliteAuditWire[];
}

const CAT_COLORS = [
  '#4F46E5',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
  '#F97316',
  '#64748B',
];

const MONTH_PT_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

const DEFAULT_CATEGORIES: Array<{
  id: string;
  cod: string;
  conta: string;
  tipo: string;
  ent: string;
  fiscal: string;
}> = [
  { id: 'cat_rec_salario', cod: '1.01', conta: 'Salário', tipo: 'Receita', ent: 'PF', fiscal: 'Rendimento tributável PF' },
  { id: 'cat_rec_pj', cod: '1.02', conta: 'Faturamento PJ', tipo: 'Receita', ent: 'PJ', fiscal: 'Receita operacional PJ' },
  { id: 'cat_rec_outras', cod: '1.03', conta: 'Outras Receitas', tipo: 'Receita', ent: 'PF', fiscal: 'Outras entradas' },
  { id: 'cat_desp_habitacao', cod: '2.01', conta: 'Habitação', tipo: 'Despesa', ent: 'PF', fiscal: 'Custo fixo da casa' },
  { id: 'cat_desp_alimentacao', cod: '2.02', conta: 'Alimentação', tipo: 'Despesa', ent: 'PF', fiscal: 'Supermercado e refeições' },
  { id: 'cat_desp_transporte', cod: '2.03', conta: 'Transporte', tipo: 'Despesa', ent: 'PF', fiscal: 'Mobilidade e combustível' },
  { id: 'cat_desp_saude', cod: '2.04', conta: 'Saúde', tipo: 'Despesa', ent: 'PF', fiscal: 'Plano de saúde e farmácia' },
  { id: 'cat_desp_educacao', cod: '2.05', conta: 'Educação', tipo: 'Despesa', ent: 'PF', fiscal: 'Cursos e escola' },
  { id: 'cat_desp_bem_estar', cod: '2.06', conta: 'Cuidado e Bem-estar', tipo: 'Despesa', ent: 'PF', fiscal: 'Academia e cuidados pessoais' },
  { id: 'cat_desp_assinaturas', cod: '2.07', conta: 'Assinaturas / Software', tipo: 'Despesa', ent: 'PF', fiscal: 'Serviços recorrentes' },
  { id: 'cat_desp_compras', cod: '2.08', conta: 'Compras Pessoais', tipo: 'Despesa', ent: 'PF', fiscal: 'Compras diversas' },
  { id: 'cat_desp_cartao', cod: '2.09', conta: 'Cartão de Crédito', tipo: 'Despesa', ent: 'PF', fiscal: 'Faturas e compras no crédito' },
  { id: 'cat_desp_impostos', cod: '2.10', conta: 'Impostos / Serviços', tipo: 'Despesa', ent: 'PJ', fiscal: 'Obrigações fiscais e contabilidade' },
  { id: 'cat_desp_tarifas', cod: '2.11', conta: 'Tarifas Bancárias', tipo: 'Despesa', ent: 'PF', fiscal: 'Tarifas e encargos' },
  { id: 'cat_desp_outros', cod: '2.99', conta: 'Outros', tipo: 'Despesa', ent: 'PF', fiscal: 'Despesas eventuais' },
  { id: 'cat_liq_transf', cod: '3.01', conta: 'Transferência Neutra', tipo: 'Liquidação', ent: 'Neutra', fiscal: 'Movimentação entre contas próprias' },
  { id: 'cat_liq_invest', cod: '3.02', conta: 'Investimento / Ativo', tipo: 'Liquidação', ent: 'Neutra', fiscal: 'Aporte em reserva ou investimento' },
];

const VALID_ACCOUNT_CATEGORIES: BankAccountCategory[] = [
  'Conta Corrente',
  'Investimento',
  'Reserva',
  'Benefício / Carteira',
  'Outro',
];

const VALID_MOVEMENT_KINDS = [
  'income',
  'expense',
  'transfer',
  'investment',
  'card_invoice',
] as const;

type MovementKind = (typeof VALID_MOVEMENT_KINDS)[number];

const FINANCE_LEDGER_ID = 'default';

export const DEFAULT_INVITE_TTL_DAYS = 7;

export const PLAN_MAX_MEMBERS: Record<FamilyPlan, number> = {
  free: 5,
  pro: 15,
  enterprise: 50,
};

/** Limite padrão do plano free (limite efetivo sempre vem dos dados do documento `families/{familyId}`). */
export const MAX_FAMILY_SIZE = PLAN_MAX_MEMBERS.free;

interface ActiveWorkspaceContext {
  callerUid: string;
  callerEmail: string;
  workspaceId: string;
  familyId: string;
  ownerId: string;
  isOwner: boolean;
  role: FamilyRole;
  plan: FamilyPlan;
  status: FamilyStatus;
  maxMembers: number;
  memberCount: number;
  familyName: string;
  profileType: WorkspaceProfileType;
  onboardingCompleted: boolean;
  memberEmails: string[];
  familyMembers: FamilyMemberRecord[];
  ownerName?: string;
}

let activeWorkspaceCache: ActiveWorkspaceContext | null = null;

export function resetWorkspaceSessionCache(): void {
  activeWorkspaceCache = null;
}

function familyDocRef(familyId: string) {
  return doc(db, 'families', familyId);
}

function membersColRef(familyId: string) {
  return collection(db, 'families', familyId, 'members');
}

function memberDocRef(familyId: string, memberUid: string) {
  return doc(db, 'families', familyId, 'members', memberUid);
}

function invitesColRef(familyId: string) {
  return collection(db, 'families', familyId, 'invites');
}

function inviteDocRef(familyId: string, inviteId: string) {
  return doc(db, 'families', familyId, 'invites', inviteId);
}

function financeColRef(familyId: string, subcollection: string) {
  return collection(db, 'families', familyId, 'finance', FINANCE_LEDGER_ID, subcollection);
}

function financeDocRef(familyId: string, subcollection: string, docId: string) {
  return doc(db, 'families', familyId, 'finance', FINANCE_LEDGER_ID, subcollection, docId);
}

function financePath(familyId: string, subcollection: string, docId?: string): string {
  return docId
    ? `families/${familyId}/finance/${FINANCE_LEDGER_ID}/${subcollection}/${docId}`
    : `families/${familyId}/finance/${FINANCE_LEDGER_ID}/${subcollection}`;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Usuário não autenticado. Faça login com sua conta Google.');
  }
  return uid;
}

function getCallerEmailLower(): string {
  return (auth.currentUser?.email || '').trim().toLowerCase();
}

function assertCanWriteFinance(ctx: ActiveWorkspaceContext): void {
  if (ctx.status !== 'active') {
    throw new Error('Esta família está temporariamente suspensa para alterações.');
  }
  if (ctx.role === 'viewer') {
    throw new Error('Seu perfil nesta família é somente leitura (viewer).');
  }
}

function normalizeFamilyRole(raw: unknown, fallback: FamilyRole = 'editor'): FamilyRole {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'admin' || s === 'editor' || s === 'viewer') return s;
  return fallback;
}

function normalizeFamilyPlan(raw: unknown): FamilyPlan {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'pro' || s === 'enterprise') return s;
  return 'free';
}

function normalizeFamilyStatus(raw: unknown): FamilyStatus {
  return String(raw ?? '').trim().toLowerCase() === 'suspended' ? 'suspended' : 'active';
}

function resolveMaxMembers(plan: FamilyPlan, storedMaxMembers: unknown): number {
  const n = Math.trunc(Number(storedMaxMembers));
  if (Number.isFinite(n) && n >= 1 && n <= 50) return n;
  return PLAN_MAX_MEMBERS[plan];
}

function buildInviteExpirationTimestamp(ttlDays = DEFAULT_INVITE_TTL_DAYS): Timestamp {
  return Timestamp.fromDate(new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000));
}

function isTimestampInFuture(raw: unknown): boolean {
  if (!raw) return false;
  if (raw instanceof Timestamp) {
    return raw.toMillis() > Date.now();
  }
  if (typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis() > Date.now();
  }
  return false;
}

function normalizeEmailList(emails: unknown[], maxItems = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of emails) {
    const email = String(raw ?? '').trim().toLowerCase();
    if (!email || email.length < 3 || email.length > 120 || !email.includes('@')) {
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeProfileType(raw: unknown): WorkspaceProfileType {
  return String(raw ?? '').trim().toUpperCase() === 'PF_PJ' ? 'PF_PJ' : 'PF';
}

function clampStr(val: unknown, maxLen: number): string {
  const s = String(val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampNonEmpty(val: unknown, maxLen: number, fallback: string): string {
  const s = clampStr(val, maxLen);
  return s.length > 0 ? s : fallback.slice(0, maxLen);
}

function sanitizeDocId(raw: unknown, prefix: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 100);
  if (cleaned.length >= 1) return cleaned;
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_\-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.slice(0, 120);
}

function safeNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

function safeNonNegativeNumber(val: unknown, fallback = 0): number {
  return Math.max(0, safeNumber(val, fallback));
}

function safeInt(val: unknown, min = 0, fallback = 0): number {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? Math.max(min, n) : Math.max(min, fallback);
}

function dateBrToIso(raw?: string): string {
  const br = normalizeBrDate(raw);
  if (!br) return '';
  const [dd, mm, yyyy] = br.split('/');
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeTipo(raw: unknown): TransactionType {
  const n = normalizeText(String(raw ?? ''));
  if (n.includes('receit') || n.includes('entrad')) return 'Receita';
  if (n.includes('liquid')) return 'Liquidação';
  return 'Despesa';
}

function normalizeEnt(raw: unknown): 'PF' | 'PJ' | 'Neutra' {
  const n = normalizeText(String(raw ?? ''));
  if (n === 'pj' || n.includes('pj')) return 'PJ';
  if (n.includes('neutr')) return 'Neutra';
  return 'PF';
}

function normalizeAccountEntity(raw: unknown): 'PF' | 'PJ' {
  const n = normalizeText(String(raw ?? ''));
  return n === 'pj' || n.includes('pj') ? 'PJ' : 'PF';
}

function normalizeAccountCategory(raw: unknown): BankAccountCategory {
  const s = String(raw ?? '').trim();
  if ((VALID_ACCOUNT_CATEGORIES as string[]).includes(s)) {
    return s as BankAccountCategory;
  }
  const n = normalizeText(s);
  if (n.includes('invest')) return 'Investimento';
  if (n.includes('reserv') || n.includes('poup')) return 'Reserva';
  if (n.includes('benef') || n.includes('carteira') || n.includes('vale')) {
    return 'Benefício / Carteira';
  }
  if (n.includes('corrent') || n.includes('conta')) return 'Conta Corrente';
  return 'Outro';
}

function normalizeMovementKind(
  raw: unknown,
  tipo: TransactionType,
  cat: string,
  desc: string
): MovementKind {
  const s = String(raw ?? '').trim();
  if ((VALID_MOVEMENT_KINDS as readonly string[]).includes(s)) {
    return s as MovementKind;
  }
  if (tipo === 'Receita') return 'income';
  if (tipo === 'Liquidação') {
    const text = normalizeText(`${cat} ${desc}`);
    if (text.includes('fatura') || text.includes('cartao')) return 'card_invoice';
    if (text.includes('invest') || text.includes('cdb') || text.includes('reserva')) {
      return 'investment';
    }
    return 'transfer';
  }
  return 'expense';
}

function normalizeOrigem(raw: unknown): TransactionOrigin {
  const n = normalizeText(String(raw ?? ''));
  return n === 'exportado' ? 'EXPORTADO' : 'MANUAL';
}

function normalizeRisco(raw: unknown): AuditItem['risco'] {
  const n = normalizeText(String(raw ?? ''));
  if (n.includes('alto')) return 'Alto';
  if (n.includes('baix')) return 'Baixo';
  return 'Médio';
}

function inferIsCartao(via: string, formaPagamento: string, explicit?: unknown): boolean {
  if (typeof explicit === 'boolean') return explicit;
  if (explicit === 1 || explicit === '1') return true;
  if (explicit === 0 || explicit === '0') return false;
  const n = normalizeText(`${via} ${formaPagamento}`);
  return n.includes('cartao') || n.includes('credito');
}

function currentMonthLabel(): string {
  const now = new Date();
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return monthKeyToFullLabel(key);
}

function monthKeyToLabel(key: string): string {
  return monthKeyToFullLabel(key);
}

function currentActorLabel(): string {
  const u = auth.currentUser;
  return clampStr(u?.displayName || u?.email || 'Usuário', 120);
}

function formatNowBr(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

async function listFamilyMembersForAdmin(
  familyId: string
): Promise<FamilyMemberRecord[]> {
  const path = `families/${familyId}/members`;
  try {
    const q = query(membersColRef(familyId), where('familyId', '==', familyId));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: String(data.uid || d.id),
          name: clampNonEmpty(data.name, 100, 'Familiar'),
          email: String(data.email || '').trim().toLowerCase(),
          role: normalizeFamilyRole(data.role, 'viewer'),
          status: 'active' as const,
        };
      })
      .filter((m) => Boolean(m.email))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function listFamilyInvitesForAdmin(
  familyId: string
): Promise<Array<FamilyMemberRecord & { acceptedAt: unknown; expiresAt: unknown }>> {
  const path = `families/${familyId}/invites`;
  try {
    const q = query(invitesColRef(familyId), where('familyId', '==', familyId));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: clampNonEmpty(data.memberName, 100, 'Familiar'),
          email: String(data.email || '').trim().toLowerCase(),
          role: normalizeFamilyRole(data.role, 'editor'),
          status: 'pending' as const,
          acceptedAt: data.acceptedAt ?? null,
          expiresAt: data.expiresAt ?? null,
        };
      })
      .filter((m) => Boolean(m.email))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function loadFamilyDirectoryForAdmin(
  familyId: string,
  ownerId: string,
  callerEmail: string
): Promise<{ memberEmails: string[]; familyMembers: FamilyMemberRecord[] }> {
  const [members, invites] = await Promise.all([
    listFamilyMembersForAdmin(familyId),
    listFamilyInvitesForAdmin(familyId),
  ]);

  const activeEmails = new Set(members.map((m) => m.email));
  const pendingInvites = invites.filter(
    (inv) => inv.acceptedAt == null && !activeEmails.has(inv.email)
  );

  const nonOwnerMembers = members.filter((m) => m.uid !== ownerId);
  const combined: FamilyMemberRecord[] = [
    ...nonOwnerMembers,
    ...pendingInvites.map((inv) => ({
      id: inv.id,
      name: inv.name,
      email: inv.email,
      role: inv.role,
      status: 'pending' as const,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const memberEmails = normalizeEmailList([
    ...(callerEmail ? [callerEmail] : []),
    ...members.map((m) => m.email),
    ...pendingInvites.map((inv) => inv.email),
  ]);

  return { memberEmails, familyMembers: combined };
}

async function bootstrapOwnFamilyAtomically(
  callerUid: string,
  callerEmail: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(familyDocRef(callerUid), {
    ownerId: callerUid,
    familyName: '',
    profileType: 'PF',
    onboardingCompleted: false,
    plan: 'free',
    status: 'active',
    maxMembers: PLAN_MAX_MEMBERS.free,
    memberCount: 1,
    lastRemovedMemberUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(memberDocRef(callerUid, callerUid), {
    uid: callerUid,
    familyId: callerUid,
    email: callerEmail,
    name: clampNonEmpty(currentActorLabel(), 100, 'Usuário'),
    role: 'admin',
    inviteId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

async function buildFamilyContextFromDoc(
  callerUid: string,
  callerEmail: string,
  familyId: string,
  famData: Record<string, unknown>,
  role: FamilyRole,
  ownerName?: string
): Promise<ActiveWorkspaceContext> {
  const ownerId = String(famData.ownerId || familyId);
  const isOwner = ownerId === callerUid;
  const plan = normalizeFamilyPlan(famData.plan);
  const status = normalizeFamilyStatus(famData.status);
  const maxMembers = resolveMaxMembers(plan, famData.maxMembers);
  const memberCount = safeInt(famData.memberCount, 1, 1);
  const familyName = clampStr(famData.familyName, 100);
  const profileType = normalizeProfileType(famData.profileType);
  const onboardingCompleted = Boolean(famData.onboardingCompleted);

  let memberEmails = callerEmail ? [callerEmail] : [];
  let familyMembers: FamilyMemberRecord[] = [];
  if (role === 'admin') {
    const dir = await loadFamilyDirectoryForAdmin(familyId, ownerId, callerEmail);
    memberEmails = dir.memberEmails;
    familyMembers = dir.familyMembers;
  }

  return {
    callerUid,
    callerEmail,
    workspaceId: familyId,
    familyId,
    ownerId,
    isOwner,
    role,
    plan,
    status,
    maxMembers,
    memberCount,
    familyName,
    profileType,
    onboardingCompleted,
    memberEmails,
    familyMembers,
    ownerName,
  };
}

async function resolveWorkspaceContext(
  forceRefresh = false
): Promise<ActiveWorkspaceContext> {
  const callerUid = requireUid();
  const callerEmail = getCallerEmailLower();

  if (
    !forceRefresh &&
    activeWorkspaceCache &&
    activeWorkspaceCache.callerUid === callerUid
  ) {
    return activeWorkspaceCache;
  }

  const ownFamilyPath = `families/${callerUid}`;

  try {
    const ownSnap = await getDoc(familyDocRef(callerUid));
    const ownData = ownSnap.exists()
      ? (ownSnap.data() as Record<string, unknown>)
      : null;
    const ownCompleted = ownData ? Boolean(ownData.onboardingCompleted) : false;

    // 1. If caller has not completed their own family onboarding, check existing shared memberships first
    if (!ownCompleted) {
      try {
        const membershipsSnap = await getDocs(
          query(collectionGroup(db, 'members'), where('uid', '==', callerUid))
        );
        for (const memDoc of membershipsSnap.docs) {
          const memData = memDoc.data() as Record<string, unknown>;
          const targetFamilyId = String(memData.familyId || '').trim();
          if (!targetFamilyId || targetFamilyId === callerUid) continue;
          try {
            const famSnap = await getDoc(familyDocRef(targetFamilyId));
            if (famSnap.exists()) {
              const famData = famSnap.data() as Record<string, unknown>;
              const role = normalizeFamilyRole(memData.role, 'viewer');
              const ctx = await buildFamilyContextFromDoc(
                callerUid,
                callerEmail,
                targetFamilyId,
                famData,
                role
              );
              activeWorkspaceCache = ctx;
              return ctx;
            }
          } catch {
            // Ignore families that are no longer readable
          }
        }
      } catch {
        // Ignore if collectionGroup index is unavailable; continue to invite check / own family
      }

      // 2. Check pending unexpired invites addressed to caller's verified email and accept atomically
      if (callerEmail) {
        try {
          const inviteSnap = await getDocs(
            query(collectionGroup(db, 'invites'), where('email', '==', callerEmail))
          );
          for (const invDoc of inviteSnap.docs) {
            const inv = invDoc.data() as Record<string, unknown>;
            const targetFamilyId = String(inv.familyId || '').trim();
            if (!targetFamilyId || targetFamilyId === callerUid) continue;
            if (inv.acceptedAt != null) continue;
            if (!isTimestampInFuture(inv.expiresAt)) continue;
            const inviteRole = normalizeFamilyRole(inv.role, 'editor');
            try {
              const batch = writeBatch(db);
              batch.set(memberDocRef(targetFamilyId, callerUid), {
                uid: callerUid,
                familyId: targetFamilyId,
                email: callerEmail,
                name: clampNonEmpty(inv.memberName || currentActorLabel(), 100, 'Familiar'),
                role: inviteRole,
                inviteId: invDoc.id,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              batch.update(inviteDocRef(targetFamilyId, invDoc.id), {
                acceptedAt: serverTimestamp(),
                acceptedBy: callerUid,
                updatedAt: serverTimestamp(),
              });
              batch.update(familyDocRef(targetFamilyId), {
                memberCount: increment(1),
                updatedAt: serverTimestamp(),
              });
              await batch.commit();

              const famSnap = await getDoc(familyDocRef(targetFamilyId));
              if (famSnap.exists()) {
                const ctx = await buildFamilyContextFromDoc(
                  callerUid,
                  callerEmail,
                  targetFamilyId,
                  famSnap.data() as Record<string, unknown>,
                  inviteRole,
                  clampStr(inv.ownerName, 100) || undefined
                );
                activeWorkspaceCache = ctx;
                return ctx;
              }
            } catch {
              // Ignore expired, full-capacity, or revoked invite
            }
          }
        } catch {
          // Ignore invite lookup errors when no invites exist
        }
      }
    }

    // 3. Ensure caller's own family exists (atomic batch creating family + owner admin member)
    if (!ownSnap.exists()) {
      await bootstrapOwnFamilyAtomically(callerUid, callerEmail);
      const createdSnap = await getDoc(familyDocRef(callerUid));
      const createdData = createdSnap.exists()
        ? (createdSnap.data() as Record<string, unknown>)
        : {
            ownerId: callerUid,
            familyName: '',
            profileType: 'PF',
            onboardingCompleted: false,
            plan: 'free',
            status: 'active',
            maxMembers: PLAN_MAX_MEMBERS.free,
            memberCount: 1,
          };
      const ctx = await buildFamilyContextFromDoc(
        callerUid,
        callerEmail,
        callerUid,
        createdData,
        'admin'
      );
      activeWorkspaceCache = ctx;
      return ctx;
    }

    const ownMemberSnap = await getDoc(memberDocRef(callerUid, callerUid));
    const ownRole: FamilyRole = ownMemberSnap.exists()
      ? normalizeFamilyRole((ownMemberSnap.data() as Record<string, unknown>).role, 'admin')
      : 'admin';

    const ctx = await buildFamilyContextFromDoc(
      callerUid,
      callerEmail,
      callerUid,
      ownData || {},
      ownRole
    );
    activeWorkspaceCache = ctx;
    return ctx;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, ownFamilyPath);
  }
}

export async function fetchWorkspaceProfile(
  forceRefresh = false
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(forceRefresh);
  return {
    workspaceId: ctx.workspaceId,
    familyId: ctx.familyId,
    ownerId: ctx.ownerId,
    isOwner: ctx.isOwner,
    role: ctx.role,
    plan: ctx.plan,
    status: ctx.status,
    maxMembers: ctx.maxMembers,
    memberCount: ctx.memberCount,
    familyName: ctx.familyName,
    profileType: ctx.profileType,
    onboardingCompleted: ctx.onboardingCompleted,
    memberEmails: [...ctx.memberEmails],
    familyMembers: [...ctx.familyMembers],
    ownerName: ctx.ownerName,
  };
}

async function touchLastUpdated(ctx: ActiveWorkspaceContext): Promise<void> {
  if (ctx.role === 'viewer') return;
  const familyId = ctx.familyId;
  const metaPath = financePath(familyId, 'meta', 'last_updated_at');
  const ref = financeDocRef(familyId, 'meta', 'last_updated_at');
  try {
    const existing = await getDoc(ref);
    const nowIso = new Date().toISOString();
    if (existing.exists()) {
      await updateDoc(ref, {
        key: 'last_updated_at',
        value: nowIso,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        familyId,
        key: 'last_updated_at',
        value: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, metaPath);
  }
}

async function seedDefaultCategoriesIfEmpty(
  ctx: ActiveWorkspaceContext,
  metaMap: Record<string, string>,
  existingCategoriesCount: number
): Promise<boolean> {
  if (
    ctx.role === 'viewer' ||
    ctx.status !== 'active' ||
    existingCategoriesCount > 0 ||
    metaMap.initialized === 'true'
  ) {
    return false;
  }
  const familyId = ctx.familyId;
  const batchPath = financePath(familyId, 'categories');
  try {
    const batch = writeBatch(db);
    for (const cat of DEFAULT_CATEGORIES) {
      const catRef = financeDocRef(familyId, 'categories', cat.id);
      batch.set(catRef, {
        familyId,
        cod: cat.cod,
        conta: cat.conta,
        tipo: cat.tipo,
        ent: cat.ent,
        fiscal: cat.fiscal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const initRef = financeDocRef(familyId, 'meta', 'initialized');
    batch.set(initRef, {
      familyId,
      key: 'initialized',
      value: 'true',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const verRef = financeDocRef(familyId, 'meta', 'schema_version');
    batch.set(verRef, {
      familyId,
      key: 'schema_version',
      value: 'firestore-v3-families',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const updatedRef = financeDocRef(familyId, 'meta', 'last_updated_at');
    batch.set(updatedRef, {
      familyId,
      key: 'last_updated_at',
      value: new Date().toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, batchPath);
  }
}

async function listFamilyFinanceCollection<T = Record<string, unknown>>(
  ctx: ActiveWorkspaceContext,
  subcollection: string
): Promise<Array<{ id: string; data: T }>> {
  const familyId = ctx.familyId;
  const path = financePath(familyId, subcollection);
  try {
    const colRef = financeColRef(familyId, subcollection);
    const q = query(colRef, where('familyId', '==', familyId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, data: d.data() as T }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function commitBatchedOps(
  ops: Array<(batch: WriteBatch) => void>,
  pathForError: string
): Promise<void> {
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const fn of slice) {
        fn(batch);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, pathForError);
  }
}

function buildTransactionDocFields(
  familyId: string,
  payload: Record<string, unknown>,
  fallbackActor?: string
) {
  const dataBr =
    normalizeBrDate(String(payload.data ?? '')) || clampStr(payload.data, 24);
  const cashDateIso =
    clampStr(payload.cashDateIso || payload.cash_date_iso, 16) ||
    dateBrToIso(dataBr);
  const compKey =
    clampStr(payload.compKey || payload.comp_key, 16) ||
    toCanonicalMonthKey(String(payload.comp || dataBr || currentMonthLabel()));
  const comp =
    clampStr(payload.comp, 32) ||
    (compKey ? monthKeyToLabel(compKey) : currentMonthLabel());
  const desc = clampNonEmpty(payload.desc, 180, 'Lançamento');
  const tipo = normalizeTipo(payload.tipo);
  const cat = clampStr(payload.cat || 'Outros', 80) || 'Outros';
  const catEnum = clampStr(payload.catEnum || payload.cat_enum || normCatEnum(cat), 80);
  const val = safeNonNegativeNumber(payload.val, 0);
  const ent = normalizeEnt(payload.ent);
  const via = clampStr(payload.via || 'Conta', 80) || 'Conta';
  const viaEnum = clampStr(payload.viaEnum || payload.via_enum || normViaEnum(via), 80);
  const conta = clampStr(payload.conta || via, 80);
  const formaPagamento = clampStr(payload.formaPagamento || payload.forma_pagamento || '', 60);
  const isCartao = inferIsCartao(
    via,
    formaPagamento,
    payload.isCartao ?? payload.is_cartao
  );
  const statusEnum: StatusEnum = normStatusEnum(
    String(payload.statusEnum || payload.status_enum || payload.status || 'CONFIRMADO')
  );
  const status =
    clampStr(payload.status, 32) ||
    (statusEnum === 'PENDENTE'
      ? 'Pendente'
      : statusEnum === 'PROJETADO'
        ? 'Projetado'
        : 'Confirmado');
  const origem = normalizeOrigem(payload.origem);
  const obs = clampStr(payload.obs, 500);
  const obsLimpa = clampStr(payload.obsLimpa || payload.obs_limpa || obs, 500);
  const actor = clampStr(
    payload.actor || payload.atualizadoPor || payload.atualizado_por || fallbackActor || currentActorLabel(),
    120
  );
  const autor = clampStr(payload.autor || actor, 120);

  return {
    familyId,
    data: dataBr,
    cashDateIso,
    comp,
    compKey,
    desc,
    tipo,
    movementKind: normalizeMovementKind(
      payload.movementKind || payload.movement_kind,
      tipo,
      cat,
      desc
    ),
    transferGroupId: clampStr(payload.transferGroupId || payload.transfer_group_id, 80),
    accountId: clampStr(payload.accountId || payload.account_id, 80),
    counterpartyAccountId: clampStr(
      payload.counterpartyAccountId || payload.counterparty_account_id,
      80
    ),
    cat,
    catEnum,
    val,
    ent,
    via,
    viaEnum,
    conta,
    formaPagamento,
    isCartao,
    status,
    statusEnum,
    origem,
    recurringId: clampStr(payload.recurringId || payload.recurring_id, 80),
    installmentId: clampStr(payload.installmentId || payload.installment_id, 80),
    obs,
    obsLimpa,
    autor,
    atualizadoPor: actor,
  };
}

function buildAccountDocFields(
  familyId: string,
  payload: Record<string, unknown>,
  fallbackActor?: string
) {
  const label = clampNonEmpty(payload.label, 100, 'Conta');
  const institution = clampStr(payload.institution || label, 100);
  const entity = normalizeAccountEntity(payload.entity);
  const category = normalizeAccountCategory(payload.category);
  const value = safeNumber(payload.value, 0);
  const openingBalance = safeNumber(
    payload.openingBalance ?? payload.opening_balance ?? value,
    value
  );
  const balanceMode =
    String(payload.balanceMode || payload.balance_mode) === 'computed'
      ? ('computed' as const)
      : ('manual' as const);
  const detail = clampStr(payload.detail, 300);
  const updatedAtText = clampStr(
    payload.updatedAtText || payload.updatedAt || payload.updated_at || formatNowBr(),
    64
  );
  const updatedBy = clampStr(
    payload.updatedBy || payload.updated_by || payload.actor || fallbackActor || currentActorLabel(),
    120
  );

  return {
    familyId,
    label,
    institution,
    entity,
    category,
    value,
    openingBalance,
    balanceMode,
    detail,
    updatedAtText,
    updatedBy,
  };
}

function buildRecurringDocFields(
  familyId: string,
  payload: Record<string, unknown>,
  fallbackActor?: string
) {
  const tipoRaw = normalizeText(String(payload.tipo ?? ''));
  const tipo: 'Receita' | 'Despesa' =
    tipoRaw.includes('receit') || tipoRaw.includes('entrad')
      ? 'Receita'
      : 'Despesa';
  return {
    familyId,
    desc: clampNonEmpty(payload.desc, 160, 'Recorrência'),
    tipo,
    cat: clampStr(payload.cat || 'Outros', 80) || 'Outros',
    val: safeNonNegativeNumber(payload.val, 0),
    diaVencimento: clampStr(payload.diaVencimento || payload.dia_vencimento, 20),
    ent: clampStr(payload.ent || 'PF', 20) || 'PF',
    via: clampStr(payload.via || 'Conta', 80) || 'Conta',
    accountId: clampStr(payload.accountId || payload.account_id, 80),
    status: clampStr(payload.status || 'Ativo', 32) || 'Ativo',
    obs: clampStr(payload.obs, 400),
    updatedBy: clampStr(
      payload.updatedBy || payload.updated_by || payload.actor || fallbackActor || currentActorLabel(),
      120
    ),
  };
}

function buildInstallmentDocFields(
  familyId: string,
  payload: Record<string, unknown>,
  fallbackActor?: string
) {
  const atual = safeInt(payload.atual, 0, 1);
  const total = safeInt(payload.total, 1, Math.max(1, atual));
  const valor = safeNonNegativeNumber(payload.valor ?? payload.val, 0);
  const remaining = Math.max(0, total - atual);
  const computedSaldo = Math.round(remaining * valor * 100) / 100;
  const saldoDevedor =
    payload.saldoDevedor !== undefined || payload.saldo_devedor !== undefined
      ? safeNonNegativeNumber(payload.saldoDevedor ?? payload.saldo_devedor, computedSaldo)
      : computedSaldo;

  return {
    familyId,
    cartao: clampStr(payload.cartao || 'Cartão', 80),
    desc: clampNonEmpty(payload.desc, 160, 'Parcelamento'),
    atual,
    total,
    valor,
    saldoDevedor,
    fim: clampStr(payload.fim, 32),
    status: clampStr(
      payload.status || (remaining === 0 ? 'Quitado' : 'Em aberto'),
      32
    ),
    updatedBy: clampStr(
      payload.updatedBy || payload.updated_by || payload.actor || fallbackActor || currentActorLabel(),
      120
    ),
  };
}

export async function fetchSqliteStatus(
  _accessToken?: string
): Promise<SqliteStatusSummary> {
  const snapshot = await fetchSqliteState();
  const hasData =
    snapshot.accounts.length > 0 ||
    snapshot.transactions.length > 0 ||
    snapshot.recurrings.length > 0 ||
    snapshot.installments.length > 0;
  return {
    hasData,
    dbVersion: snapshot.meta.schema_version || 'firestore-v3-families',
    accountsCount: snapshot.accounts.length,
    transactionsCount: snapshot.transactions.length,
    recurringsCount: snapshot.recurrings.length,
    installmentsCount: snapshot.installments.length,
    categoriesCount: snapshot.categories.length,
    lastUpdatedAt: snapshot.meta.last_updated_at || '',
    lastMigratedFrom: '',
  };
}

export async function fetchSqliteState(
  _accessToken?: string
): Promise<SqliteStateSnapshot> {
  const ctx = await resolveWorkspaceContext();

  const [
    metaDocs,
    accountDocs,
    txDocs,
    recDocs,
    instDocs,
    catDocs,
    auditDocs,
  ] = await Promise.all([
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'meta'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'accounts'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'transactions'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'recurrings'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'installments'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'categories'),
    listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'auditNotes'),
  ]);

  const meta: Record<string, string> = {};
  for (const m of metaDocs) {
    const k = String(m.data.key || m.id);
    meta[k] = String(m.data.value ?? '');
  }
  if (ctx.familyName && !meta.family_name) {
    meta.family_name = ctx.familyName;
  }

  let finalCatDocs = catDocs;
  const seeded = await seedDefaultCategoriesIfEmpty(ctx, meta, catDocs.length);
  if (seeded) {
    finalCatDocs = await listFamilyFinanceCollection<Record<string, unknown>>(ctx, 'categories');
    meta.initialized = 'true';
    meta.schema_version = 'firestore-v3-families';
    meta.last_updated_at = new Date().toISOString();
  }

  const accounts: SqliteAccountWire[] = accountDocs
    .map(({ id, data }) => ({
      id,
      label: String(data.label || ''),
      institution: String(data.institution || data.label || ''),
      entity: normalizeAccountEntity(data.entity),
      category: normalizeAccountCategory(data.category),
      value: safeNumber(data.value, 0),
      opening_balance: safeNumber(data.openingBalance, 0),
      balance_mode:
        data.balanceMode === 'computed'
          ? ('computed' as const)
          : ('manual' as const),
      detail: String(data.detail || ''),
      updated_at: String(data.updatedAtText || ''),
      updated_by: String(data.updatedBy || ''),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

  const transactions: SqliteTransactionWire[] = txDocs.map(({ id, data }) => ({
    id,
    data: String(data.data || ''),
    cash_date_iso: String(data.cashDateIso || ''),
    comp: String(data.comp || ''),
    comp_key: String(data.compKey || ''),
    desc: String(data.desc || ''),
    tipo: normalizeTipo(data.tipo),
    movement_kind: String(data.movementKind || 'expense'),
    transfer_group_id: data.transferGroupId ? String(data.transferGroupId) : null,
    account_id: data.accountId ? String(data.accountId) : null,
    counterparty_account_id: data.counterpartyAccountId
      ? String(data.counterpartyAccountId)
      : null,
    cat: String(data.cat || 'Outros'),
    cat_enum: String(data.catEnum || normCatEnum(String(data.cat || ''))),
    val: safeNonNegativeNumber(data.val, 0),
    ent: normalizeEnt(data.ent),
    via: String(data.via || 'Conta'),
    via_enum: String(data.viaEnum || normViaEnum(String(data.via || ''))),
    conta: String(data.conta || ''),
    forma_pagamento: String(data.formaPagamento || ''),
    is_cartao: data.isCartao ? 1 : 0,
    status: String(data.status || 'Confirmado'),
    status_enum: normStatusEnum(String(data.statusEnum || data.status || 'CONFIRMADO')),
    origem: normalizeOrigem(data.origem),
    recurring_id: data.recurringId ? String(data.recurringId) : null,
    installment_id: data.installmentId ? String(data.installmentId) : null,
    obs: String(data.obs || ''),
    obs_limpa: String(data.obsLimpa || data.obs || ''),
    autor: String(data.autor || ''),
    atualizado_por: String(data.atualizadoPor || ''),
  }));

  const recurrings: SqliteRecurringWire[] = recDocs
    .map(({ id, data }) => ({
      id,
      desc: String(data.desc || ''),
      tipo:
        normalizeText(String(data.tipo || '')).includes('receit')
          ? ('Receita' as const)
          : ('Despesa' as const),
      cat: String(data.cat || 'Outros'),
      val: safeNonNegativeNumber(data.val, 0),
      dia_vencimento: String(data.diaVencimento || ''),
      ent: String(data.ent || 'PF'),
      via: String(data.via || 'Conta'),
      status: String(data.status || 'Ativo'),
      obs: String(data.obs || ''),
    }))
    .sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR'));

  const installments: SqliteInstallmentWire[] = instDocs
    .map(({ id, data }) => ({
      id,
      cartao: String(data.cartao || ''),
      desc: String(data.desc || ''),
      atual: safeInt(data.atual, 0, 0),
      total: safeInt(data.total, 1, 1),
      valor: safeNonNegativeNumber(data.valor, 0),
      saldo_devedor: safeNonNegativeNumber(data.saldoDevedor, 0),
      fim: String(data.fim || ''),
      status: String(data.status || 'Em aberto'),
    }))
    .sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR'));

  const categories: SqliteCategoryWire[] = finalCatDocs
    .map(({ id, data }) => ({
      id,
      cod: String(data.cod || ''),
      conta: String(data.conta || ''),
      tipo: String(data.tipo || ''),
      ent: String(data.ent || ''),
      fiscal: String(data.fiscal || ''),
    }))
    .sort((a, b) => a.cod.localeCompare(b.cod, 'pt-BR'));

  const auditNotes: SqliteAuditWire[] = auditDocs.map(({ id, data }) => ({
    id,
    risco: normalizeRisco(data.risco),
    title: String(data.title || ''),
    val: safeNonNegativeNumber(data.val, 0),
    desc: String(data.desc || ''),
    status: String(data.status || 'Pendente'),
    done: data.done ? 1 : 0,
  }));

  return {
    meta,
    accounts,
    transactions,
    recurrings,
    installments,
    categories,
    auditNotes,
  };
}

/**
 * Lançado quando já existe um lançamento confirmado parecido com o que está sendo criado.
 * A tela mostra o motivo ao usuário; passe `allowDuplicate: true` para salvar mesmo assim.
 */
export class DuplicateTransactionError extends Error {
  readonly match: DuplicateMatchResult;

  constructor(match: DuplicateMatchResult) {
    super(match.reason);
    this.name = 'DuplicateTransactionError';
    this.match = match;
  }
}

export async function createSqliteTransaction(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const id = sanitizeDocId(payload.id, 'tx');
  const docPath = financePath(familyId, 'transactions', id);
  const fields = buildTransactionDocFields(familyId, payload);

  if (payload.allowDuplicate !== true) {
    const snap = await fetchSqliteState();
    const existingTxs = buildLiveStateFromSqlite(snap).parsed.transactions;
    // Ignora o próprio ID: um reenvio do mesmo lançamento não é duplicata.
    const others = existingTxs.filter((t) => t.id !== id);
    const dup = findDuplicateTransaction(
      {
        data: fields.data,
        comp: fields.comp,
        desc: fields.desc,
        tipo: fields.tipo,
        val: fields.val,
        via: fields.via,
      },
      others,
      { onlyConfirmed: true }
    );
    if (dup) throw new DuplicateTransactionError(dup);
  }

  try {
    await setDoc(financeDocRef(familyId, 'transactions', id), {
      ...fields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function updateSqliteTransaction(
  _accessToken: string,
  id: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = financePath(familyId, 'transactions', cleanId);
  const ref = financeDocRef(familyId, 'transactions', cleanId);
  const fields = buildTransactionDocFields(familyId, payload);
  const { familyId: _ignoredFamily, ...updatable } = fields;
  try {
    await updateDoc(ref, {
      ...updatable,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function toggleSqliteTransactionStatus(
  _accessToken: string,
  id: string,
  payload: { status: string; data?: string; obs?: string; actor?: string }
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = financePath(familyId, 'transactions', cleanId);
  const ref = financeDocRef(familyId, 'transactions', cleanId);
  const statusEnum = normStatusEnum(payload.status);
  const statusLabel =
    clampStr(payload.status, 32) ||
    (statusEnum === 'CONFIRMADO'
      ? 'Confirmado'
      : statusEnum === 'PENDENTE'
        ? 'Pendente'
        : 'Projetado');
  const updates: Record<string, unknown> = {
    status: statusLabel,
    statusEnum,
    atualizadoPor: clampStr(payload.actor || currentActorLabel(), 120),
    updatedAt: serverTimestamp(),
  };
  if (payload.data !== undefined) {
    const br = normalizeBrDate(payload.data) || clampStr(payload.data, 24);
    updates.data = br;
    updates.cashDateIso = dateBrToIso(br);
  }
  if (payload.obs !== undefined) {
    const cleanObs = clampStr(payload.obs, 500);
    updates.obs = cleanObs;
    updates.obsLimpa = cleanObs;
  }
  try {
    await updateDoc(ref, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function splitSqliteTransaction(
  _accessToken: string,
  id: string,
  payload: { parts: Array<Record<string, unknown>>; actor?: string }
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const parts = payload.parts || [];
  if (parts.length < 2) {
    throw new Error('É necessário informar ao menos 2 partes para desmembrar.');
  }
  const cleanId = sanitizeDocId(id, 'tx');
  const firstPath = financePath(familyId, 'transactions', cleanId);
  const firstFields = buildTransactionDocFields(familyId, parts[0], payload.actor);
  const { familyId: _ignoredFamily, ...firstUpdatable } = firstFields;

  const ops: Array<(batch: WriteBatch) => void> = [
    (batch) => {
      batch.update(financeDocRef(familyId, 'transactions', cleanId), {
        ...firstUpdatable,
        updatedAt: serverTimestamp(),
      });
    },
  ];

  for (let i = 1; i < parts.length; i++) {
    const newId = sanitizeDocId('', `tx_split_${i}`);
    const partFields = buildTransactionDocFields(familyId, parts[i], payload.actor);
    ops.push((batch) => {
      batch.set(financeDocRef(familyId, 'transactions', newId), {
        ...partFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  await commitBatchedOps(ops, firstPath);
  await touchLastUpdated(ctx);
}

export async function deleteSqliteTransaction(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = financePath(familyId, 'transactions', cleanId);
  try {
    await deleteDoc(financeDocRef(familyId, 'transactions', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function bulkSqliteTransactions(
  _accessToken: string,
  payload: {
    creates?: Array<Record<string, unknown>>;
    updates?: Array<Record<string, unknown>>;
    deduplicate?: boolean;
    actor?: string;
  }
): Promise<{
  insertedCount: number;
  updatedCount: number;
  skippedDuplicates: number;
}> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;

  const creates = payload.creates || [];
  const updates = payload.updates || [];
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedDuplicates = 0;

  let existingTxs: Transaction[] = [];
  if (payload.deduplicate && creates.length > 0) {
    const snap = await fetchSqliteState();
    existingTxs = buildLiveStateFromSqlite(snap).parsed.transactions;
  }

  const ops: Array<(batch: WriteBatch) => void> = [];
  const consumedIds = new Set<string>();

  for (const item of creates) {
    const fields = buildTransactionDocFields(familyId, item, payload.actor);
    if (payload.deduplicate) {
      const dup = findDuplicateTransaction(
        {
          data: fields.data,
          comp: fields.comp,
          desc: fields.desc,
          tipo: fields.tipo,
          val: fields.val,
          via: fields.via,
        },
        existingTxs,
        { excludeIds: consumedIds }
      );
      if (dup) {
        consumedIds.add(dup.transaction.id);
        skippedDuplicates += 1;
        continue;
      }
    }
    const newId = sanitizeDocId(item.id, 'tx');
    ops.push((batch) => {
      batch.set(financeDocRef(familyId, 'transactions', newId), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    insertedCount += 1;
  }

  for (const upd of updates) {
    const targetId = sanitizeDocId(upd.id, 'tx');
    const isPartialStatusUpdate =
      upd.desc === undefined && upd.val === undefined && upd.status !== undefined;
    if (isPartialStatusUpdate) {
      const statusEnum = normStatusEnum(String(upd.status));
      const statusLabel =
        clampStr(upd.status, 32) ||
        (statusEnum === 'CONFIRMADO'
          ? 'Confirmado'
          : statusEnum === 'PENDENTE'
            ? 'Pendente'
            : 'Projetado');
      ops.push((batch) => {
        batch.update(financeDocRef(familyId, 'transactions', targetId), {
          status: statusLabel,
          statusEnum,
          atualizadoPor: clampStr(payload.actor || currentActorLabel(), 120),
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      const fields = buildTransactionDocFields(familyId, upd, payload.actor);
      const { familyId: _ignoredFamily, ...updatable } = fields;
      ops.push((batch) => {
        batch.update(financeDocRef(familyId, 'transactions', targetId), {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      });
    }
    updatedCount += 1;
  }

  if (ops.length > 0) {
    await commitBatchedOps(ops, financePath(familyId, 'transactions'));
    await touchLastUpdated(ctx);
  }

  return { insertedCount, updatedCount, skippedDuplicates };
}

export async function saveSqliteAccount(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'acc') : null;
  const id = existingId || sanitizeDocId('', 'acc');
  const docPath = financePath(familyId, 'accounts', id);
  const ref = financeDocRef(familyId, 'accounts', id);
  const fields = buildAccountDocFields(familyId, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { familyId: _ignoredFamily, ...updatable } = fields;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function deleteSqliteAccount(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'acc');
  const docPath = financePath(familyId, 'accounts', cleanId);
  try {
    await deleteDoc(financeDocRef(familyId, 'accounts', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function saveSqliteRecurring(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'rec') : null;
  const id = existingId || sanitizeDocId('', 'rec');
  const docPath = financePath(familyId, 'recurrings', id);
  const ref = financeDocRef(familyId, 'recurrings', id);
  const fields = buildRecurringDocFields(familyId, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { familyId: _ignoredFamily, ...updatable } = fields;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function splitSqliteRecurring(
  _accessToken: string,
  id: string,
  payload: { parts: Array<Record<string, unknown>>; actor?: string }
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const parts = payload.parts || [];
  if (parts.length < 2) {
    throw new Error('É necessário informar ao menos 2 partes para desmembrar.');
  }
  const cleanId = sanitizeDocId(id, 'rec');
  const firstFields = buildRecurringDocFields(familyId, parts[0], payload.actor);
  const { familyId: _ignoredFamily, ...firstUpdatable } = firstFields;

  const ops: Array<(batch: WriteBatch) => void> = [
    (batch) => {
      batch.update(financeDocRef(familyId, 'recurrings', cleanId), {
        ...firstUpdatable,
        updatedAt: serverTimestamp(),
      });
    },
  ];

  for (let i = 1; i < parts.length; i++) {
    const newId = sanitizeDocId('', `rec_split_${i}`);
    const partFields = buildRecurringDocFields(familyId, parts[i], payload.actor);
    ops.push((batch) => {
      batch.set(financeDocRef(familyId, 'recurrings', newId), {
        ...partFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  await commitBatchedOps(ops, financePath(familyId, 'recurrings', cleanId));
  await touchLastUpdated(ctx);
}

export async function deleteSqliteRecurring(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'rec');
  const docPath = financePath(familyId, 'recurrings', cleanId);
  try {
    await deleteDoc(financeDocRef(familyId, 'recurrings', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function saveSqliteInstallment(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'inst') : null;
  const id = existingId || sanitizeDocId('', 'inst');
  const docPath = financePath(familyId, 'installments', id);
  const ref = financeDocRef(familyId, 'installments', id);
  const fields = buildInstallmentDocFields(familyId, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { familyId: _ignoredFamily, ...updatable } = fields;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function deleteSqliteInstallment(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'inst');
  const docPath = financePath(familyId, 'installments', cleanId);
  try {
    await deleteDoc(financeDocRef(familyId, 'installments', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function toggleSqliteAuditNote(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const cleanId = sanitizeDocId(id, 'aud');
  const docPath = financePath(familyId, 'auditNotes', cleanId);
  const ref = financeDocRef(familyId, 'auditNotes', cleanId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const currentDone = Boolean(snap.data().done);
    const nextDone = !currentDone;
    await updateDoc(ref, {
      done: nextDone,
      status: nextDone ? 'Concluído' : 'Em aberto',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
  await touchLastUpdated(ctx);
}

export async function downloadSqliteBackup(
  _accessToken?: string
): Promise<Record<string, unknown>> {
  const snapshot = await fetchSqliteState();
  return {
    backupVersion: 'firestore-v3-families',
    exportedAt: new Date().toISOString(),
    ...snapshot,
  };
}

export async function clearAllUserData(): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;
  const subcollections = [
    'accounts',
    'transactions',
    'recurrings',
    'installments',
    'auditNotes',
  ];
  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subcollections) {
    const docs = await listFamilyFinanceCollection(ctx, sub);
    for (const d of docs) {
      ops.push((batch) => {
        batch.delete(financeDocRef(familyId, sub, d.id));
      });
    }
  }
  if (ops.length > 0) {
    await commitBatchedOps(ops, `families/${familyId}/finance/${FINANCE_LEDGER_ID}`);
  }
  await touchLastUpdated(ctx);
}

export async function updateFamilyMemberRole(
  memberUid: string,
  nextRole: FamilyRole
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  if (ctx.role !== 'admin') {
    throw new Error('Apenas administradores desta família podem alterar papéis.');
  }
  const cleanMemberUid = sanitizeDocId(memberUid, 'mem');
  if (cleanMemberUid === ctx.ownerId) {
    throw new Error('O papel do responsável pela família não pode ser alterado.');
  }
  if (nextRole === 'admin' && !ctx.isOwner) {
    throw new Error('Apenas o responsável pela família pode promover um membro a administrador.');
  }
  const path = `families/${ctx.familyId}/members/${cleanMemberUid}`;
  try {
    await updateDoc(memberDocRef(ctx.familyId, cleanMemberUid), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return fetchWorkspaceProfile(true);
}

export async function removeFamilyMember(
  memberUid: string
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  if (ctx.role !== 'admin') {
    throw new Error('Apenas administradores desta família podem remover membros.');
  }
  const cleanMemberUid = sanitizeDocId(memberUid, 'mem');
  if (cleanMemberUid === ctx.ownerId) {
    throw new Error('O responsável pela família não pode ser removido.');
  }
  const path = `families/${ctx.familyId}/members/${cleanMemberUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(memberDocRef(ctx.familyId, cleanMemberUid));
    batch.update(familyDocRef(ctx.familyId), {
      memberCount: increment(-1),
      lastRemovedMemberUid: cleanMemberUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
  return fetchWorkspaceProfile(true);
}

export async function syncWorkspaceFamilyMembers(
  members: Array<{ name: string; email: string; role?: FamilyRole }>
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  if (ctx.role !== 'admin') {
    throw new Error('Apenas administradores deste Lobby Familiar podem alterar acessos.');
  }
  const familyId = ctx.familyId;
  const ownerId = ctx.ownerId;
  const ownerEmail = ctx.callerEmail;
  const ownerName = clampStr(
    auth.currentUser?.displayName || auth.currentUser?.email || 'Responsável',
    100
  );

  const sanitizedMembers: Array<{ name: string; email: string; role: FamilyRole }> = [];
  const seen = new Set<string>(ownerEmail ? [ownerEmail] : []);
  for (const m of members) {
    const email = String(m.email || '').trim().toLowerCase();
    const name = clampNonEmpty(m.name, 100, email.split('@')[0] || 'Familiar');
    if (!email || email.length < 3 || email.length > 120 || !email.includes('@')) {
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    const requestedRole = normalizeFamilyRole(m.role, 'editor');
    const role: FamilyRole =
      requestedRole === 'admin' && !ctx.isOwner ? 'editor' : requestedRole;
    sanitizedMembers.push({ name, email, role });
  }

  const maxAllowed = ctx.maxMembers;
  if (1 + sanitizedMembers.length > maxAllowed) {
    throw new Error(`Seu plano atual permite até ${maxAllowed} pessoas por família, incluindo o responsável.`);
  }

  const [existingActiveMembers, existingInvites] = await Promise.all([
    listFamilyMembersForAdmin(familyId),
    listFamilyInvitesForAdmin(familyId),
  ]);

  const desiredEmails = new Set(sanitizedMembers.map((m) => m.email));
  const activeByEmail = new Map(existingActiveMembers.map((m) => [m.email, m]));
  const inviteById = new Map(existingInvites.map((inv) => [inv.id, inv]));

  // 1. Remove active non-owner members that are no longer in the desired list (instant revocation!)
  for (const activeMember of existingActiveMembers) {
    if (activeMember.uid === ownerId) continue;
    if (!desiredEmails.has(activeMember.email)) {
      if (!ctx.isOwner && activeMember.role === 'admin') continue;
      const targetUid = activeMember.uid || activeMember.id;
      const batch = writeBatch(db);
      batch.delete(memberDocRef(familyId, targetUid));
      batch.update(familyDocRef(familyId), {
        memberCount: increment(-1),
        lastRemovedMemberUid: targetUid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  }

  // 2. Sync roles of remaining active members and pending invites
  const ops: Array<(batch: WriteBatch) => void> = [];
  const nextInviteIds = new Set<string>();
  const expiresAt = buildInviteExpirationTimestamp();

  for (const desired of sanitizedMembers) {
    const active = activeByEmail.get(desired.email);
    if (active && active.uid && active.uid !== ownerId) {
      if (active.role !== desired.role || active.name !== desired.name) {
        if (ctx.isOwner || (active.role !== 'admin' && desired.role !== 'admin')) {
          ops.push((batch) => {
            batch.update(memberDocRef(familyId, active.uid!), {
              role: desired.role,
              name: desired.name,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }
      continue;
    }

    const inviteId = sanitizeDocId(`${familyId}_${desired.email}`, 'inv');
    nextInviteIds.add(inviteId);
    const existingInvite = inviteById.get(inviteId);
    if (existingInvite && existingInvite.acceptedAt == null) {
      ops.push((batch) => {
        batch.update(inviteDocRef(familyId, inviteId), {
          ownerName,
          familyName: ctx.familyName || 'Lobby Familiar',
          memberName: desired.name,
          email: desired.email,
          role: desired.role,
          expiresAt,
          updatedAt: serverTimestamp(),
        });
      });
    } else if (!existingInvite) {
      ops.push((batch) => {
        batch.set(inviteDocRef(familyId, inviteId), {
          familyId,
          ownerId,
          ownerName,
          familyName: ctx.familyName || 'Lobby Familiar',
          memberName: desired.name,
          email: desired.email,
          role: desired.role,
          invitedBy: ctx.callerUid,
          expiresAt,
          acceptedAt: null,
          acceptedBy: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }

  for (const inv of existingInvites) {
    if (inv.acceptedAt == null && !nextInviteIds.has(inv.id)) {
      ops.push((batch) => {
        batch.delete(inviteDocRef(familyId, inv.id));
      });
    }
  }

  if (ops.length > 0) {
    await commitBatchedOps(ops, `families/${familyId}/invites`);
  }

  return fetchWorkspaceProfile(true);
}

export async function completeOnboardingSetup(
  payload: CompleteOnboardingPayload
): Promise<WorkspaceProfile> {
  const callerUid = requireUid();
  const callerEmail = getCallerEmailLower();
  const ownerName = clampStr(
    auth.currentUser?.displayName || auth.currentUser?.email || 'Responsável',
    100
  );

  // Ensure owner's own family exists first (atomic bootstrap)
  const existingSnap = await getDoc(familyDocRef(callerUid));
  if (!existingSnap.exists()) {
    await bootstrapOwnFamilyAtomically(callerUid, callerEmail);
  }
  const currentFamSnap = await getDoc(familyDocRef(callerUid));
  const currentFamData = currentFamSnap.exists()
    ? (currentFamSnap.data() as Record<string, unknown>)
    : {};
  const plan = normalizeFamilyPlan(currentFamData.plan);
  const maxMembers = resolveMaxMembers(plan, currentFamData.maxMembers);

  const familyName = clampNonEmpty(payload.familyName, 100, 'Lobby Familiar');
  const profileType = normalizeProfileType(payload.profileType);

  const sanitizedMembers: Array<{ name: string; email: string }> = [];
  const seenEmails = new Set<string>(callerEmail ? [callerEmail] : []);
  for (const m of payload.familyMembers || []) {
    const email = String(m.email || '').trim().toLowerCase();
    if (!email || email.length < 3 || email.length > 120 || !email.includes('@')) {
      continue;
    }
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);
    sanitizedMembers.push({
      name: clampNonEmpty(m.name, 100, email.split('@')[0] || 'Familiar'),
      email,
    });
    if (1 + sanitizedMembers.length >= maxMembers) break;
  }

  // 1. Update families/{callerUid} metadata
  await updateDoc(familyDocRef(callerUid), {
    familyName,
    profileType,
    onboardingCompleted: true,
    updatedAt: serverTimestamp(),
  });

  const freshCtx: ActiveWorkspaceContext = {
    callerUid,
    callerEmail,
    workspaceId: callerUid,
    familyId: callerUid,
    ownerId: callerUid,
    isOwner: true,
    role: 'admin',
    plan,
    status: normalizeFamilyStatus(currentFamData.status),
    maxMembers,
    memberCount: safeInt(currentFamData.memberCount, 1, 1),
    familyName,
    profileType,
    onboardingCompleted: true,
    memberEmails: normalizeEmailList([
      ...(callerEmail ? [callerEmail] : []),
      ...sanitizedMembers.map((m) => m.email),
    ]),
    familyMembers: [],
  };
  activeWorkspaceCache = freshCtx;

  // 2. Clear any pre-existing finance data and invites in owner's family so setup starts clean
  const subsToClear = [
    'meta',
    'accounts',
    'transactions',
    'recurrings',
    'installments',
    'categories',
    'auditNotes',
  ];
  const clearOps: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subsToClear) {
    const docs = await listFamilyFinanceCollection(freshCtx, sub);
    for (const d of docs) {
      clearOps.push((batch) => {
        batch.delete(financeDocRef(callerUid, sub, d.id));
      });
    }
  }
  const existingInvites = await listFamilyInvitesForAdmin(callerUid);
  for (const inv of existingInvites) {
    clearOps.push((batch) => {
      batch.delete(inviteDocRef(callerUid, inv.id));
    });
  }
  if (clearOps.length > 0) {
    await commitBatchedOps(clearOps, `families/${callerUid}`);
  }

  // 3. Populate fresh system from scratch in batched writes
  const writeOps: Array<(batch: WriteBatch) => void> = [];

  for (const cat of DEFAULT_CATEGORIES) {
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'categories', cat.id), {
        familyId: callerUid,
        cod: cat.cod,
        conta: cat.conta,
        tipo: cat.tipo,
        ent: cat.ent,
        fiscal: cat.fiscal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  const nowIso = new Date().toISOString();
  const metaEntries: Array<[string, string]> = [
    ['initialized', 'true'],
    ['schema_version', 'firestore-v3-families'],
    ['family_name', familyName],
    ['profile_type', profileType],
    ['last_updated_at', nowIso],
  ];
  for (const [k, v] of metaEntries) {
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'meta', k), {
        familyId: callerUid,
        key: k,
        value: clampStr(v, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Expiring family invites (default role: editor)
  const expiresAt = buildInviteExpirationTimestamp();
  for (const m of sanitizedMembers) {
    const inviteId = sanitizeDocId(`${callerUid}_${m.email}`, 'inv');
    writeOps.push((batch) => {
      batch.set(inviteDocRef(callerUid, inviteId), {
        familyId: callerUid,
        ownerId: callerUid,
        ownerName,
        familyName,
        memberName: m.name,
        email: m.email,
        role: 'editor',
        invitedBy: callerUid,
        expiresAt,
        acceptedAt: null,
        acceptedBy: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (let i = 0; i < (payload.accounts || []).length; i++) {
    const acc = payload.accounts[i];
    const id = sanitizeDocId('', `acc_init_${i + 1}`);
    const fields = buildAccountDocFields(callerUid, {
      label: acc.label,
      institution: acc.institution || acc.label,
      entity: acc.entity,
      category: acc.category,
      value: acc.balance,
      openingBalance: acc.balance,
      detail: acc.detail || 'Configurada no início assistido',
    });
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'accounts', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  const seenTxKeys = new Set<string>();
  for (let i = 0; i < (payload.transactions || []).length; i++) {
    const tx = payload.transactions[i];
    const fields = buildTransactionDocFields(callerUid, {
      data: tx.data,
      comp: tx.comp,
      desc: tx.desc,
      tipo: tx.tipo,
      cat: tx.cat,
      val: tx.val,
      ent: tx.ent,
      via: tx.via,
      status: tx.status || 'Confirmado',
      origem: 'EXPORTADO',
      obs: tx.obs || 'Importado no início assistido',
    });
    const dedupKey = `${fields.data}|${fields.val.toFixed(2)}|${normalizeText(fields.desc)}|${fields.tipo}`;
    if (seenTxKeys.has(dedupKey)) continue;
    seenTxKeys.add(dedupKey);

    const id = sanitizeDocId('', `tx_init_${i + 1}`);
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'transactions', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (let i = 0; i < (payload.recurrings || []).length; i++) {
    const rec = payload.recurrings[i];
    const id = sanitizeDocId('', `rec_init_${i + 1}`);
    const fields = buildRecurringDocFields(callerUid, {
      desc: rec.desc,
      tipo: rec.tipo,
      cat: rec.cat,
      val: rec.val,
      diaVencimento: rec.diaVencimento,
      ent: rec.ent,
      via: rec.via,
      status: 'Ativo',
      obs: rec.obs || 'Detectada no padrão dos extratos',
    });
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'recurrings', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (let i = 0; i < (payload.installments || []).length; i++) {
    const inst = payload.installments[i];
    const id = sanitizeDocId('', `inst_init_${i + 1}`);
    const fields = buildInstallmentDocFields(callerUid, {
      cartao: inst.cartao,
      desc: inst.desc,
      atual: inst.atual,
      total: inst.total,
      valor: inst.valor,
      fim: inst.fim || '',
    });
    writeOps.push((batch) => {
      batch.set(financeDocRef(callerUid, 'installments', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  if (writeOps.length > 0) {
    await commitBatchedOps(writeOps, `families/${callerUid}`);
  }

  return fetchWorkspaceProfile(true);
}

export async function resetWorkspaceForFreshStart(): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  const callerUid = ctx.callerUid;
  const callerEmail = ctx.callerEmail;

  if (!ctx.isOwner) {
    // Non-owner member leaves the shared family atomically and resets their own family
    const leaveBatch = writeBatch(db);
    leaveBatch.delete(memberDocRef(ctx.familyId, callerUid));
    leaveBatch.update(familyDocRef(ctx.familyId), {
      memberCount: increment(-1),
      lastRemovedMemberUid: callerUid,
      updatedAt: serverTimestamp(),
    });
    await leaveBatch.commit();

    if (callerEmail) {
      try {
        const inviteSnap = await getDocs(
          query(collectionGroup(db, 'invites'), where('email', '==', callerEmail))
        );
        const ops: Array<(batch: WriteBatch) => void> = [];
        for (const invDoc of inviteSnap.docs) {
          if (invDoc.data().acceptedAt == null) {
            ops.push((batch) => {
              batch.delete(invDoc.ref);
            });
          }
        }
        if (ops.length > 0) {
          await commitBatchedOps(ops, 'invites');
        }
      } catch {
        // Ignore if no pending invites exist
      }
    }

    const ownSnap = await getDoc(familyDocRef(callerUid));
    if (ownSnap.exists()) {
      await updateDoc(familyDocRef(callerUid), {
        familyName: '',
        profileType: 'PF',
        onboardingCompleted: false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await bootstrapOwnFamilyAtomically(callerUid, callerEmail);
    }
    resetWorkspaceSessionCache();
    return fetchWorkspaceProfile(true);
  }

  // Owner full reset: wipe finance subcollections + invites + remove non-owner members
  const subcollections = [
    'meta',
    'accounts',
    'transactions',
    'recurrings',
    'installments',
    'categories',
    'auditNotes',
  ];
  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subcollections) {
    const docs = await listFamilyFinanceCollection(ctx, sub);
    for (const d of docs) {
      ops.push((batch) => {
        batch.delete(financeDocRef(callerUid, sub, d.id));
      });
    }
  }
  const ownedInvites = await listFamilyInvitesForAdmin(callerUid);
  for (const inv of ownedInvites) {
    ops.push((batch) => {
      batch.delete(inviteDocRef(callerUid, inv.id));
    });
  }
  if (ops.length > 0) {
    await commitBatchedOps(ops, `families/${callerUid}`);
  }

  const currentMembers = await listFamilyMembersForAdmin(callerUid);
  for (const m of currentMembers) {
    const uid = m.uid || m.id;
    if (uid === callerUid) continue;
    const batch = writeBatch(db);
    batch.delete(memberDocRef(callerUid, uid));
    batch.update(familyDocRef(callerUid), {
      memberCount: increment(-1),
      lastRemovedMemberUid: uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }

  await updateDoc(familyDocRef(callerUid), {
    familyName: '',
    profileType: 'PF',
    onboardingCompleted: false,
    updatedAt: serverTimestamp(),
  });

  resetWorkspaceSessionCache();
  return fetchWorkspaceProfile(true);
}

export async function restoreSqliteBackup(
  _accessToken: string,
  backupJson: Record<string, unknown>
): Promise<{
  ok: boolean;
  accountsCount: number;
  transactionsCount: number;
  recurringsCount: number;
  installmentsCount: number;
}> {
  const ctx = await resolveWorkspaceContext();
  assertCanWriteFinance(ctx);
  const familyId = ctx.familyId;

  const accountsIn = Array.isArray(backupJson.accounts)
    ? (backupJson.accounts as Array<Record<string, unknown>>)
    : [];
  const transactionsIn = Array.isArray(backupJson.transactions)
    ? (backupJson.transactions as Array<Record<string, unknown>>)
    : [];
  const recurringsIn = Array.isArray(backupJson.recurrings)
    ? (backupJson.recurrings as Array<Record<string, unknown>>)
    : [];
  const installmentsIn = Array.isArray(backupJson.installments)
    ? (backupJson.installments as Array<Record<string, unknown>>)
    : [];
  const categoriesIn = Array.isArray(backupJson.categories)
    ? (backupJson.categories as Array<Record<string, unknown>>)
    : [];
  const auditIn = Array.isArray(backupJson.auditNotes)
    ? (backupJson.auditNotes as Array<Record<string, unknown>>)
    : [];

  const subcollectionsToClear = [
    'accounts',
    'transactions',
    'recurrings',
    'installments',
    'auditNotes',
    ...(categoriesIn.length > 0 ? ['categories'] : []),
  ];
  const deleteOps: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subcollectionsToClear) {
    const docs = await listFamilyFinanceCollection(ctx, sub);
    for (const d of docs) {
      deleteOps.push((batch) => {
        batch.delete(financeDocRef(familyId, sub, d.id));
      });
    }
  }
  if (deleteOps.length > 0) {
    await commitBatchedOps(deleteOps, `families/${familyId}/finance/${FINANCE_LEDGER_ID}`);
  }

  const writeOps: Array<(batch: WriteBatch) => void> = [];

  for (const a of accountsIn) {
    const id = sanitizeDocId(a.id, 'acc');
    const fields = buildAccountDocFields(familyId, a);
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'accounts', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const t of transactionsIn) {
    const id = sanitizeDocId(t.id, 'tx');
    const fields = buildTransactionDocFields(familyId, t);
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'transactions', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const r of recurringsIn) {
    const id = sanitizeDocId(r.id, 'rec');
    const fields = buildRecurringDocFields(familyId, r);
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'recurrings', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const inst of installmentsIn) {
    const id = sanitizeDocId(inst.id, 'inst');
    const fields = buildInstallmentDocFields(familyId, inst);
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'installments', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const cat of categoriesIn) {
    const id = sanitizeDocId(cat.id, 'cat');
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'categories', id), {
        familyId,
        cod: clampStr(cat.cod, 24),
        conta: clampNonEmpty(cat.conta, 100, 'Categoria'),
        tipo: clampStr(cat.tipo || 'Despesa', 24),
        ent: clampStr(cat.ent || 'PF', 24),
        fiscal: clampStr(cat.fiscal, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const aud of auditIn) {
    const id = sanitizeDocId(aud.id, 'aud');
    writeOps.push((batch) => {
      batch.set(financeDocRef(familyId, 'auditNotes', id), {
        familyId,
        risco: normalizeRisco(aud.risco),
        title: clampNonEmpty(aud.title, 160, 'Auditoria'),
        val: safeNonNegativeNumber(aud.val, 0),
        desc: clampStr(aud.desc, 400),
        status: clampStr(aud.status || 'Pendente', 32),
        done: Boolean(aud.done),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  if (writeOps.length > 0) {
    await commitBatchedOps(writeOps, `families/${familyId}/finance/${FINANCE_LEDGER_ID}`);
  }
  await touchLastUpdated(ctx);

  return {
    ok: true,
    accountsCount: accountsIn.length,
    transactionsCount: transactionsIn.length,
    recurringsCount: recurringsIn.length,
    installmentsCount: installmentsIn.length,
  };
}

function buildPjFiscalSummary(
  transactions: Transaction[],
  bankBalances: BankBalance[],
  activeMonthKey: string
): PjFiscalSummary {
  const pjBalance = bankBalances
    .filter((b) => b.entity === 'PJ')
    .reduce((s, b) => s + b.value, 0);
  const hasPjAccount = bankBalances.some((b) => b.entity === 'PJ');

  const pjExpenses = transactions.filter((tx) => {
    if (tx.tipo !== 'Despesa') return false;
    if (activeMonthKey && tx.compKey && tx.compKey !== activeMonthKey) {
      return false;
    }
    const text = normalizeText(`${tx.desc} ${tx.cat}`);
    return (
      tx.ent === 'PJ' ||
      /\b(das|darf|inss|irpj|csll|iss|contabil|simples\s*nacional|imposto\s*pj)\b/.test(
        text
      )
    );
  });

  const items: PjFiscalItem[] = pjExpenses.map((tx) => ({
    id: tx.id,
    desc: tx.desc,
    val: tx.val,
    data: tx.data,
    status: tx.status,
    statusEnum: tx.statusEnum,
    obs: tx.obsLimpa || tx.obs,
  }));

  const pendentesTotal = items
    .filter((i) => i.statusEnum === 'PENDENTE')
    .reduce((s, i) => s + i.val, 0);
  const pagasTotal = items
    .filter((i) => i.statusEnum === 'CONFIRMADO')
    .reduce((s, i) => s + i.val, 0);
  const projetadasTotal = items
    .filter((i) => i.statusEnum === 'PROJETADO')
    .reduce((s, i) => s + i.val, 0);

  const saldoContaPj = hasPjAccount ? Math.round(pjBalance * 100) / 100 : null;
  const totalObrigacoesAbertas = pendentesTotal + projetadasTotal;
  const aporteNecessario =
    saldoContaPj !== null
      ? Math.max(0, Math.round((totalObrigacoesAbertas - saldoContaPj) * 100) / 100)
      : null;

  return {
    hasData: items.length > 0 || hasPjAccount,
    pendentesTotal: Math.round(pendentesTotal * 100) / 100,
    pagasTotal: Math.round(pagasTotal * 100) / 100,
    projetadasTotal: Math.round(projetadasTotal * 100) / 100,
    saldoContaPj,
    aporteNecessario,
    items,
    sheetNotes: [],
  };
}

function formatShortUpdatedDate(raw?: string): string {
  if (!raw) return '';
  const s = raw.trim();
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s.slice(0, 10);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return s.slice(0, 24);
}

function buildBankReconciliations(
  bankBalances: BankBalance[]
): BankReconciliationCard[] {
  const split = splitBankAndBenefitBalances(bankBalances);
  return split.cashAccounts.map((acc) => {
    const shortDate = formatShortUpdatedDate(acc.updatedAt);
    return {
      id: `rec-card-${acc.id}`,
      bankName: acc.label,
      subtitle: `${acc.entity} · ${acc.category}`,
      lines: [
        {
          label: 'Saldo registrado',
          value: `R$ ${acc.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
          tone: acc.value >= 0 ? 'positive' : 'negative',
        },
      ],
      footerLabel: shortDate ? `Atualizado em ${shortDate}` : 'Observação',
      footerValue: acc.detail || 'Conta ativa',
      footerTone: 'neutral',
    };
  });
}

function buildInstallmentSchedule(
  installments: Installment[]
): InstallmentSchedulePoint[] {
  const active = installments.filter(
    (i) => i.valor > 0 && i.total > i.atual && !normalizeText(i.status).includes('quit')
  );
  if (active.length === 0) return [];
  const now = new Date();
  const points: InstallmentSchedulePoint[] = [];
  for (let offset = 0; offset < 12; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const label = `${MONTH_PT_SHORT[d.getMonth()]}/${String(d.getFullYear()).slice(-2)}`;
    const val = active.reduce((sum, inst) => {
      const remaining = Math.max(0, inst.total - inst.atual);
      return offset < remaining ? sum + inst.valor : sum;
    }, 0);
    if (val > 0 || offset < 6) {
      points.push({ mes: label, val: Math.round(val * 100) / 100 });
    }
  }
  return points;
}

export function buildLiveStateFromSqlite(
  snapshot: SqliteStateSnapshot
): LiveSpreadsheetState {
  const bankBalances: BankBalance[] = snapshot.accounts.map((a, idx) => ({
    id: a.id,
    label: a.label,
    institution: a.institution || a.label,
    entity: a.entity,
    category: a.category,
    value: Number(a.value) || 0,
    detail: a.detail || '',
    updatedAt: a.updated_at || undefined,
    updatedBy: a.updated_by || undefined,
    source: 'saldos_tab',
    tabTitle: 'Saldos',
    sheetId: 101,
    sheetRowNumber: idx + 2,
  }));

  const transactions: Transaction[] = snapshot.transactions.map((t, idx) => ({
    id: t.id,
    sheetRowNumber: idx + 2,
    tabTitle: 'Lançamentos',
    sheetId: 102,
    data: t.data,
    comp: t.comp || (t.comp_key ? monthKeyToLabel(t.comp_key) : ''),
    compKey: t.comp_key || toCanonicalMonthKey(t.comp || t.data),
    desc: t.desc,
    tipo: t.tipo,
    cat: t.cat,
    catEnum: t.cat_enum,
    val: Number(t.val) || 0,
    ent: t.ent,
    via: t.via,
    viaEnum: t.via_enum,
    conta: t.conta || undefined,
    formaPagamento: t.forma_pagamento || undefined,
    isCartao: Boolean(t.is_cartao),
    status: t.status,
    statusEnum: t.status_enum,
    origem: t.origem,
    recurringId: t.recurring_id || undefined,
    obs: t.obs || '',
    obsLimpa: t.obs_limpa || t.obs || '',
    autor: t.autor || undefined,
    atualizadoPor: t.atualizado_por || undefined,
  }));

  const recurrings: RecurringCommitment[] = snapshot.recurrings.map((r, idx) => ({
    id: r.id,
    sheetRowNumber: idx + 2,
    desc: r.desc,
    tipo: r.tipo,
    cat: r.cat,
    val: Number(r.val) || 0,
    diaVencimento: r.dia_vencimento || '',
    ent: r.ent || 'PF',
    via: r.via || 'Conta',
    status: r.status || 'Ativo',
    obs: r.obs || '',
  }));

  const installments: Installment[] = snapshot.installments.map((i, idx) => ({
    id: i.id,
    sheetRowNumber: idx + 2,
    cartao: i.cartao,
    desc: i.desc,
    atual: Number(i.atual) || 0,
    total: Number(i.total) || 1,
    valor: Number(i.valor) || 0,
    saldoDevedor: Number(i.saldo_devedor) || 0,
    fim: i.fim || '',
    status: i.status || 'Em aberto',
  }));

  const accountPlan: AccountPlanRow[] = snapshot.categories.map((c) => ({
    cod: c.cod,
    conta: c.conta,
    tipo: c.tipo,
    ent: c.ent,
    fiscal: c.fiscal,
  }));

  const auditItems: AuditItem[] = snapshot.auditNotes.map((n, idx) => ({
    id: n.id,
    sheetRowNumber: idx + 2,
    tabTitle: 'Auditoria',
    statusColIdx: 4,
    risco: n.risco,
    title: n.title,
    val: Number(n.val) || 0,
    desc: n.desc,
    status: n.status,
    done: Boolean(n.done),
  }));

  // Build chronological months from transactions, always guaranteeing the current month
  // and upcoming projection months when recurrings or installments exist.
  const nowKey = toCanonicalMonthKey(currentMonthLabel());
  const addMonthsToKey = (baseKey: string, offset: number): string => {
    const [y, m] = baseKey.split('-').map(Number);
    if (!Number.isFinite(y) || !Number.isFinite(m)) return baseKey;
    const d = new Date(y, m - 1 + offset, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  const monthKeys = new Set<string>();
  for (const tx of transactions) {
    if (tx.compKey) monthKeys.add(tx.compKey);
  }
  if (nowKey) {
    monthKeys.add(nowKey);
    if (recurrings.length > 0 || installments.length > 0) {
      monthKeys.add(addMonthsToKey(nowKey, 1));
      monthKeys.add(addMonthsToKey(nowKey, 2));
    }
  }

  const sortedKeys = Array.from(monthKeys).sort();

  const baseProjections: MonthlyProjection[] = sortedKeys.map((key) => {
    const label = monthKeyToLabel(key);
    const tipo: MonthlyProjection['tipo'] =
      key === nowKey
        ? 'Em Andamento'
        : key < nowKey
          ? 'Fechado'
          : 'Projeção';
    return {
      id: key.replace('-', ''),
      label,
      rec: 0,
      desp: 0,
      saldoMes: 0,
      saldoAcumulado: 0,
      status: 'NO AZUL',
      tipo,
    };
  });

  const monthlyProjections = reconcileMonthlyProjections({
    baseProjections,
    transactions,
    recurrings,
    installments,
    bankBalances,
  });

  const activeMonth =
    monthlyProjections.find((m) => m.tipo === 'Em Andamento') ||
    monthlyProjections[monthlyProjections.length - 1];
  const activeMonthKey = activeMonth
    ? toCanonicalMonthKey(activeMonth.label)
    : nowKey;

  const activeLedger = activeMonth
    ? computeMonthLedger({
        monthLabel: activeMonth.label,
        transactions,
        recurrings,
        installments,
        includeUnlaunchedRecurrings: true,
      })
    : null;

  const catTotals = new Map<string, { val: number; count: number }>();
  if (activeLedger) {
    for (const item of activeLedger.effectiveExpenses) {
      if (isBenefitCardExpense({ via: item.via })) {
        continue;
      }
      const key = item.cat || 'Outros';
      const curr = catTotals.get(key) || { val: 0, count: 0 };
      curr.val += item.actualVal;
      curr.count += 1;
      catTotals.set(key, curr);
    }
  }
  const totalCat = Array.from(catTotals.values()).reduce((s, c) => s + c.val, 0);
  const resumoCategories: CategorySpend[] = Array.from(catTotals.entries())
    .sort((a, b) => b[1].val - a[1].val)
    .map(([cat, info], idx) => ({
      cat,
      val: Math.round(info.val * 100) / 100,
      color: CAT_COLORS[idx % CAT_COLORS.length],
      pct: totalCat > 0 ? Math.round((info.val / totalCat) * 1000) / 10 : 0,
      itemsCount: info.count,
    }));

  const pjFiscal = buildPjFiscalSummary(transactions, bankBalances, activeMonthKey);
  const bankReconciliations = buildBankReconciliations(bankBalances);
  const installmentSchedule = buildInstallmentSchedule(installments);

  const lancHeaders = [
    'Data',
    'Competência',
    'Descrição',
    'Tipo',
    'Categoria',
    'Valor',
    'Entidade',
    'Conta / Meio',
    'Status',
    'Origem',
    'Observação',
  ];
  const saldosHeaders = [
    'Conta',
    'Entidade',
    'Tipo',
    'Saldo',
    'Atualizado em',
    'Atualizado por',
    'Observação',
  ];
  const recHeaders = [
    'Descrição',
    'Tipo',
    'Categoria',
    'Valor',
    'Dia',
    'Entidade',
    'Conta / Meio',
    'Status',
    'Observação',
  ];
  const instHeaders = [
    'Cartão',
    'Descrição',
    'Atual',
    'Total Parcelas',
    'Valor Parcela',
    'Saldo Devedor',
    'Término',
    'Status',
  ];

  const tabs: SheetTabData[] = [
    {
      title: 'Lançamentos',
      sheetId: 102,
      rows: [
        lancHeaders,
        ...transactions.map((t) => [
          t.data,
          t.comp,
          t.desc,
          t.tipo,
          t.cat,
          String(t.val),
          t.ent,
          t.via,
          t.status,
          t.origem,
          t.obs,
        ]),
      ],
    },
    {
      title: 'Saldos',
      sheetId: 101,
      rows: [
        saldosHeaders,
        ...bankBalances.map((b) => [
          b.label,
          b.entity,
          b.category,
          String(b.value),
          b.updatedAt || '',
          b.updatedBy || '',
          b.detail,
        ]),
      ],
    },
    {
      title: 'Recorrentes',
      sheetId: 103,
      rows: [
        recHeaders,
        ...recurrings.map((r) => [
          r.desc,
          r.tipo,
          r.cat,
          String(r.val),
          r.diaVencimento,
          r.ent,
          r.via,
          r.status,
          r.obs,
        ]),
      ],
    },
    {
      title: 'Parcelas',
      sheetId: 104,
      rows: [
        instHeaders,
        ...installments.map((i) => [
          i.cartao,
          i.desc,
          String(i.atual),
          String(i.total),
          String(i.valor),
          String(i.saldoDevedor),
          i.fim,
          i.status,
        ]),
      ],
    },
    {
      title: 'Plano de Contas',
      sheetId: 105,
      rows: [
        ['Código', 'Conta / Categoria', 'Tipo', 'Entidade', 'Tratamento Fiscal'],
        ...accountPlan.map((c) => [c.cod, c.conta, c.tipo, c.ent, c.fiscal]),
      ],
    },
    {
      title: 'Auditoria',
      sheetId: 106,
      rows: [
        ['Risco', 'Título', 'Valor', 'Descrição', 'Status'],
        ...auditItems.map((a) => [
          a.risco,
          a.title,
          String(a.val),
          a.desc,
          a.status,
        ]),
      ],
    },
  ];

  const parsed: ParsedSpreadsheetData = {
    kpisFromResumo: [],
    bankBalances,
    monthlyProjections,
    resumoCategories,
    transactions,
    installments,
    installmentSchedule,
    installmentScheduleFromSheet: false,
    recurrings,
    auditItems,
    pjFiscal,
    bankReconciliations,
    accountPlan,
    schemas: {
      lancamentos: {
        tabTitle: 'Lançamentos',
        sheetId: 102,
        headerRowIndex: 0,
        headers: lancHeaders,
        columnIndices: {
          data: 0,
          comp: 1,
          desc: 2,
          tipo: 3,
          cat: 4,
          val: 5,
          ent: 6,
          via: 7,
          status: 8,
          origem: 9,
          obs: 10,
        },
      },
      saldos: {
        tabTitle: 'Saldos',
        sheetId: 101,
        headerRowIndex: 0,
        headers: saldosHeaders,
        columnIndices: {
          label: 0,
          ent: 1,
          tipo: 2,
          saldo: 3,
          updatedAt: 4,
          updatedBy: 5,
          obs: 6,
        },
      },
      recorrentes: {
        tabTitle: 'Recorrentes',
        sheetId: 103,
        headerRowIndex: 0,
        headers: recHeaders,
        columnIndices: {
          desc: 0,
          tipo: 1,
          cat: 2,
          val: 3,
          dia: 4,
          ent: 5,
          via: 6,
          status: 7,
          obs: 8,
        },
      },
      parcelas: {
        tabTitle: 'Parcelas',
        sheetId: 104,
        headerRowIndex: 0,
        headers: instHeaders,
        columnIndices: {
          cartao: 0,
          desc: 1,
          atual: 2,
          total: 3,
          val: 4,
          saldoDevedor: 5,
          fim: 6,
          status: 7,
        },
      },
    },
  };

  return {
    id: SQLITE_STATE_ID,
    title: snapshot.meta.family_name || 'Lobby Familiar',
    webViewLink: '',
    modifiedTime: snapshot.meta.last_updated_at || new Date().toISOString(),
    lastSyncedAt: formatShortTime(new Date()),
    tabs,
    parsed,
  };
}
