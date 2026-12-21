import { randomUUID } from "node:crypto";
import { changelogService } from "./changelog.service";

type AdminUserMutationMethod = "POST" | "PUT" | "PATCH" | "DELETE";

export interface AdminUserMutation {
  method: AdminUserMutationMethod;
  actorId: string;
  targetUserId: string;
  statusCode: number;
}

const ACTION_BY_METHOD = {
  POST: "admin.user.created",
  PUT: "admin.user.updated",
  PATCH: "admin.user.updated",
  DELETE: "admin.user.deleted",
} as const;

/**
 * Writes a minimal audit event for a successful admin user mutation.
 * Request bodies are deliberately excluded to prevent credentials and
 * sensitive profile fields from entering the changelog.
 */
export async function recordAdminUserMutation(mutation: AdminUserMutation) {
  const { method, actorId, targetUserId, statusCode } = mutation;
  if (!actorId.trim() || !targetUserId.trim()) {
    throw new Error("Admin audit events require an actor and target user ID");
  }

  return changelogService.appendEntry({
    entryId: `admin-user:${randomUUID()}`,
    action: ACTION_BY_METHOD[method],
    actorId,
    resourceId: targetUserId,
    metadata: { method, statusCode },
  });
}
