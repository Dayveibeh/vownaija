"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import "../category-slider.css";

type Category = {
  label: string;
  value: string;
  description?: string;
  icon?: ReactNode;
};

export function CategorySlider({
  items,
  selected,
  onSelect,
  showHeading = true,
}: {
  items: readonly Category[];
  selected: string;
  onSelect: (value: string) => void;
  showHeading?: boolean;
}) {
  const [preference, setPreference] = useState(false);
  const [playback, setPlayback] = useState<"play" | "pause" | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPreference(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const staticView = preference && playback !== "play";
  const paused = playback === "pause" || staticView;
  const content = (item: Category) => (
    <>
      {item.icon && (
        <span className="category-slider-icon" aria-hidden="true">
          {item.icon}
        </span>
      )}
      <span className="category-slider-copy-text">
        <strong>{item.label}</strong>
        {item.description && <small>{item.description}</small>}
      </span>
    </>
  );

  return (
    <div
      className="category-slider"
      data-static={staticView || undefined}
      data-paused={paused || undefined}
      data-user-play={playback === "play" || undefined}
      style={
        {
          "--slider-duration": `${Math.max(22, items.length * 11)}s`,
        } as CSSProperties
      }
    >
      <div
        className={
          showHeading ? "category-slider-header" : "category-slider-toolbar"
        }
      >
        {showHeading && <h2 id="categories-title">Every part of your day.</h2>}
        <div className="category-slider-heading-actions">
          {showHeading && <p>Start with the people you need.</p>}
          <button
            type="button"
            className="category-slider-pause"
            aria-label={
              paused ? "Play category slider" : "Pause category slider"
            }
            aria-pressed={paused}
            onClick={() => setPlayback(paused ? "play" : "pause")}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
            <span>{paused ? "Play" : "Pause"}</span>
          </button>
        </div>
      </div>
      <div
        className="category-slider-viewport"
        aria-label="Wedding services"
        onFocusCapture={(event) => {
          const target = event.target;
          // CSS switches keyboard browsing to an ordinary horizontal list.
          requestAnimationFrame(() =>
            target.scrollIntoView({ block: "nearest", inline: "nearest" }),
          );
        }}
      >
        <div className="category-slider-track">
          <div className="category-slider-group">
            {items.map((item) => (
              <button
                type="button"
                key={item.value}
                className="category-slider-item"
                aria-pressed={selected === item.value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelect(item.value)}
              >
                {content(item)}
              </button>
            ))}
          </div>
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
                {content(item)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
