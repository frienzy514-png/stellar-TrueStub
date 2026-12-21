'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { BellRing, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSavedSearchStore } from '@/core/store/data/saved-searches.store';
import type { SavedSearch } from '@/lib/listing-alerts-api';

export default function SavedSearchesPage() {
  const { searches, addSearch, removeSearch } = useSavedSearchStore();
  const [eventName, setEventName] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [section, setSection] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = eventName.trim();
    if (!name) return;
    const price = Number(maxPrice);
    const payload = {
      eventName: name,
      maxPrice: maxPrice && price > 0 ? price : undefined,
      section: section.trim() || undefined,
    };
    setEventName('');
    setMaxPrice('');
    setSection('');
    void addSearch(payload).catch((error) => {
      toast.error(
        error instanceof Error ? error.message : 'Saved search could not be synced.',
      );
    });
  };

  const handleRemove = (search: SavedSearch) => {
    void removeSearch(search.id).catch((error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not delete saved search. It remains active.',
      );
    });
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold">Saved searches</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Get notified when a new listing matches an event, price ceiling and section.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="border rounded-xl p-4 bg-card grid gap-3 sm:grid-cols-4">
        <Input
          aria-label="Event name"
          placeholder="Event (e.g. Coldplay)"
          value={eventName}
          onChange={(e) => setEventName(e.target.value)}
          required
          className="sm:col-span-2"
        />
        <Input
          aria-label="Max price in USDC"
          type="number"
          min={1}
          placeholder="Max price (USDC)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
        />
        <Input
          aria-label="Section preference"
          placeholder="Section (optional)"
          value={section}
          onChange={(e) => setSection(e.target.value)}
        />
        <Button type="submit" className="sm:col-span-4 sm:justify-self-start">
          <BellRing className="h-4 w-4 mr-2" />
          Save search &amp; alert me
        </Button>
      </form>

      {searches.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-10">
          No saved searches yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {searches.map((s) => (
            <li key={s.id} className="border rounded-xl p-4 bg-card flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold truncate">{s.eventName}</p>
                <p className="text-xs text-muted-foreground">
                  {s.maxPrice ? `Under ${s.maxPrice.toLocaleString()} USDC` : 'Any price'}
                  {' · '}
                  {s.section || 'Any section'}{s.syncError ? ` · Sync issue: ${s.syncError}` : ''}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Delete saved search for ${s.eventName}`}
                onClick={() => handleRemove(s)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
