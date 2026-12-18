import Script from "next/script";

/**
 * Google Analytics (GA4, gtag.js). Loads only when GA_MEASUREMENT_ID is set, so nothing is sent from anywhere
 * that setting isn't (locally it is in .env.local). GA counts page views itself, including moves between
 * pages, and reads the UTM tags of the page a visit starts on. Leads are counted with trackLead in
 * src/lib/analytics.ts. Outside production, hits are marked debug_mode, so they show in GA's DebugView.
 */
export default function GoogleAnalytics() {
  const id = process.env.GA_MEASUREMENT_ID?.trim();
  // A measurement ID looks like G-ABC123XYZ; anything else is ignored, so it can't change the script below
  if (!id || !/^G-[A-Z0-9]+$/i.test(id)) return null;
  const options = process.env.NODE_ENV === "production" ? "" : ", { debug_mode: true }";

  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" />
      <Script id="google-analytics" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${id}'${options});`}
      </Script>
    </>
  );
}
