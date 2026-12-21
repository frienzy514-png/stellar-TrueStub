"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer"
import { CheckCircle2, Info, Lock, MapPin } from "lucide-react"
import { formatCurrency } from "@/utils/format"
import { toast } from "sonner"

export type RoomPaymentInfo = {
  priceLabel: string
  locationTag: string
  propertyTitle: string
  monthlyAmount: number
  occupancyTaxes: number
  totalPerMonth: number
  depositAmount: number
  billingDescription: string
  depositStatusText: string
  rentalStatusText: string
  refundAmount: number
  refundAsset: string
  refundDestination: string
}

type TicketPaymentDrawerProps = {
  info: RoomPaymentInfo
}

/**
 * Layout helpers shared by every drawer step (issue #752).
 * - stepClass: caps the step to the drawer's visible height (85dvh minus the
 *   grab handle) and lays it out as a column.
 * - bodyClass: the scrollable region; overflow-x is clipped so long values
 *   can never push the drawer wider than the viewport.
 * - footerClass: pinned action area with iOS safe-area padding.
 * - rowClass/amountClass: label/value rows that wrap instead of overflowing
 *   when labels or formatted prices are long.
 */
const stepClass = "flex max-h-[calc(85dvh-1.75rem)] w-full min-w-0 flex-col"
const bodyClass = "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-4"
const footerClass = "shrink-0 bg-white px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
const rowClass = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"
const amountClass = "min-w-0 break-words text-right tabular-nums"

