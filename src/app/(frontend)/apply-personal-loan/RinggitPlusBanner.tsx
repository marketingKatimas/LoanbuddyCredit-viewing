"use client";

import React from "react";
import Image from "next/image";
import { useLanguage } from "@/context/LanguageContext";

// The site's own personal loan photo: a woman smiling at her phone
const PHOTO = "/assets/images/banner/home-mohon/pinjaman-peribadi-banner.webp";
// From 992px the photo is as wide as the header: 84% of the screen, at most 1080px on screen (the header's
// 1200px under the site's 0.9 zoom); below that, the whole width
const SIZES = "(min-width: 1286px) 1080px, (min-width: 992px) 84vw, 100vw";

// The RinggitPlus page's banner: the photo, under a blue shade that keeps the text readable (see
// .rp-banner-photo in globals.css).
// - From 992px: the photo hangs from the floating header, exactly as wide as it, so the two read as one
//   column (as on the home page). Its left side fades away to show the pattern behind, where the headline
//   sits in blue, under the header's logo, with the woman on the right. Either side is the light hexagon pattern from the /mohon-pinjaman-online banner (see
//   section.page_banner.rp-banner in globals.css).
// - Below 992px: the photo fills the banner behind the centred text.
export default function RinggitPlusBanner() {
  const { isEnglish } = useLanguage();

  return (
    // A full-width hero. From 992px wide the site's header floats (position: fixed, with gaps either side), so
    // --rp-banner-pull (-150px) pulls the banner up behind it, past whatever padding the site gives main for
    // the header, and the matching spacer inside puts the content back below it. Below 992px the header is a
    // full-width sticky bar, so the banner simply sits under it.
    <section
      className="page_banner rp-banner min-[992px]:[--rp-banner-pull:-150px]"
      style={{
        position: "relative",
        overflow: "hidden",
        marginTop: "var(--rp-banner-pull, 0px)",
        borderRadius: 0,
      }}
    >
      <div aria-hidden="true" className="rp-banner-photo">
        <Image src={PHOTO} alt="" fill sizes={SIZES} preload style={{ objectFit: "cover" }} />
      </div>

      <div aria-hidden="true" style={{ height: "calc(var(--rp-banner-pull, 0px) * -1)" }} />

      {/* The content. Below 992px: 52px above and below, text centred. From 992px: the text starts where the
          floating header's logo does (the bar is inset by --rp-header-inset, see .rp-landing-header in
          globals.css, and the logo sits 2px short of --rp-header-pad inside it), centred down a block that
          grows with the header's width, up to 360px, so the photo is cropped about the same at every width.
          The site's container-apply-header class isn't used because its 60px is !important at every width. */}
      <div
        className={
          "container-fluid min-[992px]:[--rp-banner-pad:56px] min-[992px]:[--rp-banner-side:calc(var(--rp-header-inset)_+_var(--rp-header-pad)_-_2px)] " +
          "min-[992px]:[--rp-banner-min:min(calc(20vw_+_60px),360px)] min-[992px]:[--rp-text-max:min(520px,42vw)] " +
          // From 992px the text sits on the light pattern, so it takes the /mohon-pinjaman-online banner's colours
          "min-[992px]:[--rp-title-color:#044bd9] min-[992px]:[--rp-title-shadow:none] min-[992px]:[--rp-sub-color:#29281e]"
        }
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          minHeight: "var(--rp-banner-min, 0px)",
          paddingTop: "var(--rp-banner-pad, 52px)",
          paddingBottom: "var(--rp-banner-pad, 52px)",
          paddingLeft: "var(--rp-banner-side, 16px)",
          paddingRight: "var(--rp-banner-side, 16px)",
        }}
      >
        <span
          aria-hidden="true"
          className="d-block mx-auto mx-lg-0 animate-fade-in-up"
          style={{ width: "48px", height: "4px", borderRadius: "2px", background: "#f20505" }}
        />
        {/* Styled here rather than with the site's banner-mohon-big-title class, which forces the colour to
            blue with !important */}
        <h1 className="text-center text-lg-start mx-auto mx-lg-0 animate-fade-in-up" style={titleStyle}>
          {isEnglish ? "Fast, Licensed Personal Loans" : "Pinjaman Peribadi Pantas & Berlesen"}
        </h1>
        <p className="text-center text-lg-start mx-auto mx-lg-0 animate-fade-in-up delay-200" style={subtitleStyle}>
          {isEnglish
            ? "Fill in your short details below. Our team will contact you on WhatsApp to help with your application."
            : "Isi maklumat ringkas anda di bawah. Pasukan kami akan menghubungi anda di WhatsApp untuk membantu permohonan anda."}
        </p>
      </div>
    </section>
  );
}

// Balanced wrapping splits the headline evenly over two lines ("Pinjaman Peribadi / Pantas & Berlesen")
// rather than leaving one word on the second line. From 992px the headline and the line under it are capped
// at 520px or 42% of the screen, whichever is less, so they always take two lines there and stay clear of
// the photo.
const titleStyle: React.CSSProperties = {
  color: "var(--rp-title-color, #fff)",
  fontSize: "clamp(28px, 3.4vw, 44px)",
  fontWeight: 800,
  lineHeight: 1.15,
  letterSpacing: "-0.01em",
  textWrap: "balance",
  textShadow: "var(--rp-title-shadow, 0 2px 12px rgba(0, 0, 0, 0.25))",
  maxWidth: "var(--rp-text-max, 640px)",
  marginTop: "16px",
  marginBottom: 0,
};

const subtitleStyle: React.CSSProperties = {
  color: "var(--rp-sub-color, rgba(255, 255, 255, 0.9))",
  fontSize: "clamp(15px, 1.3vw, 18px)",
  lineHeight: 1.55,
  textWrap: "balance",
  maxWidth: "var(--rp-text-max, 520px)",
  marginTop: "14px",
  marginBottom: 0,
};
