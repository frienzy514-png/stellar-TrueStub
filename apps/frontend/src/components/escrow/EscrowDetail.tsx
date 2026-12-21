import { useEffect, useRef, useState } from 'react';

interface EscrowDetailProps {
  escrowId: string;
  onCancel?: (escrowId: string) => Promise<void> | void;
}

export default function EscrowDetail({ escrowId, onCancel }: EscrowDetailProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isConfirmOpen) return;
    confirmButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsConfirmOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isConfirmOpen]);

  const handleConfirmCancel = async () => {
    if (isCancelling) return;
    setIsCancelling(true);
    try {
      await onCancel?.(escrowId);
      setIsConfirmOpen(false);
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <section aria-label="Escrow details">
      <button
        type="button"
        onClick={() => setIsConfirmOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={isConfirmOpen}
      >
        Cancel escrow
      </button>

      {isConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="escrow-cancel-title"
          aria-describedby="escrow-cancel-description"
        >
          <h2 id="escrow-cancel-title">Cancel escrow?</h2>
          <p id="escrow-cancel-description">
            Cancelling this escrow will stop the transaction and release any
            reserved funds back to the buyer. This action cannot be undone.
          </p>
          <div>
            <button
              type="button"
              onClick={() => setIsConfirmOpen(false)}
              disabled={isCancelling}
            >
              Keep escrow
            </button>
            <button
              ref={confirmButtonRef}
              type="button"
              onClick={handleConfirmCancel}
              disabled={isCancelling}
            >
              {isCancelling ? 'Cancelling…' : 'Confirm cancellation'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
