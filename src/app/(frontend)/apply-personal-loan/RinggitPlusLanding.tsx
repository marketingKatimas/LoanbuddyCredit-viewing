"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Footer from "@/components/Footer";
import LandingHeader from "./LandingHeader";
import RinggitPlusBanner from "./RinggitPlusBanner";
import { useLanguage } from "@/context/LanguageContext";
import { PrivacyNoticeModal, TermsOfServiceModal } from "@/components/LegalModals";
import { leadLinkTags } from "@/lib/utm";
import { trackLead } from "@/lib/analytics";
import { getRecaptchaToken, loadRecaptcha } from "@/lib/recaptcha";

// This landing page is for the Kuala Lumpur branch only: every lead goes to KL's sales WhatsApp.
const SALES_WHATSAPP = "60187856072";
const BRANCH = "kualaLumpur"; // same value the main application form uses for KL
const LEAD_SOURCE = "ringgitplus";
const PHONE_PATTERN = /^(01[0-9]{8,9}|0[3-9][0-9]{7,8}|601[0-9]{8,9}|60[3-9][0-9]{7,8})$/;

function detectDeviceType(): string {
  const width = window.innerWidth;
  if (width <= 768) return "mobile";
  if (width <= 1024 && navigator.maxTouchPoints > 0) return "tablet";
  return "desktop";
}

