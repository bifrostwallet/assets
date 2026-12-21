import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { sha256Hex } from "../src/convert.js";
import { checkDappCatalog, collectDappLogoErrors } from "../src/dappCheck.js";

const SCRIPT = path.join(process.cwd(), "build/src/script/checkDapps.js");

/** Minimal VP8L WebP. Dimension checks do not decode the bitstream. */
function webp(width: number, height: number): Buffer {
  const bits = (width - 1) | ((height - 1) << 14);
  const data = Buffer.alloc(5);
  data[0] = 0x2f;
  data.writeUInt32LE(bits, 1);
  const chunk = Buffer.concat([Buffer.from("VP8L"), Buffer.from([5, 0, 0, 0]), data]);
  const payload = Buffer.concat([Buffer.from("WEBP"), chunk]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(payload.length, 0);
  return Buffer.concat([Buffer.from("RIFF"), size, payload]);
}

function writePopular(root: string, popular: string[] = []): void {
  fs.mkdirSync(path.join(root, "data", "dapps"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "data", "dapps", "popular.json"),
    `${JSON.stringify(popular)}\n`,
  );
}

function writeDapp(
  root: string,
  slug: string,
  logo: Buffer,
  overrides: Record<string, unknown> = {},
): string {
  const logoHash = sha256Hex(logo);
  const dir = path.join(root, "data", "dapps", slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "logo.webp"), logo);
  const info = {
    title: "Example",
    description: "A valid catalog description.",
    url: "https://example.com",
    logoURL: `dapps/${slug}/logo.webp`,
    logoHash,
    chains: ["eip155:14"],
    ...overrides,
  };
  fs.writeFileSync(path.join(dir, "info.json"), `${JSON.stringify(info, null, 2)}\n`);
  return logoHash;
}

function fixture(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dapp-check-"));
}

function validRoot(): { root: string; logoHash: string } {
  const root = fixture();
  const logoHash = writeDapp(root, "example-com", webp(128, 128));
  writePopular(root);
  return { root, logoHash };
}

describe("check:dapps", () => {
  test("the curated catalog has no errors", () => {
    const result = checkDappCatalog();
    assert.deepEqual(result.errors, []);
  });

  test("fails on schema violations", () => {
    const root = fixture();
    writeDapp(root, "example-com", webp(128, 128), {
      title: " x",
      description: "short",
      url: "http://example.com",
      logoURL: "https://example.com/logo.png",
      logoHash: "ABCDEF",
      chains: ["not-a-chain"],
    });
    writePopular(root);
    const { errors } = checkDappCatalog(root);
    assert.ok(errors.some((error) => error.includes("title is invalid")));
    assert.ok(errors.some((error) => error.includes("description is invalid")));
    assert.ok(errors.some((error) => error.includes("url must be https")));
    assert.ok(errors.some((error) => error.includes("logoURL must be")));
    assert.ok(errors.some((error) => error.includes("logoHash must be")));
    assert.ok(errors.some((error) => error.includes("not an allowed CAIP-2 chain")));
  });

  test("fails when logo.webp is missing, not WebP, the wrong size, or a different hash", () => {
    const missing = fixture();
    writeDapp(missing, "example-com", webp(128, 128));
    fs.unlinkSync(path.join(missing, "data", "dapps", "example-com", "logo.webp"));
    writePopular(missing);
    assert.ok(
      checkDappCatalog(missing).errors.some((error) => error.includes("logo.webp is missing")),
    );

    const png = fixture();
    writeDapp(png, "example-com", webp(128, 128));
    fs.writeFileSync(path.join(png, "data", "dapps", "example-com", "logo.webp"), "not webp");
    writePopular(png);
    assert.ok(checkDappCatalog(png).errors.some((error) => error.includes("logo must be WebP")));

    const small = fixture();
    writeDapp(small, "example-com", webp(1, 1));
    writePopular(small);
    assert.ok(
      checkDappCatalog(small).errors.some((error) => error.includes("less than minimum required")),
    );

    const drifted = fixture();
    writeDapp(drifted, "example-com", webp(128, 128), { logoHash: "a".repeat(64) });
    writePopular(drifted);
    assert.ok(
      checkDappCatalog(drifted).errors.some((error) =>
        error.includes("logoHash does not match logo.webp"),
      ),
    );
    assert.ok(
      collectDappLogoErrors(drifted).some((error) =>
        error.includes("logoHash does not match logo.webp"),
      ),
    );
  });

  test("ignores contract records", () => {
    const { root } = validRoot();
    const chainDir = path.join(root, "data", "contracts", "eip155-14");
    fs.mkdirSync(chainDir, { recursive: true });
    const filePath = path.join(chainDir, "0x1111111111111111111111111111111111111111.json");
    fs.writeFileSync(
      filePath,
      `${JSON.stringify({ project: "missing-project", contractName: "Router" }, null, 2)}\n`,
    );
    assert.deepEqual(checkDappCatalog(root).errors, []);
  });

  test("the script exits 1 on errors and 0 on a valid catalog", () => {
    const broken = fixture();
    writeDapp(broken, "example-com", webp(128, 128), { url: "http://example.com" });
    writePopular(broken);
    const failed = spawnSync(process.execPath, [SCRIPT], { cwd: broken, encoding: "utf8" });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /url must be https/);

    const valid = fixture();
    writeDapp(valid, "example-com", webp(128, 128));
    writePopular(valid);
    const passed = spawnSync(process.execPath, [SCRIPT], { cwd: valid, encoding: "utf8" });
    assert.equal(passed.status, 0);
    assert.match(passed.stdout, /Dapp catalog valid/);
  });
});
