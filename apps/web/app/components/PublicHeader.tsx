"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { Brand } from "./Brand";
import { SessionAccountNav } from "./SessionAccountNav";

export function PublicHeader({ profile = false }: { profile?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="public-header">
      <a className="public-skip" href="#main-content">
        Skip to content
      </a>
      <Brand priority />
      <nav
        id="public-navigation"
        className={open ? "public-nav open" : "public-nav"}
        aria-label="Main navigation"
      >
        <Link href="/#featured" onClick={() => setOpen(false)}>
          Find vendors
        </Link>
        {profile ? (
          <>
            <a href="#packages" onClick={() => setOpen(false)}>
              Packages
            </a>
            <a href="#reviews" onClick={() => setOpen(false)}>
              Reviews
            </a>
          </>
        ) : (
          <>
            <a href="#experience" onClick={() => setOpen(false)}>
              How it works
            </a>
            <a href="#for-vendors" onClick={() => setOpen(false)}>
              For vendors
            </a>
          </>
        )}
        <div className="public-mobile-account">
          <SessionAccountNav
            variant="mobile"
            withVendorJoin
            onNavigate={() => setOpen(false)}
          />
        </div>
      </nav>
      <div className="public-account">
        <SessionAccountNav withVendorJoin />
      </div>
      <button
        type="button"
        className="public-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="public-navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
    </header>
  );
}
