import { chainIdFromPath } from "./evmRpc.js";
import { COINGECKO_PLATFORM_BY_CHAIN } from "./tokenLogo.js";
import { type EvmToken, listChainTokens } from "./tokens.js";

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
