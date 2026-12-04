import { loadRuntimeConfig } from '../infrastructure/config.js';
import { createApp } from './app.js';

const config = loadRuntimeConfig();
const server = createApp();

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(JSON.stringify({ event: 'server_stopping', signal }));
  server.close((err) => {
    if (err) {
      console.error(
        JSON.stringify({
          event: 'server_close_error',
          message: err.message,
        })
      );
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify({ event: 'server_stopped' }));
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      event: 'server_started',
      host: config.host,
      port: config.port,
      nodeEnv: config.nodeEnv,
    })
  );
});
