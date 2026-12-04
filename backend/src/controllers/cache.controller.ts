import { Request, Response } from "express";
import { Collection, Document } from "mongodb";
import { prisma } from "../config/prisma";
import { getMongoDb } from "../config/mongo";
import { asyncHandler, AppError } from "../utils/AppError";

const CACHE_COLLECTION = "relawan_cache";

async function getCacheCollection(): Promise<Collection<Document>> {
  let db;
  try {
    db = await getMongoDb();
  } catch {
    throw new AppError(
      "Cache pencarian (MongoDB) tidak tersedia. Jalankan MongoDB terlebih dahulu.",
      503
    );
  }

  const col = db.collection(CACHE_COLLECTION);
  try {
    const count = await col.estimatedDocumentCount();
    if (count === 0) {
      const rows = await prisma.relawan.findMany();
      if (rows.length > 0) {
        await col.insertMany(rows.map((r) => ({ ...r })));
      }
    }
  } catch {
    throw new AppError(
      "Cache pencarian (MongoDB) tidak tersedia. Jalankan MongoDB terlebih dahulu.",
      503
    );
  }
  return col;
}

export async function syncRelawanCache(): Promise<void> {
  const db = await getMongoDb();
  const col = db.collection(CACHE_COLLECTION);
  const rows = await prisma.relawan.findMany();
  await col.deleteMany({});
  if (rows.length > 0) {
    await col.insertMany(rows.map((r) => ({ ...r })));
  }
}

export const searchRelawanCache = asyncHandler(async (req: Request, res: Response) => {
  const { kota, keahlian, nama } = req.body ?? {};
  const col = await getCacheCollection();

  const filter: any = {};
  if (kota !== undefined) filter.kota = kota;
  if (keahlian !== undefined) filter.keahlian = keahlian;
  if (nama !== undefined) filter.nama = nama;

  const rows = await col.find(filter).limit(50).toArray();
  const data = rows.map(({ _id, ...rest }) => rest);

  res.json({ success: true, total: data.length, data });
});
