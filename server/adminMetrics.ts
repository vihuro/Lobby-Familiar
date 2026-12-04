import { getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

/**
 * Contagens de famílias e membros, usando o Admin SDK (ignora as regras).
 * Não retorna valores financeiros nem os e-mails das famílias.
 */
export async function getFamilyMetrics() {
  const db = getFirestore(getApp(), firebaseConfig.firestoreDatabaseId);
  const snap = await db.collection('users').get();

  let families = 0;
  let onboarded = 0;
  let totalMembers = 0;
  const sizeDistribution: Record<string, number> = {};

  snap.forEach((doc) => {
    const d = doc.data();
    families += 1;
    if (d.onboardingCompleted === true) onboarded += 1;
    const size = Array.isArray(d.memberEmails) ? d.memberEmails.length : 1;
    totalMembers += size;
    sizeDistribution[String(size)] = (sizeDistribution[String(size)] || 0) + 1;
  });

  return {
    families,
    familiesOnboarded: onboarded,
    totalMembers,
    averageMembersPerFamily: families ? Number((totalMembers / families).toFixed(2)) : 0,
    sizeDistribution,
  };
}
