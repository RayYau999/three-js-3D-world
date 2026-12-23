import { createServer } from 'node:http';
import { attachRoomServer } from './rooms.js';
import { ROOM_PATH } from '../src/teams.js';

const allowedOrigins = (process.env.PVP_ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
if (allowedOrigins.length === 0) throw new Error('Set PVP_ALLOWED_ORIGINS to the deployed game URL, including https://.');
for (const origin of allowedOrigins) {
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('PVP_ALLOWED_ORIGINS must contain only HTTP(S) origins, with no paths or credentials.');
  }
}

const port = Number(process.env.PORT ?? 8787);
const server = createServer((request, response) => {
  if (request.url === '/healthz' && request.method === 'GET') {
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('OK');
  } else {
    response.writeHead(404);
    response.end();
  }
});

server.on('upgrade', (request, socket) => {
  if (request.url !== ROOM_PATH) socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
});
attachRoomServer(server, { allowedOrigins, sameOrigin: false });
server.listen(port, '0.0.0.0', () => console.log(`Port Sable room server listening on port ${server.address().port}`));
