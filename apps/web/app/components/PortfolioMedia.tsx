"use client";

import Image from "next/image";
import { ImageOff } from "lucide-react";
import { useState } from "react";

export function isPortfolioVideo(src: string) {
  return /\.mp4(?:[?#]|$)/i.test(src);
}

/** Keep missing media honest: never substitute another vendor's work. */
export function PortfolioMedia({
  src,
  alt,
  priority = false,
  sizes = "(max-width: 700px) 100vw, 50vw",
  controls = true,
}: {
  src: string;
  alt: string;
  priority?: boolean;
  sizes?: string;
  controls?: boolean;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (!src || src.includes("vendor-placeholder.svg") || failedSource === src)
    return (
      <div
        className="public-media-fallback"
        role="img"
        aria-label={`${alt} — image unavailable`}
      >
        <ImageOff size={26} strokeWidth={1.3} />
        <span>Portfolio image unavailable</span>
      </div>
    );
  if (isPortfolioVideo(src))
    return (
      <video
        src={src}
        controls={controls}
        preload="metadata"
        playsInline
        aria-label={alt}
        onError={() => setFailedSource(src)}
      />
    );
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      loading={priority ? undefined : "lazy"}
      unoptimized
      onError={() => setFailedSource(src)}
    />
  );
}
