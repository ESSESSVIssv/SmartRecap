# SmartRecap Security Specification

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document lives under `/users/{userId}`. Only the authenticated, email-verified user where `request.auth.uid == userId` can read, list, create, update, or delete their own profile, meetings, or action items.
2. **Owner Integrity & Immutability**: `ownerId` (or `uid` on profile) must always equal `request.auth.uid` on create and remain immutable on update. `createdAt` must equal `request.time` on create and remain immutable on update.
3. **No Orphan Action Items**: An action item can only be created if its parent meeting exists (or is created in the same atomic batch via `existsAfter`).
4. **Strict Payload Boundaries**: Every string, number, and array enforces explicit max size/count bounds. No shadow/unknown fields are allowed (`hasOnly`).
5. **PII Isolation**: User email lives strictly under `/users/{userId}`, readable only by the owner.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-user read**: User B attempts `get('/users/userA/meetings/m1')`.
2. **Cross-user list**: User B attempts `list('/users/userA/meetings')`.
3. **Unverified email write**: Unverified User A attempts `create('/users/userA/meetings/m1', ...)`.
4. **Identity spoofing**: User A creates meeting with `ownerId: 'userB'`.
5. **Ghost / shadow field**: User A creates meeting with extra field `isAdmin: true`.
6. **ID poisoning**: User A creates meeting with document ID containing spaces or > 128 chars.
7. **Timestamp forgery**: User A creates meeting with `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time`.
8. **Immutable field tampering**: User A updates `ownerId` or `createdAt` on an existing meeting.
9. **Oversized transcript DoW**: User A uploads a 200,000-character transcript (exceeds 120,000 limit).
10. **Invalid status injection**: User A sets meeting `status: 'Verified'` (not in enum).
11. **Orphan action item**: User A creates an action item referencing non-existent `meetingId: 'ghost-999'`.
12. **Blanket query scrape**: User B attempts to list `/users/userA/actionItems`.
