//! Ticket-resale escrow state machine with explicit role authorization.
//!
//! The contract enforces two independent checks on every mutating entry point:
//! the caller is authorized for that operation (see `AUTHORIZATION.md`), and
//! the operation is valid from the current escrow state (see
//! `STATE_MACHINE.md`). Every rejection returns a specific [`Error`] variant.
//!
//! Keep the documentation, the checks in this file, and the tests in sync when
//! adding or changing a method, role, or transition.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env,
};

/// Lifecycle states of an escrow.
///
/// `Completed`, `Resolved`, `Refunded`, and `Cancelled` are terminal. Once an
/// escrow reaches one of them no further transition is accepted.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowState {
    /// Created by the seller; waiting for the buyer to fund it.
    Created,
    /// Funds are held in escrow; waiting for the seller to deliver the ticket.
    Funded,
    /// Seller marked the ticket as delivered; waiting for buyer approval.
    Delivered,
    /// Buyer approved the release; funds go to the seller. Terminal.
    Completed,
    /// A party disputed the escrow; waiting for the resolver's decision.
    Disputed,
    /// Resolver released the funds to the seller. Terminal.
    Resolved,
    /// Resolver returned the funds to the buyer. Terminal.
    Refunded,
    /// Seller or admin cancelled the escrow before it was funded. Terminal.
    Cancelled,
}

/// Errors returned by the escrow contract.
///
/// Transition errors name the operation that failed so callers do not have to
/// infer which state check rejected them. `Unauthorized` is returned when the
/// caller is not the role allowed to invoke the operation.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// `initialize` was called on an escrow that already has a config.
    AlreadyInitialized = 1,
    /// A method that needs escrow config/state was called before `initialize`.
    NotInitialized = 2,
    /// The escrow amount must be greater than zero.
    InvalidAmount = 3,
    /// `fund` is only valid from `Created`.
    InvalidFundState = 4,
    /// `cancel` is only valid from `Created`.
    InvalidCancelState = 5,
    /// `mark_delivered` is only valid from `Funded`.
    InvalidDeliverState = 6,
    /// `approve` is only valid from `Delivered`.
    InvalidApproveState = 7,
    /// `raise_dispute` is only valid from `Funded` or `Delivered`.
    InvalidDisputeState = 8,
    /// `resolve_dispute` is only valid from `Disputed`.
    InvalidResolveState = 9,
    /// The caller is not the role allowed to invoke this operation.
    Unauthorized = 10,
    /// Seller, buyer, admin, and resolver must be four distinct addresses.
    DuplicateRole = 11,
}

/// Immutable parties and amount for an escrow.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowConfig {
    pub seller: Address,
    pub buyer: Address,
    pub admin: Address,
    pub resolver: Address,
    pub amount: i128,
}

#[contracttype]
enum DataKey {
    Config,
    State,
}

/// Published when an escrow is created and enters `Created`.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowInitialized {
    pub seller: Address,
    pub buyer: Address,
    pub admin: Address,
    pub resolver: Address,
    pub amount: i128,
    pub state: EscrowState,
}

/// Published on every successful state transition. `from` and `to` are topics
/// so indexers can filter by lifecycle state; `caller` and `amount` are data.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowStateChanged {
    #[topic]
    pub from: EscrowState,
    #[topic]
    pub to: EscrowState,
    pub caller: Address,
    pub amount: i128,
}

fn load_config(env: &Env) -> Result<EscrowConfig, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::NotInitialized)
}

fn load_state(env: &Env) -> Result<EscrowState, Error> {
    env.storage()
        .instance()
        .get(&DataKey::State)
        .ok_or(Error::NotInitialized)
}

fn save_state(env: &Env, state: EscrowState) {
    env.storage().instance().set(&DataKey::State, &state);
}

