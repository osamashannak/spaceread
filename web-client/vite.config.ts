import {defineConfig, loadEnv} from 'vite'
import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/

// On a refresh, keeps the old page on the screen until the new one is complete, instead of an empty page for
// a moment. Asking for the entry script a second time doesn't run it twice, it only makes drawing wait for it.
// First visits don't wait, so a slow connection still shows the top bar early.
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

export default defineConfig(({ mode}) => {
  const env = loadEnv(mode, process.cwd());
  // The addresses that docker-compose.yaml gives the APIs on your computer. Never the live ones, so testing can't
  // change what students see.
  const professorProxyTarget = env.VITE_PROFESSOR_PROXY_TARGET || 'http://localhost:8082';
  const courseProxyTarget = env.VITE_COURSE_PROXY_TARGET || 'http://localhost:8081';
  const authProxyTarget = env.VITE_AUTH_PROXY_TARGET || 'http://localhost:8083';
  const assetBase = (() => {
    if (mode !== 'production') {
      return '/';
    }

    const assetsUrl = env.VITE_ASSETS_URL?.replace(/\/+$/, '');
    const appVersion = env.VITE_APP_VERSION?.replace(/^\/+|\/+$/g, '');
    if (!assetsUrl) {
      return '/';
    }

    return appVersion ? `${assetsUrl}/${appVersion}/` : `${assetsUrl}/`;
  })();

  return {
    plugins: [react(),
      // Bundles for old browsers take most of the build, so scripts/build-quick.mjs skips them.
      !process.env.SKIP_LEGACY_BUNDLES && legacy({
        targets: ['defaults', 'not IE 11', 'iOS >= 11'],
      }),
      {
        name: 'module-preload',
        enforce: 'post',
        apply: 'build',
        transformIndexHtml(html) {
          return html
              .replace(/<link rel="modulepreload" crossorigin href="(.*)">/g, '<link rel="preload" as="script" crossorigin href="$1">')
              .replace(/<script type="module" crossorigin src="[^"]*"><\/script>/, (entry) => entry + HOLD_ON_REFRESH)
        }
      },

    ],
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), 'src'),
      },
    },
    server: {
      watch: {
        usePolling: true,
        interval: 100,
      },
      proxy: {
        // Proxy for the Professor API
        '/api/professor': {
          target: professorProxyTarget,
          changeOrigin: true,
          secure: false, // often needed for HTTPS targets
          rewrite: (path) => path.replace(/^\/api\/professor/, ''),
        },

        // Proxy for the Course API
        '/api/course': {
          target: courseProxyTarget,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/api\/course/, ''),
        },

        '/api/auth': {
          target: authProxyTarget,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/api\/auth/, ''),
        },
      },
    },
    esbuild: {
      // Work around an esbuild/Vite chunk transpile issue during production builds.
      // All configured modern targets already support destructuring syntax.
      supported: {
        destructuring: true,
      },
    },
    build: {
      emptyOutDir: true,
      cssCodeSplit: true,
      assetsDir: "",
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              return 'vendor';
            }
          },
          assetFileNames: "assets/[name].[hash].[ext]",
          chunkFileNames: "assets/[name].[hash].js",
          entryFileNames: "assets/[name].[hash].js",
          format: "es",
        }
      },
      modulePreload: true,
    },
    base: assetBase,
  }
})
