"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/radar", label: "BD Radar" },
  { href: "/rfq", label: "RFQ Intelligence" },
  { href: "/tradutor", label: "Translator" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/conhecimento", label: "Knowledge" },
  { href: "/workspace", label: "Workspace" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Módulos">
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={pathname === link.href ? "nav-link active" : "nav-link"}
          aria-current={pathname === link.href ? "page" : undefined}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
