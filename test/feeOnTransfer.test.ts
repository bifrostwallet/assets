import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Hex, pad, toHex } from "viem";
import {
  BALANCE_READ_GAS,
  checkTransferFee,
  PROBE_RECIPIENT,
  probeTransfer,
  readBalance,
  TRANSFER_PROBE_CODE,
  type TransferFeeChain,
} from "../src/feeOnTransfer.js";
import { isRetryableRpcError } from "../src/script/checkTokens.js";

const TOKEN: Hex = "0xc18f99ce6dd6278be2d3f1e738ed11623444ae33";
const POOL: Hex = "0x48dfd679649cc18d0317cebb495987f9f99492e5";
const HOLDER: Hex = "0x1111111111111111111111111111111111111111";

function probeResult(before: bigint, after: bigint, success = 1n, returned = 1n): Hex {
  return `0x${[before, returned, after, success].map((word) => pad(toHex(word)).slice(2)).join("")}`;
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

  test("a transfer that returns false is not a measurement, and one that returns nothing is", async () => {
    const refused = await probeTransfer(
      async () => probeResult(0n, 0n, 1n, 0n),
      TOKEN,
      POOL,
      PROBE_RECIPIENT,
      100n,
    );
    assert.equal(refused, null);
    const silent = await probeTransfer(
      async () => probeResult(0n, 100n, 1n, 2n),
      TOKEN,
      POOL,
      PROBE_RECIPIENT,
      100n,
    );
    assert.deepEqual(silent, { sent: 100n, received: 100n });
  });

  test("never probes a holder against itself when the logs return it checksummed", async () => {
    const checksummed = "0x48dfD679649CC18D0317CeBb495987F9f99492e5" as Hex;
    const recipients: string[] = [];
    const chain: TransferFeeChain = {
      recentRecipients: async () => [checksummed],
      balanceOf: async () => 10n ** 6n,
      call: async ({ to, data }) => {
        const recipient = `0x${data.slice(2 + 64 + 24, 2 + 128)}`;
        assert.notEqual(recipient.toLowerCase(), to.toLowerCase());
        recipients.push(recipient);
        return probeResult(0n, 10n ** 4n);
      },
    };
    const check = await checkTransferFee(chain, TOKEN, [POOL]);
    assert.deepEqual(check, { tested: true, feeOnTransfer: false, worstFeeBps: 0, probes: 1 });
    assert.equal(recipients.length, 1);
  });

  test("still probes a given holder when the transfer logs cannot be read", async () => {
    const chain: TransferFeeChain = {
      ...chainWithFee(100n, { [POOL]: 10n ** 6n }),
      recentRecipients: async () => {
        throw new Error("range too large");
      },
    };
    const check = await checkTransferFee(chain, TOKEN, [POOL]);
    assert.equal(check.tested && check.feeOnTransfer, true);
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
      reason: "no holder with a balance",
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

describe("balance read", () => {
  test("gives the token one million gas, as the wallet does", async () => {
    const sent: Array<{ to?: Hex | null; data?: Hex; gas?: bigint }> = [];
    const balance = await readBalance(
      {
        call: async (request) => {
          sent.push(request);
          return { data: pad(toHex(42n), { size: 32 }) };
        },
      },
      TOKEN,
      HOLDER,
    );

    assert.equal(balance, 42n);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, TOKEN);
    assert.equal(sent[0].gas, BALANCE_READ_GAS);
    assert.equal(BALANCE_READ_GAS, 1_000_000n);
    assert.equal(sent[0].data, `0x70a08231${pad(HOLDER, { size: 32 }).slice(2)}`);
  });

  test("fails at once, without a retry, for a contract that returns no balance", async () => {
    for (const data of [undefined, "0x"] as const) {
      await assert.rejects(
        () => readBalance({ call: async () => ({ data }) }, TOKEN, HOLDER),
        (error) => {
          assert.match(String(error), /"balanceOf" returned no data/);
          assert.equal(isRetryableRpcError(error), false);
          return true;
        },
      );
    }
  });
});
