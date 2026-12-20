import { Router } from "express";
import { z } from "zod";
import { assessListingRisk } from "../services/listing-fraud.service";
import { listingAlertService } from "../services/listing-alert.service";
import { registerRoute } from "../lib/openapi";
import { requireAuthForWrites } from "../middleware/auth";
import { z as zod } from "zod";
import { HasuraService } from "../services/hasura.service";
import { cleanupListingDependentDocuments } from "../services/listing-deletion.service";
import {
  listingsReadRateLimiter,
  listingsWriteRateLimiter,
} from "../middleware/rate-limit";

export const listingsRouter = Router();

// #791 — normalize and constrain user-provided listing metadata before storage.
const LISTING_METADATA_MAX_LENGTHS = {
  id: 128,
  eventName: 200,
  eventDate: 64,
  section: 100,
  row: 50,
  seat: 50,
  sellerId: 128,
  status: 64,
} as const;

type ListingMetadataField = keyof typeof LISTING_METADATA_MAX_LENGTHS;

function normalizeMetadataString(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function listingMetadataString(field: ListingMetadataField, options: { required?: boolean } = {}) {
  const maxLength = LISTING_METADATA_MAX_LENGTHS[field];
  const base = z
    .string({ invalid_type_error: `${field} must be a string` })
    .transform(normalizeMetadataString)
    .refine((value) => !options.required || value.length > 0, {
      message: `${field} must not be empty`,
    })
    .refine((value) => value.length <= maxLength, {
      message: `${field} must be at most ${maxLength} characters`,
    });
  return options.required ? base : base.optional();
}

// Auth for write methods (POST/PATCH/DELETE) is enforced in the route file
// itself (matching the users.ts pattern) rather than being applied as
// mount-time middleware in index.ts (issue #369).
listingsRouter.use(requireAuthForWrites);

// #771 — apply read/write rate limits to all listings routes. Rate limiters
// run before auth so that RateLimit headers (and 429s) are returned even for
// unauthenticated or abusive requests.
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

listingsRouter.use((req, res, next) => {
  const limiter = WRITE_METHODS.has(req.method.toUpperCase())
    ? listingsWriteRateLimiter
    : listingsReadRateLimiter;
  return limiter(req, res, next);
});

const listingSchema = z.object({
  id: listingMetadataString("id"),
  eventName: listingMetadataString("eventName", { required: true }),
  eventDate: listingMetadataString("eventDate"),
  section: listingMetadataString("section"),
  row: listingMetadataString("row"),
  seat: listingMetadataString("seat"),
  sellerId: listingMetadataString("sellerId", { required: true }),
  status: listingMetadataString("status"),
});

const riskCheckSchema = z.object({
  listing: listingSchema,
  existingListings: z.array(listingSchema).default([]),
});

const errorResponseSchema = zod.object({
  error: zod.string(),
  code: zod.string().optional(),
  details: zod.unknown().optional(),
});

const riskAssessmentSchema = zod.object({
  score: zod.number(),
  level: zod.string(),
  reasons: zod.array(zod.string()).optional(),
}).passthrough();

registerRoute({
  method: "post",
  path: "/api/listings/risk-check",
  summary: "Assess fraud risk for a listing",
  description:
    "Evaluates a candidate listing against existing listings and returns a fraud risk assessment. Requires a Bearer JWT for write methods.",
  security: [{ firebaseAuth: [] }],
  requestBody: {
    required: true,
    content: { "application/json": { schema: riskCheckSchema } },
  },
  responses: {
    200: { description: "Risk assessment result", content: { "application/json": { schema: riskAssessmentSchema } } },
    400: { description: "Invalid listing risk-check payload", content: { "application/json": { schema: errorResponseSchema } } },
    401: { description: "Missing or invalid Bearer JWT", content: { "application/json": { schema: errorResponseSchema } } },
  },
});

listingsRouter.post("/risk-check", (req, res) => {
  const parsed = riskCheckSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid listing risk-check payload",
      details: parsed.error.flatten(),
    });
  }

  return res.json(assessListingRisk(parsed.data.listing, parsed.data.existingListings));
});

const createListingSchema = z.object({
  id: listingMetadataString("id", { required: true }),
  eventName: listingMetadataString("eventName", { required: true }),
  price: z.number().nonnegative(),
  section: listingMetadataString("section"),
  status: listingMetadataString("status"),
});

const createListingResponseSchema = zod.object({
  listing: createListingSchema,
  notifiedSearchIds: zod.array(zod.string()),
  savedSearchMatches: zod.array(zod.unknown()),
});

registerRoute({
  method: "post",
  path: "/api/listings",
  summary: "Create a listing and notify matching saved searches",
  description:
    "Creates a listing and notifies owners of matching saved searches. Requires a Bearer JWT.",
  security: [{ firebaseAuth: [] }],
  requestBody: {
    required: true,
    content: { "application/json": { schema: createListingSchema } },
  },
  responses: {
    201: { description: "Listing created", content: { "application/json": { schema: createListingResponseSchema } } },
    400: { description: "Invalid listing payload", content: { "application/json": { schema: errorResponseSchema } } },
    401: { description: "Missing or invalid Bearer JWT", content: { "application/json": { schema: errorResponseSchema } } },
  },
});

