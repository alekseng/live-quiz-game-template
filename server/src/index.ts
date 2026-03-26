import { WebSocketServer, WebSocket } from 'ws';
import { WSMessage, RegData, User, CreateGameData, Game } from './types.js';
import { users, games, gamesByCode } from './store.js';

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

const wss = new WebSocketServer({ port: PORT }, () => {
  console.log(`WebSocket server is running on ws://localhost:${PORT}`);
});

wss.on('connection', (ws: WebSocket) => {
  ws.on('message', (data: string) => {
    try {
      const message: WSMessage = JSON.parse(data.toString());
      handleMessage(ws, message);
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });
});

function handleMessage(ws: WebSocket, message: WSMessage) {
  const { type, data, id } = message;

  switch (type) {
    case 'reg':
      handleReg(ws, data, id);
      break;
    case 'create_game':
      handleCreateGame(ws, data, id);
      break;
    default:
      console.warn(`Unknown message type: ${type}`);
  }
}

function handleReg(ws: WebSocket, data: RegData, id: number) {
  const { name, password } = data;
  let user = users.get(name);

  if (user) {
    if (user.password !== password) {
      ws.send(JSON.stringify({
        type: 'reg',
        data: {
          name,
          index: '',
          error: true,
          errorText: 'Incorrect password'
        },
        id
      }));
      return;
    }
  } else {
    const index = Math.random().toString(36).substring(2, 9);
    user = { name, password, index, ws };
    users.set(name, user);
  }

  user.ws = ws;

  ws.send(JSON.stringify({
    type: 'reg',
    data: {
      name,
      index: user.index,
      error: false,
      errorText: ''
    },
    id
  }));
}

function handleCreateGame(ws: WebSocket, data: CreateGameData, id: number) {
  const host = Array.from(users.values()).find(u => u.ws === ws);
  if (!host) return;

  const gameId = Math.random().toString(36).substring(2, 10);
  const code = Math.random().toString(36).substring(2, 8).toUpperCase();

  const newGame: Game = {
    id: gameId,
    code,
    hostId: host.index,
    questions: data.questions,
    players: [],
    currentQuestion: -1,
    status: 'waiting',
    playerAnswers: new Map()
  };

  games.set(gameId, newGame);
  gamesByCode.set(code, newGame);

  ws.send(JSON.stringify({
    type: 'game_created',
    data: {
      gameId,
      code
    },
    id
  }));
}