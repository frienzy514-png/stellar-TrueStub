import { z } from 'zod';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP: Record<string, number> = {};
for (let i = 0; i < BASE32_ALPHABET.length; i++) {
  BASE32_LOOKUP[BASE32_ALPHABET[i]] = i;
}

const STRKEY_LENGTH = 56;
const VERSION_BYTE_ACCOUNT = 6 << 3; // 'G'
const VERSION_BYTE_CONTRACT = 2 << 3; // 'C'

/**
 * Decode a base32 (RFC 4648, no padding) string into bytes.
 * Returns null if the input contains characters outside the base32 alphabet.
 */
function base32Decode(input: string): Buffer | null {
  if (input.length === 0) return null;

  const bytes: number[] = [];
  let buffer = 0;
  let bitsLeft = 0;

  for (const char of input) {
    const value = BASE32_LOOKUP[char];
    if (value === undefined) return null;

    buffer = (buffer << 5) | value;
    bitsLeft += 5;

    if (bitsLeft >= 8) {
      bitsLeft -= 8;
      bytes.push((buffer >> bitsLeft) & 0xff);
    }
  }

  // Remaining bits must be zero padding.
  if (bitsLeft > 0 && (buffer & ((1 << bitsLeft) - 1)) !== 0) {
    return null;
  }

  return Buffer.from(bytes);
}

/**
 * Compute CRC16-XModM checksum (as used by Stellar StrKey).
 */
function crc16Xmodem(data: Buffer): number {
  let crc = 0x0000;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc & 0xffff;
}

/**
 * Validate a StrKey-encoded Stellar address with the expected version byte.
 */
function isValidStrKey(address: unknown, expectedVersionByte: number): boolean {
  if (typeof address !== 'string') return false;
  if (address.length !== STRKEY_LENGTH) return false;

  const decoded = base32Decode(address);
  if (!decoded) return false;

  // 1 version byte + 32 payload bytes + 2 checksum bytes = 35 bytes
  if (decoded.length !== 35) return false;

  if (decoded[0] !== expectedVersionByte) return false;

  const payload = decoded.subarray(0, 33);
  const checksum = decoded.readUInt16BE(33);
  const expectedChecksum = crc16Xmodem(payload);

  return checksum === expectedChecksum;
}

/**
 * Returns true if the value is a valid Stellar account address (G...).
 */
export function isValidStellarAccountAddress(address: unknown): address is string {
  return isValidStrKey(address, VERSION_BYTE_ACCOUNT);
}

/**
 * Returns true if the value is a valid Stellar contract address (C...).
 */
export function isValidStellarContractAddress(address: unknown): address is string {
  return isValidStrKey(address, VERSION_BYTE_CONTRACT);
}

/**
 * Returns true if the value is a valid Stellar account or contract address.
 */
export function isValidStellarAddress(address: unknown): address is string {
  return isValidStellarAccountAddress(address) || isValidStellarContractAddress(address);
}

export type StellarAddressKind = 'account' | 'contract' | 'any';

export interface StellarAddressSchemaOptions {
  /** Which kind of address to accept. Defaults to 'any'. */
  kind?: StellarAddressKind;
  /** Custom error message for invalid addresses. */
  message?: string;
}

const DEFAULT_MESSAGES: Record<StellarAddressKind, string> = {
  account: 'Invalid Stellar account address: expected a 56-character G... address with a valid checksum',
  contract: 'Invalid Stellar contract address: expected a 56-character C... address with a valid checksum',
  any: 'Invalid Stellar address: expected a 56-character G... account or C... contract address with a valid checksum',
};

/**
 * Create a Zod schema that validates a Stellar address.
 */
export function stellarAddressSchema(options: StellarAddressSchemaOptions = {}) {
  const { kind = 'any', message } = options;

  const validator =
    kind === 'account'
      ? isValidStellarAccountAddress
      : kind === 'contract'
        ? isValidStellarContractAddress
        : isValidStellarAddress;

  return z.string({ message: message ?? DEFAULT_MESSAGES[kind] }).refine(validator, {
    message: message ?? DEFAULT_MESSAGES[kind],
  });
}

export const stellarAccountAddressSchema = (message?: string) =>
  stellarAddressSchema({ kind: 'account', message });

export const stellarContractAddressSchema = (message?: string) =>
  stellarAddressSchema({ kind: 'contract', message });

export const stellarAnyAddressSchema = (message?: string) =>
  stellarAddressSchema({ kind: 'any', message });