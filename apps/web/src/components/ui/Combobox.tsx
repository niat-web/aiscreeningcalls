import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Check, Search, Plus } from "lucide-react";
import clsx from "clsx";

export interface ComboboxOption {
  value: string;
  label: string;
  hint?: string;
}

interface ComboboxProps {
  value: string;
  options: ComboboxOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  // Optional small action button rendered at the right edge of the search row
  // (only when `searchable`). Used e.g. to jump to a "create new" page.
  searchAction?: {
    icon?: ReactNode;
    label: string;
    onClick: () => void;
  };
}

export function Combobox({
  value,
  options,
  onChange,
  placeholder = "Select…",
  searchable = false,
  disabled = false,
  ariaLabel,
  className,
  searchAction
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;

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
    if (open && searchable) {
      inputRef.current?.focus();
    }
    setActiveIndex(0);
  }, [open, searchable]);

  function handleSelect(option: ComboboxOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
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
      if (filtered[activeIndex]) handleSelect(filtered[activeIndex]);
    }
  }

  return (
    <div ref={rootRef} className={clsx("combobox", className)} data-disabled={disabled}>
      <button
        type="button"
        className="combobox__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={clsx("combobox__value", !selected && "combobox__value--placeholder")}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown size={14} className="combobox__chevron" data-open={open} />
      </button>
      {open && (
        <div className="combobox__popover" role="listbox" onKeyDown={handleListKey} tabIndex={-1}>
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
              {searchAction && (
                <button
                  type="button"
                  className="combobox__search-action"
                  aria-label={searchAction.label}
                  title={searchAction.label}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    setQuery("");
                    searchAction.onClick();
                  }}
                >
                  {searchAction.icon ?? <Plus size={14} />}
                </button>
              )}
            </div>
          )}
          <div className="combobox__list">
            {filtered.length === 0 ? (
              <div className="combobox__empty">No matches</div>
            ) : (
              filtered.map((option, idx) => (
                <button
                  type="button"
                  key={option.value}
                  className="combobox__option"
                  data-active={idx === activeIndex}
                  data-selected={option.value === value}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(option)}
                >
                  <span className="combobox__option-main">
                    <span className="combobox__option-label">{option.label}</span>
                    {option.hint && <span className="combobox__option-hint">{option.hint}</span>}
                  </span>
                  {option.value === value && <Check size={13} className="combobox__option-check" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
