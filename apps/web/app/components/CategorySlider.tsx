"use client";

import type { CSSProperties, ReactNode } from "react";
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
      style={
        {
          "--slider-duration": `${Math.max(22, items.length * 11)}s`,
        } as CSSProperties
      }
    >
      {showHeading && (
        <div className="category-slider-header">
          <h2 id="categories-title">Every part of your day.</h2>
          <p>Start with the people you need.</p>
        </div>
      )}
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