// #187 — a newly created listing triggers alerts for matching saved searches.
// #333 — the same creation path also matches registered saved searches and
// notifies each search's owner via notification.service.ts.
listingsRouter.post("/", async (req, res, next) => {
  const parsed = createListingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid listing payload", details: parsed.error.flatten() });
  }
  try {
    const notifiedSearchIds = await listingAlertService.notifyNewListing(parsed.data);
    const savedSearchMatches = await listingAlertService.notifySavedSearchMatches(parsed.data);
    return res.status(201).json({ listing: parsed.data, notifiedSearchIds, savedSearchMatches });
  } catch (err) {
    return next(err);
  }
});

const updateListingSchema = z.object({
  eventName: listingMetadataString("eventName", { required: true }),
  price: z.number().nonnegative(),
  previousPrice: z.number().nonnegative().optional(),
  section: listingMetadataString("section"),
  status: listingMetadataString("status"),
});

const updateListingResponseSchema = zod.object({
  listingId: zod.string(),
  notified: zod.unknown(),
});

const listingIdParamsSchema = z.object({ id: z.string().min(1) });

registerRoute({
  method: "patch",
  path: "/api/listings/{id}",
  summary: "Update a listing and notify watchers",
  description:
    "Updates a listing and notifies watchers. Rejected with 409 when an active or completed escrow locks the listing. Requires a Bearer JWT.",
  security: [{ firebaseAuth: [] }],
  requestBody: {
    required: true,
    content: { "application/json": { schema: updateListingSchema } },
  },
  parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
  responses: {
    200: { description: "Listing updated", content: { "application/json": { schema: updateListingResponseSchema } } },
    400: { description: "Invalid listing update", content: { "application/json": { schema: errorResponseSchema } } },
    401: { description: "Missing or invalid Bearer JWT", content: { "application/json": { schema: errorResponseSchema } } },
    409: {
      description: "Listing has an active or completed escrow (LISTING_ESCROW_LOCKED)",
      content: { "application/json": { schema: errorResponseSchema } },
    },
  },
});

// #406 — escrow states that lock a listing's price/terms. Once a buyer has
// committed funds (or the escrow has completed), the seller must not be able
// to retroactively change the terms the buyer agreed to.
const LOCKING_ESCROW_STATUSES = ["active", "in_progress", "funded", "completed"];

async function findLockingEscrow(listingId: string) {
  const escrowService = (await import("../services/escrow.service")) as {
    escrowService?: { findByListingId?: (id: string) => Promise<unknown> | unknown };
  };
  const service = escrowService.escrowService;
  if (!service?.findByListingId) {
    return null;
  }
  const escrows = await service.findByListingId(listingId);
  const list = Array.isArray(escrows) ? escrows : escrows ? [escrows] : [];
  return (
    list.find((escrow) => {
      const status = (escrow as { status?: string } | null)?.status;
      return typeof status === "string" && LOCKING_ESCROW_STATUSES.includes(status);
    }) ?? null
  );
}

// #189 — price change / about-to-sell notifies watchers of the listing.
// #406 — reject price/terms edits while an escrow is active or completed.
listingsRouter.patch("/:id", async (req, res, next) => {
  const parsedParams = listingIdParamsSchema.safeParse(req.params);
  if (!parsedParams.success) {
    return res.status(400).json({
      error: "Invalid listing id",
      details: parsedParams.error.flatten(),
    });
  }
  const parsed = updateListingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid listing update", details: parsed.error.flatten() });
  }
  try {
    const lockingEscrow = await findLockingEscrow(req.params.id);
    if (lockingEscrow) {
      return res.status(409).json({
        error:
          "Listing has an active or completed escrow; price and terms cannot be edited. Create a new listing instead.",
        code: "LISTING_ESCROW_LOCKED",
      });
    }
    const { previousPrice, ...listing } = parsed.data;
    const notified = await listingAlertService.notifyListingUpdate(
      { ...listing, id: req.params.id },
      previousPrice
    );
    return res.json({ listingId: req.params.id, notified });
  } catch (err) {
    return next(err);
  }
});

registerRoute({
  method: "delete",
  path: "/api/listings/{id}",
  summary: "Delete a listing when no escrow or dispute references it",
  description:
    "Deletes a listing and cleans up dependent documents. Requires a Bearer JWT; the authenticated user must own the listing.",
  security: [{ firebaseAuth: [] }],
  parameters: [
    { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
  ],
  responses: {
    204: { description: "Listing deleted" },
    400: { description: "Invalid listing id", content: { "application/json": { schema: errorResponseSchema } } },
    401: { description: "Missing or invalid Bearer JWT", content: { "application/json": { schema: errorResponseSchema } } },
    404: { description: "Listing not found", content: { "application/json": { schema: errorResponseSchema } } },
  },
});

listingsRouter.delete("/:id", async (req, res, next) => {
  const parsedId = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!parsedId.success) {
    return res.status(400).json({
      error: "Invalid listing id",
      details: parsedId.error.flatten(),
    });
  }

  const user = res.locals.user as { uid?: string } | undefined;
  if (!user?.uid) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const deleted = await HasuraService.deleteTicketListing(parsedId.data, user.uid);
    if (!deleted) {
      return res.status(404).json({ error: "Listing not found" });
    }

    await cleanupListingDependentDocuments(String(parsedId.data));
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});
