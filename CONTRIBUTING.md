# Contributing

Provider and validator listings go through the form below. Tokens, contracts, and dapps are curated by the Bifrost Wallet team. Curators review each provider submission before it is listed. Hand-edited catalog pull requests are closed without review. Maintainers apply tooling changes on `main`. For a code change beyond a small fix, open an issue first.

## Providers

One listing covers your provider identity and the validator NodeIDs that belong to it.

### Get listed

Submit through the listing form on bifrostwallet.com.

1. Open [bifrostwallet.com/list/provider](https://bifrostwallet.com/list/provider).
2. Connect the wallet that holds your identity address, or paste the address. Entity data is read from the EntityManager, and the network is detected from that address.
3. Fill in the name, description, website, and social links, and upload a logo ([Logo requirements](#logo-requirements)).
4. Confirm the listing acknowledgement. The checkbox is required.
5. Sign the EIP-712 `ProviderListing` typed data with the wallet that holds your identity address. The signed fields are under [Signatures](README.md#signatures).
6. Submit. The listing is checked and curated into [`bifrostwallet/assets`](https://github.com/bifrostwallet/assets), and it goes live once a curator has reviewed it.

Submissions are accepted only when signed by the identity address itself and when that address is a registered entity on-chain. Submitting again updates your pending submission. To change your listing later, submit the listing form again.

### Logo requirements

Provide a PNG or WebP of at least 128×128. Larger images are fine. The listing form cover-fits the image and converts it to the catalog form before you hash and sign.

- 128×128 WebP. A transparent background lets the mark sit on any surface. Opaque WebP, including a solid white background, is valid.
- Maximum file size 24 KB.
- Stored as `logo.webp`. `logoHash` is the SHA-256 of those WebP bytes.

A new submission that is not exactly this WebP form is rejected. Catalog images in this repository are WebP.

### Listing requirements

#### Trustworthy

The team that develops and runs the provider is known to other providers.

#### Domain linkage

Publish the same allowlisted payload on your site, in DNS, or in both places. Both places are checked. The catalog records `domainLinked` when at least one copy matches this identity and the two copies do not contradict. Curators record domain linkage after that check.

#### Domain linkage format

The payload is one or more `eip155:<chainId>:<identity>` entries, separated by commas.

| Where | What |
| --- | --- |
| HTTPS file | `https://<your-site>/.well-known/providers.txt` |
| DNS TXT | Name `_providers.<your-site>` |

```bash
curl -sS https://example.com/.well-known/providers.txt
# eip155:14:0x…,eip155:19:0x…

dig +short TXT _providers.example.com
# "eip155:14:0x…,eip155:19:0x…"
```

Check a curated identity with `./yarn verify:provider-domains --identity 0x…`. The walkthrough is on [docs.bifrostwallet.com](https://docs.bifrostwallet.com/) (data provider listing).

#### Resilient

A team keeps at most one vote-power-attracting FTSO/FSP identity on each network. Protocol submissions use infrastructure the team controls. A shared public RPC used by other providers does not meet this requirement. The listing form asks you to confirm this before you sign.

#### Independent

On a network, the provider runs on its own and keeps its own infrastructure, separate from other FTSO/FSP providers. That stack is its own FDC, FSP, feed provider, validators, and RPC node, under a single identity for that network. The listing form asks you to confirm this before you sign. The signed field is `acknowledgedResponsibilities`.

#### Available

A listed provider stays operationally active. It submits and earns FSP rewards with healthy uptime, and it runs the stack that makes that possible (FDC, FSP, feed provider, validators, and an RPC node), with enough self-bond, vote power, and stake to participate meaningfully.

Participation is judged from Flare Systems Protocol data ([fsp-rewards](https://github.com/flare-foundation/fsp-rewards)), not from self-attested uptime.

Providers whose FSP rewards are burned are delisted. So is a provider that clears its EntityManager public key, or, on Flare, has no validator registered. Curators may also delist a provider that keeps failing the advisory eligibility screen (`./yarn check:providers`). That provider can be listed again when it is healthy. An operator whose current FTSO/FSP delegation fee, or any currently validating Flare validator fee, is above 50% is delisted under [Delegation fees](#delegation-fees).

#### Node upgrades and incidents

This applies to every listed provider, including grandfathered ones.

- Keep node software up to date. Install a required upgrade, or a release that fixes a network issue, within 72 hours of its release, or before it activates if that is sooner.
- Restore an offline validator, or a data provider that has stopped submitting, within 72 hours.
- Keep your contact details on file current, and reply when curators contact you about an incident.

Curators may delist a provider that misses these deadlines or has repeated downtime. It can be listed again once it is upgraded and healthy.

#### Delegation fees

This cap is Bifrost's own listing recommendation. It is not a Flare or Songbird protocol rule. The protocols allow a higher delegation fee.

An operator remains `listed: true` when both of these hold:

- The current FTSO/FSP delegation fee is 50% or lower. A fee strictly above 50% is delisted. Exactly 50% may stay listed.
- On Flare, every validator that is currently validating charges 50% or lower. One validator above the cap delists the whole operator. Validators that are not currently validating are left out of this check.

20% is the usual fee. A fee below 20% may stay listed. There is no lower bound.

#### Listed in Bifrost Wallet

To be listed in Bifrost Wallet, curators need private outreach on file and `domainLinked: true`, together with the trustworthy, resilient, independent, and available requirements and the [node upgrade and incident rules](#node-upgrades-and-incidents) above. Outreach is submitted through the listing form, encrypted in the browser and encrypted at rest, and it stays out of this repository. Curators record domain linkage and outreach after they have checked them.

#### Initial listing guidelines

Curators use this bar when they set a new provider to `listed: true`. CI leaves that flag unchanged.

| Network | Guideline |
| --- | --- |
| Flare | Self-bond at least 9M FLR; at least 2 validators; at least 20 unique P-chain stakers and at least 2M FLR of external stake; at least 100M FLR in total, WFLR vote power and P-chain stake combined. Brands that already have a Songbird (canary) catalog entry are preferred. |
| Songbird | WSGB vote power at least 40M. |

Self-bond counts toward the Flare total. A provider that meets these guidelines is eligible for review.

#### Grandfathering

Providers that were listed before this repository went public keep `listed: true` until 31 December 2026 (date to be confirmed with the provider community) without the domain linkage and ownership signature requirements. After 31 December 2026, a listed provider without a self-signature and `domainLinked: true` is set to `listed: false`. A delisted provider is listed again once it meets the requirements.

## Tokens

Token metadata is curated by Bifrost Wallet. Package lookups are in [Using the package](README.md#using-the-package).

EVM catalogs live under `data/tokens/eip155-<id>/<address|native>/` with `info.json` and `logo.webp`. The native gas token uses `address: null` and the directory `native/`, with no separate `native` boolean.

XRPL mainnet issued tokens live under `data/tokens/xrpl-0/<issuer>/<currency>/`. `issuer` is the classic r-address in exact case. `currency` is the on-ledger code: a 3-character code in exact case, or 40-hex uppercase. Lookup uses issuer and currency, and keeps that exact case. `symbol` is the decoded currency. XRPL tokens carry no decimals. AMM LP tokens (40-hex currency codes starting with `03`) are left unlisted.

Every `info.json` includes `coingeckoId` (`string` or `null`). CoinGecko is used for id resolution and optional price hints. The catalog list, and on-chain name, symbol, and decimals, stay as curated.

`coingeckoId` is the id that prices the token. A token with its own CoinGecko id uses it, as WETH uses `weth`. A wrapped native coin without one uses the native coin's id, because it is redeemable 1:1: WFLR uses `flare-networks` and WHYPE uses `hyperliquid`. USDT and USD₮0 use `tether`. These mappings carry no flag.

`coingeckoOverride: true` marks a `coingeckoId` that is a stand-in until CoinGecko lists the token under its own id. FXRP outside Flare uses FXRP's own id `flare-bridged-xrp-flare` this way until a copy gets an id of its own, and Enosys's bridged ETH (eETH, exETH) uses `ethereum`. `coingeckoOverride` needs a string `coingeckoId`.

`feeOnTransfer: true` marks a token whose transfers deliver less than the amount sent. Swap routing in Bifrost Wallet skips these tokens. Leave the field out for a token without a transfer fee.

Curators add one EVM token with the chain directory and the contract address:

```bash
./yarn add:token eip155-1 0x1f9840a85d5af5bf1d1762f925bdaddc4201f984
./yarn add:token eip155-14 0x06fb7579e28e1ca55afa52272296a89a879d690a 0x<pool or holder>
```

The command reads that token's name, symbol, and decimals from the chain's `*_NODE_URL`. It trims both strings, keeps internal spaces and `.`, and refuses an empty value, a bytes32 `name()` or `symbol()`, or a symbol already used on that chain. It also refuses a contract whose `balanceOf()` cannot be read with one million gas, which is what the wallet gives each token: a token must report balances to be listed. The logo comes from CoinGecko and is stored as 128×128 WebP at most 24 KB (`cwebp` from libwebp, same as dapp logos). It writes `info.json` and `logo.webp` for that address only, and leaves the rest of the catalog unread on-chain.

After writing the token, `add:token` downloads CoinGecko's coin list once and prints every token on that chain whose `coingeckoId` is `null` or marked `coingeckoOverride`, where CoinGecko now lists that contract under an id the catalog does not use. It changes nothing: edit `coingeckoId` by hand when a suggestion is right, and drop `coingeckoOverride` when the token gets its own id. If CoinGecko cannot be reached, it warns and the token is still added. Pass `--skip-id-check` to skip this step, for example on every token but the last when adding several at once.

To remove a token, run `./yarn remove:token <chain> <address>`. It refuses when another catalog file, such as a contract entry, still uses that address. After removing the token it prints the same CoinGecko id suggestions for that chain, unless you pass `--skip-id-check`.

`add:token` also simulates a transfer with `eth_call`, temporarily replacing the code of up to three recent holders (taken from `Transfer` logs) with a small probe that sends 1% of their balance and reads what the recipient receives. When the recipient gets less, it sets `feeOnTransfer: true`. A token without recent transfers cannot be checked that way, and the command stops without writing it. Pass a holder address, such as the token's main pool, as the third argument.

```bash
./yarn check:tokens -- --skip-onchain
```

`./yarn check:tokens` rejects a new duplicate EVM symbol. Symbols that were already duplicated stay allowed. For each chain whose `*_NODE_URL` is set, it also fails on a token whose `symbol()` cannot be read, or whose `balanceOf()` cannot be read with one million gas. A token that no longer reports a balance is removed, or its address corrected.

## Dapps

Dapps are curated by the Bifrost team, the same as tokens and contracts.

Each dapp lives at `data/dapps/<slug>/` with `info.json` and one `logo.webp`. `logoHash` is the SHA-256 of that file. `title` is the display name. Dapps have no categories or featured flag, and the git catalog has no `all.json`. The package publishes the entries as `dapps/dapps.json`. `assets.getDapps()` returns every dapp, and `assets.getDapp(slug)` returns one. Show the logo with `logoURL`. `verifyLogoHash(bytes, logoHash)` is optional when you already have the file.

### Dapp URLs

Dapp URLs come from an official project source: the project's own docs or GitHub org, a verified X account, a flare.network ecosystem link, or the contract deployer docs. A name on its own is not a source. A dapp `chains` list is confirmed the same way, and only ids in `DAPP_CHAINS` are stored.

### Popular dapps

Popular dapps are hand-edited in `data/dapps/popular.json`: an array of up to 10 dapp slugs, in the order the wallet shows them. The package returns it from `getPopularDapps()`. An empty array shows no Popular list.

```bash
./yarn check:dapps
```

`./yarn check:dapps` fails when an `info.json` breaks the schema (title, description, https URL, `logoURL`, `logoHash`, allowed CAIP-2 chains), when `logo.webp` is missing, not WebP, the wrong size, or a different hash, and when `popular.json` names a missing slug, repeats one, or lists more than 10.

## Contracts

Contract names are shown in Bifrost Wallet transaction-review modals. This catalog is the fallback that turns an address into a readable name such as `Bifrost Wallet: Collateral Pool`. Package lookups are in [Using the package](README.md#other-lookups).

Entries live at `data/contracts/eip155-<id>/<lowercase-address>.json` (path-safe CAIP-2). The directory is the chain: `eip155-14` (Flare) is CAIP-2 `eip155:14`. The filename is the address.

Named XRPL accounts use the same record under `data/contracts/xrpl-0/` (XRPL mainnet, CAIP-2 `xrpl:0`). XRPL testnet is not curated. The address and the filename are the classic r-address in its exact case, because XRPL addresses are case-sensitive. `getContract` looks them up exactly, while EVM addresses match in any case. An example is an FAssets Core Vault, which FXRP mints pay into. The file stores `address`, `contractName`, `category`, and an optional `project` slug. An XRPL account may also store `requiresDestinationTag: true`, and a vault stores `description` and may store `curator`, both described below. It leaves out `chain`, `dapp`, `projectName`, `logoURL`, and `logoHash`. Contracts have no aggregate `all.json`, no `listed` flag, and no provider link. Token contracts live in `tokens/`.

`project` names a folder `data/contracts/projects/<slug>/` with `info.json` (`name` only) and `logo.webp`. Several contracts can share one project. The package build adds `project`, `projectName`, `logoURL`, and `logoHash` to each published contract, so `getContract` returns them in one lookup. `projectName` is the project `name`. `category` is a `CONTRACT_CATEGORIES` id. Display the label from `CONTRACT_CATEGORY_LABELS`.

A contract may keep its own `logo.webp` in `data/contracts/eip155-<id>/<address>/`, next to its JSON. That file wins over the project logo. The package sets `logoURL` to the file that won, and `logoHash` to the SHA-256 of that WebP. Logos are 128×128 WebP, maximum 24 KB. A transparent background lets the mark sit on any surface. Opaque WebP, including a solid white background, is valid.

```json
{
  "address": "0xabc…",
  "project": "bifrostwallet-com",
  "contractName": "Collateral Pool",
  "category": "fassets"
}
```

`category` is one of the values below. A new category needs product approval before it is added.

- `dex`: swap routers and AMMs
- `aggregator`: routes swaps across several DEXes
- `bridge`: cross-chain messaging and token transfers
- `lending`: money markets (supply, borrow, liquidation)
- `staking`: delegating or restaking for rewards
- `vault`: vaults that take deposits and issue a share token (ERC-4626 and similar). Bifrost Wallet's Earn view lists the vaults in this category
- `yield-trading`: yield tokenization and trading of principal and yield tokens
- `perpetuals`: perpetual futures and leveraged trading
- `predictions`: prediction markets
- `nft-marketplace`: NFT trading venues
- `governance`: voting, DAO and governance contracts
- `fassets`: FAssets system contracts (asset managers, agent vaults, collateral pools) and the XRPL Core Vaults
- `rewards`: protocol-level reward, airdrop and claim managers
- `exchange`: deposit and other known accounts of centralized exchanges and custodial services. An exchange account has no `project`. Its `contractName` is the name of the exchange alone, and it carries its own `logo.webp`. Every account of one exchange uses the same logo
- `burn`: burn and black-hole addresses. Nobody holds the key, so anything sent there is gone
- `other`: deliberate rare fallback

`requiresDestinationTag` is for XRPL accounts only. Set it to `true` when a payment to the account must carry a destination tag, as with an exchange deposit account that credits users by tag. Leave it out otherwise. The value is curated: it stays `true` whether or not the account sets `RequireDestTag` on the ledger, so a wallet can ask for the tag without reading the account. The published contract carries the same field.

`description` and `curator` are for `category: "vault"` only and are rejected on any other category. Every vault has a `description`: one or two sentences on what the vault does with deposits and what can go wrong, written for the wallet's vault details screen. It follows the dapp description rules (printable ASCII, 10–350 characters, no leading or trailing space). `curator` is the project slug of whoever chooses where the deposits go, set only when that is not the vault's own project. The curator is a project like any other: add `data/contracts/projects/<slug>/` with its `info.json` name and `logo.webp` first, and reuse that one slug for every vault the same entity runs. Fees are not stored here: the wallet gets them from the vault contract. The published contract carries the description as is, and the curator as `{ project, name, logoURL, logoHash }`, resolved from the slug the same way as `projectName` and the contract logo.

```bash
./yarn check:contracts
```

## Package logos

Show a logo with its `logoURL`. `createAssets()` takes an optional `baseURL`. Omit it and logo URLs use jsDelivr for the installed release tag (`https://cdn.jsdelivr.net/gh/bifrostwallet/assets@<version>/data/`). To self-host, clone the tag that matches the installed package, upload the `logo.webp` files under `data/`, and set `baseURL` to that public URL, for example `https://assets.example.com/`. The steps are in [Self-hosting logos](README.md#self-hosting-logos). Download the logo, then `verifyLogoHash(bytes, logoHash)` checks those file bytes ([Optional: check a downloaded logo](README.md#optional-check-a-downloaded-logo)).

Provider `all.json` logo URLs use jsDelivr `@main`, because that file is for callers that fetch the current catalog. Updates there can take up to 12 hours to appear because jsDelivr caches branch URLs for up to 12 hours ([Caching](https://www.jsdelivr.com/documentation#id-caching)). Do not point logo URLs at raw GitHub file hosts.
