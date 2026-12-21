/**
 * Changelog routes — issue #155
 *
 * POST   /api/changelog           → append a write-once entry
 * GET    /api/changelog/:entryId  → get a single entry
 * GET    /api/changelog/resource/:resourceId  → list entries for a resource
 * DELETE /api/changelog/:entryId  → remove an entry (log-level delete + event)
 * PUT    /api/changelog/:entryId  → always 409 — update is forbidden
 * PATCH  /api/changelog/:entryId  → always 409 — update is forbidden
 *
 * API contract (write-once)
 * -------------------------
 * Entries are immutable after creation.  Any PUT/PATCH attempt returns 409
 * with code CHANGELOG_UPDATE_FORBIDDEN.  To correct a wrong entry:
 *   1. DELETE /api/changelog/:entryId
 *   2. POST   /api/changelog  (with the corrected data)
 *
 * Authentication (issue #379)
 * ---------------------------
 * Mounted behind `requireAuth` in index.ts. `actorId` is taken from the
 * verified token, not the request body.
 *
 * Entry types (issue #416)
 * ------------------------
 * `action` must be one of the entry types in services/changelog-taxonomy.ts
 * (documented in docs/CHANGELOG_TAXONOMY.md). Unknown types are rejected with
 * 400 CHANGELOG_UNKNOWN_ENTRY_TYPE.
 *
 * Listing / pagination (issue #784)
 * ---------------------------------
 * GET /api/changelog/resource/:resourceId supports cursor pagination and
 * basic filters.
 *
 * Query parameters:
 *   limit       integer 1..100 (default 50) — max entries returned
 *   cursor      opaque base64(JSON) cursor encoding the last entry's
 *               timestamp + entryId; omit for the first page
 *   entity      filter by entity name (alias: resourceId)
 *   type        filter by entry action/type (alias: action)
 *   from        ISO-8601 date — only entries at/after this timestamp
 *   to          ISO-8601 date — only entries at/before this timestamp
 *
 * Response shape:
 *   {
 *     "entries": ChangelogEntry[],
 *     "pagination": {
 *       "limit": number,
 *       "nextCursor": string | null,
 *       "hasMore": boolean
 *     }
 *   }
 *
 * Invalid query parameters return 400 with code CHANGELOG_INVALID_PAGINATION.
 */

import { Router, Request, Response } from "express";
import { z } from "zod";
import { changelogService, CHANGELOG_ERROR_CODES } from "../services/changelog.service";
import { CHANGELOG_ENTRY_TYPES, isChangelogEntryType } from "../services/changelog-taxonomy";
import { AppError } from "../middleware/errorHandler";
import { getRequestId } from "../middleware/requestLogger";
import { setSentryRequestContext } from "../lib/sentry";
import { registerRoute } from "../lib/openapi";

export const changelogRouter = Router();

/**
 * Attach the inbound correlation ID to the Sentry scope so every event
 * emitted while handling this changelog request (including those triggered
 * by a refund → dispute → changelog chain) shares the refund's request ID.
 */
function tagRequest(req: Request): string | undefined {
  const requestId = getRequestId(req);
  if (requestId) {
    setSentryRequestContext(requestId, { route: "changelog" });
  }
  return requestId;
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

const appendSchema = z.object({
  entryId: z.string().min(1, "entryId is required"),
  action: z
    .string()
    .min(1, "action is required")
    .refine(isChangelogEntryType, {
      message: `action must be one of: ${Object.values(CHANGELOG_ENTRY_TYPES).join(", ")}`,
    }),
  resourceId: z.string().min(1, "resourceId is required"),
  metadata: z.record(z.unknown()).optional(),
});

interface ChangelogCursor {
  timestamp: string;
  entryId: string;
}

function encodeCursor(cursor: ChangelogCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(raw: string): ChangelogCursor | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<ChangelogCursor>;
    if (typeof parsed.timestamp !== "string" || typeof parsed.entryId !== "string") {
      return null;
    }
    return { timestamp: parsed.timestamp, entryId: parsed.entryId };
  } catch {
    return null;
  }
}

const isoDateString = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: "must be an ISO-8601 date" });

const paginationSchema = z.object({
  limit: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().min(1).optional(),
  entity: z.string().min(1).optional(),
  resourceId: z.string().min(1).optional(),
  type: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
  from: isoDateString.optional(),
  to: isoDateString.optional(),
});

// POST /api/changelog — append a new immutable entry
changelogRouter.post("/", async (req: Request, res: Response) => {
  const requestId = tagRequest(req);
  const parsed = appendSchema.safeParse(req.body);
  if (!parsed.success) {
    const unknownType = parsed.error.issues.some(
      (issue) => issue.path[0] === "action" && issue.code === "custom",
    );
    if (unknownType) {
      return res.status(400).json({
        error: {
          code: CHANGELOG_ERROR_CODES.UNKNOWN_ENTRY_TYPE,
          message: `Unknown changelog entry type. Allowed: ${Object.values(CHANGELOG_ENTRY_TYPES).join(", ")}`,
        },
      });
    }
    return res.status(400).json({
      error: {
        code: "CHANGELOG_INVALID_PAYLOAD",
        message: "Invalid changelog entry payload",
        details: parsed.error.flatten(),
      },
    });
  }

  // The actor is always the verified caller (set by `requireAuth`), never a
  // client-supplied field — otherwise audit entries could be forged (#379).
  const actorId = (res.locals.user as { uid?: string } | undefined)?.uid;
  if (!actorId) {
    return res.status(401).json({
      error: { code: "CHANGELOG_UNAUTHENTICATED", message: "Authentication required" },
    });
  }

  try {
    const entry = await changelogService.appendEntry({ ...parsed.data, actorId }, { requestId });
    return res.status(201).json({ entry });
  } catch (err) {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    }
    throw err;
  }
});

