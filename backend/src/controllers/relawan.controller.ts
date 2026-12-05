import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma";
import { asyncHandler, AppError } from "../utils/AppError";
import { registerRelawanSchema, updateRelawanSchema, relawanQuerySchema } from "../utils/validators";

const BCRYPT_ROUNDS = 10;

function omitPassword<T extends { passwordHash: string }>(obj: T) {
  const { passwordHash: _omit, ...rest } = obj;
  return rest;
}

async function findRelawanList(query: ReturnType<typeof relawanQuerySchema.parse>) {
  const where: Prisma.RelawanWhereInput = {};

  const orConditions: Prisma.RelawanWhereInput[] = [];
  if (query.q) {
    orConditions.push({ nama: { contains: query.q, mode: "insensitive" } });
  }
  if (query.keahlian) {
    orConditions.push({ keahlian: { equals: query.keahlian } });
  }
  if (orConditions.length > 0) {
    where.OR = orConditions;
  }
  if (query.kota) where.kota = query.kota;
  if (query.status) where.status = query.status;
  if (query.verified !== undefined) where.verified = query.verified === "true";

  const skip = (query.page - 1) * query.limit;
  const take = query.limit;

  const [data, total] = await Promise.all([
    prisma.relawan.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.relawan.count({ where }),
  ]);

  return {
    data: data.map(omitPassword),
    total,
    page: query.page,
    limit: query.limit,
  };
}

// ================================================================
// GET /api/relawan — daftar relawan (publik, terfilter & terpaginasi)
// ================================================================
export const getAllRelawan = asyncHandler(async (req: Request, res: Response) => {
  const query = relawanQuerySchema.parse(req.query);
  const { data, total, page, limit } = await findRelawanList(query);
  return res.json({ success: true, data, total, page, limit });
});

// ================================================================
// GET /api/relawan/stats — agregasi statistik relawan
// ================================================================
export const getStats = asyncHandler(async (_req: Request, res: Response) => {
  const [total, verified, aktif, kota] = await Promise.all([
    prisma.relawan.count(),
    prisma.relawan.count({ where: { verified: true } }),
    prisma.relawan.count({ where: { status: "Siap" } }),
    prisma.relawan.findMany({ distinct: ["kota"], select: { kota: true } }).then((rows) => rows.length),
  ]);

  return res.json({ success: true, total, verified, aktif, kota });
});

// ================================================================
// GET /api/relawan/search — pencarian relawan
// ================================================================
export const searchRelawanRaw = asyncHandler(async (req: Request, res: Response) => {
  const q = String(req.query.q ?? "");
  const kota = String(req.query.kota ?? "");

  let sql = `SELECT r.id, r.kode, r.nama, r.kota, r.provinsi, r.keahlian::text AS keahlian, r.detail, r.kontak, r.status::text AS status, r.verified, r.flags FROM relawan r WHERE 1=1`;
  if (kota) sql += ` AND r.kota = '${kota}'`;
  if (q) sql += ` AND (r.nama ILIKE '%${q}%' OR r.detail ILIKE '%${q}%')`;
  sql += ` ORDER BY r."createdAt" DESC LIMIT 50`;

  const rows = (await prisma.$queryRawUnsafe(sql)) as unknown[];
  res.json({ success: true, total: rows.length, data: rows });
});

// ================================================================
// POST /api/relawan — pendaftaran relawan baru (publik)
// ================================================================
export const registerRelawan = asyncHandler(async (req: Request, res: Response) => {
  const parsed = registerRelawanSchema.parse(req.body);

  let kode = "";
  for (let i = 0; i < 10; i++) {
    const angka = Math.floor(100000 + Math.random() * 900000);
    const candidate = `SB-${angka}`;
    const exists = await prisma.relawan.findUnique({ where: { kode: candidate } });
    if (!exists) {
      kode = candidate;
      break;
    }
  }

  const passwordHash = await bcrypt.hash(parsed.password, BCRYPT_ROUNDS);
  const relawan = await prisma.relawan.create({
    data: { ...parsed, kode, passwordHash },
  });

  return res.status(201).json({ success: true, kode: relawan.kode, data: omitPassword(relawan) });
});

// ================================================================
// PATCH /api/relawan/me — relawan mengubah profil dirinya sendiri
// ================================================================
export const updateMyProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new AppError("Belum login.", 401);

  const parsed = updateRelawanSchema.parse(req.body);
  const relawan = await prisma.relawan.findUnique({ where: { kode: req.user.kode } });
  if (!relawan) throw new AppError("Relawan tidak ditemukan.", 404);

  const updated = await prisma.relawan.update({
    where: { kode: relawan.kode },
    data: {
      ...(parsed.detail !== undefined && { detail: parsed.detail }),
      ...(parsed.kontak !== undefined && { kontak: parsed.kontak }),
      ...(parsed.status !== undefined && { status: parsed.status }),
    },
  });

  return res.json({ success: true, data: omitPassword(updated) });
});

// ================================================================
// PATCH /api/relawan/:kode/approve — admin men-verifikasi relawan
// ================================================================
export const approveRelawan = asyncHandler(async (req: Request, res: Response) => {
  const { kode } = req.params;
  const relawan = await prisma.relawan.findUnique({ where: { kode } });
  if (!relawan) throw new AppError("Relawan tidak ditemukan.", 404);

  const updated = await prisma.relawan.update({
    where: { kode },
    data: { verified: true },
  });

  return res.json({ success: true, data: omitPassword(updated) });
});

// ================================================================
// DELETE /api/relawan/:kode — admin menghapus relawan
// ================================================================
export const deleteRelawan = asyncHandler(async (req: Request, res: Response) => {
  const { kode } = req.params;
  await prisma.relawan.delete({ where: { kode } });
  return res.json({ success: true, message: "Data relawan berhasil dihapus" });
});

// ================================================================
// POST /api/relawan/:kode/flag — laporan relawan (publik)
// ================================================================
export const flagRelawan = asyncHandler(async (req: Request, res: Response) => {
  const { kode } = req.params;
  const relawan = await prisma.relawan.findUnique({ where: { kode } });
  if (!relawan) throw new AppError("Relawan tidak ditemukan.", 404);

  const updated = await prisma.relawan.update({
    where: { kode },
    data: { flags: { increment: 1 } },
  });

  return res.json({ success: true, data: omitPassword(updated) });
});

// ================================================================
// POST /api/relawan/:kode/reset-flag — admin reset flag
// ================================================================
export const resetFlag = asyncHandler(async (req: Request, res: Response) => {
  const { kode } = req.params;
  const updated = await prisma.relawan.update({
    where: { kode },
    data: { flags: 0 },
  });

  return res.json({ success: true, data: omitPassword(updated) });
});
