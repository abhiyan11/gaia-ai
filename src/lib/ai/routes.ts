import type { ProviderId } from "./providers";

/**
 * Routes are the things Gaia can send a request to:
 * - a built-in provider ("groq", "nvidia", …), or
 * - a custom API the user added ("custom:<uuid>").
 * Browser-safe: only types and small helpers.
 */

export type CustomRouteId = `custom:${string}`;
export type RouteId = ProviderId | CustomRouteId;

/** The shared catalogue row that usage and saved replies point at for every custom API. */
export const CUSTOM_CATALOGUE_ID = "custom";

export function isCustomRoute(id: string): id is CustomRouteId {
  return id.startsWith("custom:");
}

export function customRouteId(apiId: string): CustomRouteId {
  return `custom:${apiId}`;
}

const BUILT_IN: readonly string[] = ["nvidia", "groq", "gemini", "openrouter"] satisfies ProviderId[];

/** Checks a route id that came from outside (browser, request body). */
export function isRouteId(value: unknown): value is RouteId {
  return typeof value === "string" && (BUILT_IN.includes(value) || /^custom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value));
}

/** The custom API's database id, or null for a built-in provider. */
export function customApiIdOf(route: string): string | null {
  return isCustomRoute(route) ? route.slice("custom:".length) : null;
}

/** The value stored in messages.provider_id and model_usage.provider_id. */
export function catalogueIdOf(route: string): string {
  return isCustomRoute(route) ? CUSTOM_CATALOGUE_ID : route;
}

/** A custom API ready to call: decrypted key, server-side only. */
export interface CustomRoute {
  routeId: CustomRouteId;
  apiId: string;
  name: string;
  baseUrl: string;
  modelId: string;
  apiKey: string | null;
  priority: number;
  isEnabled: boolean;
}

/** Everything one request needs to reach a provider. Never sent to the browser. */
export interface LoadedRoutes {
  keys: Record<ProviderId, string | null>;
  customs: CustomRoute[];
}
