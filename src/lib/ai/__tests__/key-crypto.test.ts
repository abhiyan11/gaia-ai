import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decryptApiKey, encryptApiKey, keyAad, keyHint, parseKeysSecret } from "../key-crypto";

const secret = randomBytes(32);
const aad = keyAad("user-a", "groq");
const plain = "test-key-abcdefghijklmnopqrstuvwxyz1234"; // fake, for tests only

describe("key encryption", () => {
  it("round-trips and never stores the plain key", () => {
    const row = encryptApiKey(plain, secret, aad);
    expect(row.ciphertext).not.toContain("abcdefgh");
    expect(decryptApiKey(row, secret, aad)).toBe(plain);
  });
  it("uses a fresh IV each time", () => {
    expect(encryptApiKey(plain, secret, aad).iv).not.toBe(encryptApiKey(plain, secret, aad).iv);
  });
  it("fails with the wrong secret", () => {
    const row = encryptApiKey(plain, secret, aad);
    expect(() => decryptApiKey(row, randomBytes(32), aad)).toThrow();
  });
  it("fails when the row is moved to another user or provider", () => {
    const row = encryptApiKey(plain, secret, aad);
    expect(() => decryptApiKey(row, secret, keyAad("user-b", "groq"))).toThrow();
    expect(() => decryptApiKey(row, secret, keyAad("user-a", "gemini"))).toThrow();
  });
  it("fails when the ciphertext is tampered with", () => {
    const row = encryptApiKey(plain, secret, aad);
    const bytes = Buffer.from(row.ciphertext, "base64");
    bytes[0] ^= 1;
    expect(() => decryptApiKey({ ...row, ciphertext: bytes.toString("base64") }, secret, aad)).toThrow();
  });
  it("accepts only a 32-byte base64 secret", () => {
    expect(parseKeysSecret(undefined)).toBeNull();
    expect(parseKeysSecret("")).toBeNull();
    expect(parseKeysSecret(randomBytes(16).toString("base64"))).toBeNull();
    expect(parseKeysSecret(secret.toString("base64"))?.equals(secret)).toBe(true);
  });
  it("shows only the last 4 characters", () => {
    expect(keyHint(plain)).toBe("1234");
  });
});
