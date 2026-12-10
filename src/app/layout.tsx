import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SentinelOS", template: "%s · SentinelOS" },
  description: "Endpoint monitoring and remote IT support",
  applicationName: "SentinelOS",
  appleWebApp: { capable: true, title: "SentinelOS", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0f1218",
  colorScheme: "dark",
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: BUFFER_PAGE_UPDATES }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
