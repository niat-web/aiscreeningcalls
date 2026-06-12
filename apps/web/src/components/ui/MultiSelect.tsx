import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Check, Search } from "lucide-react";
import clsx from "clsx";

export interface MultiSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface MultiSelectProps {
  values: string[];
  options: MultiSelectOption[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  emptyText?: string;
}

/**
 * Searchable multi-select dropdown. Built on the same `.combobox` styles as the
 * single-select Combobox so it looks identical, but selecting an option toggles
 * it (and keeps the popover open) instead of closing. The list shows ~6 rows
 * then scrolls inside the popover (see `.combobox__list` max-height).
 */
export function MultiSelect({
  values,
  options,
  onChange,
  placeholder = "Select…",
  searchable = true,
  disabled = false,
  ariaLabel,
  className,
  emptyText = "No options"
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  // Flip the popover above the trigger when there isn't enough room below it.
  const [dropUp, setDropUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedSet = useMemo(() => new Set(values), [values]);

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open && searchable) inputRef.current?.focus();
    setActiveIndex(0);
  }, [open, searchable]);

  // Decide direction the moment we open (before paint, so there's no flicker):
  // open downward by default, but flip up when the space below the trigger is
  // too small AND there's more room above. Re-evaluated on every open so it
  // adapts to wherever the control sits after page scroll.
  useLayoutEffect(() => {
    if (!open) {
      setDropUp(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    // search row + ~6 rows of list + padding ≈ the popover's max height.
    const POPOVER_MAX = 320;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setDropUp(spaceBelow < POPOVER_MAX && spaceAbove > spaceBelow);
  }, [open]);

  function toggle(option: MultiSelectOption) {
    const next = selectedSet.has(option.value)
      ? values.filter((v) => v !== option.value)
      : [...values, option.value];
    onChange(next);
  }

  function handleListKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIndex]) toggle(filtered[activeIndex]);
    }
  }

  const triggerLabel =
    values.length === 0 ? placeholder : `${values.length} selected`;

  return (
    <div ref={rootRef} className={clsx("combobox", className)} data-disabled={disabled} data-open={open}>
      <button
        ref={triggerRef}
        type="button"
        className="combobox__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={clsx("combobox__value", values.length === 0 && "combobox__value--placeholder")}>
          {triggerLabel}
        </span>
        <ChevronDown size={14} className="combobox__chevron" data-open={open} />
      </button>
      {open && (
        <div
          className={clsx("combobox__popover", dropUp && "combobox__popover--up")}
          role="listbox"
          aria-multiselectable="true"
          onKeyDown={handleListKey}
          tabIndex={-1}
        >
          {searchable && (
            <div className="combobox__search">
              <Search size={13} />
              <input
                ref={inputRef}
                className="combobox__search-input"
                placeholder="Search…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          <div className="combobox__list">
            {filtered.length === 0 ? (
              <div className="combobox__empty">{query ? "No matches" : emptyText}</div>
            ) : (
              filtered.map((option, idx) => {
                const isSelected = selectedSet.has(option.value);
                return (
                  <button
                    type="button"
                    key={option.value}
                    className="combobox__option"
                    data-active={idx === activeIndex}
                    data-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => toggle(option)}
                  >
                    <span className="combobox__option-main">
                      <span className="combobox__option-label">{option.label}</span>
                      {option.hint && <span className="combobox__option-hint">{option.hint}</span>}
                    </span>
                    {isSelected && <Check size={13} className="combobox__option-check" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
