import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { buildA2uiEmbed } from "../../scripts/a2ui-embed.mjs";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "brigadier-a2ui",
      apply: "build",
      async buildStart() {
        this.emitFile({ type: "asset", fileName: "a2ui.html", source: await buildA2uiEmbed() });
      },
    },
    {
      name: "brigadier-a2ui-dev",
      apply: "serve",
      configureServer(server) {
        let embed: Promise<string> | undefined;
        server.watcher.on("change", (path) => {
          if (path.includes("/a2ui/") || path === `${server.config.root}/src/theme.css`) embed = undefined;
        });
        server.middlewares.use("/a2ui.html", async (_req, res, next) => {
          try {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            embed ??= buildA2uiEmbed();
            res.end(await embed);
          } catch (error) {
            embed = undefined;
            next(error);
          }
        });
      },
    },
  ],
});
