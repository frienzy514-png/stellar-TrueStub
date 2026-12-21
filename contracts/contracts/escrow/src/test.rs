extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{vec, IntoVal};

struct Setup {
    env: Env,
    contract_id: Address,
    admin: Address,
    resolver: Address,
    buyer: Address,
    seller: Address,
    asset: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let resolver = Address::generate(&env);
        let buyer = Address::generate(&env);
        let seller = Address::generate(&env);
        let asset = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let contract_id = env.register(EscrowContract, ());
        EscrowContractClient::new(&env, &contract_id).initialize(
            &admin,
            &resolver,
            &vec![&env, asset.clone()],
        );
        Self {
            env,
            contract_id,
            admin,
            resolver,
            buyer,
            seller,
            asset,
        }
    }

    fn client(&self) -> EscrowContractClient<'_> {
        EscrowContractClient::new(&self.env, &self.contract_id)
    }

    fn create(&self, amount: i128) -> u64 {
        self.client()
            .create_escrow(&self.buyer, &self.seller, &self.asset, &amount)
    }
}

#[test]
fn initialize_stores_config() {
    let s = Setup::new();
    assert_eq!(s.client().admin(), s.admin);
    assert_eq!(s.client().resolver(), s.resolver);
    assert!(s.client().is_asset_supported(&s.asset));
}

#[test]
fn initialize_twice_fails() {
    let s = Setup::new();
    let result = s
        .client()
        .try_initialize(&s.admin, &s.resolver, &vec![&s.env]);
    assert_eq!(result, Err(Ok(Error::AlreadyInitialized)));
}

#[test]
fn admin_can_update_resolver() {
    let s = Setup::new();
    let new_resolver = Address::generate(&s.env);
    s.client().set_resolver(&new_resolver);
    assert_eq!(s.env.auths()[0].0, s.admin);
    assert_eq!(s.client().resolver(), new_resolver);
}

#[test]
fn non_admin_cannot_update_resolver() {
    let s = Setup::new();
    let intruder = Address::generate(&s.env);
    let new_resolver = Address::generate(&s.env);
    let result = s
        .client()
        .mock_auths(&[MockAuth {
            address: &intruder,
            invoke: &MockAuthInvoke {
                contract: &s.contract_id,
                fn_name: "set_resolver",
                args: (new_resolver.clone(),).into_val(&s.env),
                sub_invokes: &[],
            },
        }])
        .try_set_resolver(&new_resolver);
    assert!(result.is_err());
    assert_eq!(s.client().resolver(), s.resolver);
}

#[test]
fn create_rejects_zero_and_negative_amounts() {
    let s = Setup::new();
    for amount in [0, -1, i128::MIN] {
        let result = s
            .client()
            .try_create_escrow(&s.buyer, &s.seller, &s.asset, &amount);
        assert_eq!(result, Err(Ok(Error::InvalidAmount)));
    }
    assert_eq!(s.client().escrow_count(), 0);
}

#[test]
fn create_accepts_smallest_positive_amount() {
    let s = Setup::new();
    let id = s.create(1);
    assert_eq!(s.client().get_escrow(&id).amount, 1);
}

#[test]
fn create_rejects_unsupported_asset() {
    let s = Setup::new();
    let other = s
        .env
        .register_stellar_asset_contract_v2(s.admin.clone())
        .address();
    let result = s
        .client()
        .try_create_escrow(&s.buyer, &s.seller, &other, &100);
    assert_eq!(result, Err(Ok(Error::UnsupportedAsset)));
}

#[test]
fn get_escrow_returns_details() {
    let s = Setup::new();
    let id = s.create(500);
    assert_eq!(id, 1);
    assert_eq!(
        s.client().get_escrow(&id),
        Escrow {
            id,
            buyer: s.buyer.clone(),
            seller: s.seller.clone(),
            asset: s.asset.clone(),
            amount: 500,
            status: EscrowStatus::Created,
        }
    );
    assert!(s.client().escrow_exists(&id));
    assert_eq!(s.client().escrow_count(), 1);
}

#[test]
fn get_escrow_missing_id_returns_not_found() {
    let s = Setup::new();
    assert_eq!(
        s.client().try_get_escrow(&99),
        Err(Ok(Error::EscrowNotFound))
    );
    assert!(!s.client().escrow_exists(&99));
}

#[test]
fn fund_moves_tokens_and_updates_status() {
    let s = Setup::new();
    token::StellarAssetClient::new(&s.env, &s.asset).mint(&s.buyer, &1_000);
    let id = s.create(400);

    s.client().fund(&id);

    let token = token::Client::new(&s.env, &s.asset);
    assert_eq!(token.balance(&s.buyer), 600);
    assert_eq!(token.balance(&s.contract_id), 400);
    assert_eq!(s.client().get_escrow(&id).status, EscrowStatus::Funded);
    assert_eq!(s.client().try_fund(&id), Err(Ok(Error::InvalidStatus)));
}

#[test]
fn fund_rejects_asset_no_longer_supported() {
    let s = Setup::new();
    let id = s.create(400);
    s.client().set_asset_supported(&s.asset, &false);
    assert_eq!(s.client().try_fund(&id), Err(Ok(Error::UnsupportedAsset)));
}

#[test]
fn fund_missing_id_returns_not_found() {
    let s = Setup::new();
    assert_eq!(s.client().try_fund(&7), Err(Ok(Error::EscrowNotFound)));
}
