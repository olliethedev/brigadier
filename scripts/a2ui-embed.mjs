import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const quoteEndTag = (code, tag) => code.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);

export async function buildA2uiEmbed() {
  const bundle = await build({
    root: at("../app/ui/src/a2ui/"),
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    resolve: {
      // Preserve GitHub-flavored Markdown without Streamdown's diagram
      // engine, WASM highlighter, and unrelated chat controls.
      alias: { streamdown: at("../app/ui/src/a2ui/markdown.tsx") },
    },
    plugins: [react(), tailwindcss()],
    build: {
      target: "safari17",
      write: false,
      cssCodeSplit: false,
      modulePreload: false,
      lib: {
        entry: at("../app/ui/src/a2ui/embed.tsx"),
        name: "BrigadierA2ui",
        formats: ["iife"],
        fileName: "embed",
      },
      rolldownOptions: {
        // The standard Map is replaced by a local renderer. The SDK's
        // optional MapLibre loader is never called.
        external: ["maplibre-gl"],
      },
    },
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  const script = quoteEndTag(output.find((file) => file.type === "chunk").code, "script");
  const compiledCss = output.find((file) => file.fileName.endsWith(".css")).source.toString();
  const theme = await readFile(at("../app/ui/src/theme.css"), "utf8");
  const embedTheme = theme.match(/\/\* A2UI embed styles \*\/([\s\S]+?)\/\* End of A2UI embed styles \*\//)?.[1];
  if (!embedTheme) throw new Error("A2UI embed styles are missing from theme.css");
  const styles = quoteEndTag(compiledCss + embedTheme, "style");
  const license = await readFile(at("../app/ui/src/a2ui/playground/LICENSE"), "utf8");
  const digest = createHash("sha256").update(script).digest("base64");
  const policy = `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; form-action 'none'; base-uri 'none'`;
  return `<!doctype html>
<html lang="en" class="dark" data-a2ui-page>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>Interactive reply</title>
<!-- CopilotKit A2UI Playground (3e521eaa)
${license}
Offline coastline: Natural Earth 1:110m Land v5.1.2 (public domain).
-->
<style>${styles}</style>
</head>
<body><div id="root"></div><script>${script}</script></body>
</html>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = process.argv[2] ?? at("../mobile/modules/a2ui/ios/dist/embed.html");
  const html = await buildA2uiEmbed();
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, html);
}
