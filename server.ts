import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { handleMcp, type View } from './mcp.ts';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8',
};

// The page and its MCP server on one origin, as the deployed site serves them.
export async function startServer(port = 0, view: View = 'verdict') {
  const server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname === '/api/mcp') return await handleMcp(request, response, view);
      const file = pathname === '/' ? 'index.html' : pathname.slice(1);
      const type = TYPES[file.split('.').at(-1)!];
      if (!type || !/^[\w-]+(\/[\w-]+)*\.\w+$/.test(file)) return void response.writeHead(404).end('Not found');
      const body = await readFile(new URL(`./public/${file}`, import.meta.url)).catch(() => null);
      if (body) response.writeHead(200, { 'content-type': type }).end(body);
      else response.writeHead(404).end('Not found');
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { url, close: () => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }) };
}

if (import.meta.url === `file://${encodeURI(process.argv[1] ?? '')}`) {
  const { url } = await startServer(Number(process.env.PORT ?? 4321));
  console.log(`Open ${url}`);
}
