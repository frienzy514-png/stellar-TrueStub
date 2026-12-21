"use client"

import Image from "next/image"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { MapPin, Bed, Bath } from "lucide-react"
import { formatCurrency } from "@/utils/format"
import {
  TicketListingDetailsCard,
  AmenitiesCard,
  LocationCard,
  HostCard,
  PolicyCard
} from "./cards"

export interface TicketListingPaymentInfo {
  priceLabel?: string
  locationTag?: string
  propertyTitle?: string
  monthlyAmount?: number
  occupancyTaxes?: number
  totalPerMonth?: number
  depositAmount?: number
  billingDescription?: string
  depositStatusText?: string
  rentalStatusText?: string
}

export interface TicketListingDetailsInfo {
  eventName: string
  address?: string
  beds?: number
  baths?: number
  mapImageSrc?: string
  detailsDescription?: string
  payment?: TicketListingPaymentInfo
}

interface TicketListingDetailsProps {
  info?: TicketListingDetailsInfo
  isLoading?: boolean
}

const TicketListingDetails = ({ info, isLoading = false }: TicketListingDetailsProps) => {
  // If info is provided, use the simple card layout
  if (info) {
    // Missing optional fields fall back to neutral placeholders instead of
    // rendering "undefined" or throwing.
    const payment = info.payment ?? {}
    const formattedMonthlyAmount = formatCurrency(payment.monthlyAmount)
    const formattedOccupancyTaxes = formatCurrency(payment.occupancyTaxes)
    const formattedTotalPerMonth = formatCurrency(payment.totalPerMonth)
    const formattedDepositAmount = formatCurrency(payment.depositAmount)

    return (
      <Card className="w-full border-none shadow-none">
        <CardContent className="p-0">
          <div className="space-y-4">
            {/* Event Name and Price */}
            <div className="relative">
              <h2 className="text-2xl font-semibold">{info.eventName}</h2>
              <div className="absolute top-0 right-3">
                <Button className="bg-blue-600 hover:bg-blue-700 text-white">
                  {info.payment.priceLabel || formattedMonthlyAmount}
                </Button>
              </div>
            </div>

            {/* Payment Summary */}
            <div className="grid grid-cols-2 gap-2 text-sm text-gray-600" data-testid="payment-summary">
              <span>Monthly amount</span>
              <span className="text-right font-medium text-gray-900">{formattedMonthlyAmount}</span>
              <span>Occupancy taxes</span>
              <span className="text-right font-medium text-gray-900">{formattedOccupancyTaxes}</span>
              <span>Total per month</span>
              <span className="text-right font-medium text-gray-900">{formattedTotalPerMonth}</span>
              <span>Deposit</span>
              <span className="text-right font-medium text-gray-900">{formattedDepositAmount}</span>
            </div>

            {/* Location */}
            <div className="flex items-center space-x-2">
              <div className="flex items-center justify-center w-6 h-6 rounded-full bg-blue-100 text-blue-600">
                <MapPin className="w-3 h-3" />
              </div>
              <span className="text-sm text-gray-600" data-testid="listing-address">
                {info.address || "Location to be announced"}
              </span>
            </div>

            {/* Amenities */}
            <div className="flex space-x-4" data-testid="amenities-summary">
              <div className="flex items-center space-x-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full bg-blue-100 text-blue-600">
                  <Bed className="w-3 h-3" />
                </div>
                <span className="text-sm text-gray-600">{info.beds ?? 0} bed</span>
              </div>
              <div className="flex items-center space-x-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full bg-blue-100 text-blue-600">
                  <Bath className="w-3 h-3" />
                </div>
                <span className="text-sm text-gray-600">{info.baths ?? 0} bathroom</span>
              </div>
            </div>

            {/* Event Details and Map - Two Column Layout */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
              {/* Event Details */}
              <div>
                <h3 className="font-semibold text-lg mb-2">Event details</h3>
                <p className="text-sm text-gray-600">
                  {info.detailsDescription || "No additional event details provided."}
                </p>
              </div>

              {/* Map */}
              {info.mapImageSrc ? (
                <div className="relative h-32 overflow-hidden rounded-md">
                  <Image
                    src={info.mapImageSrc}
                    alt="Event location map"
                    fill
                    className="object-cover"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  // Otherwise use the card-based layout
  const handleBookNow = () => {
    // Handled by the purchase flow wrapper.
  }

  const handleContactHost = () => {
    // Handled by the contact-host modal wrapper.
  }

  const handleGetDirections = () => {
    // Handled by the map integration wrapper.
  }

  const handleViewOnMap = () => {
    // Handled by the map integration wrapper.
  }

  return (
    <div className="space-y-6">
      {/* Main Room Details */}
      <TicketListingDetailsCard
        isLoading={isLoading}
        onBookNow={handleBookNow}
      />

      {/* Amenities */}
      <AmenitiesCard isLoading={isLoading} />

      {/* Location */}
      <LocationCard
        isLoading={isLoading}
        onGetDirections={handleGetDirections}
        onViewOnMap={handleViewOnMap}
      />

      {/* Host Information */}
      <HostCard
        isLoading={isLoading}
        onContactHost={handleContactHost}
      />

      {/* Policies and Rules */}
      <PolicyCard isLoading={isLoading} />
    </div>
  )
}

export default TicketListingDetails
export type { TicketListingPaymentInfo }
