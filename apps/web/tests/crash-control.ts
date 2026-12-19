import { synthetic, transaction } from '../lib/database.ts';
if (!synthetic()) throw new Error('Test database only');
await transaction(async (db) => {
  await db("INSERT INTO reports(workspace,command,body) SELECT workspace,id,'{}' FROM commands");
  process.exit(73);
});
