import { Suspense } from "react";
import { RouterProvider } from "react-router-dom";
import { router } from "./router";
import { ToastProvider } from "./components/ui/Toast";
import { RouteFallback } from "./components/ui/RouteFallback";

export default function App() {
  return (
    <>
      {/* Catch-all Suspense boundary for lazily-loaded routes (public pages,
          docs, and the no-layout shell). Authenticated routes have a closer
          boundary inside AppLayout so the sidebar stays mounted during loads. */}
      <Suspense fallback={<RouteFallback />}>
        <RouterProvider router={router} />
      </Suspense>
      <ToastProvider />
    </>
  );
}
