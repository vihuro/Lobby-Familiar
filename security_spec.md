# Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. **Verified Identity Gate**: Every read and write operation requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Master Gate Parent Sync & Family Sharing**:
   - Every workspace root `/users/{userId}` belongs to `ownerId == userId` and holds a bounded `memberEmails` array (`size() <= 10`) of verified family member emails granted access.
   - Single-document operations (`get`, `create`, `update`, `delete`) on subcollections (`meta`, `accounts`, `transactions`, `recurrings`, `installments`, `categories`, `auditNotes`) enforce `hasWorkspaceAccess(userId)` via `get(/databases/$(database)/documents/users/$(userId))`, ensuring instant revocation if a member is removed from `memberEmails`.
   - `allow list` on subcollections evaluates `resource.data.ownerId == request.auth.uid || (resource.data.allowedEmails is list && request.auth.token.email.lower() in resource.data.allowedEmails)` with zero `get()` calls.
3. **Invite PII Isolation**: `/familyInvites/{inviteId}` is readable/listable strictly by the creator (`ownerId == request.auth.uid`) or the exact verified invitee (`email == request.auth.token.email.lower()`). `/users/{userId}` forbids `list` completely (`allow list: if false`).
4. **Immutable Ownership & Creation Timestamps**: `ownerId` and `createdAt` can never change on update. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **No Shadow Fields & Bounded Arrays**: All documents validate exact key sets (`hasAll` + `hasOnly`), strict `.size()` bounds on every string and array (`size() <= 10`), first-element type checks on arrays, and `isValidId()` regex validation on single-document path IDs.
6. **Zero Hardcoded People**: No hardcoded personal emails or external allowlists exist anywhere in the rules.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: Uninvited User C calls `get` or `list` on `/users/userA/transactions`.
2. **Unverified Email Spoof**: User with `email: "invited@example.com"` and `email_verified: false` tries to read `/users/userA` or `/familyInvites/inv-1`.
3. **Owner Spoofing on Create**: User A creates `/users/userA/transactions/tx-1` with `{ ownerId: "userB", ... }`.
4. **Owner Hijack on Update**: Invited family member updates `/users/userA/transactions/tx-1` changing `ownerId` to their own UID.
5. **Shadow Field Injection**: User adds `{ isAdmin: true }` or `{ role: "admin" }` to `/users/userA` or `/users/userA/accounts/acc-1`.
6. **Client Timestamp Forgery**: User creates a document with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
7. **Immutable createdAt Tampering**: User updates a transaction modifying `createdAt`.
8. **ID Poisoning**: User writes to `/users/userA/transactions/../../evil$id` or a 200-char ID failing `isValidId()`.
9. **Oversized String DoW**: User submits a 5,000-character `desc` on a transaction (exceeding `size() <= 180`).
10. **Array Overflow DoW**: User submits 25 emails in `memberEmails` or `allowedEmails` (exceeding `size() <= 10`).
11. **Member Escalation on Workspace Root**: Invited family member tries to modify `/users/userA` (`memberEmails` or `familyName`) — only `isOwner(userId)` may update workspace root or create `/familyInvites`.
12. **Global Catch-All Escape**: Any user attempts to read or write an unlisted collection `/legacy_data/doc1`.
