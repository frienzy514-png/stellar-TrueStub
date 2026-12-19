//! Happy-path lifecycle tests for the escrow contract (issue #809).
//!
//! These tests drive a single escrow from creation through funding and
//! confirmation/release, using fixed, valid Stellar account addresses and a
//! realistic USDC-denominated ticket price. Each step asserts the resulting
//! state, the unchanged escrow amount, the recorded authorization, and the
//! emitted contract event.

use super::*;
use soroban_sdk::testutils::Events as _;
use soroban_sdk::{Address, Env, Event as _, String as SdkString};

/// Fixed Stellar account addresses (valid StrKey checksums) so test failures
/// are easy to read and reproduce.
const SELLER_ADDR: &str = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const BUYER_ADDR: &str = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const ADMIN_ADDR: &str = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
const RESOLVER_ADDR: &str = "GC3C4AKRBQLHOJ45U4XG35ESVWRDECWO5XLDGYADO6DPR3L7KIDVUMML";

/// 15.05 USDC, a realistic secondary-market ticket price, expressed in the
/// asset's smallest unit (7 decimals).
const TICKET_PRICE: i128 = 150_500_000;

struct Parties {
    seller: Address,
    buyer: Address,
    admin: Address,
    resolver: Address,
}

fn account(env: &Env, address: &str) -> Address {
    Address::from_string(&SdkString::from_str(env, address))
}

fn realistic_parties(env: &Env) -> Parties {
    Parties {
        seller: account(env, SELLER_ADDR),
        buyer: account(env, BUYER_ADDR),
        admin: account(env, ADMIN_ADDR),
        resolver: account(env, RESOLVER_ADDR),
    }
}

fn assert_only_auth(env: &Env, expected: &Address) {
    let auths = env.auths();
    assert_eq!(auths.len(), 1, "expected exactly one authorization entry");
    assert_eq!(&auths[0].0, expected, "unexpected authorized address");
}

fn assert_single_event(env: &Env, expected: soroban_sdk::xdr::ContractEvent) {
    let events = env.events().all();
    let emitted = events.events();
    assert_eq!(emitted.len(), 1, "expected exactly one contract event");
    assert_eq!(emitted[0], expected);
}

#[test]
fn happy_path_create_fund_deliver_approve_full_lifecycle() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(&env, &contract_id);
    let parties = realistic_parties(&env);

    // 1. Create: seller initializes the escrow with realistic parties and price.
    client.initialize(
        &parties.seller,
        &parties.buyer,
        &parties.admin,
        &parties.resolver,
        &TICKET_PRICE,
    );
    assert_only_auth(&env, &parties.seller);
    assert_single_event(
        &env,
        EscrowInitialized {
            seller: parties.seller.clone(),
            buyer: parties.buyer.clone(),
            admin: parties.admin.clone(),
            resolver: parties.resolver.clone(),
            amount: TICKET_PRICE,
            state: EscrowState::Created,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Created);
    let config = client.get_config();
    assert_eq!(config.seller, parties.seller);
    assert_eq!(config.buyer, parties.buyer);
    assert_eq!(config.admin, parties.admin);
    assert_eq!(config.resolver, parties.resolver);
    assert_eq!(config.amount, TICKET_PRICE);

    // 2. Fund: buyer locks the ticket price in escrow.
    client.fund(&parties.buyer);
    assert_only_auth(&env, &parties.buyer);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Created,
            to: EscrowState::Funded,
            caller: parties.buyer.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Funded);
    assert_eq!(client.get_config().amount, TICKET_PRICE);

    // 3. Deliver: seller confirms the ticket was handed over.
    client.mark_delivered(&parties.seller);
    assert_only_auth(&env, &parties.seller);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Funded,
            to: EscrowState::Delivered,
            caller: parties.seller.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Delivered);
    assert_eq!(client.get_config().amount, TICKET_PRICE);

    // 4. Confirm/release: buyer approves, completing the escrow.
    client.approve(&parties.buyer);
    assert_only_auth(&env, &parties.buyer);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Delivered,
            to: EscrowState::Completed,
            caller: parties.buyer.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Completed);

    // Final state: Completed, with the escrowed amount preserved and all roles
    // unchanged. Token custody is not part of this contract yet (see #815/#819),
    // so the escrow's balance is the immutable amount recorded at initialize.
    let final_config = client.get_config();
    assert_eq!(final_config.amount, TICKET_PRICE);
    assert_eq!(final_config.seller, parties.seller);
    assert_eq!(final_config.buyer, parties.buyer);
    assert_eq!(final_config.admin, parties.admin);
    assert_eq!(final_config.resolver, parties.resolver);

    // Completed is terminal: no further transition is accepted, and failed
    // calls leave the state untouched.
    assert_eq!(
        client.try_fund(&parties.buyer),
        Err(Ok(Error::InvalidFundState))
    );
    assert_eq!(
        client.try_cancel(&parties.seller),
        Err(Ok(Error::InvalidCancelState))
    );
    assert_eq!(
        client.try_mark_delivered(&parties.seller),
        Err(Ok(Error::InvalidDeliverState))
    );
    assert_eq!(
        client.try_approve(&parties.buyer),
        Err(Ok(Error::InvalidApproveState))
    );
    assert_eq!(
        client.try_raise_dispute(&parties.buyer),
        Err(Ok(Error::InvalidDisputeState))
    );
    assert_eq!(
        client.try_resolve_dispute(&parties.resolver, &false),
        Err(Ok(Error::InvalidResolveState))
    );
    assert_eq!(client.get_state(), EscrowState::Completed);
}

#[test]
fn happy_path_dispute_resolution_releases_to_seller() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(&env, &contract_id);
    let parties = realistic_parties(&env);

    client.initialize(
        &parties.seller,
        &parties.buyer,
        &parties.admin,
        &parties.resolver,
        &TICKET_PRICE,
    );
    client.fund(&parties.buyer);
    client.mark_delivered(&parties.seller);

    // Seller raises a dispute after delivery; the resolver releases funds.
    client.raise_dispute(&parties.seller);
    assert_only_auth(&env, &parties.seller);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Delivered,
            to: EscrowState::Disputed,
            caller: parties.seller.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Disputed);

    client.resolve_dispute(&parties.resolver, &true);
    assert_only_auth(&env, &parties.resolver);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Disputed,
            to: EscrowState::Resolved,
            caller: parties.resolver.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Resolved);
    assert_eq!(client.get_config().amount, TICKET_PRICE);
}

#[test]
fn happy_path_cancel_before_funding_emits_event() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(EscrowContract, ());
    let client = EscrowContractClient::new(&env, &contract_id);
    let parties = realistic_parties(&env);

    client.initialize(
        &parties.seller,
        &parties.buyer,
        &parties.admin,
        &parties.resolver,
        &TICKET_PRICE,
    );
    client.cancel(&parties.seller);
    assert_only_auth(&env, &parties.seller);
    assert_single_event(
        &env,
        EscrowStateChanged {
            from: EscrowState::Created,
            to: EscrowState::Cancelled,
            caller: parties.seller.clone(),
            amount: TICKET_PRICE,
        }
        .to_xdr(&env, &contract_id),
    );
    assert_eq!(client.get_state(), EscrowState::Cancelled);
    assert_eq!(client.get_config().amount, TICKET_PRICE);
}