// GET /api/changelog/resource/:resourceId — list entries for a resource
// NOTE: This route must be declared BEFORE /:entryId to avoid route shadowing
registerRoute({
  method: "get",
  path: "/api/changelog/resource/{resourceId}",
  summary: "List changelog entries for a resource (cursor pagination + filters)",
  tags: ["changelog"],
  parameters: [
    { name: "resourceId", in: "path", required: true, schema: { type: "string" } },
    { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
    { name: "cursor", in: "query", required: false, schema: { type: "string" } },
    { name: "entity", in: "query", required: false, schema: { type: "string" } },
    { name: "type", in: "query", required: false, schema: { type: "string" } },
    { name: "from", in: "query", required: false, schema: { type: "string", format: "date-time" } },
    { name: "to", in: "query", required: false, schema: { type: "string", format: "date-time" } },
  ],
  responses: {
    "200": {
      description: "Paginated changelog entries",
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: {
              entries: { type: "array", items: { type: "object" } },
              pagination: {
                type: "object",
                properties: {
                  limit: { type: "integer" },
                  nextCursor: { type: "string", nullable: true },
                  hasMore: { type: "boolean" },
                },
              },
            },
          },
        },
      },
    },
    "400": { description: "CHANGELOG_INVALID_PAGINATION" },
  },
});

changelogRouter.get("/resource/:resourceId", async (req: Request, res: Response) => {
  tagRequest(req);
  const parsed = paginationSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: "CHANGELOG_INVALID_PAGINATION",
        message: `Invalid pagination parameters. limit must be between 1 and ${MAX_PAGE_SIZE}, cursor must be a valid cursor, and from/to must be ISO-8601 dates.`,
        details: parsed.error.flatten(),
      },
    });
  }

  const limit = parsed.data.limit ?? DEFAULT_PAGE_SIZE;
  let cursor: ChangelogCursor | undefined;
  if (parsed.data.cursor) {
    const decoded = decodeCursor(parsed.data.cursor);
    if (!decoded) {
      return res.status(400).json({
        error: {
          code: "CHANGELOG_INVALID_PAGINATION",
          message: "Invalid pagination parameters. cursor is malformed.",
        },
      });
    }
    cursor = decoded;
  }

  const entity = parsed.data.entity ?? parsed.data.resourceId;
  const type = parsed.data.type ?? parsed.data.action;

  const page = await changelogService.listEntries(req.params.resourceId, {
    limit,
    cursor,
    entity,
    type,
    from: parsed.data.from,
    to: parsed.data.to,
  });

  const hasMore = page.length > limit;
  const entries = hasMore ? page.slice(0, limit) : page;
  const last = entries[entries.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor({
          timestamp: String((last as { timestamp?: unknown }).timestamp ?? ""),
          entryId: String((last as { entryId?: unknown }).entryId ?? ""),
        })
      : null;

  return res.json({
    entries,
    pagination: {
      limit,
      nextCursor,
      hasMore,
    },
  });
});

// GET /api/changelog/:entryId
changelogRouter.get("/:entryId", async (req: Request, res: Response) => {
  tagRequest(req);
  const entry = await changelogService.getEntry(req.params.entryId);
  if (!entry) {
    return res.status(404).json({
      error: { code: "CHANGELOG_ENTRY_NOT_FOUND", message: `Entry not found: ${req.params.entryId}` },
    });
  }
  return res.json({ entry });
});

// DELETE /api/changelog/:entryId — remove (with audit event)
changelogRouter.delete("/:entryId", async (req: Request, res: Response) => {
  const requestId = tagRequest(req);
  try {
    const entry = await changelogService.removeEntry(req.params.entryId, { requestId });
    return res.json({ removed: true, entry });
  } catch (err) {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    }
    throw err;
  }
});

// PUT /api/changelog/:entryId — FORBIDDEN (write-once)
changelogRouter.put("/:entryId", async (req: Request, res: Response) => {
  tagRequest(req);
  return res.status(409).json({
    error: {
      code: "CHANGELOG_UPDATE_FORBIDDEN",
      message:
        "Changelog entries are write-once and cannot be updated. To correct an entry: DELETE it then POST a new one.",
    },
  });
});

// PATCH /api/changelog/:entryId — FORBIDDEN (write-once)
changelogRouter.patch("/:entryId", async (req: Request, res: Response) => {
  tagRequest(req);
  return res.status(409).json({
    error: {
      code: "CHANGELOG_UPDATE_FORBIDDEN",
      message:
        "Changelog entries are write-once and cannot be updated. To correct an entry: DELETE it then POST a new one.",
    },
  });
});