/// Emit the transition event after the new state has been stored.
fn publish_transition(
    env: &Env,
    from: EscrowState,
    to: EscrowState,
    caller: &Address,
    amount: i128,
) {
    EscrowStateChanged {
        from,
        to,
        caller: caller.clone(),
        amount,
    }
    .publish(env);
}

/// Require `caller` to be the only allowed address and to have authorized this
/// contract invocation.
fn require_exact_role(caller: &Address, allowed: &Address) -> Result<(), Error> {
    if caller != allowed {
        return Err(Error::Unauthorized);
    }
    caller.require_auth();
    Ok(())
}

/// Require `caller` to be one of the two allowed addresses and to have
/// authorized this contract invocation.
fn require_either_role(caller: &Address, first: &Address, second: &Address) -> Result<(), Error> {
    if caller != first && caller != second {
        return Err(Error::Unauthorized);
    }
    caller.require_auth();
    Ok(())
}

#[contract]
pub struct EscrowContract;

#[contractimpl]
impl EscrowContract {
    /// Create a new escrow in the [`EscrowState::Created`] state.
    ///
    /// The `seller` must authorize the call. All four parties must be distinct
    /// addresses. `amount` is the escrow amount in the smallest unit of the
    /// asset and must be strictly positive.
    pub fn initialize(
        env: Env,
        seller: Address,
        buyer: Address,
        admin: Address,
        resolver: Address,
        amount: i128,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(Error::AlreadyInitialized);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if seller == buyer
            || seller == admin
            || seller == resolver
            || buyer == admin
            || buyer == resolver
            || admin == resolver
        {
            return Err(Error::DuplicateRole);
        }

        seller.require_auth();

        let config = EscrowConfig {
            seller,
            buyer,
            admin,
            resolver,
            amount,
        };
        env.storage().instance().set(&DataKey::Config, &config);
        save_state(&env, EscrowState::Created);
        EscrowInitialized {
            seller: config.seller,
            buyer: config.buyer,
            admin: config.admin,
            resolver: config.resolver,
            amount: config.amount,
            state: EscrowState::Created,
        }
        .publish(&env);
        Ok(())
    }

    /// Return the immutable escrow configuration. Public view, no auth.
    pub fn get_config(env: Env) -> Result<EscrowConfig, Error> {
        load_config(&env)
    }

    /// Return the current escrow state. Public view, no auth.
    pub fn get_state(env: Env) -> Result<EscrowState, Error> {
        load_state(&env)
    }

    /// Move `Created` -> `Funded`. Only the buyer may call this.
    pub fn fund(env: Env, caller: Address) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_exact_role(&caller, &config.buyer)?;

