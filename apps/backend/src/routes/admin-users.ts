import { Router } from "express";
import { hasuraRequest } from "../lib/hasura";
import { requireAdmin } from "../middleware/auth";
import { recordAdminUserMutation } from "../services/admin-user-audit.service";

const LIST_USERS = `
  query AdminUsers {
    users(order_by: { created_at: desc }) {
      id
      email
      first_name
      last_name
      created_at
      updated_at
    }
  }
`;
interface UserRow { id: string; email: string | null; first_name: string | null; last_name: string | null; created_at: string; updated_at: string; }
export const adminUsersRouter = Router();
adminUsersRouter.use(requireAdmin);
adminUsersRouter.use((req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    res.on("finish", () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      const user = res.locals.user as { uid?: string; sub?: string } | undefined;
      const actorId = user?.uid ?? user?.sub;
      const params = req.params as Record<string, string | undefined>;
      const body = req.body as Record<string, unknown> | undefined;
      const targetUserId = params.userId ?? params.id ??
        (typeof body?.userId === "string" ? body.userId : undefined) ??
        (typeof body?.id === "string" ? body.id : undefined);
      if (!actorId || !targetUserId || !targetUserId.trim()) return;
      void recordAdminUserMutation({
        method: req.method as "POST" | "PUT" | "PATCH" | "DELETE",
        actorId,
        targetUserId: targetUserId.trim(),
        statusCode: res.statusCode,
      }).catch((error) => console.error("admin-users: audit record failed", error));
    });
  }
  next();
});
adminUsersRouter.get("/", async (_req, res) => {
  try {
    const data = await hasuraRequest<{ users: UserRow[] }>(LIST_USERS);
    return res.json({ users: data.users.map(({ id, email, first_name, last_name, created_at, updated_at }) => ({ id, email, firstName: first_name, lastName: last_name, joinedDate: created_at, updatedAt: updated_at })) });
  } catch (error) {
    console.error("admin-users: directory query failed", error);
    return res.status(502).json({ error: "Unable to load the user directory" });
  }
});