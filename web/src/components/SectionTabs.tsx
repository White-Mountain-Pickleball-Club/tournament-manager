import { useEffect, useRef, type KeyboardEvent } from "react";
import {
  ink,
  inkSoft,
  bg,
} from "../lib/publicTheme";
import {
  trackStyle,
  segmentStyle,
  compactTrackStyle,
  compactSegmentStyle,
  badgeStyle,
} from "./sectionTabsStyles";

// Segmented-control section tabs for the public tournament page. Replaces the
// old underlined text tabs, which read as inert grey copy — a visitor could
// scroll straight past "Register", the whole point of the page.
//
// One look for the selected tab (ink fill); every other tab is transparent. A
// call to action belongs on a button, not a tab (design audit 2026-12-13).
//
// Behaviour follows the shadcn/Radix horizontal-tabs model — roving tabindex,
// arrows move *and* activate, Home/End jump to the ends — but is styled from
// our own tokens, not Tailwind.

// `badge` is a small text tag under the label (e.g. "Now"), for the stage
// variant — text, never colour alone.
export type SectionTabDef<K extends string> = { key: K; label: string; badge?: string };

export function SectionTabs<K extends string>({
  tabs,
  value,
  onChange,
  idPrefix,
  ariaLabel,
  compact = false,
}: {
  tabs: readonly SectionTabDef<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Prefix for the tab/panel ids that wire aria-controls ↔ aria-labelledby. */
  idPrefix: string;
  ariaLabel: string;
  /** Full-width, shorter-label variant for five-ish tabs on a phone (admin
   *  stage tabs). The track is the only thing that may scroll sideways. */
  compact?: boolean;
}) {
  const refs = useRef<Partial<Record<K, HTMLButtonElement | null>>>({});
  const trackRef = useRef<HTMLDivElement | null>(null);

  // Switching tabs swaps the whole panel underneath but leaves the scroll
  // offset alone, so someone who scrolled down the events list and tapped the
  // other tab landed halfway into unrelated content. Re-anchor to the control
  // itself — but only ever scroll UP, so a tap from the top of the page doesn't
  // yank the reader downwards. Jump rather than smooth-scroll: the distance can
  // be most of the page, and it sidesteps prefers-reduced-motion entirely.
  // Compact: bring the selected tab into view inside its own track on load
  // (the track is the only scroller; never scrolls the page).
  useEffect(() => {
    if (!compact) return;
    const el = refs.current[value];
    const track = trackRef.current;
    if (!el || !track) return;
    const left = el.offsetLeft - (track.clientWidth - el.offsetWidth) / 2;
    track.scrollLeft = Math.max(0, left);
  }, [compact, value]);

  const select = (key: K) => {
    onChange(key);
    const el = trackRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - ANCHOR_OFFSET;
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.key === value);
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const key = tabs[next].key;
    select(key);
    refs.current[key]?.focus();
  };

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      style={compact ? compactTrackStyle : trackStyle}
    >
      {tabs.map(({ key, label, badge }) => {
        const active = value === key;
        return (
          <button
            key={key}
            ref={(el) => {
              refs.current[key] = el;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${key}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${key}`}
            // Roving tabindex: only the active tab is a tab stop.
            tabIndex={active ? 0 : -1}
            onClick={() => select(key)}
            style={{
              ...(compact ? compactSegmentStyle : segmentStyle),
              background: active ? ink : "transparent",
              color: active ? bg : inkSoft,
            }}
          >
            {label}
            {badge && <span style={badgeStyle}>{badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

// Breathing room left above the control when re-anchoring, so it doesn't sit
// flush against the top edge of the viewport.
const ANCHOR_OFFSET = 12;

