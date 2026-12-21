import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import {
  DAPP_CATEGORIES,
  DAPP_CATEGORY_LABELS,
  DAPP_CHAIN_IDS,
  DAPP_INFO_KEYS,
  type DappCategory,
  type DappInfo,
} from "../src/config.js";
import { dappSlugFromUrl } from "../src/convert.js";
import {
  type DappCategoryGroup,
  dappCategoryErrors,
  POPULAR_DAPPS_MAX,
  popularDappErrors,
  readDappCategories,
  readPopularDapps,
  removePopularDapp,
  validateDappCategories,
} from "../src/dappCategories.js";
import { convertDappLogoPng } from "../src/dappLogo.js";
import { isValidDescription, isValidImage, isValidName, isValidURL } from "../src/validate.js";

// Tests run from dist/test; process.cwd() is the repo root under `./yarn test`.
const DAPPS_DIR = path.join(process.cwd(), "data/dapps");

const VALID_CAIP2 = new Set<string>(DAPP_CHAIN_IDS);

/** Chains confirmed from each project's own docs, kept to DAPP_CHAINS. */
const CONFIRMED_CHAINS: Record<string, readonly string[]> = {
  "blockchair-com": ["bip122:1a91e3dace36e2be3bf030a65679fe82"],
  "flare-explorer-flare-network": ["eip155:14"],
  "songbird-explorer-flare-network": ["eip155:19"],
  "flare-systems-explorer-flare-network": ["eip155:14"],
  "songbird-systems-explorer-flare-network": ["eip155:19"],
  "flaremetrics-io": ["eip155:14"],
  "xrpscan-com": ["xrpl:0"],
  "livenet-xrpl-org": ["xrpl:0"],
  "etherscan-io": ["eip155:1"],
  "bscscan-com": ["eip155:56"],
  "polygonscan-com": ["eip155:137"],
  "arbiscan-io": ["eip155:42161"],
  "optimistic-etherscan-io": ["eip155:10"],
  "basescan-org": ["eip155:8453"],
  "xdcscan-com": ["eip155:50"],
  "hyperevmscan-io": ["eip155:999"],
  "mempool-space": ["bip122:000000000019d6689c085ae165831e93"],
  "litecoinspace-org": ["bip122:12a765e31ffd4059bada1e25190f6e98"],
  "app-flamix-trade": ["eip155:14"],
  "app-mysticfinance-xyz": ["eip155:14"],
  "app-upshift-finance": ["eip155:14"],
  "au-cc": ["eip155:14", "eip155:19"],
  "bithomp-com": ["xrpl:0"],
  "bridge-usdc-com": [
    "eip155:1",
    "eip155:10",
    "eip155:137",
    "eip155:42161",
    "eip155:50",
    "eip155:8453",
    "eip155:999",
  ],
  "bifrostwallet-com": [
    "bip122:000000000019d6689c085ae165831e93",
    "bip122:12a765e31ffd4059bada1e25190f6e98",
    "bip122:1a91e3dace36e2be3bf030a65679fe82",
    "eip155:1",
    "eip155:10",
    "eip155:137",
    "eip155:14",
    "eip155:19",
    "eip155:42161",
    "eip155:50",
    "eip155:56",
    "eip155:8453",
    "eip155:999",
    "xrpl:0",
  ],
  "blazeswap-xyz": ["eip155:14", "eip155:19"],
  "enosys-global": ["eip155:1", "eip155:14", "eip155:19", "eip155:50", "xrpl:0"],
  "firelight-finance": ["eip155:14"],
  "flare-network": ["eip155:14", "eip155:19"],
  "fsa-flare-network": ["eip155:14", "xrpl:0"],
  "kinetic-market": ["eip155:14"],
  "layerzero-network": [
    "eip155:1",
    "eip155:10",
    "eip155:137",
    "eip155:14",
    "eip155:42161",
    "eip155:50",
    "eip155:56",
    "eip155:8453",
    "eip155:999",
  ],
  "morpho-org": [
    "eip155:1",
    "eip155:10",
    "eip155:137",
    "eip155:14",
    "eip155:42161",
    "eip155:8453",
    "eip155:999",
  ],
  "nortso-xyz": ["eip155:14", "eip155:19"],
  "oracle-daemon-com": ["eip155:14", "eip155:19"],
  "portal-flare-network": ["eip155:14", "eip155:19"],
  "sceptre-fi": ["eip155:14"],
  "sparkdex-ai": ["eip155:14"],
  "spectra-finance": [
    "eip155:1",
    "eip155:10",
    "eip155:14",
    "eip155:42161",
    "eip155:56",
    "eip155:8453",
    "eip155:999",
  ],
  "stargate-finance": [
    "eip155:1",
    "eip155:10",
    "eip155:137",
    "eip155:14",
    "eip155:42161",
    "eip155:50",
    "eip155:56",
    "eip155:8453",
  ],
  "tsoatlas-xyz": ["eip155:14", "eip155:19"],
  "usdt0-to": ["eip155:1", "eip155:10", "eip155:137", "eip155:14", "eip155:42161", "eip155:999"],
  "vaults-clearpool-finance": ["eip155:1", "eip155:14"],
  "xmagnetic-org": ["xrpl:0"],
  "xpmarket-com": ["xrpl:0"],
  "xrptoolkit-com": ["xrpl:0"],
};

