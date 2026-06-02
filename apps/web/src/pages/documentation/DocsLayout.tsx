import { useEffect, useRef, useState, type RefObject } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Menu, Search, X } from "lucide-react";

// Documentation navigation. Each item is its OWN route/page (multi-page docs,
// SaaS-style) — not a single scrollable page. Keep this in sync with the route
// table in router/index.tsx.
export const DOCS_NAV: Array<{ section: string; items: Array<{ to: string; label: string; end?: boolean }> }> = [
  {
    section: "Get started",
    items: [
      { to: "/documentation", label: "Introduction", end: true },
      { to: "/documentation/getting-started", label: "Getting started" }
    ]
  },
  {
    section: "Build",
    items: [
      { to: "/documentation/agents", label: "Agents" },
      { to: "/documentation/campaigns", label: "Campaigns & Batches" },
      { to: "/documentation/knowledge-base", label: "Knowledge Base & Templates" },
      { to: "/documentation/whatsapp", label: "WhatsApp" }
    ]
  },
  {
    section: "Results",
    items: [{ to: "/documentation/calls-ratings", label: "Calls, Ratings & Recordings" }]
  },
  {
    section: "Developer",
    items: [{ to: "/documentation/developer", label: "API Keys & Webhooks" }]
  },
  {
    section: "Reference",
    items: [{ to: "/documentation/pricing", label: "Pricing" }]
  }
];

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function DocsLayout() {
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState("");
  const mainRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Close the mobile drawer + reset the content scroll on each navigation.
  useEffect(() => {
    setNavOpen(false);
    setQuery("");
    mainRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Press "/" anywhere to jump to the search box (a docs-site convention).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/") return;
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (typing) return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const filteredNav = q
    ? DOCS_NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(q)) })).filter(
        (g) => g.items.length > 0
      )
    : DOCS_NAV;

  return (
    <div className={`docs2${navOpen ? " docs2--nav-open" : ""}`}>
      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header className="docs2__topbar">
        <button
          type="button"
          className="docs2__menu-btn"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          onClick={() => setNavOpen((v) => !v)}
        >
          {navOpen ? <X size={18} /> : <Menu size={18} />}
        </button>

        {/* Exact app/landing brand lockup (reuses .lp-brand). */}
        <Link to="/" className="lp-brand docs2__brand" aria-label="Veytrix AI home">
          <span className="lp-brand__bars" aria-hidden="true">
            <span /><span /><span /><span /><span /><span />
          </span>
          <span className="lp-brand__text">Veytrix AI</span>
          <span className="docs2__brand-tag">Docs</span>
        </Link>

        <div className="docs2__search">
          <Search size={15} className="docs2__search-icon" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documentation…"
            aria-label="Search documentation"
          />
          <kbd className="docs2__search-kbd">/</kbd>
        </div>

        <div className="docs2__topbar-actions">
          <Link to="/login" className="docs2__topbar-link">Sign in</Link>
          <Link to="/register" className="docs2__topbar-cta">Get started</Link>
        </div>
      </header>

      {/* Backdrop for the mobile drawer */}
      <div className="docs2__backdrop" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="docs2__body">
        {/* ── Sidebar ───────────────────────────────────────────────────── */}
        <aside className="docs2__sidebar">
          <nav className="docs2__nav">
            {filteredNav.length === 0 ? (
              <div className="docs2__nav-empty">No matches for “{query}”.</div>
            ) : (
              filteredNav.map((group) => (
                <div key={group.section} className="docs2__group">
                  <div className="docs2__group-label">{group.section}</div>
                  {group.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) => `docs2__link${isActive ? " docs2__link--active" : ""}`}
                    >
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* ── Page content (one route per menu item) ────────────────────── */}
        <main className="docs2__main" ref={mainRef}>
          <div className="docs2__article">
            <Outlet />
          </div>
        </main>

        {/* ── On-this-page table of contents (auto from headings) ───────── */}
        <DocsToc mainRef={mainRef} pathname={location.pathname} />
      </div>
    </div>
  );
}

// Right-rail "On this page" TOC, generated from the current page's headings,
// with scroll-spy active highlighting. Re-scans on every navigation.
function DocsToc({
  mainRef,
  pathname
}: {
  mainRef: RefObject<HTMLElement | null>;
  pathname: string;
}) {
  const [items, setItems] = useState<Array<{ id: string; text: string; level: number }>>([]);
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    // Defer to the next frame so the freshly-routed content is in the DOM.
    const raf = requestAnimationFrame(() => {
      const headings = Array.from(root.querySelectorAll<HTMLElement>("h2, h3"));
      const collected = headings.map((h) => {
        if (!h.id) h.id = slugify(h.textContent || "");
        return { id: h.id, text: h.textContent || "", level: h.tagName === "H3" ? 3 : 2 };
      });
      setItems(collected);
      setActiveId(collected[0]?.id ?? "");

      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible[0]) setActiveId((visible[0].target as HTMLElement).id);
        },
        { root, rootMargin: "0px 0px -72% 0px", threshold: 0 }
      );
      headings.forEach((h) => observer.observe(h));
      cleanup = () => observer.disconnect();
    });
    let cleanup = () => undefined as void;
    return () => {
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [pathname, mainRef]);

  if (items.length === 0) return <div className="docs2__toc docs2__toc--empty" aria-hidden="true" />;

  return (
    <aside className="docs2__toc" aria-label="On this page">
      <div className="docs2__toc-label">On this page</div>
      <nav className="docs2__toc-nav">
        {items.map((it) => (
          <a
            key={it.id}
            href={`#${it.id}`}
            className={`docs2__toc-link docs2__toc-link--l${it.level}${
              activeId === it.id ? " docs2__toc-link--active" : ""
            }`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(it.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            {it.text}
          </a>
        ))}
      </nav>
    </aside>
  );
}
