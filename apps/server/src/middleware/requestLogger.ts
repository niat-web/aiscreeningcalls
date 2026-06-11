import morgan from "morgan";

// Skip the Fly health-check pings (GET /health, every 15s per machine) so they
// don't flood the logs. The health check still runs and still recycles broken
// machines — these requests just aren't printed.
export const requestLogger = morgan("dev", {
  skip: (req) => (req.url ?? "").split("?")[0] === "/health"
});
