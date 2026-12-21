import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { after, before, describe, test } from "node:test";
import { toRelativeAssetPath } from "../src/assetUrl.js";
import { DAPP_CATEGORIES, DAPP_CATEGORY_LABELS } from "../src/config.js";
import {
  CONTRACT_CATEGORIES,
  CONTRACT_CATEGORY_LABELS,
  type ContractInfo,
  denormalizeContract,
  getContract,
  getContracts,
  validateContractCatalog,
  validateContractRecord,
} from "../src/contracts.js";
import { sha256Hex } from "../src/convert.js";
import buildPackage, { holdPackageDist } from "../src/script/packageBuild.js";
import type { EvmToken } from "../src/tokens.js";
import type { XrplToken } from "../src/xrplToken.js";

const BIFROST_POOL = "0x3a06584a47972ff7005301b5a44c7d2214a4d3b4";
const UPSHIFT_FXRP_VAULT = "0x373d7d201c8134d4a2f7b5c63560da217e3dea28";
const FLARE_CORE_VAULT = "rfkXSaCZKTg1EZzec2rLDyrWHxRVJdtVXj";
const SONGBIRD_CORE_VAULT = "rpWpGbeMQSQLhitEHVtfTrArByj3xh5Rt1";
const BIFROST_DAPP = "bifrostwallet-com";
const PACKAGE_BASE = "https://cdn.example.com/assets/";

