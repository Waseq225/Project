const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Serve static files from /public
app.use(
  express.static(path.join(__dirname, 'public'), {
    etag: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-store');
    },
  })
);

// Socket.IO attached to the same server (not used yet)
io.on('connection', (socket) => {
  // Placeholder for future multiplayer logic
});

server.listen(PORT, () => {
  console.log(`Honda Wars running at http://localhost:${PORT}`);
});