import request from 'supertest';
import express from 'express';

// ── Module mocks (must be declared before imports) ─────────────────────────

jest.mock('../lib/firebase-admin', () => ({
  firebaseAuth: {
    verifyIdToken: jest.fn(),
  },
}));

jest.mock('../openapi/registry', () => ({
  registerRoute: jest.fn(),
}));

jest.mock('../services/listing-fraud.service', () => ({
  assessListingRisk: jest.fn(),
}));

jest.mock('../services/listing-alert.service', () => ({
  listingAlertService: {
    notifyNewListing: jest.fn(),
    notifySavedSearchMatches: jest.fn(),
    notifyListingUpdate: jest.fn(),
  },
}));

jest.mock('../services/hasura.service', () => ({
  HasuraService: { deleteTicketListing: jest.fn() },
}));

jest.mock('../services/listing-deletion.service', () => ({
  cleanupListingDependentDocuments: jest.fn(),
}));

jest.mock('../services/listings.service', () => ({
  listListings: jest.fn(),
  createListing: jest.fn(),
  updateListing: jest.fn(),
}));

import { firebaseAuth } from '../lib/firebase-admin';
import { HasuraService } from '../services/hasura.service';
import { cleanupListingDependentDocuments } from '../services/listing-deletion.service';
import { listListings, createListing, updateListing } from '../services/listings.service';
import { listingsRouter } from './listings';

const mockedVerify = firebaseAuth.verifyIdToken as jest.Mock;
const mockedDeleteListing = HasuraService.deleteTicketListing as jest.Mock;
const mockedCleanupListing = cleanupListingDependentDocuments as jest.Mock;
const mockedListListings = listListings as jest.Mock;
const mockedCreateListing = createListing as jest.Mock;
const mockedUpdateListing = updateListing as jest.Mock;

// ── App factory ─────────────────────────────────────────────────────────────

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/listings', listingsRouter);
  app.use((
    err: { statusCode?: number; code?: string; message?: string },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    res.status(err.statusCode ?? 500).json({
      error: { code: err.code ?? 'INTERNAL_SERVER_ERROR', message: err.message ?? 'Unexpected error' },
    });
  });
  return app;
}

const VALID_TOKEN = 'Bearer valid-token';
const DECODED = { uid: 'user-123' };

function stubAuth() {
  mockedVerify.mockResolvedValue(DECODED);
}

// ─────────────────────────────────────────────────────────────────────────────
// Authentication guard (issue #369)
// ─────────────────────────────────────────────────────────────────────────────

