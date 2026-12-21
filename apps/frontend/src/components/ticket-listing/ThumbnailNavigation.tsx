"use client"

import { useRef, useEffect } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

interface ThumbnailNavigationProps {
  images: string[];
  currentIndex: number;
  onThumbnailClick: (index: number) => void;
  className?: string;
}

export default function ThumbnailNavigation({
  images,
  currentIndex,
  onThumbnailClick,
  className = '',
}: ThumbnailNavigationProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeThumbnailRef = useRef<HTMLButtonElement>(null);
  const thumbnailRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Auto-scroll to keep active thumbnail in view
  useEffect(() => {
    const container = containerRef.current;
    const activeThumbnail = activeThumbnailRef.current;

    if (!container || !activeThumbnail) return;

    const containerRect = container.getBoundingClientRect();
    const thumbnailRect = activeThumbnail.getBoundingClientRect();
    const containerCenter = containerRect.left + containerRect.width / 2;
    const thumbnailCenter = thumbnailRect.left + thumbnailRect.width / 2;
    const scrollOffset = thumbnailCenter - containerCenter;

    if (typeof container.scrollBy === 'function') {
      container.scrollBy({
        left: scrollOffset,
        behavior: 'smooth',
      });
    } else {
      container.scrollLeft += scrollOffset;
    }
  }, [currentIndex]);

  if (images.length <= 1) return null;

  const selectAndFocus = (index: number) => {
    onThumbnailClick(index);
    thumbnailRefs.current[index]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        selectAndFocus((index - 1 + images.length) % images.length);
        break;
      case 'ArrowRight':
        e.preventDefault();
        selectAndFocus((index + 1) % images.length);
        break;
      case 'Home':
        e.preventDefault();
        selectAndFocus(0);
        break;
      case 'End':
        e.preventDefault();
        selectAndFocus(images.length - 1);
        break;
    }
  };

  return (
    <div className={cn("w-full mt-2", className)}>
      <div
        ref={containerRef}
        className="flex space-x-2 overflow-x-auto py-2 scrollbar-hide"
        role="tablist"
        aria-label="Image thumbnails"
        aria-orientation="horizontal"
      >
        {images.map((src, index) => {
          const isCurrent = index === currentIndex;
          return (
            <button
              key={index}
              type="button"
              ref={(node) => {
                thumbnailRefs.current[index] = node;
                if (isCurrent) {
                  activeThumbnailRef.current = node;
                }
              }}
              onClick={() => onThumbnailClick(index)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                "relative flex-shrink-0 w-16 h-16 md:w-20 md:h-20 rounded-md overflow-hidden border-2 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                isCurrent
                  ? "border-primary scale-105"
                  : "border-transparent hover:border-gray-300 hover:scale-105"
              )}
              aria-label={`View image ${index + 1} of ${images.length}${isCurrent ? ' (current)' : ''}`}
              aria-selected={isCurrent}
              role="tab"
              tabIndex={isCurrent ? 0 : -1}
            >
              <Image
                src={src}
                alt=""
                fill
                className="object-cover"
                sizes="(max-width: 768px) 4rem, 5rem"
              />
              {isCurrent && (
                <div className="absolute inset-0 bg-black/20" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
