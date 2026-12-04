/**
 * Migração idempotente: users/{uid} (+ familyInvites) -> families/{familyId}
 *
 * Banco alvo: banco nomeado em firebase-applet-config.json
 *   (ai-studio-lobbydafamlia-d1c54213-a984-4923-bb9c-bad34c39ea84).
 *
 * Uso seguro:
 *   npx tsx scripts/migrate-to-families.ts --dry-run   (padrão: somente leitura, não grava nada)
 *   npx tsx scripts/migrate-to-families.ts --apply     (grava de forma idempotente)
 */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

export const FINANCE_SUBCOLLECTIONS = [
  'meta',
  'accounts',
  'transactions',
  'recurrings',
  'installments',
  'categories',
  'auditNotes',
] as const;

export const FINANCE_LEDGER_ID = 'default';
const MIGRATION_INVITE_TTL_DAYS = 30;

export interface LegacyUserRecord {
  uid: string;
  data: Record<string, unknown>;
  subcollections: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
}

export interface LegacyInviteRecord {
  id: string;
  data: Record<string, unknown>;
}

export interface AuthUserLookup {
  uid: string;
  email: string;
  displayName?: string;
}

export interface MigrationStore {
  listLegacyUsers(): Promise<LegacyUserRecord[]>;
  listLegacyInvites(): Promise<LegacyInviteRecord[]>;
  lookupAuthUserByEmail(email: string): Promise<AuthUserLookup | null>;
  lookupAuthUserByUid(uid: string): Promise<AuthUserLookup | null>;
  docExists(path: string): Promise<boolean>;
  setDoc(path: string, data: Record<string, unknown>): Promise<void>;
}

export interface MigrationSummary {
  dryRun: boolean;
  databaseId: string;
  legacyUsersScanned: number;
  familiesPlanned: number;
  familiesCreated: number;
  familiesSkippedExisting: number;
  membersCreated: number;
  membersSkippedExisting: number;
  invitesCreated: number;
  invitesSkippedExisting: number;
  modulesCreated: number;
  modulesSkippedExisting: number;
  financeDocsCreated: number;
  financeDocsSkippedExisting: number;
  familiesOverFreeLimit: number;
  plannedWritePaths: string[];
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `${fallbackPrefix}_${hash}`;
}