describe("contract catalog", { concurrency: false }, () => {
  test("data/contracts matches the schema", () => {
    const errors = validateContractCatalog();
    assert.deepEqual(errors, [], errors.join("\n"));
  });

  test("seed covers pools, vaults, and Firelight", () => {
    const all = getContracts();
    const count = (category: ContractInfo["category"]) =>
      all.filter((contract) => contract.category === category).length;
    assert.deepEqual(CONTRACT_CATEGORIES, [
      "dex",
      "aggregator",
      "bridge",
      "lending",
      "staking",
      "vault",
      "yield-trading",
      "perpetuals",
      "predictions",
      "nft-marketplace",
      "governance",
      "fassets",
      "rewards",
      "exchange",
      "burn",
      "other",
    ]);
    assert.equal(count("dex"), 76);
    assert.equal(count("aggregator"), 73);
    assert.equal(count("bridge"), 47);
    assert.equal(count("lending"), 59);
    assert.equal(count("staking"), 1);
    assert.equal(count("vault"), 5);
    assert.equal(count("yield-trading"), 8);
    assert.equal(count("perpetuals"), 3);
    assert.equal(count("predictions"), 0);
    assert.equal(count("nft-marketplace"), 19);
    assert.equal(count("governance"), 0);
    assert.equal(count("fassets"), 25);
    assert.equal(count("rewards"), 22);
    assert.equal(count("exchange"), 155);
    assert.equal(count("burn"), 24);
    assert.equal(count("other"), 24);
    assert.equal(all.length, 541);
    const logoByProject = new Map<string, string>();
    let withoutProject = 0;
    for (const contract of all) {
      assert.match(contract.logoHash, /^[0-9a-f]{64}$/);
      const chainPath = contract.chain.replace(":", "-");
      const ownLogo = `contracts/${chainPath}/${contract.address}/logo.webp`;
      if (contract.project === undefined) {
        withoutProject += 1;
        assert.equal(contract.projectName, undefined);
        assert.equal(contract.logoURL, ownLogo);
        assert.equal(
          contract.logoHash,
          sha256File(path.join(process.cwd(), "data", contract.logoURL)),
        );
        continue;
      }
      assert.equal(typeof contract.projectName, "string");
      const sharedLogo = `contracts/projects/${contract.project}/logo.webp`;
      const expectedLogo = fs.existsSync(path.join(process.cwd(), "data", ownLogo))
        ? ownLogo
        : sharedLogo;
      assert.equal(contract.logoURL, expectedLogo);
      assert.equal(
        contract.logoHash,
        sha256File(path.join(process.cwd(), "data", contract.logoURL)),
      );
      const projectInfo = JSON.parse(
        fs.readFileSync(
          path.join(
            process.cwd(),
            "data",
            "contracts",
            "projects",
            contract.project ?? "",
            "info.json",
          ),
          "utf8",
        ),
      ) as { name: string };
      assert.equal(contract.projectName, projectInfo.name);
      if (expectedLogo === sharedLogo && contract.project) {
        const previous = logoByProject.get(contract.project);
        if (previous === undefined) logoByProject.set(contract.project, contract.logoHash);
        else assert.equal(contract.logoHash, previous, contract.project);
      }
    }
    assert.equal(logoByProject.size, 41);
    assert.equal(withoutProject, 174);
    for (const category of CONTRACT_CATEGORIES) {
      assert.equal(CONTRACT_CATEGORY_LABELS[category].length > 0, true);
    }
  });

  test("getContract is case-insensitive and getContracts filters by CAIP-2", () => {
    const lower = getContract("eip155:14", BIFROST_POOL);
    const checksum = getContract("eip155:14", "0x3A06584A47972fF7005301b5A44c7D2214A4d3b4");
    assert.ok(lower);
    assert.deepEqual(checksum, lower);
    assert.equal(lower.projectName, "Bifrost Wallet");
    assert.equal(lower.contractName, "Collateral Pool");
    assert.equal(lower.category, "fassets");
    assert.equal(lower.chain, "eip155:14");
    assert.equal(lower.project, BIFROST_DAPP);
    assert.equal(lower.logoURL, `contracts/projects/${BIFROST_DAPP}/logo.webp`);
    assert.equal(lower.logoHash, sha256File(path.join(process.cwd(), "data", lower.logoURL)));
    assert.equal(getContract("eip155:14", "0x00000000000000000000000000000000000000ff"), null);

    const auPool = getContract("eip155:14", "0xf45c1a5Ef4fB09F1c33f772175b2fec229D1885B");
    assert.equal(auPool?.projectName, "AU");
    assert.equal(auPool?.contractName, "Collateral Pool");
    assert.equal(auPool?.project, "au-cc");
    assert.equal(auPool?.logoURL, "contracts/projects/au-cc/logo.webp");

    const firelight = getContract("eip155:14", "0x4C18Ff3C89632c3Dd62E796c0aFA5c07c4c1B2b3");
    assert.equal(firelight?.projectName, "Firelight");
    assert.equal(firelight?.contractName, "FXRP Vault");
    assert.equal(firelight?.category, "vault");
    assert.equal(firelight?.project, "firelight-finance");
    assert.equal(firelight?.logoURL, "contracts/projects/firelight-finance/logo.webp");

    const coreFxrp = getContract("eip155:14", "0x53184aDaBF312b490BF1EbcFdC896FEfF6019a14");
    assert.equal(coreFxrp?.projectName, "Mystic");
    assert.equal(coreFxrp?.contractName, "Core FXRP Vault");
    assert.equal(coreFxrp?.category, "vault");
    assert.equal(coreFxrp?.logoURL, "contracts/projects/app-mysticfinance-xyz/logo.webp");

    const upshift = getContract("eip155:14", "0x373D7d201C8134D4a2f7b5c63560da217e3dEA28");
    assert.equal(upshift?.contractName, "FXRP Vault");
    assert.equal(upshift?.category, "vault");
    assert.equal(getContracts("eip155:14").length, 96);
    assert.equal(getContracts("eip155:19").length, 27);

    assert.equal(getContract("eip155:14", "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d"), null);
    assert.equal(getContract("eip155:19", "0x02f0826ef6aD107Cfc861152B32B52fD11BaB9ED"), null);
    assert.equal(getContract("eip155:14", "0x12e605bc104e93B45e1aD99F9e555f659051c2BB"), null);
    const spark = getContract("eip155:14", "0x0f3D8a38D4c74afBebc2c42695642f0e3acb15D3");
    assert.equal(spark?.projectName, "SparkDEX");
    assert.equal(spark?.category, "dex");
    assert.equal(spark?.project, "sparkdex-ai");
    assert.equal(spark?.logoURL, "contracts/projects/sparkdex-ai/logo.webp");
    const unitroller = getContract("eip155:14", "0x8041680Fb73E1Fe5F851e76233DCDfA0f2D2D7c8");
    assert.equal(unitroller?.projectName, "Kinetic");
    assert.equal(unitroller?.contractName, "Unitroller");
    const endpoint = getContract("eip155:14", "0x1a44076050125825900e736c501f859c50fE728c");
    assert.equal(endpoint?.projectName, "LayerZero");
    assert.equal(endpoint?.category, "bridge");
    const enosys = getContract("eip155:14", "0x5FD34090E9b195d8482Ad3CC63dB078534F1b113");
    assert.equal(enosys?.projectName, "Enosys");
    assert.equal(enosys?.contractName, "Swap Router");
    const morpho = getContract("eip155:14", "0xF4346F5132e810f80a28487a79c7559d9797E8B0");
    assert.equal(morpho?.projectName, "Morpho");
    assert.equal(morpho?.category, "lending");
    const spectra = getContract("eip155:14", "0x03E2eC137c6aB82978D52eDB7b504ad2DEb13F96");
    assert.equal(spectra?.projectName, "Spectra");
    assert.equal(spectra?.contractName, "Router");
    assert.throws(() => getContracts("eip155:16"), /Unknown contract chain/);

    assert.equal(getContract("eip155:14", "0x0000000000000000000000000000000000000001"), null);
    const flare = getContracts("eip155:14");
    assert.ok(flare.every((contract) => contract.chain === "eip155:14"));
    assert.ok(getContracts().length > flare.length);
    const xautAdapter = getContract("eip155:1", "0xb9c2321BB7D0Db468f570D10A424d1Cc8EFd696C");
    assert.equal(xautAdapter?.contractName, "XAUT0 OFT Adapter");
    assert.equal(xautAdapter?.project, "layerzero-network");
    assert.equal(xautAdapter?.category, "bridge");
    assert.equal(getContracts("eip155:1").length, 49);
    const aavePool = getContract("eip155:42161", "0x794a61358D6845594F94dc1DB02A252b5b4814aD");
    assert.equal(aavePool?.projectName, "Aave");
    assert.equal(aavePool?.contractName, "V3 Pool");
    assert.equal(
      getContract("eip155:8453", "0x111111125421cA6dc452d289314280a0f8842A65")?.contractName,
      "Aggregation Router V6",
    );
    assert.equal(
      getContract("eip155:1", "0x66a9893cc07d91d95644aedd05d03f95e1dba8af")?.contractName,
      "Universal Router 2.0",
    );
    for (const chain of [
      "eip155:1",
      "eip155:10",
      "eip155:50",
      "eip155:56",
      "eip155:137",
      "eip155:8453",
      "eip155:42161",
      "eip155:999",
    ]) {
      assert.equal(
        getContract(chain, "0x000000000022D473030F116dDEE9F6B43aC78BA3")?.contractName,
        "Permit2",
      );
    }
    const generalAdapter = getContract("eip155:999", "0xD7F48aDE56613E8605863832B7B8A1985B934aE4");
    assert.equal(generalAdapter?.projectName, "Morpho");
    assert.equal(generalAdapter?.contractName, "General Adapter 1");
    assert.equal(
      getContract("eip155:8453", "0x2B08A911f48dE25A7e305D910Afb5597aBE8ea7B")?.contractName,
      "Vault Bundles V1",
    );
    assert.throws(() => getContracts("eip155-14"), /CAIP-2/);
  });

  test("getContract returns chain from the directory", () => {
    const file = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "data", "contracts", "eip155-14", `${BIFROST_POOL}.json`),
        "utf8",
      ),
    ) as Record<string, unknown>;
    assert.equal(Object.hasOwn(file, "chain"), false);
    assert.equal(Object.hasOwn(file, "projectName"), false);
    assert.equal(Object.hasOwn(file, "dapp"), false);
    assert.equal(Object.hasOwn(file, "logoURL"), false);
    assert.equal(Object.hasOwn(file, "logoHash"), false);
    assert.equal(file.project, BIFROST_DAPP);
    assert.equal(file.address, BIFROST_POOL);
    const project = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "data", "contracts", "projects", BIFROST_DAPP, "info.json"),
        "utf8",
      ),
    ) as { name: string };
    assert.equal(project.name, "Bifrost Wallet");
    const contract = getContract("eip155:14", BIFROST_POOL);
    assert.ok(contract);
    assert.equal(contract.chain, "eip155:14");
    assert.equal(contract.address, BIFROST_POOL);
    const songbird = getContracts("eip155:19");
    assert.ok(songbird.every((entry) => entry.chain === "eip155:19"));
    assert.equal(
      songbird.some(
        (entry) => entry.projectName === "Songbird" || entry.logoURL.includes("songbird"),
      ),
      false,
    );
    assert.ok(songbird.some((entry) => entry.projectName === "Flare"));
    const flareReward = JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          "data/contracts/eip155-19/0x1643299dbbb36e3e1ac26a7febc3f97382bdcfa5.json",
        ),
        "utf8",
      ),
    ) as { project: string };
    assert.equal(flareReward.project, "flare-network");
    assert.equal(Object.hasOwn(flareReward, "dapp"), false);
    assert.equal(Object.hasOwn(flareReward, "logoURL"), false);
    assert.equal(
      getContract("eip155:14", "0x4C18Ff3C89632c3Dd62E796c0aFA5c07c4c1B2b3")?.chain,
      "eip155:14",
    );
    for (const chain of ["eip155:14", "eip155:19"]) {
      for (const [address, name] of [
        ["0xdd76d702358936aF39C0e9f7e71f9512c83CacaE", "Claim Bot"],
        ["0x79acd9afd6556f20ba66f726014b0609f812c4c2", "Premium Claim Bot"],
      ]) {
        const bot = getContract(chain, address);
        assert.equal(bot?.projectName, "Bifrost Wallet");
        assert.equal(bot?.contractName, name);
        assert.equal(bot?.category, "rewards");
      }
    }
    const executor = getContract("eip155:14", "0x70f587e0E136e136044a1D7f349533429963A886");
    assert.equal(executor?.projectName, "Bifrost Wallet");
    assert.equal(executor?.contractName, "FAsset Executor");
    assert.equal(executor?.category, "fassets");
    assert.equal(getContract("eip155:19", "0x70f587e0E136e136044a1D7f349533429963A886"), null);
  });

  test("XRPL accounts are listed and looked up in their exact case", () => {
    const vault = getContract("xrpl:0", FLARE_CORE_VAULT);
    assert.deepEqual(vault, {
      address: FLARE_CORE_VAULT,
      chain: "xrpl:0",
      project: "flare-network",
      projectName: "Flare",
      contractName: "FXRP Core Vault",
      category: "fassets",
      logoURL: "contracts/projects/flare-network/logo.webp",
      logoHash: vault?.logoHash,
    });
    assert.equal(
      getContract("xrpl:0", SONGBIRD_CORE_VAULT)?.contractName,
      "Songbird FXRP Core Vault",
    );
    // r-addresses are case-sensitive: another case is another (or no) account.
    assert.equal(getContract("xrpl:0", FLARE_CORE_VAULT.toLowerCase()), null);
    assert.equal(getContract("xrpl:0", FLARE_CORE_VAULT.toUpperCase()), null);
    assert.equal(getContracts("xrpl:0").length, 170);
    // XRPL testnet is not curated.
    assert.throws(() => getContracts("xrpl:1"), /Unknown contract chain xrpl:1/);
  });

  test("rejects an XRPL account that is not an exact-case classic address", () => {
    const base = {
      address: FLARE_CORE_VAULT,
      project: "flare-network",
      contractName: "FXRP Core Vault",
      category: "fassets" as const,
    };
    const ctx = { chainPath: "xrpl-0", fileName: `${FLARE_CORE_VAULT}.json` };
    assert.deepEqual(validateContractRecord(base, ctx), []);
    // A changed case breaks the checksum.
    const lower = FLARE_CORE_VAULT.toLowerCase();
    assert.ok(
      validateContractRecord(
        { ...base, address: lower },
        { ...ctx, fileName: `${lower}.json` },
      ).some((error) => error.includes("exact-case classic r-address")),
    );
    // An EVM address on XRPL, and an r-address on EVM.
    assert.ok(
      validateContractRecord({ ...base, address: BIFROST_POOL }, ctx).some((error) =>
        error.includes("r-address"),
      ),
    );
    assert.ok(
      validateContractRecord(base, {
        chainPath: "eip155-14",
        fileName: `${FLARE_CORE_VAULT}.json`,
      }).some((error) => error.includes("valid EVM address")),
    );
    // The filename must be the address in the same case.
    assert.ok(
      validateContractRecord(base, { ...ctx, fileName: `${SONGBIRD_CORE_VAULT}.json` }).some(
        (error) => error.includes("filename does not match address"),
      ),
    );
  });

  test("burn addresses are named on every chain", () => {
    const zero = "0x0000000000000000000000000000000000000000";
    const dead = "0x000000000000000000000000000000000000dEaD";
    const evmChains = getContracts()
      .map((contract) => contract.chain)
      .filter((chain, index, all) => chain.startsWith("eip155:") && all.indexOf(chain) === index);
    assert.equal(evmChains.length, 10);
    for (const chain of evmChains) {
      const zeroAddress = getContract(chain, zero);
      assert.equal(zeroAddress?.category, "burn", chain);
      assert.equal(zeroAddress?.projectName, "Burn Address", chain);
      assert.equal(zeroAddress?.contractName, "Zero Address", chain);
      const burnAddress = getContract(chain, dead);
      assert.equal(burnAddress?.category, "burn", chain);
      assert.equal(burnAddress?.project, undefined, chain);
      assert.equal(burnAddress?.contractName, "Burn Address", chain);
      assert.equal(burnAddress?.logoHash, zeroAddress?.logoHash, chain);
    }
    for (const account of [
      "rrrrrrrrrrrrrrrrrrrrrhoLvTp",
      "rrrrrrrrrrrrrrrrrrrrBZbvji",
      "rrrrrrrrrrrrrrrrrNAMEtxvNvQ",
      "rrrrrrrrrrrrrrrrrrrn5RM1rHd",
    ]) {
      assert.equal(getContract("xrpl:0", account)?.category, "burn", account);
    }
    assert.equal(CONTRACT_CATEGORY_LABELS.burn, "Burn Address");
    assert.equal(CONTRACT_CATEGORY_LABELS.exchange, "Exchange");
  });

  test("a vault has a description and may name a curator project, resolved to its name and logo", () => {
    const vault = {
      address: UPSHIFT_FXRP_VAULT,
      project: "app-upshift-finance",
      contractName: "FXRP Vault",
      category: "vault" as const,
    };
    const ctx = { chainPath: "eip155-14", fileName: `${UPSHIFT_FXRP_VAULT}.json` };
    const described = {
      ...vault,
      description: "Lends FXRP to borrowers on Flare.",
      curator: "clearstar-xyz",
    };
    assert.deepEqual(validateContractRecord(described, ctx), []);
    const resolved = denormalizeContract("eip155-14", described);
    assert.equal(resolved.description, described.description);
    assert.deepEqual(resolved.curator, {
      project: "clearstar-xyz",
      name: "Clearstar Labs",
      logoURL: "contracts/projects/clearstar-xyz/logo.webp",
      logoHash: sha256Hex(
        fs.readFileSync(
          path.join(process.cwd(), "data", "contracts", "projects", "clearstar-xyz", "logo.webp"),
        ),
      ),
    });
    assert.equal("curator" in denormalizeContract("eip155-14", vault), false);
    for (const [curator, message] of [
      ["Clearstar Labs", "curator must be a project slug"],
      ["", "curator must be a project slug"],
      [42, "curator must be a project slug"],
      ["no-such-project", "unknown curator project no-such-project"],
      ["app-upshift-finance", "curator is the project, so leave it out"],
    ] as const) {
      assert.ok(
        validateContractRecord({ ...described, curator }, ctx).some((error) =>
          error.includes(message),
        ),
        `curator=${String(curator)}`,
      );
    }
    assert.throws(
      () => denormalizeContract("eip155-14", { ...described, curator: "no-such-project" }),
      /Unknown curator no-such-project/,
    );
    assert.deepEqual(
      Object.keys(resolved).filter((key) => key === "description" || key === "curator"),
      ["description", "curator"],
    );
    assert.equal("description" in denormalizeContract("eip155-14", vault), false);
    assert.ok(
      validateContractRecord(vault, ctx).some((error) =>
        error.includes("description is required for a vault"),
      ),
    );
    for (const [key, value] of [
      ["description", "short"],
      ["description", " Leading space is not allowed here."],
      ["description", 42],
    ] as const) {
      assert.ok(
        validateContractRecord({ ...vault, [key]: value }, ctx).some((error) =>
          error.includes(`${key} is invalid`),
        ),
        `${key}=${String(value)}`,
      );
    }
    assert.ok(
      validateContractRecord(
        {
          address: BIFROST_POOL,
          project: BIFROST_DAPP,
          contractName: "Collateral Pool",
          category: "fassets",
          description: "Holds collateral for FAsset agents.",
        },
        { chainPath: "eip155-14", fileName: `${BIFROST_POOL}.json` },
      ).some((error) => error.includes("description is for vaults only")),
    );
    const vaults = getContracts().filter((contract) => contract.category === "vault");
    assert.ok(vaults.length > 0);
    for (const contract of vaults) {
      assert.equal(typeof contract.description, "string", contract.address);
    }
  });

  test("requiresDestinationTag is an XRPL-only flag that is true or left out", () => {
    const account = {
      address: FLARE_CORE_VAULT,
      project: "flare-network",
      contractName: "Deposit Wallet",
      category: "exchange" as const,
    };
    const xrpl = { chainPath: "xrpl-0", fileName: `${FLARE_CORE_VAULT}.json` };
    assert.deepEqual(
      validateContractRecord({ ...account, requiresDestinationTag: true }, xrpl),
      [],
    );
    assert.equal(
      denormalizeContract("xrpl-0", { ...account, requiresDestinationTag: true })
        .requiresDestinationTag,
      true,
    );
    assert.equal("requiresDestinationTag" in denormalizeContract("xrpl-0", account), false);
    for (const value of [false, "true", 1, null]) {
      assert.ok(
        validateContractRecord({ ...account, requiresDestinationTag: value }, xrpl).some((error) =>
          error.includes("requiresDestinationTag must be true or left out"),
        ),
        String(value),
      );
    }
    assert.ok(
      validateContractRecord(
        {
          address: BIFROST_POOL,
          project: BIFROST_DAPP,
          contractName: "Collateral Pool",
          category: "fassets",
          requiresDestinationTag: true,
        },
        { chainPath: "eip155-14", fileName: `${BIFROST_POOL}.json` },
      ).some((error) => error.includes("requiresDestinationTag is for XRPL accounts only")),
    );
    let flagged = 0;
    for (const contract of getContracts()) {
      if (contract.category === "exchange") {
        assert.equal(contract.requiresDestinationTag, true, contract.address);
      }
      if ("requiresDestinationTag" in contract) {
        flagged += 1;
        assert.equal(contract.chain, "xrpl:0", contract.address);
        assert.equal(contract.requiresDestinationTag, true, contract.address);
      }
    }
    assert.equal(flagged, 163);
    assert.equal(getContract("xrpl:0", "rnqZnvzoJjdg7n1P9pmumJ7FQ5wxNH3gYC")?.category, "other");
    assert.equal(getContract("xrpl:0", "rEVRTELEpb16FQSGgK8GRJGy9ChviquddK")?.category, "bridge");
  });

  test("an account named by its entity alone has no project and one logo per name", () => {
    const logoByName = new Map<string, string>();
    for (const contract of getContracts("xrpl:0")) {
      if (contract.project !== undefined) continue;
      const previous = logoByName.get(contract.contractName);
      if (previous === undefined) logoByName.set(contract.contractName, contract.logoHash);
      else assert.equal(contract.logoHash, previous, contract.contractName);
    }
    assert.equal(logoByName.size, 115);

    const bitstamp = getContract("xrpl:0", "rDsbeomae4FXwgQTJp9Rs64Qg9vDiTCdBv");
    assert.equal(bitstamp?.contractName, "Bitstamp");
    assert.equal(bitstamp?.category, "exchange");
    assert.equal(bitstamp?.requiresDestinationTag, true);
    assert.equal(
      bitstamp?.logoHash,
      sha256File(
        path.join(
          process.cwd(),
          "data",
          "tokens",
          "xrpl-0",
          "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B",
          "USD",
          "logo.webp",
        ),
      ),
    );

    const toolkit = getContract("xrpl:0", "rTooLkitCksh5mQa67eaa2JaWHDBnHkpy");
    assert.equal(toolkit?.contractName, "XRP Toolkit");
    assert.equal(toolkit?.category, "other");
    assert.equal(toolkit?.requiresDestinationTag, undefined);
    assert.equal(
      toolkit?.logoHash,
      sha256File(path.join(process.cwd(), "data", "dapps", "xrptoolkit-com", "logo.webp")),
    );
  });

  test("rejects a non-lowercase address, a bad category, and a stored chain", () => {
    const base = {
      address: BIFROST_POOL,
      project: BIFROST_DAPP,
      contractName: "Collateral Pool",
      category: "fassets" as const,
    };
    const ctx = { chainPath: "eip155-14", fileName: `${BIFROST_POOL}.json` };
    assert.deepEqual(
      validateContractRecord(
        { ...base, address: "0x3A06584A47972fF7005301b5A44c7D2214A4d3b4" },
        ctx,
      ).some((error) => error.includes("lowercase")),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, category: "router" }, ctx).some((error) =>
        error.includes("category"),
      ),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, category: "aggregator", contractName: "Aggregator" }, ctx),
      [],
    );
    assert.deepEqual(
      validateContractRecord({ ...base, chain: "eip155:14" }, ctx).some((error) =>
        error.includes("must not be stored"),
      ),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, projectName: "Bifrost Wallet" }, ctx).some((error) =>
        error.includes("projectName"),
      ),
      true,
    );
    assert.deepEqual(
      validateContractRecord(
        { ...base, logoURL: `contracts/projects/${BIFROST_DAPP}/logo.webp` },
        ctx,
      ).some((error) => error.includes("logoURL")),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, logoHash: "a".repeat(64) }, ctx).some((error) =>
        error.includes("logoHash"),
      ),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, dapp: BIFROST_DAPP }, ctx).some((error) =>
        error.includes("dapp"),
      ),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, project: "missing-project" }, ctx).some((error) =>
        error.includes("unknown project"),
      ),
      true,
    );
    const withoutProject: Record<string, unknown> = { ...base };
    delete withoutProject.project;
    assert.deepEqual(
      validateContractRecord(withoutProject, ctx).some((error) => error.includes("own logo")),
      true,
    );
    assert.deepEqual(
      validateContractRecord({ ...base, listed: true }, ctx).some((error) =>
        error.includes("unexpected field"),
      ),
      true,
    );
  });
});

