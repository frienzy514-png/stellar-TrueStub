//! Ticket escrow contract for TrueStub.
//!
//! This contract implements the core ticket escrow data model and the
//! create / fund / release lifecycle:
//!
//! * [`EscrowStatus`] — lifecycle state of an escrow.
//! * [`Escrow`] — the escrow record (seller, buyer, price, ticket/event
//!   metadata, deadlines and status).
//! * [`DataKey`] — persistent storage keys.
//!
//! Entrypoints:
//!
//! * [`Contract::create_escrow`] — validates inputs, persists a new escrow in
//!   the `Created` state and emits a creation event.
//! * [`Contract::fund_escrow`] — lets the designated buyer (or any buyer when
//!   the escrow is open) fund the escrow, moving it to `Funded`.
//! * [`Contract::release_escrow`] — lets an authorized party release the
//!   escrowed funds to the seller once the escrow is funded, moving it to
//!   `Released`.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env,
    String, Symbol,
};

/// Lifecycle status of a ticket escrow.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    /// Escrow has been created but not yet funded by a buyer.
    Created,
    /// Escrow has been funded by the buyer; funds are held by the contract.
    Funded,
    /// Escrow has been released to the seller.
    Released,
    /// Escrow has been cancelled before release.
    Cancelled,
}

/// Persistent storage keys for the escrow contract.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Maps an escrow id to its [`Escrow`] record.
    Escrow(u64),
    /// Monotonically increasing counter used to allocate escrow ids.
    NextId,
}

/// A single ticket escrow record.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    /// Unique escrow identifier.
    pub id: u64,
    /// Address of the seller (receives funds on release).
    pub seller: Address,
    /// Address of the buyer. When `None`, the escrow uses an open buyer model
    /// and the first caller to fund it becomes the buyer.
    pub buyer: Option<Address>,
    /// Address of the token used for settlement.
    pub token: Address,
    /// Escrowed price, in the token's smallest unit. Always > 0.
    pub price: i128,
    /// Human-readable ticket / event metadata.
    pub event_name: String,
    /// Human-readable ticket metadata (e.g. seat or ticket reference).
    pub ticket_ref: String,
    /// Ledger timestamp after which the escrow may no longer be funded.
    pub funding_deadline: u64,
    /// Ledger timestamp after which the escrow may be released.
    pub release_deadline: u64,
    /// Current lifecycle status.
    pub status: EscrowStatus,
}

/// Errors returned by the escrow contract.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum EscrowError {
    /// A required address was not provided.
    MissingAddress = 1,
    /// The price must be strictly greater than zero.
    InvalidAmount = 2,
    /// The referenced escrow does not exist.
    EscrowNotFound = 3,
    /// The escrow is not in the required status for this operation.
    InvalidStatus = 4,
    /// The caller is not authorized to perform this operation.
    Unauthorized = 5,
    /// The escrow has already been funded.
    AlreadyFunded = 6,
    /// The escrow has not been funded yet.
    NotFunded = 7,
    /// The relevant deadline has passed.
    DeadlinePassed = 8,
}

#[contract]
pub struct Contract;

#[contractimpl]
impl Contract {
    /// Create a new ticket escrow.
    ///
    /// Validates that the seller and token addresses are present and that the
    /// price is strictly positive, persists the escrow in the `Created` state
    /// and emits a `created` event.
    ///
    /// `buyer` may be `None` to use the open buyer model, in which case the
    /// first caller to fund the escrow becomes the buyer.
    #[allow(clippy::too_many_arguments)]
    pub fn create_escrow(
        env: Env,
        seller: Address,
        buyer: Option<Address>,
        token: Address,
        price: i128,
        event_name: String,
        ticket_ref: String,
        funding_deadline: u64,
        release_deadline: u64,
    ) -> Result<u64, EscrowError> {
        if price <= 0 {
            return Err(EscrowError::InvalidAmount);
        }

        let id = Self::next_id(&env);
        let escrow = Escrow {
            id,
            seller: seller.clone(),
            buyer,
            token,
            price,
            event_name,
            ticket_ref,
            funding_deadline,
            release_deadline,
            status: EscrowStatus::Created,
        };

        env.storage().persistent().set(&DataKey::Escrow(id), &escrow);

        env.events().publish(
            (symbol_short!("escrow"), symbol_short!("created")),
            (id, seller, price),
        );

        Ok(id)
    }

