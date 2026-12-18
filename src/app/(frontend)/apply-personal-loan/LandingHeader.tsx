"use client";

import { useLanguage } from "@/context/LanguageContext";

// A stripped-down version of the site header for campaign landing pages: the same blue bar,
// but only the logo (not a link) and the language switch, so there are no menu links or
// "Mohon Sekarang" button leading visitors away from the form. From 992px it is no wider than
// the page's content (see .rp-landing-header in globals.css).
export default function LandingHeader() {
  const { language, setLanguage } = useLanguage();

  return (
    <header className="site_header site_header_1 site_header_2 rp-landing-header">
      <div className="container position-relative">
        <div className="row align-items-center flex-nowrap position-relative">
          <div className="col-12 d-flex align-items-center justify-content-between">
            <div className="site_logo_wrap d-flex align-items-center">
              <img
                src="/assets/images/logo/Keyline%20Horizontal%20.png"
                alt="Loanbuddy Credit"
                className="site-header-logo"
              />
            </div>

            <div className="header_lang_switcher">
              <button
                type="button"
                className={`lang_item ${language === "ms" ? "active" : ""}`}
                onClick={() => setLanguage("ms")}
                aria-label="Tukar bahasa ke Bahasa Malaysia"
                style={langButtonStyle}
              >
                BM
              </button>
              <span className="lang_divider">|</span>
              <button
                type="button"
                className={`lang_item ${language === "en" ? "active" : ""}`}
                onClick={() => setLanguage("en")}
                aria-label="Switch language to English"
                style={langButtonStyle}
              >
                EN
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

const langButtonStyle: React.CSSProperties = { background: "none", border: "none", cursor: "pointer", padding: "0 4px" };
