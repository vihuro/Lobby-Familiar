import { getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

/**
 * Contagens de famílias e membros, usando o Admin SDK (ignora as regras).
 * Não retorna valores financeiros nem os e-mails das famílias.
 */
export async function getFamilyMetrics() {
  const db = getFirestore(getApp(), firebaseConfig.firestoreDatabaseId);
  // Modelo atual: uma família por documento em `families/{familyId}`.
  // `memberCount` é mantido pelo cliente; ver docs/ai-studio/relatorios/tarefa-001.md.
  const snap = await db.collection('families').get();

  let families = 0;
  let onboarded = 0;
  let totalMembers = 0;
  const sizeDistribution: Record<string, number> = {};
  const planDistribution: Record<string, number> = {};

  snap.forEach((doc) => {
    const d = doc.data();
    families += 1;
    if (d.onboardingCompleted === true) onboarded += 1;
    const size = Number.isFinite(Number(d.memberCount)) && Number(d.memberCount) > 0 ? Number(d.memberCount) : 1;
    totalMembers += size;
    sizeDistribution[String(size)] = (sizeDistribution[String(size)] || 0) + 1;
    const plan = typeof d.plan === 'string' ? d.plan : 'free';
    planDistribution[plan] = (planDistribution[plan] || 0) + 1;
  });

  return {
    families,
    familiesOnboarded: onboarded,
    totalMembers,
    averageMembersPerFamily: families ? Number((totalMembers / families).toFixed(2)) : 0,
    sizeDistribution,
    planDistribution,
  };
}
