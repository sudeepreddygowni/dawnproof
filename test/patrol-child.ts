import { DatabaseSync } from 'node:sqlite';
import { claimPatrol, patrolWindow } from '../src/final-dawn.js';

const [path, ...args] = process.argv.slice(2);
if (!process.send || !path) throw new Error('Missing test IPC');
const db = new DatabaseSync(path);
claimPatrol(db, patrolWindow(args, Date.now()));
process.send('claimed');
process.on('message', () => db.close());
