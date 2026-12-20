/**
 * Retry-After handling for 429 responses — Issue #757
 * (see docs/FRONTEND_RETRY_AFTER_HANDLING.md).
 */
import {
  getRetryAfterMs,
  getRetryAfterSeconds,
  isTransientError,
  retryWithBackoff,
} from "./retry";

const rateLimited = (headers: unknown) => ({
  response: { status: 429, headers },
});

describe("isTransientError", () => {
  it("treats 429/503/504 as transient and 400/401/403 as definitive", () => {
    expect(isTransientError({ response: { status: 429 } })).toBe(true);
    expect(isTransientError({ response: { status: 503 } })).toBe(true);
    expect(isTransientError({ response: { status: 504 } })).toBe(true);
    expect(isTransientError({ response: { status: 400 } })).toBe(false);
    expect(isTransientError({ response: { status: 401 } })).toBe(false);
    expect(isTransientError({ response: { status: 403 } })).toBe(false);
    expect(isTransientError(null)).toBe(false);
  });
});

describe("getRetryAfterMs", () => {
  it("parses delta-seconds from axios-style lower-cased headers", () => {
    expect(getRetryAfterMs(rateLimited({ "retry-after": "5" }))).toBe(5000);
  });

  it("parses delta-seconds from fetch Headers", () => {
    const headers = new Headers({ "Retry-After": "2" });
    expect(getRetryAfterMs(rateLimited(headers))).toBe(2000);
  });

  it("parses HTTP-dates relative to `now`", () => {
    const now = Date.UTC(2026, 9, 21, 7, 0, 0);
    const date = new Date(now + 3000).toUTCString();
    expect(getRetryAfterMs(rateLimited({ "retry-after": date }), now)).toBe(3000);
  });

  it("returns 0 for HTTP-dates already in the past", () => {
    const past = new Date(Date.now() - 60_000).toUTCString();
    expect(getRetryAfterMs(rateLimited({ "retry-after": past }))).toBe(0);
  });

  it("returns undefined for missing, garbage, or unparsable values", () => {
    expect(getRetryAfterMs(rateLimited({}))).toBeUndefined();
    expect(getRetryAfterMs(rateLimited({ "retry-after": "soon" }))).toBeUndefined();
    expect(getRetryAfterMs(rateLimited({ "retry-after": "-5" }))).toBeUndefined();
    expect(getRetryAfterMs(new Error("no headers"))).toBeUndefined();
    expect(getRetryAfterMs(null)).toBeUndefined();
  });

  it("getRetryAfterSeconds rounds up to at least one second", () => {
    expect(getRetryAfterSeconds(rateLimited({ "retry-after": "1" }))).toBe(1);
    expect(getRetryAfterSeconds(rateLimited({ "retry-after": "90" }))).toBe(90);
    expect(getRetryAfterSeconds(rateLimited({}))).toBeUndefined();
  });
});

describe("retryWithBackoff Retry-After handling", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("waits the full Retry-After window before retrying", async () => {
    const err = rateLimited({ "retry-after": "5" });
    const fn = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce("ok");

    const promise = retryWithBackoff(fn, { maxAttempts: 2 });

    await jest.advanceTimersByTimeAsync(4999);
    expect(fn).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("never waits less than the exponential back-off", async () => {
    const err = rateLimited({ "retry-after": "0" });
    const fn = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce("ok");

    const promise = retryWithBackoff(fn, { maxAttempts: 2, baseDelayMs: 1000 });

    await jest.advanceTimersByTimeAsync(999);
    expect(fn).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe("ok");
  });

  it("keeps the existing back-off when no Retry-After header is present", async () => {
    const fn = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValueOnce("ok");

    const promise = retryWithBackoff(fn, { maxAttempts: 2, baseDelayMs: 1000 });

    await jest.advanceTimersByTimeAsync(999);
    expect(fn).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe("ok");
  });

  it("reports the honoured delay to onRetry", async () => {
    const err = rateLimited({ "retry-after": "5" });
    const fn = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce("ok");
    const onRetry = jest.fn();

    const promise = retryWithBackoff(fn, { maxAttempts: 2, onRetry });
    await jest.advanceTimersByTimeAsync(5000);
    await promise;

    expect(onRetry).toHaveBeenCalledWith(1, err, 5000);
  });

  it("aborts instead of retrying when Retry-After exceeds maxRetryAfterMs", async () => {
    const err = rateLimited({ "retry-after": "3600" });
    const fn = jest.fn<() => Promise<string>>().mockRejectedValue(err);

    await expect(
      retryWithBackoff(fn, { maxAttempts: 3, maxRetryAfterMs: 60_000 }),
    ).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
