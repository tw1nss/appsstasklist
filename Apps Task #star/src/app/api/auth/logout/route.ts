import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, isSecureCookie } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json(
    { success: true, message: "Berhasil logout." },
    { status: 200 }
  );

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookie(),
    path: "/",
    maxAge: 0,
  });

  return response;
}
