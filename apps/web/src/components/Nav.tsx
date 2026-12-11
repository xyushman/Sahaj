import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";

const LINKS = [
  { href: "#console", label: "Console" },
  { href: "#how-it-works", label: "How it decides" },
  { href: "#receipts", label: "Receipts" },
  { href: "#trust", label: "Trust" },
  { href: "#build", label: "Build" },
];

export function Nav(): ReactNode {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav className={`nav ${scrolled ? "nav--scrolled" : ""}`} aria-label="Primary">
      <div className="shell nav__inner">
        <a href="#top" className="brand" aria-label="Sahaj home">
          <span className="brand__mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" role="img">
              <path d="M6 27c7-1.6 8.4-14 16.4-14 4.6 0 7.2 3.4 8.9 9" />
              <circle cx="33" cy="9" r="2.6" />
            </svg>
          </span>
          <span className="brand__text">
            <strong>sahaj</strong>
            <small>AU Bank · concept</small>
          </span>
        </a>

        <div className={`nav__links ${open ? "is-open" : ""}`}>
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </a>
          ))}
          <a className="nav__mobile-cta" href="#console" onClick={() => setOpen(false)}>
            Open console <ArrowUpRight size={15} />
          </a>
        </div>

        <div className="nav__right">
          <span className="nav__status">
            <i />
            demo online
          </span>
          <a className="button button--small button--primary" href="#console">
            Open console
            <ArrowUpRight size={14} />
          </a>
          <button
            type="button"
            className="nav__menu"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
    </nav>
  );
}
