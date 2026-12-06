import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

const LOOPBACK_HOST = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

function resolveProxyTarget(rawUrl: string | undefined, token: string | undefined): string {
  const target = rawUrl?.trim() || "http://localhost:8080";
  if (!token?.trim()) return target;
  const parsed = new URL(target);
  if (parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK_HOST.test(parsed.hostname))) {
    return target;
  }
  throw new Error(
    "BONDREN_TOKEN is set; BONDREN_API_URL must use https:// or a local loopback http:// address.",
  );
}

export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxiesRequests = command === "serve" || isPreview === true;
  return {
    base: "./",
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-query"],
    },
    server: {
      proxy: {
        "/api": {
          target: resolveProxyTarget(
            env.BONDREN_API_URL,
            proxiesRequests ? env.BONDREN_TOKEN : undefined,
          ),
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyRequest) => {
              if (env.BONDREN_TOKEN) {
                proxyRequest.setHeader("Authorization", `Bearer ${env.BONDREN_TOKEN}`);
              }
            });
          },
        },
      },
    },
  };
});