function deterministicInviteId(familyId: string, email: string): string {
  const hash = createHash('sha256')
    .update(`${familyId}|${email.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
  return sanitizeId(`mig_inv_${hash}`, 'mig_inv');
}

function normalizeEmail(raw: unknown): string {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email || email.length < 3 || email.length > 120 || !email.includes('@')) {
    return '';
  }
  return email;
}

function clampStr(raw: unknown, maxLen: number): string {
  const s = String(raw ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function transformFinanceDocForFamily(
  familyId: string,
  legacyData: Record<string, unknown>,
  nowTimestamp: unknown
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(legacyData)) {
    if (k === 'ownerId' || k === 'allowedEmails') continue;
    next[k] = v;
  }
  next.familyId = familyId;
  if (!next.createdAt) next.createdAt = nowTimestamp;
  if (!next.updatedAt) next.updatedAt = nowTimestamp;
  return next;
}

export async function migrateLegacyUsersToFamilies(
  store: MigrationStore,
  options: {
    dryRun: boolean;
    databaseId?: string;
    now?: Date;
  }
): Promise<MigrationSummary> {
  const nowDate = options.now ?? new Date();
  const nowTs = Timestamp.fromDate(nowDate);
  const expiresAtTs = Timestamp.fromDate(
    new Date(nowDate.getTime() + MIGRATION_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000)
  );

  const summary: MigrationSummary = {
    dryRun: options.dryRun,
    databaseId: options.databaseId ?? firebaseConfig.firestoreDatabaseId,
    legacyUsersScanned: 0,
    familiesPlanned: 0,
    familiesCreated: 0,
    familiesSkippedExisting: 0,
    membersCreated: 0,
    membersSkippedExisting: 0,
    invitesCreated: 0,
    invitesSkippedExisting: 0,
    modulesCreated: 0,
    modulesSkippedExisting: 0,
    financeDocsCreated: 0,
    financeDocsSkippedExisting: 0,
    familiesOverFreeLimit: 0,
    plannedWritePaths: [],
  };

  const [legacyUsers, legacyInvites] = await Promise.all([
    store.listLegacyUsers(),
    store.listLegacyInvites(),
  ]);

  const invitesByOwner = new Map<string, LegacyInviteRecord[]>();
  for (const inv of legacyInvites) {
    const ownerId = String(inv.data.ownerId ?? '').trim();
    if (!ownerId) continue;
    const list = invitesByOwner.get(ownerId) ?? [];
    list.push(inv);
    invitesByOwner.set(ownerId, list);
  }

  summary.legacyUsersScanned = legacyUsers.length;

  for (const userRec of legacyUsers) {
    const familyId = userRec.uid;
    const ownerUid = String(userRec.data.ownerId || userRec.uid);
    const familyName = clampStr(userRec.data.familyName ?? '', 100);
    const profileType =
      String(userRec.data.profileType ?? '').toUpperCase() === 'PF_PJ' ? 'PF_PJ' : 'PF';
    const onboardingCompleted = Boolean(userRec.data.onboardingCompleted);

    const ownerAuth = await store.lookupAuthUserByUid(ownerUid);
    const rawMemberEmails = Array.isArray(userRec.data.memberEmails)
      ? userRec.data.memberEmails.map(normalizeEmail).filter(Boolean)
      : [];

    const uniqueEmails = Array.from(
      new Set([
        ...(ownerAuth?.email ? [normalizeEmail(ownerAuth.email)] : []),
        ...rawMemberEmails,
      ].filter(Boolean))
    );

    const ownerEmail =
      normalizeEmail(ownerAuth?.email) ||
      uniqueEmails[0] ||
      `${sanitizeId(ownerUid, 'owner')}@migrated.local`;
    const ownerName = clampStr(ownerAuth?.displayName || ownerEmail.split('@')[0] || 'Responsável', 100);

    const ownerInvites = invitesByOwner.get(ownerUid) ?? [];
    const inviteNameByEmail = new Map<string, string>();
    for (const inv of ownerInvites) {
      const em = normalizeEmail(inv.data.email);
      if (em) {
        inviteNameByEmail.set(em, clampStr(inv.data.memberName || em.split('@')[0], 100));
        if (!uniqueEmails.includes(em)) uniqueEmails.push(em);
      }
    }

    const otherEmails = uniqueEmails.filter((e) => e !== ownerEmail);

    // Resolve existing Auth users for memberEmails so we can pre-create members/{uid} when known
    const resolvedMembers: Array<{ uid: string; email: string; name: string; role: 'admin' | 'editor' }> = [
      { uid: ownerUid, email: ownerEmail, name: ownerName, role: 'admin' },
    ];
    const pendingInvites: Array<{ email: string; name: string }> = [];

    for (const email of otherEmails) {
      const existingAuth = await store.lookupAuthUserByEmail(email);
      const displayName =
        inviteNameByEmail.get(email) ||
        clampStr(existingAuth?.displayName || email.split('@')[0] || 'Familiar', 100);
      if (existingAuth && existingAuth.uid !== ownerUid) {
        resolvedMembers.push({
          uid: existingAuth.uid,
          email,
          name: displayName,
          role: 'editor',
        });
      } else {
        pendingInvites.push({ email, name: displayName });
      }
    }

    const totalPeople = resolvedMembers.length + pendingInvites.length;
    if (totalPeople > 5) {
      summary.familiesOverFreeLimit += 1;
    }

    // Never silently drop existing members during migration; honor maxMembers >= current active count
    const maxMembers = Math.min(50, Math.max(5, resolvedMembers.length));
    summary.familiesPlanned += 1;

    // 1. families/{familyId}
    const familyPath = `families/${familyId}`;
    const familyAlreadyExists = await store.docExists(familyPath);
    if (familyAlreadyExists) {
      summary.familiesSkippedExisting += 1;
    } else {
      const familyPayload: Record<string, unknown> = {
        ownerId: ownerUid,
        familyName,
        profileType,
        onboardingCompleted,
        plan: 'free',
        status: 'active',
        maxMembers,
        memberCount: resolvedMembers.length,
        lastRemovedMemberUid: '',
        createdAt: userRec.data.createdAt ?? nowTs,
        updatedAt: nowTs,
      };
      summary.plannedWritePaths.push(familyPath);
      if (!options.dryRun) {
        await store.setDoc(familyPath, familyPayload);
      }
      summary.familiesCreated += 1;
    }

    // 2. families/{familyId}/members/{uid}
    for (const m of resolvedMembers) {
      const memberPath = `families/${familyId}/members/${m.uid}`;
      const exists = await store.docExists(memberPath);
      if (exists) {
        summary.membersSkippedExisting += 1;
      } else {
        const payload: Record<string, unknown> = {
          uid: m.uid,
          familyId,
          email: m.email,
          name: m.name || 'Familiar',
          role: m.role,
          inviteId: '',
          createdAt: userRec.data.createdAt ?? nowTs,
          updatedAt: nowTs,
        };
        summary.plannedWritePaths.push(memberPath);
        if (!options.dryRun) {
          await store.setDoc(memberPath, payload);
        }
        summary.membersCreated += 1;
      }
    }

    // 3. families/{familyId}/invites/{inviteId} for unresolved emails
    for (const inv of pendingInvites) {
      const inviteId = deterministicInviteId(familyId, inv.email);
      const invitePath = `families/${familyId}/invites/${inviteId}`;
      const exists = await store.docExists(invitePath);
      if (exists) {
        summary.invitesSkippedExisting += 1;
      } else {
        const payload: Record<string, unknown> = {
          familyId,
          ownerId: ownerUid,
          ownerName,
          familyName: familyName || 'Lobby Familiar',
          memberName: inv.name || 'Familiar',
          email: inv.email,
          role: 'editor',
          invitedBy: ownerUid,
          expiresAt: expiresAtTs,
          acceptedAt: null,
          acceptedBy: null,
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        summary.plannedWritePaths.push(invitePath);
        if (!options.dryRun) {
          await store.setDoc(invitePath, payload);
        }
        summary.invitesCreated += 1;
      }
    }

    // 4. families/{familyId}/modules/finance
    const financeModulePath = `families/${familyId}/modules/finance`;
    if (await store.docExists(financeModulePath)) {
      summary.modulesSkippedExisting += 1;
    } else {
      summary.plannedWritePaths.push(financeModulePath);
      if (!options.dryRun) {
        await store.setDoc(financeModulePath, {
          enabled: true,
          updatedAt: nowTs,
        });
      }
      summary.modulesCreated += 1;
    }

    // 5. Subcollections -> families/{familyId}/finance/default/{sub}/{docId} (without allowedEmails)
    for (const sub of FINANCE_SUBCOLLECTIONS) {
      const docs = userRec.subcollections[sub] ?? [];
      for (const docRec of docs) {
        const targetPath = `families/${familyId}/finance/${FINANCE_LEDGER_ID}/${sub}/${docRec.id}`;
        if (await store.docExists(targetPath)) {
          summary.financeDocsSkippedExisting += 1;
          continue;
        }
        const transformed = transformFinanceDocForFamily(familyId, docRec.data, nowTs);
        summary.plannedWritePaths.push(targetPath);
        if (!options.dryRun) {
          await store.setDoc(targetPath, transformed);
        }
        summary.financeDocsCreated += 1;
      }
    }
  }

  return summary;
}

function createAdminFirestoreStore(): MigrationStore {
  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId });
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  const authAdmin = getAuth(app);

  return {
    async listLegacyUsers(): Promise<LegacyUserRecord[]> {
      const snap = await db.collection('users').get();
      const results: LegacyUserRecord[] = [];
      for (const userDoc of snap.docs) {
        const subcollections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
        for (const sub of FINANCE_SUBCOLLECTIONS) {
          const subSnap = await userDoc.ref.collection(sub).get();
          subcollections[sub] = subSnap.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, unknown>,
          }));
        }
        results.push({
          uid: userDoc.id,
          data: userDoc.data() as Record<string, unknown>,
          subcollections,
        });
      }
      return results;
    },
    async listLegacyInvites(): Promise<LegacyInviteRecord[]> {
      const snap = await db.collection('familyInvites').get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
      }));
    },
    async lookupAuthUserByEmail(email: string): Promise<AuthUserLookup | null> {
      try {
        const rec = await authAdmin.getUserByEmail(email);
        return {
          uid: rec.uid,
          email: (rec.email || email).toLowerCase(),
          displayName: rec.displayName || undefined,
        };
      } catch {
        return null;
      }
    },
    async lookupAuthUserByUid(uid: string): Promise<AuthUserLookup | null> {
      try {
        const rec = await authAdmin.getUser(uid);
        return {
          uid: rec.uid,
          email: (rec.email || '').toLowerCase(),
          displayName: rec.displayName || undefined,
        };
      } catch {
        return null;
      }
    },
    async docExists(path: string): Promise<boolean> {
      const snap = await db.doc(path).get();
      return snap.exists;
    },
    async setDoc(path: string, data: Record<string, unknown>): Promise<void> {
      await db.doc(path).set(
        {
          ...data,
          updatedAt: data.updatedAt ?? FieldValue.serverTimestamp(),
        },
        { merge: false }
      );
    },
  };
}

async function runCli(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const applyRequested = args.has('--apply') && !args.has('--dry-run');
  const dryRun = !applyRequested;

  console.log(
    `[migrate-to-families] Modo: ${dryRun ? 'DRY-RUN (nenhuma escrita será feita)' : 'APPLY (escrita idempotente)'}`
  );
  console.log(`[migrate-to-families] Banco alvo: ${firebaseConfig.firestoreDatabaseId}`);

  const store = createAdminFirestoreStore();
  const summary = await migrateLegacyUsersToFamilies(store, {
    dryRun,
    databaseId: firebaseConfig.firestoreDatabaseId,
  });

  // Output summary without exposing PII/emails
  console.log(
    JSON.stringify(
      {
        dryRun: summary.dryRun,
        databaseId: summary.databaseId,
        legacyUsersScanned: summary.legacyUsersScanned,
        familiesPlanned: summary.familiesPlanned,
        familiesCreated: summary.familiesCreated,
        familiesSkippedExisting: summary.familiesSkippedExisting,
        membersCreated: summary.membersCreated,
        membersSkippedExisting: summary.membersSkippedExisting,
        invitesCreated: summary.invitesCreated,
        invitesSkippedExisting: summary.invitesSkippedExisting,
        modulesCreated: summary.modulesCreated,
        modulesSkippedExisting: summary.modulesSkippedExisting,
        financeDocsCreated: summary.financeDocsCreated,
        financeDocsSkippedExisting: summary.financeDocsSkippedExisting,
        familiesOverFreeLimit: summary.familiesOverFreeLimit,
      },
      null,
      2
    )
  );
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  runCli().catch((err) => {
    console.error('[migrate-to-families] Falha:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
