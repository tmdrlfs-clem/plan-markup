import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { Landing } from "@/features/marketing/landing";

// The landing page. The fuller marketing site (pricing, FAQ, help) is Epic 13.
// Archivo is variable in weight and width: headings run wide, drawing text narrow.
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  description:
    "Measure, mark up and edit construction drawings in your browser: takeoffs for estimators, review markups for project managers, and text and page edits for designers.",
};

export default function Home() {
  return (
    <div className={`${archivo.variable} flex flex-1 flex-col`}>
      <Landing />
    </div>
  );
}
