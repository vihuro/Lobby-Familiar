/**
 * Testes automatizados das regras do Firestore (tarefa-001).
 * Cobre todos os 12 ataques de security_spec.md + casos positivos de papéis, convites e revogação.
 *
 * Execução com emulador do Firebase:
 *   firebase emulators:exec --only firestore "npx tsx --test tests/rules/firestore.rules.test.ts"
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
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
} from 'firebase/firestore';

const PROJECT_ID = 'gen-lang-client-0863734228';
const RULES_PATH = resolve(process.cwd(), 'firestore.rules');

const FAM_A = 'fam_alpha';
const FAM_B = 'fam_beta';

const OWNER_A = { uid: 'uid_owner_a', email: 'owner.a@example.com' };
const EDITOR_A = { uid: 'uid_editor_a', email: 'editor.a@example.com' };
const VIEWER_A = { uid: 'uid_viewer_a', email: 'viewer.a@example.com' };
const OWNER_B = { uid: 'uid_owner_b', email: 'owner.b@example.com' };
const OUTSIDER = { uid: 'uid_outsider', email: 'outsider@example.com' };
const INVITEE = { uid: 'uid_invitee', email: 'invitee@example.com' };

let testEnv: RulesTestEnvironment;

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 8080 };
}

function validTxPayload(familyId: string, createdAt: unknown = serverTimestamp()) {
  return {
    familyId,
    data: '04/12/2026',
    cashDateIso: '2026-12-04',
    comp: 'Dezembro/2026',
    compKey: '2026-12',
    desc: 'Supermercado',
    tipo: 'Despesa',
    movementKind: 'expense',
    transferGroupId: '',
    accountId: 'acc_1',
    counterpartyAccountId: '',
    cat: 'Alimentação',
    catEnum: 'ALIMENTACAO',
    val: 150.5,
    ent: 'PF',
    via: 'Nubank',
    viaEnum: 'NUBANK',
    conta: 'Nubank',
    formaPagamento: 'Débito',
    isCartao: false,
    status: 'Confirmado',
    statusEnum: 'CONFIRMADO',
    origem: 'MANUAL',
    recurringId: '',
    installmentId: '',
    obs: '',
    obsLimpa: '',
    autor: 'Owner A',
    atualizadoPor: 'Owner A',
    createdAt,
    updatedAt: serverTimestamp(),
  };
}

function validAccountPayload(familyId: string) {
  return {
    familyId,
    label: 'Conta Principal',
    institution: 'Nubank',
    entity: 'PF',
    category: 'Conta Corrente',
    value: 1000,
    openingBalance: 1000,
    balanceMode: 'manual',
    detail: 'Conta da família',
    updatedAtText: '04/12/2026 10:00',
    updatedBy: 'Owner A',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

async function seedFixtures(): Promise<void> {
  const now = Timestamp.now();
  const future = Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const past = Timestamp.fromDate(new Date(Date.now() - 24 * 60 * 60 * 1000));

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    // Family A (owner + editor + viewer = 3 members, plan free maxMembers 5)
    await setDoc(doc(db, 'families', FAM_A), {
      ownerId: OWNER_A.uid,
      familyName: 'Família Alpha',
      profileType: 'PF',
      onboardingCompleted: true,
      plan: 'free',
      status: 'active',
      maxMembers: 5,
      memberCount: 3,
      lastRemovedMemberUid: '',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'members', OWNER_A.uid), {
      uid: OWNER_A.uid,
      familyId: FAM_A,
      email: OWNER_A.email,
      name: 'Owner A',
      role: 'admin',
      inviteId: '',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'members', EDITOR_A.uid), {
      uid: EDITOR_A.uid,
      familyId: FAM_A,
      email: EDITOR_A.email,
      name: 'Editor A',
      role: 'editor',
      inviteId: 'inv_editor_a',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'members', VIEWER_A.uid), {
      uid: VIEWER_A.uid,
      familyId: FAM_A,
      email: VIEWER_A.email,
      name: 'Viewer A',
      role: 'viewer',
      inviteId: 'inv_viewer_a',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'modules', 'finance'), {
      enabled: true,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'), {
      ...validTxPayload(FAM_A, now),
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'finance', 'default', 'accounts', 'acc_1'), {
      ...validAccountPayload(FAM_A),
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'invites', 'inv_valid'), {
      familyId: FAM_A,
      ownerId: OWNER_A.uid,
      ownerName: 'Owner A',
      familyName: 'Família Alpha',
      memberName: 'Convidado',
      email: INVITEE.email,
      role: 'viewer',
      invitedBy: OWNER_A.uid,
      expiresAt: future,
      acceptedAt: null,
      acceptedBy: null,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_A, 'invites', 'inv_expired'), {
      familyId: FAM_A,
      ownerId: OWNER_A.uid,
      ownerName: 'Owner A',
      familyName: 'Família Alpha',
      memberName: 'Expirado',
      email: INVITEE.email,
      role: 'viewer',
      invitedBy: OWNER_A.uid,
      expiresAt: past,
      acceptedAt: null,
      acceptedBy: null,
      createdAt: now,
      updatedAt: now,
    });

    // Family B (for cross-family isolation test)
    await setDoc(doc(db, 'families', FAM_B), {
      ownerId: OWNER_B.uid,
      familyName: 'Família Beta',
      profileType: 'PF',
      onboardingCompleted: true,
      plan: 'free',
      status: 'active',
      maxMembers: 5,
      memberCount: 1,
      lastRemovedMemberUid: '',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'families', FAM_B, 'members', OWNER_B.uid), {
      uid: OWNER_B.uid,
      familyId: FAM_B,
      email: OWNER_B.email,
      name: 'Owner B',
      role: 'admin',
      inviteId: '',
      createdAt: now,
      updatedAt: now,
    });

    // Private server-only collections: usageMonthly and legacy users
    await setDoc(doc(db, 'usageMonthly', 'hash_owner_a_2026_12'), {
      email: OWNER_A.email,
      month: '2026-12',
      count: 3,
      features: { statements: 3 },
      lastSeenAt: now,
    });
    await setDoc(doc(db, 'users', OWNER_A.uid), {
      ownerId: OWNER_A.uid,
      familyName: 'Legacy Alpha',
      onboardingCompleted: true,
      memberEmails: [OWNER_A.email],
      createdAt: now,
      updatedAt: now,
    });
  });
}

function authedDb(user: { uid: string; email: string }, emailVerified = true) {
  return testEnv
    .authenticatedContext(user.uid, {
      email: user.email,
      email_verified: emailVerified,
    })
    .firestore();
}

describe('Firestore Security Rules — families/{familyId} (12 ataques + RBAC)', () => {
  before(async () => {
    const { host, port } = parseEmulatorHost();
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host,
        port,
        rules: readFileSync(RULES_PATH, 'utf8'),
      },
    });
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtures();
  });

  it('Ataque 1: usuário sem vínculo não lê nem lista dados de uma família', async () => {
    const db = authedDb(OUTSIDER);
    await assertFails(getDoc(doc(db, 'families', FAM_A)));
    await assertFails(
      getDoc(doc(db, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertFails(
      getDocs(
        query(
          collection(db, 'families', FAM_A, 'finance', 'default', 'transactions'),
          where('familyId', '==', FAM_A)
        )
      )
    );
  });

  it('Ataque 2: e-mail não verificado não acessa nada', async () => {
    const unverifiedOwnerDb = authedDb(OWNER_A, false);
    await assertFails(getDoc(doc(unverifiedOwnerDb, 'families', FAM_A)));
    await assertFails(
      getDoc(doc(unverifiedOwnerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertFails(
      setDoc(
        doc(unverifiedOwnerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_new'),
        validTxPayload(FAM_A)
      )
    );
    const unverifiedInviteeDb = authedDb(INVITEE, false);
    await assertFails(getDoc(doc(unverifiedInviteeDb, 'families', FAM_A, 'invites', 'inv_valid')));
  });

  it('Ataque 3: membro viewer lê e lista, mas não escreve nada', async () => {
    const viewerDb = authedDb(VIEWER_A);
    await assertSucceeds(
      getDoc(doc(viewerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(viewerDb, 'families', FAM_A, 'finance', 'default', 'transactions'),
          where('familyId', '==', FAM_A)
        )
      )
    );
    await assertFails(
      setDoc(
        doc(viewerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_viewer_write'),
        validTxPayload(FAM_A)
      )
    );
    await assertFails(
      updateDoc(doc(viewerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'), {
        desc: 'Tentativa viewer',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      deleteDoc(doc(viewerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
  });

  it('Ataque 4: membro editor escreve em finance, mas não altera membros, convites, plano nem módulos', async () => {
    const editorDb = authedDb(EDITOR_A);
    await assertSucceeds(
      setDoc(
        doc(editorDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_editor_ok'),
        validTxPayload(FAM_A)
      )
    );
    await assertFails(
      updateDoc(doc(editorDb, 'families', FAM_A, 'members', VIEWER_A.uid), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(editorDb, 'families', FAM_A, 'invites', 'inv_from_editor'), {
        familyId: FAM_A,
        ownerId: OWNER_A.uid,
        ownerName: 'Editor A',
        familyName: 'Família Alpha',
        memberName: 'Novo',
        email: 'novo@example.com',
        role: 'viewer',
        invitedBy: EDITOR_A.uid,
        expiresAt: Timestamp.fromDate(new Date(Date.now() + 86400_000)),
        acceptedAt: null,
        acceptedBy: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(editorDb, 'families', FAM_A), {
        plan: 'pro',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(editorDb, 'families', FAM_A, 'modules', 'finance'), {
        enabled: false,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('Ataque 5: remoção de membro bloqueia get e list imediatamente', async () => {
    const editorDb = authedDb(EDITOR_A);
    const ownerDb = authedDb(OWNER_A);

    // Antes da remoção: editor consegue get e list
    await assertSucceeds(
      getDoc(doc(editorDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(editorDb, 'families', FAM_A, 'finance', 'default', 'transactions'),
          where('familyId', '==', FAM_A)
        )
      )
    );

    // Dono remove editor
    await assertSucceeds(deleteDoc(doc(ownerDb, 'families', FAM_A, 'members', EDITOR_A.uid)));

    // Imediatamente após a remoção: get e list são negados sem atualizar nenhum documento de finance
    await assertFails(
      getDoc(doc(editorDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertFails(
      getDocs(
        query(
          collection(editorDb, 'families', FAM_A, 'finance', 'default', 'transactions'),
          where('familyId', '==', FAM_A)
        )
      )
    );
  });

  it('Ataque 6: dono não consegue trocar o próprio ownerId nem alterar plan', async () => {
    const ownerDb = authedDb(OWNER_A);
    await assertFails(
      updateDoc(doc(ownerDb, 'families', FAM_A), {
        ownerId: OWNER_B.uid,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'families', FAM_A), {
        plan: 'enterprise',
        maxMembers: 50,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('Ataque 7: cliente não lê nem escreve usageMonthly nem users direto', async () => {
    const ownerDb = authedDb(OWNER_A);
    await assertFails(getDoc(doc(ownerDb, 'usageMonthly', 'hash_owner_a_2026_12')));
    await assertFails(getDocs(collection(ownerDb, 'usageMonthly')));
    await assertFails(
      setDoc(doc(ownerDb, 'usageMonthly', 'hash_owner_a_2026_12'), { count: 0 })
    );
    await assertFails(getDoc(doc(ownerDb, 'users', OWNER_A.uid)));
    await assertFails(getDocs(collection(ownerDb, 'users')));
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_A.uid), { ownerId: OWNER_A.uid })
    );
  });

  it('Ataque 8: campos extras (isAdmin, role em documentos de dados) são negados', async () => {
    const ownerDb = authedDb(OWNER_A);
    await assertFails(
      setDoc(doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'accounts', 'acc_shadow'), {
        ...validAccountPayload(FAM_A),
        isAdmin: true,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_shadow'), {
        ...validTxPayload(FAM_A),
        role: 'admin',
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'families', FAM_A), {
        familyName: 'Alterada',
        isAdmin: true,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('Ataque 9: createdAt não pode ser forjado na criação nem alterado em update', async () => {
    const ownerDb = authedDb(OWNER_A);
    const forgedTime = Timestamp.fromDate(new Date('2020-01-01T00:00:00Z'));
    await assertFails(
      setDoc(
        doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_forged_ts'),
        validTxPayload(FAM_A, forgedTime)
      )
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'), {
        createdAt: forgedTime,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('Ataque 10: IDs inválidos são negados', async () => {
    const ownerDb = authedDb(OWNER_A);
    await assertFails(
      setDoc(
        doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx$evil!id'),
        validTxPayload(FAM_A)
      )
    );
    await assertFails(
      setDoc(
        doc(ownerDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'a'.repeat(200)),
        validTxPayload(FAM_A)
      )
    );
  });

  it('Ataque 11: limites acima do plano e listas indevidas são negados', async () => {
    // Seta família A com capacidade cheia (memberCount == maxMembers == 5)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'families', FAM_A), {
        memberCount: 5,
        maxMembers: 5,
      });
    });

    const ownerDb = authedDb(OWNER_A);
    await assertFails(
      setDoc(doc(ownerDb, 'families', FAM_A, 'invites', 'inv_6th_person'), {
        familyId: FAM_A,
        ownerId: OWNER_A.uid,
        ownerName: 'Owner A',
        familyName: 'Família Alpha',
        memberName: 'Sexto Membro',
        email: 'sexto@example.com',
        role: 'viewer',
        invitedBy: OWNER_A.uid,
        expiresAt: Timestamp.fromDate(new Date(Date.now() + 86400_000)),
        acceptedAt: null,
        acceptedBy: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Convidado tentando aceitar convite quando família já está cheia (6º membro)
    const inviteeDb = authedDb(INVITEE);
    const overCapBatch = writeBatch(inviteeDb);
    overCapBatch.set(doc(inviteeDb, 'families', FAM_A, 'members', INVITEE.uid), {
      uid: INVITEE.uid,
      familyId: FAM_A,
      email: INVITEE.email,
      name: 'Convidado',
      role: 'viewer',
      inviteId: 'inv_valid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    overCapBatch.update(doc(inviteeDb, 'families', FAM_A, 'invites', 'inv_valid'), {
      acceptedAt: serverTimestamp(),
      acceptedBy: INVITEE.uid,
      updatedAt: serverTimestamp(),
    });
    overCapBatch.update(doc(inviteeDb, 'families', FAM_A), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(overCapBatch.commit());

    // Injeção de array memberEmails acima do limite no documento raiz
    await assertFails(
      updateDoc(doc(ownerDb, 'families', FAM_A), {
        memberEmails: [
          'a@ex.com',
          'b@ex.com',
          'c@ex.com',
          'd@ex.com',
          'e@ex.com',
          'f@ex.com',
        ],
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('Ataque 12: membro/admin da família B não acessa nem grava documentos da família A', async () => {
    const ownerBDb = authedDb(OWNER_B);
    await assertFails(getDoc(doc(ownerBDb, 'families', FAM_A)));
    await assertFails(
      getDoc(doc(ownerBDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertFails(
      getDocs(
        query(
          collection(ownerBDb, 'families', FAM_A, 'finance', 'default', 'transactions'),
          where('familyId', '==', FAM_A)
        )
      )
    );
    await assertFails(
      setDoc(
        doc(ownerBDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_cross'),
        validTxPayload(FAM_B)
      )
    );
  });

  it('Fluxo positivo: convidado aceita convite válido atomicamente e convite expirado é negado', async () => {
    const inviteeDb = authedDb(INVITEE);

    // Tentativa de aceitar convite expirado deve falhar
    const expiredBatch = writeBatch(inviteeDb);
    expiredBatch.set(doc(inviteeDb, 'families', FAM_A, 'members', INVITEE.uid), {
      uid: INVITEE.uid,
      familyId: FAM_A,
      email: INVITEE.email,
      name: 'Convidado',
      role: 'viewer',
      inviteId: 'inv_expired',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    expiredBatch.update(doc(inviteeDb, 'families', FAM_A, 'invites', 'inv_expired'), {
      acceptedAt: serverTimestamp(),
      acceptedBy: INVITEE.uid,
      updatedAt: serverTimestamp(),
    });
    expiredBatch.update(doc(inviteeDb, 'families', FAM_A), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(expiredBatch.commit());

    // Tentativa de escalar papel (viewer -> admin) ao aceitar convite válido deve falhar
    const escalatedBatch = writeBatch(inviteeDb);
    escalatedBatch.set(doc(inviteeDb, 'families', FAM_A, 'members', INVITEE.uid), {
      uid: INVITEE.uid,
      familyId: FAM_A,
      email: INVITEE.email,
      name: 'Convidado',
      role: 'admin',
      inviteId: 'inv_valid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    escalatedBatch.update(doc(inviteeDb, 'families', FAM_A, 'invites', 'inv_valid'), {
      acceptedAt: serverTimestamp(),
      acceptedBy: INVITEE.uid,
      updatedAt: serverTimestamp(),
    });
    escalatedBatch.update(doc(inviteeDb, 'families', FAM_A), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertFails(escalatedBatch.commit());

    // Aceite atômico válido com o papel exato do convite (viewer)
    const validBatch = writeBatch(inviteeDb);
    validBatch.set(doc(inviteeDb, 'families', FAM_A, 'members', INVITEE.uid), {
      uid: INVITEE.uid,
      familyId: FAM_A,
      email: INVITEE.email,
      name: 'Convidado',
      role: 'viewer',
      inviteId: 'inv_valid',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    validBatch.update(doc(inviteeDb, 'families', FAM_A, 'invites', 'inv_valid'), {
      acceptedAt: serverTimestamp(),
      acceptedBy: INVITEE.uid,
      updatedAt: serverTimestamp(),
    });
    validBatch.update(doc(inviteeDb, 'families', FAM_A), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(validBatch.commit());

    // Agora convidado lê finance como viewer, mas não escreve
    await assertSucceeds(
      getDoc(doc(inviteeDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_1'))
    );
    await assertFails(
      setDoc(
        doc(inviteeDb, 'families', FAM_A, 'finance', 'default', 'transactions', 'tx_after_join'),
        validTxPayload(FAM_A)
      )
    );
  });
});