function getDappSlugs(): string[] {
  return fs
    .readdirSync(DAPPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function readDappInfo(slug: string): DappInfo {
  const infoPath = path.join(DAPPS_DIR, slug, "info.json");
  return JSON.parse(fs.readFileSync(infoPath, "utf8")) as DappInfo;
}

describe("curated dapps", () => {
  const slugs = getDappSlugs();
  const folderDapps = slugs.map((slug) => ({ slug, info: readDappInfo(slug) }));

  test("every dapp folder has info.json", () => {
    for (const slug of slugs) {
      const infoPath = path.join(DAPPS_DIR, slug, "info.json");
      assert.equal(fs.existsSync(infoPath), true);
    }
  });

  test("info.json entries match the DappInfo schema", () => {
    for (const { slug, info } of folderDapps) {
      assert.deepEqual(Object.keys(info).sort(), [...DAPP_INFO_KEYS].sort());

      assert.equal(isValidName(info.title), true);
      assert.equal(isValidDescription(info.description), true);
      assert.equal(isValidURL(info.url, "website"), true);
      assert.equal(info.logoURL, `dapps/${slug}/logo.webp`);
      assert.match(info.logoHash, /^[0-9a-f]{64}$/);
      const logoPath = path.join(DAPPS_DIR, slug, "logo.webp");
      assert.equal(fs.existsSync(logoPath), true);
      const logoHash = createHash("sha256").update(fs.readFileSync(logoPath)).digest("hex");
      assert.equal(info.logoHash, logoHash);
      assert.ok(Array.isArray(info.chains));
      assert.ok(info.chains.length > 0);
      for (const chain of info.chains) {
        assert.equal(VALID_CAIP2.has(chain), true);
      }
      assert.equal("category" in info, false);
      assert.equal("featured" in info, false);
      assert.equal(dappSlugFromUrl(info.url), slug);
      assert.deepEqual(info.chains, CONFIRMED_CHAINS[slug]);
    }
  });

  test("dapp slugs and URLs are unique", () => {
    const urls = folderDapps.map(({ info }) => info.url);
    assert.equal(new Set(urls).size, urls.length);
    assert.equal(new Set(slugs).size, slugs.length);
  });

  test("dapps have no all.json aggregate", () => {
    assert.equal(fs.existsSync(path.join(DAPPS_DIR, "all.json")), false);
  });

  test("logo.webp matches the catalog image rules", () => {
    for (const slug of slugs) {
      const logoPath = path.join(DAPPS_DIR, slug, "logo.webp");
      const check = isValidImage(logoPath);
      assert.equal(check.isValid, true, `${slug}: ${check.errors.join("; ")}`);
    }
  });

  test("categories.json is the hand-ordered browser chip list", () => {
    const categories = readDappCategories() as DappCategoryGroup[];
    assert.deepEqual(
      categories.map((group) => group.id),
      [...DAPP_CATEGORIES],
    );
    assert.deepEqual(
      categories.map((group) => group.label),
      DAPP_CATEGORIES.map((id) => DAPP_CATEGORY_LABELS[id]),
    );
    assert.deepEqual(
      categories.map((group) => group.dapps),
      [
        [
          "sparkdex-ai",
          "enosys-global",
          "blazeswap-xyz",
          "app-flamix-trade",
          "xpmarket-com",
          "xmagnetic-org",
        ],
        ["kinetic-market", "morpho-org", "enosys-global", "app-mysticfinance-xyz"],
        ["spectra-finance", "enosys-global", "app-upshift-finance", "vaults-clearpool-finance"],
        ["firelight-finance", "au-cc", "portal-flare-network", "sceptre-fi"],
        ["layerzero-network", "stargate-finance", "usdt0-to", "bridge-usdc-com"],
        [],
        [],
        [],
        [
          "flare-explorer-flare-network",
          "songbird-explorer-flare-network",
          "flare-systems-explorer-flare-network",
          "songbird-systems-explorer-flare-network",
          "flaremetrics-io",
          "xrpscan-com",
          "bithomp-com",
          "livenet-xrpl-org",
          "etherscan-io",
          "bscscan-com",
          "polygonscan-com",
          "arbiscan-io",
          "optimistic-etherscan-io",
          "basescan-org",
          "xdcscan-com",
          "hyperevmscan-io",
          "mempool-space",
          "litecoinspace-org",
          "blockchair-com",
        ],
        [
          "nortso-xyz",
          "tsoatlas-xyz",
          "oracle-daemon-com",
          "au-cc",
          "bifrostwallet-com",
          "xrptoolkit-com",
          "flare-network",
          "fsa-flare-network",
        ],
      ],
    );
    for (const group of categories) {
      assert.deepEqual(Object.keys(group).sort(), ["dapps", "id", "label"]);
    }
  });

  test("category validation passes when every dapp is on a chip", () => {
    assert.deepEqual(validateDappCategories(), []);
  });
});

function chips(overrides: Partial<Record<DappCategory, string[]>> = {}): DappCategoryGroup[] {
  return DAPP_CATEGORIES.map((id) => ({
    id,
    label: DAPP_CATEGORY_LABELS[id],
    dapps: overrides[id] ?? [],
  }));
}

describe("dapp category rules", () => {
  test("fails when a slug is missing, unknown, repeated, or the id is not allowed", () => {
    assert.deepEqual(dappCategoryErrors(chips(), []), []);

    const missing = dappCategoryErrors(chips({ dex: ["sparkdex-ai"] }), ["sparkdex-ai", "au-cc"]);
    assert.deepEqual(missing, ["dapp au-cc is in no category"]);

    const unknown = dappCategoryErrors(chips({ dex: ["missing-dapp"] }), []);
    assert.deepEqual(unknown, ["slug missing-dapp in dex does not exist"]);

    const repeated = dappCategoryErrors(chips({ dex: ["sparkdex-ai", "sparkdex-ai"] }), [
      "sparkdex-ai",
    ]);
    assert.deepEqual(repeated, ["slug sparkdex-ai repeats within dex"]);

    const badId = chips();
    badId[1] = { id: "nft" as DappCategory, label: "NFT", dapps: [] };
    const bad = dappCategoryErrors(badId, []);
    assert.ok(bad.some((error) => error.includes("not an allowed category")));

    const swapped = chips();
    const dex = swapped[0];
    swapped[0] = swapped[1];
    swapped[1] = dex;
    const swappedErrors = dappCategoryErrors(swapped, []);
    assert.ok(swappedErrors.some((error) => error === "categories[0] id must be dex"));

    const filtered = chips();
    (filtered[0] as DappCategoryGroup & { network?: string }).network = "eip155:14";
    const extra = dappCategoryErrors(filtered, []);
    assert.ok(extra.some((error) => error.includes("keys must be id, label, dapps")));

    assert.deepEqual(dappCategoryErrors({}, []), ["categories.json must be an array"]);
  });
});

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("dapp logo conversion", () => {
  test("rejects a non-PNG logo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dapp-logo-"));
    const textPath = path.join(dir, "not-a-logo.png");
    fs.writeFileSync(textPath, "not a png");
    assert.throws(() => convertDappLogoPng(textPath), /Logo must be a PNG file/);
  });

  test("converts a PNG to catalog WebP", () => {
    const which = spawnSync("which", ["cwebp"], { encoding: "utf8" });
    if (which.status !== 0) {
      // Optional OS tool — skip when libwebp is not installed (CI may still have it).
      return;
    }

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dapp-logo-"));
    const pngPath = path.join(dir, "logo.png");
    fs.writeFileSync(pngPath, ONE_PIXEL_PNG);
    const webp = convertDappLogoPng(pngPath);
    assert.equal(webp.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(webp.subarray(8, 12).toString("ascii"), "WEBP");
    const webpPath = path.join(dir, "logo.webp");
    fs.writeFileSync(webpPath, webp);
    const validation = isValidImage(webpPath);
    assert.equal(validation.isValid, true, validation.errors.join("; "));
  });
});

