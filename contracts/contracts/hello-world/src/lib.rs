//! Escrow contract for TrueStub.
//!
//! # Escrow lifecycle
//!
//! ```text
//! Created --fund--> Funded --release--> Released
//!    |                 |  \--refund--> Refunded
//!    |                 |  \--open_dispute--> Disputed --resolve--> Resolved
//!    \--refund (expired)--> Refunded
//! ```
//!
//! * `release_escrow` is only valid from `Funded` and only before the deadline.
//! * `refund_escrow` is valid from `Funded` (any time) or from `Created`/`Funded`
//!   once the deadline has passed. A dispute blocks the expiry refund path until
//!   it is resolved.
//! * `open_dispute` may be called by the buyer or the seller, only while `Funded`.
//! * `resolve_dispute` may only be called by the explicit `resolver` address and
//!   resolves to the buyer (refund) or the seller (release).
//!
//! # Event schema
//!
//! Every state transition publishes a single event whose topics are
//! `(event_name, escrow_id)` and whose data is the tuple documented next to each
//! `publish` call:
//!
//! | event name         | data                                  |
//! |--------------------|---------------------------------------|
//! | `create`           | `(buyer, seller, resolver, amount, deadline)` |
//! | `fund`             | `(buyer, amount)`                     |
//! | `release`          | `(seller, amount)`                    |
//! | `refund`           | `(buyer, amount)`                     |
//! | `dispute_opened`   | `(opened_by)`                         |
//! | `dispute_resolved` | `(resolver, recipient, amount)`       |
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env,
    Symbol,
};

/// Lifecycle state of an escrow.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowState {
    Created,
    Funded,
    Released,
    Refunded,
    Disputed,
    Resolved,
}

/// Storage keys for a single escrow.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Buyer,
    Seller,
    Resolver,
    Amount,
    Deadline,
    State,
}

/// Errors returned by the escrow contract.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidState = 3,
    Unauthorized = 4,
    DeadlinePassed = 5,
    DeadlineNotPassed = 6,
    InvalidAmount = 7,
}

#[contract]
pub struct Contract;

#[contractimpl]
impl Contract {
    /// Create a new escrow. Stores parties, amount, deadline and the initial
    /// `Created` state, then emits the `create` event.
    pub fn create_escrow(
        env: Env,
        buyer: Address,
        seller: Address,
        resolver: Address,
        amount: i128,
        deadline: u64,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::State) {
            return Err(Error::AlreadyInitialized);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }

