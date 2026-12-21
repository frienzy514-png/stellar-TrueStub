import express from 'express';
import request from 'supertest';

jest.mock('../db', () => ({
  __esModule: true,
  default: {
    changelog: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
  },
}));

import db from '../db';
import changelogRouter from './changelog';

const mockedFindMany = db.changelog.findMany as jest.Mock;
const mockedCount = db.changelog.count as jest.Mock;

function createApp() {
  const app = express();
  app.use('/api/changelog', changelogRouter);
  return app;
}

function makeEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    entity: 'user',
    entityId: '42',
    type: 'update',
    action: 'user.updated',
    actorId: '7',
    changes: { name: { from: 'A', to: 'B' } },
    createdAt: new Date('2024-01-15T10:00:00.000Z'),
    ...overrides,
  };
}

describe('GET /api/changelog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('first page retrieval', () => {
    it('returns the documented response shape with default pagination', async () => {
      const entries = [
        makeEntry({ id: 3, createdAt: new Date('2024-01-17T10:00:00.000Z') }),
        makeEntry({ id: 2, createdAt: new Date('2024-01-16T10:00:00.000Z') }),
      ];
      mockedFindMany.mockResolvedValue(entries);
      mockedCount.mockResolvedValue(5);

      const res = await request(createApp()).get('/api/changelog');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        data: [
          expect.objectContaining({
            id: 3,
            entity: 'user',
            entityId: '42',
            type: 'update',
            action: 'user.updated',
            actorId: '7',
            changes: { name: { from: 'A', to: 'B' } },
            createdAt: '2024-01-17T10:00:00.000Z',
          }),
          expect.objectContaining({
            id: 2,
            entity: 'user',
            entityId: '42',
            type: 'update',
            action: 'user.updated',
            actorId: '7',
            changes: { name: { from: 'A', to: 'B' } },
            createdAt: '2024-01-16T10:00:00.000Z',
          }),
        ],
        pagination: {
          limit: 20,
          total: 5,
          hasMore: true,
          nextCursor: expect.any(String),
        },
      });
      expect(mockedFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 21,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('respects a custom limit and reports hasMore=false on the last page', async () => {
      const entries = [makeEntry({ id: 1 })];
      mockedFindMany.mockResolvedValue(entries);
      mockedCount.mockResolvedValue(1);

      const res = await request(createApp()).get('/api/changelog?limit=10');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pagination).toEqual({
        limit: 10,
        total: 1,
        hasMore: false,
        nextCursor: null,
      });
      expect(mockedFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 11 }),
      );
    });
  });

  describe('cursor pagination', () => {
    it('fetches the next page using the returned cursor', async () => {
      const firstPageEntries = [
        makeEntry({ id: 5, createdAt: new Date('2024-01-19T10:00:00.000Z') }),
        makeEntry({ id: 4, createdAt: new Date('2024-01-18T10:00:00.000Z') }),
      ];
      mockedFindMany.mockResolvedValueOnce(firstPageEntries);
      mockedCount.mockResolvedValue(4);

      const firstRes = await request(createApp()).get('/api/changelog?limit=2');
      expect(firstRes.status).toBe(200);
      expect(firstRes.body.pagination.hasMore).toBe(true);
      const cursor = firstRes.body.pagination.nextCursor;
      expect(typeof cursor).toBe('string');

      const secondPageEntries = [
        makeEntry({ id: 3, createdAt: new Date('2024-01-17T10:00:00.000Z') }),
        makeEntry({ id: 2, createdAt: new Date('2024-01-16T10:00:00.000Z') }),
      ];
      mockedFindMany.mockResolvedValueOnce(secondPageEntries);

      const secondRes = await request(createApp()).get(
        `/api/changelog?limit=2&cursor=${encodeURIComponent(cursor)}`,
      );

      expect(secondRes.status).toBe(200);
      expect(secondRes.body.data.map((e: { id: number }) => e.id)).toEqual([3, 2]);
      expect(secondRes.body.pagination).toEqual({
        limit: 2,
        total: 4,
        hasMore: false,
        nextCursor: null,
      });

      expect(mockedFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          take: 3,
          cursor: expect.anything(),
          skip: 1,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      );
    });

    it('returns 400 for an invalid cursor', async () => {
      const res = await request(createApp()).get('/api/changelog?cursor=not-a-valid-cursor');

      expect(res.status).toBe(400);
      expect(res.body).toEqual(
        expect.objectContaining({
          error: expect.any(String),
        }),
      );
      expect(mockedFindMany).not.toHaveBeenCalled();
    });
  });

  describe('filters', () => {
    it('filters by entity', async () => {
      mockedFindMany.mockResolvedValue([makeEntry({ entity: 'project' })]);
      mockedCount.mockResolvedValue(1);

      const res = await request(createApp()).get('/api/changelog?entity=project');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(mockedFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ entity: 'project' }),
        }),
      );
    });

    it('filters by type', async () => {
      mockedFindMany.mockResolvedValue([makeEntry({ type: 'delete' })]);
      mockedCount.mockResolvedValue(1);

      const res = await request(createApp()).get('/api/changelog?type=delete');

      expect(res.status).toBe(200);
      expect(mockedFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ type: 'delete' }),
        }),
      );
    });

    it('filters by date range', async () => {
      mockedFindMany.mockResolvedValue([makeEntry()]);
      mockedCount.mockResolvedValue(1);

      const res = await request(createApp()).get(
        '/api/changelog?from=2024-01-01T00:00:00.000Z&to=2024-01-31T23:59:59.999Z',
      );

      expect(res.status).toBe(200);
      const call = mockedFindMany.mock.calls[0][0];
      expect(call.where).toEqual(
        expect.objectContaining({
          createdAt: {
            gte: new Date('2024-01-01T00:00:00.000Z'),
            lte: new Date('2024-01-31T23:59:59.999Z'),
          },
        }),
      );
    });

    it('combines entity, type and date range filters', async () => {
      mockedFindMany.mockResolvedValue([makeEntry({ entity: 'user', type: 'update' })]);
      mockedCount.mockResolvedValue(1);

      const res = await request(createApp()).get(
        '/api/changelog?entity=user&type=update&from=2024-01-01T00:00:00.000Z&to=2024-01-31T23:59:59.999Z&limit=5',
      );

      expect(res.status).toBe(200);
      expect(res.body.pagination.limit).toBe(5);
      expect(mockedFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 6,
          where: expect.objectContaining({
            entity: 'user',
            type: 'update',
            createdAt: {
              gte: new Date('2024-01-01T00:00:00.000Z'),
              lte: new Date('2024-01-31T23:59:59.999Z'),
            },
          }),
        }),
      );
      expect(mockedCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            entity: 'user',
            type: 'update',
          }),
        }),
      );
    });

    it('returns 400 for an invalid date filter', async () => {
      const res = await request(createApp()).get('/api/changelog?from=not-a-date');

      expect(res.status).toBe(400);
      expect(mockedFindMany).not.toHaveBeenCalled();
    });
  });

  describe('invalid pagination params', () => {
    it('returns 400 when limit is not a number', async () => {
      const res = await request(createApp()).get('/api/changelog?limit=abc');

      expect(res.status).toBe(400);
      expect(res.body).toEqual(
        expect.objectContaining({ error: expect.any(String) }),
      );
      expect(mockedFindMany).not.toHaveBeenCalled();
    });

    it('returns 400 when limit is zero or negative', async () => {
      const zeroRes = await request(createApp()).get('/api/changelog?limit=0');
      expect(zeroRes.status).toBe(400);

      const negativeRes = await request(createApp()).get('/api/changelog?limit=-5');
      expect(negativeRes.status).toBe(400);

      expect(mockedFindMany).not.toHaveBeenCalled();
    });

    it('returns 400 when limit exceeds the maximum allowed', async () => {
      const res = await request(createApp()).get('/api/changelog?limit=1000');

      expect(res.status).toBe(400);
      expect(res.body).toEqual(
        expect.objectContaining({ error: expect.any(String) }),
      );
      expect(mockedFindMany).not.toHaveBeenCalled();
    });
  });
});