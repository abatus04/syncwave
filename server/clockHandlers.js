const { scheduleDiagnostics } = require('./diagnosticsBatch');
const roomManager = require('./roomManager');

function registerClockHandlers(io, socket) {
  socket.on('clock:report', ({ rtt, offsetMs, status } = {}, ack) => {
    const room = roomManager.updateClientDiagnostics(socket.id, {
      rtt: typeof rtt === 'number' ? rtt : null,
      offsetMs: typeof offsetMs === 'number' ? offsetMs : null,
      status: status || 'unsynced',
    });
    if (room) scheduleDiagnostics(io, room);
    ack?.({ ok: !!room });
  });
}

module.exports = registerClockHandlers;
