import * as fs from "node:fs";
import * as path from "node:path";
import { withRelativeLogoURL } from "./assetUrl.js";
import {
  listXrplTokenDirs,
  NATIVE_TOKEN_DIR,
  sortXrplToken,
  XRPL_MAINNET_CHAIN_PATH,
  type XrplToken,
} from "./xrplToken.js";

const EVM_ADDRESS = /^0x[0-9a-f]{40}$/;

/**
 * CAIP-2 `bip122:<first 32 hex of the genesis hash>`, repo path `bip122-<hash>`.
 * These chains hold only a `native` entry (Bitcoin, Litecoin, Dogecoin).
 */
const BIP122_CHAIN_PATH = /^bip122-[0-9a-f]{32}$/;

/** XRP Ledger Testnet, CAIP-2 `xrpl:1`. Its issued tokens are not curated. */
export const XRPL_TESTNET_CHAIN_PATH = "xrpl-1";

/** Chains whose only entry is `native`: bip122 chains and XRP Ledger Testnet. */
export function isNativeOnlyChainPath(chainPath: string): boolean {
  return BIP122_CHAIN_PATH.test(chainPath) || chainPath === XRPL_TESTNET_CHAIN_PATH;
}
const LOGO_HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Curated EVM token (`data/tokens/eip155-<id>/`).
 * `coingeckoId` is always present: string for price/logo enrichment, or null when none.
 * `address` is a lowercase `0x` contract, or null for the native gas token.
 */
export type EvmToken = {
  name: string;
  symbol: string;
  decimals: number;
  /** Lowercase 0x… for contracts; null for the native gas token */
  address: string | null;
  /** Required field — never omit. null = no CoinGecko mapping / no price feed */
  coingeckoId: string | null;
  /** `coingeckoId` is a stand-in until CoinGecko lists this token under an id of its own */
  coingeckoOverride?: true;
  /** A transfer delivers less than the amount sent. Swap routing skips these tokens */
  feeOnTransfer?: true;
  logoURL: string;
  logoHash: string;
};

/** Reject catalogs that omit coingeckoId (hydration contract). */
export function assertTokenCoingeckoIdField(
  info: unknown,
  label: string,
): asserts info is EvmToken {
  if (!info || typeof info !== "object") {
    throw new Error(`${label}: not an object`);
  }
  const record = info as Record<string, unknown>;
  if (!("coingeckoId" in record)) {
    throw new Error(`${label}: missing required coingeckoId (use string or null)`);
  }
  const id = record.coingeckoId;
  if (id !== null && typeof id !== "string") {
    throw new Error(`${label}: coingeckoId must be string or null`);
  }
  if (typeof id === "string" && id.trim() === "") {
    throw new Error(`${label}: coingeckoId string must be non-empty (or null)`);
  }
}

export function listTokenChainPaths(root = process.cwd()): string[] {
  const tokensRoot = path.join(root, "data", "tokens");
  if (!fs.existsSync(tokensRoot)) return [];
  return fs
    .readdirSync(tokensRoot, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() &&
        (e.name.startsWith("eip155-") ||
          e.name === XRPL_MAINNET_CHAIN_PATH ||
          isNativeOnlyChainPath(e.name)),
    )
    .map((e) => e.name)
    .sort();
}

