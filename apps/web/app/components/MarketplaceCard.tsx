"use client";

import Link from "next/link";
import { Heart, Star } from "lucide-react";
import type { CoupleVendor } from "@smitten/shared";
import { PortfolioMedia } from "./PortfolioMedia";

export function MarketplaceCard({
  vendor,
  saved,
  disabled,
  onSave,
}: {
  vendor: CoupleVendor;
  saved: boolean;
  disabled: boolean;
  onSave: () => void;
}) {
  const location =
    vendor.state && vendor.state !== vendor.location
      ? `${vendor.location}, ${vendor.state}`
      : vendor.location;
  return (
    <article className="marketplace-card">
      <div className="marketplace-image">
        <Link href={`/vendor/${vendor.id}`} aria-label={`View ${vendor.name}`}>
          <PortfolioMedia
            src={vendor.image}
            alt={`${vendor.name} portfolio`}
            sizes="(max-width: 600px) 92vw, (max-width: 1000px) 44vw, 29vw"
            controls={false}
          />
        </Link>
        <button
          type="button"
          className={saved ? "marketplace-save saved" : "marketplace-save"}
          aria-label={`${saved ? "Remove" : "Save"} ${vendor.name}`}
          aria-pressed={saved}
          disabled={disabled}
          onClick={onSave}
        >
          <Heart size={20} fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
      <p className="marketplace-category">{vendor.category}</p>
      <h3>
        <Link href={`/vendor/${vendor.id}`}>{vendor.name}</Link>
      </h3>
      <p className="marketplace-location">{location}</p>
      <div className="marketplace-card-bottom">
        <strong>{vendor.price}</strong>
        {vendor.reviews > 0 ? (
          <span className="marketplace-rating">
            <Star size={14} fill="currentColor" />
            {vendor.rating}
            <span>({vendor.reviews})</span>
          </span>
        ) : (
          <span>New on Smitten</span>
        )}
      </div>
    </article>
  );
}
