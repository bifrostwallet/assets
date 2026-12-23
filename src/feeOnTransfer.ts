import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  http,
  numberToHex,
  type PublicClient,
  pad,
  parseAbi,
  parseAbiItem,
} from "viem";

const OP = {
  PUSH1: "60",
  PUSH4: "63",
  SHL: "1b",
  MSTORE: "52",
  CALLDATALOAD: "35",
  GAS: "5a",
  STATICCALL: "fa",
  CALL: "f1",
  POP: "50",
  RETURN: "f3",
} as const;

const BALANCE_OF_SELECTOR = "70a08231";
const TRANSFER_SELECTOR = "a9059cbb";

function push1(value: number): string {
  return OP.PUSH1 + value.toString(16).padStart(2, "0");
}

function balanceOfInto(offset: number): string[] {
  return [
    OP.PUSH4 + BALANCE_OF_SELECTOR,
    push1(0xe0),
    OP.SHL,
    push1(0),
    OP.MSTORE,
    push1(0x20),
    OP.CALLDATALOAD,
    push1(0x04),
    OP.MSTORE,
    push1(0x20),
    push1(offset),
    push1(0x24),
    push1(0),
    push1(0),
    OP.CALLDATALOAD,
    OP.GAS,
    OP.STATICCALL,
    OP.POP,
  ];
}

const TRANSFER_RETURNED_NOTHING = 2;

/**
 * Runtime code placed on a holder for one `eth_call`. Calldata is the token,
 * the recipient and the amount as three words. It returns four words: the
 * recipient balance before, the transfer return value (2 when the token
 * returned no data), the recipient balance after, and whether the transfer
 * call succeeded.
 */
export const TRANSFER_PROBE_CODE: Hex = `0x${[
  ...balanceOfInto(0x80),
  OP.PUSH4 + TRANSFER_SELECTOR,
  push1(0xe0),
  OP.SHL,
  push1(0),
  OP.MSTORE,
  push1(0x20),
  OP.CALLDATALOAD,
  push1(0x04),
  OP.MSTORE,
  push1(0x40),
  OP.CALLDATALOAD,
  push1(0x24),
  OP.MSTORE,
  push1(TRANSFER_RETURNED_NOTHING),
  push1(0xa0),
  OP.MSTORE,
  push1(0x20),
  push1(0xa0),
  push1(0x44),
  push1(0),
  push1(0),
  push1(0),
  OP.CALLDATALOAD,
  OP.GAS,
  OP.CALL,
  push1(0xe0),
  OP.MSTORE,
  ...balanceOfInto(0xc0),
  push1(0x80),
  push1(0x80),
  OP.RETURN,
].join("")}`;

export const PROBE_RECIPIENT: Hex = "0x000000000000000000000000000000000000dEaD";

/**
 * Bifrost Wallet's backend gives each token this much gas when it reads an
 * account's balances, so a token that needs more shows a zero balance there.
 */
export const BALANCE_READ_GAS = 1_000_000n;

export type ProbeCall = (args: { to: Hex; data: Hex; code: Hex }) => Promise<Hex | undefined>;

export type TransferProbe = { sent: bigint; received: bigint };

export async function probeTransfer(
  call: ProbeCall,
  token: Hex,
  holder: Hex,
  recipient: Hex,
  amount: bigint,
): Promise<TransferProbe | null> {
  const data: Hex = `0x${[token, recipient, numberToHex(amount)].map((word) => pad(word).slice(2)).join("")}`;
  const result = await call({ to: holder, data, code: TRANSFER_PROBE_CODE });
  if (!result || result.length !== 2 + 4 * 64) return null;
  const words = (result.slice(2).match(/.{64}/g) ?? []).map((word) => BigInt(`0x${word}`));
  const [before, returned, after, success] = words;
  if (before === undefined || after === undefined || success !== 1n) return null;
  if (returned !== 1n && returned !== BigInt(TRANSFER_RETURNED_NOTHING)) return null;
  return { sent: amount, received: after - before };
}

export type TransferFeeCheck =
  | { tested: false; reason: string }
  | { tested: true; feeOnTransfer: boolean; worstFeeBps: number; probes: number };

export type TransferFeeChain = {
  call: ProbeCall;
  balanceOf: (token: Hex, holder: Hex) => Promise<bigint>;
  recentRecipients: (token: Hex) => Promise<Hex[]>;
};

const MAX_HOLDERS = 3;

