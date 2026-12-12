import { createRelay } from "./server.ts";

const relay = createRelay({
  directory: process.env.PICA_RELAY_DATA ?? "./data",
  ...(process.env.PICA_RELAY_ORIGINS && { origins: process.env.PICA_RELAY_ORIGINS }),
});
relay.server.listen(Number(process.env.PICA_RELAY_PORT ?? 8787), process.env.PICA_RELAY_HOST ?? "127.0.0.1");
const stop = () => { void relay.close(); };
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
