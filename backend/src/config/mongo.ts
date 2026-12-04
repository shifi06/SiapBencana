import { Db, MongoClient } from "mongodb";
import { env } from "./env";

let client: MongoClient | null = null;

export async function getMongoDb(): Promise<Db> {
  if (client) return client.db(env.mongodbDb);

  const next = new MongoClient(env.mongodbUrl, { serverSelectionTimeoutMS: 3000 });
  try {
    await next.connect();
  } catch (err) {
    await next.close().catch(() => undefined);
    throw err;
  }
  client = next;
  return client.db(env.mongodbDb);
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
  }
}
