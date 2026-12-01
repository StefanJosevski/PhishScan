import { JSONFilePreset } from "lowdb/node";
import { Pool } from "pg";
import path from "path";
import { fileURLToPath } from "url";

export type Scan = {
  id: number;
  filename: string;
  risk_tier: string;
  indicators: string[];
  reported: boolean;
  created_at: string;
};

export type User = {
  id: number;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  avatar: string | null; // base64 data URL, or null for initials fallback
  totpSecret: string | null;
  totpEnabled: boolean;
  created_at: string;
};

type Data = {
  scans: Scan[];
  nextId: number;
  users: User[];
  nextUserId: number;
};

const defaultData: Data = { scans: [], nextId: 1, users: [], nextUserId: 1 };

// Resolve the db file relative to THIS file's location, not the current
// working directory, so it's always written in the same place no matter
// which folder the server is started from.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, "..", "phishscan-db.json");

type Database = {
  data: Data;
  read: () => Promise<void>;
  write: () => Promise<void>;
};

let db: Database;

if (process.env.DATABASE_URL) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(
    "CREATE TABLE IF NOT EXISTS app_data (id integer primary key, data jsonb not null)",
  );
  const result = await pool.query<{ data: Data }>(
    "SELECT data FROM app_data WHERE id = 1",
  );
  const data = result.rows[0]?.data ?? { ...defaultData };

  let writeQueue: Promise<void> = Promise.resolve();
  db = {
    data,
    read: async () => {
      await writeQueue;
    },
    write: async () => {
      const payload = JSON.stringify(data);
      const write = writeQueue.then(async () => {
        await pool.query(
          "INSERT INTO app_data (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data",
          [payload],
        );
      });
      writeQueue = write.then(
        () => undefined,
        () => undefined,
      );
      await write;
    },
  };
} else {
  db = await JSONFilePreset<Data>(dbPath, defaultData);
}

// Backfill data created before users and TOTP fields were added.
db.data.users ??= [];
db.data.nextUserId ??= 1;
for (const u of db.data.users) {
  if (u.totpSecret === undefined) u.totpSecret = null;
  if (u.totpEnabled === undefined) u.totpEnabled = false;
}
await db.write();

export default db;

