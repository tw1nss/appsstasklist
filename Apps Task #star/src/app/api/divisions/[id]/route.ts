import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  assertAllDivisionAccess,
  isValidUuid,
  requireLeaderSession,
} from "@/lib/rbac";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireLeaderSession();
  if (!auth.ok) return auth.response;

  const allAccessError = assertAllDivisionAccess(auth.user);
  if (allAccessError) return allAccessError;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: "ID divisi tidak valid." },
      { status: 400 }
    );
  }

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
    const existing = await prisma.division.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Divisi tidak ditemukan." },
        { status: 404 }
      );
    }

    const duplicate = await prisma.division.findFirst({
      where: {
        id: { not: id },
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
      return tx.division.update({
        where: { id },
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

    return NextResponse.json({ division }, { status: 200 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: `Divisi "${name}" sudah digunakan.` },
        { status: 409 }
      );
    }
    console.error("[PATCH /api/divisions/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui divisi." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireLeaderSession();
  if (!auth.ok) return auth.response;

  const allAccessError = assertAllDivisionAccess(auth.user);
  if (allAccessError) return allAccessError;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: "ID divisi tidak valid." },
      { status: 400 }
    );
  }

  try {
    const existing = await prisma.division.findUnique({
      where: { id },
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

    if (!existing) {
      return NextResponse.json(
        { error: "Divisi tidak ditemukan." },
        { status: 404 }
      );
    }

    const totalDeps =
      existing._count.users +
      existing._count.tasks +
      existing._count.taskTemplates;

    if (totalDeps > 0) {
      return NextResponse.json(
        {
          error: `Divisi "${existing.name}" tidak dapat dihapus karena masih terkait dengan ${existing._count.users} user, ${existing._count.tasks} tugas, dan ${existing._count.taskTemplates} template rutin.`,
        },
        { status: 409 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.division.delete({ where: { id } });
    });

    return NextResponse.json(
      { success: true, message: `Divisi "${existing.name}" berhasil dihapus.` },
      { status: 200 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    ) {
      return NextResponse.json(
        {
          error:
            "Divisi tidak dapat dihapus karena masih digunakan oleh data lain.",
        },
        { status: 409 }
      );
    }
    console.error("[DELETE /api/divisions/[id]] Error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus divisi." },
      { status: 500 }
    );
  }
}
