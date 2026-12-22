/**
 * Google reCAPTCHA v3 for the lead forms. LeadSync saves a lead only with a token that scores at least 0.5
 * (leads-management: src/check_recaptcha.ts).
 *
 * The key only gives tokens on the domains listed for it in the reCAPTCHA admin console. In December 2026
 * that was loanbuddy.com.my and localhost, not loanbuddy-credit-viewing.vercel.app.
 */

export const RECAPTCHA_SITE_KEY = "6LdmCn0nAAAAANC8dQDeC3bko97zlloPkuFcyP7_";

type Grecaptcha = {
  ready(callback: () => void): void;
  execute(siteKey: string, options: { action: string }): Promise<string>;
};

export function loadRecaptcha() {
  if (document.querySelector('script[src*="recaptcha/api.js"]')) return;
  const script = document.createElement("script");
  script.src = `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`;
  script.async = true;
  document.body.appendChild(script);
}

// A new token, or "" when reCAPTCHA hasn't loaded, fails, or takes longer than timeoutMs
export function getRecaptchaToken(timeoutMs = 5000): Promise<string> {
  return new Promise((resolve) => {
    const grecaptcha = (window as unknown as { grecaptcha?: Grecaptcha }).grecaptcha;
    if (!grecaptcha) return resolve("");
    setTimeout(() => resolve(""), timeoutMs);
    grecaptcha.ready(() => {
      try {
        grecaptcha.execute(RECAPTCHA_SITE_KEY, { action: "submit" }).then(resolve, () => resolve(""));
      } catch {
        resolve("");
      }
    });
  });
}
