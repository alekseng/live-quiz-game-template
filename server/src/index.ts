import { WebSocketServer, WebSocket } from 'ws';
import { WSMessage, RegData, User, CreateGameData, Game, JoinGameData, Player, StartGameData, AnswerData } from './types.js';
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

  ws.on('close', () => {
    handleDisconnect(ws);
  });
});

function handleDisconnect(ws: WebSocket) {
  const user = Array.from(users.values()).find(u => u.ws === ws);
  if (!user) return;

  games.forEach(game => {
    const playerIndex = game.players.findIndex(p => p.ws === ws);
    if (playerIndex !== -1) {
      game.players.splice(playerIndex, 1);
      if (game.status === 'waiting') {
        broadcastToGame(game, {
          type: 'update_players',
          data: game.players.map(p => ({
            name: p.name,
            index: p.index,
            score: p.score
          })),
          id: 0
        });
      }
    }
  });
}

function handleMessage(ws: WebSocket, message: WSMessage) {
  const { type, data, id } = message;

  switch (type) {
    case 'reg':
      handleReg(ws, data, id);
      break;
    case 'create_game':
      handleCreateGame(ws, data, id);
      break;
    case 'join_game':
      handleJoinGame(ws, data, id);
      break;
    case 'start_game':
      handleStartGame(ws, data, id);
      break;
    case 'answer':
      handleAnswer(ws, data, id);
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

function broadcastToGame(game: Game, message: any) {
  const msg = JSON.stringify(message);
  const host = Array.from(users.values()).find(u => u.index === game.hostId);
  if (host?.ws) host.ws.send(msg);
  game.players.forEach(p => {
    if (p.ws) p.ws.send(msg);
  });
}

function handleJoinGame(ws: WebSocket, data: JoinGameData, id: number) {
  const user = Array.from(users.values()).find(u => u.ws === ws);
  if (!user) return;

  const game = gamesByCode.get(data.code);
  if (!game) {
    ws.send(JSON.stringify({
      type: 'error',
      data: {
        message: 'Game not found'
      },
      id
    }));
    return;
  }

  const player: Player = {
    name: user.name,
    index: user.index,
    score: 0,
    ws
  };

  game.players.push(player);

  ws.send(JSON.stringify({
    type: 'game_joined',
    data: {
      gameId: game.id
    },
    id
  }));

  broadcastToGame(game, {
    type: 'player_joined',
    data: {
      playerName: user.name,
      playerCount: game.players.length
    },
    id: 0
  });

  broadcastToGame(game, {
    type: 'update_players',
    data: game.players.map(p => ({
      name: p.name,
      index: p.index,
      score: p.score
    })),
    id: 0
  });
}

function handleStartGame(ws: WebSocket, data: StartGameData, id: number) {
  const game = games.get(data.gameId);
  if (!game) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Game not found' },
      id
    }));
    return;
  }

  const user = Array.from(users.values()).find(u => u.ws === ws);
  if (!user || user.index !== game.hostId) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Only the host can start the game' },
      id
    }));
    return;
  }

  if (game.status !== 'waiting') {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Game already started' },
      id
    }));
    return;
  }

  game.status = 'in_progress';
  game.currentQuestion = 0;
  game.playerAnswers.clear();

  sendQuestion(game);
}

function sendQuestion(game: Game) {
  const question = game.questions[game.currentQuestion];
  game.questionStartTime = Date.now();

  broadcastToGame(game, {
    type: 'question',
    data: {
      questionNumber: game.currentQuestion + 1,
      totalQuestions: game.questions.length,
      text: question.text,
      options: question.options,
      timeLimitSec: question.timeLimitSec
    },
    id: 0
  });

  game.questionTimer = setTimeout(() => {
    endQuestion(game);
  }, question.timeLimitSec * 1000);
}

function handleAnswer(ws: WebSocket, data: AnswerData, id: number) {
  const game = games.get(data.gameId);
  if (!game) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Game not found' },
      id
    }));
    return;
  }

  if (game.status !== 'in_progress') {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Game not in progress' },
      id
    }));
    return;
  }

  const player = game.players.find(p => p.ws === ws);
  if (!player) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Player not in game' },
      id
    }));
    return;
  }

  if (game.playerAnswers.has(player.index.toString())) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Answer already submitted' },
      id
    }));
    return;
  }

  if (data.questionIndex !== game.currentQuestion) {
    ws.send(JSON.stringify({
      type: 'error',
      data: { message: 'Invalid question index' },
      id
    }));
    return;
  }

  const timestamp = Date.now();
  game.playerAnswers.set(player.index.toString(), {
    answerIndex: data.answerIndex,
    timestamp
  });

  ws.send(JSON.stringify({
    type: 'answer_accepted',
    data: {
      questionIndex: data.questionIndex
    },
    id
  }));

  if (game.playerAnswers.size === game.players.length) {
    if (game.questionTimer) {
      clearTimeout(game.questionTimer);
      game.questionTimer = undefined;
    }
    endQuestion(game);
  }
}

function endQuestion(game: Game) {
  const question = game.questions[game.currentQuestion];
  const results = game.players.map(player => {
    const answer = game.playerAnswers.get(player.index.toString());
    let pointsEarned = 0;
    let correct = false;
    let answered = !!answer;

    if (answer && answer.answerIndex === question.correctIndex) {
      correct = true;
      const timeTaken = (answer.timestamp - (game.questionStartTime || 0)) / 1000;
      const timeLimit = question.timeLimitSec;
      const timeRemaining = Math.max(0, timeLimit - timeTaken);
      pointsEarned = Math.round(1000 * (timeRemaining / timeLimit));
      player.score += pointsEarned;
    }

    return {
      name: player.name,
      answered,
      correct,
      pointsEarned,
      totalScore: player.score
    };
  });

  broadcastToGame(game, {
    type: 'question_result',
    data: {
      questionIndex: game.currentQuestion,
      correctIndex: question.correctIndex,
      playerResults: results
    },
    id: 0
  });

  setTimeout(() => {
    nextQuestion(game);
  }, 3000);
}

function nextQuestion(game: Game) {
  game.currentQuestion++;
  game.playerAnswers.clear();
  if (game.currentQuestion < game.questions.length) {
    sendQuestion(game);
  } else {
    finishGame(game);
  }
}

function finishGame(game: Game) {
  game.status = 'finished';
  const scoreboard = game.players
    .map(p => ({ name: p.name, score: p.score }))
    .sort((a, b) => b.score - a.score)
    .map((p, i) => ({ ...p, rank: i + 1 }));

  broadcastToGame(game, {
    type: 'game_finished',
    data: {
      scoreboard
    },
    id: 0
  });
}