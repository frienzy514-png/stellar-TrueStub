/**
 * OpenAPI route registry stub.
 *
 * `registerRoute` is a no-op in the current scaffold — it exists so that
 * route files can document their request/response shapes in one place (the
 * Zod schemas) without needing a full OpenAPI generation pipeline yet.
 *
 * When a proper OpenAPI generator is wired up, replace this stub with the
 * real registry implementation and update the import paths accordingly.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerRoute(_definition: Record<string, any>): void {
  // no-op
}

/**
 * Changelog endpoint contract documentation.
 *
 * GET /api/changelog
 *
 * Query parameters:
 * - `limit` (number, optional, default 50, max 200): maximum number of
 *   entries to return in a single page.
 * - `cursor` (string, optional): opaque pagination cursor returned as
 *   `pagination.nextCursor` from a previous response. Pass it to fetch the
 *   next page. Omit to start from the most recent entry.
 * - `entity` (string, optional): filter entries by the affected entity
 *   (e.g. `user`, `project`, `invoice`).
 * - `type` (string, optional): filter entries by change type
 *   (e.g. `create`, `update`, `delete`).
 * - `from` (string, optional, ISO 8601 date-time): only include entries
 *   created at or after this timestamp.
 * - `to` (string, optional, ISO 8601 date-time): only include entries
 *   created at or before this timestamp.
 *
 * Response shape (200 OK):
 * ```json
 * {
 *   "entries": [
 *     {
 *       "id": "string",
 *       "entity": "string",
 *       "entityId": "string",
 *       "type": "string",
 *       "actorId": "string | null",
 *       "createdAt": "string (ISO 8601)",
 *       "metadata": {}
 *     }
 *   ],
 *   "pagination": {
 *     "limit": 50,
 *     "nextCursor": "string | null",
 *     "hasMore": true
 *   }
 * }
 * ```
 *
 * Paging behavior:
 * - `pagination.limit` echoes the effective limit applied to the response.
 * - `pagination.nextCursor` is `null` when there are no further pages;
 *   otherwise pass it as the `cursor` query parameter to fetch the next page.
 * - `pagination.hasMore` is `true` when at least one more entry exists after
 *   the returned page.
 */
registerRoute({
  method: 'get',
  path: '/api/changelog',
  summary: 'List changelog entries with pagination and filtering',
  tags: ['changelog'],
  query: {
    limit: {
      type: 'number',
      required: false,
      default: 50,
      minimum: 1,
      maximum: 200,
      description: 'Maximum number of entries to return in a single page.',
    },
    cursor: {
      type: 'string',
      required: false,
      description:
        'Opaque pagination cursor from a previous response (`pagination.nextCursor`). Omit to start from the most recent entry.',
    },
    entity: {
      type: 'string',
      required: false,
      description: 'Filter entries by affected entity (e.g. `user`, `project`, `invoice`).',
    },
    type: {
      type: 'string',
      required: false,
      description: 'Filter entries by change type (e.g. `create`, `update`, `delete`).',
    },
    from: {
      type: 'string',
      format: 'date-time',
      required: false,
      description: 'Only include entries created at or after this ISO 8601 timestamp.',
    },
    to: {
      type: 'string',
      format: 'date-time',
      required: false,
      description: 'Only include entries created at or before this ISO 8601 timestamp.',
    },
  },
  responses: {
    200: {
      description: 'A page of changelog entries.',
      schema: {
        type: 'object',
        required: ['entries', 'pagination'],
        properties: {
          entries: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'entity', 'entityId', 'type', 'createdAt'],
              properties: {
                id: { type: 'string' },
                entity: { type: 'string' },
                entityId: { type: 'string' },
                type: { type: 'string' },
                actorId: { type: 'string', nullable: true },
                createdAt: { type: 'string', format: 'date-time' },
                metadata: { type: 'object' },
              },
            },
          },
          pagination: {
            type: 'object',
            required: ['limit', 'nextCursor', 'hasMore'],
            properties: {
              limit: {
                type: 'number',
                description: 'Effective limit applied to this response.',
              },
              nextCursor: {
                type: 'string',
                nullable: true,
                description:
                  'Cursor for the next page, or `null` when there are no further pages.',
              },
              hasMore: {
                type: 'boolean',
                description: 'Whether at least one more entry exists after this page.',
              },
            },
          },
        },
      },
    },
    400: {
      description: 'Invalid query parameters (e.g. malformed cursor or date).',
    },
  },
});