        let state = load_state(&env)?;
        if state != EscrowState::Created {
            return Err(Error::InvalidFundState);
        }
        save_state(&env, EscrowState::Funded);
        publish_transition(&env, state, EscrowState::Funded, &caller, config.amount);
        Ok(())
    }

    /// Move `Created` -> `Cancelled`. The seller or admin may call this.
    pub fn cancel(env: Env, caller: Address) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_either_role(&caller, &config.seller, &config.admin)?;

        let state = load_state(&env)?;
        if state != EscrowState::Created {
            return Err(Error::InvalidCancelState);
        }
        save_state(&env, EscrowState::Cancelled);
        publish_transition(&env, state, EscrowState::Cancelled, &caller, config.amount);
        Ok(())
    }

    /// Move `Funded` -> `Delivered`. Only the seller may call this.
    pub fn mark_delivered(env: Env, caller: Address) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_exact_role(&caller, &config.seller)?;

        let state = load_state(&env)?;
        if state != EscrowState::Funded {
            return Err(Error::InvalidDeliverState);
        }
        save_state(&env, EscrowState::Delivered);
        publish_transition(&env, state, EscrowState::Delivered, &caller, config.amount);
        Ok(())
    }

    /// Move `Delivered` -> `Completed`. Only the buyer may call this.
    pub fn approve(env: Env, caller: Address) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_exact_role(&caller, &config.buyer)?;

        let state = load_state(&env)?;
        if state != EscrowState::Delivered {
            return Err(Error::InvalidApproveState);
        }
        save_state(&env, EscrowState::Completed);
        publish_transition(&env, state, EscrowState::Completed, &caller, config.amount);
        Ok(())
    }

    /// Move `Funded` or `Delivered` -> `Disputed`. The buyer or seller may
    /// call this.
    pub fn raise_dispute(env: Env, caller: Address) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_either_role(&caller, &config.buyer, &config.seller)?;

        let state = load_state(&env)?;
        if state != EscrowState::Funded && state != EscrowState::Delivered {
            return Err(Error::InvalidDisputeState);
        }
        save_state(&env, EscrowState::Disputed);
        publish_transition(&env, state, EscrowState::Disputed, &caller, config.amount);
        Ok(())
    }

    /// Move `Disputed` -> `Resolved` (release to seller) or `Refunded` (return
    /// to buyer). Only the resolver may call this.
    pub fn resolve_dispute(
        env: Env,
        caller: Address,
        release_to_seller: bool,
    ) -> Result<(), Error> {
        let config = load_config(&env)?;
        require_exact_role(&caller, &config.resolver)?;

        let state = load_state(&env)?;
        if state != EscrowState::Disputed {
            return Err(Error::InvalidResolveState);
        }
        let next_state = if release_to_seller {
            EscrowState::Resolved
        } else {
            EscrowState::Refunded
        };
        save_state(&env, next_state);
        publish_transition(&env, state, next_state, &caller, config.amount);
        Ok(())
    }
}

