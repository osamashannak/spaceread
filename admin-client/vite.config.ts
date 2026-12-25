import {defineConfig, loadEnv} from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// On a refresh, keeps the old page on the screen until the new one is complete, instead of an empty page for
// a moment. Asking for the entry script a second time doesn't run it twice, it only makes drawing wait for it.
const HOLD_ON_REFRESH = `<script>
(function () {
  try {
    if (performance.getEntriesByType("navigation")[0].type === "navigate") return;
    var script = document.createElement("script");
    script.type = "module";
    script.crossOrigin = "";
    script.setAttribute("blocking", "render");
    script.src = document.querySelector("script[type=module][src]").src;
    document.head.appendChild(script);
  } catch (e) {}
})();
</script>`;

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd());
  const productionBase = env.VITE_ADMIN_ASSETS_URL && env.VITE_ADMIN_APP_VERSION
      ? `${env.VITE_ADMIN_ASSETS_URL}/${env.VITE_ADMIN_APP_VERSION}/`
      : "/";
  const proxyConfig = (prefix: string, target: string) => ({
    target,
    changeOrigin: true,
    secure: false,
    rewrite: (requestPath: string) => requestPath.replace(new RegExp(`^${prefix}`), ""),
  });
  const proxy = {
    ...(env.VITE_COURSE_PROXY_TARGET ? {"/api/course": proxyConfig("/api/course", env.VITE_COURSE_PROXY_TARGET)} : {}),
    ...(env.VITE_AUTH_PROXY_TARGET ? {"/api/auth": proxyConfig("/api/auth", env.VITE_AUTH_PROXY_TARGET)} : {}),
    ...(env.VITE_ADMIN_PROXY_TARGET ? {"/api/admin": proxyConfig("/api/admin", env.VITE_ADMIN_PROXY_TARGET)} : {}),
  };

  return {
    plugins: [
      react(),
      {
        name: "hold-on-refresh",
        apply: "build",
        enforce: "post",
        transformIndexHtml: (html) => html.replace(/<script type="module" crossorigin src="[^"]*"><\/script>/, (entry) => entry + HOLD_ON_REFRESH),
      },
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      watch: {
        usePolling: true,
        interval: 100,
      },
      proxy,
    },
    build: {
      emptyOutDir: true,
      cssCodeSplit: true,
      assetsDir: "assets",
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            // Only the file review screen loads PDF.js.
            if (id.includes("pdfjs-dist")) return "pdf";
            if (id.includes("node_modules")) return "vendor";
          },
          assetFileNames: "assets/[name].[hash].[ext]",
          chunkFileNames: "assets/[name].[hash].js",
          entryFileNames: "assets/[name].[hash].js",
          format: "es",
        },
      },
    },
    worker: {format: "es"},
    base: mode === "production" ? productionBase : "/",
  };
});
