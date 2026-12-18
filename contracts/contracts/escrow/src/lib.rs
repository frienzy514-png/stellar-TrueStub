//! Ticket-resale escrow state machine.
//!
//! This contract models the lifecycle of a single ticket-resale escrow and
//! rejects every transition that is not valid from the current state. Every
//! rejection returns a specific [`Error`] variant so callers can tell which
//! operation was attempted in the wrong state.
//!
//! The full transition table is documented in `STATE_MACHINE.md`. Keep the
//! documentation, the checks in this file, and the transition-matrix tests in
//! sync when adding or changing a transition.
#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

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
/// infer which state check rejected them.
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

#[contract]
pub struct EscrowContract;

#[contractimpl]
impl EscrowContract {
    /// Create a new escrow in the [`EscrowState::Created`] state.
    ///
    /// `amount` is the escrow amount in the smallest unit of the asset. It must
    /// be strictly positive.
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

        let config = EscrowConfig {
            seller,
            buyer,
            admin,
            resolver,
            amount,
        };
        env.storage().instance().set(&DataKey::Config, &config);
        save_state(&env, EscrowState::Created);
        Ok(())
    }

    /// Return the immutable escrow configuration.
    pub fn get_config(env: Env) -> Result<EscrowConfig, Error> {
        load_config(&env)
    }

    /// Return the current escrow state.
    pub fn get_state(env: Env) -> Result<EscrowState, Error> {
        load_state(&env)
    }

    /// Move `Created` -> `Funded`.
    pub fn fund(env: Env) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Created {
            return Err(Error::InvalidFundState);
        }
        save_state(&env, EscrowState::Funded);
        Ok(())
    }

    /// Move `Created` -> `Cancelled`.
    pub fn cancel(env: Env) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Created {
            return Err(Error::InvalidCancelState);
        }
        save_state(&env, EscrowState::Cancelled);
        Ok(())
    }

    /// Move `Funded` -> `Delivered`.
    pub fn mark_delivered(env: Env) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Funded {
            return Err(Error::InvalidDeliverState);
        }
        save_state(&env, EscrowState::Delivered);
        Ok(())
    }

    /// Move `Delivered` -> `Completed`.
    pub fn approve(env: Env) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Delivered {
            return Err(Error::InvalidApproveState);
        }
        save_state(&env, EscrowState::Completed);
        Ok(())
    }

    /// Move `Funded` or `Delivered` -> `Disputed`.
    pub fn raise_dispute(env: Env) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Funded && state != EscrowState::Delivered {
            return Err(Error::InvalidDisputeState);
        }
        save_state(&env, EscrowState::Disputed);
        Ok(())
    }

    /// Move `Disputed` -> `Resolved` (release to seller) or `Refunded` (return
    /// to buyer).
    pub fn resolve_dispute(env: Env, release_to_seller: bool) -> Result<(), Error> {
        let state = load_state(&env)?;
        if state != EscrowState::Disputed {
            return Err(Error::InvalidResolveState);
        }
        save_state(
            &env,
            if release_to_seller {
                EscrowState::Resolved
            } else {
                EscrowState::Refunded
            },
        );
        Ok(())
    }
}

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

    fn new_client(env: &Env, amount: i128) -> EscrowContractClient<'_> {
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(env, &contract_id);
        let seller = Address::generate(env);
        let buyer = Address::generate(env);
        let admin = Address::generate(env);
        let resolver = Address::generate(env);
        client.initialize(&seller, &buyer, &admin, &resolver, &amount);
        client
    }

    /// Create an escrow and drive it through valid transitions until it
    /// reaches `state`.
    fn client_at(env: &Env, state: EscrowState) -> EscrowContractClient<'_> {
        let client = new_client(env, 1_000);
        match state {
            EscrowState::Created => {}
            EscrowState::Funded => {
                client.fund();
            }
            EscrowState::Delivered => {
                client.fund();
                client.mark_delivered();
            }
            EscrowState::Completed => {
                client.fund();
                client.mark_delivered();
                client.approve();
            }
            EscrowState::Disputed => {
                client.fund();
                client.raise_dispute();
            }
            EscrowState::Resolved => {
                client.fund();
                client.raise_dispute();
                client.resolve_dispute(&true);
            }
            EscrowState::Refunded => {
                client.fund();
                client.raise_dispute();
                client.resolve_dispute(&false);
            }
            EscrowState::Cancelled => {
                client.cancel();
            }
        }
        assert_eq!(client.get_state(), state);
        client
    }

    #[test]
    fn initialize_sets_created_state_and_config() {
        let env = Env::default();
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
        let client = new_client(&env, 1_000);
        let other = Address::generate(&env);

        let result = client.try_initialize(&other, &other, &other, &other, &500);
        assert_eq!(result, Err(Ok(Error::AlreadyInitialized)));
        assert_eq!(client.get_state(), EscrowState::Created);
    }

    #[test]
    fn initialize_rejects_non_positive_amount() {
        for amount in [0_i128, -1] {
            let env = Env::default();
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
    fn methods_require_initialization() {
        let env = Env::default();
        let contract_id = env.register(EscrowContract, ());
        let client = EscrowContractClient::new(&env, &contract_id);

        assert_eq!(client.try_get_state(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_get_config(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_fund(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_cancel(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_mark_delivered(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_approve(), Err(Ok(Error::NotInitialized)));
        assert_eq!(client.try_raise_dispute(), Err(Ok(Error::NotInitialized)));
        assert_eq!(
            client.try_resolve_dispute(&true),
            Err(Ok(Error::NotInitialized))
        );
    }

    #[test]
    fn happy_path_release_to_seller() {
        let env = Env::default();
        let client = new_client(&env, 1_000);

        client.fund();
        assert_eq!(client.get_state(), EscrowState::Funded);
        client.mark_delivered();
        assert_eq!(client.get_state(), EscrowState::Delivered);
        client.approve();
        assert_eq!(client.get_state(), EscrowState::Completed);
    }

    #[test]
    fn happy_path_dispute_from_funded_refunds_buyer() {
        let env = Env::default();
        let client = new_client(&env, 1_000);

        client.fund();
        client.raise_dispute();
        assert_eq!(client.get_state(), EscrowState::Disputed);
        client.resolve_dispute(&false);
        assert_eq!(client.get_state(), EscrowState::Refunded);
    }

    #[test]
    fn happy_path_dispute_from_delivered_resolves_for_seller() {
        let env = Env::default();
        let client = new_client(&env, 1_000);

        client.fund();
        client.mark_delivered();
        client.raise_dispute();
        assert_eq!(client.get_state(), EscrowState::Disputed);
        client.resolve_dispute(&true);
        assert_eq!(client.get_state(), EscrowState::Resolved);
    }

    #[test]
    fn happy_path_cancel_before_funding() {
        let env = Env::default();
        let client = new_client(&env, 1_000);

        client.cancel();
        assert_eq!(client.get_state(), EscrowState::Cancelled);
    }

    #[test]
    fn invalid_transition_matrix() {
        for state in ALL_STATES {
            // fund: only Created -> Funded is allowed.
            let env = Env::default();
            let client = client_at(&env, state);
            let result = client.try_fund();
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
            let client = client_at(&env, state);
            let result = client.try_cancel();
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
            let client = client_at(&env, state);
            let result = client.try_mark_delivered();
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
            let client = client_at(&env, state);
            let result = client.try_approve();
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
            let client = client_at(&env, state);
            let result = client.try_raise_dispute();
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
                let client = client_at(&env, state);
                let result = client.try_resolve_dispute(&release_to_seller);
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
}
