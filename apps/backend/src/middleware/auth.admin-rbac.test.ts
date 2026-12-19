import type { NextFunction, Request, Response } from 'express';

jest.mock('../config/firebase', () => ({
  firebaseAuth: {
    verifyIdToken: jest.fn(),
  },
}));

import { firebaseAuth } from '../config/firebase';
import { requireAdmin } from './auth';

const verifyIdTokenMock = firebaseAuth.verifyIdToken as jest.Mock;

function createRequest(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    ...overrides,
  } as unknown as Request;
}

function createResponse(): Response & {
  status: jest.Mock;
  json: jest.Mock;
} {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  } as unknown as Response & { status: jest.Mock; json: jest.Mock };

  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);

  return res;
}

describe('requireAdmin middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls next for an authenticated admin user', async () => {
    verifyIdTokenMock.mockResolvedValue({
      uid: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
      admin: true,
    });

    const req = createRequest({
      headers: { authorization: 'Bearer valid-admin-token' },
    });
    const res = createResponse();
    const next = jest.fn() as unknown as NextFunction;

    await requireAdmin(req, res, next);

    expect(verifyIdTokenMock).toHaveBeenCalledWith('valid-admin-token');
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('returns 403 with a consistent error body for a non-admin user', async () => {
    verifyIdTokenMock.mockResolvedValue({
      uid: 'user-1',
      email: 'user@example.com',
      role: 'user',
    });

    const req = createRequest({
      headers: { authorization: 'Bearer valid-user-token' },
    });
    const res = createResponse();
    const next = jest.fn() as unknown as NextFunction;

    await requireAdmin(req, res, next);

    expect(verifyIdTokenMock).toHaveBeenCalledWith('valid-user-token');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Forbidden',
      message: 'Admin access required',
    });
  });

  it('returns 401 when no authorization header is provided', async () => {
    const req = createRequest();
    const res = createResponse();
    const next = jest.fn() as unknown as NextFunction;

    await requireAdmin(req, res, next);

    expect(verifyIdTokenMock).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Unauthorized',
      message: 'Authentication required',
    });
  });

  it('returns 401 when the token is invalid', async () => {
    verifyIdTokenMock.mockRejectedValue(new Error('Invalid token'));

    const req = createRequest({
      headers: { authorization: 'Bearer invalid-token' },
    });
    const res = createResponse();
    const next = jest.fn() as unknown as NextFunction;

    await requireAdmin(req, res, next);

    expect(verifyIdTokenMock).toHaveBeenCalledWith('invalid-token');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Unauthorized',
      message: 'Authentication required',
    });
  });
});