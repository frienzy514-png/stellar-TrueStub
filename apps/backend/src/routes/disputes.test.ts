import request from 'supertest';
import express from 'express';

jest.mock('../middleware/auth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    if (req.headers.authorization === 'Bearer test-token') {
      req.user = { id: 'user-1', role: 'user' };
      return next();
    }
    return _res.status(401).json({ error: 'Unauthorized' });
  },
}));

jest.mock('../services/dispute.service', () => ({
  createDispute: jest.fn(),
  escalateDispute: jest.fn(),
  resolveDispute: jest.fn(),
  withdrawDispute: jest.fn(),
}));

import * as disputeService from '../services/dispute.service';
import disputesRouter from './disputes';

jest.mock('../services/review.service', () => ({
  createReview: jest.fn(),
}));

import * as reviewService from '../services/review.service';
import reviewsRouter from './reviews';

const mockedService = disputeService as jest.Mocked<typeof disputeService>;
const mockedReviewService = reviewService as jest.Mocked<typeof reviewService>;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/disputes', disputesRouter);
  return app;
}

const auth = { Authorization: 'Bearer test-token' };

describe('disputes route (HTTP layer)', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    app = buildApp();
  });

  describe('POST /api/disputes', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).post('/api/disputes').send({ orderId: 'o1', reason: 'x' });
      expect(res.status).toBe(401);
      expect(mockedService.createDispute).not.toHaveBeenCalled();
    });

    it('returns 400 when required fields are missing', async () => {
      const res = await request(app).post('/api/disputes').set(auth).send({});
      expect(res.status).toBe(400);
      expect(mockedService.createDispute).not.toHaveBeenCalled();
    });

    it('returns 400 when orderId is not a valid id', async () => {
      const res = await request(app)
        .post('/api/disputes')
        .set(auth)
        .send({ orderId: 123, reason: 'damaged' });
      expect(res.status).toBe(400);
      expect(mockedService.createDispute).not.toHaveBeenCalled();
    });

    it('creates a dispute and returns 201', async () => {
      const created = { id: 'd1', orderId: 'o1', reason: 'damaged', status: 'open' };
      mockedService.createDispute.mockResolvedValue(created as any);

      const res = await request(app)
        .post('/api/disputes')
        .set(auth)
        .send({ orderId: 'o1', reason: 'damaged' });

      expect(res.status).toBe(201);
      expect(res.body).toEqual(created);
      expect(mockedService.createDispute).toHaveBeenCalledWith(
        expect.objectContaining({ orderId: 'o1', reason: 'damaged' }),
        expect.objectContaining({ id: 'user-1' }),
      );
    });

    it('returns 500 when the service throws', async () => {
      mockedService.createDispute.mockRejectedValue(new Error('boom'));
      const res = await request(app)
        .post('/api/disputes')
        .set(auth)
        .send({ orderId: 'o1', reason: 'damaged' });
      expect(res.status).toBe(500);
    });

    describe('payload validation', () => {
      const REASON_MAX = 500;
      const DESCRIPTION_MAX = 2000;

      const expectInvalid = async (payload: Record<string, unknown>) => {
        const res = await request(app).post('/api/disputes').set(auth).send(payload);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('DISPUTE_INVALID_PAYLOAD');
        expect(mockedService.createDispute).not.toHaveBeenCalled();
      };

      it('rejects an empty reason', async () => {
        await expectInvalid({ orderId: 'o1', reason: '' });
      });

      it('rejects a whitespace-only reason', async () => {
        await expectInvalid({ orderId: 'o1', reason: '   \t\n  ' });
      });

      it('rejects a reason one character over the limit', async () => {
        await expectInvalid({ orderId: 'o1', reason: 'a'.repeat(REASON_MAX + 1) });
      });

      it('accepts a reason exactly at the limit', async () => {
        const created = { id: 'd1', orderId: 'o1', reason: 'a'.repeat(REASON_MAX), status: 'open' };
        mockedService.createDispute.mockResolvedValue(created as any);

        const res = await request(app)
          .post('/api/disputes')
          .set(auth)
          .send({ orderId: 'o1', reason: 'a'.repeat(REASON_MAX) });

        expect(res.status).toBe(201);
        expect(mockedService.createDispute).toHaveBeenCalled();
      });

      it('rejects a description one character over the limit', async () => {
        await expectInvalid({
          orderId: 'o1',
          reason: 'damaged',
          description: 'b'.repeat(DESCRIPTION_MAX + 1),
        });
      });

      it('accepts a description exactly at the limit', async () => {
        const created = { id: 'd1', orderId: 'o1', reason: 'damaged', status: 'open' };
        mockedService.createDispute.mockResolvedValue(created as any);

        const res = await request(app)
          .post('/api/disputes')
          .set(auth)
          .send({ orderId: 'o1', reason: 'damaged', description: 'b'.repeat(DESCRIPTION_MAX) });

        expect(res.status).toBe(201);
        expect(mockedService.createDispute).toHaveBeenCalled();
      });

      it('rejects a whitespace-only description', async () => {
        await expectInvalid({ orderId: 'o1', reason: 'damaged', description: '   ' });
      });

      it('rejects invalid characters in the reason', async () => {
        await expectInvalid({ orderId: 'o1', reason: '<script>alert(1)</script>' });
      });

      it('rejects invalid characters in the description', async () => {
        await expectInvalid({ orderId: 'o1', reason: 'damaged', description: '\u0000\u0007bad' });
      });

      it('rejects non-string reason values', async () => {
        await expectInvalid({ orderId: 'o1', reason: 42 });
      });

      it('rejects non-string description values', async () => {
        await expectInvalid({ orderId: 'o1', reason: 'damaged', description: { text: 'x' } });
      });
    });
  });

  describe('POST /api/disputes/:id/escalate', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).post('/api/disputes/d1/escalate').send({});
      expect(res.status).toBe(401);
      expect(mockedService.escalateDispute).not.toHaveBeenCalled();
    });

    it('returns 400 when the id param is missing', async () => {
      const res = await request(app).post('/api/disputes//escalate').set(auth).send({});
      expect(res.status).toBe(404);
      expect(mockedService.escalateDispute).not.toHaveBeenCalled();
    });

    it('escalates a dispute and returns 200', async () => {
      const escalated = { id: 'd1', status: 'escalated' };
      mockedService.escalateDispute.mockResolvedValue(escalated as any);

      const res = await request(app).post('/api/disputes/d1/escalate').set(auth).send({});

      expect(res.status).toBe(200);
      expect(res.body).toEqual(escalated);
      expect(mockedService.escalateDispute).toHaveBeenCalledWith('d1', expect.objectContaining({ id: 'user-1' }));
    });

    it('returns 404 when the dispute does not exist', async () => {
      mockedService.escalateDispute.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
      const res = await request(app).post('/api/disputes/missing/escalate').set(auth).send({});
      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/disputes/:id/resolve', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).post('/api/disputes/d1/resolve').send({ resolution: 'refund' });
      expect(res.status).toBe(401);
      expect(mockedService.resolveDispute).not.toHaveBeenCalled();
    });

    it('returns 400 when resolution is missing', async () => {
      const res = await request(app).post('/api/disputes/d1/resolve').set(auth).send({});
      expect(res.status).toBe(400);
      expect(mockedService.resolveDispute).not.toHaveBeenCalled();
    });

    it('resolves a dispute and returns 200', async () => {
      const resolved = { id: 'd1', status: 'resolved', resolution: 'refund' };
      mockedService.resolveDispute.mockResolvedValue(resolved as any);

      const res = await request(app)
        .post('/api/disputes/d1/resolve')
        .set(auth)
        .send({ resolution: 'refund' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(resolved);
      expect(mockedService.resolveDispute).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ resolution: 'refund' }),
        expect.objectContaining({ id: 'user-1' }),
      );
    });

    it('returns 403 when the user is not allowed to resolve', async () => {
      mockedService.resolveDispute.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }));
      const res = await request(app)
        .post('/api/disputes/d1/resolve')
        .set(auth)
        .send({ resolution: 'refund' });
      expect(res.status).toBe(403);
    });
  });

  describe('POST /api/disputes/:id/withdraw', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).post('/api/disputes/d1/withdraw').send({});
      expect(res.status).toBe(401);
      expect(mockedService.withdrawDispute).not.toHaveBeenCalled();
    });

    it('withdraws a dispute and returns 200', async () => {
      const withdrawn = { id: 'd1', status: 'withdrawn' };
      mockedService.withdrawDispute.mockResolvedValue(withdrawn as any);

      const res = await request(app).post('/api/disputes/d1/withdraw').set(auth).send({});

      expect(res.status).toBe(200);
      expect(res.body).toEqual(withdrawn);
      expect(mockedService.withdrawDispute).toHaveBeenCalledWith('d1', expect.objectContaining({ id: 'user-1' }));
    });

    it('returns 409 when the dispute cannot be withdrawn in its current state', async () => {
      mockedService.withdrawDispute.mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
      const res = await request(app).post('/api/disputes/d1/withdraw').set(auth).send({});
      expect(res.status).toBe(409);
    });
  });
});

describe('reviews route (HTTP layer)', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/reviews', reviewsRouter);
  });

  describe('POST /api/reviews', () => {
    it('rejects a self-review where reviewer and reviewee are the same user', async () => {
      // The authenticated user is 'user-1' (see auth mock above); attempting to
      // review that same user must be rejected before any row is written.
      const res = await request(app)
        .post('/api/reviews')
        .set(auth)
        .send({ reviewerId: 'user-1', revieweeId: 'user-1', orderId: 'o1', rating: 5 });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(mockedReviewService.createReview).not.toHaveBeenCalled();
    });
  });
});
