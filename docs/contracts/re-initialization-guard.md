# Re-initialization Guard

> Closes #826 — _contract: add protection against re-initialization_

---

## Summary

A Soroban contract that can be initialized more than once is vulnerable to a
class of attacks where an adversary (or a buggy caller) re-runs the
`__constructor` / `initialize` entry point on an already-deployed contract,
overwriting the original admin key, fee configuration, or role assignments
with attacker-controlled values. This document describes the attack surface,
the idiomatic Soroban pattern for guarding against it, and what TrueStub
needs to implement when a real custom contract replaces the current
`hello-world` placeholder (see `contracts/DESIGN.md`).

---

## 1. Why re-initialization is dangerous

Soroban contracts are persistent: they store state in the host ledger across
invocations. An `initialize` function typically writes the contract's root
configuration — owner public key, platform fee recipient, dispute resolver
address, trusted token IDs — into that persistent storage. If the same
function can be called a second time, any caller who can invoke the contract
can silently replace that configuration.

Concrete impact for TrueStub:

| Configuration field | Re-initialization impact |
|---|---|
| `admin` / `owner` | Attacker becomes the contract owner, can drain fee balances or pause the contract |
| `platform_address` | Platform fees route to the attacker's wallet |
| `dispute_resolver` | Attacker controls all dispute outcomes |
| `trusted_token` | Attacker substitutes a worthless token for USDC in new escrows |

Trustless Work's hosted contracts handle this for TrueStub's current escrow
flow. This risk only materialises once TrueStub deploys a custom Soroban
contract (see `contracts/DESIGN.md` for the conditions that would trigger
that).

---

## 2. The Soroban pattern

The standard approach is a one-bit initialized flag in persistent contract
storage. The `initialize` function reads the flag before writing any
configuration; if it is already set, the function traps immediately.

### 2a. Storage key design

Define an enum of storage keys so the compiler enforces exhaustiveness and
prevents key collisions:

```rust
use soroban_sdk::{contracttype, Env};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Initialized,
    Admin,
    PlatformAddress,
    DisputeResolver,
    TrustedToken,
    // ... additional keys as the contract grows
}
```

### 2b. Guard implementation

```rust
use soroban_sdk::{contract, contractimpl, Address, Env};

#[contract]
pub struct TrueStubEscrow;

#[contractimpl]
impl TrueStubEscrow {
    /// One-time setup. Panics if called more than once.
    pub fn initialize(
        env: Env,
        admin: Address,
        platform_address: Address,
        dispute_resolver: Address,
        trusted_token: Address,
    ) {
        // Guard: if the flag is already set, the contract is already
        // initialized. `has()` on INSTANCE storage is a cheap ledger read —
        // no deserialization. Trap immediately.
        if env
            .storage()
            .instance()
            .has(&DataKey::Initialized)
        {
            panic!("already initialized");
        }

        // Write configuration before setting the flag so a failed mid-write
        // cannot leave the contract in a half-initialized, locked state.
        env.storage()
            .instance()
            .set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::PlatformAddress, &platform_address);
        env.storage()
            .instance()
            .set(&DataKey::DisputeResolver, &dispute_resolver);
        env.storage()
            .instance()
            .set(&DataKey::TrustedToken, &trusted_token);

        // Set the flag last. This is the commit point.
        env.storage()
            .instance()
            .set(&DataKey::Initialized, &true);
    }
}
```

**Why write configuration before the flag:** if any `set` call traps (e.g. a
type mismatch or a ledger entry limit), the flag is never set, so the caller
can retry with corrected arguments. If the flag were written first, a
mid-initialization trap would leave the contract permanently locked with no
valid configuration.

### 2c. Using `panic!` vs returning an error

Soroban contracts trap on `panic!`, which causes the entire transaction to
fail atomically and costs the invoker the transaction fee. That is the correct
behaviour here: re-initialization is not a recoverable caller error, it is an
attempt to tamper with the contract's root state. Trapping is cheaper than
returning a typed error (no serialized return value) and signals to the
ecosystem that the call is categorically invalid.

If the contract needs to surface more structured errors for other failure
modes, use an error enum for those cases and reserve `panic!` for
access-control violations:

