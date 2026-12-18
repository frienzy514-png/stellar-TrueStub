//! Placeholder Soroban contract.
//!
//! This exists so `contracts/` has a real, buildable example rather than an
//! empty folder. Nothing in the app calls this — TrueStub's escrow today
//! runs entirely through Trustless Work's hosted contracts (see the
//! workspace README). Swap this out once there's an actual custom contract
//! to write.
#![no_std]
use soroban_sdk::{contract, contractimpl, vec, Env, Symbol, Vec};

#[contract]
pub struct Contract;

#[contractimpl]
impl Contract {
    pub fn hello(env: Env, to: Symbol) -> Vec<Symbol> {
        vec![&env, Symbol::new(&env, "Hello"), to]
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, token, Address, Env};

    // Test-only harness: the production contract remains the documented
    // hello-world placeholder until a real escrow is designed.
    #[contract]
    pub struct EscrowTestHarness;

    #[contractimpl]
    impl EscrowTestHarness {
        pub fn deposit(env: Env, owner: Address, token_address: Address, amount: i128) {
            owner.require_auth();
            token::Client::new(&env, &token_address).transfer(
                &owner,
                &env.current_contract_address(),
                &amount,
            );
        }

        pub fn release(
            env: Env,
            approver: Address,
            token_address: Address,
            beneficiary: Address,
            amount: i128,
        ) {
            approver.require_auth();
            token::Client::new(&env, &token_address).transfer(
                &env.current_contract_address(),
                &beneficiary,
                &amount,
            );
        }
    }

    #[test]
    fn test_hello() {
        let env = Env::default();
        let contract_id = env.register(Contract, ());
        let client = ContractClient::new(&env, &contract_id);

        let words = client.hello(&Symbol::new(&env, "Dev"));
        assert_eq!(
            words,
            vec![&env, Symbol::new(&env, "Hello"), Symbol::new(&env, "Dev")]
        );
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
