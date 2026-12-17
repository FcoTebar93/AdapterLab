import { createServer } from 'node:net';

export async function isPortFree(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function allocatePort(
  host: string,
  start: number,
  end: number,
  reserved: Set<number> = new Set(),
): Promise<number> {
  for (let port = start; port <= end; port += 1) {
    if (reserved.has(port)) continue;
    if (await isPortFree(host, port)) {
      return port;
    }
  }
  throw new Error(`No free inference port in range ${start}-${end} on ${host}`);
}
