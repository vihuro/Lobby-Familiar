# Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants (`families/{familyId}` Multi-Tenant RBAC Model)

1. **Verified Identity Gate**: Every read and write operation requires `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.token.email is string`.
2. **Master Gate Membership & Instant Revocation**:
   - Every family lives at `/families/{familyId}` with immutable `ownerId` (creator UID), `plan` (`free | pro | enterprise`), `status` (`active | suspended`), `maxMembers` (plan-driven cap), and `memberCount`.
   - Membership is stored strictly in the subcollection `/families/{familyId}/members/{memberUid}` with `uid == memberUid`, `familyId == familyId`, lowercase verified `email`, `name`, and `role` in `['admin', 'editor', 'viewer']`.
   - Subcollections under `/families/{familyId}/finance/default/{collection}/{docId}` (`meta`, `accounts`, `transactions`, `recurrings`, `installments`, `categories`, `auditNotes`) do **not** store `allowedEmails`. Both `get` and `list` verify active membership directly against `/families/{familyId}/members/{request.auth.uid}` (O(1) path-scoped check per query) and verify `resource.data.familyId == familyId`.
   - Deleting `/families/{familyId}/members/{memberUid}` immediately revokes both `get` and `list` access across all family documents and finance subcollections.
3. **Role-Based Access Control (RBAC)**:
   - `viewer`: read-only (`get` and `list`) on family root, modules, and `finance/default/*`. Cannot write anywhere (except deleting their own non-owner membership document to leave the family).
   - `editor`: full CRUD on `finance/default/*` (`meta`, `accounts`, `transactions`, `recurrings`, `installments`, `categories`, `auditNotes`). Cannot modify `families/{familyId}`, `members/*`, `invites/*`, `modules/*`, or plan/status fields.
   - `admin`: everything `editor` can do, plus updating non-privileged family settings (`familyName`, `profileType`, `onboardingCompleted`), inviting/removing members, and changing member roles — **except** never modifying or removing `ownerId`, and only `ownerId` may grant or revoke the `admin` role.
4. **Expiring Invites & Atomic Acceptance**:
   - Invites live at `/families/{familyId}/invites/{inviteId}` with `expiresAt > request.time`, `acceptedAt: null`, `acceptedBy: null`, and `invitedBy == request.auth.uid`.
   - Invitees can read/list only their own verified-email invites (including via collection-group query `/{path=**}/invites/{inviteId}` restricted to `resource.data.email == callerEmail()`).
   - Accepting an invite requires an atomic batch (`existsAfter`/`getAfter`) that creates `/families/{familyId}/members/{request.auth.uid}` with the **exact** `role` from the invite, sets `acceptedAt == request.time`, `acceptedBy == request.auth.uid`, and increments `families/{familyId}.memberCount` within `maxMembers`. Already-accepted invites are terminally locked (`existing().acceptedAt == null`).
5. **Server-Only Controls & Private Collections**:
   - `plan`, `status`, and `maxMembers` on `/families/{familyId}` cannot be modified by clients (clients may only initialize `plan: "free"`, `status: "active"`, `maxMembers: 5` on family creation).
   - `/families/{familyId}/modules/{moduleId}` is readable by family members and writable **only** by the server (Admin SDK).
   - `/usageMonthly/**` and `/users/**` (and legacy `/familyInvites/**`) are completely denied to all clients via the global default-deny catch-all (`match /{document=**} { allow read, write: if false; }`).
6. **Immutable Fields, Strict Timestamps & Payload Hardening**:
   - `ownerId`, `familyId`, and `createdAt` are immutable after creation.
   - `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
   - Every document validates exact keys (`hasAll` + `hasOnly`), bounded string sizes, valid enums, and `isValidId()` regex (`^[a-zA-Z0-9_\-]+$`, 1..128 chars) on single-document path IDs.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)

1. **Unlinked User Read & List**: User C (not a member of `famA`) attempts `get` and `list` on `/families/famA` and `/families/famA/finance/default/transactions`.
2. **Unverified Email Spoof**: Authenticated user with `email: "member@example.com"` and `email_verified: false` attempts to read `/families/famA`, list invites, or write any document.
3. **Viewer Write Escalation**: Member with `role: "viewer"` attempts `create`, `update`, or `delete` on `/families/famA/finance/default/transactions/tx-1` or `/families/famA/finance/default/accounts/acc-1`.
4. **Editor Privilege Escalation**: Member with `role: "editor"` attempts to modify `/families/famA/members/*`, create `/families/famA/invites/*`, update `/families/famA` (`plan`, `familyName`, `maxMembers`), or write `/families/famA/modules/finance`.
5. **Instant Revocation on Removal (`get` & `list`)**: After `/families/famA/members/uidB` is deleted, User B immediately attempts `get` on `/families/famA/finance/default/transactions/tx-1` and `list` on `/families/famA/finance/default/transactions` — both must fail immediately.
6. **Immutable `ownerId` Tampering**: Family owner (User A) attempts to update `/families/famA` changing `ownerId` to `"uidOther"`.
7. **Server-Only Collections (`usageMonthly` & `users`)**: Any authenticated user (including family owner) attempts `get`, `list`, or `write` on `/usageMonthly/{docId}` or `/users/{uid}`.
8. **Shadow Field Injection**: Family admin/editor attempts to inject extra fields (`{ isAdmin: true }` or `{ role: "admin" }`) into `/families/famA` or `/families/famA/finance/default/accounts/acc-1`.
9. **Timestamp Forgery & Mutation**: User attempts to create a transaction with a forged `createdAt` (`Timestamp(2020-01-01)`) instead of `request.time`, or updates an existing transaction modifying `createdAt`.
10. **ID Poisoning**: User attempts to create a document with an invalid ID containing disallowed characters (`"tx$evil!id"`) or exceeding 128 characters (`"a".repeat(200)`).
11. **Plan Member Limit & Oversized List Overflow**: Family admin on `plan: "free"` (`maxMembers: 5`, `memberCount: 5`) attempts to create a 6th invite, accept a 6th member exceeding `maxMembers`, or inject an oversized `memberEmails` array onto `/families/famA`.
12. **Cross-Family Isolation**: User B is a valid `admin` of `famB`, and attempts to `get`, `list`, or `write` documents in `/families/famA/finance/default/transactions` (or spoof `familyId: "famB"` inside `/families/famA/...`).
