/**
 * OpenAPI route registry.
 *
 * Route files call `registerRoute` to document their request/response shapes
 * (typically backed by Zod schemas). `buildOpenApiDocument` assembles the
 * collected definitions into a complete OpenAPI 3.0 document, and
 * `openApiHandler` serves it (e.g. `GET /openapi.json`).
 */

import type { Request, Response } from 'express';
import { z } from 'zod';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'options' | 'head';

export interface RouteDefinition {
  method: HttpMethod;
  /** OpenAPI-style path, e.g. `/api/listings/{id}` */
  path: string;
  summary?: string;
  description?: string;
  tags?: string[];
  operationId?: string;
  deprecated?: boolean;
  /** Security requirement names, e.g. `[{ firebaseAuth: [] }]` */
  security?: Array<Record<string, string[]>>;
  parameters?: Array<Record<string, unknown>>;
  requestBody?: Record<string, unknown>;
  responses?: Record<string, Record<string, unknown>>;
}

export interface OpenApiInfo {
  title: string;
  version: string;
  description?: string;
}

export interface OpenApiOptions {
  info?: Partial<OpenApiInfo>;
  servers?: Array<{ url: string; description?: string }>;
}

const DEFAULT_INFO: OpenApiInfo = {
  title: 'Backend API',
  version: '1.0.0',
  description:
    'Public HTTP API for health checks, listings, disputes, transfers, refunds, and webhooks.',
};

const DEFAULT_SERVERS: Array<{ url: string; description?: string }> = [
  { url: '/', description: 'Current host' },
];

const registry: RouteDefinition[] = [];

/**
 * Register a route definition for inclusion in the generated OpenAPI document.
 * Re-registering the same method + path replaces the previous definition.
 *
 * The parameter is strictly `RouteDefinition` (#882): ad-hoc fields such as
 * `auth` or `request` are a compile error instead of being silently dropped
 * from the generated document. Zod schemas may be used anywhere a JSON schema
 * is expected (e.g. `requestBody.content['application/json'].schema`); they
 * are converted to JSON Schema when the document is built.
 */
export function registerRoute(definition: RouteDefinition): void {
  const normalizedPath = normalizePath(definition.path);
  const method = definition.method.toLowerCase() as HttpMethod;
  const index = registry.findIndex(
    (r) => r.method === method && normalizePath(r.path) === normalizedPath,
  );
  const entry: RouteDefinition = { ...definition, method, path: normalizedPath };
  if (index >= 0) {
    registry[index] = entry;
  } else {
    registry.push(entry);
  }
}

/** Alias of `registerRoute`, used by some route files. */
export const registerOpenApiRoute = registerRoute;

/** Clear all registered routes (useful in tests). */
export function clearRegisteredRoutes(): void {
  registry.length = 0;
}

/** Return a copy of all registered route definitions. */
export function getRegisteredRoutes(): RouteDefinition[] {
  return registry.map((r) => ({ ...r }));
}

function normalizePath(path: string): string {
  if (!path.startsWith('/')) return `/${path}`;
  return path;
}

function isZodSchema(value: unknown): value is z.ZodType {
  return (
    typeof value === 'object' &&
    value !== null &&
    '_zod' in value &&
    typeof (value as { safeParse?: unknown }).safeParse === 'function'
  );
}

/**
 * Recursively replace any Zod schema embedded in a route definition with its
 * JSON Schema (OpenAPI 3.0 dialect) equivalent.
 */
function toJsonSchemas(value: unknown): unknown {
  if (isZodSchema(value)) {
    const { $schema: _ignored, ...schema } = z.toJSONSchema(value, {
      target: 'openapi-3.0',
      io: 'input',
      unrepresentable: 'any',
    }) as Record<string, unknown>;
    return schema;
  }
  if (Array.isArray(value)) {
    return value.map(toJsonSchemas);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, toJsonSchemas(inner)]),
    );
  }
  return value;
}

function errorResponse(description: string, example?: Record<string, unknown>) {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
        ...(example ? { example } : {}),
      },
    },
  };
}

