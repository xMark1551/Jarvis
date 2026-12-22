// Entry point: starts the local Jarvis server.
import http from "node:http";
import { PORT } from "./src/config.js";
import { handler } from "./src/routes.js";
import { current } from "./src/providers.js";

http.createServer(handler).listen(PORT, "127.0.0.1", () =>
  console.log(`Jarvis running at http://localhost:${PORT} (${current().provider}: ${current().model})`),
);
