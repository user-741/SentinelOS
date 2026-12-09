import type { MetadataRoute } from "next";

/** Makes the console installable as an app (Windows, macOS, Android, iOS). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "SentinelOS",
    short_name: "SentinelOS",
    description: "Endpoint monitoring and remote IT support",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: "#0f1218",
    theme_color: "#0f1218",
    orientation: "any",
    categories: ["business", "productivity", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Devices", url: "/devices", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Devices needing attention", url: "/devices?status=ATTENTION", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
