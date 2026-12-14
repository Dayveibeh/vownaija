"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import {
  coupleVendorFromMarketplaceRecord,
  serviceOptions,
  weddingLocations,
  type CoupleVendor,
  type MarketplaceVendorListResponse,
} from "@smitten/shared";
import { WorkspaceHeader } from "../../components/WorkspaceHeader";
import { MarketplaceCard } from "../../components/MarketplaceCard";
import "../../public-marketplace.css";
import "./vendor-search.css";

export default function VendorSearchClient() {
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "",
    category = params.get("category") ?? "",
    location = params.get("location") ?? "",
    maxPrice = params.get("maxPrice") ?? "";
  const [query, setQuery] = useState(q),
    [service, setService] = useState(category),
    [area, setArea] = useState(location),
    [budget, setBudget] = useState(maxPrice);
  const [vendors, setVendors] = useState<CoupleVendor[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [saved, setSaved] = useState<string[]>([]),
    [savedReady, setSavedReady] = useState(false),
    [saving, setSaving] = useState("");
  const [notice, setNotice] = useState(""),
    [reload, setReload] = useState(0);
  useEffect(() => {
    setQuery(q);
    setService(category);
    setArea(location);
    setBudget(maxPrice);
  }, [q, category, location, maxPrice]);
  useEffect(() => {
    const controller = new AbortController();
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (category) search.set("category", category);
    if (location) search.set("location", location);
    if (maxPrice) search.set("maxPrice", maxPrice);
    setLoading(true);
    setError("");
    void fetch(`/api/vendors?${search}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<MarketplaceVendorListResponse>;
      })
      .then((data) => {
        if (!controller.signal.aborted)
          setVendors(data.vendors.map(coupleVendorFromMarketplaceRecord));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("We couldn’t load vendors. Please try again.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [q, category, location, maxPrice, reload]);
  useEffect(() => {
    const controller = new AbortController();
    setSavedReady(false);
    void fetch("/api/favourites", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setSaved(
            data.favourites.map((item: { vendorId: string }) => item.vendorId),
          );
          setSavedReady(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice(
            "Your saved vendors couldn’t be loaded. Refresh before saving changes.",
          );
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function toggleSave(id: string) {
    if (saving || !savedReady) return;
    setSaving(id);
    const wasSaved = saved.includes(id);
    try {
      const response = await fetch("/api/favourites", {
        method: wasSaved ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId: id }),
      });
      if (!response.ok) throw new Error();
      setSaved((items) =>
        wasSaved ? items.filter((item) => item !== id) : [...items, id],
      );
      setNotice(
        wasSaved
          ? "Vendor removed from your shortlist."
          : "Vendor saved to your shortlist.",
      );
    } catch {
      setNotice("We couldn’t update your shortlist. Please try again.");
    } finally {
      setSaving("");
    }
  }
  return (
    <main className="smitten-public workspace-vendors">
      <WorkspaceHeader role="couple" activeSection="vendors" />
      <section className="workspace-vendor-content">
        <header className="workspace-vendor-heading">
          <p className="public-kicker">YOUR PEOPLE, YOUR CELEBRATION</p>
          <h1>
            Find your <em>people.</em>
          </h1>
          <p>
            Discover wedding vendors, compare their work and build your
            shortlist.
          </p>
        </header>
        <form
          className="workspace-vendor-filters"
          role="search"
          aria-label="Filter wedding vendors"
          onSubmit={(event) => {
            event.preventDefault();
            const next = new URLSearchParams();
            if (query.trim()) next.set("q", query.trim());
            if (service) next.set("category", service);
            if (area) next.set("location", area);
            if (budget) next.set("maxPrice", budget);
            router.push(`/couples/vendors${next.size ? `?${next}` : ""}`);
          }}
        >
          <label>
            Vendor or keyword
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. bridal beads"
            />
          </label>
          <label>
            Service
            <select
              value={service}
              onChange={(event) => setService(event.target.value)}
            >
              <option value="">All services</option>
              {[...new Set([...serviceOptions, "Catering", "Music & DJs"])].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Location
            <select
              value={area}
              onChange={(event) => setArea(event.target.value)}
            >
              <option value="">Across Nigeria</option>
              {weddingLocations.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Maximum price
            <select
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
            >
              <option value="">Any budget</option>
              <option value="250000">₦250,000</option>
              <option value="1000000">₦1,000,000</option>
              <option value="3000000">₦3,000,000</option>
            </select>
          </label>
          <button className="button button-primary" type="submit">
            <Search size={18} /> Search
          </button>
        </form>
        <div className="workspace-vendor-results-heading">
          <p role="status" aria-live="polite">
            {loading
              ? "Finding vendors…"
              : error
                ? "Search unavailable"
                : `${vendors.length} vendor${vendors.length === 1 ? "" : "s"} found`}
          </p>
          {(q || category || location || maxPrice) && (
            <button
              type="button"
              onClick={() => router.push("/couples/vendors")}
            >
              Clear filters
            </button>
          )}
        </div>
        {error ? (
          <div className="workspace-vendor-empty" role="alert">
            <p>{error}</p>
            <button
              className="button button-dark"
              type="button"
              onClick={() => setReload((n) => n + 1)}
            >
              Try again
            </button>
          </div>
        ) : !loading && vendors.length === 0 ? (
          <div className="workspace-vendor-empty">
            <h2>No vendors found yet</h2>
            <p>Try another keyword, service or location.</p>
          </div>
        ) : !loading ? (
          <div className="workspace-vendor-grid">
            {vendors.map((vendor) => (
              <MarketplaceCard
                key={vendor.id}
                vendor={vendor}
                saved={saved.includes(vendor.id)}
                disabled={!savedReady || Boolean(saving)}
                onSave={() => void toggleSave(vendor.id)}
              />
            ))}
          </div>
        ) : null}
      </section>
      {notice && (
        <div className="dashboard-toast" role="status">
          {notice}
        </div>
      )}
    </main>
  );
}
