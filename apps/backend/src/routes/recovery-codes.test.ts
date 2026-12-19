import { Request, Response } from 'express';

jest.mock('../services/firebase', () => ({
  firebaseAuth: {
    verifyIdToken: jest.fn(),
  },
}));

jest.mock('../services/hasura', () => ({
  hasuraRequest: jest.fn(),
}));

import { firebaseAuth } from '../services/firebase';
import { hasuraRequest } from '../services/hasura';
import recoveryCodesRouter from './recovery-codes';

const mockedVerifyIdToken = firebaseAuth.verifyIdToken as jest.Mock;
const mockedHasuraRequest = hasuraRequest as jest.Mock;

// Clearly fake placeholder codes used only in test fixtures.
const FAKE_CODES = Array.from(
  { length: 10 },
  (_, i) => `FAKE-CODE-${String(i + 1).padStart(2, '0')}`,
);

function getHandler(method: 'get' | 'post', path: string) {
  const stack = (recoveryCodesRouter as any).stack as Array<{
    route?: {
      path: string;
      methods: Record<string, boolean>;
      stack: Array<{ handle: (req: Request, res: Response) => unknown }>;
    };
  }>;

  const layer = stack.find(
    (l) => l.route && l.route.path === path && l.route.methods[method],
  );

  if (!layer || !layer.route) {
    throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  }

  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function createMockRes() {
  const res: Partial<Response> & { statusCode?: number; body?: unknown } = {};
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res as Response;
  }) as unknown as Response['status'];
  res.json = jest.fn((body: unknown) => {
    res.body = body;
    return res as Response;
  }) as unknown as Response['json'];
  return res as Response & { statusCode?: number; body?: unknown };
}

function createMockReq(overrides: Partial<Request> = {}) {
  return {
    headers: {},
    body: {},
    params: {},
    ...overrides,
  } as unknown as Request;
}

describe('recovery-codes routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /recovery-codes (generate)', () => {
    it('returns 401 when unauthenticated', async () => {
      const handler = getHandler('post', '/');
      const req = createMockReq({ headers: {} });
      const res = createMockRes();

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(mockedHasuraRequest).not.toHaveBeenCalled();
    });

    it('returns 201 with 10 codes and stores hashes', async () => {
      mockedVerifyIdToken.mockResolvedValue({ uid: 'test-user-uid' });
      mockedHasuraRequest.mockResolvedValue({
        delete_recovery_codes: { affected_rows: 0 },
        insert_recovery_codes: { affected_rows: 10 },
      });

      const handler = getHandler('post', '/');
      const req = createMockReq({
        headers: { authorization: 'Bearer fake-token' },
      });
      const res = createMockRes();

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      const body = res.body as { codes: string[] };
      expect(Array.isArray(body.codes)).toBe(true);
      expect(body.codes).toHaveLength(10);

      expect(mockedHasuraRequest).toHaveBeenCalled();
      const callArg = mockedHasuraRequest.mock.calls[0][0];
      expect(callArg).toBeDefined();
      // Ensure hashes (not raw codes) are stored.
      const serialized = JSON.stringify(callArg);
      for (const code of body.codes) {
        expect(serialized).not.toContain(code);
      }
    });
  });

  describe('POST /recovery-codes/redeem (redeem)', () => {
    it('returns 200 on successful redemption and removes authenticator', async () => {
      mockedVerifyIdToken.mockResolvedValue({ uid: 'test-user-uid' });
      mockedHasuraRequest
        .mockResolvedValueOnce({
          recovery_codes: [{ id: 'fake-code-id', used_at: null }],
        })
        .mockResolvedValueOnce({
          update_recovery_codes: { affected_rows: 1 },
        })
        .mockResolvedValueOnce({
          delete_authenticators: { affected_rows: 1 },
        });

      const handler = getHandler('post', '/redeem');
      const req = createMockReq({
        headers: { authorization: 'Bearer fake-token' },
        body: { code: FAKE_CODES[0] },
      });
      const res = createMockRes();

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.body).toEqual(
        expect.objectContaining({ success: true }),
      );
      expect(mockedHasuraRequest).toHaveBeenCalledTimes(3);
    });

    it('returns 400 for an invalid or already-used code', async () => {
      mockedVerifyIdToken.mockResolvedValue({ uid: 'test-user-uid' });
      mockedHasuraRequest.mockResolvedValueOnce({ recovery_codes: [] });

      const handler = getHandler('post', '/redeem');
      const req = createMockReq({
        headers: { authorization: 'Bearer fake-token' },
        body: { code: FAKE_CODES[1] },
      });
      const res = createMockRes();

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.body).toEqual(
        expect.objectContaining({ error: 'Invalid recovery code' }),
      );
    });
  });
});