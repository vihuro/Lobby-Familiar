/**
 * Teste de unidade da migração scripts/migrate-to-families.ts:
 * verifica --dry-run (0 escritas), remoção de allowedEmails/ownerId,
 * criação de families/{familyId}, members, invites, modules e idempotência
 * (rodar duas vezes não duplica nenhum documento).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  migrateLegacyUsersToFamilies,
  type AuthUserLookup,
  type LegacyInviteRecord,
  type LegacyUserRecord,
  type MigrationStore,
} from '../../scripts/migrate-to-families.ts';

function createInMemoryStore(seed: {
  users: LegacyUserRecord[];
  invites: LegacyInviteRecord[];
  authUsers: AuthUserLookup[];
}) {
  const docs = new Map<string, Record<string, unknown>>();
  let writeCount = 0;

  const store: MigrationStore = {
    async listLegacyUsers() {
      return seed.users;
    },
    async listLegacyInvites() {
      return seed.invites;
    },
    async lookupAuthUserByEmail(email: string) {
      return seed.authUsers.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
    },
    async lookupAuthUserByUid(uid: string) {
      return seed.authUsers.find((u) => u.uid === uid) ?? null;
    },
    async docExists(path: string) {
      return docs.has(path);
    },
    async setDoc(path: string, data: Record<string, unknown>) {
      docs.set(path, data);
      writeCount += 1;
    },
  };

  return {
    store,
    docs,
    getWriteCount: () => writeCount,
  };
}

describe('scripts/migrate-to-families.ts — dry-run e idempotência', () => {
  const sampleSeed = {
    users: [
      {
        uid: 'uid_owner_1',
        data: {
          ownerId: 'uid_owner_1',
          familyName: 'Família Silva',
          profileType: 'PF_PJ',
          onboardingCompleted: true,
          memberEmails: ['dono@example.com', 'conjuge@example.com', 'convidado@example.com'],
        },
        subcollections: {
          meta: [
            {
              id: 'initialized',
              data: {
                ownerId: 'uid_owner_1',
                allowedEmails: ['dono@example.com', 'conjuge@example.com'],
                key: 'initialized',
                value: 'true',
              },
            },
          ],
          accounts: [
            {
              id: 'acc_1',
              data: {
                ownerId: 'uid_owner_1',
                allowedEmails: ['dono@example.com', 'conjuge@example.com'],
                label: 'Nubank',
                value: 2500,
              },
            },
          ],
          transactions: [
            {
              id: 'tx_1',
              data: {
                ownerId: 'uid_owner_1',
                allowedEmails: ['dono@example.com', 'conjuge@example.com'],
                desc: 'Mercado',
                val: 320,
              },
            },
          ],
          recurrings: [],
          installments: [],
          categories: [],
          auditNotes: [],
        },
      },
    ],
    invites: [
      {
        id: 'inv_legacy_1',
        data: {
          ownerId: 'uid_owner_1',
          email: 'convidado@example.com',
          memberName: 'Maria Convidada',
        },
      },
    ],
    authUsers: [
      { uid: 'uid_owner_1', email: 'dono@example.com', displayName: 'João Dono' },
      { uid: 'uid_spouse_1', email: 'conjuge@example.com', displayName: 'Ana Cônjuge' },
    ],
  };

  it('modo --dry-run planeja tudo sem gravar nenhum documento', async () => {
    const mem = createInMemoryStore(sampleSeed);
    const summary = await migrateLegacyUsersToFamilies(mem.store, { dryRun: true });

    assert.equal(summary.dryRun, true);
    assert.equal(mem.getWriteCount(), 0);
    assert.equal(mem.docs.size, 0);
    assert.equal(summary.familiesCreated, 1);
    assert.equal(summary.membersCreated, 2); // dono (admin) + cônjuge já existente no Auth (editor)
    assert.equal(summary.invitesCreated, 1); // convidado ainda sem conta Auth
    assert.equal(summary.modulesCreated, 1);
    assert.equal(summary.financeDocsCreated, 3);
  });

  it('rodar duas vezes em modo apply é 100% idempotente e remove allowedEmails/ownerId', async () => {
    const mem = createInMemoryStore(sampleSeed);

    const first = await migrateLegacyUsersToFamilies(mem.store, { dryRun: false });
    const writesAfterFirst = mem.getWriteCount();
    assert.equal(first.familiesCreated, 1);
    assert.equal(first.membersCreated, 2);
    assert.equal(first.invitesCreated, 1);
    assert.equal(first.modulesCreated, 1);
    assert.equal(first.financeDocsCreated, 3);
    assert.equal(writesAfterFirst, 8);

    // Verifica estrutura migrada
    const familyDoc = mem.docs.get('families/uid_owner_1');
    assert.ok(familyDoc);
    assert.equal(familyDoc.ownerId, 'uid_owner_1');
    assert.equal(familyDoc.plan, 'free');
    assert.equal(familyDoc.status, 'active');
    assert.equal(familyDoc.memberCount, 2);

    const ownerMember = mem.docs.get('families/uid_owner_1/members/uid_owner_1');
    assert.equal(ownerMember?.role, 'admin');
    const spouseMember = mem.docs.get('families/uid_owner_1/members/uid_spouse_1');
    assert.equal(spouseMember?.role, 'editor');

    const migratedTx = mem.docs.get('families/uid_owner_1/finance/default/transactions/tx_1');
    assert.ok(migratedTx);
    assert.equal(migratedTx.familyId, 'uid_owner_1');
    assert.equal('allowedEmails' in migratedTx, false);
    assert.equal('ownerId' in migratedTx, false);

    // Segunda execução: zero escritas novas, zero duplicatas
    const second = await migrateLegacyUsersToFamilies(mem.store, { dryRun: false });
    assert.equal(mem.getWriteCount(), writesAfterFirst);
    assert.equal(second.familiesCreated, 0);
    assert.equal(second.familiesSkippedExisting, 1);
    assert.equal(second.membersCreated, 0);
    assert.equal(second.membersSkippedExisting, 2);
    assert.equal(second.invitesCreated, 0);
    assert.equal(second.invitesSkippedExisting, 1);
    assert.equal(second.modulesCreated, 0);
    assert.equal(second.modulesSkippedExisting, 1);
    assert.equal(second.financeDocsCreated, 0);
    assert.equal(second.financeDocsSkippedExisting, 3);
  });
});
