# Testnet deployment flow for `contracts/`

Tracking issue: #821 (supersedes the original plan in #29).

## Status: documented, execution blocked

There is not yet a TrueStub-owned escrow contract. `hello-world` is only a
workspace placeholder and is not meant to ship; the deployment script refuses
to deploy it. The flow below is ready to use after a real contract is added to
`contracts/contracts/`, listed in the workspace `Cargo.toml`, and given a
reviewed testnet interface. Until then, do not deploy the placeholder as a
product contract.

The hosted Trustless Work contracts used by the application are not deployed
from this workspace and are outside this procedure.

## Prerequisites and network configuration

Install a stable Rust toolchain, add the Wasm target, and install the Stellar
CLI (`stellar`). From the repository root:

```bash
rustup target add wasm32-unknown-unknown
```

Configure a CLI network alias for Stellar Testnet. These values are the
Soroban RPC endpoint and testnet passphrase; use the CLI's current network
configuration command if its syntax differs from your installed version:

```bash
stellar network add --global testnet \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase 'Test SDF Network ; September 2015'
```

Create and fund a testnet identity. Funding uses Friendbot and is for test
assets only:

```bash
stellar keys generate testnet-deployer --network testnet
stellar keys fund testnet-deployer --network testnet
```

Required deployment values:

| Value | Meaning |
| --- | --- |
| `CONTRACT_PACKAGE` | Cargo package name for the real contract workspace member. |
| `CONTRACT_WASM` | Path to that package's release `.wasm`, relative to the repository root or absolute. |
| `SOURCE_ACCOUNT` | Stellar CLI identity alias for a funded testnet account authorized to deploy. |
| Network alias `testnet` | Must resolve to the Testnet RPC endpoint and passphrase above. |

The script never accepts a production network argument: it always passes
`--network testnet`. It prints the deploy CLI result, including the contract ID;
record that ID with the matching network and WASM hash.

## Repeatable build and deploy

Once a real package exists, choose its Cargo package name and the artifact path
produced by the workspace build. Run this from the repository root:

```bash
export CONTRACT_PACKAGE='your-real-contract-package'
export CONTRACT_WASM='contracts/target/wasm32-unknown-unknown/release/your_real_contract_package.wasm'
export SOURCE_ACCOUNT='testnet-deployer'
./contracts/scripts/deploy-testnet.sh
```

The script runs the equivalent of this build command before deploying:

```bash
cargo build \
  --manifest-path contracts/Cargo.toml \
  --package "$CONTRACT_PACKAGE" \
  --target wasm32-unknown-unknown \
  --release
```

It then runs:

```bash
stellar contract deploy \
  --wasm "$CONTRACT_WASM" \
  --source "$SOURCE_ACCOUNT" \
  --network testnet
```

The package and artifact names above are examples only; replace them with the
real workspace member and its actual output path. The script checks that the
artifact exists and deliberately exits before deployment if
`CONTRACT_PACKAGE=hello-world`.

## Invoke the deployed contract

Set the contract ID returned by the deploy command and invoke a function from
the actual contract's interface. Replace the example method and argument flags
with that contract's generated CLI interface:

```bash
export CONTRACT_ID='C...'
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source "$SOURCE_ACCOUNT" \
  --network testnet \
  -- <contract-method> --<argument> <value>
```

For CLI syntax illustration only, the current placeholder's `hello(to: Symbol)`
method can be called like this if someone has independently deployed that
non-production example:

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source "$SOURCE_ACCOUNT" \
  --network testnet \
  -- hello --to World
```

Do not use this placeholder invocation as evidence that an escrow has been
deployed or is integrated with the application.

## Remaining blockers

- A real TrueStub escrow contract and its reviewed interface must exist.
- Its package must be added to the `contracts/` workspace, with a documented
  artifact path and test coverage.
- The contract's upgrade administrator, initialization inputs, token/address
  configuration, and security review must be settled before deployment.
- The app currently calls Trustless Work's hosted contracts; no deployed
  contract ID is wired into `apps/frontend` or `apps/backend`.
- Testnet deployment and invocation still require a funded test identity and
  a compatible Stellar CLI; no live deployment was made as part of this change.
