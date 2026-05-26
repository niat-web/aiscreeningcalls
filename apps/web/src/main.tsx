import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { queryClient } from "./lib/queryClient";
import { AudioPlayerProvider } from "./components/ui/AudioPlayerProvider";
import { FloatingAudioPlayer } from "./components/ui/FloatingAudioPlayer";
import "./styles/tokens.css";
import "./styles/app.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AudioPlayerProvider>
        <App />
        <FloatingAudioPlayer />
      </AudioPlayerProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
