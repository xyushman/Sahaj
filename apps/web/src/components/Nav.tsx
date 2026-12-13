import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Link } from "../lib/router";
import { LogoMark } from "./Logo";

const LINKS = [
  { href: "#console", label: "Ask Sahaj" },
  { href: "#coverage", label: "Products" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#trust", label: "Guardrails" },
  { href: "#build", label: "Developers" },
];

export function Nav(): ReactNode {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <nav className={`nav ${scrolled ? "nav--scrolled" : ""}`} aria-label="Primary">
      <div className="shell nav__inner">
        <a href="#top" className="brand" aria-label="Sahaj home">
          <LogoMark size={25} />
          <span className="brand__text">
            <strong>Sahaj</strong>
            <small>AU Bank public information</small>
          </span>
        </a>

        <div className={`nav__links ${open ? "is-open" : ""}`}>
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </a>
          ))}
          <Link className="nav__workspace-link" to="/app" onClick={() => setOpen(false)}>
            Workspace <ArrowUpRight size={13} />
          </Link>
          <a className="nav__mobile-cta" href="#console" onClick={() => setOpen(false)}>
            Ask Sahaj <ArrowUpRight size={14} />
          </a>
        </div>

        <div className="nav__right">
          <a className="button button--small button--primary" href="#console">
            Ask Sahaj
            <ArrowUpRight size={13} />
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