function buildComponents() {
  return {
    securitySchemes: {
      firebaseAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Firebase ID token passed as `Authorization: Bearer <token>`. Required for authenticated routes.',
      },
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Alias of `firebaseAuth`: Firebase ID token passed as `Authorization: Bearer <token>`.',
      },
      webhookSignature: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Webhook-Signature',
        description:
          'HMAC signature of the raw request body. Webhook endpoints may additionally enforce an IP allowlist.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', description: 'Machine-readable error code.' },
              message: { type: 'string', description: 'Human-readable error message.' },
              details: {
                description: 'Optional structured error details (e.g. validation issues).',
                oneOf: [
                  { type: 'object', additionalProperties: true },
                  { type: 'array', items: { type: 'object', additionalProperties: true } },
                ],
              },
            },
          },
        },
      },
      HealthStatus: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded', 'error'] },
          uptime: { type: 'number' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      Listing: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          price: { type: 'number' },
          status: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Dispute: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          listingId: { type: 'string' },
          status: { type: 'string' },
          reason: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Transfer: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          listingId: { type: 'string' },
          status: { type: 'string' },
          amount: { type: 'number' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Refund: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          transferId: { type: 'string' },
          status: { type: 'string' },
          amount: { type: 'number' },
          reason: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
    },
    responses: {
      BadRequest: errorResponse('Invalid request', {
        error: { code: 'BAD_REQUEST', message: 'Invalid request payload' },
      }),
      Unauthorized: errorResponse('Missing or invalid authentication', {
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      }),
      Forbidden: errorResponse('Authenticated but not permitted', {
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
      }),
      NotFound: errorResponse('Resource not found', {
        error: { code: 'NOT_FOUND', message: 'Resource not found' },
      }),
      Conflict: errorResponse('Resource state conflict', {
        error: { code: 'CONFLICT', message: 'Resource conflict' },
      }),
      InternalError: errorResponse('Unexpected server error', {
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      }),
    },
  };
}

function defaultResponses(authenticated: boolean): Record<string, Record<string, unknown>> {
  const responses: Record<string, Record<string, unknown>> = {
    '400': { $ref: '#/components/responses/BadRequest' },
    '500': { $ref: '#/components/responses/InternalError' },
  };
  if (authenticated) {
    responses['401'] = { $ref: '#/components/responses/Unauthorized' };
    responses['403'] = { $ref: '#/components/responses/Forbidden' };
  }
  return responses;
}

function jsonResponse(description: string, schema: Record<string, unknown>) {
  return {
    description,
    content: {
      'application/json': {
        schema,
      },
    },
  };
}

