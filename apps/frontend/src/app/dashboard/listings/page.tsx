import { Suspense } from "react";
import { MyListingsTable } from "@/components/dashboard/listings/MyListingsTable";

// Suspense boundary for useSearchParams inside MyListingsTable (#754).
export default function ListingsPage() {
  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <MyListingsTable />
      </Suspense>
    </div>
  );
}
