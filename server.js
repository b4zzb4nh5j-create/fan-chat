const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

// 대기열 및 방 상태 관리
let waitingUsers = [];
const rooms = new Map();

// 개인정보 및 SNS 공유 차단 키워드
const forbiddenPatterns = [
  /@/, /아이디/, /계정/, /트위터/, /인스타/, /카톡/, /카카오/, /오픈채팅/, /오카/,
  /라인/, /디코/, /디스코드/, /전화/, /번호/, /연락처/, /010/, /http/, /www/
];

function containsPersonalInfo(text) {
  const cleanText = text.replace(/\s+/g, '').toLowerCase();
  return forbiddenPatterns.some(pattern => pattern.test(cleanText));
}

function removeFromWaiting(socketId) {
  waitingUsers = waitingUsers.filter(user => user.id !== socketId);
}

function handleDisconnect(socket) {
  removeFromWaiting(socket.id);

  const roomId = socket.roomId;
  if (roomId && rooms.has(roomId)) {
    const roomUsers = rooms.get(roomId);
    rooms.delete(roomId);

    roomUsers.forEach(userSocket => {
      userSocket.roomId = null;
      if (userSocket.id !== socket.id) {
        userSocket.leave(roomId);
        userSocket.emit('partnerDisconnected', {
          message: '상대방이 대화를 종료했습니다.'
        });
      }
    });
  }

  socket.leave(roomId || '');
  socket.roomId = null;
}

function isSameCondition(a, b) {
  const modeA = a.mode || 'random';
  const modeB = b.mode || 'random';
  if (modeA !== modeB) return false;

  if (modeA === 'member') {
    return (a.member || '') === (b.member || '');
  }
  if (modeA === 'album') {
    return (a.album || '') === (b.album || '');
  }
  return true;
}

io.on('connection', (socket) => {
  // 매칭 시작
  socket.on('findMatch', ({ mode = 'random', member = '', album = '' } = {}) => {
    handleDisconnect(socket);

    const requestInfo = {
      id: socket.id,
      socket,
      mode,
      member,
      album
    };

    const partnerIndex = waitingUsers.findIndex(user =>
      user.id !== socket.id &&
      user.socket.connected &&
      isSameCondition(user, requestInfo)
    );

    if (partnerIndex !== -1) {
      const [partner] = waitingUsers.splice(partnerIndex, 1);
      const roomId = `room_${socket.id}_${partner.id}_${Date.now()}`;

      socket.roomId = roomId;
      partner.socket.roomId = roomId;

      socket.join(roomId);
      partner.socket.join(roomId);

      rooms.set(roomId, [partner.socket, socket]);

      const matchInfo = {
        roomId,
        mode,
        member,
        album
      };

      io.to(roomId).emit('matched', { matchInfo });
    } else {
      waitingUsers.push(requestInfo);
      socket.emit('waiting');
    }
  });

  // 메시지 전송
  socket.on('sendMessage', (msg) => {
    if (!socket.roomId) return;

    if (containsPersonalInfo(msg)) {
      socket.emit('systemWarning', '⚠️ 개인정보나 SNS 아이디 공유는 금지되어 있습니다!');
      return;
    }

    socket.to(socket.roomId).emit('receiveMessage', msg);
  });

  socket.on('typing', () => {
    if (!socket.roomId) return;
    socket.to(socket.roomId).emit('partnerTyping');
  });

  socket.on('stopTyping', () => {
    if (!socket.roomId) return;
    socket.to(socket.roomId).emit('partnerStopTyping');
  });

  // 다음 상대 매칭
  socket.on('nextMatch', (payload = {}) => {
    handleDisconnect(socket);
    const mode = payload.mode || 'random';
    const member = payload.member || '';
    const album = payload.album || '';

    const requestInfo = { id: socket.id, socket, mode, member, album };
    const partnerIndex = waitingUsers.findIndex(user =>
      user.id !== socket.id &&
      user.socket.connected &&
      isSameCondition(user, requestInfo)
    );

    if (partnerIndex !== -1) {
      const [partner] = waitingUsers.splice(partnerIndex, 1);
      const roomId = `room_${socket.id}_${partner.id}_${Date.now()}`;
      socket.roomId = roomId;
      partner.socket.roomId = roomId;
      socket.join(roomId);
      partner.socket.join(roomId);
      rooms.set(roomId, [partner.socket, socket]);
      io.to(roomId).emit('matched', {
        matchInfo: { roomId, mode, member, album }
      });
    } else {
      waitingUsers.push(requestInfo);
      socket.emit('waiting');
    }
  });

  // 채팅 나가기
  socket.on('leaveChat', () => {
    handleDisconnect(socket);
    socket.emit('leftChat');
  });

  socket.on('disconnect', () => {
    handleDisconnect(socket);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
