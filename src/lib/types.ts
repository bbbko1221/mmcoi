export type TokenFormValues = {
  name: string;
  symbol: string;
  description: string;
  image: File | null;
  supply: string;
  decimals: string;
  website: string;
  twitter: string;
  telegram: string;
  discord: string;
  creatorName: string;
  creatorWebsite: string;
};

export type TokenOptions = {
  revokeMint: boolean;
  revokeFreeze: boolean;
  revokeUpdate: boolean;
  customCreator: boolean;
};

export type UploadResult = {
  status: number;
  message?: string;
  uri?: string;
  image_uri?: string;
};

export type AppConfig = {
  network: string;
  maxImageBytes: number;
};

export type BuildResult = {
  transaction: import("@solana/web3.js").Transaction;
  signers: import("@solana/web3.js").Keypair[];
  mintAddress: string;
};
