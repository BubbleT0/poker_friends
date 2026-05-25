import { io } from 'socket.io-client';

const isDev = import.meta.env.DEV;
const host = window.location.hostname;
const devUrl = `http://${host}:3001`;
const prodUrl = window.location.origin;
const URL = import.meta.env.VITE_SERVER_URL || (isDev ? devUrl : prodUrl);

export const socket = io(URL, {
  transports: ['websocket', 'polling'],
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 800,
  reconnectionDelayMax: 3000
});
