import { createApp } from './api/app.ts';
import { openDatabase } from './database/db.ts';

const db = openDatabase(process.env.DATABASE_PATH || './twiggy.sqlite');
const port = Number(process.env.PORT || 3000);
const server = createApp(db).listen(port, () => {
  console.log('Listening on port', port);
});
server.on('close', () => db.close());
