"use client";

import { useState } from "react";
import EventGrid from "./EventGrid";
import SearchFilters from "./SearchFilters";

export default function TicketPurchaseContainer() {
  const [query, setQuery] = useState("");

  return (
    <div className="p-6 w-full">
      <h1 className="text-2xl font-semibold mb-4">Find an event</h1>

      {/* Search and Filters */}
      <SearchFilters onQueryChange={setQuery} />

      {/* Event Grid */}
      <EventGrid query={query} />
    </div>
  );
}
