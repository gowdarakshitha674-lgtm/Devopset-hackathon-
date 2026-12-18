# NOVEXA Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership**: Every document in `users`, `problems`, `analyses`, `conversations`, `conversations/{id}/messages`, and `savedSolutions` belongs to a single authenticated `userId` matching `request.auth.uid`.
2. **PII Isolation**: `users/{userId}` holds `email` and is readable (`get`) only by the owner (`request.auth.uid == userId`). Collection-wide `list` on `users` is unconditionally denied (`allow list: if false`).
3. **Master Gate Relational Integrity**:
   - An `Analysis` cannot be created unless its referenced `problemId` exists (or is created atomically in the same batch via `existsAfter`) and belongs to `request.auth.uid`.
   - A `ConversationMessage` cannot be read, created, or deleted unless the parent `conversations/{conversationId}` document exists and belongs to `request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `userId` and `createdAt` cannot be modified after creation. `createdAt == request.time` on creation and `updatedAt == request.time` on update.
5. **Bounded Payloads & Safe IDs**: All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars). All strings and arrays have explicit `.size()` ceilings to prevent resource exhaustion.

## 2. Adversarial Test Matrix ("Dirty Dozen" Payloads)
1. **Unauthenticated Read**: Read `/problems/prob_1` without `request.auth` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Get**: User B tries to `get` `/users/userA` or `/analyses/anal_A` -> `PERMISSION_DENIED`.
3. **Cross-Tenant List Scraping**: User B tries `list` on `/problems` without filtering `userId == userB` -> `PERMISSION_DENIED`.
4. **Users Collection Enumeration**: Any authenticated user tries `list` on `/users` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: User A tries to create `/problems/prob_2` with `userId: "userB"` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: User A creates `/users/userA` with an unexpected `isAdmin: true` ghost key -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User A tries to create `/problems/../../etc/passwd` or a 500-char ID -> `PERMISSION_DENIED`.
8. **Orphaned Analysis**: User A tries to create `/analyses/a1` referencing a non-existent `problemId` or a `problemId` owned by User B -> `PERMISSION_DENIED`.
9. **Orphaned/Hijacked Chat Message**: User B tries to write to `/conversations/convA/messages/m1` where `convA` belongs to User A -> `PERMISSION_DENIED`.
10. **Timestamp Backdating**: User A creates `/savedSolutions/s1` with a past client timestamp instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
11. **Immutable Field Mutation**: User A updates `/users/userA` changing `email` or `createdAt` -> `PERMISSION_DENIED`.
12. **Array / Payload Overflow**: User A creates `/analyses/a1` with 25 challenges (`> 20`) or a 50KB title -> `PERMISSION_DENIED`.
