import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "TerraPlay by Noob_JSK — your videos, uninterrupted",
    template: "%s · TerraPlay by Noob_JSK",
  },
  description: "A clean, ad-free player for TeraBox share links by Noob_JSK. No account or analytics, and your library stays on this device.",
  applicationName: "TerraPlay by Noob_JSK",
  authors: [{ name: "Noob_JSK", url: "https://t.me/noob_jsk" }],
  creator: "Noob_JSK",
  publisher: "Noob_JSK",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
  appleWebApp: {
    capable: true,
    title: "TerraPlay by Noob_JSK",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#090d12",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
