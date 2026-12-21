"use client"

import { useState, useCallback, useEffect } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ImageCarouselProps {
  images: string[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
  className?: string;
  imageClassName?: string;
}

export default function ImageCarousel({
  images,
  currentIndex,
  onIndexChange,
  className = '',
  imageClassName = '',
}: ImageCarouselProps) {
  const [touchStart, setTouchStart] = useState(0);
  const [touchEnd, setTouchEnd] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const goToPrevious = useCallback(() => {
    if (!images.length) return;
    onIndexChange((currentIndex - 1 + images.length) % images.length);
  }, [currentIndex, images.length, onIndexChange]);

  const goToNext = useCallback(() => {
    if (!images.length) return;
    onIndexChange((currentIndex + 1) % images.length);
  }, [currentIndex, images.length, onIndexChange]);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (touchStart - touchEnd > 50) {
      // Swipe left
      goToNext();
    }

    if (touchStart - touchEnd < -50) {
      // Swipe right
      goToPrevious();
    }
  };

  // Keyboard navigation is scoped to the carousel so arrow keys do not hijack
  // the rest of the page.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (images.length <= 1) return;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        goToPrevious();
        break;
      case 'ArrowRight':
        e.preventDefault();
        goToNext();
        break;
      case 'Home':
        e.preventDefault();
        onIndexChange(0);
        break;
      case 'End':
        e.preventDefault();
        onIndexChange(images.length - 1);
        break;
    }
  };

  // Preload next and previous images
  useEffect(() => {
    if (images.length <= 1) return;

    const preloadImages = [
      images[(currentIndex - 1 + images.length) % images.length],
      images[(currentIndex + 1) % images.length],
    ];

    preloadImages.forEach((src) => {
      const img = new window.Image();
      img.src = src;
    });
  }, [currentIndex, images]);

  if (!images.length) return null;

  const safeIndex = Math.min(Math.max(currentIndex, 0), images.length - 1);

  return (
    <div
      className={cn(
        "relative w-full h-full overflow-hidden rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onKeyDown={handleKeyDown}
      role="region"
      aria-roledescription="carousel"
      aria-label="Image carousel"
      tabIndex={0}
    >
      {/* Screen reader announcement for the active slide */}
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {`Image ${safeIndex + 1} of ${images.length}: Room view ${safeIndex + 1}`}
      </div>

      {/* Loading indicator */}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
          <div className="w-12 h-12 border-4 border-gray-200 border-t-primary rounded-full animate-spin"></div>
        </div>
      )}

      {/* Main image */}
      <Image
        src={images[safeIndex]}
        alt={`Room view ${safeIndex + 1}`}
        fill
        className={cn(
          "object-cover transition-opacity duration-300",
          isLoading ? 'opacity-0' : 'opacity-100',
          imageClassName
        )}
        priority={safeIndex === 0}
        onLoad={() => setIsLoading(false)}
        sizes="(max-width: 768px) 100vw, 50vw"
      />

      {/* Navigation arrows */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={goToPrevious}
            className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 transition-all"
            aria-label="Previous image"
          >
            <ChevronLeft className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={goToNext}
            className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 transition-all"
            aria-label="Next image"
          >
            <ChevronRight className="w-6 h-6" aria-hidden="true" />
          </button>
        </>
      )}

      {/* Image counter (visual only; slide changes are announced above) */}
      {images.length > 1 && (
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/50 text-white text-sm px-3 py-1 rounded-full"
          aria-hidden="true"
        >
          {safeIndex + 1} / {images.length}
        </div>
      )}
    </div>
  );
}
