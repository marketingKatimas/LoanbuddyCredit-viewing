import type { Metadata } from "next";
import RinggitPlusLanding from "./RinggitPlusLanding";

export const metadata: Metadata = {
  title: "Mohon Pinjaman Peribadi | Loanbuddy Credit",
  description:
    "Isi nama dan nombor telefon anda, kemudian terus berbual dengan pasukan Loanbuddy Credit di WhatsApp.",
  // Campaign landing page for RinggitPlus traffic: keep it out of search results.
  robots: { index: false, follow: false },
};

export default function RinggitPlusPage() {
  return <RinggitPlusLanding />;
}