function buildDefaultRoutes(): RouteDefinition[] {
  const auth = [{ firebaseAuth: [] }];
  const webhookAuth = [{ webhookSignature: [] }];

  return [
    // Health
    {
      method: 'get',
      path: '/health',
      summary: 'Health check',
      tags: ['health'],
      security: [],
      responses: {
        '200': jsonResponse('Service is healthy', { $ref: '#/components/schemas/HealthStatus' }),
        '500': { $ref: '#/components/responses/InternalError' },
      },
    },

    // Listings
    {
      method: 'get',
      path: '/api/listings',
      summary: 'List listings',
      tags: ['listings'],
      security: [],
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string' } },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0 } },
      ],
      responses: {
        '200': jsonResponse('A page of listings', {
          type: 'object',
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/Listing' } },
            total: { type: 'integer' },
          },
        }),
        ...defaultResponses(false),
      },
    },
    {
      method: 'get',
      path: '/api/listings/{id}',
      summary: 'Get a listing by ID',
      tags: ['listings'],
      security: [],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: {
        '200': jsonResponse('The listing', { $ref: '#/components/schemas/Listing' }),
        '404': { $ref: '#/components/responses/NotFound' },
        ...defaultResponses(false),
      },
    },
    {
      method: 'post',
      path: '/api/listings',
      summary: 'Create a listing',
      tags: ['listings'],
      security: auth,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['title', 'price'],
              properties: {
                title: { type: 'string' },
                description: { type: 'string' },
                price: { type: 'number' },
              },
            },
          },
        },
      },
      responses: {
        '201': jsonResponse('Created listing', { $ref: '#/components/schemas/Listing' }),
        ...defaultResponses(true),
      },
    },

    // Disputes
    {
      method: 'get',
      path: '/api/disputes',
      summary: 'List disputes',
      tags: ['disputes'],
      security: auth,
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string' } },
        { name: 'listingId', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        '200': jsonResponse('A page of disputes', {
          type: 'object',
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/Dispute' } },
            total: { type: 'integer' },
          },
        }),
        ...defaultResponses(true),
      },
    },
    {
      method: 'get',
      path: '/api/disputes/{id}',
      summary: 'Get a dispute by ID',
      tags: ['disputes'],
      security: auth,
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: {
        '200': jsonResponse('The dispute', { $ref: '#/components/schemas/Dispute' }),
        '404': { $ref: '#/components/responses/NotFound' },
        ...defaultResponses(true),
      },
    },
    {
      method: 'post',
      path: '/api/disputes',
      summary: 'Open a dispute',
      tags: ['disputes'],
      security: auth,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['listingId', 'reason'],
              properties: {
                listingId: { type: 'string' },
                reason: { type: 'string' },
              },
            },
          },
        },
      },
      responses: {
        '201': jsonResponse('Created dispute', { $ref: '#/components/schemas/Dispute' }),
        ...defaultResponses(true),
      },
    },

    // Transfers
    {
      method: 'get',
      path: '/api/transfers',
      summary: 'List transfers',
      tags: ['transfers'],
      security: auth,
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string' } },
        { name: 'listingId', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        '200': jsonResponse('A page of transfers', {
          type: 'object',
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/Transfer' } },
            total: { type: 'integer' },
          },
        }),
        ...defaultResponses(true),
      },
    },
    {
      method: 'get',
      path: '/api/transfers/{id}',
      summary: 'Get a transfer by ID',
      tags: ['transfers'],
      security: auth,
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: {
        '200': jsonResponse('The transfer', { $ref: '#/components/schemas/Transfer' }),
        '404': { $ref: '#/components/responses/NotFound' },
        ...defaultResponses(true),
      },
    },
    {
      method: 'post',
      path: '/api/transfers',
      summary: 'Initiate a transfer',
      tags: ['transfers'],
      security: auth,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['listingId', 'amount'],
              properties: {
                listingId: { type: 'string' },
                amount: { type: 'number' },
              },
            },
          },
        },
      },
      responses: {
        '201': jsonResponse('Created transfer', { $ref: '#/components/schemas/Transfer' }),
        '409': { $ref: '#/components/responses/Conflict' },
        ...defaultResponses(true),
      },
    },

    // Refunds
    {
      method: 'get',
      path: '/api/refunds',
      summary: 'List refunds',
      tags: ['refunds'],
      security: auth,
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string' } },
        { name: 'transferId', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        '200': jsonResponse('A page of refunds', {
          type: 'object',
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/Refund' } },
            total: { type: 'integer' },
          },
        }),
        ...defaultResponses(true),
      },
    },
    {
      method: 'get',
      path: '/api/refunds/{id}',
      summary: 'Get a refund by ID',
      tags: ['refunds'],
      security: auth,
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: {
        '200': jsonResponse('The refund', { $ref: '#/components/schemas/Refund' }),
        '404': { $ref: '#/components/responses/NotFound' },
        ...defaultResponses(true),
      },
    },
    {
      method: 'post',
      path: '/api/refunds',
      summary: 'Request a refund',
      tags: ['refunds'],
      security: auth,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['transferId', 'amount'],
              properties: {
                transferId: { type: 'string' },
                amount: { type: 'number' },
                reason: { type: 'string' },
              },
            },
          },
        },
      },
      responses: {
        '201': jsonResponse('Created refund', { $ref: '#/components/schemas/Refund' }),
        '409': { $ref: '#/components/responses/Conflict' },
        ...defaultResponses(true),
      },
    },

    // Webhooks
    {
      method: 'post',
      path: '/api/webhooks/payment',
      summary: 'Payment provider webhook',
      description:
        'Receives payment provider events. Requests must carry a valid HMAC signature in `X-Webhook-Signature`; an IP allowlist may also be enforced.',
      tags: ['webhooks'],
      security: webhookAuth,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { type: 'object', additionalProperties: true },
          },
        },
      },
      responses: {
        '200': jsonResponse('Webhook accepted', {
          type: 'object',
          properties: { received: { type: 'boolean' } },
        }),
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '403': { $ref: '#/components/responses/Forbidden' },
        '500': { $ref: '#/components/responses/InternalError' },
      },
    },
  ];
}

