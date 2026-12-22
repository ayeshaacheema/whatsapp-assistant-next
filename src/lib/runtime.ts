import "server-only";

import { openDatabase, type DB } from "./assistant/db/database";
import { Assistant } from "./assistant/assistant";
import { config } from "./assistant/config";

// One database + assistant per server instance (survives hot reloads in dev).
const g = globalThis as unknown as { __db?: DB; __assistant?: Assistant };

export function getDb(): DB {
  return (g.__db ??= openDatabase(config.dbPath));
}

export function getAssistant(): Assistant {
  return (g.__assistant ??= new Assistant(getDb()));
}
