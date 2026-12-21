"use client";

import React from "react";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";

interface InvoiceHeaderProps {
  invoiceNumber: string;
  status: string;
}

export const InvoiceHeader = ({ invoiceNumber, status }: InvoiceHeaderProps) => {
  return (
    <div className="flex items-center gap-4 mb-8">
      <div className="flex items-center gap-2 min-w-0">
        <h1 className="text-3xl font-bold text-gray-900 tracking-tight break-all">
          {invoiceNumber}
        </h1>
        <CopyButton
          value={invoiceNumber}
          label="Copy invoice ID"
          className="shrink-0"
        />
      </div>
      <Badge
        className="bg-rose-500 hover:bg-rose-600 text-white border-transparent px-4 py-1.5 rounded-full text-sm font-medium capitalize shrink-0"
      >
        {status}
      </Badge>
    </div>
  );
};
