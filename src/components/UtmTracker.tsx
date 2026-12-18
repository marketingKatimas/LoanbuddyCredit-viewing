"use client";

import { useEffect } from "react";
import { rememberLinkTags, reportLinkClick } from "@/lib/utm";

// On any page a visitor lands on with link tags (UTM tags, ad click IDs): reports the click, and remembers
// the tags for a lead sent later (see src/lib/utm.ts). Shows nothing.
export default function UtmTracker() {
  useEffect(() => {
    reportLinkClick();
    rememberLinkTags();
  }, []);
  return null;
}