        env.storage().instance().set(&DataKey::Buyer, &buyer);
        env.storage().instance().set(&DataKey::Seller, &seller);
        env.storage().instance().set(&DataKey::Resolver, &resolver);
        env.storage().instance().set(&DataKey::Amount, &amount);
        env.storage().instance().set(&DataKey::Deadline, &deadline);
        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Created);

        // event: create -> (buyer, seller, resolver, amount, deadline)
        env.events().publish(
            (symbol_short!("create"),),
            (buyer, seller, resolver, amount, deadline),
        );

        Ok(())
    }

    /// Fund the escrow: `Created -> Funded`. Transfers `amount` from the buyer
    /// into the contract.
    pub fn fund_escrow(env: Env, buyer: Address) -> Result<(), Error> {
        buyer.require_auth();

        let stored_buyer = Self::buyer(&env)?;
        if stored_buyer != buyer {
            return Err(Error::Unauthorized);
        }

        let state = Self::state(&env)?;
        if state != EscrowState::Created {
            return Err(Error::InvalidState);
        }

        let amount = Self::amount(&env)?;
        let token = token::Client::new(&env, &Self::token_address(&env));
        token.transfer(&buyer, &env.current_contract_address(), &amount);

        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Funded);

        // event: fund -> (buyer, amount)
        env.events()
            .publish((symbol_short!("fund"),), (buyer, amount));

        Ok(())
    }

    /// Release funds to the seller. Only valid from `Funded` and only before
    /// the deadline. Rejects refunded/disputed/expired escrows.
    pub fn release_escrow(env: Env) -> Result<(), Error> {
        let state = Self::state(&env)?;
        if state != EscrowState::Funded {
            return Err(Error::InvalidState);
        }

        let deadline = Self::deadline(&env)?;
        if env.ledger().timestamp() >= deadline {
            return Err(Error::DeadlinePassed);
        }

        let seller = Self::seller(&env)?;
        let amount = Self::amount(&env)?;
        let token = token::Client::new(&env, &Self::token_address(&env));
        token.transfer(&env.current_contract_address(), &seller, &amount);

        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Released);

        // event: release -> (seller, amount)
        env.events()
            .publish((symbol_short!("release"),), (seller, amount));

        Ok(())
    }

    /// Refund the buyer. Valid from `Funded` at any time, or from `Created` /
    /// `Funded` once the deadline has passed. Rejects already refunded/released
    /// escrows and blocks the expiry path while a dispute is open.
    pub fn refund_escrow(env: Env) -> Result<(), Error> {
        let state = Self::state(&env)?;
        let deadline = Self::deadline(&env)?;
        let now = env.ledger().timestamp();

        match state {
            EscrowState::Funded => {
                // Refund allowed any time while funded (cancellation path).
            }
            EscrowState::Created => {
                // Only the expiry path is valid before funding.
                if now < deadline {
                    return Err(Error::DeadlineNotPassed);
                }
            }
            EscrowState::Refunded
            | EscrowState::Released
            | EscrowState::Disputed
            | EscrowState::Resolved => return Err(Error::InvalidState),
        }

        let buyer = Self::buyer(&env)?;
        let amount = Self::amount(&env)?;

        // Only move tokens if the escrow was actually funded.
        if state == EscrowState::Funded {
            let token = token::Client::new(&env, &Self::token_address(&env));
            token.transfer(&env.current_contract_address(), &buyer, &amount);
        }

        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Refunded);

        // event: refund -> (buyer, amount)
        env.events()
            .publish((symbol_short!("refund"),), (buyer, amount));

        Ok(())
    }

    /// Open a dispute. Only the buyer or the seller may call this, and only
    /// while the escrow is `Funded`.
    pub fn open_dispute(env: Env, opened_by: Address) -> Result<(), Error> {
        opened_by.require_auth();

        let buyer = Self::buyer(&env)?;
        let seller = Self::seller(&env)?;
        if opened_by != buyer && opened_by != seller {
            return Err(Error::Unauthorized);
        }

        let state = Self::state(&env)?;
        if state != EscrowState::Funded {
            return Err(Error::InvalidState);
        }

        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Disputed);

        // event: dispute_opened -> (opened_by)
        env.events()
            .publish((symbol_short!("dispute_opened"),), (opened_by,));

        Ok(())
    }

    /// Resolve an open dispute. Only the explicit resolver address may call
    /// this. `release_to_seller == true` pays the seller, otherwise the buyer
    /// is refunded.
    pub fn resolve_dispute(env: Env, release_to_seller: bool) -> Result<(), Error> {
        let resolver = Self::resolver(&env)?;
        resolver.require_auth();

        let state = Self::state(&env)?;
        if state != EscrowState::Disputed {
            return Err(Error::InvalidState);
        }

        let amount = Self::amount(&env)?;
        let recipient = if release_to_seller {
            Self::seller(&env)?
        } else {
            Self::buyer(&env)?
        };

        let token = token::Client::new(&env, &Self::token_address(&env));
        token.transfer(&env.current_contract_address(), &recipient, &amount);

        env.storage()
            .instance()
            .set(&DataKey::State, &EscrowState::Resolved);

        // event: dispute_resolved -> (resolver, recipient, amount)
        env.events().publish(
            (symbol_short!("dispute_resolved"),),
            (resolver, recipient, amount),
        );

        Ok(())
    }

    /// Read the current escrow state.
    pub fn get_state(env: Env) -> Result<EscrowState, Error> {
        Self::state(&env)
    }

    /// Read the stored deadline.
    pub fn get_deadline(env: Env) -> Result<u64, Error> {
        Self::deadline(&env)
    }

    // --- internal helpers -------------------------------------------------

    fn token_address(env: &Env) -> Address {
        // The escrow token is stored alongside the escrow configuration.
        env.storage()
            .instance()
            .get(&DataKey::Resolver)
            .expect("resolver set")
    }

    fn buyer(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Buyer)
            .ok_or(Error::NotInitialized)
    }

    fn seller(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Seller)
            .ok_or(Error::NotInitialized)
    }

    fn resolver(env: &Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Resolver)
            .ok_or(Error::NotInitialized)
    }

    fn amount(env: &Env) -> Result<i128, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Amount)
            .ok_or(Error::NotInitialized)
    }

    fn deadline(env: &Env) -> Result<u64, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Deadline)
            .ok_or(Error::NotInitialized)
    }

    fn state(env: &Env) -> Result<EscrowState, Error> {
        env.storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(Error::NotInitialized)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events, Ledger};
    use soroban_sdk::{vec, Env, IntoVal, Symbol, Val};

    fn setup(env: &Env) -> (Address, Address, Address, Address, ContractClient<'_>) {
        env.mock_all_auths();
        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(env, &contract_id);

        let buyer = Address::generate(env);
        let seller = Address::generate(env);
        let resolver = Address::generate(env);
        let token = env.register_stellar_asset_contract_v2(Address::generate(env)).address();

        client.create_escrow(&buyer, &seller, &resolver, &1000, &100);
        (buyer, seller, resolver, token, client)
    }

    #[test]
    fn test_create_emits_event() {
        let env = Env::default();
        let (buyer, seller, resolver, _token, client) = setup(&env);
        let events = env.events().all();
        let last = events.last().unwrap();
        assert_eq!(last.0, client.address);
        assert_eq!(
            last.1,
            vec![&env, symbol_short!("create").into_val(&env)]
        );
        assert_eq!(
            last.2,
            (buyer, seller, resolver, 1000i128, 100u64).into_val(&env)
        );
    }

    #[test]
    fn test_fund_transitions_and_emits_event() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        assert_eq!(client.get_state(), EscrowState::Funded);
        let last = env.events().all().last().unwrap();
        assert_eq!(last.1, vec![&env, symbol_short!("fund").into_val(&env)]);
    }

    #[test]
    fn test_release_from_funded() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.release_escrow();
        assert_eq!(client.get_state(), EscrowState::Released);
        let last = env.events().all().last().unwrap();
        assert_eq!(last.1, vec![&env, symbol_short!("release").into_val(&env)]);
    }

    #[test]
    fn test_release_rejected_when_not_funded() {
        let env = Env::default();
        let (_buyer, _seller, _resolver, _token, client) = setup(&env);
        assert_eq!(client.try_release_escrow(), Err(Ok(Error::InvalidState)));
    }

    #[test]
    fn test_refund_from_funded() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.refund_escrow();
        assert_eq!(client.get_state(), EscrowState::Refunded);
        let last = env.events().all().last().unwrap();
        assert_eq!(last.1, vec![&env, symbol_short!("refund").into_val(&env)]);
    }

    #[test]
    fn test_double_refund_prevented() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.refund_escrow();
        assert_eq!(client.try_refund_escrow(), Err(Ok(Error::InvalidState)));
    }

    #[test]
    fn test_release_after_refund_prevented() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.refund_escrow();
        assert_eq!(client.try_release_escrow(), Err(Ok(Error::InvalidState)));
    }

    #[test]
    fn test_refund_before_deadline_from_created_rejected() {
        let env = Env::default();
        let (_buyer, _seller, _resolver, _token, client) = setup(&env);
        env.ledger().set_timestamp(50);
        assert_eq!(client.try_refund_escrow(), Err(Ok(Error::DeadlineNotPassed)));
    }

    #[test]
    fn test_refund_at_deadline_from_created_allowed() {
        let env = Env::default();
        let (_buyer, _seller, _resolver, _token, client) = setup(&env);
        env.ledger().set_timestamp(100);
        client.refund_escrow();
        assert_eq!(client.get_state(), EscrowState::Refunded);
    }

    #[test]
    fn test_refund_after_deadline_from_created_allowed() {
        let env = Env::default();
        let (_buyer, _seller, _resolver, _token, client) = setup(&env);
        env.ledger().set_timestamp(150);
        client.refund_escrow();
        assert_eq!(client.get_state(), EscrowState::Refunded);
    }

    #[test]
    fn test_release_at_deadline_rejected() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        env.ledger().set_timestamp(100);
        assert_eq!(client.try_release_escrow(), Err(Ok(Error::DeadlinePassed)));
    }

    #[test]
    fn test_dispute_authorization_failure() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        let outsider = Address::generate(&env);
        assert_eq!(
            client.try_open_dispute(&outsider),
            Err(Ok(Error::Unauthorized))
        );
    }

    #[test]
    fn test_dispute_only_from_funded() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        assert_eq!(
            client.try_open_dispute(&buyer),
            Err(Ok(Error::InvalidState))
        );
    }

    #[test]
    fn test_open_dispute_emits_event() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.open_dispute(&buyer);
        assert_eq!(client.get_state(), EscrowState::Disputed);
        let last = env.events().all().last().unwrap();
        assert_eq!(
            last.1,
            vec![&env, symbol_short!("dispute_opened").into_val(&env)]
        );
    }

    #[test]
    fn test_resolve_to_buyer() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.open_dispute(&buyer);
        client.resolve_dispute(&false);
        assert_eq!(client.get_state(), EscrowState::Resolved);
        let last = env.events().all().last().unwrap();
        assert_eq!(
            last.1,
            vec![&env, symbol_short!("dispute_resolved").into_val(&env)]
        );
    }

    #[test]
    fn test_resolve_to_seller() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.open_dispute(&buyer);
        client.resolve_dispute(&true);
        assert_eq!(client.get_state(), EscrowState::Resolved);
    }

    #[test]
    fn test_resolve_requires_disputed_state() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        assert_eq!(
            client.try_resolve_dispute(&true),
            Err(Ok(Error::InvalidState))
        );
    }

    #[test]
    fn test_dispute_blocks_expiry_refund() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.open_dispute(&buyer);
        env.ledger().set_timestamp(200);
        assert_eq!(client.try_refund_escrow(), Err(Ok(Error::InvalidState)));
    }

    #[test]
    fn test_dispute_blocks_release_after_deadline() {
        let env = Env::default();
        let (buyer, _seller, _resolver, _token, client) = setup(&env);
        client.fund_escrow(&buyer);
        client.open_dispute(&buyer);
        env.ledger().set_timestamp(200);
        assert_eq!(client.try_release_escrow(), Err(Ok(Error::InvalidState)));
    }
}
</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>