describe('listings route (HTTP layer) — authentication', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    app = buildApp();
  });

  it('rejects unauthenticated POST / with 401', async () => {
    const res = await request(app)
      .post('/api/listings')
      .send({ id: 'l1', eventName: 'Concert', price: 100 });

    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated PATCH /:id with 401', async () => {
    const res = await request(app)
      .patch('/api/listings/l1')
      .send({ eventName: 'Concert', price: 100 });

    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated DELETE /:id with 401', async () => {
    const res = await request(app).delete('/api/listings/17');

    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated POST /risk-check with 401', async () => {
    const res = await request(app)
      .post('/api/listings/risk-check')
      .send({
        listing: { eventName: 'Concert', sellerId: 's1' },
        existingListings: [],
      });

    expect(res.status).toBe(401);
  });

  it('returns 401 when the Firebase token is invalid', async () => {
    mockedVerify.mockRejectedValue(new Error('invalid token'));

    const res = await request(app)
      .post('/api/listings')
      .set('Authorization', 'Bearer bad-token')
      .send({ id: 'l1', eventName: 'Concert', price: 100 });

    expect(res.status).toBe(401);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Authenticated write paths (sanity check — auth passes through)
// ─────────────────────────────────────────────────────────────────────────────

describe('listings route (HTTP layer) — authenticated', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    stubAuth();
    app = buildApp();
  });

  it('lets an authenticated POST / pass auth and return 400 for invalid payload', async () => {
    const res = await request(app)
      .post('/api/listings')
      .set('Authorization', VALID_TOKEN)
      .send({});

    expect(res.status).toBe(400);
  });

  it('lets an authenticated PATCH /:id pass auth and return 400 for invalid payload', async () => {
    const res = await request(app)
      .patch('/api/listings/l1')
      .set('Authorization', VALID_TOKEN)
      .send({});

    expect(res.status).toBe(400);
  });

  it('deletes an owned listing and cleans listing-linked dependents', async () => {
    mockedDeleteListing.mockResolvedValue(true);
    mockedCleanupListing.mockResolvedValue(undefined);

    const res = await request(app)
      .delete('/api/listings/17')
      .set('Authorization', VALID_TOKEN);

    expect(res.status).toBe(204);
    expect(mockedDeleteListing).toHaveBeenCalledWith(17, 'user-123');
    expect(mockedCleanupListing).toHaveBeenCalledWith('17');
  });

  it('returns 404 and skips cleanup when the listing is missing or not owned', async () => {
    mockedDeleteListing.mockResolvedValue(false);

    const res = await request(app)
      .delete('/api/listings/17')
      .set('Authorization', VALID_TOKEN);

    expect(res.status).toBe(404);
    expect(mockedCleanupListing).not.toHaveBeenCalled();
  });

  it('returns a clear conflict when an escrow or dispute blocks deletion', async () => {
    const error = Object.assign(new Error('This listing cannot be deleted because a dispute references it.'), {
      statusCode: 409,
      code: 'LISTING_DELETE_BLOCKED',
    });
    mockedDeleteListing.mockRejectedValue(error);

    const res = await request(app)
      .delete('/api/listings/17')
      .set('Authorization', VALID_TOKEN);

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'LISTING_DELETE_BLOCKED',
      message: expect.stringContaining('dispute references it'),
    });
    expect(mockedCleanupListing).not.toHaveBeenCalled();
  });

  it('lets an authenticated POST /risk-check pass auth and return 400 for invalid payload', async () => {
    const res = await request(app)
      .post('/api/listings/risk-check')
      .set('Authorization', VALID_TOKEN)
      .send({});

    expect(res.status).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Pagination (issue #769)
// ─────────────────────────────────────────────────────────────────────────────

describe('listings route (HTTP layer) — GET / pagination', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    app = buildApp();
  });

  it('applies default pagination when no params are provided', async () => {
    mockedListListings.mockResolvedValue({
      items: [{ id: 'l1' }, { id: 'l2' }],
      nextCursor: 'cursor-2',
      total: 10,
    });

    const res = await request(app).get('/api/listings');

    expect(res.status).toBe(200);
    expect(mockedListListings).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 20 }),
    );
    expect(res.body).toMatchObject({
      items: [{ id: 'l1' }, { id: 'l2' }],
      pagination: {
        limit: 20,
        nextCursor: 'cursor-2',
        total: 10,
        hasMore: true,
      },
    });
  });

  it('honours an explicit limit and cursor', async () => {
    mockedListListings.mockResolvedValue({
      items: [{ id: 'l3' }],
      nextCursor: null,
      total: 10,
    });

    const res = await request(app).get('/api/listings?limit=5&cursor=cursor-2');

    expect(res.status).toBe(200);
    expect(mockedListListings).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5, cursor: 'cursor-2' }),
    );
    expect(res.body.pagination).toMatchObject({
      limit: 5,
      nextCursor: null,
      hasMore: false,
    });
  });

  it('clamps limit to the maximum allowed value', async () => {
    mockedListListings.mockResolvedValue({ items: [], nextCursor: null, total: 0 });

    const res = await request(app).get('/api/listings?limit=5000');

    expect(res.status).toBe(200);
    expect(mockedListListings).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100 }),
    );
    expect(res.body.pagination.limit).toBe(100);
  });

  it('returns 400 with a structured error for invalid limit', async () => {
    const res = await request(app).get('/api/listings?limit=abc');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(mockedListListings).not.toHaveBeenCalled();
  });

  it('returns 400 with a structured error for a non-positive limit', async () => {
    const res = await request(app).get('/api/listings?limit=0');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(mockedListListings).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Request validation (issue #770)
// ─────────────────────────────────────────────────────────────────────────────

describe('listings route (HTTP layer) — request validation', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    stubAuth();
    app = buildApp();
  });

  it('returns a structured 400 error for an invalid create payload', async () => {
    const res = await request(app)
      .post('/api/listings')
      .set('Authorization', VALID_TOKEN)
      .send({ eventName: '', price: -5 });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(mockedCreateListing).not.toHaveBeenCalled();
  });

  it('returns a structured 400 error for an invalid update payload', async () => {
    const res = await request(app)
      .patch('/api/listings/l1')
      .set('Authorization', VALID_TOKEN)
      .send({ price: 'not-a-number' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(mockedUpdateListing).not.toHaveBeenCalled();
  });

  it('returns a structured 400 error for invalid query params', async () => {
    const res = await request(app).get('/api/listings?limit=not-a-number&cursor=');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });
    expect(mockedListListings).not.toHaveBeenCalled();
  });
});
