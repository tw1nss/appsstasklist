import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  assertAllDivisionAccess,
  getScopedDivisionId,
  requireLeaderSession,
} from "@/lib/rbac";

export async function GET() {
  const auth = await requireLeaderSession();
  if (!auth.ok) return auth.response;

  const scopedDivisionId = getScopedDivisionId(auth.user);

  try {
    const divisions = await prisma.division.findMany({
      where: scopedDivisionId ? { id: scopedDivisionId } : undefined,
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            users: true,
            tasks: true,
            taskTemplates: true,
          },
        },
      },
    });

    return NextResponse.json({ divisions }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/divisions] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar divisi." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireLeaderSession();
  if (!auth.ok) return auth.response;

  const allAccessError = assertAllDivisionAccess(auth.user);
  if (allAccessError) return allAccessError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format payload tidak valid." },
      { status: 400 }
    );
  }

  const payload =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rawName = typeof payload.name === "string" ? payload.name : "";
  const name = rawName.trim();

  if (name.length < 2 || name.length > 100) {
    return NextResponse.json(
      { error: "Nama divisi harus antara 2 hingga 100 karakter." },
      { status: 400 }
    );
  }

  try {
    const duplicate = await prisma.division.findFirst({
      where: {
        name: {
          equals: name,
          mode: "insensitive",
        },
      },
    });

    if (duplicate) {
      return NextResponse.json(
        { error: `Divisi dengan nama "${name}" sudah terdaftar.` },
        { status: 409 }
      );
    }

    const division = await prisma.$transaction(async (tx) => {
      return tx.division.create({
        data: {
          name,
          updatedBy: auth.user.username,
        },
        include: {
          _count: {
            select: {
              users: true,
              tasks: true,
              taskTemplates: true,
            },
          },
        },
      });
    });

    return NextResponse.json({ division }, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: `Divisi "${name}" sudah ada.` },
        { status: 409 }
      );
    }
    console.error("[POST /api/divisions] Error:", error);
    return NextResponse.json(
      { error: "Gagal menambahkan divisi baru." },
      { status: 500 }
    );
  }
}