/** One directory per EVM token (`<address>` or `native`). XRPL is two levels deep. */
export function listTokenDirs(
  chainPath: string,
  root = process.cwd(),
): { dirName: string; dir: string }[] {
  const chainDir = path.join(root, "data", "tokens", chainPath);
  if (!fs.existsSync(chainDir)) return [];
  const out: { dirName: string; dir: string }[] = [];
  for (const entry of fs.readdirSync(chainDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(chainDir, entry.name);
    if (!fs.existsSync(path.join(dir, "info.json"))) continue;
    out.push({ dirName: entry.name, dir });
  }
  return out.sort((a, b) => a.dirName.localeCompare(b.dirName));
}

export function loadEvmToken(infoPath: string): EvmToken {
  const raw: unknown = JSON.parse(fs.readFileSync(infoPath, "utf8"));
  assertTokenCoingeckoIdField(raw, infoPath);
  return raw;
}

/**
 * Schema errors for one EVM token. Empty means the entry matches the catalog
 * rules. Does not read the logo file and does not reject unknown fields.
 */
export function validateEvmToken(info: unknown): string[] {
  const errors: string[] = [];
  if (!info || typeof info !== "object" || Array.isArray(info)) {
    return ["not an object"];
  }
  const record = info as Record<string, unknown>;
  const { name, symbol, decimals, address } = record;

  if (typeof name !== "string" || !name.trim()) errors.push("invalid name");
  if (typeof symbol !== "string" || !symbol.trim()) errors.push("invalid symbol");
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0) {
    errors.push("invalid decimals");
  }
  if (address === null) {
    // Native gas token — no contract address.
  } else if (typeof address !== "string" || !EVM_ADDRESS.test(address)) {
    errors.push("address must be lowercase 0x…40 or null (native)");
  }
  if (!("coingeckoId" in record)) {
    errors.push("missing required coingeckoId (use string or null)");
  } else if (record.coingeckoId !== null && typeof record.coingeckoId !== "string") {
    errors.push("coingeckoId must be string or null");
  } else if (typeof record.coingeckoId === "string" && record.coingeckoId.trim() === "") {
    errors.push("coingeckoId string must be non-empty (or null)");
  }
  if ("coingeckoOverride" in record) {
    if (record.coingeckoOverride !== true) {
      errors.push("coingeckoOverride must be true when present");
    } else if (typeof record.coingeckoId !== "string") {
      errors.push("coingeckoOverride needs a coingeckoId");
    }
  }
  if ("feeOnTransfer" in record && record.feeOnTransfer !== true) {
    errors.push("feeOnTransfer must be true when present");
  }
  let folder = "";
  if (address === null) folder = "native";
  else if (typeof address === "string") folder = address;
  if (folder !== "") {
    const logoPattern = new RegExp(`^tokens\\/[^/]+\\/${folder}\\/logo\\.webp$`);
    if (typeof record.logoURL !== "string" || !logoPattern.test(record.logoURL)) {
      errors.push(`logoURL must be tokens/<chain>/${folder}/logo.webp`);
    }
  }
  if (typeof record.logoHash !== "string" || !LOGO_HASH_RE.test(record.logoHash)) {
    errors.push("logoHash must be a lowercase SHA-256 hex digest");
  }
  return errors;
}

/** Catalog key order for an EVM `info.json` entry. */
export function sortEvmToken(token: EvmToken): EvmToken {
  return {
    name: token.name,
    symbol: token.symbol,
    decimals: token.decimals,
    address: token.address,
    coingeckoId: token.coingeckoId,
    ...(token.coingeckoOverride === true ? { coingeckoOverride: true } : {}),
    ...(token.feeOnTransfer === true ? { feeOnTransfer: true } : {}),
    logoURL: token.logoURL,
    logoHash: token.logoHash,
  };
}

/** Contract addresses sort lexicographically. The native gas token (`address: null`) is last. */
function compareEvmToken(a: EvmToken, b: EvmToken): number {
  if (a.address === b.address) return 0;
  if (a.address === null) return 1;
  if (b.address === null) return -1;
  return a.address.localeCompare(b.address);
}

/**
 * Tokens for one chain, in package order.
 * EVM entries are sorted by address, native last. XRPL entries are issuer, then currency.
 * `logoURL` stays the relative path from `info.json`.
 */
export function listChainTokens(chainPath: string, root = process.cwd()): EvmToken[] | XrplToken[] {
  if (chainPath === XRPL_MAINNET_CHAIN_PATH) {
    return listXrplTokenDirs(root).map(({ dir }) => {
      const info = JSON.parse(fs.readFileSync(path.join(dir, "info.json"), "utf8")) as XrplToken;
      return withRelativeLogoURL(sortXrplToken(info));
    });
  }
  return listTokenDirs(chainPath, root)
    .map(({ dir }) => withRelativeLogoURL(sortEvmToken(loadEvmToken(path.join(dir, "info.json")))))
    .sort(compareEvmToken);
}

/**
 * Native coin for one chain, or null when the chain has none.
 * `data/tokens/<chain>/native/info.json` uses the EvmToken shape with `address: null`,
 * on EVM, bip122 and XRPL chains alike. On XRPL it sits beside the issuer folders
 * and is not part of `listChainTokens`.
 */
export function loadNativeToken(chainPath: string, root = process.cwd()): EvmToken | null {
  const infoPath = path.join(root, "data", "tokens", chainPath, NATIVE_TOKEN_DIR, "info.json");
  if (!fs.existsSync(infoPath)) return null;
  return withRelativeLogoURL(sortEvmToken(loadEvmToken(infoPath)));
}
