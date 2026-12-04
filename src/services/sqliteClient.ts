import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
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

export interface FamilyMemberRecord {
  id: string;
  name: string;
  email: string;
  role: 'member';
}

export interface WorkspaceProfile {
  workspaceId: string;
  ownerId: string;
  isOwner: boolean;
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

interface ActiveWorkspaceContext {
  callerUid: string;
  callerEmail: string;
  workspaceId: string;
  ownerId: string;
  isOwner: boolean;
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

/** Máximo de pessoas por família, incluindo o responsável. */
export const MAX_FAMILY_SIZE = 5;

function normalizeEmailList(emails: unknown[]): string[] {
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
    if (out.length >= 10) break;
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

async function listOwnedFamilyInvites(ownerId: string): Promise<FamilyMemberRecord[]> {
  const path = 'familyInvites';
  try {
    const q = query(collection(db, 'familyInvites'), where('ownerId', '==', ownerId));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: clampNonEmpty(data.memberName, 100, 'Familiar'),
          email: String(data.email || '').trim().toLowerCase(),
          role: 'member' as const,
        };
      })
      .filter((m) => Boolean(m.email))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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

  const ownWsPath = `users/${callerUid}`;
  const ownWsRef = doc(db, 'users', callerUid);

  try {
    const ownSnap = await getDoc(ownWsRef);
    const ownData = ownSnap.exists()
      ? (ownSnap.data() as Record<string, unknown>)
      : null;

    const ownCompleted = ownData ? Boolean(ownData.onboardingCompleted) : false;

    // If caller hasn't completed their own workspace yet, check if they were invited to a family workspace
    if (!ownCompleted && callerEmail) {
      const inviteQuery = query(
        collection(db, 'familyInvites'),
        where('email', '==', callerEmail)
      );
      const inviteSnap = await getDocs(inviteQuery);
      for (const invDoc of inviteSnap.docs) {
        const inv = invDoc.data() as Record<string, unknown>;
        const targetOwnerId = String(inv.ownerId || '').trim();
        if (!targetOwnerId || targetOwnerId === callerUid) continue;
        try {
          const sharedRef = doc(db, 'users', targetOwnerId);
          const sharedSnap = await getDoc(sharedRef);
          if (sharedSnap.exists()) {
            const sharedData = sharedSnap.data() as Record<string, unknown>;
            const rawSharedEmails = Array.isArray(sharedData.memberEmails)
              ? sharedData.memberEmails.filter(
                  (e): e is string => typeof e === 'string'
                )
              : [];
            const sharedEmails = normalizeEmailList(rawSharedEmails);
            if (sharedEmails.includes(callerEmail)) {
              const ctx: ActiveWorkspaceContext = {
                callerUid,
                callerEmail,
                workspaceId: targetOwnerId,
                ownerId: targetOwnerId,
                isOwner: false,
                familyName: clampStr(
                  sharedData.familyName || inv.familyName || 'Lobby Familiar',
                  100
                ),
                profileType: normalizeProfileType(sharedData.profileType),
                onboardingCompleted: true,
                memberEmails: rawSharedEmails,
                familyMembers: [],
                ownerName: clampStr(inv.ownerName, 100) || undefined,
              };
              activeWorkspaceCache = ctx;
              return ctx;
            }
          }
        } catch {
          // Ignore stale invite whose workspace cannot be read
        }
      }
    }

    // Ensure caller's own workspace exists and conforms to the latest schema
    const defaultMemberEmails = callerEmail ? [callerEmail] : [];
    let familyName = '';
    let profileType: WorkspaceProfileType = 'PF';
    let onboardingCompleted = false;
    let memberEmails: string[] = defaultMemberEmails;

    if (!ownSnap.exists()) {
      await setDoc(ownWsRef, {
        ownerId: callerUid,
        familyName: '',
        profileType: 'PF',
        onboardingCompleted: false,
        memberEmails: defaultMemberEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (ownData) {
      const hasNewSchema =
        typeof ownData.familyName === 'string' &&
        (ownData.profileType === 'PF' || ownData.profileType === 'PF_PJ') &&
        typeof ownData.onboardingCompleted === 'boolean' &&
        Array.isArray(ownData.memberEmails);

      familyName = clampStr(ownData.familyName, 100);
      profileType = normalizeProfileType(ownData.profileType);
      onboardingCompleted = Boolean(ownData.onboardingCompleted);
      const storedRawEmails = Array.isArray(ownData.memberEmails)
        ? ownData.memberEmails
        : [];
      const storedNormalizedEmails = normalizeEmailList(storedRawEmails);
      memberEmails =
        callerEmail && !storedNormalizedEmails.includes(callerEmail)
          ? normalizeEmailList([callerEmail, ...storedNormalizedEmails])
          : storedNormalizedEmails;

      const emailsMatchStored =
        Array.isArray(ownData.memberEmails) &&
        ownData.memberEmails.length === memberEmails.length &&
        ownData.memberEmails.every((item, idx) => item === memberEmails[idx]);

      if (!hasNewSchema || !emailsMatchStored) {
        await updateDoc(ownWsRef, {
          familyName,
          profileType,
          onboardingCompleted,
          memberEmails,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const familyMembers = await listOwnedFamilyInvites(callerUid);

    const ctx: ActiveWorkspaceContext = {
      callerUid,
      callerEmail,
      workspaceId: callerUid,
      ownerId: callerUid,
      isOwner: true,
      familyName,
      profileType,
      onboardingCompleted,
      memberEmails,
      familyMembers,
    };
    activeWorkspaceCache = ctx;
    return ctx;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, ownWsPath);
  }
}

export async function fetchWorkspaceProfile(
  forceRefresh = false
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(forceRefresh);
  return {
    workspaceId: ctx.workspaceId,
    ownerId: ctx.ownerId,
    isOwner: ctx.isOwner,
    familyName: ctx.familyName,
    profileType: ctx.profileType,
    onboardingCompleted: ctx.onboardingCompleted,
    memberEmails: [...ctx.memberEmails],
    familyMembers: [...ctx.familyMembers],
    ownerName: ctx.ownerName,
  };
}

async function touchLastUpdated(ctx: ActiveWorkspaceContext): Promise<void> {
  const wsId = ctx.workspaceId;
  const metaPath = `users/${wsId}/meta/last_updated_at`;
  const ref = doc(db, 'users', wsId, 'meta', 'last_updated_at');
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
        ownerId: wsId,
        allowedEmails: ctx.memberEmails,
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
  if (existingCategoriesCount > 0 || metaMap.initialized === 'true') {
    return false;
  }
  const wsId = ctx.workspaceId;
  const batchPath = `users/${wsId}/categories`;
  try {
    const batch = writeBatch(db);
    for (const cat of DEFAULT_CATEGORIES) {
      const catRef = doc(db, 'users', wsId, 'categories', cat.id);
      batch.set(catRef, {
        ownerId: wsId,
        allowedEmails: ctx.memberEmails,
        cod: cat.cod,
        conta: cat.conta,
        tipo: cat.tipo,
        ent: cat.ent,
        fiscal: cat.fiscal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const initRef = doc(db, 'users', wsId, 'meta', 'initialized');
    batch.set(initRef, {
      ownerId: wsId,
      allowedEmails: ctx.memberEmails,
      key: 'initialized',
      value: 'true',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const verRef = doc(db, 'users', wsId, 'meta', 'schema_version');
    batch.set(verRef, {
      ownerId: wsId,
      allowedEmails: ctx.memberEmails,
      key: 'schema_version',
      value: 'firestore-v2',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const updatedRef = doc(db, 'users', wsId, 'meta', 'last_updated_at');
    batch.set(updatedRef, {
      ownerId: wsId,
      allowedEmails: ctx.memberEmails,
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

async function listUserCollection<T = Record<string, unknown>>(
  ctx: ActiveWorkspaceContext,
  subcollection: string
): Promise<Array<{ id: string; data: T }>> {
  const wsId = ctx.workspaceId;
  const path = `users/${wsId}/${subcollection}`;
  try {
    const colRef = collection(db, 'users', wsId, subcollection);
    const q = ctx.isOwner
      ? query(colRef, where('ownerId', '==', wsId))
      : query(
          colRef,
          where('ownerId', '==', wsId),
          where('allowedEmails', 'array-contains', ctx.callerEmail)
        );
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
  wsId: string,
  allowedEmails: string[],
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
    ownerId: wsId,
    allowedEmails,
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
  wsId: string,
  allowedEmails: string[],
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
    ownerId: wsId,
    allowedEmails,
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
  wsId: string,
  allowedEmails: string[],
  payload: Record<string, unknown>,
  fallbackActor?: string
) {
  const tipoRaw = normalizeText(String(payload.tipo ?? ''));
  const tipo: 'Receita' | 'Despesa' =
    tipoRaw.includes('receit') || tipoRaw.includes('entrad')
      ? 'Receita'
      : 'Despesa';
  return {
    ownerId: wsId,
    allowedEmails,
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
  wsId: string,
  allowedEmails: string[],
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
    ownerId: wsId,
    allowedEmails,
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
    dbVersion: snapshot.meta.schema_version || 'firestore-v1',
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
    listUserCollection<Record<string, unknown>>(ctx, 'meta'),
    listUserCollection<Record<string, unknown>>(ctx, 'accounts'),
    listUserCollection<Record<string, unknown>>(ctx, 'transactions'),
    listUserCollection<Record<string, unknown>>(ctx, 'recurrings'),
    listUserCollection<Record<string, unknown>>(ctx, 'installments'),
    listUserCollection<Record<string, unknown>>(ctx, 'categories'),
    listUserCollection<Record<string, unknown>>(ctx, 'auditNotes'),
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
    finalCatDocs = await listUserCollection<Record<string, unknown>>(ctx, 'categories');
    meta.initialized = 'true';
    meta.schema_version = 'firestore-v2';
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

export async function createSqliteTransaction(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  const wsId = ctx.workspaceId;
  const id = sanitizeDocId(payload.id, 'tx');
  const docPath = `users/${wsId}/transactions/${id}`;
  const fields = buildTransactionDocFields(wsId, ctx.memberEmails, payload);
  try {
    await setDoc(doc(db, 'users', wsId, 'transactions', id), {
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = `users/${wsId}/transactions/${cleanId}`;
  const ref = doc(db, 'users', wsId, 'transactions', cleanId);
  const fields = buildTransactionDocFields(wsId, ctx.memberEmails, payload);
  const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...updatable } = fields;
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = `users/${wsId}/transactions/${cleanId}`;
  const ref = doc(db, 'users', wsId, 'transactions', cleanId);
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
  const wsId = ctx.workspaceId;
  const parts = payload.parts || [];
  if (parts.length < 2) {
    throw new Error('É necessário informar ao menos 2 partes para desmembrar.');
  }
  const cleanId = sanitizeDocId(id, 'tx');
  const firstPath = `users/${wsId}/transactions/${cleanId}`;
  const firstFields = buildTransactionDocFields(
    wsId,
    ctx.memberEmails,
    parts[0],
    payload.actor
  );
  const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...firstUpdatable } =
    firstFields;

  const ops: Array<(batch: WriteBatch) => void> = [
    (batch) => {
      batch.update(doc(db, 'users', wsId, 'transactions', cleanId), {
        ...firstUpdatable,
        updatedAt: serverTimestamp(),
      });
    },
  ];

  for (let i = 1; i < parts.length; i++) {
    const newId = sanitizeDocId('', `tx_split_${i}`);
    const partFields = buildTransactionDocFields(
      wsId,
      ctx.memberEmails,
      parts[i],
      payload.actor
    );
    ops.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'transactions', newId), {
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'tx');
  const docPath = `users/${wsId}/transactions/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', wsId, 'transactions', cleanId));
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
  const wsId = ctx.workspaceId;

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
    const fields = buildTransactionDocFields(wsId, ctx.memberEmails, item, payload.actor);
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
      batch.set(doc(db, 'users', wsId, 'transactions', newId), {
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
        batch.update(doc(db, 'users', wsId, 'transactions', targetId), {
          status: statusLabel,
          statusEnum,
          atualizadoPor: clampStr(payload.actor || currentActorLabel(), 120),
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      const fields = buildTransactionDocFields(wsId, ctx.memberEmails, upd, payload.actor);
      const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...updatable } = fields;
      ops.push((batch) => {
        batch.update(doc(db, 'users', wsId, 'transactions', targetId), {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      });
    }
    updatedCount += 1;
  }

  if (ops.length > 0) {
    await commitBatchedOps(ops, `users/${wsId}/transactions`);
    await touchLastUpdated(ctx);
  }

  return { insertedCount, updatedCount, skippedDuplicates };
}

export async function saveSqliteAccount(
  _accessToken: string,
  payload: Record<string, unknown>
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  const wsId = ctx.workspaceId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'acc') : null;
  const id = existingId || sanitizeDocId('', 'acc');
  const docPath = `users/${wsId}/accounts/${id}`;
  const ref = doc(db, 'users', wsId, 'accounts', id);
  const fields = buildAccountDocFields(wsId, ctx.memberEmails, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...updatable } = fields;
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'acc');
  const docPath = `users/${wsId}/accounts/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', wsId, 'accounts', cleanId));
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
  const wsId = ctx.workspaceId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'rec') : null;
  const id = existingId || sanitizeDocId('', 'rec');
  const docPath = `users/${wsId}/recurrings/${id}`;
  const ref = doc(db, 'users', wsId, 'recurrings', id);
  const fields = buildRecurringDocFields(wsId, ctx.memberEmails, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...updatable } = fields;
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
  const wsId = ctx.workspaceId;
  const parts = payload.parts || [];
  if (parts.length < 2) {
    throw new Error('É necessário informar ao menos 2 partes para desmembrar.');
  }
  const cleanId = sanitizeDocId(id, 'rec');
  const firstFields = buildRecurringDocFields(
    wsId,
    ctx.memberEmails,
    parts[0],
    payload.actor
  );
  const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...firstUpdatable } =
    firstFields;

  const ops: Array<(batch: WriteBatch) => void> = [
    (batch) => {
      batch.update(doc(db, 'users', wsId, 'recurrings', cleanId), {
        ...firstUpdatable,
        updatedAt: serverTimestamp(),
      });
    },
  ];

  for (let i = 1; i < parts.length; i++) {
    const newId = sanitizeDocId('', `rec_split_${i}`);
    const partFields = buildRecurringDocFields(
      wsId,
      ctx.memberEmails,
      parts[i],
      payload.actor
    );
    ops.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'recurrings', newId), {
        ...partFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  await commitBatchedOps(ops, `users/${wsId}/recurrings/${cleanId}`);
  await touchLastUpdated(ctx);
}

export async function deleteSqliteRecurring(
  _accessToken: string,
  id: string
): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'rec');
  const docPath = `users/${wsId}/recurrings/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', wsId, 'recurrings', cleanId));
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
  const wsId = ctx.workspaceId;
  const existingId = payload.id ? sanitizeDocId(payload.id, 'inst') : null;
  const id = existingId || sanitizeDocId('', 'inst');
  const docPath = `users/${wsId}/installments/${id}`;
  const ref = doc(db, 'users', wsId, 'installments', id);
  const fields = buildInstallmentDocFields(wsId, ctx.memberEmails, payload);

  try {
    const snap = existingId ? await getDoc(ref) : null;
    if (snap && snap.exists()) {
      const { ownerId: _ignoredOwner, allowedEmails: _ignoredEmails, ...updatable } = fields;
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'inst');
  const docPath = `users/${wsId}/installments/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', wsId, 'installments', cleanId));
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
  const wsId = ctx.workspaceId;
  const cleanId = sanitizeDocId(id, 'aud');
  const docPath = `users/${wsId}/auditNotes/${cleanId}`;
  const ref = doc(db, 'users', wsId, 'auditNotes', cleanId);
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
    backupVersion: 'firestore-v2',
    exportedAt: new Date().toISOString(),
    ...snapshot,
  };
}

export async function clearAllUserData(): Promise<void> {
  const ctx = await resolveWorkspaceContext();
  const wsId = ctx.workspaceId;
  const subcollections = [
    'accounts',
    'transactions',
    'recurrings',
    'installments',
    'auditNotes',
  ];
  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const sub of subcollections) {
    const docs = await listUserCollection(ctx, sub);
    for (const d of docs) {
      ops.push((batch) => {
        batch.delete(doc(db, 'users', wsId, sub, d.id));
      });
    }
  }
  if (ops.length > 0) {
    await commitBatchedOps(ops, `users/${wsId}`);
  }
  await touchLastUpdated(ctx);
}

async function propagateMemberEmailsToSubcollections(
  ctx: ActiveWorkspaceContext,
  nextMemberEmails: string[]
): Promise<void> {
  if (!ctx.isOwner) return;
  const wsId = ctx.workspaceId;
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
    const docs = await listUserCollection(ctx, sub);
    for (const d of docs) {
      ops.push((batch) => {
        batch.update(doc(db, 'users', wsId, sub, d.id), {
          allowedEmails: nextMemberEmails,
          updatedAt: serverTimestamp(),
        });
      });
    }
  }
  if (ops.length > 0) {
    await commitBatchedOps(ops, `users/${wsId}`);
  }
}

export async function syncWorkspaceFamilyMembers(
  members: Array<{ name: string; email: string }>
): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  if (!ctx.isOwner) {
    throw new Error('Apenas o criador deste Lobby Familiar pode alterar acessos.');
  }
  const ownerId = ctx.ownerId;
  const ownerEmail = ctx.callerEmail;
  const ownerName = clampStr(
    auth.currentUser?.displayName || auth.currentUser?.email || 'Responsável',
    100
  );

  const sanitizedMembers: Array<{ name: string; email: string }> = [];
  const seen = new Set<string>(ownerEmail ? [ownerEmail] : []);
  for (const m of members) {
    const email = String(m.email || '').trim().toLowerCase();
    const name = clampNonEmpty(m.name, 100, email.split('@')[0] || 'Familiar');
    if (!email || email.length < 3 || email.length > 120 || !email.includes('@')) {
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    sanitizedMembers.push({ name, email });
  }
  if (1 + sanitizedMembers.length > MAX_FAMILY_SIZE) {
    throw new Error(`Cada família pode ter até ${MAX_FAMILY_SIZE} pessoas, incluindo você.`);
  }

  const nextMemberEmails = normalizeEmailList([
    ...(ownerEmail ? [ownerEmail] : []),
    ...sanitizedMembers.map((m) => m.email),
  ]);

  // 1. Update workspace root memberEmails FIRST so subcollection rules match
  await updateDoc(doc(db, 'users', ownerId), {
    memberEmails: nextMemberEmails,
    updatedAt: serverTimestamp(),
  });

  // 2. Sync owned familyInvites (diff delete / update / create to preserve createdAt immutability)
  const existingInvites = await listOwnedFamilyInvites(ownerId);
  const existingById = new Map(existingInvites.map((inv) => [inv.id, inv]));
  const nextInviteIds = new Set<string>();
  const inviteOps: Array<(batch: WriteBatch) => void> = [];

  for (const m of sanitizedMembers) {
    const inviteId = sanitizeDocId(`${ownerId}_${m.email}`, 'inv');
    nextInviteIds.add(inviteId);
    if (existingById.has(inviteId)) {
      inviteOps.push((batch) => {
        batch.update(doc(db, 'familyInvites', inviteId), {
          ownerName,
          familyName: ctx.familyName || 'Lobby Familiar',
          memberName: m.name,
          email: m.email,
          role: 'member',
          updatedAt: serverTimestamp(),
        });
      });
    } else {
      inviteOps.push((batch) => {
        batch.set(doc(db, 'familyInvites', inviteId), {
          ownerId,
          ownerName,
          familyName: ctx.familyName || 'Lobby Familiar',
          memberName: m.name,
          email: m.email,
          role: 'member',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }
  }
  for (const inv of existingInvites) {
    if (!nextInviteIds.has(inv.id)) {
      inviteOps.push((batch) => {
        batch.delete(doc(db, 'familyInvites', inv.id));
      });
    }
  }
  if (inviteOps.length > 0) {
    await commitBatchedOps(inviteOps, 'familyInvites');
  }

  // 3. Propagate allowedEmails to existing subcollection docs
  await propagateMemberEmailsToSubcollections(ctx, nextMemberEmails);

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

  // Ensure owner's own workspace exists first
  await resolveWorkspaceContext(true);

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
    if (sanitizedMembers.length >= 9) break;
  }

  const memberEmails = normalizeEmailList([
    ...(callerEmail ? [callerEmail] : []),
    ...sanitizedMembers.map((m) => m.email),
  ]);

  // 1. Create or update users/{callerUid} FIRST so all subsequent creates satisfy matchesWorkspaceMembers
  const wsRef = doc(db, 'users', callerUid);
  const ownWsSnap = await getDoc(wsRef);
  if (ownWsSnap.exists()) {
    await updateDoc(wsRef, {
      familyName,
      profileType,
      onboardingCompleted: true,
      memberEmails,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(wsRef, {
      ownerId: callerUid,
      familyName,
      profileType,
      onboardingCompleted: true,
      memberEmails,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Update cache immediately to the owner's workspace
  const freshCtx: ActiveWorkspaceContext = {
    callerUid,
    callerEmail,
    workspaceId: callerUid,
    ownerId: callerUid,
    isOwner: true,
    familyName,
    profileType,
    onboardingCompleted: true,
    memberEmails,
    familyMembers: [],
  };
  activeWorkspaceCache = freshCtx;

  // 2. Clear any pre-existing data in owner's workspace so setup starts 100% clean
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
    const docs = await listUserCollection(freshCtx, sub);
    for (const d of docs) {
      clearOps.push((batch) => {
        batch.delete(doc(db, 'users', callerUid, sub, d.id));
      });
    }
  }
  const existingInvites = await listOwnedFamilyInvites(callerUid);
  for (const inv of existingInvites) {
    clearOps.push((batch) => {
      batch.delete(doc(db, 'familyInvites', inv.id));
    });
  }
  if (clearOps.length > 0) {
    await commitBatchedOps(clearOps, `users/${callerUid}`);
  }

  // 3. Populate fresh system from scratch in batched writes
  const writeOps: Array<(batch: WriteBatch) => void> = [];

  // Default chart of accounts (Plano de Contas)
  for (const cat of DEFAULT_CATEGORIES) {
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', callerUid, 'categories', cat.id), {
        ownerId: callerUid,
        allowedEmails: memberEmails,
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

  // Metadata entries
  const nowIso = new Date().toISOString();
  const metaEntries: Array<[string, string]> = [
    ['initialized', 'true'],
    ['schema_version', 'firestore-v2'],
    ['family_name', familyName],
    ['profile_type', profileType],
    ['last_updated_at', nowIso],
  ];
  for (const [k, v] of metaEntries) {
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', callerUid, 'meta', k), {
        ownerId: callerUid,
        allowedEmails: memberEmails,
        key: k,
        value: clampStr(v, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Family invites
  for (const m of sanitizedMembers) {
    const inviteId = sanitizeDocId(`${callerUid}_${m.email}`, 'inv');
    writeOps.push((batch) => {
      batch.set(doc(db, 'familyInvites', inviteId), {
        ownerId: callerUid,
        ownerName,
        familyName,
        memberName: m.name,
        email: m.email,
        role: 'member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Accounts
  for (let i = 0; i < (payload.accounts || []).length; i++) {
    const acc = payload.accounts[i];
    const id = sanitizeDocId('', `acc_init_${i + 1}`);
    const fields = buildAccountDocFields(callerUid, memberEmails, {
      label: acc.label,
      institution: acc.institution || acc.label,
      entity: acc.entity,
      category: acc.category,
      value: acc.balance,
      openingBalance: acc.balance,
      detail: acc.detail || 'Configurada no início assistido',
    });
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', callerUid, 'accounts', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Transactions (deduplicated within incoming batch)
  const seenTxKeys = new Set<string>();
  for (let i = 0; i < (payload.transactions || []).length; i++) {
    const tx = payload.transactions[i];
    const fields = buildTransactionDocFields(callerUid, memberEmails, {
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
      batch.set(doc(db, 'users', callerUid, 'transactions', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Approved Recurring Commitments
  for (let i = 0; i < (payload.recurrings || []).length; i++) {
    const rec = payload.recurrings[i];
    const id = sanitizeDocId('', `rec_init_${i + 1}`);
    const fields = buildRecurringDocFields(callerUid, memberEmails, {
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
      batch.set(doc(db, 'users', callerUid, 'recurrings', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Detected Installments
  for (let i = 0; i < (payload.installments || []).length; i++) {
    const inst = payload.installments[i];
    const id = sanitizeDocId('', `inst_init_${i + 1}`);
    const fields = buildInstallmentDocFields(callerUid, memberEmails, {
      cartao: inst.cartao,
      desc: inst.desc,
      atual: inst.atual,
      total: inst.total,
      valor: inst.valor,
      fim: inst.fim || '',
    });
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', callerUid, 'installments', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  if (writeOps.length > 0) {
    await commitBatchedOps(writeOps, `users/${callerUid}`);
  }

  return fetchWorkspaceProfile(true);
}

export async function resetWorkspaceForFreshStart(): Promise<WorkspaceProfile> {
  const ctx = await resolveWorkspaceContext(true);
  const callerUid = ctx.callerUid;
  const callerEmail = ctx.callerEmail;

  if (!ctx.isOwner) {
    // Invited member leaving shared workspace to restart fresh onboarding
    if (callerEmail) {
      const inviteSnap = await getDocs(
        query(collection(db, 'familyInvites'), where('email', '==', callerEmail))
      );
      const ops: Array<(batch: WriteBatch) => void> = [];
      for (const invDoc of inviteSnap.docs) {
        ops.push((batch) => {
          batch.delete(doc(db, 'familyInvites', invDoc.id));
        });
      }
      if (ops.length > 0) {
        await commitBatchedOps(ops, 'familyInvites');
      }
    }
    const ownRef = doc(db, 'users', callerUid);
    const ownSnap = await getDoc(ownRef);
    const defaultEmails = callerEmail ? [callerEmail] : [];
    if (ownSnap.exists()) {
      await updateDoc(ownRef, {
        familyName: '',
        profileType: 'PF',
        onboardingCompleted: false,
        memberEmails: defaultEmails,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ownRef, {
        ownerId: callerUid,
        familyName: '',
        profileType: 'PF',
        onboardingCompleted: false,
        memberEmails: defaultEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    resetWorkspaceSessionCache();
    return fetchWorkspaceProfile(true);
  }

  // Owner full reset: wipe all subcollections + owned invites + reset onboarding flag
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
    const docs = await listUserCollection(ctx, sub);
    for (const d of docs) {
      ops.push((batch) => {
        batch.delete(doc(db, 'users', callerUid, sub, d.id));
      });
    }
  }
  const ownedInvites = await listOwnedFamilyInvites(callerUid);
  for (const inv of ownedInvites) {
    ops.push((batch) => {
      batch.delete(doc(db, 'familyInvites', inv.id));
    });
  }
  if (ops.length > 0) {
    await commitBatchedOps(ops, `users/${callerUid}`);
  }

  const defaultEmails = callerEmail ? [callerEmail] : [];
  await updateDoc(doc(db, 'users', callerUid), {
    familyName: '',
    profileType: 'PF',
    onboardingCompleted: false,
    memberEmails: defaultEmails,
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
  const wsId = ctx.workspaceId;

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

  // Delete current user records before restoring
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
    const docs = await listUserCollection(ctx, sub);
    for (const d of docs) {
      deleteOps.push((batch) => {
        batch.delete(doc(db, 'users', wsId, sub, d.id));
      });
    }
  }
  if (deleteOps.length > 0) {
    await commitBatchedOps(deleteOps, `users/${wsId}`);
  }

  const writeOps: Array<(batch: WriteBatch) => void> = [];

  for (const a of accountsIn) {
    const id = sanitizeDocId(a.id, 'acc');
    const fields = buildAccountDocFields(wsId, ctx.memberEmails, a);
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'accounts', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const t of transactionsIn) {
    const id = sanitizeDocId(t.id, 'tx');
    const fields = buildTransactionDocFields(wsId, ctx.memberEmails, t);
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'transactions', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const r of recurringsIn) {
    const id = sanitizeDocId(r.id, 'rec');
    const fields = buildRecurringDocFields(wsId, ctx.memberEmails, r);
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'recurrings', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const inst of installmentsIn) {
    const id = sanitizeDocId(inst.id, 'inst');
    const fields = buildInstallmentDocFields(wsId, ctx.memberEmails, inst);
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'installments', id), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const cat of categoriesIn) {
    const id = sanitizeDocId(cat.id, 'cat');
    writeOps.push((batch) => {
      batch.set(doc(db, 'users', wsId, 'categories', id), {
        ownerId: wsId,
        allowedEmails: ctx.memberEmails,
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
      batch.set(doc(db, 'users', wsId, 'auditNotes', id), {
        ownerId: wsId,
        allowedEmails: ctx.memberEmails,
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
    await commitBatchedOps(writeOps, `users/${wsId}`);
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