```rust
use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum Error {
    AlreadyInitialized = 1,
    Unauthorized       = 2,
    InvalidAmount      = 3,
}
```

Then:

```rust
if env.storage().instance().has(&DataKey::Initialized) {
    return Err(Error::AlreadyInitialized);
}
```

Either approach is acceptable. The `contracterror` variant is more testable
(the test can assert on the specific error code) and more informative to SDK
consumers.

---

## 3. Admin-only operations after initialization

The `Initialized` flag blocks re-initialization, but many contract operations
(pause, upgrade, fee changes) should also be restricted to the original admin.
Add a helper that reads the stored admin and verifies the caller:

```rust
fn require_admin(env: &Env) {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .expect("not initialized");
    admin.require_auth();
}
```

Call `require_admin(env)` at the top of any privileged entry point. Soroban's
`require_auth()` traps if the transaction is not signed by the address, so
no further check is needed.

---

## 4. Upgrade guard

Soroban supports contract upgrades via `env.deployer().update_current_contract_wasm(new_wasm_hash)`.
An upgrade replaces the WASM but preserves instance storage, so the
`Initialized` flag survives. Restrict upgrades to the admin:

```rust
pub fn upgrade(env: Env, new_wasm_hash: soroban_sdk::BytesN<32>) {
    require_admin(&env);
    env.deployer()
        .update_current_contract_wasm(new_wasm_hash);
}
```

This means the `Initialized` flag cannot be cleared by an upgrade. If a
future version of TrueStub's contract needs to run a migration (not a
re-initialization), add a separate `migrate` entry point gated on
`require_admin` rather than clearing the flag.

---

## 5. Test coverage requirements

Every new Soroban contract in `contracts/contracts/` must include at minimum:

```rust
#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::Env;

    #[test]
    fn initialize_succeeds_once() {
        let env = Env::default();
        let contract_id = env.register(TrueStubEscrow, ());
        let client = TrueStubEscrowClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let platform = Address::generate(&env);
        let resolver = Address::generate(&env);
        let token = Address::generate(&env);

        client.initialize(&admin, &platform, &resolver, &token);
        // No panic — passes
    }

    #[test]
    #[should_panic(expected = "already initialized")]
    fn initialize_panics_on_second_call() {
        let env = Env::default();
        let contract_id = env.register(TrueStubEscrow, ());
        let client = TrueStubEscrowClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let platform = Address::generate(&env);
        let resolver = Address::generate(&env);
        let token = Address::generate(&env);

        client.initialize(&admin, &platform, &resolver, &token);
        // Second call must trap:
        client.initialize(&admin, &platform, &resolver, &token);
    }
}
```

These two tests are the minimum bar; expand coverage to include
`require_admin` rejection when the caller is not the stored admin, and
upgrade-without-admin rejection.

---

## 6. Relationship to the existing codebase

The current `contracts/contracts/hello-world/src/lib.rs` has no persistent
state and no `initialize` function, so this guard does not apply to it. The
placeholder is safe to leave as-is.

This document becomes a binding requirement when:

1. `contracts/DESIGN.md` is updated to recommend a custom contract (see the
   "Revisit when" section in that file), and
2. A new contract is added under `contracts/contracts/` per the
   `contracts/README.md` instructions.

At that point, re-initialization protection is a **hard requirement** before
the contract is deployed to testnet, per the mainnet checklist
(`docs/MAINNET_CHECKLIST.md`). Add a row to that checklist's "Contracts"
section referencing this document.

---

## 7. Related files

| File | Purpose |
|---|---|
| `contracts/contracts/hello-world/src/lib.rs` | Current placeholder — no init guard needed |
| `contracts/DESIGN.md` | Decision on whether a custom contract is needed |
| `contracts/README.md` | Build instructions; where new contracts live |
| `contracts/DEPLOYMENT.md` | Testnet deployment plan; unblocked once a real contract exists |
| `docs/MAINNET_CHECKLIST.md` | Pre-launch checklist; add a contract security row here |
| `docs/contracts/security-checklist.md` | Application-layer security controls; custom-contract security extends this |
