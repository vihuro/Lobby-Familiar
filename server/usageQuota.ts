import crypto from 'node:crypto';
import { getApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

/** Limite mensal de extratos analisados por conta Google. */
export const STATEMENT_MONTHLY_LIMIT = 10;

// Coleção só é acessada pelo Admin SDK no servidor. As regras do Firestore
// negam tudo por padrão, então o cliente não consegue ler nem alterar o contador.
const USAGE_COLLECTION = 'usageMonthly';

/** Mês de referência no fuso de São Paulo, no formato AAAA-MM. */
export function currentMonthKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '0000';
  const month = parts.find((p) => p.type === 'month')?.value ?? '00';
  return `${year}-${month}`;
}

/** ID do documento sem expor o e-mail em texto puro. */
export function usageDocId(email: string, month: string): string {
  return crypto
    .createHash('sha256')
    .update(`${email.trim().toLowerCase()}|${month}`)
    .digest('hex');
}

/** Regra pura: decide se `count` novos extratos cabem no limite. */
export function decideReservation(
  used: number,
  count: number,
  limit: number = STATEMENT_MONTHLY_LIMIT
): { allowed: boolean; used: number; limit: number } {
  if (used + count > limit) {
    return { allowed: false, used, limit };
  }
  return { allowed: true, used: used + count, limit };
}

function usageDb() {
  return getFirestore(getApp(), firebaseConfig.firestoreDatabaseId);
}

/**
 * Reserva `count` extratos no mês atual de forma atômica.
 * Se não couber no limite, nada é gravado.
 */
export async function reserveStatementQuota(
  email: string,
  count: number
): Promise<{ allowed: boolean; used: number; limit: number; month: string }> {
  const month = currentMonthKey();
  const db = usageDb();
  const ref = db.collection(USAGE_COLLECTION).doc(usageDocId(email, month));

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? Number(snap.get('count')) || 0 : 0;
    const decision = decideReservation(current, count);
    if (decision.allowed) {
      tx.set(
        ref,
        { count: decision.used, month, email: email.trim().toLowerCase(), updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    }
    return { ...decision, month };
  });
}

/** Devolve extratos reservados quando a análise falha (não cobra por erro). */
export async function releaseStatementQuota(
  email: string,
  count: number
): Promise<void> {
  if (count <= 0) return;
  const month = currentMonthKey();
  const db = usageDb();
  const ref = db.collection(USAGE_COLLECTION).doc(usageDocId(email, month));

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current = Number(snap.get('count')) || 0;
    tx.set(
      ref,
      {
        count: Math.max(0, current - count),
        month,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

export type AiFeature = 'receipt' | 'voice' | 'onboarding_chat' | 'statements' | 'summary';

/** Conta uso de cada recurso de IA por conta e mês (para o painel interno). */
export async function recordFeatureUse(email: string, feature: AiFeature): Promise<void> {
  const month = currentMonthKey();
  const ref = usageDb().collection(USAGE_COLLECTION).doc(usageDocId(email, month));
  await ref.set(
    {
      month,
      email: email.trim().toLowerCase(),
      features: { [feature]: FieldValue.increment(1) },
      lastSeenAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

/** Resumo do mês: contas ativas, extratos analisados e chamadas por recurso. */
export async function getMonthlyUsageMetrics(month: string) {
  const snap = await usageDb()
    .collection(USAGE_COLLECTION)
    .where('month', '==', month)
    .get();

  const features: Record<string, number> = {};
  let statementsAnalyzed = 0;
  const accounts: Array<{ email: string; statements: number; features: Record<string, number> }> = [];

  snap.forEach((doc) => {
    const d = doc.data();
    const accountFeatures: Record<string, number> = {};
    for (const [key, value] of Object.entries((d.features as Record<string, unknown>) || {})) {
      const n = Number(value) || 0;
      accountFeatures[key] = n;
      features[key] = (features[key] || 0) + n;
    }
    const statements = Number(d.count) || 0;
    statementsAnalyzed += statements;
    accounts.push({
      email: typeof d.email === 'string' ? d.email : '(sem e-mail)',
      statements,
      features: accountFeatures,
    });
  });

  accounts.sort((a, b) => a.email.localeCompare(b.email));
  return {
    month,
    activeAccounts: accounts.length,
    statementsAnalyzed,
    aiCallsByFeature: features,
    accounts,
  };
}
