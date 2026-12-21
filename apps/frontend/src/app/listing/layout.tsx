import type { Metadata } from "next";
import { STUB_EVENTS } from "@/lib/mockData/events";
import { SITE_DESCRIPTION } from "@/lib/metadata/site";

// Listing detail SEO metadata — Issue #755.
//
// listing/page.tsx is a client component ("use client"), so it cannot export
// metadata; this server layout owns it instead, mirroring the pattern in
// app/rent/[id]/layout.tsx. The mock listing shape below matches the data the
// page renders today — swap STUB_EVENTS for the Hasura listing query when the
// page is wired to real data.

interface ListingSeoInput {
  name?: string;
  address?: string;
  price?: number;
  eventDate?: string;
  images?: readonly string[];
}

const LISTING_PATH = "/listing";

function formatEventDate(eventDate?: string): string {
  if (!eventDate) return "";
  const parsed = new Date(eventDate);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Builds listing metadata with safe fallbacks: every missing field degrades to
 * generic copy instead of rendering "undefined" into title/description tags.
 */
export function buildListingMetadata(listing: ListingSeoInput | undefined): Metadata {
  const name = listing?.name?.trim() || "Ticket listing";
  const address = listing?.address?.trim();
  const eventDate = formatEventDate(listing?.eventDate);
  const price =
    typeof listing?.price === "number" && Number.isFinite(listing.price)
      ? `${listing.price} USDC`
      : undefined;

  const title = `${name} — verified resale tickets`;
  const details = [eventDate, address, price].filter(Boolean).join(" · ");
  const description = details
    ? `${details}. Funds stay in Stellar escrow until your ticket is transferred.`
    : SITE_DESCRIPTION;

  const coverImage = listing?.images?.[0];
  const images = coverImage ? [{ url: coverImage, alt: name }] : undefined;

  return {
    title,
    description,
    alternates: { canonical: LISTING_PATH },
    openGraph: {
      type: "website",
      url: LISTING_PATH,
      title,
      description,
      ...(images && { images }),
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title,
      description,
      ...(images && { images }),
    },
  };
}

// The detail page currently renders a single mock listing; fall back to the
// generic metadata above when that fixture is unavailable.
export const metadata: Metadata = buildListingMetadata(STUB_EVENTS[0]);

export default function ListingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
