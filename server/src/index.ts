import { WebSocketServer, WebSocket } from 'ws';
import { WSMessage } from './types.js';

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

const wss = new WebSocketServer({ port: PORT }, () => {
  console.log(`WebSocket server is running on ws://localhost:${PORT}`);
});

wss.on('connection', (ws: WebSocket) => {
  console.log('New client connected');

  ws.on('message', (data: string) => {
    try {
      const message: WSMessage = JSON.parse(data.toString());
      console.log('Received message:', message.type);
      handleMessage(ws, message);
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });

  ws.on('close', () => {
    console.log('Client disconnected');
  });
});

function handleMessage(ws: WebSocket, message: WSMessage) {
  const { type, data, id } = message;

  switch (type) {
    case 'reg':
      break;
    default:
      console.warn(`Unknown message type: ${type}`);
  }
}