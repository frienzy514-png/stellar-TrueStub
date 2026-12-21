import { useEffect, useRef, useState } from 'react';

interface EscrowActionsProps {
  onCancel: () => void | Promise<void>;
  disabled?: boolean;
}

export function EscrowActions({ onCancel, disabled = false }: EscrowActionsProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isDialogOpen) {
      confirmButtonRef.current?.focus();
    }
  }, [isDialogOpen]);

  const openDialog = () => {
    if (disabled || isCancelling) return;
    setIsDialogOpen(true);
  };

  const closeDialog = () => {
    if (isCancelling) return;
    setIsDialogOpen(false);
    cancelButtonRef.current?.focus();
  };

  const handleConfirm = async () => {
    if (isCancelling) return;
    setIsCancelling(true);
    try {
      await onCancel();
      setIsDialogOpen(false);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
    }
  };

  return (
    <div className="escrow-actions">
      <button
        ref={cancelButtonRef}
        type="button"
        className="escrow-actions__cancel"
        onClick={openDialog}
        disabled={disabled || isCancelling}
        aria-haspopup="dialog"
        aria-expanded={isDialogOpen}
      >
        Cancel escrow
      </button>

      {isDialogOpen && (
        <div
          className="escrow-actions__dialog-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <div
            className="escrow-actions__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="escrow-cancel-dialog-title"
            aria-describedby="escrow-cancel-dialog-description"
            tabIndex={-1}
            onKeyDown={handleKeyDown}
          >
            <h2 id="escrow-cancel-dialog-title">Cancel escrow?</h2>
            <p id="escrow-cancel-dialog-description">
              Cancelling this escrow will release the held funds back to the
              depositor and cannot be undone. The other party will be notified
              and the escrow will be closed.
            </p>
            <div className="escrow-actions__dialog-buttons">
              <button
                type="button"
                className="escrow-actions__dialog-cancel"
                onClick={closeDialog}
                disabled={isCancelling}
              >
                Keep escrow
              </button>
              <button
                ref={confirmButtonRef}
                type="button"
                className="escrow-actions__dialog-confirm"
                onClick={handleConfirm}
                disabled={isCancelling}
              >
                {isCancelling ? 'Cancelling…' : 'Confirm cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default EscrowActions;