export default function RinggitPlusLanding() {
  const { t, isEnglish } = useLanguage();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // The reCAPTCHA token LeadSync needs is got while the visitor fills in the form, so the lead can be sent
  // the moment they press the button: on phones, WhatsApp takes over the screen straight after. A token
  // lasts two minutes, so one older than 90 seconds is replaced, and an empty one (reCAPTCHA not loaded
  // yet, or failed) is tried again.
  const tokenRef = useRef<{ token: Promise<string>; at: number } | null>(null);
  const prepareToken = () => {
    const current = tokenRef.current;
    if (current && Date.now() - current.at < 90_000) return current.token;
    const entry = { token: getRecaptchaToken(), at: Date.now() };
    tokenRef.current = entry;
    entry.token.then((value) => {
      if (!value && tokenRef.current === entry) tokenRef.current = null;
    });
    return entry.token;
  };
  useEffect(loadRecaptcha, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const fullName = name.trim();
    if (!fullName) {
      setError(t.applyForm.valNameRequired);
      return;
    }
    if (!phone) {
      setError(t.applyForm.valPhoneRequired);
      return;
    }
    if (!PHONE_PATTERN.test(phone)) {
      setError(t.applyForm.valPhoneInvalid);
      return;
    }

    const message = isEnglish
      ? `Hi Loanbuddy Credit, I'm ${fullName} (${phone}). I'm interested in applying for a personal loan. (via RinggitPlus)`
      : `Hi Loanbuddy Credit, saya ${fullName} (${phone}). Saya berminat untuk memohon pinjaman peribadi. (via RinggitPlus)`;
    const url = `https://api.whatsapp.com/send?phone=${SALES_WHATSAPP}&text=${encodeURIComponent(message)}`;

    // Open WhatsApp straight away, inside the click, so the browser doesn't block it as a pop-up.
    window.open(url, "_blank", "noopener,noreferrer");
    setWhatsappUrl(url);

    // Save the lead in the background (LeadSync and the Google Sheet, see /api/apply). WhatsApp opens
    // whether or not this succeeds, and the WhatsApp message carries the name and number as well.
    // The page address carries the link tags this visit arrived with (see src/lib/utm.ts)
    const { pageUrl, utm } = leadLinkTags();
    const lead = new URLSearchParams({
      name: fullName,
      phone,
      branch: BRANCH,
      source: LEAD_SOURCE,
      // LeadSync keeps this as the lead's "How did you find us" (leadsFrom)
      leadsWhere: LEAD_SOURCE,
      pageUrl,
      deviceType: detectDeviceType(),
      ...utm,
    });
    const token = prepareToken();
    tokenRef.current = null; // a token can be used only once
    void token.then((tokenValue) => {
      if (tokenValue) lead.append("token", tokenValue);
      return fetch("/api/apply", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: lead.toString(),
        keepalive: true,
      });
    }).catch((err) => console.error("Could not save RinggitPlus lead:", err));
    void trackLead(LEAD_SOURCE, BRANCH);
  };

  return (
    <div className="page_wrapper">
      <LandingHeader />

      <main className="page_content">
        <RinggitPlusBanner />

        {/* Lead form */}
        {/* overflow: hidden lets the big mascot run off the bottom of the section, so the footer cuts it off */}
        <section className="section-space-mohon-lg sec-relative bg-apply-1" style={{ overflow: "hidden" }}>
          <div className="container" style={{ position: "relative" }}>
            <div className="row justify-content-center" style={{ position: "relative", zIndex: 1 }}>
              <div className="col-12" style={{ maxWidth: "600px", position: "relative" }}>
                <div
                  className="course-card-mohon animate-fade-in-up delay-300"
                  style={{ borderRadius: "10px", width: "100%", padding: "50px 35px" }}
                >
                  {whatsappUrl ? (
                    <div className="text-center">
                      <h3 style={{ fontSize: "25px" }}>
                        {isEnglish ? `Thank you, ${name.trim()}!` : `Terima kasih, ${name.trim()}!`}
                      </h3>
                      <p style={{ fontSize: "16px", marginTop: "12px", textWrap: "balance" }}>
                        {isEnglish
                          ? "Your details have been received. Our team will contact you shortly, or send us a message in the WhatsApp chat that's opening for a faster reply."
                          : "Maklumat anda telah diterima. Pasukan kami akan menghubungi anda tidak lama lagi, atau terus hantar mesej di WhatsApp yang sedang dibuka untuk respon lebih pantas."}
                      </p>
                      <p style={{ fontSize: "14px", marginTop: "24px", marginBottom: "12px" }}>
                        {isEnglish ? "WhatsApp didn't open?" : "WhatsApp tidak terbuka?"}
                      </p>
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="d-inline-flex align-items-center justify-content-center gap-2 rp-cta-btn"
                        style={whatsappButtonStyle}
                      >
                        <img src="/assets/images/ws-logo.png" alt="" style={{ width: "26px", height: "26px" }} />
                        {isEnglish ? "Open WhatsApp" : "Buka WhatsApp"}
                      </a>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} onFocus={() => void prepareToken()} noValidate>
                      <div className="form-header text-center">
                        <h3 style={{ fontSize: "25px" }}>
                          {isEnglish ? "Start your application" : "Mulakan permohonan anda"}
                        </h3>
                        <p style={{ fontSize: "16px" }}>
                          {isEnglish ? "Just two details needed." : "Hanya dua maklumat diperlukan."}
                        </p>
                      </div>

                      {error && (
                        <div className="alert alert-danger" role="alert" style={{ fontSize: "14px" }}>
                          {error}
                        </div>
                      )}

                      <div className="form-row" style={{ marginTop: "32px", marginBottom: "24px" }}>
                        <div className="form-holder w-100">
                          <label htmlFor="rp-name" style={labelStyle}>{isEnglish ? "Full Name" : "Nama Penuh"}</label>
                          <input
                            id="rp-name"
                            name="name"
                            type="text"
                            autoComplete="name"
                            placeholder={isEnglish ? "e.g. Ahmad Faizal" : "Cth: Ahmad Faizal"}
                            maxLength={100}
                            className="form-control"
                            value={name}
                            onChange={(e) => setName(e.target.value.replace(/[0-9]/g, ""))}
                            required
                          />
                        </div>
                      </div>

                      <div className="form-row" style={{ marginBottom: 0 }}>
                        <div className="form-holder w-100">
                          <label htmlFor="rp-phone" style={labelStyle}>{t.applyForm.phoneLabel}</label>
                          <input
                            id="rp-phone"
                            name="phone"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel"
                            placeholder={isEnglish ? "e.g. 012-345 6789" : "Cth: 012-345 6789"}
                            maxLength={12}
                            className="form-control"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                            required
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        className="d-flex align-items-center justify-content-center gap-2 w-100 border-0 rp-cta-btn"
                        style={{ ...whatsappButtonStyle, marginTop: "32px" }}
                      >
                        <img src="/assets/images/ws-logo.png" alt="" style={{ width: "26px", height: "26px" }} />
                        {isEnglish ? "Send application on WhatsApp" : "Hantar permohonan di WhatsApp"}
                      </button>

                      <p className="text-center" style={{ fontSize: "13px", marginTop: "20px", marginBottom: 0 }}>
                        {isEnglish ? "By continuing, you agree to our" : "Dengan meneruskan, anda bersetuju dengan"}
                        <br />
                        <a href="#" onClick={(e) => { e.preventDefault(); setShowPrivacyModal(true); }}>
                          {isEnglish ? "Privacy Notice" : "Notis Privasi"}
                        </a>
                        {isEnglish ? " and " : " dan "}
                        <a href="#" onClick={(e) => { e.preventDefault(); setShowTermsModal(true); }}>
                          {isEnglish ? "Terms of Service" : "Terma Perkhidmatan"}
                        </a>
                        .
                      </p>
                    </form>
                  )}
                </div>

                {/* Why choose us (only claims the rest of the site already makes), then the WhatsApp reply hours.
                    Below the form by default; from 1300px wide there is room to the right of the form instead,
                    360px wide so the longest point ("Pinjaman dari RM1,000 hingga RM50,000") stays on one line.
                    Spacing and position sit on this wrapper div, because the site's own ul styles override
                    Tailwind margins on the list itself. */}
                <div className="flex justify-center pt-[28px] animate-fade-in-up delay-400 min-[1300px]:absolute min-[1300px]:left-[calc(100%+20px)] min-[1300px]:top-1/2 min-[1300px]:-translate-y-1/2 min-[1300px]:justify-start min-[1300px]:pt-0 min-[1300px]:w-[360px]">
                  <div>
                    <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                      {trustPoints.map((point, i) => (
                        <li
                          key={point.ms}
                          className="d-flex align-items-center"
                          style={{ gap: "12px", color: "#fff", fontSize: "17px", fontWeight: 600, marginTop: i === 0 ? 0 : "14px" }}
                        >
                          <i className="fas fa-check-circle" aria-hidden="true" style={{ fontSize: "20px", width: "20px" }} />
                          {isEnglish ? point.en : point.ms}
                        </li>
                      ))}
                    </ul>
                    <ReplyHours />
                  </div>
                </div>
              </div>
            </div>

            {/* Mascot: reaches for a star while the form is open, celebrates once it's sent.
                Desktop: the form is centred (576px card, so its left edge is at 50% - 288px) and the mascot sits to
                its left, as wide as the space allows up to 480px. The form covers the right 24% of the image: the
                head ends at 74% of its width and the raised hand starts at ~77%, so the face stays clear and the
                hand and star are hidden. Phones: below the form and the trust points, layered in front of them (z-index 2, above the card row's 1), so if the float animation lifts it into them it shows on top; its legs run under the footer
                (the -150px bottom margin is 60px more than the section's 90px bottom padding). */}
            <Image
              key={whatsappUrl ? "celebrate" : "star"}
              src={whatsappUrl ? "/assets/images/celebrate-ladybug.webp" : "/assets/images/banner/home-mohon/star-ladybug.webp"}
              alt=""
              width={whatsappUrl ? 374 : 426}
              height={whatsappUrl ? 537 : 700}
              sizes="(min-width: 992px) 480px, 200px"
              loading="eager"
              className="relative z-[2] block mx-auto h-auto w-[200px] mt-[24px] -mb-[150px] lg:absolute lg:z-0 lg:top-[-30px] lg:mt-0 lg:mb-0 lg:[--mascot-w:min(480px,calc((100vw-576px)/1.52))] lg:w-[var(--mascot-w)] lg:left-[calc(50%-288px-0.76*var(--mascot-w))]"
              style={{
                // Fades and rises in with the same easing as the form, while it keeps floating. On first load
                // it starts just after the form; when it swaps to the celebrating ladybug (the key changes,
                // so it remounts) it comes in straight away.
                animation: `mascotEnter 0.85s cubic-bezier(0.16, 1, 0.3, 1) ${whatsappUrl ? "0s" : "0.4s"} both, mascotFloat 5s ease-in-out infinite`,
              }}
            />
          </div>
        </section>
      </main>

      <Footer />

      {showPrivacyModal && <PrivacyNoticeModal onClose={() => setShowPrivacyModal(false)} />}
      {showTermsModal && <TermsOfServiceModal onClose={() => setShowTermsModal(false)} />}
    </div>
  );
}

