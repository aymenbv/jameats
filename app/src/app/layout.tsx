import type { Metadata, Viewport } from "next";
import { Inter, Cairo, Playfair_Display } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { NoiseOverlay } from "@/components/NoiseOverlay";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic"],
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  style: ['normal', 'italic'],
});

export const metadata: Metadata = {
  title: "JamEats - ماتزيدش تضيع وقتك",
  description: "اطلب واستلم - نظام Click & Collect للجزائر",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "JamEats",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF8F5" },
    { media: "(prefers-color-scheme: dark)", color: "#0D0D12" },
  ],
};

const themeInitScript = `(function(){try{var raw=localStorage.getItem('jameats-theme');if(!raw)return;var parsed=JSON.parse(raw);var state=parsed&&typeof parsed==='object'&&'state' in parsed?parsed.state:parsed;if(!state||typeof state!=='object')return;var theme=state.theme;if(theme==='dark'||theme==='light'){document.documentElement.classList.toggle('dark',theme==='dark');}var lang=state.language;if(lang==='ar'||lang==='fr'||lang==='en'){document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className={`${inter.variable} ${cairo.variable} ${playfair.variable} antialiased`}>
        <NoiseOverlay />
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
