import { describe, expect, it } from "vitest";

import { checkBaseUrl, isBlockedAddress, ipv6ToBytes, unsafeUrlReason } from "../url-guard";

describe("checkBaseUrl: what the user may type", () => {
  it("accepts a plain public https address", () => {
    expect(checkBaseUrl("https://api.example.com/v1").ok).toBe(true);
    expect(checkBaseUrl("  https://api.example.com:443/v1  ").ok).toBe(true);
  });
  it("refuses plain http, other schemes and junk", () => {
    expect(checkBaseUrl("http://api.example.com/v1").ok).toBe(false);
    expect(checkBaseUrl("ftp://api.example.com").ok).toBe(false);
    expect(checkBaseUrl("not a url").ok).toBe(false);
    expect(checkBaseUrl("https://" + "a".repeat(300) + ".com").ok).toBe(false);
  });
  it("refuses credentials in the URL and non-standard ports", () => {
    expect(checkBaseUrl("https://user:pass@api.example.com").ok).toBe(false);
    expect(checkBaseUrl("https://api.example.com:8443/v1").ok).toBe(false);
  });
  it("refuses localhost and private host names", () => {
    for (const host of ["localhost", "api.localhost", "printer.local", "db.internal", "box.lan", "metadata.google.internal", "intranet"]) {
      expect(checkBaseUrl(`https://${host}/v1`).ok, host).toBe(false);
    }
  });
  it("refuses loopback, private, link-local and metadata IPv4 addresses, in every spelling", () => {
    for (const ip of ["127.0.0.1", "127.1", "0x7f000001", "2130706433", "10.0.0.5", "172.16.4.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"]) {
      expect(checkBaseUrl(`https://${ip}/v1`).ok, ip).toBe(false);
    }
  });
  it("refuses IPv6 loopback, private, link-local and mapped private addresses", () => {
    for (const ip of ["[::1]", "[fc00::1]", "[fd12:3456::1]", "[fe80::1]", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "[ff02::1]", "[64:ff9b::7f00:1]", "[2002:7f00:1::1]"]) {
      expect(checkBaseUrl(`https://${ip}/v1`).ok, ip).toBe(false);
    }
  });
  it("accepts a public IPv4 address", () => {
    expect(checkBaseUrl("https://93.184.216.34/v1").ok).toBe(true);
  });
  it("gives a plain-English reason", () => {
    const result = checkBaseUrl("http://api.example.com");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/https/);
  });
});

describe("isBlockedAddress", () => {
  it("blocks reserved IPv4 ranges", () => {
    expect(isBlockedAddress("224.0.0.1")).toBe(true);
    expect(isBlockedAddress("255.255.255.255")).toBe(true);
    expect(isBlockedAddress("198.18.0.1")).toBe(true);
  });
  it("allows ordinary public addresses", () => {
    expect(isBlockedAddress("8.8.8.8")).toBe(false);
    expect(isBlockedAddress("172.32.0.1")).toBe(false); // just outside 172.16/12
    expect(isBlockedAddress("2606:4700:4700::1111")).toBe(false);
  });
  it("refuses anything it cannot parse", () => {
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("ipv6ToBytes", () => {
  it("expands :: and embedded IPv4", () => {
    expect(ipv6ToBytes("::1")?.at(-1)).toBe(1);
    expect(ipv6ToBytes("::ffff:127.0.0.1")?.slice(10)).toEqual([0xff, 0xff, 127, 0, 0, 1]);
    expect(ipv6ToBytes("1:2:3:4:5:6:7:8")?.length).toBe(16);
    expect(ipv6ToBytes("1::2::3")).toBeNull();
  });
});

describe("unsafeUrlReason", () => {
  it("returns null for a safe URL and a reason otherwise", () => {
    expect(unsafeUrlReason(new URL("https://api.example.com/v1/chat"))).toBeNull();
    expect(unsafeUrlReason(new URL("https://localhost/x"))).not.toBeNull();
  });
});
