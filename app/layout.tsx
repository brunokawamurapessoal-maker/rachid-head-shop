import type { Metadata, Viewport } from "next";
import { Anton, Newsreader } from "next/font/google";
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
  metadataBase: new URL("https://rachidheadshop.com.br"),
  title: "Rachid Head Shop | Cultura, qualidade e estilo",
  description:
    "Produtos selecionados, catálogo online e entrega para todo o Brasil. Rachid Head Shop, Fortaleza — CE.",
  openGraph: {
    title: "Rachid Head Shop",
    description: "Cultura, qualidade e estilo — tabacaria em Fortaleza, catálogo online e entrega para todo o Brasil.",
    url: "https://rachidheadshop.com.br",
    siteName: "Rachid Head Shop",
    locale: "pt_BR",
    type: "website",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Rachid Head Shop — Cultura, qualidade e estilo" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Rachid Head Shop",
    description: "Cultura, qualidade e estilo — tabacaria em Fortaleza, catálogo online e entrega para todo o Brasil.",
    images: ["/opengraph-image"],
  },
};

export const viewport: Viewport = {
  themeColor: "#dcd9d4",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${anton.variable} ${newsreader.variable}`}>
      <body>{children}</body>
    </html>
  );
}
