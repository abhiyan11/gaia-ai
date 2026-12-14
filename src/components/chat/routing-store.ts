"use client";

import { useCallback, useSyncExternalStore } from "react";

import type { RoutingChoice } from "@/lib/ai/models";
import { PROVIDERS, type ProviderId } from "@/lib/ai/providers";

/**
 * Remembers the model selector's choice in this browser (localStorage), so
 * the dashboard, new chats and old chats all use the same choice.
 * Also carries a message typed on the dashboard over to the new chat page
 * (sessionStorage, never the URL, so the text stays out of browser history).
 */

const ROUTING_KEY = "gaia:routing";
const PENDING_KEY = "gaia:pending-message";
const EVENT = "gaia:routing-change";

function parseRouting(raw: string | null): RoutingChoice {
  if (!raw) return { mode: "auto" };
  try {
    const value = JSON.parse(raw) as Partial<RoutingChoice> & { providerId?: string; modelId?: string };
    if (
      value.mode === "manual" &&
      PROVIDERS.some((p) => p.id === value.providerId) &&
      typeof value.modelId === "string" &&
      value.modelId
    ) {
      return { mode: "manual", providerId: value.providerId as ProviderId, modelId: value.modelId };
    }
  } catch {
    // Fall through to Auto.
  }
  return { mode: "auto" };
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(ROUTING_KEY);
  } catch {
    return null;
  }
}

export function useRoutingChoice(): [RoutingChoice, (choice: RoutingChoice) => void] {
  // The server has no localStorage: it renders "Auto", the browser then corrects it.
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const choice = parseRouting(raw);
  const setChoice = useCallback((next: RoutingChoice) => {
    try {
      window.localStorage.setItem(ROUTING_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice lasts until the page closes.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [choice, setChoice];
}

export function savePendingMessage(text: string) {
  try {
    window.sessionStorage.setItem(PENDING_KEY, text);
  } catch {
    // Without sessionStorage the dashboard message can't be carried over.
  }
}

/** Read and forget the message typed on the dashboard. */
export function takePendingMessage(): string | null {
  try {
    const text = window.sessionStorage.getItem(PENDING_KEY);
    window.sessionStorage.removeItem(PENDING_KEY);
    return text;
  } catch {
    return null;
  }
}
