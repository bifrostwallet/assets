import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Hex, pad, toHex } from "viem";
import {
  checkTransferFee,
  PROBE_RECIPIENT,
  probeTransfer,
  TRANSFER_PROBE_CODE,
  type TransferFeeChain,
} from "../src/feeOnTransfer.js";

const TOKEN: Hex = "0xc18f99ce6dd6278be2d3f1e738ed11623444ae33";
const POOL: Hex = "0x48dfd679649cc18d0317cebb495987f9f99492e5";
const HOLDER: Hex = "0x1111111111111111111111111111111111111111";

function probeResult(before: bigint, after: bigint, success = 1n): Hex {
  return `0x${[before, 1n, after, success].map((word) => pad(toHex(word)).slice(2)).join("")}`;
}

function chainWithFee(feeBps: bigint, balances: Record<string, bigint>): TransferFeeChain {
  return {
    recentRecipients: async () => Object.keys(balances) as Hex[],
    balanceOf: async (_token, holder) => balances[holder] ?? 0n,
    call: async ({ data, code }) => {
      assert.equal(code, TRANSFER_PROBE_CODE);
      const amount = BigInt(`0x${data.slice(2 + 128, 2 + 192)}`);
      return probeResult(5n, 5n + amount - (amount * feeBps) / 10_000n);
    },
  };
}

describe("fee-on-transfer check", () => {
  test("the probe sends token, recipient and amount and reads what the recipient received", async () => {
    let sent: Hex | undefined;
    const result = await probeTransfer(
      async ({ to, data }) => {
        assert.equal(to, POOL);
        sent = data;
        return probeResult(10n, 109n);
      },
      TOKEN,
      POOL,
      PROBE_RECIPIENT,
      100n,
    );
    assert.deepEqual(result, { sent: 100n, received: 99n });
    assert.equal(sent?.length, 2 + 3 * 64);
    assert.ok(sent?.toLowerCase().includes(PROBE_RECIPIENT.slice(2).toLowerCase()));
  });

  test("a reverted transfer is not a measurement", async () => {
    const result = await probeTransfer(
      async () => probeResult(0n, 0n, 0n),
      TOKEN,
      POOL,
      PROBE_RECIPIENT,
      1n,
    );
    assert.equal(result, null);
  });

  test("marks a token whose transfers deliver less than was sent", async () => {
    const check = await checkTransferFee(chainWithFee(100n, { [POOL]: 10n ** 24n }), TOKEN);
    assert.deepEqual(check, { tested: true, feeOnTransfer: true, worstFeeBps: 100, probes: 1 });
  });

  test("leaves a plain token unmarked and probes between holders too", async () => {
    const check = await checkTransferFee(
      chainWithFee(0n, { [POOL]: 10n ** 6n, [HOLDER]: 10n ** 6n }),
      TOKEN,
    );
    assert.deepEqual(check, { tested: true, feeOnTransfer: false, worstFeeBps: 0, probes: 4 });
  });

  test("reports an untested token when no holder has a balance or the RPC fails", async () => {
    assert.deepEqual(await checkTransferFee(chainWithFee(0n, { [POOL]: 0n }), TOKEN), {
      tested: false,
      reason: "no recent holder with a balance (pass a holder address)",
    });
    const failing: TransferFeeChain = {
      ...chainWithFee(0n, {}),
      recentRecipients: async () => {
        throw new Error("range too large");
      },
    };
    const check = await checkTransferFee(failing, TOKEN);
    assert.equal(check.tested, false);
  });
});
