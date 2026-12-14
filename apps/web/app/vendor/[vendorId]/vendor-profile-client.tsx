"use client";

import { ReviewList } from "../../components/ReviewList";
import type { ReviewView } from "@/lib/reviews";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Heart, Instagram, MapPin, Share2, Star, X } from "lucide-react";
import {
  formatNaira,
  type MarketplaceVendorDetailRecord,
} from "@smitten/shared";
import { PublicHeader } from "../../components/PublicHeader";
import { PortfolioMedia } from "../../components/PortfolioMedia";
import "../../public-marketplace.css";

export default function VendorProfileClient({
  vendor,
  reviews,
  autoOpenEnquiry = false,
  initialPackageId = null,
}: {
  vendor: MarketplaceVendorDetailRecord;
  reviews: ReviewView[];
  autoOpenEnquiry?: boolean;
  initialPackageId?: string | null;
}) {
  const [quoteOpen, setQuoteOpen] = useState(
    autoOpenEnquiry && Boolean(vendor.acceptingEnquiries),
  );
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [enquiryError, setEnquiryError] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(
    initialPackageId,
  );
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [favouritesLoaded, setFavouritesLoaded] = useState(false);
  const [savingFavourite, setSavingFavourite] = useState(false);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const enquiryDialog = useRef<HTMLDialogElement>(null);
  const [details, setDetails] = useState({
    weddingDate: "",
    weddingLocation: "",
    guestCount: "",
    budgetBand: "",
    message: "",
  });
  const draftKey = `smitten-enquiry-draft:${vendor.id}`;

  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
      if (stored && Date.now() - Number(stored.savedAt) < 60 * 60 * 1000) {
        const field = (key: string) =>
          typeof stored[key] === "string" ? stored[key] : "";
        setDetails({
          weddingDate: field("weddingDate"),
          weddingLocation: field("weddingLocation"),
          guestCount: field("guestCount"),
          budgetBand: field("budgetBand"),
          message: field("message"),
        });
        setContactName(field("contactName"));
        setContactEmail(field("contactEmail"));
        if (
          !initialPackageId &&
          vendor.packages.some((item) => item.id === stored.packageId)
        )
          setSelectedPackageId(stored.packageId);
      } else sessionStorage.removeItem(draftKey);
    } catch {
      /* A blocked or stale session draft must not prevent enquiries. */
    }
  }, [draftKey, vendor.packages, initialPackageId]);

  useEffect(() => {
    const dialog = enquiryDialog.current;
    if (!dialog) return;
    if (quoteOpen && !dialog.open) dialog.showModal();
    else if (!quoteOpen && dialog.open) dialog.close();
    if (!quoteOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [quoteOpen]);

  useEffect(() => {
    void fetch("/api/account/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!result?.profile) return;
        setContactName(result.profile.fullName ?? "");
        setContactEmail(result.profile.email ?? "");
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void fetch("/api/favourites", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!Array.isArray(result?.favourites)) return;
        setSaved(
          result.favourites.some(
            (item: { vendorId: string }) => item.vendorId === vendor.id,
          ),
        );
      })
      .catch(() => undefined)
      .finally(() => setFavouritesLoaded(true));
  }, [vendor.id]);

  useEffect(() => {
    if (!autoOpenEnquiry) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (!vendor.acceptingEnquiries) {
      setNotice("This vendor hasn’t connected their Smitten inbox yet.");
    }
  }, [autoOpenEnquiry, vendor.acceptingEnquiries]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function toggleSaved() {
    if (savingFavourite || !favouritesLoaded) return;
    setSavingFavourite(true);
    const next = !saved;
    setSaved(next);
    try {
      const response = await fetch("/api/favourites", {
        method: next ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId: vendor.id }),
      });
      if (response.status === 401) {
        setSaved(false);
        window.location.href = "/couples/sign-up?mode=signin";
        return;
      }
      if (!response.ok) throw new Error("Favourite update failed");
    } catch {
      setSaved(!next);
      setNotice("We couldn’t update your saved vendors. Please try again.");
    } finally {
      setSavingFavourite(false);
    }
  }

  function openEnquiry(packageId: string | null = null) {
    if (!vendor.acceptingEnquiries) {
      setNotice(
        "This showcase profile hasn’t connected its Smitten inbox yet. Try a vendor marked as accepting enquiries.",
      );
      return;
    }
    setSelectedPackageId(packageId);
    setEnquiryError("");
    setSubmitted(false);
    setQuoteOpen(true);
  }

  async function sendQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEnquiryError("");
    setSubmitting(true);
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: vendor.id,
          packageId: selectedPackageId,
          requestedService: selectedPackageId
            ? (vendor.packages.find((item) => item.id === selectedPackageId)
                ?.title ?? vendor.category)
            : vendor.category,
          weddingDate: String(form.get("weddingDate") ?? "") || null,
          weddingLocation: String(form.get("weddingLocation") ?? ""),
          guestCount: String(form.get("guestCount") ?? "") || null,
          budgetBand: String(form.get("budgetBand") ?? "") || null,
          contactName: String(form.get("contactName") ?? ""),
          contactEmail: String(form.get("contactEmail") ?? ""),
          message: String(form.get("message") ?? ""),
        }),
      });

      if (response.status === 401) {
        try {
          sessionStorage.setItem(
            draftKey,
            JSON.stringify({
              ...details,
              contactName,
              contactEmail,
              packageId: selectedPackageId,
              savedAt: Date.now(),
            }),
          );
        } catch {
          /* Sign-in remains available without browser storage. */
        }
        const returnTo = new URL(window.location.href);
        returnTo.searchParams.set("enquire", "1");
        if (selectedPackageId)
          returnTo.searchParams.set("package", selectedPackageId);
        window.location.href = `/couples/sign-up?mode=signin&returnTo=${encodeURIComponent(returnTo.pathname + returnTo.search)}`;
        return;
      }

      const result = await response.json();
      if (!response.ok)
        throw new Error(result?.message || "We couldn’t send your enquiry.");

      setConversationId(String(result.conversationId));
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Optional session draft. */
      }
      setSubmitted(true);
    } catch (error) {
      setEnquiryError(
        error instanceof Error
          ? error.message
          : "We couldn’t send your enquiry just now.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const gallery = [
    ...new Set(
      [vendor.imageUrl, ...vendor.gallery].filter(
        (media) => Boolean(media) && !media.includes("vendor-placeholder.svg"),
      ),
    ),
  ];
  const previewGallery = gallery.slice(0, 3);
  const location =
    vendor.state && vendor.state !== vendor.location
      ? vendor.location + ", " + vendor.state
      : vendor.location;
  const serviceArea =
    vendor.travelDistance === "My city only"
      ? "Local services"
      : vendor.travelDistance;

  return (
    <div className="smitten-public public-profile">
      <PublicHeader profile />
      <main id="main-content" className="public-container">
        <section
          className="public-profile-top"
          aria-label={`${vendor.businessName} portfolio preview`}
        >
          <Link className="public-profile-back" href="/#featured">
            Back to vendors
          </Link>
          <div
            className={`public-profile-gallery media-${previewGallery.length || "empty"}`}
          >
            {(previewGallery.length ? previewGallery : [""]).map(
              (media, index) => (
                <div key={media || "empty"}>
                  <PortfolioMedia
                    src={media}
                    alt={`${vendor.businessName} portfolio ${index + 1}`}
                    priority={index === 0}
                    sizes={
                      previewGallery.length === 1
                        ? "(max-width: 700px) 92vw, 90vw"
                        : "(max-width: 700px) 60vw, 55vw"
                    }
                  />
                </div>
              ),
            )}
          </div>
          <div className="public-portfolio-caption">
            <span>
              {gallery.length
                ? `${gallery.length} portfolio ${gallery.length === 1 ? "file" : "files"}`
                : "Portfolio not yet available"}
            </span>
            {gallery.length > 0 && <a href="#portfolio">View portfolio</a>}
          </div>
        </section>
        <section className="profile-body">
          <article className="profile-content">
            <div className="profile-title-block">
              <p className="vendor-category">{vendor.category}</p>
              <h1>{vendor.businessName}</h1>
              <div className="profile-subline">
                <span>
                  <MapPin size={15} /> {location}
                  {serviceArea ? ` · ${serviceArea}` : ""}
                </span>
                <span>
                  {vendor.reviewCount > 0 ? (
                    <>
                      <Star size={15} fill="currentColor" />
                      <strong>{Number(vendor.rating).toFixed(1)}</strong>
                      {` · ${vendor.reviewCount} ${vendor.reviewCount === 1 ? "review" : "reviews"}`}
                    </>
                  ) : (
                    "New on Smitten · No reviews yet"
                  )}
                </span>
              </div>
              <div className="profile-actions">
                <button
                  className={saved ? "saved" : ""}
                  disabled={savingFavourite || !favouritesLoaded}
                  onClick={() => void toggleSaved()}
                >
                  <Heart size={17} fill={saved ? "currentColor" : "none"} />{" "}
                  {saved ? "Saved" : "Save"}
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard
                      .writeText(window.location.href)
                      .then(() => setNotice("Profile link copied"))
                      .catch(() =>
                        setNotice("Share this page from your browser menu"),
                      );
                  }}
                >
                  <Share2 size={17} /> Share
                </button>
                {vendor.instagram ? (
                  <a href={vendor.instagram} target="_blank" rel="noreferrer">
                    <Instagram size={17} /> Instagram
                  </a>
                ) : null}
              </div>
            </div>

            <div className="profile-divider" />

            <section id="about" className="profile-section">
              <h2>About {vendor.businessName}</h2>
              <p>{vendor.about}</p>
              <div className="profile-highlights">
                {vendor.highlights.map((item) => (
                  <span key={item}>
                    <Check size={16} /> {item}
                  </span>
                ))}
              </div>
            </section>

            <section id="packages" className="profile-section">
              <div className="profile-section-heading">
                <h2>Services & packages</h2>
                <small>Prices in NGN · Custom quotes available</small>
              </div>
              <div className="package-list">
                {vendor.packages.length === 0 && (
                  <p>Contact this vendor for a personalised quote.</p>
                )}
                {vendor.packages.map((item) => (
                  <article key={item.id}>
                    <div>
                      {item.featured ? <span>Featured package</span> : null}
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                    </div>
                    <div>
                      <strong>From {formatNaira(item.price)}</strong>
                      <button onClick={() => openEnquiry(item.id)}>
                        {vendor.acceptingEnquiries
                          ? "Enquire about this package"
                          : "Enquiries unavailable"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {gallery.length > 0 && (
              <section id="portfolio" className="profile-section">
                <div className="profile-section-heading">
                  <h2>Portfolio</h2>
                  <small>
                    {gallery.length} {gallery.length === 1 ? "file" : "files"}
                  </small>
                </div>
                <div className="public-portfolio-grid">
                  {gallery.map((media, index) => (
                    <div key={media}>
                      <PortfolioMedia
                        src={media}
                        alt={`${vendor.businessName} portfolio ${index + 1}`}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section id="reviews" className="profile-section reviews-section">
              <div className="profile-section-heading">
                <h2>Customer reviews</h2>
              </div>
              <div className="rating-overview">
                <div>
                  <strong>
                    {vendor.reviewCount
                      ? Number(vendor.rating).toFixed(1)
                      : "New"}
                  </strong>
                  <span>
                    {vendor.reviewCount > 0
                      ? `${vendor.reviewCount} marketplace reviews`
                      : "No reviews yet"}
                  </span>
                </div>
                <p>Customer feedback from completed Smitten bookings.</p>
              </div>
              <ReviewList reviews={reviews} />
            </section>
          </article>

          <aside
            className="profile-enquiry-card"
            aria-label="Enquire with this vendor"
          >
            <h2>Enquire with {vendor.businessName}</h2>
            <div className="vendor-profile-price">
              <small>Starting from</small>
              <strong>{formatNaira(Number(vendor.startingPrice))}</strong>
            </div>
            <p>
              Tell {vendor.businessName} what you have in mind. Ask about
              availability, services and a quote for your day.
            </p>
            {vendor.acceptingEnquiries ? (
              <>
                <button className="public-button" onClick={() => openEnquiry()}>
                  Request a quote
                </button>
                <p className="public-enquiry-note">
                  Enquiring is free. Discuss the details with the vendor before
                  booking.
                </p>
              </>
            ) : (
              <div className="public-showcase-note">
                <strong>Showcase profile</strong>
                <p>
                  This vendor hasn’t connected their Smitten inbox yet. You can
                  save their work or{" "}
                  <Link className="public-link" href="/#featured">
                    find another vendor
                  </Link>
                  .
                </p>
              </div>
            )}
          </aside>
        </section>
      </main>
      {vendor.acceptingEnquiries && (
        <div className="public-profile-mobile-action">
          <span>
            Starting from
            <strong>{formatNaira(Number(vendor.startingPrice))}</strong>
          </span>
          <button className="public-button" onClick={() => openEnquiry()}>
            Request a quote
          </button>
        </div>
      )}

      <dialog
        ref={enquiryDialog}
        className="public-enquiry-dialog"
        aria-labelledby="enquiry-title"
        onCancel={(event) => {
          if (submitting) event.preventDefault();
          else setQuoteOpen(false);
        }}
        onClose={() => setQuoteOpen(false)}
      >
        <div className="public-dialog-header">
          <span>Enquiry · {vendor.businessName}</span>
          <button
            type="button"
            disabled={submitting}
            onClick={() => setQuoteOpen(false)}
            aria-label="Close enquiry"
          >
            <X size={20} />
          </button>
        </div>
        {!submitted ? (
          <>
            <h2 id="enquiry-title">Tell us about your day.</h2>
            <p>
              Your enquiry goes directly to {vendor.businessName}. They’ll reply
              in your Smitten conversation.
            </p>
            {selectedPackageId && (
              <div className="selected-package-note">
                <Check size={17} />
                <span>
                  Selected package:{" "}
                  <strong>
                    {
                      vendor.packages.find(
                        (item) => item.id === selectedPackageId,
                      )?.title
                    }
                  </strong>
                </span>
              </div>
            )}
            <form onSubmit={sendQuote} className="quote-request-form">
              <div>
                <label>
                  Your name
                  <input
                    name="contactName"
                    value={contactName}
                    onChange={(event) => setContactName(event.target.value)}
                    required
                    maxLength={160}
                    autoComplete="name"
                  />
                </label>
                <label>
                  Email address
                  <input
                    name="contactEmail"
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    required
                    type="email"
                    autoComplete="email"
                  />
                </label>
              </div>
              <div>
                <label>
                  Wedding date
                  <input
                    name="weddingDate"
                    required
                    type="date"
                    value={details.weddingDate}
                    onChange={(event) =>
                      setDetails({
                        ...details,
                        weddingDate: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  City or venue
                  <input
                    name="weddingLocation"
                    required
                    maxLength={160}
                    value={details.weddingLocation}
                    onChange={(event) =>
                      setDetails({
                        ...details,
                        weddingLocation: event.target.value,
                      })
                    }
                    placeholder="Where are you celebrating?"
                  />
                </label>
              </div>
              <div>
                <label>
                  Guests (optional)
                  <input
                    name="guestCount"
                    type="number"
                    min="1"
                    max="100000"
                    value={details.guestCount}
                    onChange={(event) =>
                      setDetails({ ...details, guestCount: event.target.value })
                    }
                    placeholder="e.g. 250"
                  />
                </label>
                <label>
                  Budget range (optional)
                  <select
                    name="budgetBand"
                    value={details.budgetBand}
                    onChange={(event) =>
                      setDetails({ ...details, budgetBand: event.target.value })
                    }
                  >
                    <option value="">Not decided yet</option>
                    <option>Under ₦1m</option>
                    <option>₦1m – ₦3m</option>
                    <option>₦3m – ₦7m</option>
                    <option>₦7m+</option>
                  </select>
                </label>
              </div>
              <label>
                What do you need help with?
                <textarea
                  name="message"
                  required
                  minLength={10}
                  maxLength={3000}
                  rows={5}
                  value={details.message}
                  onChange={(event) =>
                    setDetails({ ...details, message: event.target.value })
                  }
                  placeholder="Share the services, style and details you’d like to discuss."
                />
              </label>
              {enquiryError && (
                <p className="public-form-error" role="alert">
                  {enquiryError}
                </p>
              )}
              <button
                className="public-button"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Sending enquiry…" : "Send enquiry"}
              </button>
            </form>
          </>
        ) : (
          <div className="quote-success">
            <div>
              <Check size={32} />
            </div>
            <h2 id="enquiry-title">Your enquiry is on its way.</h2>
            <p>
              {vendor.businessName} now has your wedding details. Continue the
              conversation in Smitten.
            </p>
            {conversationId && (
              <Link
                className="public-button"
                href={`/messages/${conversationId}`}
              >
                Open conversation
              </Link>
            )}
            <br />
            <button
              className="public-link"
              onClick={() => {
                setQuoteOpen(false);
                setSubmitted(false);
                setConversationId("");
                setSelectedPackageId(null);
              }}
            >
              Back to the profile
            </button>
          </div>
        )}
      </dialog>
      {notice && (
        <div className="public-toast" role="status">
          {notice}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
