import React, { useEffect, useRef } from 'react';

export interface CancelEscrowDialogProps {
  open: boolean;
  escrowId?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isSubmitting?: boolean;
}

/**
 * Confirmation dialog shown before cancelling an escrow.
 *
 * Keyboard accessible:
 * - Focus is moved into the dialog when it opens.
 * - Enter/Space activate the focused button (native button behavior).
 * - Escape dismisses the dialog without confirming.
 */
export const CancelEscrowDialog: React.FC<CancelEscrowDialogProps> = ({
  open,
  escrowId,
  onConfirm,
  onCancel,
  isSubmitting = false,
}) => {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelButtonRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!isSubmitting) {
          onCancel();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onCancel();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cancel-escrow-dialog-title"
        aria-describedby="cancel-escrow-dialog-description"
        className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
      >
        <h2
          id="cancel-escrow-dialog-title"
          className="text-lg font-semibold text-gray-900"
        >
          Cancel escrow{escrowId ? ` #${escrowId}` : ''}?
        </h2>
        <p
          id="cancel-escrow-dialog-description"
          className="mt-2 text-sm text-gray-600"
        >
          Cancelling this escrow is permanent. Any funds currently held in
          escrow will be released back to the depositor, and the escrow can no
          longer be completed or disputed. This action cannot be undone.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:opacity-50"
          >
            Keep escrow
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-400 disabled:opacity-50"
          >
            {isSubmitting ? 'Cancelling…' : 'Confirm cancellation'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CancelEscrowDialog;
