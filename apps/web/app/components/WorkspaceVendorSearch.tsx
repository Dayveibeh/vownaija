"use client";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useState } from "react";
export function WorkspaceVendorSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  return (
    <form
      className="workspace-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        router.push(
          `/couples/vendors${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`,
        );
      }}
    >
      <Search aria-hidden="true" />
      <input
        aria-label="Search wedding vendors"
        placeholder="Search wedding vendors…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <button type="submit" aria-label="Search vendors">
        <Search size={18} />
      </button>
    </form>
  );
}
