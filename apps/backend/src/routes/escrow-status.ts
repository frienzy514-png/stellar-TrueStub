import { Router, type Request, type Response } from "express";
import { HasuraService } from "../services/hasura.service";

const CONTRACT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const escrowStatusRouter = Router();

escrowStatusRouter.get(
  "/:contractId/status",
  async (req: Request, res: Response) => {
    const contractId = req.params.contractId;

    if (typeof contractId !== "string" || !CONTRACT_ID_PATTERN.test(contractId)) {
      return res.status(400).json({
        error: "INVALID_CONTRACT_ID",
        message: "A valid contract ID is required.",
      });
    }

    try {
      const escrowStatus = await HasuraService.getEscrowStatusByContractId(
        contractId,
      );

      if (!escrowStatus) {
        return res.status(404).json({
          error: "ESCROW_NOT_FOUND",
          message: "Escrow not found.",
        });
      }

      return res.status(200).json(escrowStatus);
    } catch (error) {
      console.error("Failed to fetch escrow status by contract ID", error);
      return res.status(502).json({
        error: "ESCROW_STATUS_UNAVAILABLE",
        message: "Unable to retrieve escrow status at this time.",
      });
    }
  },
);

export default escrowStatusRouter;