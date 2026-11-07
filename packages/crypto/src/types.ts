/**
 * @keywise/crypto — paylasilan tipler. Web (`apps/web/src/core/types.ts`) ile
 * yapisal olarak uyumludur; bu paket web'e bagimli olmamali (CLI/MCP ve
 * tarayici eklentisi de tuketir).
 */
export type Environment = "local" | "dev" | "prod";

export type SecretType = string;

/** Agent-visible lookup context. Never put credentials or private keys here. */
export type SecretContext = {
  description?: string;
  permissions?: string[];
  resource?: string;
  serverName?: string;
  host?: string;
  hostedProjects?: Array<{ name: string; path?: string; url?: string }>;
};

export type EncryptedSecretValue = {
  scheme: "zkn-v1";
  algorithm: "AES-256-GCM";
  nonce: string;
  ciphertext: string;
};

/** Export satirinin kaynak alanlari (web'de `Pick<Secret, ...>` ile ayni sekil). */
export type SecretExportSource = {
  keyName: string;
  environment: Environment;
  tags: string[];
};
