const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

// 대기열 관리
let waitingUsers = [];

// 개인정보 및 SNS 공유 차단 키워드
const forbiddenPatterns = [
  /@/, /아이디/, /계정/, /트위터/, /인스타/, /카톡/, /카카오/, /오픈채팅/, /오카/,
  /라인/, /디코/, /디스코드/, /전화/, /번호/, /연락처/, /010/, /http/, /www/
];

function containsPersonalInfo(text) {
  const cleanText = text.replace(/\s+/g, '').toLowerCase();
  return forbiddenPatterns.some(pattern => pattern.test(cleanText));
}

io.on('connection', (socket) => {
  // 매칭 시작
  socket.on('findMatch', ({ mode, member, album }) => {
    // 기존 대기열에서 제거
    waitingUsers = waitingUsers.filter(u => u.id !== socket.id);

    // 조건에 맞는 상대 찾기
    const partnerIndex = waitingUsers.findIndex(user => {
      if (user.mode !== mode) return false;
      if (mode === 'member') return user.member === member;
      if (mode === 'album') return user.album === album;
      return true; // 'random' 모드
    });

    if (partnerIndex !== -1) {
      const partner = waitingUsers.splice(partnerIndex, 1)[0];
      const roomId = `room_${socket.id}_${partner.id}`;

      socket.join(roomId);
      partner.socket.join(roomId);

      socket.roomId = roomId;
      partner.socket.roomId = roomId;

      const matchInfo = mode === 'member' ? `최애 멤버 [${member}]` :
                        mode === 'album' ? `최애 앨범 [${album}]` : '완전 랜덤';

      io.to(roomId).emit('matched', { matchInfo });
    } else {
      waitingUsers.push({ id: socket.id, socket, mode, member, album });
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
  // 채팅 나가기
  socket.on('leaveChat', () => {
    handleDisconnect(socket);
  });

  socket.on('disconnect', () => {
    handleDisconnect(socket);
  });

  function handleDisconnect(sock) {
    waitingUsers = waitingUsers.filter(u => u.id !== sock.id);
    if (sock.roomId) {
      sock.to(sock.roomId).emit('partnerLeft', '상대방이 떠났습니다.');
      sock.leave(sock.roomId);
      sock.roomId = null;
    }
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