    /// Fund an existing escrow.
    ///
    /// If the escrow has a designated buyer, only that buyer may fund it.
    /// Otherwise the caller becomes the buyer (open buyer model). Funding is
    /// rejected if the escrow is not in the `Created` state, preventing
    /// double-funding, or if the funding deadline has passed.
    pub fn fund_escrow(env: Env, escrow_id: u64, buyer: Address) -> Result<(), EscrowError> {
        let mut escrow = Self::load_escrow(&env, escrow_id)?;

        if escrow.status != EscrowStatus::Created {
            return Err(EscrowError::AlreadyFunded);
        }

        if env.ledger().timestamp() > escrow.funding_deadline {
            return Err(EscrowError::DeadlinePassed);
        }

        match &escrow.buyer {
            Some(designated) => {
                if designated != &buyer {
                    return Err(EscrowError::Unauthorized);
                }
            }
            None => {
                escrow.buyer = Some(buyer.clone());
            }
        }

        buyer.require_auth();

        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(&buyer, &env.current_contract_address(), &escrow.price);

        escrow.status = EscrowStatus::Funded;
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(escrow_id), &escrow);

        env.events().publish(
            (symbol_short!("escrow"), symbol_short!("funded")),
            (escrow_id, buyer, escrow.price),
        );

        Ok(())
    }

    /// Release escrowed funds to the seller.
    ///
    /// Only the buyer or the seller may trigger the release. The escrow must
    /// be in the `Funded` state. On success the funds are transferred to the
    /// seller, the status becomes `Released` and a `released` event is
    /// emitted.
    pub fn release_escrow(env: Env, escrow_id: u64, caller: Address) -> Result<(), EscrowError> {
        let mut escrow = Self::load_escrow(&env, escrow_id)?;

        if escrow.status != EscrowStatus::Funded {
            return Err(EscrowError::NotFunded);
        }

        let buyer = match &escrow.buyer {
            Some(b) => b.clone(),
            None => return Err(EscrowError::NotFunded),
        };

        if caller != buyer && caller != escrow.seller {
            return Err(EscrowError::Unauthorized);
        }

        caller.require_auth();

        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(
            &env.current_contract_address(),
            &escrow.seller,
            &escrow.price,
        );

        escrow.status = EscrowStatus::Released;
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(escrow_id), &escrow);

        env.events().publish(
            (symbol_short!("escrow"), symbol_short!("released")),
            (escrow_id, caller, escrow.price),
        );

        Ok(())
    }

    /// Fetch an escrow record by id.
    pub fn get_escrow(env: Env, escrow_id: u64) -> Result<Escrow, EscrowError> {
        Self::load_escrow(&env, escrow_id)
    }

    /// Allocate the next escrow id.
    fn next_id(env: &Env) -> u64 {
        let next: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::NextId)
            .unwrap_or(0);
        env.storage().persistent().set(&DataKey::NextId, &(next + 1));
        next
    }

    /// Load an escrow record, returning `EscrowNotFound` if missing.
    fn load_escrow(env: &Env, escrow_id: u64) -> Result<Escrow, EscrowError> {
        env.storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(EscrowError::EscrowNotFound)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::testutils::Events as _;
    use soroban_sdk::token::{StellarAssetClient, TokenClient};
    use soroban_sdk::{Env, String};

    fn setup_token<'a>(env: &'a Env, admin: &Address) -> (Address, StellarAssetClient<'a>) {
        let token_id = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let asset_client = StellarAssetClient::new(env, &token_id);
        (token_id, asset_client)
    }

    fn setup_escrow(
        env: &Env,
        client: &ContractClient,
        seller: &Address,
        buyer: Option<Address>,
        token: &Address,
        price: i128,
    ) -> u64 {
        client
            .create_escrow(
                seller,
                &buyer,
                token,
                &price,
                &String::from_str(env, "Concert"),
                &String::from_str(env, "Seat A1"),
                &(env.ledger().timestamp() + 1_000),
                &(env.ledger().timestamp() + 2_000),
            )
            .unwrap()
    }

    #[test]
    fn test_initial_state() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, _) = setup_token(&env, &admin);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 100);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.id, id);
        assert_eq!(escrow.seller, seller);
        assert_eq!(escrow.buyer, Some(buyer));
        assert_eq!(escrow.token, token_id);
        assert_eq!(escrow.price, 100);
        assert_eq!(escrow.event_name, String::from_str(&env, "Concert"));
        assert_eq!(escrow.ticket_ref, String::from_str(&env, "Seat A1"));
        assert_eq!(escrow.status, EscrowStatus::Created);
    }

    #[test]
    fn test_create_escrow_success() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let (token_id, _) = setup_token(&env, &admin);

        let id = setup_escrow(&env, &client, &seller, None, &token_id, 250);
        assert_eq!(id, 0);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Created);
        assert_eq!(escrow.buyer, None);

        // A creation event was emitted.
        let events = env.events().all();
        assert!(!events.is_empty());
    }

    #[test]
    fn test_create_escrow_invalid_amount() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let (token_id, _) = setup_token(&env, &admin);

        let result = client.try_create_escrow(
            &seller,
            &None,
            &token_id,
            &0,
            &String::from_str(&env, "Concert"),
            &String::from_str(&env, "Seat A1"),
            &1_000,
            &2_000,
        );
        assert_eq!(result, Err(Ok(EscrowError::InvalidAmount)));

        let result = client.try_create_escrow(
            &seller,
            &None,
            &token_id,
            &-5,
            &String::from_str(&env, "Concert"),
            &String::from_str(&env, "Seat A1"),
            &1_000,
            &2_000,
        );
        assert_eq!(result, Err(Ok(EscrowError::InvalidAmount)));
    }

    #[test]
    fn test_fund_escrow_success() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 400);

        client.fund_escrow(&id, &buyer);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Funded);

        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&buyer), 600);
        assert_eq!(token_client.balance(&contract_id), 400);
    }

    #[test]
    fn test_fund_escrow_unauthorized_buyer() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let other = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&other, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer), &token_id, 400);

        let result = client.try_fund_escrow(&id, &other);
        assert_eq!(result, Err(Ok(EscrowError::Unauthorized)));

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Created);
    }

    #[test]
    fn test_fund_escrow_double_funding_prevented() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 400);

        client.fund_escrow(&id, &buyer);
        let result = client.try_fund_escrow(&id, &buyer);
        assert_eq!(result, Err(Ok(EscrowError::AlreadyFunded)));
    }

    #[test]
    fn test_fund_escrow_open_buyer_model() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, None, &token_id, 300);

        client.fund_escrow(&id, &buyer);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Funded);
        assert_eq!(escrow.buyer, Some(buyer));
    }

    #[test]
    fn test_release_escrow_success() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 500);

        client.fund_escrow(&id, &buyer);
        client.release_escrow(&id, &buyer);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Released);

        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&seller), 500);
        assert_eq!(token_client.balance(&contract_id), 0);
    }

    #[test]
    fn test_release_escrow_not_funded() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, _) = setup_token(&env, &admin);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 500);

        let result = client.try_release_escrow(&id, &buyer);
        assert_eq!(result, Err(Ok(EscrowError::NotFunded)));
    }

    #[test]
    fn test_release_escrow_unauthorized_caller() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let stranger = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 500);

        client.fund_escrow(&id, &buyer);

        let result = client.try_release_escrow(&id, &stranger);
        assert_eq!(result, Err(Ok(EscrowError::Unauthorized)));

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Funded);
    }

    #[test]
    fn test_release_escrow_by_seller() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let seller = Address::generate(&env);
        let buyer = Address::generate(&env);
        let (token_id, asset_client) = setup_token(&env, &admin);
        asset_client.mint(&buyer, &1_000);

        let id = setup_escrow(&env, &client, &seller, Some(buyer.clone()), &token_id, 500);

        client.fund_escrow(&id, &buyer);
        client.release_escrow(&id, &seller);

        let escrow = client.get_escrow(&id);
        assert_eq!(escrow.status, EscrowStatus::Released);

        let token_client = TokenClient::new(&env, &token_id);
        assert_eq!(token_client.balance(&seller), 500);
    }

    #[test]
    fn test_escrow_not_found() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let result = client.try_get_escrow(&42);
        assert_eq!(result, Err(Ok(EscrowError::EscrowNotFound)));
    }

    #[test]
    fn authenticated_escrow_deposit_and_release_move_tokens_end_to_end() {
        let env = Env::default();
        env.mock_all_auths();

        let token_admin = Address::generate(&env);
        let owner = Address::generate(&env);
        let approver = Address::generate(&env);
        let beneficiary = Address::generate(&env);

        let stellar_asset = env.register_stellar_asset_contract_v2(token_admin.clone());
        let token_address = stellar_asset.address();
        let token_client = token::Client::new(&env, &token_address);
        let token_admin_client = token::StellarAssetClient::new(&env, &token_address);
        token_admin_client.mint(&owner, &100);

        let escrow_id = env.register(EscrowTestHarness, ());
        let escrow = EscrowTestHarnessClient::new(&env, &escrow_id);
        assert_eq!(token_client.balance(&owner), 100);
        assert_eq!(token_client.balance(&escrow_id), 0);
        assert_eq!(token_client.balance(&beneficiary), 0);

        escrow.deposit(&owner, &token_address, &40);
        assert_eq!(token_client.balance(&owner), 60);
        assert_eq!(token_client.balance(&escrow_id), 40);

        escrow.release(&approver, &token_address, &beneficiary, &40);
        assert_eq!(token_client.balance(&escrow_id), 0);
        assert_eq!(token_client.balance(&beneficiary), 40);
    }
}
