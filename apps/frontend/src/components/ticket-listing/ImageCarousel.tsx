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
    onIndexChange((currentIndex - 1 + images.length) % images.length);
  }, [currentIndex, images.length, onIndexChange]);

  const goToNext = useCallback(() => {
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

  // Keyboard navigation is scoped to the carousel region (tabIndex=0 below)
  // so arrow keys elsewhere on the page are not hijacked (#742).
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); goToPrevious(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goToNext(); }
    else if (e.key === 'Home') { e.preventDefault(); onIndexChange(0); }
    else if (e.key === 'End') { e.preventDefault(); onIndexChange(images.length - 1); }
  };

  // Preload next and previous images
  useEffect(() => {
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

  return (
    <div 
      className={cn("relative w-full h-full overflow-hidden rounded-lg", className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      role="region"
      aria-roledescription="carousel"
      aria-label="Image carousel"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Loading indicator */}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
          <div className="w-12 h-12 border-4 border-gray-200 border-t-primary rounded-full animate-spin"></div>
        </div>
      )}

      {/* Announce slide changes to assistive tech */}
      <span className="sr-only" role="status" aria-live="polite">
        {`Image ${currentIndex + 1} of ${images.length}`}
      </span>

      {/* Main image */}
      <Image
        src={images[currentIndex]}
        alt={`Room view ${currentIndex + 1}`}
        fill
        className={cn(
          "object-cover transition-opacity duration-300",
          isLoading ? 'opacity-0' : 'opacity-100',
          imageClassName
        )}
        priority={currentIndex === 0}
        onLoadingComplete={() => setIsLoading(false)}
        sizes="(max-width: 768px) 100vw, 50vw"
      />

      {/* Navigation arrows */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={goToPrevious}
            className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 focus:outline-none focus:ring-2 focus:ring-white/50 transition-all"
            aria-label="Previous image"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={goToNext}
            className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 focus:outline-none focus:ring-2 focus:ring-white/50 transition-all"
            aria-label="Next image"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}

      {/* Image counter */}
      {images.length > 1 && (
        <div aria-hidden="true" className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/50 text-white text-sm px-3 py-1 rounded-full">
          {currentIndex + 1} / {images.length}
        </div>
      )}
    </div>
  );
}
