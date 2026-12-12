import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  getHomePathByRole,
  isSecureCookie,
  signSessionToken,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Format permintaan tidak valid." },
        { status: 400 }
      );
    }

    const payload =
      body && typeof body === "object"
        ? (body as Record<string, unknown>)
        : {};
    const rawUsername =
      typeof payload.username === "string" ? payload.username : "";
    const password =
      typeof payload.password === "string" ? payload.password : "";

    const username = rawUsername.trim().toLowerCase();

    if (!username || !password) {
      return NextResponse.json(
        { error: "Username dan password wajib diisi." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { username },
      include: {
        division: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        {
          error:
            "Akun Anda sedang dinonaktifkan. Silakan hubungi Leader/SPV.",
        },
        { status: 403 }
      );
    }

    if (user.role !== "LEADER_SPV" && user.role !== "STAFF") {
      return NextResponse.json(
        { error: "Role akun tidak valid." },
        { status: 403 }
      );
    }

    const token = await signSessionToken({
      userId: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      divisionId: user.division.id,
      divisionName: user.division.name,
      divisiAkses: user.divisiAkses,
    });

    const redirectTo = getHomePathByRole(user.role);

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          username: user.username,
          role: user.role,
          divisionId: user.division.id,
          divisionName: user.division.name,
          divisiAkses: user.divisiAkses,
        },
        redirectTo,
      },
      { status: 200 }
    );

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureCookie(),
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    });

    return response;
  } catch (error) {
    console.error("[POST /api/auth/login] Error:", error);
    return NextResponse.json(
      {
        error:
          "Terjadi kesalahan pada server saat memproses login. Pastikan database dan konfigurasi server aktif.",
      },
      { status: 500 }
    );
  }
}
