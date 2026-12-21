"use client"

import * as React from "react"
import { DateRange } from "react-day-picker"
import { CheckCircle, XCircle, Loader2 } from "lucide-react"
import {
  validateDateRange,
  validateQuantity,
  validateSeatNumber
} from "@/lib/booking-validation"

interface SeatAvailabilityCheckerProps {
  dateRange?: DateRange
  listingId?: string
  /** Optional seat number to validate before checking availability. */
  seatNumber?: string | number
  /** Optional ticket/guest quantity to validate. */
  quantity?: number
  /** Maximum number of seats available. */
  availableSeats?: number
  onAvailabilityChange?: (isAvailable: boolean) => void
  onValidationChange?: (isValid: boolean) => void
  className?: string
}

interface AvailabilityStatus {
  isAvailable: boolean
  isLoading: boolean
  message?: string
}

const SeatAvailabilityChecker: React.FC<SeatAvailabilityCheckerProps> = ({
  dateRange,
  listingId,
  seatNumber,
  quantity,
  availableSeats,
  onAvailabilityChange,
  onValidationChange,
  className
}) => {
  const [availability, setAvailability] = React.useState<AvailabilityStatus>({
    isAvailable: false,
    isLoading: false
  })

  const validationErrors = React.useMemo(() => {
    const errors: string[] = []

    // Missing dates use the friendly "Select dates..." state below; only
    // validate date values once the user has started selecting them.
    if (dateRange?.from || dateRange?.to) {
      errors.push(...validateDateRange(dateRange.from, dateRange.to))
    }

    if (seatNumber !== undefined) {
      errors.push(...validateSeatNumber(seatNumber, availableSeats))
    }

    if (quantity !== undefined) {
      errors.push(...validateQuantity(quantity, availableSeats))
    }

    return errors
  }, [dateRange, seatNumber, quantity, availableSeats])

  const isValid = validationErrors.length === 0

  React.useEffect(() => {
    onValidationChange?.(isValid)
  }, [isValid, onValidationChange])

  const checkAvailability = React.useCallback(async () => {
    if (!isValid) {
      setAvailability({ isAvailable: false, isLoading: false })
      onAvailabilityChange?.(false)
      return
    }

    if (!dateRange?.from || !dateRange?.to || !listingId) {
      setAvailability({ isAvailable: false, isLoading: false })
      onAvailabilityChange?.(false)
      return
    }

    setAvailability({ isAvailable: false, isLoading: true })

    try {
      // Simulate API call - replace with actual availability check
      await new Promise(resolve => setTimeout(resolve, 1000))
      
      // Mock availability logic - in real implementation, this would be an API call
      const isAvailable = Math.random() > 0.3 // 70% chance of being available
      
      const newAvailability = {
        isAvailable,
        isLoading: false,
        message: isAvailable 
          ? "Room is available for selected dates" 
          : "Room is not available for selected dates"
      }
      
      setAvailability(newAvailability)
      onAvailabilityChange?.(isAvailable)
    } catch (error) {
      setAvailability({
        isAvailable: false,
        isLoading: false,
        message: "Error checking availability"
      })
      onAvailabilityChange?.(false)
    }
  }, [dateRange, listingId, onAvailabilityChange, isValid])

  React.useEffect(() => {
    checkAvailability()
  }, [checkAvailability])

  if (!isValid) {
    return (
      <div className={className}>
        <div role="alert" className="space-y-1 text-sm text-red-600">
          {validationErrors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      </div>
    )
  }

  if (!dateRange?.from || !dateRange?.to) {
    return (
      <div className={className}>
        <div className="text-sm text-muted-foreground">
          Select dates to check availability
        </div>
      </div>
    )
  }

  return (
    <div className={className}>
      <div className="flex items-center space-x-2">
        {availability.isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span className="text-sm text-muted-foreground">Checking availability...</span>
          </>
        ) : availability.isAvailable ? (
          <>
            <CheckCircle className="h-4 w-4 text-green-600" />
            <span className="text-sm text-green-600 font-medium">
              {availability.message}
            </span>
          </>
        ) : (
          <>
            <XCircle className="h-4 w-4 text-red-600" />
            <span className="text-sm text-red-600 font-medium">
              {availability.message}
            </span>
          </>
        )}
      </div>
    </div>
  )
}

export { SeatAvailabilityChecker }
export type { SeatAvailabilityCheckerProps, AvailabilityStatus }
