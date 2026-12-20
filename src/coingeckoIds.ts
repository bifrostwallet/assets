import { chainIdFromPath } from "./evmRpc.js";
import { COINGECKO_PLATFORM_BY_CHAIN } from "./tokenLogo.js";
import { type EvmToken, listChainTokens, listTokenChainPaths, loadNativeToken } from "./tokens.js";
import type { XrplToken } from "./xrplToken.js";

const COINGECKO_COIN_LIST = "https://api.coingecko.com/api/v3/coins/list?include_platform=true";

export type CoingeckoIdSuggestion = {
  symbol: string;
  address: string;
  current: string | null;
  standIn: boolean;
  coingeckoIds: string[];
};

export type CoinListEntry = { id: string; platforms: Record<string, string | null> };

function parseCoinList(payload: unknown): CoinListEntry[] {
  if (!Array.isArray(payload)) {
    throw new Error("CoinGecko coin list is not an array");
  }
  const coins: CoinListEntry[] = [];
  for (const entry of payload) {
    if (!entry || typeof entry !== "object") continue;
    const { id, platforms } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !platforms || typeof platforms !== "object") continue;
    coins.push({ id, platforms: platforms as Record<string, string | null> });
  }
  return coins;
}

export async function fetchCoinList(fetchImpl: typeof fetch = fetch): Promise<CoinListEntry[]> {
  const response = await fetchImpl(COINGECKO_COIN_LIST, {
    signal: AbortSignal.timeout(60_000),
    headers: { accept: "application/json", "user-agent": "bifrostwallet-assets/coingecko-ids" },
  });
  if (!response.ok) {
    throw new Error(`CoinGecko coin list failed (HTTP ${response.status})`);
  }
  return parseCoinList(await response.json());
}

export function coingeckoIdSuggestions(
  chainPath: string,
  coins: readonly CoinListEntry[],
  root = process.cwd(),
): CoingeckoIdSuggestion[] {
  const chainId = chainIdFromPath(chainPath);
  const platform = chainId === null ? undefined : COINGECKO_PLATFORM_BY_CHAIN[chainId];
  if (!platform) return [];

  const idsByAddress = new Map<string, string[]>();
  for (const coin of coins) {
    const address = coin.platforms[platform]?.trim().toLowerCase();
    if (!address) continue;
    idsByAddress.set(address, [...(idsByAddress.get(address) ?? []), coin.id]);
  }

  const suggestions: CoingeckoIdSuggestion[] = [];
  const tokens = (listChainTokens(chainPath, root) as Array<EvmToken | object>).filter(
    (token): token is EvmToken => "address" in token,
  );
  for (const token of tokens) {
    if (token.address === null) continue;
    const standIn = token.coingeckoOverride === true;
    if (token.coingeckoId !== null && !standIn) continue;
    const listed = (idsByAddress.get(token.address.toLowerCase()) ?? []).filter(
      (id) => id !== token.coingeckoId,
    );
    if (listed.length === 0) continue;
    suggestions.push({
      symbol: token.symbol,
      address: token.address,
      current: token.coingeckoId,
      standIn,
      coingeckoIds: listed.sort(),
    });
  }
  return suggestions.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function reportCoingeckoIdSuggestions(
  chainPath: string,
  options: { root?: string; fetchImpl?: typeof fetch } = {},
): Promise<CoingeckoIdSuggestion[]> {
  let coins: CoinListEntry[];
  try {
    coins = await fetchCoinList(options.fetchImpl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`⚠️ CoinGecko ids on ${chainPath} not checked: ${message}`);
    return [];
  }
  const suggestions = coingeckoIdSuggestions(chainPath, coins, options.root);
  if (suggestions.length === 0) {
    console.info(`✅ CoinGecko ids on ${chainPath}: nothing to change`);
    return suggestions;
  }
  console.info(
    `\n🔎 CoinGecko now lists ${suggestions.length} token(s) on ${chainPath} under an id the catalog does not use:`,
  );
  for (const suggestion of suggestions) {
    const current = suggestion.current === null ? "null" : `${suggestion.current} (stand-in)`;
    console.info(
      `   ${suggestion.symbol} ${suggestion.address}: ${current} → ${suggestion.coingeckoIds.join(" or ")}`,
    );
  }
  console.info(
    "   Nothing was changed. Edit coingeckoId by hand if one of these is right, and drop coingeckoOverride when it is.",
  );
  return suggestions;
}

const SMALLEST_BELIEVABLE_COIN_LIST = 5_000;

export type DroppedCoingeckoId = {
  chainPath: string;
  symbol: string;
  token: string;
  coingeckoId: string;
  replacements: string[];
};

/**
 * Catalog tokens whose coingeckoId CoinGecko no longer lists, so they would stop being priced.
 * `replacements` are the ids CoinGecko now lists for the same contract address, when it has any:
 * that is what a renamed id looks like.
 */
export function droppedCoingeckoIds(
  coins: readonly CoinListEntry[],
  root = process.cwd(),
): DroppedCoingeckoId[] {
  if (coins.length < SMALLEST_BELIEVABLE_COIN_LIST) {
    throw new Error(`CoinGecko coin list has only ${coins.length} coins`);
  }
  const listed = new Set(coins.map((coin) => coin.id));
  const dropped: DroppedCoingeckoId[] = [];
  for (const chainPath of listTokenChainPaths(root)) {
    const chainId = chainIdFromPath(chainPath);
    const platform = chainId === null ? undefined : COINGECKO_PLATFORM_BY_CHAIN[chainId];
    const native = loadNativeToken(chainPath, root);
    const listedTokens: Array<EvmToken | XrplToken> = listChainTokens(chainPath, root);
    const hasNative = listedTokens.some((token) => "address" in token && token.address === null);
    const tokens = native && !hasNative ? [...listedTokens, native] : listedTokens;
    for (const token of tokens) {
      if (token.coingeckoId === null || listed.has(token.coingeckoId)) continue;
      const address = "address" in token ? token.address : null;
      const lowered = address?.toLowerCase();
      dropped.push({
        chainPath,
        symbol: token.symbol,
        token: "issuer" in token ? `${token.issuer}:${token.currency}` : (address ?? "native"),
        coingeckoId: token.coingeckoId,
        replacements:
          platform && lowered
            ? coins
                .filter((coin) => coin.platforms[platform]?.trim().toLowerCase() === lowered)
                .map((coin) => coin.id)
                .sort()
            : [],
      });
    }
  }
  return dropped.sort(
    (a, b) => a.chainPath.localeCompare(b.chainPath) || a.symbol.localeCompare(b.symbol),
  );
}

export function droppedCoingeckoIdsReport(dropped: readonly DroppedCoingeckoId[]): string {
  if (dropped.length === 0) {
    return "## CoinGecko ids\n\nEvery `coingeckoId` in the catalog is still listed by CoinGecko.\n";
  }
  const rows = dropped.map(
    (entry) =>
      `| ${entry.chainPath} | ${entry.symbol} | \`${entry.token}\` | \`${entry.coingeckoId}\` | ${
        entry.replacements.length > 0
          ? entry.replacements.map((id) => `\`${id}\``).join(" or ")
          : "none found"
      } |`,
  );
  return [
    "## CoinGecko ids",
    "",
    `CoinGecko no longer lists ${dropped.length} \`coingeckoId\` value(s) in the catalog. These tokens are no longer priced.`,
    "",
    "| Chain | Token | Address | Catalog id | CoinGecko now lists this address as |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "Nothing was changed. Set each `coingeckoId` to the new id, or to `null` when CoinGecko dropped the coin.",
    "",
  ].join("\n");
}
