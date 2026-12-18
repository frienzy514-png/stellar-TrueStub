//! TrueStub escrow contract.
//!
//! Holds a buyer's payment for a ticket in a supported asset. The admin
//! configures which assets are accepted and who the dispute resolver is.
#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, Env, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// `initialize` was already called.
    AlreadyInitialized = 1,
    /// `initialize` has not been called yet.
    NotInitialized = 2,
    /// Amount is zero or negative.
    InvalidAmount = 3,
    /// Asset is not on the admin's supported list.
    UnsupportedAsset = 4,
    /// No escrow exists with the given ID.
    EscrowNotFound = 5,
    /// The escrow is not in the status this call requires.
    InvalidStatus = 6,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    /// Created but not yet funded.
    Created,
    /// The buyer's payment is held by the contract.
    Funded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub id: u64,
    pub buyer: Address,
    pub seller: Address,
    pub asset: Address,
    pub amount: i128,
    pub status: EscrowStatus,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Resolver,
    SupportedAsset(Address),
    EscrowCount,
    Escrow(u64),
}

#[contract]
pub struct EscrowContract;

fn read_admin(env: &Env) -> Result<Address, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotInitialized)
}

fn require_admin(env: &Env) -> Result<(), Error> {
    read_admin(env)?.require_auth();
    Ok(())
}

fn asset_supported(env: &Env, asset: &Address) -> bool {
    env.storage()
        .instance()
        .has(&DataKey::SupportedAsset(asset.clone()))
}

fn write_escrow(env: &Env, escrow: &Escrow) {
    env.storage()
        .persistent()
        .set(&DataKey::Escrow(escrow.id), escrow);
}

#[contractimpl]
impl EscrowContract {
    /// Set the admin, the dispute resolver and the initially supported assets.
    /// Can only be called once.
    pub fn initialize(
        env: Env,
        admin: Address,
        resolver: Address,
        assets: Vec<Address>,
    ) -> Result<(), Error> {
        let storage = env.storage().instance();
        if storage.has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Resolver, &resolver);
        for asset in assets.iter() {
            storage.set(&DataKey::SupportedAsset(asset), &true);
        }
        Ok(())
    }

    pub fn admin(env: Env) -> Result<Address, Error> {
        read_admin(&env)
    }

    pub fn resolver(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Resolver)
            .ok_or(Error::NotInitialized)
    }

    /// Replace the dispute resolver. Admin only.
    pub fn set_resolver(env: Env, new_resolver: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::Resolver, &new_resolver);
        Ok(())
    }

    /// Add (`supported = true`) or remove an accepted asset. Admin only.
    pub fn set_asset_supported(env: Env, asset: Address, supported: bool) -> Result<(), Error> {
        require_admin(&env)?;
        let key = DataKey::SupportedAsset(asset);
        if supported {
            env.storage().instance().set(&key, &true);
        } else {
            env.storage().instance().remove(&key);
        }
        Ok(())
    }

    pub fn is_asset_supported(env: Env, asset: Address) -> bool {
        asset_supported(&env, &asset)
    }

    /// Create an escrow and return its ID (IDs start at 1). The amount must be
    /// positive and the asset must be supported.
    pub fn create_escrow(
        env: Env,
        buyer: Address,
        seller: Address,
        asset: Address,
        amount: i128,
    ) -> Result<u64, Error> {
        read_admin(&env)?;
        buyer.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if !asset_supported(&env, &asset) {
            return Err(Error::UnsupportedAsset);
        }
        let id = Self::escrow_count(env.clone()) + 1;
        env.storage().instance().set(&DataKey::EscrowCount, &id);
        write_escrow(
            &env,
            &Escrow {
                id,
                buyer,
                seller,
                asset,
                amount,
                status: EscrowStatus::Created,
            },
        );
        Ok(id)
    }

    /// Transfer the escrow amount from the buyer to this contract. The asset
    /// must still be supported and the escrow must be `Created`.
    pub fn fund(env: Env, escrow_id: u64) -> Result<(), Error> {
        let mut escrow = Self::get_escrow(env.clone(), escrow_id)?;
        if escrow.status != EscrowStatus::Created {
            return Err(Error::InvalidStatus);
        }
        if !asset_supported(&env, &escrow.asset) {
            return Err(Error::UnsupportedAsset);
        }
        escrow.buyer.require_auth();
        token::Client::new(&env, &escrow.asset).transfer(
            &escrow.buyer,
            &env.current_contract_address(),
            &escrow.amount,
        );
        escrow.status = EscrowStatus::Funded;
        write_escrow(&env, &escrow);
        Ok(())
    }

    /// Escrow details (parties, asset, amount and status), or
    /// `Error::EscrowNotFound` if the ID does not exist.
    pub fn get_escrow(env: Env, escrow_id: u64) -> Result<Escrow, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(Error::EscrowNotFound)
    }

    pub fn escrow_exists(env: Env, escrow_id: u64) -> bool {
        env.storage().persistent().has(&DataKey::Escrow(escrow_id))
    }

    /// Number of escrows created, which is also the highest ID in use.
    pub fn escrow_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::EscrowCount)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test;
