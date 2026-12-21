import type { Meta, StoryObj } from "@storybook/react";
import { fn } from "@storybook/test";
import { addDays, startOfDay } from "date-fns";
import { TicketListingCard } from "./TicketListingCard";

/**
 * Dates are computed relative to today so the pre-selected range is never
 * in the past (EventDatePicker disables past days).
 */
const today = startOfDay(new Date());
const upcomingRange = { from: addDays(today, 7), to: addDays(today, 10) };

const meta: Meta<typeof TicketListingCard> = {
  title: "Ticket Listing/TicketListingCard",
  component: TicketListingCard,
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
  },
  args: {
    listingId: "room_001",
    basePrice: 40.18,
    onBookingStart: fn(),
    onBookingComplete: fn(),
    onBookingError: fn(),
  },
  argTypes: {
    basePrice: { control: { type: "number", min: 0, step: 0.01 } },
    defaultGuestCount: { control: { type: "number", min: 1, max: 6 } },
    isSoldOut: { control: "boolean" },
    isLoading: { control: "boolean" },
  },
  decorators: [
    (Story) => (
      <div className="w-[420px] max-w-full p-4">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof TicketListingCard>;

/** Empty card awaiting date and guest selection. */
export const Default: Story = {};

/** Dates and guests pre-selected so the price breakdown and availability check render. */
export const WithSelectedDates: Story = {
  args: {
    defaultDateRange: upcomingRange,
    defaultGuestCount: 2,
  },
};

/** Listing no longer available: a status notice is shown and all inputs/purchase are disabled. */
export const SoldOut: Story = {
  args: {
    isSoldOut: true,
    defaultDateRange: upcomingRange,
  },
};

/** Skeleton placeholder shown while listing data loads. */
export const Loading: Story = {
  args: {
    isLoading: true,
  },
};

/** Long title and a large price to check wrapping inside the card. */
export const LongText: Story = {
  args: {
    title:
      "Reserve your seats for the Grand Symphony Orchestra Live at the Downtown Center Amphitheatre — Extended Summer Edition",
    basePrice: 1234567.89,
    defaultDateRange: upcomingRange,
    defaultGuestCount: 6,
  },
};

/** Card rendered at a common small-phone width. */
export const Mobile: Story = {
  args: {
    defaultDateRange: upcomingRange,
  },
  parameters: {
    viewport: { defaultViewport: "mobile1" },
  },
  decorators: [
    (Story) => (
      <div className="w-[320px]">
        <Story />
      </div>
    ),
  ],
};
