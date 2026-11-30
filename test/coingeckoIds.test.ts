import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, mock, test } from "node:test";
import {
  type CoinListEntry,
  coingeckoIdSuggestions,
  reportCoingeckoIdSuggestions,
} from "../src/coingeckoIds.js";
import {
  grandfatheredSymbolFor,
  removeToken,
  runRemoveTokenCli,
} from "../src/script/tokenRemove.js";
import { GRANDFATHERED_DUPLICATE_SYMBOLS } from "../src/tokenSymbols.js";

const CHAIN = "eip155-14";
const MEME = "0x1111111111111111111111111111111111111111";
const BRIDGED = "0x2222222222222222222222222222222222222222";
const LISTED = "0x3333333333333333333333333333333333333333";
const UNKNOWN = "0x4444444444444444444444444444444444444444";

function writeToken(root: string, address: string, fields: Record<string, unknown>): void {
  const dir = path.join(root, "data", "tokens", CHAIN, address);
  fs.mkdirSync(dir, { recursive: true });
  const info = {
    name: address,
    symbol: address.slice(2, 6).toUpperCase(),
    decimals: 18,
    address,
    logoURL: `tokens/${CHAIN}/${address}/logo.webp`,
    logoHash: "11".repeat(32),
    ...fields,
  };
  fs.writeFileSync(path.join(dir, "info.json"), `${JSON.stringify(info, null, 2)}\n`);
}

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coingecko-ids-"));
  writeToken(root, MEME, { coingeckoId: null });
  writeToken(root, BRIDGED, { coingeckoId: "quant-network", coingeckoOverride: true });
  writeToken(root, LISTED, { coingeckoId: "listed-coin" });
  writeToken(root, UNKNOWN, { coingeckoId: null });
  return root;
}

const COINS: CoinListEntry[] = [
  { id: "meme-on-flare", platforms: { "flare-network": MEME } },
  { id: "enosys-bridged-qnt", platforms: { "flare-network": BRIDGED } },
  { id: "quant-network", platforms: { ethereum: "0xabc", "flare-network": BRIDGED } },
  { id: "another-listing", platforms: { "flare-network": LISTED } },
  { id: "meme-on-songbird", platforms: { songbird: UNKNOWN } },
];

function coinListFetch(body: unknown): typeof fetch {
  return mock.fn(
    async () => new Response(JSON.stringify(body), { status: 200 }),
  ) as unknown as typeof fetch;
}

