import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// Link previews (Messenger, Viber, Facebook) need full addresses for their picture: the live site's,
// unless NEXT_PUBLIC_SITE_URL names another. The picture is opengraph-image.png, the logo on ink.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://aaarealty-parcela.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Parcela | AAA Realty",
  description: "Real estate management system for AAA Realty",
  openGraph: {
    type: "website",
    siteName: "Parcela · AAA Realty",
    title: "Parcela | AAA Realty",
    description: "Lot sales and collections for AAA Realty's agents and office.",
  },
  // Opened from the home screen it runs like an app, without the browser bars.
  appleWebApp: { capable: true, title: "Parcela", statusBarStyle: "default" },
};

// The phone's browser bar takes the colour of the top bar.
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // The login intro sets data-intro on <html> before React loads.
      suppressHydrationWarning
      className={cn("h-full", "antialiased", GeistSans.variable, GeistMono.variable, "font-sans")}
    >
      <body className="min-h-full flex flex-col">
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
