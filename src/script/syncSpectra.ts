import * as fs from "node:fs";
import * as path from "node:path";
import { type Address, createPublicClient, http, type PublicClient, parseAbi } from "viem";
import { flare } from "viem/chains";
import { BLOCKCHAIN_NETWORKS } from "../config.js";
import { writeFormattedJson } from "../convert.js";
import { isMain } from "../isMain.js";
import { CHAIN_RPC_RETRY_COUNT, CHAIN_RPC_RETRY_DELAY_MS } from "../onchain.js";
import { assertCuratedName, assertCuratedSymbol } from "../tokenSymbols.js";
import { type EvmToken, listTokenDirs, loadEvmToken, sortEvmToken } from "../tokens.js";

/**
 * Add every Spectra principal token (PT) on Flare that has not matured and is
 * not in the catalog yet. The PT gets the logo of the token it is a principal
 * of: the IBT, else the vault share a Spectra wrapper holds, else its asset. Matured PTs are left as they are.
 *
 *   ./yarn sync:spectra
 */

export const SPECTRA_FLARE_REGISTRY: Address = "0x3da466f5be8024405a366538ed7949b4ce9f015d";
export const SPECTRA_CHAIN = "eip155-14";
export const SPECTRA_SUMMARY = "spectra-summary.md";

export type PrincipalToken = {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  maturity: number;
  ibt: string;
  ibtShare: string | null;
  ibtAsset: string | null;
};

export interface SpectraReader {
  principalTokens(): Promise<PrincipalToken[]>;
}

const registryAbi = parseAbi([
  "function pTCount() view returns (uint256)",
  "function getPTAt(uint256) view returns (address)",
]);
const ptAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function maturity() view returns (uint256)",
  "function getIBT() view returns (address)",
]);
const vaultAbi = parseAbi([
  "function asset() view returns (address)",
  "function vaultShare() view returns (address)",
]);

export function spectraReader(client: PublicClient): SpectraReader {
  return {
    async principalTokens() {
      const count = await client.readContract({
        address: SPECTRA_FLARE_REGISTRY,
        abi: registryAbi,
        functionName: "pTCount",
      });
      const addresses = await client.multicall({
        allowFailure: false,
        contracts: Array.from({ length: Number(count) }, (_, index) => ({
          address: SPECTRA_FLARE_REGISTRY,
          abi: registryAbi,
          functionName: "getPTAt" as const,
          args: [BigInt(index)] as const,
        })),
      });
      const contracts = (functionName: "name" | "symbol" | "decimals" | "maturity" | "getIBT") =>
        addresses.map((address) => ({ address, abi: ptAbi, functionName }));
      const [names, symbols, decimals, maturities, ibts] = await Promise.all([
        client.multicall({ allowFailure: false, contracts: contracts("name") }),
        client.multicall({ allowFailure: false, contracts: contracts("symbol") }),
        client.multicall({ allowFailure: false, contracts: contracts("decimals") }),
        client.multicall({ allowFailure: false, contracts: contracts("maturity") }),
        client.multicall({ allowFailure: false, contracts: contracts("getIBT") }),
      ]);
      const wrapped = (functionName: "asset" | "vaultShare") =>
        client.multicall({
          allowFailure: true,
          contracts: ibts.map((ibt) => ({ address: ibt as Address, abi: vaultAbi, functionName })),
        });
      const [assets, shares] = await Promise.all([wrapped("asset"), wrapped("vaultShare")]);
      return addresses.map((address, index) => {
        const asset = assets[index];
        const share = shares[index];
        return {
          address: address.toLowerCase(),
          name: String(names[index]),
          symbol: String(symbols[index]),
          decimals: Number(decimals[index]),
          maturity: Number(maturities[index]),
          ibt: String(ibts[index]).toLowerCase(),
          ibtShare: share?.status === "success" ? String(share.result).toLowerCase() : null,
          ibtAsset: asset?.status === "success" ? String(asset.result).toLowerCase() : null,
        };
      });
    },
  };
}

