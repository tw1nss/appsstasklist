import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const INITIAL_DIVISIONS = ["Operasional", "Gudang", "Produksi", "Umum"];

async function main() {
  const rawUsername = process.env.SEED_ADMIN_USERNAME?.trim() || "admin";
  const adminUsername = rawUsername.toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "Admin123!";

  if (!process.env.SEED_ADMIN_PASSWORD) {
    console.warn(
      "[seed] SEED_ADMIN_PASSWORD belum diset di .env, menggunakan password default untuk development."
    );
  }

  console.log("[seed] Membuat divisi awal...");
  const divisions: Array<{ id: string; name: string }> = [];
  for (const name of INITIAL_DIVISIONS) {
    const division = await prisma.division.upsert({
      where: { name },
      update: {},
      create: {
        name,
        updatedBy: "system-seed",
      },
    });
    divisions.push(division);
  }

  const primaryDivision = divisions[0];
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  console.log(`[seed] Memastikan akun LEADER_SPV '${adminUsername}'...`);
  const existingAdmin = await prisma.user.findUnique({
    where: { username: adminUsername },
  });

  if (existingAdmin) {
    console.log(
      `[seed] Akun '${adminUsername}' sudah ada (role: ${existingAdmin.role}, divisiAkses: ${existingAdmin.divisiAkses ?? "-"}). Tidak menimpa password.`
    );
  } else {
    const admin = await prisma.user.create({
      data: {
        name: "Administrator Leader / SPV",
        username: adminUsername,
        passwordHash,
        role: Role.LEADER_SPV,
        divisionId: primaryDivision.id,
        divisiAkses: "ALL",
        isActive: true,
        updatedBy: "system-seed",
      },
    });
    console.log(
      `[seed] Akun LEADER_SPV berhasil dibuat: username='${admin.username}', divisi='${primaryDivision.name}', divisiAkses='${admin.divisiAkses}'.`
    );
  }

  console.log(
    `[seed] Selesai. Total divisi awal: ${divisions.map((d) => d.name).join(", ")}.`
  );
}

main()
  .catch((error) => {
    console.error("[seed] Gagal menjalankan seed database:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
