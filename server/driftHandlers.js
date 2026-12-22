const { scheduleDiagnostics } = require('./diagnosticsBatch');
const roomManager = require('./roomManager');

function registerDriftHandlers(io, socket) {
  socket.on('playback:driftReport', ({ driftMs, correctionCount } = {}, ack) => {
    const room = roomManager.updatePlaybackDiagnostics(socket.id, {
      driftMs: typeof driftMs === 'number' ? driftMs : null,
      correctionCount: typeof correctionCount === 'number' ? correctionCount : 0,
    });
    if (room) scheduleDiagnostics(io, room);
    ack?.({ ok: !!room });
  });
}

module.exports = registerDriftHandlers;
