import { app } from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { closeMongo } from "./config/mongo";
import { syncRelawanCache } from "./controllers/cache.controller";

async function main() {
  await prisma.$connect();
  app.listen(env.port, () => {
    console.log(`🚀 SiapBencana API jalan di http://localhost:${env.port} (${env.nodeEnv})`);
  });

  syncRelawanCache()
    .then(() => console.log("✅ Cache pencarian MongoDB siap"))
    .catch(() => console.warn("⚠️  MongoDB tidak tersedia — endpoint /api/relawan/cache-search nonaktif"));
}

main().catch((err) => {
  console.error("Gagal start server!:", err);
  process.exit(1);
});

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  await closeMongo();
  process.exit(0);
});
