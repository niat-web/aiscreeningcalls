import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  envDir: "../../",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src")
    }
  },
  server: {
    port: 5173
  },
  build: {
    rollupOptions: {
      output: {
        // Split the big, rarely-changing vendor libraries out of the main app
        // bundle so the initial chunk is smaller and vendor code stays cached
        // across app deploys (the build previously shipped one ~1.75 MB chunk).
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-router-dom"],
          "data-vendor": ["@tanstack/react-query", "axios", "zustand"],
          "ui-vendor": ["lucide-react", "clsx"]
        }
      }
    }
  }
});
