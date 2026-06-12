import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { queryClient } from "./lib/queryClient";
import { AudioPlayerProvider } from "./components/ui/AudioPlayerProvider";
import { FloatingAudioPlayer } from "./components/ui/FloatingAudioPlayer";
import { GlobalLoadingBar } from "./components/ui/GlobalLoadingBar";
import { initTheme } from "./stores/themeStore";
import { startAnimatedFavicon } from "./lib/animatedFavicon";
import { reloadForStaleChunk } from "./lib/chunkReload";
import "./styles/tokens.css";
import "./styles/app.css";

// Vite fires `vite:preloadError` when a <link rel="modulepreload"> chunk fails
// to load — almost always a stale hashed asset after a redeploy. Recover by
// reloading once (guarded against loops) so the user never sees a dead screen.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault(); // stop Vite from throwing the error to the console/app
  reloadForStaleChunk();
});

// Apply the saved theme before first paint to avoid a flash of the wrong theme.
initTheme();

// Animate the browser-tab icon (gentle breathing orb). No-ops under reduced-motion.
startAnimatedFavicon();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AudioPlayerProvider>
        <GlobalLoadingBar />
        <App />
        <FloatingAudioPlayer />
      </AudioPlayerProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