// When the sales team answers WhatsApp, so people messaging after hours know what to expect, with a note
// on when out-of-hours applications are followed up. Sits under the trust points, behind a thin divider,
// with its clock lined up with their check marks. These are the KL team's hours, not the footer's.
function ReplyHours() {
  const { isEnglish } = useLanguage();
  return (
    <div
      className="d-flex"
      style={{ gap: "12px", color: "#fff", marginTop: "18px", paddingTop: "18px", borderTop: "1px solid rgba(255, 255, 255, 0.3)" }}
    >
      <i className="fas fa-clock" aria-hidden="true" style={{ fontSize: "20px", width: "20px", lineHeight: "26px" }} />
      <div style={{ fontSize: "15px", lineHeight: 1.6 }}>
        <div style={{ fontSize: "17px", fontWeight: 600 }}>
          {isEnglish ? "WhatsApp reply hours" : "Waktu balasan WhatsApp"}
        </div>
        {/* Days in one column and times lined up in the next, like a timetable */}
        <dl style={{ display: "grid", gridTemplateColumns: "auto auto", columnGap: "20px", justifyContent: "start", margin: 0 }}>
          {replyHours.map((row) => (
            <React.Fragment key={row.ms}>
              <dt style={{ fontWeight: 400, opacity: 0.85, margin: 0 }}>{isEnglish ? row.en : row.ms}</dt>
              <dd style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", margin: 0 }}>{row.time}</dd>
            </React.Fragment>
          ))}
        </dl>
        {/* Capped so it wraps under the timetable rather than widening the block */}
        <p style={{ fontSize: "13px", fontStyle: "italic", lineHeight: 1.5, opacity: 0.85, maxWidth: "320px", margin: "10px 0 0" }}>
          {isEnglish
            ? "If you apply on a Sunday, a public holiday or outside these hours, we'll contact you on the next working day."
            : "Permohonan pada hari Ahad, cuti umum atau di luar waktu operasi akan dihubungi pada hari bekerja berikutnya."}
        </p>
      </div>
    </div>
  );
}

