import "server-only";

import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

import { isBlockedAddress, unsafeUrlReason } from "./url-guard";

/**
 * A fetch() for custom APIs that cannot be tricked into calling private
 * addresses:
 * 1. the name is resolved here, and every answer is checked;
 * 2. the connection is made to the checked address (so a second DNS lookup
 *    that answers differently, "DNS rebinding", changes nothing);
 * 3. the certificate is still checked against the host name;
 * 4. redirects are not followed, the response size is capped, and there is a timeout.
 */

export class UnsafeAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeAddressError";
  }
}

/** Resolves a host and refuses if any address it returns is private. */
export async function resolveSafeAddress(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
  const answers = await lookup(hostname.replace(/^\[(.*)\]$/, "$1"), { all: true, verbatim: true });
  if (answers.length === 0) throw new UnsafeAddressError("The host name did not resolve to an address.");
  const bad = answers.find((a) => isBlockedAddress(a.address));
  if (bad) throw new UnsafeAddressError("The host name points inside a private network. Gaia won't call it.");
  // Prefer IPv4: some hosts have no IPv6 route out.
  const pick = answers.find((a) => a.family === 4) ?? answers[0];
  return { address: pick.address, family: pick.family === 6 ? 6 : 4 };
}

export function createSafeFetch(options: { maxResponseBytes: number; timeoutMs?: number }): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const reason = unsafeUrlReason(url);
    if (reason) throw new UnsafeAddressError(reason);
    if (init?.signal?.aborted) throw new Error("The request was stopped.");

    const { address, family } = await resolveSafeAddress(url.hostname);

    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = init?.body == null ? undefined : Buffer.from(await new Response(init.body).arrayBuffer());

    return new Promise<Response>((resolve, reject) => {
      const req = httpsRequest(
        {
          host: url.hostname,
          agent: false, // a fresh connection each time, never a pooled one
          ...(isIP(url.hostname.replace(/[[\]]/g, "")) ? {} : { servername: url.hostname }), // certificate check uses the name
          port: 443,
          path: url.pathname + url.search,
          method: init?.method ?? "GET",
          headers,
          signal: init?.signal ?? undefined,
          timeout: options.timeoutMs ?? 60_000,
          // Connect to the address we checked, whatever DNS says now.
          lookup: ((_host: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) =>
            opts?.all ? cb(null, [{ address, family }]) : cb(null, address, family)) as never,
        },
        (res) => {
          const status = res.statusCode && res.statusCode >= 200 && res.statusCode <= 599 ? res.statusCode : 502;
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value == null) continue;
            for (const item of Array.isArray(value) ? value : [value]) responseHeaders.append(key, item);
          }
          if (status === 204 || status === 205 || status === 304) {
            res.resume();
            resolve(new Response(null, { status, headers: responseHeaders }));
            return;
          }
          let total = 0;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              res.on("data", (chunk: Buffer) => {
                if (req.destroyed) return;
                total += chunk.length;
                if (total > options.maxResponseBytes) {
                  controller.error(new Error("The provider sent more data than Gaia allows."));
                  req.destroy();
                  return;
                }
                controller.enqueue(new Uint8Array(chunk));
              });
              res.on("end", () => {
                try {
                  controller.close();
                } catch {
                  // already cancelled or failed
                }
              });
              res.on("error", (error) => controller.error(error));
            },
            cancel() {
              req.destroy();
            },
          });
          resolve(new Response(stream, { status, headers: responseHeaders }));
        },
      );
      req.on("timeout", () => req.destroy(new Error("The provider took too long to answer.")));
      req.on("error", reject);
      req.end(body);
    });
  };
}
