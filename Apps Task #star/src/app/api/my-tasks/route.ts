import { NextResponse } from "next/server";
import { Role, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getTodayWibBounds } from "@/lib/rbac";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sesi tidak valid atau akun nonaktif. Silakan login ulang." },
      { status: 401 }
    );
  }

  try {
    const [tasks, colleagues] = await Promise.all([
      prisma.task.findMany({
        where: {
          assignedTo: user.id,
        },
        include: {
          division: {
            select: {
              id: true,
              name: true,
            },
          },
          template: {
            select: {
              id: true,
              title: true,
              scheduleType: true,
            },
          },
          checklists: {
            select: {
              id: true,
              label: true,
              isChecked: true,
            },
            orderBy: {
              id: "asc",
            },
          },
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      }),
      prisma.user.findMany({
        where: {
          divisionId: user.divisionId,
          role: Role.STAFF,
          isActive: true,
          id: { not: user.id },
        },
        select: {
          id: true,
          name: true,
          username: true,
        },
        orderBy: {
          name: "asc",
        },
      }),
    ]);

    const now = new Date();
    const nowMs = now.getTime();
    const { startOfDayUtc, endOfDayUtc, dateLabel } = getTodayWibBounds(now);

    const enrichedTasks = tasks.map((task) => {
      const isOverdue =
        task.status !== TaskStatus.APPROVED && task.dueAt.getTime() < nowMs;
      const isDueOrCreatedToday =
        task.status !== TaskStatus.APPROVED &&
        task.status !== TaskStatus.WAITING_REVIEW &&
        (task.dueAt.getTime() <= endOfDayUtc.getTime() ||
          task.createdAt.getTime() >= startOfDayUtc.getTime());

      return {
        ...task,
        isOverdue,
        isToday: isDueOrCreatedToday,
        proofUrl: task.proofPhotoPath
          ? `/api/proofs/${task.proofPhotoPath}`
          : null,
      };
    });

    const counts = {
      today: enrichedTasks.filter((t) => t.isToday).length,
      in_progress: enrichedTasks.filter(
        (t) =>
          t.status === TaskStatus.IN_PROGRESS || t.status === TaskStatus.BLOCKED
      ).length,
      revision: enrichedTasks.filter((t) => t.status === TaskStatus.REVISION)
        .length,
      done: enrichedTasks.filter(
        (t) =>
          t.status === TaskStatus.WAITING_REVIEW ||
          t.status === TaskStatus.APPROVED
      ).length,
      all: enrichedTasks.length,
    };

    return NextResponse.json(
      {
        tasks: enrichedTasks,
        colleagues,
        counts,
        dateLabel,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/my-tasks] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat daftar tugas Anda." },
      { status: 500 }
    );
  }
}