/**
 * Build the complete OpenAPI 3.0 document from all registered routes.
 * Default routes for health, listings, disputes, transfers, refunds, and
 * webhooks are included unless overridden by a registered route with the
 * same method + path.
 */
export function buildOpenApiDocument(options: OpenApiOptions = {}): Record<string, unknown> {
  const routes = new Map<string, RouteDefinition>();
  for (const route of [...buildDefaultRoutes(), ...registry]) {
    routes.set(`${route.method} ${normalizePath(route.path)}`, route);
  }

  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of routes.values()) {
    const path = normalizePath(route.path);
    const operation: Record<string, unknown> = {
      ...(route.summary ? { summary: route.summary } : {}),
      ...(route.description ? { description: route.description } : {}),
      ...(route.operationId ? { operationId: route.operationId } : {}),
      ...(route.tags ? { tags: route.tags } : {}),
      ...(route.deprecated ? { deprecated: true } : {}),
      ...(route.security ? { security: route.security } : {}),
      ...(route.parameters ? { parameters: route.parameters } : {}),
      ...(route.requestBody ? { requestBody: route.requestBody } : {}),
      responses: route.responses ?? defaultResponses(Boolean(route.security?.length)),
    };
    paths[path] = { ...(paths[path] ?? {}), [route.method]: toJsonSchemas(operation) };
  }

  return {
    openapi: '3.0.3',
    info: { ...DEFAULT_INFO, ...options.info },
    servers: options.servers ?? DEFAULT_SERVERS,
    paths,
    components: buildComponents(),
  };
}

/**
 * Express handler that serves the generated OpenAPI document as JSON.
 * Mount it at e.g. `GET /openapi.json`.
 */
export function openApiHandler(options: OpenApiOptions = {}) {
  return (_req: Request, res: Response): void => {
    res.json(buildOpenApiDocument(options));
  };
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
  security: [{ firebaseAuth: [] }],
  parameters: [
    {
      name: 'limit',
      in: 'query',
      required: false,
      description: 'Maximum number of entries to return in a single page.',
      schema: { type: 'number', default: 50, minimum: 1, maximum: 200 },
    },
    {
      name: 'cursor',
      in: 'query',
      required: false,
      description:
        'Opaque pagination cursor from a previous response (`pagination.nextCursor`). Omit to start from the most recent entry.',
      schema: { type: 'string' },
    },
    {
      name: 'entity',
      in: 'query',
      required: false,
      description: 'Filter entries by affected entity (e.g. `user`, `project`, `invoice`).',
      schema: { type: 'string' },
    },
    {
      name: 'type',
      in: 'query',
      required: false,
      description: 'Filter entries by change type (e.g. `create`, `update`, `delete`).',
      schema: { type: 'string' },
    },
    {
      name: 'from',
      in: 'query',
      required: false,
      description: 'Only include entries created at or after this ISO 8601 timestamp.',
      schema: { type: 'string', format: 'date-time' },
    },
    {
      name: 'to',
      in: 'query',
      required: false,
      description: 'Only include entries created at or before this ISO 8601 timestamp.',
      schema: { type: 'string', format: 'date-time' },
    },
  ],
  responses: {
    200: {
      description: 'A page of changelog entries.',
      content: {
        'application/json': {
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
      },
    },
    400: {
      description: 'Invalid query parameters (e.g. malformed cursor or date).',
    },
  },
});
