"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Event } from "@/types/event.entity";
import { eventsMockData } from "@/components/ticket-events/mocks/events.mock";
import EventCard from "./EventCard";

interface EventGridProps {
  /** Debounced search query used to filter events (#760). */
  query?: string;
}

export default function EventGrid({ query = "" }: EventGridProps) {
  const [events, setEvents] = useState<Event[]>(eventsMockData);

  const toggleFavorite = (id: number) => {
    setEvents(
      events.map((event) =>
        event.id === id ? { ...event, isFavorite: !event.isFavorite } : event,
      ),
    );
  };

  const trimmedQuery = query.trim().toLowerCase();
  const visibleEvents = trimmedQuery
    ? events.filter(
        (event) =>
          event.name.toLowerCase().includes(trimmedQuery) ||
          event.location.toLowerCase().includes(trimmedQuery),
      )
    : events;

  return (
    <>
      <div className="flex justify-end mb-4">
        <Button variant="link" className="text-blue-500">
          View all
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {visibleEvents.map((event) => (
          <EventCard
            key={event.id}
            event={event}
            onToggleFavorite={toggleFavorite}
          />
        ))}
      </div>

      {visibleEvents.length === 0 && (
        <p className="text-sm text-gray-500 mt-4">
          No events match your search.
        </p>
      )}
    </>
  );
}
