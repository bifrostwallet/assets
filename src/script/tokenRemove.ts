import * as fs from "node:fs";
import * as path from "node:path";
import { reportCoingeckoIdSuggestions } from "../coingeckoIds.js";
import { isMain } from "../isMain.js";
import { GRANDFATHERED_DUPLICATE_SYMBOLS } from "../tokenSymbols.js";
import { isValidEvmAddress } from "../validate.js";
import { SKIP_ID_CHECK_FLAG } from "./tokenAdd.js";

/**
 * Remove one EVM token from the catalog, then list tokens on that chain whose
 * missing or stand-in CoinGecko id CoinGecko could now replace.
 *
 *   ./yarn remove:token eip155-14 0x06fb7579e28e1ca55afa52272296a89a879d690a
 */

export const REMOVE_TOKEN_USAGE = `Usage: ./yarn remove:token <chain> <address> [--skip-id-check]
Example: ./yarn remove:token eip155-14 0x06fb7579e28e1ca55afa52272296a89a879d690a`;

function jsonFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...jsonFiles(full));
    else if (entry.name.endsWith(".json")) out.push(full);
  }
  return out;
}

export function filesReferencingToken(root: string, chain: string, address: string): string[] {
  const dataDir = path.join(root, "data");
  const needle = address.toLowerCase();
  const sameAddress = `${path.sep}${needle}${path.sep}`;
  const otherChain = (file: string) =>
    path
      .relative(dataDir, file)
      .split(path.sep)
      .some((segment) => /^eip155-\d+$/.test(segment) && segment !== chain);
  return jsonFiles(dataDir)
    .filter((file) => !file.toLowerCase().includes(sameAddress))
    .filter((file) => !otherChain(file))
    .filter((file) => fs.readFileSync(file, "utf8").toLowerCase().includes(needle))
    .map((file) => path.relative(root, file))
    .sort();
}

export function grandfatheredSymbolFor(
  chain: string,
  address: string,
  allowed: typeof GRANDFATHERED_DUPLICATE_SYMBOLS = GRANDFATHERED_DUPLICATE_SYMBOLS,
): string | null {
  const needle = address.toLowerCase();
  for (const [symbol, ids] of Object.entries(allowed[chain] ?? {})) {
    if (ids.some((id) => id.toLowerCase() === needle)) return symbol;
  }
  return null;
}

export async function removeToken(input: {
  chain: string;
  address: string;
  skipIdCheck?: boolean;
  root?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const root = input.root ?? process.cwd();
  const chain = input.chain.trim();
  const address = input.address.trim().toLowerCase();

  if (!/^eip155-\d+$/.test(chain)) {
    throw new Error(
      `Unsupported chain ${JSON.stringify(chain)}. Use a catalog chain id such as eip155-1.`,
    );
  }
  if (!isValidEvmAddress(address)) {
    throw new Error(`Invalid contract address ${JSON.stringify(input.address)}.`);
  }
  const grandfathered = grandfatheredSymbolFor(chain, address);
  if (grandfathered) {
    throw new Error(
      `${address} is in GRANDFATHERED_DUPLICATE_SYMBOLS for ${grandfathered} on ${chain} (src/tokenSymbols.ts). Remove it from that list in the same change.`,
    );
  }
  const tokenDir = path.join(root, "data", "tokens", chain, address);
  if (!fs.existsSync(path.join(tokenDir, "info.json"))) {
    throw new Error(`No token ${address} on ${chain}.`);
  }
  const references = filesReferencingToken(root, chain, address);
  if (references.length > 0) {
    throw new Error(`Other catalog files still use ${address}: ${references.join(", ")}`);
  }

  fs.rmSync(tokenDir, { recursive: true, force: true });
  console.info(`🗑️ Removed ${path.relative(root, tokenDir)}`);
  if (!input.skipIdCheck) {
    await reportCoingeckoIdSuggestions(chain, { root, fetchImpl: input.fetchImpl });
  }
}

export async function runRemoveTokenCli(
  argv: string[],
  overrides: { root?: string; fetchImpl?: typeof fetch } = {},
): Promise<void> {
  const skipIdCheck = argv.includes(SKIP_ID_CHECK_FLAG);
  const args = argv.filter((arg) => arg !== SKIP_ID_CHECK_FLAG);
  if (args.length !== 2 || args.some((arg) => arg.startsWith("--"))) {
    console.error(REMOVE_TOKEN_USAGE);
    process.exitCode = 1;
    return;
  }
  try {
    await removeToken({ chain: args[0] ?? "", address: args[1] ?? "", skipIdCheck, ...overrides });
  } catch (error) {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) {
  runRemoveTokenCli(process.argv.slice(2)).catch((error) => {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
