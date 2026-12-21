"use client";

import { ArrowUpDown, Briefcase, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Sort options for the listings table (#754). */
export type ListingSortOption =
  | "newest"
  | "oldest"
  | "price-asc"
  | "price-desc";
export type PriceRangeFilter = "all" | "under_3000" | "3000_5000" | "over_5000";
export type StatusTableFilter = "all" | "available" | "unavailable";

interface ListingTableFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  promotedOnly: boolean;
  onPromotedOnlyChange: (value: boolean) => void;
  priceRange: PriceRangeFilter;
  onPriceRangeChange: (value: PriceRangeFilter) => void;
  statusFilter: StatusTableFilter;
  onStatusFilterChange: (value: StatusTableFilter) => void;
  sortOption: ListingSortOption;
  onSortChange: (value: ListingSortOption) => void;
  /** Called when the user clears every active filter/sort control. */
  onReset: () => void;
}

export function ListingTableFilters({
  searchQuery,
  onSearchChange,
  promotedOnly,
  onPromotedOnlyChange,
  priceRange,
  onPriceRangeChange,
  statusFilter,
  onStatusFilterChange,
  sortOption,
  onSortChange,
  onReset,
}: ListingTableFiltersProps) {
  const hasActiveControls =
    Boolean(searchQuery.trim()) ||
    promotedOnly ||
    priceRange !== "all" ||
    statusFilter !== "all" ||
    sortOption !== "newest";

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-end">
      <div className="relative min-w-[200px] flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search anything..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-9"
          aria-label="Search listings"
        />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <Checkbox
            id="promoted-only"
            checked={promotedOnly}
            onCheckedChange={(v) => onPromotedOnlyChange(v === true)}
          />
          <Label htmlFor="promoted-only" className="cursor-pointer text-sm font-normal">
            Promoted
          </Label>
        </div>

        <div className="flex min-w-[160px] items-center gap-2">
          <Briefcase className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <Select value={priceRange} onValueChange={(v) => onPriceRangeChange(v as PriceRangeFilter)}>
            <SelectTrigger className="w-[160px]" aria-label="Price range">
              <SelectValue placeholder="Price range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All prices</SelectItem>
              <SelectItem value="under_3000">Under $3,000</SelectItem>
              <SelectItem value="3000_5000">$3,000 – $5,000</SelectItem>
              <SelectItem value="over_5000">Over $5,000</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-w-[140px] items-center gap-2">
          <span className="text-lg" aria-hidden>
            🏷
          </span>
          <Select value={statusFilter} onValueChange={(v) => onStatusFilterChange(v as StatusTableFilter)}>
            <SelectTrigger className="w-[160px]" aria-label="Occupancy status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="available">Available</SelectItem>
              <SelectItem value="unavailable">Unavailable</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-w-[160px] items-center gap-2">
          <ArrowUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <Select value={sortOption} onValueChange={(v) => onSortChange(v as ListingSortOption)}>
            <SelectTrigger className="w-[180px]" aria-label="Sort listings">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="price-asc">Price: low to high</SelectItem>
              <SelectItem value="price-desc">Price: high to low</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onReset}
          disabled={!hasActiveControls}
        >
          Clear filters
        </Button>
      </div>
    </div>
  );
}
