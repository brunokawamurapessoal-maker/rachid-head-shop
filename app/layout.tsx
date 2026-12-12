import type { Metadata, Viewport } from "next";
import { Anton, Newsreader } from "next/font/google";
import { RegistrarServiceWorker } from "@/app/components/InstalarApp";
import "./globals.css";

const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-anton",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-newsreader",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Rachid Head Shop | Cultura, qualidade e estilo",
  description:
    "Produtos selecionados, catálogo online e entrega para todo o Brasil. Rachid Head Shop, Fortaleza — CE.",
  manifest: "/manifest-loja.webmanifest",
  icons: {
    icon: [
      { url: "/api/icones/loja?size=192", sizes: "192x192", type: "image/png" },
      { url: "/api/icones/loja?size=512", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/api/icones/loja?size=180", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Rachid",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#3F5D4A",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${anton.variable} ${newsreader.variable}`}>
      <body>
        <RegistrarServiceWorker />
        {children}
      </body>
    </html>
  );
}
