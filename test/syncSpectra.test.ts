import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import {
  type PrincipalToken,
  SPECTRA_CHAIN,
  spectraSummary,
  syncSpectra,
} from "../src/script/syncSpectra.js";

const STXRP = "0x4c18ff3c89632c3dd62e796c0afa5c07c4c1b2b3";
const SFLR = "0x12e605bc104e93b45e1ad99f9e555f659051c2bb";
const WFLR = "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d";
const SW_SFLR = "0xb9003d5bed06afd570139d21c64817298dd47ec1";
const NOW = 1_800_000_000;

function writeToken(root: string, address: string, symbol: string, logo: string): void {
  const dir = path.join(root, "data", "tokens", SPECTRA_CHAIN, address);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "logo.webp"), logo);
  const info = {
    name: symbol,
    symbol,
    decimals: 18,
    address,
    coingeckoId: null,
    logoURL: `tokens/${SPECTRA_CHAIN}/${address}/logo.webp`,
    logoHash: logo.padEnd(64, "0"),
  };
  fs.writeFileSync(path.join(dir, "info.json"), `${JSON.stringify(info, null, 2)}\n`);
}

function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spectra-"));
  writeToken(root, STXRP, "stXRP", "aa");
  writeToken(root, SFLR, "sFLR", "bb");
  writeToken(root, WFLR, "WFLR", "cc");
  return root;
}

function pt(index: number, overrides: Partial<PrincipalToken> = {}): PrincipalToken {
  return {
    address: `0x${index.toString(16).padStart(40, "0")}`,
    name: `Principal Token: stXRP(FXRP) ${index}`,
    symbol: `PT-stXRP(FXRP)-${index}`,
    decimals: 6,
    maturity: NOW + 86_400,
    ibt: STXRP,
    ibtShare: null,
    ibtAsset: "0xad552a648c74d49e10027ab8a618a3ad4901c5be",
    ...overrides,
  };
}

const reader = (pts: PrincipalToken[]) => ({ principalTokens: async () => pts });

function info(root: string, address: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(root, "data", "tokens", SPECTRA_CHAIN, address, "info.json"), "utf8"),
  ) as Record<string, unknown>;
}

describe("sync:spectra", () => {
  test("adds a live PT with its on-chain name, symbol and decimals and the IBT's logo", async () => {
    const root = fixture();
    const live = pt(1);
    const sync = await syncSpectra({ reader: reader([live]), root, now: NOW });
    assert.equal(sync.added.length, 1);
    const written = info(root, live.address);
    assert.equal(written.symbol, live.symbol);
    assert.equal(written.name, live.name);
    assert.equal(written.decimals, 6);
    assert.equal(written.coingeckoId, null);
    assert.equal(written.logoHash, info(root, STXRP).logoHash);
    const logo = path.join(root, "data", "tokens", SPECTRA_CHAIN, live.address, "logo.webp");
    assert.equal(fs.readFileSync(logo, "utf8"), "aa");
  });

  test("uses the vault share a Spectra wrapper holds before its asset", async () => {
    const root = fixture();
    const wrapped = pt(2, { ibt: SW_SFLR, ibtShare: SFLR, ibtAsset: WFLR });
    await syncSpectra({ reader: reader([wrapped]), root, now: NOW });
    assert.equal(info(root, wrapped.address).logoHash, info(root, SFLR).logoHash);
  });

  test("leaves out matured PTs and PTs already in the catalog", async () => {
    const root = fixture();
    const matured = pt(3, { maturity: NOW - 1 });
    const known = pt(4);
    writeToken(root, known.address, known.symbol, "dd");
    const sync = await syncSpectra({ reader: reader([matured, known]), root, now: NOW });
    assert.deepEqual(sync.added, []);
    assert.equal(
      fs.existsSync(path.join(root, "data", "tokens", SPECTRA_CHAIN, matured.address)),
      false,
    );
  });

  test("skips a PT whose symbol is taken or that has no catalog logo", async () => {
    const root = fixture();
    const first = pt(5, { symbol: "PT-same" });
    const second = pt(6, { symbol: "PT-same" });
    const orphan = pt(7, { ibt: "0x7777777777777777777777777777777777777777", ibtAsset: null });
    const sync = await syncSpectra({ reader: reader([first, second, orphan]), root, now: NOW });
    assert.deepEqual(
      sync.added.map((token) => token.address),
      [first.address],
    );
    assert.deepEqual(
      sync.skipped.map((skip) => skip.address),
      [second.address, orphan.address],
    );
    const summary = spectraSummary(sync);
    assert.match(summary, /\*\*Added\*\*/);
    assert.match(summary, /symbol already in the catalog/);
  });
});