describe("published package lookups", { concurrency: false }, () => {
  let releaseDist: (() => void) | undefined;
  before(() => {
    releaseDist = holdPackageDist();
  });
  after(() => {
    releaseDist?.();
  });

  test("getContract and getContracts match the catalog", () => {
    buildPackage();
    const require = createRequire(path.join(process.cwd(), "package.json"));
    const published = require(path.join(process.cwd(), "dist/index.js")) as {
      createAssets: (options: { baseURL: string }) => {
        getContract: (chainId: string, address: string) => ContractInfo | null;
        getContracts: (chainId?: string) => ContractInfo[];
        getDappCategories: () => { id: string; label: string; dapps: string[] }[];
      };
      CONTRACT_CHAIN_IDS: string[];
      CONTRACT_CATEGORIES: readonly string[];
      CONTRACT_CATEGORY_LABELS: Record<string, string>;
      DAPP_CATEGORIES: readonly string[];
      DAPP_CATEGORY_LABELS: Record<string, string>;
    };
    const assets = published.createAssets({ baseURL: PACKAGE_BASE });
    const fromPackage = assets.getContract(
      "eip155:14",
      "0x3A06584A47972fF7005301b5A44c7D2214A4d3b4",
    );
    const fromCatalog = getContract("eip155:14", BIFROST_POOL);
    assert.ok(fromPackage?.logoURL);
    assert.ok(fromCatalog?.logoURL);
    assert.equal(fromPackage.logoURL, `${PACKAGE_BASE}${toRelativeAssetPath(fromCatalog.logoURL)}`);
    const { logoURL: _packageLogo, ...packageRest } = fromPackage;
    const { logoURL: _catalogLogo, ...catalogRest } = fromCatalog;
    assert.deepEqual(packageRest, catalogRest);
    assert.equal(assets.getContracts().length, getContracts().length);
    assert.ok(published.CONTRACT_CHAIN_IDS.includes("eip155:14"));
    assert.ok(published.CONTRACT_CHAIN_IDS.includes("xrpl:0"));
    assert.ok(!published.CONTRACT_CHAIN_IDS.includes("xrpl:1"));
    const vault = assets.getContract("xrpl:0", FLARE_CORE_VAULT);
    assert.equal(vault?.address, FLARE_CORE_VAULT);
    assert.equal(vault?.contractName, "FXRP Core Vault");
    assert.equal(vault?.logoURL, `${PACKAGE_BASE}contracts/projects/flare-network/logo.webp`);
    assert.equal(assets.getContract("xrpl:0", FLARE_CORE_VAULT.toLowerCase()), null);
    assert.deepEqual(published.CONTRACT_CATEGORIES, [...CONTRACT_CATEGORIES]);
    assert.deepEqual(published.CONTRACT_CATEGORY_LABELS, CONTRACT_CATEGORY_LABELS);
    const packaged = {
      getDappCategories: assets.getDappCategories,
      DAPP_CATEGORIES: published.DAPP_CATEGORIES,
      DAPP_CATEGORY_LABELS: published.DAPP_CATEGORY_LABELS,
    };
    const categoryFile = path.join(process.cwd(), "data", "dapps", "categories.json");
    const packagedFile = path.join(process.cwd(), "dist", "dapps", "categories.json");
    assert.equal(fs.existsSync(path.join(process.cwd(), "dist", "dapps", "all.json")), false);
    assert.equal(fs.readFileSync(packagedFile, "utf8"), fs.readFileSync(categoryFile, "utf8"));
    const parsedCategories = JSON.parse(fs.readFileSync(categoryFile, "utf8"));
    assert.deepEqual(packaged.getDappCategories(), parsedCategories);
    assert.deepEqual(packaged.DAPP_CATEGORIES, [...DAPP_CATEGORIES]);
    assert.deepEqual(packaged.DAPP_CATEGORY_LABELS, DAPP_CATEGORY_LABELS);
    assert.equal(
      assets.getContract("eip155:19", "0x0000000000000000000000000000000000000001"),
      null,
    );
    assert.throws(() => assets.getContracts("not-a-chain"));
  });

  test("published getContract returns the project slug, name, and logo", () => {
    const assets = loadBuiltPackage();
    const contract = assets.getContract("eip155:14", BIFROST_POOL);
    assert.ok(contract);
    assert.equal(contract.project, BIFROST_DAPP);
    assert.equal(contract.projectName, "Bifrost Wallet");
    const relativeLogo = `contracts/projects/${BIFROST_DAPP}/logo.webp`;
    assert.equal(contract.logoURL, `${PACKAGE_BASE}${relativeLogo}`);
    assert.equal(contract.logoHash, sha256File(path.join(process.cwd(), "data", relativeLogo)));
    assert.equal(contract.contractName, "Collateral Pool");

    const generated = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "dist", "contracts", "eip155-14.json"), "utf8"),
    ) as ContractInfo[];
    const row = generated.find((entry) => entry.address === BIFROST_POOL);
    assert.ok(row);
    assert.equal(row.project, contract.project);
    assert.equal(row.projectName, contract.projectName);
    assert.equal(row.logoURL, relativeLogo);
    assert.equal(contract.logoURL, `${PACKAGE_BASE}${row.logoURL}`);
    assert.equal(row.logoHash, contract.logoHash);

    for (const published of assets.getContracts()) {
      assert.equal(typeof published.projectName, typeof published.project);
      assert.ok(published.project === undefined || typeof published.project === "string");
      assert.match(published.logoURL, /^https:\/\/cdn\.example\.com\/assets\/contracts\//);
      assert.match(published.logoHash, /^[0-9a-f]{64}$/);
      const relative = published.logoURL.slice(PACKAGE_BASE.length);
      assert.equal(published.logoHash, sha256File(path.join(process.cwd(), "data", relative)));
    }
    assert.equal(fs.existsSync(path.join(process.cwd(), "dist", "contracts", "projects")), false);

    const source = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "data", "contracts", "eip155-14", `${BIFROST_POOL}.json`),
        "utf8",
      ),
    ) as Record<string, unknown>;
    assert.deepEqual(Object.keys(source).sort(), [
      "address",
      "category",
      "contractName",
      "project",
    ]);
  });

  test("published token logoURLs are relative", () => {
    loadBuiltPackage();
    const distTokens = path.join(process.cwd(), "dist", "tokens");
    const files = fs.readdirSync(distTokens).filter((name) => name.endsWith(".json"));
    assert.ok(files.length > 0);
    for (const file of files) {
      const chainPath = file.replace(/\.json$/, "");
      const published = JSON.parse(fs.readFileSync(path.join(distTokens, file), "utf8")) as Array<{
        logoURL: string;
      }>;
      assert.ok(published.length > 0, chainPath);
      for (const entry of published) {
        assert.equal(/^https?:\/\//i.test(entry.logoURL), false, entry.logoURL);
        assert.match(entry.logoURL, /^tokens\//);
      }
    }
  });

  test("published package keeps relative logoURL and ships no logo files", () => {
    const previousBase = process.env.ASSET_BASE_URL;
    process.env.ASSET_BASE_URL = "https://operator.example/cdn/";
    let assets: PackageAssets;
    try {
      assets = loadBuiltPackage();
    } finally {
      if (previousBase === undefined) delete process.env.ASSET_BASE_URL;
      else process.env.ASSET_BASE_URL = previousBase;
    }

    const manifest = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "dist", "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      version: string;
    };
    const root = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
      version: string;
    };
    assert.equal(manifest.version, root.version);
    assert.deepEqual(manifest.dependencies, {});
    assert.equal(manifest.devDependencies, undefined);
    assert.equal(manifest.peerDependencies, undefined);

    const logoURLs = publishedLogoURLs(path.join(process.cwd(), "dist"));
    assert.ok(logoURLs.length > 0);
    for (const logoURL of logoURLs) {
      assert.equal(/^https?:\/\//i.test(logoURL), false, logoURL);
      assert.match(logoURL, /^(providers|tokens|contracts|dapps)\//);
    }

    const bifrostLogo = "providers/eip155-14/0x1650d2760baee638c034200dedcbe17b050d0364/logo.webp";
    const bifrost = assets.getProvider("eip155:14", "0x1650d2760baee638c034200dedcbe17b050d0364");
    assert.ok(bifrost);
    assert.equal(bifrost.logoURL, `${PACKAGE_BASE}${bifrostLogo}`);
    assert.equal(fs.existsSync(path.join(process.cwd(), "data", bifrostLogo)), true);
    assert.equal(fs.existsSync(path.join(process.cwd(), "dist", bifrostLogo)), false);
    assert.deepEqual(logoWebps(path.join(process.cwd(), "dist")), []);

    const wflr = assets.getToken("eip155:14", "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d");
    assert.ok(wflr);
    assert.match(wflr.logoURL, /^https:\/\/cdn\.example\.com\/assets\/tokens\//);
    assert.equal(
      fs.existsSync(path.join(process.cwd(), "dist", wflr.logoURL.slice(PACKAGE_BASE.length))),
      false,
    );

    const pool = assets.getContract("eip155:14", "0x3A06584A47972fF7005301b5A44c7D2214A4d3b4");
    assert.ok(pool);
    assert.match(pool.logoURL, /^https:\/\/cdn\.example\.com\/assets\/contracts\/projects\//);
    assert.equal(
      fs.existsSync(path.join(process.cwd(), "dist", pool.logoURL.slice(PACKAGE_BASE.length))),
      false,
    );

    const indexSource = fs.readFileSync(path.join(process.cwd(), "dist", "index.js"), "utf8");
    assert.equal(indexSource.includes("GITHUB_ASSET_BASE_URL"), false);
    assert.equal(indexSource.includes("DEFAULT_ASSET_BASE_URL"), false);
    assert.equal(indexSource.includes("package.json"), false);
    assert.equal(indexSource.includes("/main/data/"), false);
    assert.equal(indexSource.includes('require("./signatures'), false);
    assert.equal(Object.hasOwn(bifrost, "signatures"), false);
    const manifestWithExports = manifest as typeof manifest & {
      exports?: { "./signatures"?: { default?: string } };
    };
    assert.equal(manifestWithExports.exports?.["./signatures"]?.default, "./signatures.js");

    const signaturesPath = path.join(process.cwd(), "dist", "signatures.js");
    const packageRequire = createRequire(path.join(process.cwd(), "package.json"));
    delete packageRequire.cache[signaturesPath];
    const { getProviderSignatures } = packageRequire(signaturesPath) as {
      getProviderSignatures: (
        chainId: string,
        identityAddress: string,
      ) => { signatures: { signerAddress: string }[] } | null;
    };
    const bifrostSignatures = getProviderSignatures(
      "eip155:14",
      "0x1650d2760baee638c034200dedcbe17b050d0364",
    );
    assert.ok(bifrostSignatures);
    assert.equal(
      bifrostSignatures.signatures.some(
        (entry) =>
          entry.signerAddress.toLowerCase() === "0x1650d2760baee638c034200dedcbe17b050d0364",
      ),
      true,
    );
    assert.equal(
      getProviderSignatures("eip155:14", "0x1111111111111111111111111111111111111111"),
      null,
    );

    const packed = JSON.parse(
      execFileSync("npm", ["pack", "--dry-run", "--json"], {
        cwd: path.join(process.cwd(), "dist"),
        encoding: "utf8",
      }),
    ) as Array<{ files: Array<{ path: string }> }>;
    const packedPaths = packed.flatMap((entry) => entry.files.map((file) => file.path));
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("logo.webp")),
      false,
    );
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("dapps/dapps.json")),
      true,
    );
    assert.equal(fs.existsSync(path.join(process.cwd(), "dist", "logo-hashes.json")), false);
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("logo-hashes.json")),
      false,
    );
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("fetch-logos.js")),
      false,
    );
    const distPackage = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "dist", "package.json"), "utf8"),
    ) as { bin?: unknown };
    assert.equal("bin" in distPackage, false);
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("signatures.js")),
      true,
    );
    assert.equal(
      packedPaths.some((packedPath) => packedPath.endsWith("signatures.json")),
      true,
    );
    const packedReadmes = packedPaths.filter(
      (packedPath) => packedPath === "README.md" || packedPath === "package/README.md",
    );
    assert.equal(packedReadmes.length, 1);
    assert.equal(
      fs.readFileSync(path.join(process.cwd(), "dist", "README.md"), "utf8"),
      fs.readFileSync(path.join(process.cwd(), "README.md"), "utf8"),
    );
  });

  test("getToken stays address-based and getXrplToken is exact-case", () => {
    const assets = loadBuiltPackage();
    const issuer = "rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De";
    const currency = "524C555344000000000000000000000000000000";
    const rlusd = assets.getXrplToken(issuer, currency);
    assert.ok(rlusd);
    assert.equal(rlusd.symbol, "RLUSD");
    assert.equal(rlusd.issuer, issuer);
    assert.equal(rlusd.currency, currency);
    assert.equal(Object.hasOwn(rlusd, "address"), false);
    assert.equal(Object.hasOwn(rlusd, "decimals"), false);
    assert.equal(assets.getXrplToken(issuer.toLowerCase(), currency), null);
    assert.equal(assets.getXrplToken(issuer, currency.toLowerCase()), null);
    assert.equal(assets.getToken("xrpl:0", `${issuer}.${currency}`), null);
    const wflr = assets.getToken("eip155:14", "0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d");
    assert.equal(wflr?.address, "0x1d80c49bbbcd1c0911346656b529df9e5c2f783d");
    assert.equal(wflr?.coingeckoOverride, undefined);
    assert.equal(wflr?.feeOnTransfer, undefined);
    const poodle = assets.getToken("eip155:14", "0xC18f99CE6DD6278BE2D3f1e738Ed11623444aE33");
    assert.equal(poodle?.feeOnTransfer, true);
    const declarations = fs.readFileSync(path.join(process.cwd(), "dist", "index.d.ts"), "utf8");
    assert.match(declarations, /coingeckoOverride\?: true;/);
    assert.match(declarations, /feeOnTransfer\?: true;/);
    assert.match(declarations, /requiresDestinationTag\?: true;/);
    assert.match(declarations, /description\?: string;/);
    assert.match(declarations, /curator\?: \{/);
    const curator = assets.getContract("eip155:14", UPSHIFT_FXRP_VAULT)?.curator;
    assert.equal(curator?.name, "Clearstar Labs");
    assert.equal(curator?.project, "clearstar-xyz");
    assert.equal(curator?.logoURL, `${PACKAGE_BASE}contracts/projects/clearstar-xyz/logo.webp`);
    const require = createRequire(path.join(process.cwd(), "package.json"));
    const versioned = (
      require(path.join(process.cwd(), "dist", "index.js")) as {
        createAssets: (options: { baseURL: string; versionedLogos: boolean }) => PackageAssets;
      }
    )
      .createAssets({ baseURL: PACKAGE_BASE, versionedLogos: true })
      .getContract("eip155:14", UPSHIFT_FXRP_VAULT)?.curator;
    assert.equal(
      versioned?.logoURL,
      `${PACKAGE_BASE}contracts/projects/clearstar-xyz/logo.webp?v=${versioned?.logoHash.slice(0, 8)}`,
    );
    assert.match(declarations, /"exchange"/);
    assert.match(declarations, /"burn"/);
    assert.equal(
      assets.getContract("xrpl:0", "rrrrrrrrrrrrrrrrrrrrrhoLvTp")?.contractName,
      "Account Zero",
    );
    assert.equal(
      assets.getContract("eip155:1", "0x000000000000000000000000000000000000dEaD")?.category,
      "burn",
    );
    const okx = assets.getContract("xrpl:0", "rUzWJkXyEtT8ekSSxkBYPqCvHpngcy6Fks");
    assert.equal(okx?.contractName, "OKX");
    assert.equal(okx?.project, undefined);
    assert.equal(okx?.projectName, undefined);
    assert.equal(okx?.category, "exchange");
    assert.equal(okx?.requiresDestinationTag, true);
    assert.equal(
      okx?.logoURL,
      `${PACKAGE_BASE}contracts/xrpl-0/rUzWJkXyEtT8ekSSxkBYPqCvHpngcy6Fks/logo.webp`,
    );
    const fxrpBase = assets.getToken("eip155:8453", "0xcE6170Ea245DC8d1f275A710a062b70F125F0110");
    assert.equal(fxrpBase?.coingeckoId, "flare-bridged-xrp-flare");
    assert.equal(fxrpBase?.coingeckoOverride, true);
    const fxrp = assets.getToken("eip155:14", "0xAd552A648C74D49E10027AB8a618A3ad4901c5bE");
    assert.equal(fxrp?.coingeckoId, "flare-bridged-xrp-flare");
    assert.equal(fxrp?.coingeckoOverride, undefined);
    const eeth = assets.getToken("eip155:14", "0xa76DCDdcE60a442d69Bac7158F3660f50921b122");
    assert.equal(eeth?.coingeckoId, "ethereum");
    assert.equal(eeth?.coingeckoOverride, true);
    const xrpl = assets.getTokens("xrpl:0");
    assert.equal(xrpl.length, 24);
    assert.ok(
      xrpl.every(
        (token) =>
          !Object.hasOwn(token, "address") &&
          !Object.hasOwn(token, "decimals") &&
          "issuer" in token,
      ),
    );
  });
});

