# Fee and Royalty Handling

> Closes #823 — _contract: evaluate and document fee/royalty handling_

---

## Summary

TrueStub uses a single `platformFee` field on escrow creation to collect a
platform cut at the time funds are released. There is currently **no royalty
mechanism** of any kind. The hosted Trustless Work contract handles the actual
fee deduction on-chain; the application supplies the fee value and the wallet
address that receives it.

---

## 1. `platformFee` — how it works

When an escrow is initialized, the caller passes a `platformFee` value alongside
the total escrow `amount`. Trustless Work's contract records both values and
deducts the fee from the total when funds are released to the service provider.
The platform receives the fee at the wallet address set in the `platformAddress`
role.

The `platformFee` value is **in the token's natural units**, not basis points.
A fee of `2.5` on a USDC escrow means $2.50 USD, regardless of the total amount.
The SDK validates that the value is greater than 0 and has at most 2 decimal
places.

---

## 2. Where `platformFee` is set

### 2a. Ticket purchase escrow — hardcoded 2.5%

**File:** `apps/frontend/src/hooks/useTicketPurchaseEscrow.ts`

The primary escrow creation path for ticket purchases computes the fee as a
fixed percentage of the total:

```typescript
platformFee: 2.5, // 2.5% platform fee
```

This is hardcoded. The fee value is not read from configuration or the database.
The comment in the hook names this `2.5%`, but the value is passed as an
absolute token amount (`2.5` USDC on a $100 ticket, for example), not as a
percentage rate. The percentage interpretation is correct only when the total
amount happens to be 100 units.

> **Action required:** The intent is a percentage but the implementation passes
> an absolute value. This should be resolved — either compute
> `totalAmount * 0.025` before assigning, or confirm the fee is intentionally
> flat at `2.5` token units.

### 2b. Legacy reservation escrow — caller-supplied tax

**File:** `apps/frontend/src/services/escrow.service.ts`

The older `initializedReservationEscrow` function accepts a `tax` parameter from
the caller and passes it directly:

```typescript
platformFee: tax,
```

No default, floor, or cap is applied. The function validates only that `tax >= 0`.

### 2c. SDK example — 5%

**File:** `apps/frontend/src/lib/trustless-work/README.md`

The in-repo SDK usage example shows:

```typescript
platformFee: totalAmount * 0.05  // 5% platform fee
```

This is the only place that shows the correct pattern for a percentage-based fee.

---

## 3. `EscrowContract` interface

**File:** `apps/frontend/src/interfaces/escrow.interface.ts`

```typescript
interface EscrowContract {
  // ...
  amount: number;      // Total escrow value in token natural units
  platformFee: number; // Fee collected by platformAddress at release
  // ...
}
```

Both `amount` and `platformFee` are plain numbers in the token's natural units.
The relationship between them (percentage vs. flat fee) is not enforced by the
type.

---

## 4. `platformAddress` — who receives the fee

The `roles.platformAddress` field on every escrow is the Stellar wallet that
receives `platformFee` when funds are released. It is currently set to the same
address as `roles.releaseSigner` in both escrow creation paths:

| Field              | Value source |
|--------------------|--------------|
| `platformAddress`  | `process.env.NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS` |
| `releaseSigner`    | `process.env.NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS` |
| `disputeResolver`  | `process.env.NEXT_PUBLIC_DISPUTE_RESOLVER_ADDRESS` (falls back to `platformAddress`) |

Both roles resolve to the same wallet in the current deployment. If a future
deployment wants a separate fee-collection wallet distinct from the release
signer, `platformAddress` can be set independently.

---

## 5. Fee handling during dispute resolution

When a refund is executed after a dispute, the backend calls Trustless Work's
`resolve-dispute` (single-release) or `resolve-milestone-dispute` (multi-release)
endpoint with a `distributions` array.

**File:** `apps/backend/src/lib/trustless-work.ts`

```typescript
interface Distribution {
  address: string;  // Stellar address receiving funds
  amount: number;   // Amount in the escrow's token units (not stroops)
}

interface ResolveDisputeInput {
  contractId: string;
  escrowType: EscrowType;
  distributions: Distribution[];
  asset: string;   // Token symbol of the escrow's funding asset
  milestoneIndex?: string;  // Required for multi-release
}
```

Currently all refunds send the full disputed balance to the buyer in a single
distribution entry:

```typescript
distributions: [{ address: claim.refundTo, amount: Number(claim.amount) }]
```

The `platformFee` is **not** re-collected during dispute resolution — the full
disputed amount goes to the buyer. The Trustless Work API accepts multiple
`distributions` entries (split between parties), but that path is not exercised.

---

## 6. Royalties — current state and gaps

There is **no royalty mechanism** in the codebase today. The original event
issuer receives no on-chain cut from secondary ticket resales.

`contracts/DESIGN.md` documents this as a known gap:

> _"Resale-specific invariants. Anti-scalping price caps, single-resale
> enforcement, or event-issuer royalties aren't expressible in a generic
> milestone escrow and aren't implemented anywhere else either."_

Implementing royalties would require one of:

- **Application-layer split** — before creating the escrow, compute the
  royalty amount and add the event issuer's address as an additional
  `distributions` entry in the dispute resolution path, or as a separate
  milestone recipient.
- **Custom Soroban contract** — encode resale royalty rules directly on-chain
  so the contract enforces them without relying on the application layer. This
  is the approach recommended in `contracts/DESIGN.md` once ticket ownership
  has an on-chain representation.

Neither approach is currently scoped. The `contracts/DESIGN.md` decision to
stay on Trustless Work's hosted escrow should be revisited before committing
to either option.

---

## 7. Fee configuration summary

| Setting | Location | Current value |
|---------|----------|---------------|
| Platform fee (ticket purchase) | `useTicketPurchaseEscrow.ts` | `2.5` (absolute units — see §2a) |
| Platform fee (reservation escrow) | `escrow.service.ts` `tax` param | Caller-supplied, ≥ 0 |
| Platform wallet address | `NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS` | Set in environment |
| Dispute resolver address | `NEXT_PUBLIC_DISPUTE_RESOLVER_ADDRESS` | Set in environment (falls back to platform wallet) |
| Backend dispute resolver signing key | `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` | Stellar secret key (`S...`), validated in `env.ts` |

---

## 8. Related files

| File | Purpose |
|------|---------|
| `apps/frontend/src/hooks/useTicketPurchaseEscrow.ts` | Primary escrow creation path; hardcoded fee |
| `apps/frontend/src/services/escrow.service.ts` | Legacy escrow creation; caller-supplied fee |
| `apps/frontend/src/interfaces/escrow.interface.ts` | `EscrowContract` type definition |
| `apps/backend/src/lib/trustless-work.ts` | `ResolveDisputeInput`, `Distribution` types; refund execution |
| `apps/backend/src/services/refund.service.ts` | Refund claim lifecycle; `distributions` construction |
| `contracts/DESIGN.md` | Documents royalty gap and custom-contract rationale |