describe("CoinGecko id suggestions", () => {
  test("suggests an id for a token without one and for a stand-in id", () => {
    const suggestions = coingeckoIdSuggestions(CHAIN, COINS, fixture());
    assert.deepEqual(
      suggestions.map((s) => [s.address, s.current, s.standIn, s.coingeckoIds]),
      [
        [MEME, null, false, ["meme-on-flare"]],
        [BRIDGED, "quant-network", true, ["enosys-bridged-qnt"]],
      ],
    );
  });

  test("leaves a token whose id is not a stand-in alone", () => {
    const suggestions = coingeckoIdSuggestions(CHAIN, COINS, fixture());
    assert.equal(
      suggestions.some((s) => s.address === LISTED),
      false,
    );
  });

  test("matches only the chain's own CoinGecko platform", () => {
    const suggestions = coingeckoIdSuggestions(CHAIN, COINS, fixture());
    assert.equal(
      suggestions.some((s) => s.address === UNKNOWN),
      false,
    );
  });

  test("reports without changing any info.json", async () => {
    const root = fixture();
    const before = fs.readFileSync(
      path.join(root, "data", "tokens", CHAIN, MEME, "info.json"),
      "utf8",
    );
    const suggestions = await reportCoingeckoIdSuggestions(CHAIN, {
      root,
      fetchImpl: coinListFetch(COINS),
    });
    assert.equal(suggestions.length, 2);
    assert.equal(
      fs.readFileSync(path.join(root, "data", "tokens", CHAIN, MEME, "info.json"), "utf8"),
      before,
    );
  });

  test("warns and suggests nothing when CoinGecko cannot be reached", async () => {
    const failing = mock.fn(async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    assert.deepEqual(
      await reportCoingeckoIdSuggestions(CHAIN, { root: fixture(), fetchImpl: failing }),
      [],
    );
  });
});

describe("remove:token", () => {
  test("removes the token directory and then checks the chain's ids", async () => {
    const root = fixture();
    const fetchImpl = coinListFetch(COINS);
    await removeToken({ chain: CHAIN, address: LISTED, root, fetchImpl });
    assert.equal(fs.existsSync(path.join(root, "data", "tokens", CHAIN, LISTED)), false);
    assert.equal((fetchImpl as unknown as { mock: { callCount(): number } }).mock.callCount(), 1);
  });

  test("refuses a token that another catalog file still uses", async () => {
    const root = fixture();
    const contracts = path.join(root, "data", "contracts", CHAIN);
    fs.mkdirSync(contracts, { recursive: true });
    fs.writeFileSync(path.join(contracts, `${LISTED}.json`), JSON.stringify({ address: LISTED }));
    await assert.rejects(
      removeToken({ chain: CHAIN, address: LISTED, root, fetchImpl: coinListFetch([]) }),
      /data\/contracts\/eip155-14/,
    );
    assert.equal(fs.existsSync(path.join(root, "data", "tokens", CHAIN, LISTED)), true);
  });

  test("ignores a token with the same address on another chain", async () => {
    const root = fixture();
    const other = path.join(root, "data", "tokens", "eip155-19", LISTED);
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, "info.json"), JSON.stringify({ address: LISTED }));
    await removeToken({ chain: CHAIN, address: LISTED, root, fetchImpl: coinListFetch([]) });
    assert.equal(fs.existsSync(other), true);
  });

  test("skips the id check with --skip-id-check", async () => {
    const root = fixture();
    const fetchImpl = coinListFetch(COINS);
    const info = mock.method(console, "info", () => {});
    try {
      await runRemoveTokenCli([CHAIN, LISTED, "--skip-id-check"], { root, fetchImpl });
    } finally {
      info.mock.restore();
    }
    assert.equal(fs.existsSync(path.join(root, "data", "tokens", CHAIN, LISTED)), false);
    assert.equal((fetchImpl as unknown as { mock: { callCount(): number } }).mock.callCount(), 0);
  });

  test("ignores a contract with the same address on another chain", async () => {
    const root = fixture();
    const contracts = path.join(root, "data", "contracts", "eip155-999");
    fs.mkdirSync(contracts, { recursive: true });
    fs.writeFileSync(path.join(contracts, `${LISTED}.json`), JSON.stringify({ address: LISTED }));
    await removeToken({ chain: CHAIN, address: LISTED, root, fetchImpl: coinListFetch([]) });
    assert.equal(fs.existsSync(path.join(root, "data", "tokens", CHAIN, LISTED)), false);
  });

  test("refuses a token listed as an allowed duplicate symbol", async () => {
    const [chain, symbols] = Object.entries(GRANDFATHERED_DUPLICATE_SYMBOLS)[0] ?? [];
    const [symbol, ids] = Object.entries(symbols ?? {})[0] ?? [];
    const address = ids?.[0];
    assert.ok(chain && symbol && address);
    assert.equal(grandfatheredSymbolFor(chain, address.toUpperCase().replace("0X", "0x")), symbol);
    await assert.rejects(
      removeToken({ chain, address, root: fixture(), fetchImpl: coinListFetch([]) }),
      /GRANDFATHERED_DUPLICATE_SYMBOLS/,
    );
  });

  test("refuses a token that is not in the catalog", async () => {
    await assert.rejects(
      removeToken({
        chain: CHAIN,
        address: "0x5555555555555555555555555555555555555555",
        root: fixture(),
      }),
      /No token/,
    );
  });
});