function sha256File(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

interface PackageAssets {
  getProvider: (chainId: string, identityAddress: string) => { logoURL: string } | null;
  getToken: (chainId: string, address: string) => EvmToken | null;
  getXrplToken: (issuer: string, currency: string) => XrplToken | null;
  getTokens: (chainId: string) => EvmToken[] | XrplToken[];
  getContract: (chainId: string, address: string) => ContractInfo | null;
  getContracts: (chainId?: string) => ContractInfo[];
}

function loadBuiltPackage(): PackageAssets {
  buildPackage();
  const indexPath = path.join(process.cwd(), "dist", "index.js");
  const require = createRequire(path.join(process.cwd(), "package.json"));
  delete require.cache[indexPath];
  const published = require(indexPath) as {
    createAssets: (options: { baseURL: string }) => PackageAssets;
  };
  return published.createAssets({ baseURL: PACKAGE_BASE });
}

function logoWebps(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (entry.name !== "logo.webp") continue;
      found.push(path.relative(root, fullPath).split(path.sep).join("/"));
    }
  };
  walk(root);
  return found.sort();
}

function publishedLogoURLs(distDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.name.endsWith(".json") || entry.name === "package.json") continue;
      const parsed: unknown = JSON.parse(fs.readFileSync(fullPath, "utf8"));
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        if (!item || typeof item !== "object" || !("logoURL" in item)) continue;
        found.push(String((item as { logoURL: unknown }).logoURL));
      }
    }
  };
  walk(distDir);
  return found;
}
