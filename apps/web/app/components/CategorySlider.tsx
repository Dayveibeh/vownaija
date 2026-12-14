"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Category = { label: string; value: string };

export function CategorySlider({
  items,
  selected,
  onSelect,
}: {
  items: readonly Category[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const firstGroup = useRef<HTMLDivElement>(null);
  const hovering = useRef(false);
  const focused = useRef(false);
  const resumeAt = useRef(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const rail = viewport.current;
    const group = firstGroup.current;
    if (
      !rail ||
      !group ||
      reducedMotion ||
      paused ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    let distance = group.getBoundingClientRect().width;
    let position = rail.scrollLeft;
    let previous = performance.now();
    let frame = 0;
    const resize = new ResizeObserver(() => {
      distance = group.getBoundingClientRect().width;
    });
    resize.observe(group);

    const tick = (now: number) => {
      const elapsed = Math.min(now - previous, 48);
      previous = now;
      if (
        hovering.current ||
        focused.current ||
        document.hidden ||
        now < resumeAt.current
      ) {
        position = rail.scrollLeft;
      } else if (distance > 0) {
        // Two equal groups make the wrap visually continuous, with no jump.
        position = (position + elapsed * 0.034) % distance;
        rail.scrollLeft = position;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [paused, reducedMotion]);

  const allowManualBrowsing = () => {
    resumeAt.current = performance.now() + 5000;
  };

  return (
    <div className="category-slider" data-static={reducedMotion || undefined}>
      <div className="public-section-heading compact">
        <h2 id="categories-title">Every part of your day.</h2>
        <div className="category-slider-heading-actions">
          <p>Start with the people you need.</p>
          {!reducedMotion && (
            <button
              type="button"
              className="category-slider-pause"
              aria-label={
                paused ? "Resume category slider" : "Pause category slider"
              }
              aria-pressed={paused}
              onClick={() => setPaused((value) => !value)}
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
              <span>{paused ? "Play" : "Pause"}</span>
            </button>
          )}
        </div>
      </div>
      <div
        ref={viewport}
        className="category-slider-viewport"
        aria-label="Wedding services"
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") hovering.current = true;
        }}
        onPointerLeave={() => {
          hovering.current = false;
        }}
        onPointerDown={allowManualBrowsing}
        onPointerUp={allowManualBrowsing}
        onPointerCancel={allowManualBrowsing}
        onWheel={allowManualBrowsing}
        onFocusCapture={() => {
          focused.current = true;
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            focused.current = false;
        }}
      >
        <div className="category-slider-track">
          <div ref={firstGroup} className="category-slider-group">
            {items.map((item) => (
              <button
                type="button"
                key={item.value}
                className="category-slider-item"
                aria-pressed={selected === item.value}
                onClick={() => onSelect(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {!reducedMotion && (
            <div
              className="category-slider-group category-slider-copy"
              aria-hidden="true"
            >
              {items.map((item) => (
                <button
                  type="button"
                  key={item.value}
                  className={
                    selected === item.value
                      ? "category-slider-item selected"
                      : "category-slider-item"
                  }
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
