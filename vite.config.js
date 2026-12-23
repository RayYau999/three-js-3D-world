import { defineConfig } from 'vite';
import { attachRoomServer } from './server/rooms.js';

function configureRooms({ httpServer }) {
  if (httpServer) attachRoomServer(httpServer);
}

export default defineConfig({
  plugins: [{ name: 'port-sable-rooms', configureServer: configureRooms, configurePreviewServer: configureRooms }],
});
