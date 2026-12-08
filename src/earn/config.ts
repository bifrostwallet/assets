export type ChainName = "flare" | "songbird";

export interface ChainConfig {
  name: ChainName;
  chainPath: string;
  hasValidators: boolean;
}

export const CHAINS: ChainConfig[] = [
  { name: "flare", chainPath: "eip155-14", hasValidators: true },
  { name: "songbird", chainPath: "eip155-19", hasValidators: false },
];