export type SpectraSync = {
  added: EvmToken[];
  skipped: { symbol: string; address: string; reason: string }[];
};

export async function syncSpectra(input: {
  reader: SpectraReader;
  root?: string;
  now?: number;
}): Promise<SpectraSync> {
  const root = input.root ?? process.cwd();
  const now = input.now ?? Date.now() / 1000;
  const chainDir = path.join(root, "data", "tokens", SPECTRA_CHAIN);
  const listed = new Set(listTokenDirs(SPECTRA_CHAIN, root).map(({ dirName }) => dirName));
  const symbols = new Set(
    listTokenDirs(SPECTRA_CHAIN, root).map(
      ({ dir }) => loadEvmToken(path.join(dir, "info.json")).symbol,
    ),
  );

  const result: SpectraSync = { added: [], skipped: [] };
  const live = (await input.reader.principalTokens())
    .filter((pt) => pt.maturity > now && !listed.has(pt.address))
    .sort((a, b) => a.maturity - b.maturity || a.symbol.localeCompare(b.symbol));

  for (const pt of live) {
    const symbol = assertCuratedSymbol(pt.symbol);
    if (symbols.has(symbol)) {
      result.skipped.push({ symbol, address: pt.address, reason: "symbol already in the catalog" });
      continue;
    }
    const logoSource = [pt.ibt, pt.ibtShare, pt.ibtAsset].find(
      (address): address is string => address !== null && listed.has(address),
    );
    if (!logoSource) {
      result.skipped.push({ symbol, address: pt.address, reason: `no catalog logo for ${pt.ibt}` });
      continue;
    }
    const source = loadEvmToken(path.join(chainDir, logoSource, "info.json"));
    const logo = fs.readFileSync(path.join(chainDir, logoSource, "logo.webp"));
    const token = sortEvmToken({
      name: assertCuratedName(pt.name),
      symbol,
      decimals: pt.decimals,
      address: pt.address,
      coingeckoId: null,
      logoURL: `tokens/${SPECTRA_CHAIN}/${pt.address}/logo.webp`,
      logoHash: source.logoHash,
    });
    const dir = path.join(chainDir, pt.address);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "logo.webp"), logo);
    writeFormattedJson(path.join(dir, "info.json"), token);
    symbols.add(symbol);
    result.added.push(token);
  }
  return result;
}

export function spectraSummary(sync: SpectraSync): string {
  const lines = [
    "Spectra principal tokens on Flare that have not matured and were missing from the catalog.",
    "",
  ];
  if (sync.added.length > 0) {
    lines.push("**Added**", "");
    for (const token of sync.added) lines.push(`- ${token.symbol} \`${token.address}\``);
    lines.push("");
  }
  if (sync.skipped.length > 0) {
    lines.push("**Skipped**", "");
    for (const skip of sync.skipped)
      lines.push(`- ${skip.symbol} \`${skip.address}\`: ${skip.reason}`);
    lines.push("");
  }
  lines.push(
    "Each PT uses the logo of the token it is a principal of and has no CoinGecko id. Release a new package version and bump it in data-hydration-service and bifrost-backend after merging.",
  );
  return `${lines.join("\n")}\n`;
}

async function main(): Promise<void> {
  const rpc = process.env.FLARE_NODE_URL?.trim() || BLOCKCHAIN_NETWORKS.flare?.rpc;
  const client = createPublicClient({
    chain: flare,
    transport: http(rpc, {
      timeout: 30_000,
      retryCount: CHAIN_RPC_RETRY_COUNT,
      retryDelay: CHAIN_RPC_RETRY_DELAY_MS,
    }),
  });
  const sync = await syncSpectra({ reader: spectraReader(client) });
  for (const token of sync.added) console.info(`➕ ${token.symbol} ${token.address}`);
  for (const skip of sync.skipped) console.warn(`⚠️ ${skip.symbol} ${skip.address}: ${skip.reason}`);
  fs.writeFileSync(SPECTRA_SUMMARY, spectraSummary(sync));
  console.info(`✅ ${sync.added.length} added, ${sync.skipped.length} skipped`);
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
