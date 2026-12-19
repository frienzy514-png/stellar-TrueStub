import express from "express";
import request from "supertest";

jest.mock("../services/firebaseAuth", () => ({
  firebaseAuth: {
    verifyIdToken: jest.fn(),
  },
}));

jest.mock("../services/hasura.service", () => ({
  hasuraService: {
    getEscrowStatusByContractId: jest.fn(),
  },
}));

import { firebaseAuth } from "../services/firebaseAuth";
import { hasuraService } from "../services/hasura.service";
import escrowStatusRouter from "./escrow-status";

const verifyIdTokenMock = firebaseAuth.verifyIdToken as jest.Mock;
const getEscrowStatusMock =
  hasuraService.getEscrowStatusByContractId as jest.Mock;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/escrow-status", escrowStatusRouter);
  return app;
}

describe("GET /escrow-status/:contractId", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 200 with the escrow status payload for an authorized request", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "user-123" });
    getEscrowStatusMock.mockResolvedValue({
      contractId: "contract-abc",
      status: "FUNDED",
      updatedAt: "2024-01-01T00:00:00.000Z",
    });

    const app = createApp();
    const response = await request(app)
      .get("/escrow-status/contract-abc")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      contractId: "contract-abc",
      status: "FUNDED",
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
    expect(verifyIdTokenMock).toHaveBeenCalledWith("valid-token");
    expect(getEscrowStatusMock).toHaveBeenCalledWith("contract-abc");
  });

  it("returns 404 with a generic ESCROW_NOT_FOUND body when the contract is absent", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "user-123" });
    getEscrowStatusMock.mockResolvedValue(null);

    const app = createApp();
    const response = await request(app)
      .get("/escrow-status/contract-missing")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "ESCROW_NOT_FOUND" });
    // The 404 body must not reveal whether the contract ID exists.
    expect(JSON.stringify(response.body)).not.toContain("contract-missing");
    expect(Object.keys(response.body)).toEqual(["error"]);
  });

  it("returns 401 when no token is provided", async () => {
    const app = createApp();
    const response = await request(app).get("/escrow-status/contract-abc");

    expect(response.status).toBe(401);
    expect(verifyIdTokenMock).not.toHaveBeenCalled();
    expect(getEscrowStatusMock).not.toHaveBeenCalled();
  });

  it("returns 401 when the token is invalid", async () => {
    verifyIdTokenMock.mockRejectedValue(new Error("Invalid token"));

    const app = createApp();
    const response = await request(app)
      .get("/escrow-status/contract-abc")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(getEscrowStatusMock).not.toHaveBeenCalled();
  });
});