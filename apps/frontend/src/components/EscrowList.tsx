'use client';

import { useQuery } from '@apollo/client/react';
import { GET_ESCROW_TRANSACTIONS } from '@/graphql/queries/escrow-queries';

export function EscrowList() {
  const { data, loading, error } = useQuery(GET_ESCROW_TRANSACTIONS, {
    variables: { limit: 20 }
  });

  if (loading) return <div>Loading escrows...</div>;
  if (error) return <div>Error: {error.message}</div>;

  const escrows = (data as any)?.escrow_transactions ?? [];

  if (escrows.length === 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-gray-300 p-8 text-center"
      >
        <h3 className="text-lg font-semibold">No escrows yet</h3>
        <p className="text-sm text-gray-600">
          You don&apos;t have any escrow transactions. Browse listings to start a new escrow.
        </p>
        <a
          href="/listings"
          className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          Browse listings
        </a>
      </div>
    );
  }

  return (
    <div>
      {escrows.map((escrow: any) => (
        <div key={escrow.id}>
          <h3>Contract: {escrow.contract_id}</h3>
          <p>Created: {new Date(escrow.created_at).toLocaleDateString()}</p>
          <p>Users: {escrow.escrow_transaction_users.length}</p>
          {escrow.escrow_transaction_users.map((user: any) => (
            <span key={user.id} className={`status-${user.funding_status}`}>
              {user.funding_status}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