const TicketPaymentDrawer = ({ info }: TicketPaymentDrawerProps) => {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<"billing" | "status" | "refundConfirm">("billing")
  const [refundConfirmed, setRefundConfirmed] = useState(false)

  useEffect(() => {
    if (!open) {
      const id = setTimeout(() => {
        setStep("billing")
        setRefundConfirmed(false)
      }, 200)
      return () => clearTimeout(id)
    }
  }, [open])

  const handlePay = () => {
    setStep("status")
    toast.success(`Payment started for ${info.propertyTitle}`, {
      id: `payment-success-${info.propertyTitle}`,
      description: `Your deposit of ${formatCurrency(info.depositAmount)} is now held in TrueStub escrow. Next: review the deposit status below.`
    })
  }

  const handleRefundConfirm = () => {
    if (!refundConfirmed) return
    // Only fires the refund-claim request after the user has explicitly
    // confirmed the exact amount/asset/destination shown in the step above.
    setStep("status")
    toast.success(`Refund claim submitted for ${info.propertyTitle}`, {
      description: `${formatCurrency(info.refundAmount, info.refundAsset)} will be returned to ${info.refundDestination}.`
    })
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <Button className="max-w-full truncate bg-blue-600 hover:bg-blue-700 text-white">
          {info.priceLabel}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        {/*
          Each step is a column whose body scrolls and whose action footer is
          pinned, so the primary action stays reachable on short/narrow
          viewports. The height accounts for the drawer's 85% cap and handle.
        */}
        {step === "billing" && (
          <div className={stepClass}>
            <div className={bodyClass}>
              <div className="px-4 pb-4 space-y-1">
                <span className="inline-flex max-w-full items-center gap-2 text-xs text-blue-700 bg-blue-100 px-2 py-1 rounded-lg">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">{info.locationTag}</span>
                </span>
                <h2 className="text-xl sm:text-2xl font-semibold break-words">{info.propertyTitle}</h2>
              </div>
              <div className="w-full h-[0.5px] bg-[#BDBDBD]"></div>
              <div className="py-4 px-4">
                <h3 className="font-semibold">Billing payment</h3>
                <dl className="mt-3 space-y-2">
                  <div className={rowClass}>
                    <dt className="min-w-0">Amount per month</dt>
                    <dd className={amountClass}>{formatCurrency(info.monthlyAmount)}</dd>
                  </div>
                  <div className={rowClass}>
                    <dt className="min-w-0">Occupancy taxes</dt>
                    <dd className={amountClass}>{formatCurrency(info.occupancyTaxes)}</dd>
                  </div>
                </dl>
                <p className="mt-4 text-sm text-gray-500 break-words">{info.billingDescription}</p>
              </div>

              <div className="w-full h-[0.5px] bg-[#BDBDBD]"></div>
              <Card className="border-none py-2 !shadow-none">
                <CardContent className="px-4 py-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="min-w-0 break-words text-blue-600 font-semibold text-lg">
                      {formatCurrency(info.totalPerMonth)}/ month
                    </span>
                    <span className="min-w-0 break-words text-gray-600 text-sm">
                      Deposit: {formatCurrency(info.depositAmount)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className={`${footerClass} rounded-t-2xl shadow-[0_-5px_20px_0_#00000012]`}>
              <Button className="w-full bg-blue-600 hover:bg-blue-700" onClick={handlePay}>
                Pay
              </Button>
            </div>
          </div>
        )}

        {step === "status" && (
          <div className={stepClass}>
            <div className={`${bodyClass} px-4 space-y-4`}>
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex min-w-0 max-w-full items-center gap-2 text-xs text-blue-700 bg-blue-100 px-2 py-1 rounded-full">
                  <span className="min-w-0 break-words">{info.propertyTitle}</span>
                </span>
                <div className="shrink-0 text-blue-600"><Info className="h-5 w-5" aria-hidden="true" /></div>
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold">Deposit status</h2>

              <div>
                <div className="space-y-2">
                  <h3 className="font-semibold">Deposit</h3>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-100 p-4">
                    <p className="min-w-0 flex-1 text-sm text-gray-600 break-words">{info.depositStatusText}</p>
                    <CheckCircle2 className="h-8 w-8 shrink-0 text-green-600" aria-hidden="true" />
                  </div>
                </div>

                <div className="flex flex-col py-4 sm:py-6 items-center">
                  <svg className="h-20 w-auto sm:h-[109px]" width="32" height="109" viewBox="0 0 32 109" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M8 101C8 105.418 11.5817 109 16 109C20.4183 109 24 105.418 24 101C24 96.5817 20.4183 93 16 93C11.5817 93 8 96.5817 8 101ZM16 72H14.5V101H16H17.5V72H16Z" fill="#2563eb"/>
                    <path d="M7 8C7 12.4183 10.5817 16 15 16C19.4183 16 23 12.4183 23 8C23 3.58172 19.4183 -1.93129e-07 15 0C10.5817 1.93129e-07 7 3.58172 7 8ZM15 8L13.5 8L13.5 41L15 41L16.5 41L16.5 8L15 8Z" fill="#2563eb"/>
                    <path d="M28 54.5H26V48.5C26 44.088 22.412 40.5 18 40.5H14C9.588 40.5 6 44.088 6 48.5H10C10 46.294 11.794 44.5 14 44.5H18C20.206 44.5 22 46.294 22 48.5V54.5H16H4C2.9 54.5 2 55.4 2 56.5V70.5C2 71.6 2.9 72.5 4 72.5H28C29.1 72.5 30 71.6 30 70.5V56.5C30 55.4 29.1 54.5 28 54.5ZM18 65.962V67.5C18 68.6 17.1 69.5 16 69.5C14.9 69.5 14 68.6 14 67.5V65.962C12.806 65.268 12 63.982 12 62.5C12 60.294 13.794 58.5 16 58.5C18.206 58.5 20 60.294 20 62.5C20 63.982 19.194 65.268 18 65.962Z" fill="#2563eb"/>
                  </svg>
                </div>

                <div className="space-y-2">
                  <h3 className="font-semibold">Rental time</h3>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-100 p-4">
                    <p className="min-w-0 flex-1 text-sm text-gray-600 break-words">{info.rentalStatusText}</p>
                    <CheckCircle2 className="h-8 w-8 shrink-0 text-green-600" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>

            <div className={`${footerClass} space-y-2`}>
              <Button variant="outline" className="w-full" onClick={() => setStep("refundConfirm")}>Claim refund</Button>
              <Button variant="outline" className="w-full" onClick={() => setOpen(false)}>Close</Button>
            </div>
          </div>
        )}

        {step === "refundConfirm" && (
          <div className={stepClass}>
            <div className={`${bodyClass} px-4 space-y-4`}>
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex min-w-0 max-w-full items-center gap-2 text-xs text-blue-700 bg-blue-100 px-2 py-1 rounded-full">
                  <span className="min-w-0 break-words">{info.propertyTitle}</span>
                </span>
                <div className="shrink-0 text-blue-600"><Info className="h-5 w-5" aria-hidden="true" /></div>
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold">Confirm refund</h2>
              <p className="text-sm text-gray-500">
                Please review the exact refund details below. This action submits an on-chain transaction and cannot be undone.
              </p>

              <dl className="space-y-2">
                <div className={`${rowClass} rounded-xl bg-gray-100 p-4`}>
                  <dt className="text-gray-600">Amount</dt>
                  <dd className={`${amountClass} font-semibold`}>{formatCurrency(info.refundAmount, info.refundAsset)}</dd>
                </div>
                <div className={`${rowClass} rounded-xl bg-gray-100 p-4`}>
                  <dt className="text-gray-600">Asset</dt>
                  <dd className={`${amountClass} font-semibold`}>{info.refundAsset}</dd>
                </div>
                <div className={`${rowClass} rounded-xl bg-gray-100 p-4`}>
                  <dt className="text-gray-600">Destination</dt>
                  <dd className="min-w-0 font-semibold break-all text-right sm:max-w-[60%]">{info.refundDestination}</dd>
                </div>
              </dl>

              <label className="flex items-start gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  className="mt-1 shrink-0"
                  checked={refundConfirmed}
                  onChange={(e) => setRefundConfirmed(e.target.checked)}
                />
                <span>I confirm the refund amount, asset and destination above are correct.</span>
              </label>
            </div>

            <div className={`${footerClass} space-y-2`}>
              <Button
                className="w-full bg-blue-600 hover:bg-blue-700"
                disabled={!refundConfirmed}
                onClick={handleRefundConfirm}
              >
                Confirm refund
              </Button>
              <Button variant="outline" className="w-full" onClick={() => setStep("status")}>Cancel</Button>
            </div>
          </div>
        )}
      </DrawerContent>
    </Drawer>
  )
}

export default TicketPaymentDrawer