export async function checkTransferFee(
  chain: TransferFeeChain,
  token: Hex,
  knownHolders: readonly Hex[] = [],
): Promise<TransferFeeCheck> {
  let found: Hex[];
  try {
    found = [...knownHolders, ...(await chain.recentRecipients(token))];
  } catch (error) {
    if (knownHolders.length === 0) {
      return {
        tested: false,
        reason: `could not read recent transfers (${String(error).slice(0, 120)})`,
      };
    }
    found = [...knownHolders];
  }
  const candidates = [...new Set(found.map((address) => address.toLowerCase() as Hex))];
  const holders: { address: Hex; balance: bigint }[] = [];
  for (const address of candidates) {
    if (holders.length >= MAX_HOLDERS) break;
    const balance = await chain.balanceOf(token, address).catch(() => 0n);
    if (balance >= 100n) holders.push({ address, balance });
  }
  if (holders.length === 0) {
    return { tested: false, reason: "no holder with a balance" };
  }

  let worstFeeBps = 0;
  let probes = 0;
  for (const holder of holders) {
    const recipients = [
      PROBE_RECIPIENT,
      ...holders.filter((other) => other.address !== holder.address).map((other) => other.address),
    ];
    for (const recipient of recipients) {
      const amount = holder.balance / 100n;
      const probe = await probeTransfer(chain.call, token, holder.address, recipient, amount).catch(
        () => null,
      );
      if (!probe) continue;
      probes += 1;
      if (probe.received < probe.sent) {
        const feeBps = Number(((probe.sent - probe.received) * 10_000n) / probe.sent);
        worstFeeBps = Math.max(worstFeeBps, feeBps, 1);
      }
    }
  }
  if (probes === 0) {
    return { tested: false, reason: "every simulated transfer reverted" };
  }
  return { tested: true, feeOnTransfer: worstFeeBps > 0, worstFeeBps, probes };
}

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export async function readBalance(
  client: Pick<PublicClient, "call">,
  token: Hex,
  holder: Hex,
): Promise<bigint> {
  const { data } = await client.call({
    to: token,
    data: encodeFunctionData({ abi: ERC20, functionName: "balanceOf", args: [holder] }),
    gas: BALANCE_READ_GAS,
  });
  if (data === undefined || data === "0x") {
    throw new Error(`The contract function "balanceOf" returned no data ("0x") for ${token}`);
  }
  return decodeFunctionResult({ abi: ERC20, functionName: "balanceOf", data });
}

const TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);
const LOG_WINDOWS = [5_000n, 1_000n, 100n, 30n] as const;
const MAX_LOG_REQUESTS = 40;
const ENOUGH_RECIPIENTS = 8;

export function rpcTransferFeeChain(chainId: number, rpcUrl: string): TransferFeeChain {
  const client = createPublicClient({
    chain: {
      id: chainId,
      name: `eip155-${chainId}`,
      nativeCurrency: { name: "native", symbol: "NATIVE", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    },
    transport: http(rpcUrl, { timeout: 20000, retryCount: 2 }),
  });

  return {
    async call({ to, data, code }) {
      const result = await client.call({ to, data, stateOverride: [{ address: to, code }] });
      return result.data;
    },
    balanceOf: (token, holder) => readBalance(client, token, holder),
    async recentRecipients(token) {
      const head = await client.getBlockNumber();
      const counts = new Map<Hex, number>();
      let windowIndex = 0;
      let toBlock = head;
      for (let request = 0; request < MAX_LOG_REQUESTS && toBlock > 0n; request += 1) {
        const window = LOG_WINDOWS[windowIndex] ?? 30n;
        const fromBlock = toBlock > window ? toBlock - window + 1n : 0n;
        try {
          const logs = await client.getLogs({
            address: token,
            event: TRANSFER_EVENT,
            fromBlock,
            toBlock,
          });
          for (const log of logs) {
            const to = log.args.to;
            if (
              !to ||
              /^0x0{40}$/i.test(to) ||
              to.toLowerCase() === PROBE_RECIPIENT.toLowerCase()
            ) {
              continue;
            }
            counts.set(to, (counts.get(to) ?? 0) + 1);
          }
          toBlock = fromBlock - 1n;
          if (counts.size >= ENOUGH_RECIPIENTS) break;
        } catch {
          if (windowIndex >= LOG_WINDOWS.length - 1) break;
          windowIndex += 1;
        }
      }
      return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([address]) => address);
    },
  };
}
