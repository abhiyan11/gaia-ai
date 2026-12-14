import "server-only";

import { connection } from "next/server";

import { providersByPriority, type ProviderInfo } from "./providers";

/**
 * Server-only helper. "server-only" makes the build fail if a browser
 * component ever imports this file, so API keys cannot leak to the client.
 *
 * It reports only whether a key is present, never the key itself.
 * A present key is not proof the key works: Phase 3 adds a real
 * connection test that calls the provider.
 */
export interface ProviderStatus extends ProviderInfo {
  hasKey: boolean;
}

export async function getProviderStatuses(): Promise<ProviderStatus[]> {
  // Read environment variables at request time, not at build time,
  // so adding a key in your hosting dashboard shows up without a rebuild.
  await connection();

  return providersByPriority().map((provider) => ({
    ...provider,
    hasKey: Boolean(process.env[provider.envVar]?.trim()),
  }));
}
