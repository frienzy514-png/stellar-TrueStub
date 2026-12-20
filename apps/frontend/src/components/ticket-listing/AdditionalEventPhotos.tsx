"use client";
import Image from "next/image";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";

interface AditionalEventPhotosProps {
  images: string[];
  className?: string;
  onImageClick?: (index: number) => void;
}

const AditionalEventPhotos = ({
  images = [
    "/placeholder.svg?height=200&width=200",
    "/placeholder.svg?height=200&width=200",
    "/placeholder.svg?height=200&width=200",
  ],
  className = "",
  onImageClick,
}: AditionalEventPhotosProps) => {
  // Tracks which previews failed to load so we can fall back instead of
  // rendering a broken image (#759).
  const [failed, setFailed] = useState<Record<number, boolean>>({});

  return (
    <Card className={`border-none shadow-none h-full ${className}`}>
      <CardContent className="p-0 h-full">
        <div className="flex flex-col gap-2 h-full justify-between">
          {images.slice(0, 3).map((image, index) => (
            <button
              key={index}
              type="button"
              aria-label={`Open event photo ${index + 1}`}
              onClick={() => onImageClick && onImageClick(index)}
              className="relative overflow-hidden rounded-lg border flex-1 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
              style={{ height: "calc(33.33% - 0.5rem)" }}
            >
              <Image
                src={failed[index] || !image ? "/placeholder.svg" : image}
                alt={`Room view ${index + 1}`}
                fill
                className="object-cover"
                onError={() =>
                  setFailed((prev) => ({ ...prev, [index]: true }))
                }
              />
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

export default AditionalEventPhotos;
