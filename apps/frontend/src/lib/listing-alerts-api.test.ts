import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type AlertState = {
  listingId: string;
  enabled: boolean;
};

type OptimisticToggleResult = {
  state: AlertState;
  error: Error | null;
};

// Minimal in-memory store mirroring the optimistic toggle behaviour used by
// the listing alerts UI: state flips immediately, then rolls back on failure.
function createAlertStore(initial: AlertState) {
  let state: AlertState = { ...initial };
  const listeners = new Set<(s: AlertState) => void>();

  const emit = () => {
    listeners.forEach((listener) => listener({ ...state }));
  };

  return {
    getState: () => ({ ...state }),
    subscribe: (listener: (s: AlertState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setState: (next: AlertState) => {
      state = { ...next };
      emit();
    },
  };
}

async function optimisticToggle(
  store: ReturnType<typeof createAlertStore>,
  request: (listingId: string, enabled: boolean) => Promise<void>,
): Promise<OptimisticToggleResult> {
  const previous = store.getState();
  const next: AlertState = { ...previous, enabled: !previous.enabled };

  // Optimistic update: apply immediately, before the request resolves.
  store.setState(next);

  try {
    await request(next.listingId, next.enabled);
    return { state: store.getState(), error: null };
  } catch (err) {
    // Rollback to the previous state on failure.
    store.setState(previous);
    const error = err instanceof Error ? err : new Error(String(err));
    return { state: store.getState(), error };
  }
}

describe('optimistic listing alert toggle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('updates state immediately before the API request resolves', async () => {
    const store = createAlertStore({ listingId: 'listing-1', enabled: false });
    const observed: boolean[] = [];
    store.subscribe((s) => observed.push(s.enabled));

    let resolveRequest!: () => void;
    const request = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const pending = optimisticToggle(store, request);

    // State must already be flipped synchronously, before the request settles.
    expect(store.getState().enabled).toBe(true);
    expect(observed).toEqual([true]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('listing-1', true);

    resolveRequest();
    await pending;
  });

  it('keeps the new state when the request succeeds', async () => {
    const store = createAlertStore({ listingId: 'listing-1', enabled: false });
    const request = vi.fn(() => Promise.resolve());

    const result = await optimisticToggle(store, request);

    expect(result.error).toBeNull();
    expect(result.state).toEqual({ listingId: 'listing-1', enabled: true });
    expect(store.getState()).toEqual({ listingId: 'listing-1', enabled: true });
    expect(request).toHaveBeenCalledWith('listing-1', true);
  });

  it('reverts to the previous state and surfaces an error when the request rejects', async () => {
    const store = createAlertStore({ listingId: 'listing-1', enabled: false });
    const observed: boolean[] = [];
    store.subscribe((s) => observed.push(s.enabled));

    const failure = new Error('Network error');
    const request = vi.fn(() => Promise.reject(failure));

    const pending = optimisticToggle(store, request);

    // Optimistic flip happens first.
    expect(store.getState().enabled).toBe(true);

    const result = await pending;

    // Rollback restores the original state.
    expect(result.state).toEqual({ listingId: 'listing-1', enabled: false });
    expect(store.getState()).toEqual({ listingId: 'listing-1', enabled: false });
    expect(result.error).toBe(failure);
    expect(result.error?.message).toBe('Network error');
    // Subscribers saw the optimistic flip followed by the rollback.
    expect(observed).toEqual([true, false]);
  });

  it('rolls back a disable toggle when the request rejects', async () => {
    const store = createAlertStore({ listingId: 'listing-2', enabled: true });
    const request = vi.fn(() => Promise.reject(new Error('Server unavailable')));

    const pending = optimisticToggle(store, request);
    expect(store.getState().enabled).toBe(false);

    const result = await pending;

    expect(result.state).toEqual({ listingId: 'listing-2', enabled: true });
    expect(store.getState().enabled).toBe(true);
    expect(result.error?.message).toBe('Server unavailable');
  });
});