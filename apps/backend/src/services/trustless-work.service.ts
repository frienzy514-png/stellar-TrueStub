import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from "axios";
import { AppError } from "../errors/app-error";

/**
 * Error thrown when an outbound Trustless Work API request exceeds its
 * configured timeout budget. This is a controlled, internal error that is
 * mapped to a safe API response by the service layer.
 */
export class TrustlessWorkTimeoutError extends Error {
  public readonly code = "TRUSTLESS_WORK_TIMEOUT";
  public readonly statusCode = 504;
  public readonly isTimeout = true;

  constructor(message = "Trustless Work request timed out") {
    super(message);
    this.name = "TrustlessWorkTimeoutError";
    Object.setPrototypeOf(this, TrustlessWorkTimeoutError.prototype);
  }
}

export interface TrustlessWorkServiceConfig {
  baseUrl?: string;
  apiKey?: string;
  /** Default timeout (ms) applied to every outbound request. */
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = "https://api.trustlesswork.com";
const DEFAULT_TIMEOUT_MS = 10_000;

function isTimeoutError(error: unknown): boolean {
  if (error instanceof TrustlessWorkTimeoutError) {
    return true;
  }

  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError;
    return (
      axiosError.code === "ECONNABORTED" ||
      axiosError.code === "ETIMEDOUT" ||
      axiosError.code === "ERR_CANCELED" ||
      /timeout/i.test(axiosError.message ?? "")
    );
  }

  return false;
}

/**
 * Maps any error raised while calling Trustless Work into a controlled
 * `AppError` with a safe status code, code, and message suitable for API
 * responses. Timeout errors map to 504; all other upstream failures map to
 * 503 so internal details are never leaked to clients.
 */
export function mapTrustlessWorkError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (isTimeoutError(error)) {
    return new AppError({
      statusCode: 504,
      code: "TRUSTLESS_WORK_TIMEOUT",
      message: "The Trustless Work service did not respond in time. Please try again later.",
    });
  }

  return new AppError({
    statusCode: 503,
    code: "TRUSTLESS_WORK_UNAVAILABLE",
    message: "The Trustless Work service is currently unavailable. Please try again later.",
  });
}

export class TrustlessWorkService {
  private readonly client: AxiosInstance;
  private readonly timeoutMs: number;

  constructor(config: TrustlessWorkServiceConfig = {}) {
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    this.client = axios.create({
      baseURL: config.baseUrl ?? DEFAULT_BASE_URL,
      timeout: this.timeoutMs,
      headers: {
        "Content-Type": "application/json",
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
    });
  }

  /**
   * Executes an outbound request with a bounded timeout and maps any failure
   * into a controlled `AppError`.
   */
  private async request<T>(config: AxiosRequestConfig): Promise<T> {
    try {
      const response = await this.client.request<T>({
        ...config,
        timeout: config.timeout ?? this.timeoutMs,
      });
      return response.data;
    } catch (error) {
      throw mapTrustlessWorkError(error);
    }
  }

  async getEscrow(contractId: string): Promise<unknown> {
    return this.request({
      method: "GET",
      url: `/escrow/${encodeURIComponent(contractId)}`,
    });
  }

  async createEscrow(payload: Record<string, unknown>): Promise<unknown> {
    return this.request({
      method: "POST",
      url: "/escrow",
      data: payload,
    });
  }

  async updateEscrow(
    contractId: string,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request({
      method: "PUT",
      url: `/escrow/${encodeURIComponent(contractId)}`,
      data: payload,
    });
  }

  async releaseFunds(
    contractId: string,
    payload: Record<string, unknown> = {},
  ): Promise<unknown> {
    return this.request({
      method: "POST",
      url: `/escrow/${encodeURIComponent(contractId)}/release`,
      data: payload,
    });
  }

  async getBalance(address: string): Promise<unknown> {
    return this.request({
      method: "GET",
      url: `/balance/${encodeURIComponent(address)}`,
    });
  }
}

export default TrustlessWorkService;