#[cfg(test)]
mod lifecycle_test;

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    const ALL_STATES: [EscrowState; 8] = [
        EscrowState::Created,
        EscrowState::Funded,
        EscrowState::Delivered,
        EscrowState::Completed,
        EscrowState::Disputed,
        EscrowState::Resolved,
        EscrowState::Refunded,
        EscrowState::Cancelled,
    ];

    struct Parties {
        seller: Address,
        buyer: Address,
        admin: Address,
        resolver: Address,
    }

    fn new_client(env: &Env, amount: i128) -> (EscrowContractClient<'_>, Parties) {
        env.mock_all_auths();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(env, &contract_id);
        let parties = Parties {
            seller: Address::generate(env),
            buyer: Address::generate(env),
            admin: Address::generate(env),
            resolver: Address::generate(env),
        };
        client.initialize(
            &parties.seller,
            &parties.buyer,
            &parties.admin,
            &parties.resolver,
            &amount,
        );
        (client, parties)
    }

    /// Create an escrow and drive it through valid transitions until it
    /// reaches `state`.
    fn client_at(env: &Env, state: EscrowState) -> (EscrowContractClient<'_>, Parties) {
        let (client, parties) = new_client(env, 1_000);
        match state {
            EscrowState::Created => {}
            EscrowState::Funded => {
                client.fund(&parties.buyer);
            }
            EscrowState::Delivered => {
                client.fund(&parties.buyer);
                client.mark_delivered(&parties.seller);
            }
            EscrowState::Completed => {
                client.fund(&parties.buyer);
                client.mark_delivered(&parties.seller);
                client.approve(&parties.buyer);
            }
            EscrowState::Disputed => {
                client.fund(&parties.buyer);
                client.raise_dispute(&parties.buyer);
            }
            EscrowState::Resolved => {
                client.fund(&parties.buyer);
                client.raise_dispute(&parties.buyer);
                client.resolve_dispute(&parties.resolver, &true);
            }
            EscrowState::Refunded => {
                client.fund(&parties.buyer);
                client.raise_dispute(&parties.buyer);
                client.resolve_dispute(&parties.resolver, &false);
            }
            EscrowState::Cancelled => {
                client.cancel(&parties.seller);
            }
        }
        assert_eq!(client.get_state(), state);
        (client, parties)
    }

    #[test]
    fn initialize_sets_created_state_and_config() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);

        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let admin = Address::generate(&env);
        let resolver = Address::generate(&env);

        client.initialize(&seller, &buyer, &admin, &resolver, &1_000);

        assert_eq!(client.get_state(), EscrowState::Created);
        let config = client.get_config();
        assert_eq!(config.seller, seller);
        assert_eq!(config.buyer, buyer);
        assert_eq!(config.admin, admin);
        assert_eq!(config.resolver, resolver);
        assert_eq!(config.amount, 1_000);
    }

    #[test]
    fn initialize_rejects_second_call() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);
        let other = Address::generate(&env);

        let result = client.try_initialize(&other, &other, &parties.admin, &parties.resolver, &500);
        assert_eq!(result, Err(Ok(Error::AlreadyInitialized)));
        assert_eq!(client.get_state(), EscrowState::Created);
    }

    #[test]
    fn initialize_rejects_non_positive_amount() {
        for amount in [0_i128, -1] {
            let env = Env::default();
            env.mock_all_auths();
            let contract_id = env.register(EscrowContract, ());
            let client = EscrowContractClient::new(&env, &contract_id);
            let seller = Address::generate(&env);
            let buyer = Address::generate(&env);
            let admin = Address::generate(&env);
            let resolver = Address::generate(&env);

            let result = client.try_initialize(&seller, &buyer, &admin, &resolver, &amount);
            assert_eq!(result, Err(Ok(Error::InvalidAmount)));
        }
    }

    #[test]
    fn initialize_rejects_duplicate_roles() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);
        let a = Address::generate(&env);
        let b = Address::generate(&env);
        let c = Address::generate(&env);

        // seller == buyer
        assert_eq!(
            client.try_initialize(&a, &a, &b, &c, &1_000),
            Err(Ok(Error::DuplicateRole))
        );
        // seller == admin
        assert_eq!(
            client.try_initialize(&a, &b, &a, &c, &1_000),
            Err(Ok(Error::DuplicateRole))
        );
        // buyer == resolver
        assert_eq!(
            client.try_initialize(&a, &b, &c, &b, &1_000),
            Err(Ok(Error::DuplicateRole))
        );
        // admin == resolver
        assert_eq!(
            client.try_initialize(&a, &b, &c, &c, &1_000),
            Err(Ok(Error::DuplicateRole))
        );
        assert_eq!(client.try_get_state(), Err(Ok(Error::NotInitialized)));
    }

    #[test]
    fn initialize_requires_seller_authorization() {
        let env = Env::default();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let admin = Address::generate(&env);
        let resolver = Address::generate(&env);

        // No auth mocked: require_auth on the seller fails.
        let result = client.try_initialize(&seller, &buyer, &admin, &resolver, &1_000);
        assert!(result.is_err());
        assert_eq!(client.try_get_state(), Err(Ok(Error::NotInitialized)));
    }

    #[test]
    fn methods_require_initialization() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);
        let caller = Address::generate(&env);

        assert_eq!(client.try_get_state(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_get_config(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_fund(&caller), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_cancel(&caller), Err(Ok(Error::NotInitialized)));
        assert_eq!(
            client.try_mark_delivered(&caller),
            Err(Ok(Error::NotInitialized))
        );
        assert_eq!(client.try_approve(&caller), Err(Ok(Error::NotInitialized)));
        assert_eq!(
            client.try_raise_dispute(&caller),
            Err(Ok(Error::NotInitialized))
        );
        assert_eq!(
            client.try_resolve_dispute(&caller, &true),
            Err(Ok(Error::NotInitialized))
        );
    }

    #[test]
    fn happy_path_release_to_seller() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        client.fund(&parties.buyer);
        assert_eq!(client.get_state(), EscrowState::Funded);
        client.mark_delivered(&parties.seller);
        assert_eq!(client.get_state(), EscrowState::Delivered);
        client.approve(&parties.buyer);
        assert_eq!(client.get_state(), EscrowState::Completed);
    }

    #[test]
    fn happy_path_dispute_from_funded_refunds_buyer() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        client.fund(&parties.buyer);
        client.raise_dispute(&parties.buyer);
        assert_eq!(client.get_state(), EscrowState::Disputed);
        client.resolve_dispute(&parties.resolver, &false);
        assert_eq!(client.get_state(), EscrowState::Refunded);
    }

    #[test]
    fn happy_path_dispute_from_delivered_resolves_for_seller() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        client.fund(&parties.buyer);
        client.mark_delivered(&parties.seller);
        client.raise_dispute(&parties.seller);
        assert_eq!(client.get_state(), EscrowState::Disputed);
        client.resolve_dispute(&parties.resolver, &true);
        assert_eq!(client.get_state(), EscrowState::Resolved);
    }

    #[test]
    fn happy_path_cancel_before_funding_by_seller_or_admin() {
        for use_admin in [false, true] {
            let env = Env::default();
            let (client, parties) = new_client(&env, 1_000);
            let caller = if use_admin {
                &parties.admin
            } else {
                &parties.seller
            };

            client.cancel(caller);
            assert_eq!(client.get_state(), EscrowState::Cancelled);
        }
    }

    #[test]
    fn invalid_transition_matrix() {
        for state in ALL_STATES {
            // fund: only Created -> Funded is allowed.
            let env = Env::default();
            let (client, parties) = client_at(&env, state);
            let result = client.try_fund(&parties.buyer);
            if state == EscrowState::Created {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_state(), EscrowState::Funded);
            } else {
                assert_eq!(
                    result,
                    Err(Ok(Error::InvalidFundState)),
                    "fund from {state:?}"
                );
                assert_eq!(client.get_state(), state);
            }

            // cancel: only Created -> Cancelled is allowed.
            let env = Env::default();
            let (client, parties) = client_at(&env, state);
            let result = client.try_cancel(&parties.seller);
            if state == EscrowState::Created {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_state(), EscrowState::Cancelled);
            } else {
                assert_eq!(
                    result,
                    Err(Ok(Error::InvalidCancelState)),
                    "cancel from {state:?}"
                );
                assert_eq!(client.get_state(), state);
            }

            // mark_delivered: only Funded -> Delivered is allowed.
            let env = Env::default();
            let (client, parties) = client_at(&env, state);
            let result = client.try_mark_delivered(&parties.seller);
            if state == EscrowState::Funded {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_state(), EscrowState::Delivered);
            } else {
                assert_eq!(
                    result,
                    Err(Ok(Error::InvalidDeliverState)),
                    "mark_delivered from {state:?}"
                );
                assert_eq!(client.get_state(), state);
            }

            // approve: only Delivered -> Completed is allowed.
            let env = Env::default();
            let (client, parties) = client_at(&env, state);
            let result = client.try_approve(&parties.buyer);
            if state == EscrowState::Delivered {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_state(), EscrowState::Completed);
            } else {
                assert_eq!(
                    result,
                    Err(Ok(Error::InvalidApproveState)),
                    "approve from {state:?}"
                );
                assert_eq!(client.get_state(), state);
            }

            // raise_dispute: Funded or Delivered -> Disputed.
            let env = Env::default();
            let (client, parties) = client_at(&env, state);
            let result = client.try_raise_dispute(&parties.buyer);
            if matches!(state, EscrowState::Funded | EscrowState::Delivered) {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_state(), EscrowState::Disputed);
            } else {
                assert_eq!(
                    result,
                    Err(Ok(Error::InvalidDisputeState)),
                    "raise_dispute from {state:?}"
                );
                assert_eq!(client.get_state(), state);
            }

            // resolve_dispute: only Disputed -> Resolved/Refunded is allowed.
            for release_to_seller in [true, false] {
                let env = Env::default();
                let (client, parties) = client_at(&env, state);
                let result = client.try_resolve_dispute(&parties.resolver, &release_to_seller);
                if state == EscrowState::Disputed {
                    assert_eq!(result, Ok(Ok(())));
                    let expected = if release_to_seller {
                        EscrowState::Resolved
                    } else {
                        EscrowState::Refunded
                    };
                    assert_eq!(client.get_state(), expected);
                } else {
                    assert_eq!(
                        result,
                        Err(Ok(Error::InvalidResolveState)),
                        "resolve_dispute({release_to_seller}) from {state:?}"
                    );
                    assert_eq!(client.get_state(), state);
                }
            }
        }
    }

    #[test]
    fn fund_rejects_every_role_but_buyer() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        for caller in [&parties.seller, &parties.admin, &parties.resolver] {
            assert_eq!(
                client.try_fund(caller),
                Err(Ok(Error::Unauthorized)),
                "non-buyer fund must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Created);
        }
    }

    #[test]
    fn cancel_rejects_buyer_and_resolver() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        for caller in [&parties.buyer, &parties.resolver] {
            assert_eq!(
                client.try_cancel(caller),
                Err(Ok(Error::Unauthorized)),
                "non-seller/admin cancel must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Created);
        }
    }

    #[test]
    fn mark_delivered_rejects_every_role_but_seller() {
        let env = Env::default();
        let (client, parties) = client_at(&env, EscrowState::Funded);

        for caller in [&parties.buyer, &parties.admin, &parties.resolver] {
            assert_eq!(
                client.try_mark_delivered(caller),
                Err(Ok(Error::Unauthorized)),
                "non-seller mark_delivered must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Funded);
        }
    }

    #[test]
    fn approve_rejects_every_role_but_buyer() {
        let env = Env::default();
        let (client, parties) = client_at(&env, EscrowState::Delivered);

        for caller in [&parties.seller, &parties.admin, &parties.resolver] {
            assert_eq!(
                client.try_approve(caller),
                Err(Ok(Error::Unauthorized)),
                "non-buyer approve must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Delivered);
        }
    }

    #[test]
    fn raise_dispute_allows_buyer_and_seller_only() {
        for use_seller in [false, true] {
            let env = Env::default();
            let (client, parties) = client_at(&env, EscrowState::Funded);
            let allowed = if use_seller {
                &parties.seller
            } else {
                &parties.buyer
            };
            client.raise_dispute(allowed);
            assert_eq!(client.get_state(), EscrowState::Disputed);
        }

        let env = Env::default();
        let (client, parties) = client_at(&env, EscrowState::Delivered);
        for caller in [&parties.admin, &parties.resolver] {
            assert_eq!(
                client.try_raise_dispute(caller),
                Err(Ok(Error::Unauthorized)),
                "admin/resolver raise_dispute must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Delivered);
        }
    }

    #[test]
    fn resolve_dispute_rejects_every_role_but_resolver() {
        let env = Env::default();
        let (client, parties) = client_at(&env, EscrowState::Disputed);

        for caller in [&parties.seller, &parties.buyer, &parties.admin] {
            assert_eq!(
                client.try_resolve_dispute(caller, &true),
                Err(Ok(Error::Unauthorized)),
                "non-resolver resolve_dispute must be unauthorized"
            );
            assert_eq!(client.get_state(), EscrowState::Disputed);
        }
    }

    #[test]
    fn valid_role_still_requires_authorization() {
        let env = Env::default();
        let (client, parties) = new_client(&env, 1_000);

        // Clear the mocked auths: the buyer is the right role, but the
        // invocation is not authorized.
        env.mock_auths(&[]);
        let result = client.try_fund(&parties.buyer);
        assert!(result.is_err());
        assert_eq!(client.get_state(), EscrowState::Created);
    }
}
