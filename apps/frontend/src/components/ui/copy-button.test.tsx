import { act, fireEvent, render, screen } from "@testing-library/react";
import { CopyButton, writeToClipboard } from "./copy-button";

describe("CopyButton", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("copies the full value and shows visible feedback", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<CopyButton value="CONTRACT_FULL_ID_1234567890" label="Copy contract ID" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy contract ID" }));
    });

    expect(writeText).toHaveBeenCalledWith("CONTRACT_FULL_ID_1234567890");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("falls back to execCommand when the Clipboard API is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const execCommand = jest.fn().mockReturnValue(true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });

    await expect(writeToClipboard("ESCROW_ID_ABC")).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("announces failure when both copy paths fail", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: jest.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    Object.defineProperty(document, "execCommand", {
      value: jest.fn().mockReturnValue(false),
      configurable: true,
    });

    render(<CopyButton value="ID" label="Copy ID" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy ID" }));
    });

    expect(await screen.findByText("Copy failed")).toBeInTheDocument();
  });
});
