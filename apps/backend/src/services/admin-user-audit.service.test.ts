import { recordAdminUserMutation } from "./admin-user-audit.service";
import { changelogService } from "./changelog.service";

jest.mock("./changelog.service", () => ({
  changelogService: { appendEntry: jest.fn().mockResolvedValue({}) },
}));

describe("recordAdminUserMutation", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["POST", "admin.user.created"],
    ["PUT", "admin.user.updated"],
    ["PATCH", "admin.user.updated"],
    ["DELETE", "admin.user.deleted"],
  ] as const)("records %s with actor and target metadata", async (method, action) => {
    await recordAdminUserMutation({
      method,
      actorId: "admin-123",
      targetUserId: "user-456",
      statusCode: 200,
    });

    expect(changelogService.appendEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action,
        actorId: "admin-123",
        resourceId: "user-456",
        metadata: { method, statusCode: 200 },
      }),
    );
  });

  it("does not add sensitive request fields to the audit metadata", async () => {
    await recordAdminUserMutation({
      method: "PATCH",
      actorId: "admin-123",
      targetUserId: "user-456",
      statusCode: 200,
    });

    const [entry] = (changelogService.appendEntry as jest.Mock).mock.calls[0];
    expect(entry.metadata).toEqual({ method: "PATCH", statusCode: 200 });
  });

  it("rejects events without an actor or target", async () => {
    await expect(recordAdminUserMutation({
      method: "DELETE",
      actorId: "",
      targetUserId: "user-456",
      statusCode: 200,
    })).rejects.toThrow("Admin audit events require an actor and target user ID");
    expect(changelogService.appendEntry).not.toHaveBeenCalled();
  });
});
