import { isIP } from "node:net";

/**
 * Guards against SSRF: a user-typed address must not let the server reach
 * its own machine, a private network, or a cloud metadata service.
 * Pure functions so they can be unit tested. The connection itself is
 * checked again at request time in ./safe-fetch.ts.
 */

const BLOCKED_IPV4: [string, number][] = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback (this machine)
  ["169.254.0.0", 16], // link-local, including cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, incl. broadcast
];

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0) >>> 0;
}

export function isBlockedIPv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  return BLOCKED_IPV4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) >>> 0 === (ipv4ToInt(base) & mask) >>> 0;
  });
}

/** Expands an IPv6 address (with "::" and an optional dotted IPv4 tail) to 16 bytes. */
export function ipv6ToBytes(ip: string): number[] | null {
  let address = ip.toLowerCase();
  const v4Tail = address.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const n = ipv4ToInt(v4Tail[1]);
    address = address.slice(0, -v4Tail[1].length) + `${((n >>> 16) & 0xffff).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    const v = parseInt(g, 16);
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) return null;
    bytes.push(v >> 8, v & 0xff);
  }
  return bytes;
}

export function isBlockedIPv6(ip: string): boolean {
  const b = ipv6ToBytes(ip);
  if (!b) return true; // not understood: refuse
  const zeroPrefix = (n: number) => b.slice(0, n).every((x) => x === 0);
  // IPv4-mapped (::ffff:a.b.c.d): judge by the IPv4 address inside.
  if (zeroPrefix(10) && b[10] === 0xff && b[11] === 0xff) {
    return isBlockedIPv4(b.slice(12).join("."));
  }
  if (zeroPrefix(12)) return true; // ::/96 (unspecified, loopback ::1, old IPv4-compatible)
  if ((b[0] & 0xe0) === 0x20) {
    // Global unicast is 2000::/3. Inside it, block special ranges.
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 2001:db8::/32 documentation
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true; // 2001::/32 Teredo
    if (b[0] === 0x20 && b[1] === 0x02) return true; // 2002::/16 6to4 (tunnels to IPv4 addresses)
    return false;
  }
  // Everything outside 2000::/3: unique-local, link-local, multicast, NAT64, reserved…
  return true;
}

export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isBlockedIPv4(ip);
  if (kind === 6) return isBlockedIPv6(ip);
  return true;
}

const BLOCKED_NAMES = /(^|\.)(localhost|localdomain|local|internal|lan|home\.arpa|test|invalid|example)$/;

/** Checks an address without any network access. Returns the reason it is refused, or null. */
export function unsafeUrlReason(url: URL): string | null {
  if (url.protocol !== "https:") return "Use an https:// address.";
  if (url.username || url.password) return "Remove the user name and password from the address. Keys go in the key box.";
  if (url.port && url.port !== "443") return "Use the standard secure port: leave out the :port part.";
  const host = url.hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (!host) return "The address has no host name.";
  if (isIP(host)) {
    return isBlockedAddress(host) ? "That address points inside a private network or to this computer. Gaia won't call it." : null;
  }
  if (!host.includes(".") || BLOCKED_NAMES.test(host)) {
    return "That host name is local or private. Use a public address, such as https://api.example.com/v1.";
  }
  return null;
}

/** Full check for a user-typed base URL: parses it, then applies unsafeUrlReason. */
export function checkBaseUrl(raw: string): { ok: true; url: URL } | { ok: false; message: string } {
  const text = raw.trim();
  if (text.length > 300) return { ok: false, message: "That address is too long." };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, message: "That is not a valid web address. Example: https://api.example.com/v1" };
  }
  const reason = unsafeUrlReason(url) ?? (url.search || url.hash ? "Remove everything after the ? or # in the address." : null);
  return reason ? { ok: false, message: reason } : { ok: true, url };
}
