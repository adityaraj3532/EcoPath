import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

// Browsers only honour a charset declared in the first 1024 bytes. The single
// file bundle inlines CSS first, so move the declaration back to the top or
// the offline EcoRoute.html shows "Â·" for "·" when opened from disk.
const charsetFirst: Plugin = {
  name: "charset-first",
  enforce: "post",
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle))
      if (file.type === "asset" && file.fileName.endsWith(".html")) {
        const html = String(file.source).replace(/<meta charset="utf-8"\s*\/?>/i, "");
        file.source = html.replace(
          /^(<!doctype html>\s*)/i,
          '$1<meta charset="utf-8" />\n',
        );
      }
  },
};
export default defineConfig({
  plugins: [react(), tailwind(), viteSingleFile(), charsetFirst],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
