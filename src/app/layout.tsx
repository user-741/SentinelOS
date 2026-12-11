import type { Metadata, Viewport } from "next";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./globals.css";
import { ConfirmHost } from "@/components/confirm";

export const metadata: Metadata = {
  title: { default: "SentinelOS", template: "%s · SentinelOS" },
  description: "Monitor and support the computers you look after",
  applicationName: "SentinelOS",
  appleWebApp: { capable: true, title: "SentinelOS", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#14243F" },
    { media: "(prefers-color-scheme: dark)", color: "#111418" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * Page updates (after a button saves something, and on navigation) arrive as a streamed response.
 * In testing, Next.js 15.5 sometimes stopped applying a streamed update part-way, leaving the old
 * data on screen and the button busy, while the same response read in one piece always worked.
 * Responses come from this computer or the local network, so reading them whole costs a few
 * milliseconds. Only page-data requests (`_rsc=`) are affected.
 */
const BUFFER_PAGE_UPDATES = `(function(){var f=window.fetch;if(!f||f.__sentinel)return;var w=function(input,init){return f.apply(this,arguments).then(function(r){var u=String(input&&input.url||input);if(u.indexOf("_rsc=")<0||!r.body)return r;return r.arrayBuffer().then(function(b){var o=new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers});try{Object.defineProperty(o,"url",{value:r.url});Object.defineProperty(o,"redirected",{value:r.redirected});}catch(e){}return o;});});};w.__sentinel=true;window.fetch=w;})();`;

/** Light, dark or follow the system. Runs before the page draws, so it never flashes the wrong theme. */
const THEME = `(function(){try{var t=localStorage.getItem("sentinel.theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        <script dangerouslySetInnerHTML={{ __html: BUFFER_PAGE_UPDATES }} />
      </head>
      <body>
        {children}
        <ConfirmHost />
      </body>
    </html>
  );
}
