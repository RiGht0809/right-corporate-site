// src/components/top/Footer.tsx
import Link from "next/link";
import { Container } from "@/components/ui/Container";
import {
  ADDRESS,
  COMPANY_NAME,
  FAX_NUMBER_DISPLAY,
  FOOTER_LINKS,
  PHONE_NUMBER_DISPLAY,
  PHONE_NUMBER_TEL,
  REAL_ESTATE_LICENSE,
} from "@/lib/constants";

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[#25242114] py-16">
      <Container>
        <div className="flex flex-col gap-12 md:flex-row md:justify-between">
          <div className="text-sm leading-[1.9] text-[#68645D]">
            <p className="text-base text-[#252421]">{COMPANY_NAME}</p>
            <p className="mt-3">
              {ADDRESS.postalCode}
              <br />
              {ADDRESS.prefecture}
              {ADDRESS.line1}
              <br />
              {ADDRESS.line2}
            </p>
            <p className="mt-3">
              電話:{" "}
              <a
                href={`tel:${PHONE_NUMBER_TEL}`}
                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
              >
                {PHONE_NUMBER_DISPLAY}
              </a>
              <br />
              FAX:{FAX_NUMBER_DISPLAY}
            </p>
            <p className="mt-3">宅地建物取引業免許:{REAL_ESTATE_LICENSE}</p>
          </div>

          <nav aria-label="フッターメニュー">
            <ul className="flex flex-col gap-3 text-sm text-[#68645D]">
              {FOOTER_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="transition-colors hover:text-[#252421] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A68A64]"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <p className="mt-16 text-xs text-[#8C8579]">
          © {year} {COMPANY_NAME}
        </p>
      </Container>
    </footer>
  );
}
