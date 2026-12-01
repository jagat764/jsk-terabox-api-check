import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TerraPlay by Noob_JSK — ad-free video player",
    short_name: "TerraPlay",
    description: "A quiet, local-first video player by Noob_JSK.",
    start_url: "/",
    display: "standalone",
    background_color: "#090d12",
    theme_color: "#090d12",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" }],
  };
}
