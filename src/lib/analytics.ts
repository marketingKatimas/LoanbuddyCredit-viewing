/**
 * Counts a sent lead form in Google Analytics as GA's recommended event "generate_lead", so leads can be
 * seen by source and campaign. Does nothing when Analytics isn't loaded (see src/components/GoogleAnalytics.tsx).
 * Never send names, phone numbers or emails to Analytics.
 *
 * Resolves once GA has sent the event, or after about a second, so a page that moves on straight after
 * (like the mohon form going to the upload page) can wait for it without holding the visitor up.
 */

type Gtag = (command: "event", name: string, params: Record<string, unknown>) => void;

export function trackLead(form: string, branch?: string): Promise<void> {
  return new Promise((resolve) => {
    const gtag = (window as unknown as { gtag?: Gtag }).gtag;
    if (typeof gtag !== "function") return resolve();

    gtag("event", "generate_lead", {
      lead_source: form,
      ...(branch ? { branch } : {}),
      event_callback: () => resolve(),
      event_timeout: 1000,
    });
    // In case GA's script never loads (e.g. an ad blocker), so the callback never comes
    setTimeout(resolve, 1200);
  });
}
