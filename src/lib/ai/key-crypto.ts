import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption for API keys users paste into Model manager (AES-256-GCM).
 * Pure functions: the secret is passed in, so tests can run them. The
 * server-only wrapper that reads GAIA_KEYS_SECRET is ./user-keys.ts.
 *
 * "aad" (extra authenticated data) ties a ciphertext to one user and one
 * provider, so a row copied to another user or provider will not decrypt.
 */

export interface EncryptedKey {
  ciphertext: string;
  iv: string;
  auth_tag: string;
}

/** GAIA_KEYS_SECRET must be 32 random bytes, written as base64. */
export function parseKeysSecret(raw: string | undefined): Buffer | null {
  if (!raw?.trim()) return null;
  const bytes = Buffer.from(raw.trim(), "base64");
  return bytes.length === 32 ? bytes : null;
}

export function encryptApiKey(plain: string, secret: Buffer, aad: string): EncryptedKey {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    auth_tag: cipher.getAuthTag().toString("base64"),
  };
}

/** Throws if the secret is wrong or the row was tampered with. */
export function decryptApiKey(row: EncryptedKey, secret: Buffer, aad: string): string {
  const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(row.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(row.auth_tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export const keyAad = (userId: string, providerId: string) => `gaia-key:${userId}:${providerId}`;

/** The only part of a key ever shown again: its last 4 characters. */
export const keyHint = (plain: string) => plain.trim().slice(-4);
