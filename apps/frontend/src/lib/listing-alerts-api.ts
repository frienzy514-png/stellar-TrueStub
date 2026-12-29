import { auth } from "@/lib/firebase";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Sign in to sync saved searches with the server.");
  const response = await fetch(`${BACKEND_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || `Saved-search request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface RegisteredSavedSearch {
  id: string;
  eventName: string;
  maxPrice?: number;
  section?: string;
  createdAt?: string;
}

export const registerSavedSearch = (search: {
  eventName: string;
  maxPrice?: number;
  section?: string;
}) => send<RegisteredSavedSearch>("POST", "/api/saved-searches", search);

export const unregisterSavedSearch = (serverId: string) =>
  send<void>("DELETE", `/api/saved-searches/${encodeURIComponent(serverId)}`);

export const registerWatch = (listing: { listingId: string; eventName: string; price: number }) =>
  send("POST", "/api/watchlist", listing);
export const unregisterWatch = (listingId: string) =>
  send<void>("DELETE", `/api/watchlist/${encodeURIComponent(listingId)}`);
/** A listing the signed-in user is watching (GET /api/watchlist). */
export interface SavedListing {
  id: string;
  /** Price when it was saved, if the backend recorded one. */
  price?: number;
}

/**
 * The signed-in user's saved listings from the backend watchlist, or null
 * when signed out or the backend can't be reached (callers keep local state).
 */
export async function fetchSavedListings(): Promise<SavedListing[] | null> {
  try {
    const watches = await send<Array<{ listingId: string; price?: number }>>("GET", "/api/watchlist");
    return watches.map((watch) => ({ id: watch.listingId, price: watch.price }));
  } catch {
    return null;
  }
}

export const notifyListingCreated = (listing: { id: string; eventName: string; price: number; status?: string }) =>
  send("POST", "/api/listings", listing);

export interface SavedSearchDraft {
  eventName: string;
  maxPrice?: number;
  section?: string;
}

/**
 * Applies the desired alert state to local state immediately and returns a
 * rollback function that restores the previous state.
 */
export function applyOptimisticAlertToggle<T>(
  setState: (updater: (prev: T) => T) => void,
  apply: (prev: T) => T,
): () => void {
  let previous: T | undefined;
  let captured = false;
  setState((prev) => {
    if (!captured) {
      previous = prev;
      captured = true;
    }
    return apply(prev);
  });
  return () => {
    if (captured) {
      const snapshot = previous as T;
      setState(() => snapshot);
    }
  };
}

/**
 * Optimistically saves a listing alert, awaiting the server call and rolling
 * back local state with a user-facing error if the request fails.
 */
export async function toggleSavedSearchOptimistic<T>(
  search: SavedSearchDraft,
  serverId: string | undefined,
  setState: (updater: (prev: T) => T) => void,
  apply: (prev: T) => T,
): Promise<RegisteredSavedSearch | void> {
  const rollback = applyOptimisticAlertToggle(setState, apply);
  try {
    if (serverId) {
      return await unregisterSavedSearch(serverId);
    }
    return await registerSavedSearch(search);
  } catch (err) {
    rollback();
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Could not update your listing alert. Please try again.";
    throw new Error(message);
  }
}
