import type { Express } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";

/**
 * Start an Express app on an ephemeral loopback port and return its base URL.
 * The server and any keep-alive connections are closed automatically after
 * the test via `t.after()`.
 */
export async function startTestServer(
  t: Pick<TestContext, "after">,
  app: Express
): Promise<string> {
  const server: Server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}