const replyHours = [
  { ms: "Isnin–Jumaat", en: "Mon–Fri", time: "8.30am–5.30pm" },
  { ms: "Sabtu", en: "Saturday", time: "8.30am–12.30pm" },
];

const trustPoints = [
  { ms: "Pemberi pinjaman wang berlesen KPKT", en: "Licensed moneylender under KPKT" },
  { ms: "Pinjaman dari RM1,000 hingga RM50,000", en: "Loans from RM1,000 to RM50,000" },
  { ms: "Proses & kelulusan pantas", en: "Fast processing & approval" },
];

const labelStyle: React.CSSProperties = { marginBottom: "8px" };

// The red pill, its shine and the hover pop come from .rp-cta-btn in globals.css. The white text is
// set here as well, so no site link colour can override it on the "Buka WhatsApp" link.
// The side padding and text size shrink on narrow phones (--rp-cta-px and --rp-cta-fs, set on .rp-cta-btn
// in globals.css) so "Hantar permohonan di WhatsApp" stays on one line.
const whatsappButtonStyle: React.CSSProperties = {
  color: "#fff",
  padding: "14px var(--rp-cta-px, 28px)",
  fontSize: "var(--rp-cta-fs, 17px)",
  fontWeight: 600,
  textDecoration: "none",
};