describe("popular dapps", () => {
  test("lists known dapps, at most ten, none repeated", () => {
    const slugs = ["sparkdex-ai", "au-cc"];
    assert.deepEqual(popularDappErrors([], slugs), []);
    assert.deepEqual(popularDappErrors(["au-cc", "sparkdex-ai"], slugs), []);
    assert.deepEqual(popularDappErrors(["missing-dapp"], slugs), [
      "slug missing-dapp in popular.json does not exist",
    ]);
    assert.deepEqual(popularDappErrors(["au-cc", "au-cc"], slugs), [
      "slug au-cc repeats in popular.json",
    ]);
    assert.deepEqual(popularDappErrors([""], slugs), ["popular.json has a non-string slug"]);
    assert.deepEqual(popularDappErrors({}, slugs), ["popular.json must be an array"]);
    const many = Array.from({ length: POPULAR_DAPPS_MAX + 1 }, (_, index) => `dapp-${index}`);
    assert.ok(
      popularDappErrors(many, many).includes(
        `popular.json lists ${POPULAR_DAPPS_MAX + 1} dapps, at most ${POPULAR_DAPPS_MAX}`,
      ),
    );
  });

  test("data/dapps/popular.json is valid", () => {
    const slugs = fs
      .readdirSync(DAPPS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    assert.deepEqual(popularDappErrors(readPopularDapps(), slugs), []);
  });

  test("remove:dapp drops a removed dapp from popular.json", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "popular-"));
    fs.mkdirSync(path.join(root, "data", "dapps"), { recursive: true });
    const file = path.join(root, "data", "dapps", "popular.json");
    fs.writeFileSync(file, '["au-cc", "sparkdex-ai"]\n');

    assert.equal(removePopularDapp("sparkdex-ai", root), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), ["au-cc"]);
    assert.equal(removePopularDapp("sparkdex-ai", root), false);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
