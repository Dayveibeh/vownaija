"use client";

import Link from "next/link";
import Image from "next/image";
import { ChevronDown, Search, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import {
  coupleVendorFromMarketplaceRecord,
  type CoupleVendor,
  type MarketplaceVendorListResponse,
} from "@smitten/shared";
import { Brand } from "./components/Brand";
import { PublicHeader } from "./components/PublicHeader";
import { MarketplaceCard } from "./components/MarketplaceCard";
import "./public-marketplace.css";

const categories = [
  { label: "Venues", value: "Venues" },
  { label: "Photography", value: "Photography" },
  { label: "Planning & décor", value: "Planning & décor" },
  { label: "Catering", value: "Catering" },
  { label: "Music & DJs", value: "Music & DJs" },
  { label: "Cakes", value: "Cakes & desserts" },
  { label: "Bridal beauty", value: "Bridal beauty" },
  { label: "Bead styling", value: "Bead styling" },
];
const locations = [
  "Lagos",
  "Abuja",
  "Port Harcourt",
  "Ibadan",
  "Benin City",
  "Enugu",
];
const budgets = [
  "Any budget",
  "Under ₦250k",
  "₦250k – ₦1m",
  "₦1m – ₦3m",
  "₦3m+",
];
type Filters = {
  category: string;
  location: string;
  budget: string;
  q: string;
};
const defaultFilters: Filters = {
  category: "All vendors",
  location: "Lagos",
  budget: "Any budget",
  q: "",
};
const allFilters: Filters = { ...defaultFilters, location: "Nigeria" };

function filtersFromUrl(): Filters {
  const params = new URLSearchParams(window.location.search);
  const q = (params.get("q") ?? "").trim().slice(0, 120);
  const category = params.get("category") ?? "";
  const location = params.get("location") ?? "";
  const budget = params.get("budget") ?? "";
  return {
    q,
    category: categories.some((item) => item.value === category)
      ? category
      : "All vendors",
    location: ["Nigeria", ...locations].includes(location)
      ? location
      : q
        ? "Nigeria"
        : "Lagos",
    budget: budgets.includes(budget) ? budget : "Any budget",
  };
}
function budgetParams(budget: string) {
  if (budget === "Under ₦250k") return { maxPrice: 249999 };
  if (budget === "₦250k – ₦1m") return { minPrice: 250000, maxPrice: 1000000 };
  if (budget === "₦1m – ₦3m") return { minPrice: 1000000, maxPrice: 3000000 };
  if (budget === "₦3m+") return { minPrice: 3000000 };
  return {} as { minPrice?: number; maxPrice?: number };
}

export default function Home() {
  const [filters, setFilters] = useState(defaultFilters);
  const [draft, setDraft] = useState(defaultFilters);
  const [ready, setReady] = useState(false);
  const [vendors, setVendors] = useState<CoupleVendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [favouritesLoaded, setFavouritesLoaded] = useState(false);
  const [savingFavourite, setSavingFavourite] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const read = () => {
      const current = filtersFromUrl();
      setFilters(current);
      setDraft(current);
      setReady(true);
    };
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (filters.location !== "Nigeria")
      params.set("location", filters.location);
    if (filters.category !== "All vendors")
      params.set("category", filters.category);
    if (filters.q) params.set("q", filters.q);
    const range = budgetParams(filters.budget);
    if (range.minPrice !== undefined)
      params.set("minPrice", String(range.minPrice));
    if (range.maxPrice !== undefined)
      params.set("maxPrice", String(range.maxPrice));
    setLoading(true);
    setError("");
    void fetch(`/api/vendors?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Marketplace request failed");
        return response.json() as Promise<MarketplaceVendorListResponse>;
      })
      .then((result) => {
        if (!controller.signal.aborted)
          setVendors(result.vendors.map(coupleVendorFromMarketplaceRecord));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("We couldn’t load the vendors. Please try again.");
          setVendors([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, ready, reload]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/favourites", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!cancelled && Array.isArray(result?.favourites))
          setSaved(
            result.favourites.map(
              (item: { vendorId: string }) => item.vendorId,
            ),
          );
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setFavouritesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function applyFilters(next: Filters) {
    const value = { ...next, q: next.q.trim() };
    setDraft(value);
    setFilters(value);
    const params = new URLSearchParams();
    params.set("location", value.location);
    if (value.category !== "All vendors")
      params.set("category", value.category);
    if (value.budget !== "Any budget") params.set("budget", value.budget);
    if (value.q) params.set("q", value.q);
    window.history.pushState(null, "", `/?${params}#featured`);
    document.getElementById("featured")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters(draft);
  }

  async function toggleSaved(vendorId: string) {
    if (savingFavourite || !favouritesLoaded) return;
    const wasSaved = saved.includes(vendorId);
    setSavingFavourite(vendorId);
    setSaved((current) =>
      wasSaved
        ? current.filter((id) => id !== vendorId)
        : [...current, vendorId],
    );
    try {
      const response = await fetch("/api/favourites", {
        method: wasSaved ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId }),
      });
      if (!response.ok) {
        setSaved((current) =>
          wasSaved
            ? [...new Set([...current, vendorId])]
            : current.filter((id) => id !== vendorId),
        );
        if (response.status === 401) {
          window.location.href = `/couples/sign-up?mode=signin&returnTo=${encodeURIComponent(window.location.pathname + window.location.search + "#featured")}`;
          return;
        }
        setNotice("Your saved vendors couldn’t be updated. Please try again.");
      }
    } catch {
      setSaved((current) =>
        wasSaved
          ? [...new Set([...current, vendorId])]
          : current.filter((id) => id !== vendorId),
      );
      setNotice("Your saved vendors couldn’t be updated. Please try again.");
    } finally {
      setSavingFavourite(null);
    }
  }

  const activeFilters = [
    ...(filters.category !== "All vendors"
      ? [
          {
            key: "category" as const,
            label: filters.category,
            reset: "All vendors",
          },
        ]
      : []),
    ...(filters.location !== "Nigeria"
      ? [
          {
            key: "location" as const,
            label: filters.location,
            reset: "Nigeria",
          },
        ]
      : []),
    ...(filters.budget !== "Any budget"
      ? [{ key: "budget" as const, label: filters.budget, reset: "Any budget" }]
      : []),
    ...(filters.q
      ? [{ key: "q" as const, label: `“${filters.q}”`, reset: "" }]
      : []),
  ];

  return (
    <div className="smitten-public">
      <PublicHeader />
      <main id="main-content">
        <section className="public-hero public-container">
          <div className="public-hero-copy">
            <p className="public-kicker">
              For the love. For the culture. For you.
            </p>
            <h1>
              A day like
              <br />
              no other.
              <br />
              <em>A little more you.</em>
            </h1>
            <p className="public-intro">
              Find wedding vendors across Nigeria. Compare their work, ask the
              questions that matter, and bring your people together.
            </p>
            <a className="public-link" href="#vendor-search">
              Find your wedding vendors
            </a>
          </div>
          <section
            className="public-search-section public-container"
            id="vendor-search"
            aria-label="Find wedding vendors"
          >
            <form className="public-search-form" onSubmit={search}>
              <label>
                <span>Service</span>
                <div className="public-select">
                  <select
                    aria-label="Vendor service"
                    value={draft.category}
                    onChange={(event) =>
                      setDraft({ ...draft, category: event.target.value })
                    }
                  >
                    <option>All vendors</option>
                    {categories.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} />
                </div>
              </label>
              <label>
                <span>Location</span>
                <div className="public-select">
                  <select
                    aria-label="Wedding location"
                    value={draft.location}
                    onChange={(event) =>
                      setDraft({ ...draft, location: event.target.value })
                    }
                  >
                    <option>Nigeria</option>
                    {locations.map((city) => (
                      <option key={city}>{city}</option>
                    ))}
                  </select>
                  <ChevronDown size={17} />
                </div>
              </label>
              <label>
                <span>Vendor budget</span>
                <div className="public-select">
                  <select
                    aria-label="Vendor budget"
                    value={draft.budget}
                    onChange={(event) =>
                      setDraft({ ...draft, budget: event.target.value })
                    }
                  >
                    {budgets.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <ChevronDown size={17} />
                </div>
              </label>
              <button className="public-button" type="submit">
                <Search size={18} />
                Find vendors
              </button>
            </form>
          </section>
          <figure className="public-hero-photo">
            <div>
              <Image
                src="/editorial-couple.jpg"
                alt="A Nigerian couple celebrating in traditional wedding attire"
                fill
                priority
                sizes="(max-width: 700px) 92vw, 47vw"
                unoptimized
              />
            </div>
            <figcaption>A celebration that feels like you.</figcaption>
          </figure>
        </section>

        <section
          className="public-categories public-container"
          id="categories"
          aria-labelledby="categories-title"
        >
          <div className="public-section-heading compact">
            <h2 id="categories-title">Every part of your day.</h2>
            <p>Start with the people you need.</p>
          </div>
          <div className="public-category-list">
            {categories.map((item) => (
              <button
                type="button"
                key={item.value}
                aria-pressed={filters.category === item.value}
                onClick={() =>
                  applyFilters({ ...filters, category: item.value })
                }
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        <section
          className="public-results public-container"
          id="featured"
          aria-labelledby="results-title"
          aria-busy={loading}
        >
          <div className="public-section-heading">
            <div>
              <p className="public-kicker">The Smitten marketplace</p>
              <h2 id="results-title">
                {filters.q ? (
                  <>
                    Results for <em>“{filters.q}”</em>
                  </>
                ) : (
                  <>
                    Wedding vendors
                    <br />
                    <em>
                      {filters.location === "Nigeria"
                        ? "across Nigeria."
                        : `in ${filters.location}.`}
                    </em>
                  </>
                )}
              </h2>
              <p className="public-result-count" role="status">
                {loading
                  ? "Finding vendors…"
                  : error
                    ? "Results unavailable"
                    : `${vendors.length} ${vendors.length === 1 ? "vendor" : "vendors"}${filters.category !== "All vendors" ? ` · ${filters.category}` : ""}`}
              </p>
            </div>
            <form className="public-name-search" onSubmit={search}>
              <label htmlFor="vendor-name-search">
                Search by name or service
              </label>
              <div>
                <Search size={18} />
                <input
                  id="vendor-name-search"
                  type="search"
                  maxLength={120}
                  value={draft.q}
                  onChange={(event) =>
                    setDraft({ ...draft, q: event.target.value })
                  }
                  placeholder="Try a vendor name"
                />
                <button type="submit">Search</button>
              </div>
            </form>
          </div>
          {activeFilters.length > 0 && (
            <div
              className="public-applied-filters"
              aria-label="Applied filters"
            >
              {activeFilters.map((item) => (
                <button
                  type="button"
                  key={item.key}
                  aria-label={`Remove ${item.label} filter`}
                  onClick={() =>
                    applyFilters({ ...filters, [item.key]: item.reset })
                  }
                >
                  {item.label}
                  <X size={14} />
                </button>
              ))}
              <button
                type="button"
                className="public-clear"
                onClick={() => applyFilters(allFilters)}
              >
                Clear all
              </button>
            </div>
          )}
          {loading ? (
            <div className="public-vendor-grid" aria-label="Loading vendors">
              {Array.from({ length: 3 }, (_, index) => (
                <div
                  key={index}
                  className="public-card-skeleton"
                  aria-hidden="true"
                >
                  <div />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="public-empty" role="alert">
              <h3>We couldn’t load the marketplace.</h3>
              <p>{error}</p>
              <button
                className="public-button"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                Try again
              </button>
            </div>
          ) : vendors.length ? (
            <div className="public-vendor-grid">
              {vendors.map((vendor) => (
                <MarketplaceCard
                  key={vendor.id}
                  vendor={vendor}
                  saved={saved.includes(vendor.id)}
                  disabled={Boolean(savingFavourite) || !favouritesLoaded}
                  onSave={() => void toggleSaved(vendor.id)}
                />
              ))}
            </div>
          ) : (
            <div className="public-empty">
              <h3>No vendors match these filters yet.</h3>
              <p>
                Try a different service, a wider budget or another location.
              </p>
              <button
                className="public-button"
                type="button"
                onClick={() => applyFilters(allFilters)}
              >
                View all vendors
              </button>
            </div>
          )}
        </section>

        <section className="public-experience" id="experience">
          <div className="public-container public-experience-inner">
            <div>
              <p className="public-kicker">From the first enquiry</p>
              <h2>
                Less back and forth.
                <br />
                <em>More coming together.</em>
              </h2>
              <Link className="public-link" href="/couples/sign-up">
                Create your wedding workspace
              </Link>
            </div>
            <div className="public-workflow">
              <article>
                <h3>Find your people</h3>
                <p>
                  Browse portfolios, check services and save the vendors you
                  want to come back to.
                </p>
              </article>
              <article>
                <h3>Talk through the details</h3>
                <p>
                  Send an enquiry, discuss your plans and get a quote for the
                  work you need.
                </p>
              </article>
              <article>
                <h3>Keep it together</h3>
                <p>
                  Your conversations, quotes and bookings stay in your Smitten
                  workspace.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="public-cities public-container" id="inspiration">
          <div className="public-section-heading compact">
            <h2>Where are you celebrating?</h2>
            <p>Find vendors who work in your city.</p>
          </div>
          <div className="public-city-list">
            {locations.map((city) => (
              <button
                key={city}
                type="button"
                aria-pressed={filters.location === city}
                onClick={() => applyFilters({ ...filters, location: city })}
              >
                {city}
              </button>
            ))}
          </div>
        </section>

        <section className="public-vendor-invitation" id="for-vendors">
          <div className="public-container">
            <div>
              <p className="public-kicker">For wedding professionals</p>
              <h2>
                Your work deserves
                <br />
                <em>to be seen.</em>
              </h2>
            </div>
            <div>
              <p>
                Give your business a home on Smitten. Share your portfolio and
                packages, receive enquiries and keep customer conversations in
                one place.
              </p>
              <Link className="public-button light" href="/vendor/sign-up">
                Create your vendor profile
              </Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="public-footer public-container">
        <div>
          <Brand />
          <p>For the love. For the culture. For you.</p>
        </div>
        <nav aria-label="Footer">
          <a href="#featured">Find vendors</a>
          <Link href="/vendor/sign-up">Join as a vendor</Link>
          <a href="mailto:support@smitten.com.ng">Contact support</a>
          <a
            href="https://instagram.com/Smitten_NG"
            target="_blank"
            rel="noreferrer"
          >
            Instagram
          </a>
        </nav>
        <small>© {new Date().getFullYear()} Smitten · Made for Nigeria</small>
      </footer>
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
