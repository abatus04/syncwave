const rooms = require('./roomManager');

// One leading report opens a fixed window. Continuous traffic cannot postpone
// the flush. Read the live room at flush time so a newer seek or leave wins.
const pending = new WeakSet();
const WINDOW_MS = 100;

function scheduleDiagnostics(io, room) {
  if (pending.has(room)) return;
  pending.add(room);
  setTimeout(() => {
    pending.delete(room);
    if (rooms.getRoom(room.code) !== room || !room.clients.size) return;
    io.to(room.code).emit('room:update', rooms.toPublicState(room));
  }, WINDOW_MS).unref();
}

module.exports = { scheduleDiagnostics, WINDOW_MS };
