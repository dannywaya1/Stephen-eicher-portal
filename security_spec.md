# Security Specification — Stephan Eicher Circle

## 1. Data Invariants
1. **Identity Integrity**: Every member profile `/users/{uid}` and private record `/users/{uid}/private/info` belongs strictly to `request.auth.uid == uid` (or an authenticated verified Admin).
2. **Self-Approval Prevention**: Newly self-registered members must start with `approved: false`, `bonusCredited: false`, `balance: 0`, `points: 0`, `xp: 0`, `level: 1`, and `volunteerCount: 0`. Only verified Admins can approve members or credit welcome bonuses.
3. **Admin Authorization**: `isAdmin()` requires either an explicit `/admins/{uid}` document OR `request.auth.token.email_verified == true` matching a bootstrapped admin email (`martinantoinede@gmail.com` or `keanu111400@gmail.com`). Unverified emails can never gain admin access.
4. **PII Isolation**: Private contact metadata is isolated in `/users/{uid}/private/info`. Blanket reads on `users`, `bookings`, `withdrawals`, `payoutMethods`, `ledger`, `volunteers`, `messages`, or `notifications` are denied.
5. **Terminal State Locking**: Once a `booking` is `cancelled`, a `withdrawal` is `approved`/`rejected`, or a `volunteer` application is `completed`, only an Admin can modify it.
6. **Temporal & Volumetric Integrity**: Every write validates field types, `.size()` bounds, array length caps, `isValidId()`, and server timestamps (`request.time`).
7. **Shadow Field Protection**: `create` enforces `hasAll` + `hasOnly`; `update` enforces `affectedKeys().hasOnly(...)` combined with `isValid*()`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/victim123`.
2. Non-admin member reading `/users/otherMember/private/info`.
3. Self-registering with `approved: true` and `balance: 50000`.
4. Unverified email spoof `email: "martinantoinede@gmail.com", email_verified: false` reading `/notifications`.
5. Shadow field injection `{ ...validUser, isAdmin: true, role: "superadmin" }` on `/users/{uid}`.
6. Member modifying their own `approved` flag or `memberCode` on update.
7. Member updating another user's `/bookings/{id}`.
8. Member listing `/withdrawals` without scoping to `ownerUid == request.auth.uid`.
9. Injecting a 2KB malformed document ID `/users/<2000 chars>`.
10. Overwriting a terminal withdrawal (`status: "approved"`) back to `"pending"` as a member.
11. Injecting an oversized `message` string (> 2000 chars) into `/messages/{id}`.
12. Non-admin writing to `/platform/config`, `/tourDates/{id}`, or `/gallery/{id}`.
