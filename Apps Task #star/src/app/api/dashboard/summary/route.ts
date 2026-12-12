import { NextResponse } from "next/server";
import { Prisma, Role, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getScopedDivisionId,
  getTodayWibBounds,
  isValidUuid,
  requireLeaderSession,
} from "@/lib/rbac";

export async function GET(request: Request) {
  const auth = await requireLeaderSession();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const divisionIdParam = searchParams.get("divisionId");
  const scopedDivisionId = getScopedDivisionId(auth.user);

  if (
    divisionIdParam &&
    divisionIdParam !== "ALL" &&
    !isValidUuid(divisionIdParam)
  ) {
    return NextResponse.json(
      { error: "Filter divisionId tidak valid." },
      { status: 400 }
    );
  }

  if (
    scopedDivisionId &&
    divisionIdParam &&
    divisionIdParam !== "ALL" &&
    divisionIdParam !== scopedDivisionId
  ) {
    return NextResponse.json(
      {
        error:
          "Akses ditolak. Anda hanya dapat melihat dashboard divisi sendiri.",
      },
      { status: 403 }
    );
  }

  const effectiveDivisionId =
    scopedDivisionId ??
    (divisionIdParam && divisionIdParam !== "ALL" ? divisionIdParam : null);

  const taskWhere: Prisma.TaskWhereInput = effectiveDivisionId
    ? { divisionId: effectiveDivisionId }
    : {};

  const staffWhere: Prisma.UserWhereInput = {
    isActive: true,
    role: Role.STAFF,
    ...(effectiveDivisionId ? { divisionId: effectiveDivisionId } : {}),
  };

  try {
    const now = new Date();
    const nowMs = now.getTime();
    const { startOfDayUtc, endOfDayUtc, dateLabel } = getTodayWibBounds(now);

    const [allTasks, activeStaff] = await Promise.all([
      prisma.task.findMany({
        where: taskWhere,
        include: {
          division: { select: { id: true, name: true } },
          assignee: {
            select: {
              id: true,
              name: true,
              username: true,
              role: true,
              isActive: true,
            },
          },
          template: {
            select: { id: true, title: true, scheduleType: true },
          },
          checklists: {
            select: { id: true, label: true, isChecked: true },
            orderBy: { id: "asc" },
          },
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      }),
      prisma.user.findMany({
        where: staffWhere,
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          division: { select: { id: true, name: true } },
        },
        orderBy: { name: "asc" },
      }),
    ]);

    const startMs = startOfDayUtc.getTime();
    const endMs = endOfDayUtc.getTime();

    let totalToday = 0;
    let pending = 0;
    let inProgress = 0;
    let blocked = 0;
    let waitingReview = 0;
    let revision = 0;
    let overdue = 0;
    let approved = 0;

    // Map workload per Staff
    const workloadMap = new Map<
      string,
      {
        userId: string;
        name: string;
        username: string;
        role: Role;
        divisionId: string;
        divisionName: string;
        pendingCount: number;
        inProgressCount: number;
        blockedCount: number;
        revisionCount: number;
        waitingReviewCount: number;
        overdueCount: number;
        activeTotal: number;
      }
    >();

    for (const staff of activeStaff) {
      workloadMap.set(staff.id, {
        userId: staff.id,
        name: staff.name,
        username: staff.username,
        role: staff.role,
        divisionId: staff.division.id,
        divisionName: staff.division.name,
        pendingCount: 0,
        inProgressCount: 0,
        blockedCount: 0,
        revisionCount: 0,
        waitingReviewCount: 0,
        overdueCount: 0,
        activeTotal: 0,
      });
    }

    const reviewQueue: Array<{
      id: string;
      title: string;
      description: string | null;
      priority: string;
      status: TaskStatus;
      dueAt: string;
      completedAt: string | null;
      staffNotes: string | null;
      revisionNotes: string | null;
      proofPhotoPath: string | null;
      proofUrl: string | null;
      isOverdue: boolean;
      division: { id: string; name: string };
      assignee: { id: string; name: string; username: string };
      template: { id: string; title: string; scheduleType: string } | null;
      checklists: Array<{ id: string; label: string; isChecked: boolean }>;
    }> = [];

    const blockedTasks: Array<{
      id: string;
      title: string;
      priority: string;
      dueAt: string;
      staffNotes: string | null;
      isOverdue: boolean;
      division: { id: string; name: string };
      assignee: { id: string; name: string; username: string };
    }> = [];

    for (const task of allTasks) {
      const dueMs = task.dueAt.getTime();
      const createdMs = task.createdAt.getTime();
      const isTaskToday =
        (dueMs >= startMs && dueMs <= endMs) ||
        (createdMs >= startMs && createdMs <= endMs);
      const isTaskOverdue =
        task.status !== TaskStatus.APPROVED && dueMs < nowMs;

      if (isTaskToday) totalToday += 1;
      if (isTaskOverdue) overdue += 1;

      switch (task.status) {
        case TaskStatus.PENDING:
          pending += 1;
          break;
        case TaskStatus.IN_PROGRESS:
          inProgress += 1;
          break;
        case TaskStatus.BLOCKED:
          blocked += 1;
          blockedTasks.push({
            id: task.id,
            title: task.title,
            priority: task.priority,
            dueAt: task.dueAt.toISOString(),
            staffNotes: task.staffNotes,
            isOverdue: isTaskOverdue,
            division: task.division,
            assignee: {
              id: task.assignee.id,
              name: task.assignee.name,
              username: task.assignee.username,
            },
          });
          break;
        case TaskStatus.WAITING_REVIEW:
          waitingReview += 1;
          reviewQueue.push({
            id: task.id,
            title: task.title,
            description: task.description,
            priority: task.priority,
            status: task.status,
            dueAt: task.dueAt.toISOString(),
            completedAt: task.completedAt?.toISOString() ?? null,
            staffNotes: task.staffNotes,
            revisionNotes: task.revisionNotes,
            proofPhotoPath: task.proofPhotoPath,
            proofUrl: task.proofPhotoPath
              ? `/api/proofs/${task.proofPhotoPath}`
              : null,
            isOverdue: isTaskOverdue,
            division: task.division,
            assignee: {
              id: task.assignee.id,
              name: task.assignee.name,
              username: task.assignee.username,
            },
            template: task.template,
            checklists: task.checklists,
          });
          break;
        case TaskStatus.REVISION:
          revision += 1;
          break;
        case TaskStatus.APPROVED:
          approved += 1;
          break;
      }

      // Hitung beban kerja aktif (PENDING, IN_PROGRESS, BLOCKED, REVISION)
      const isActiveWorkloadStatus =
        task.status === TaskStatus.PENDING ||
        task.status === TaskStatus.IN_PROGRESS ||
        task.status === TaskStatus.BLOCKED ||
        task.status === TaskStatus.REVISION;

      if (
        !workloadMap.has(task.assignee.id) &&
        (isActiveWorkloadStatus || task.status === TaskStatus.WAITING_REVIEW)
      ) {
        workloadMap.set(task.assignee.id, {
          userId: task.assignee.id,
          name: task.assignee.name,
          username: task.assignee.username,
          role: task.assignee.role,
          divisionId: task.division.id,
          divisionName: task.division.name,
          pendingCount: 0,
          inProgressCount: 0,
          blockedCount: 0,
          revisionCount: 0,
          waitingReviewCount: 0,
          overdueCount: 0,
          activeTotal: 0,
        });
      }

      const entry = workloadMap.get(task.assignee.id);
      if (entry) {
        if (task.status === TaskStatus.PENDING) entry.pendingCount += 1;
        if (task.status === TaskStatus.IN_PROGRESS) entry.inProgressCount += 1;
        if (task.status === TaskStatus.BLOCKED) entry.blockedCount += 1;
        if (task.status === TaskStatus.REVISION) entry.revisionCount += 1;
        if (task.status === TaskStatus.WAITING_REVIEW) {
          entry.waitingReviewCount += 1;
        }
        if (isActiveWorkloadStatus) {
          entry.activeTotal += 1;
          if (isTaskOverdue) entry.overdueCount += 1;
        }
      }
    }

    reviewQueue.sort((a, b) => {
      const aTime = a.completedAt
        ? new Date(a.completedAt).getTime()
        : new Date(a.dueAt).getTime();
      const bTime = b.completedAt
        ? new Date(b.completedAt).getTime()
        : new Date(b.dueAt).getTime();
      return aTime - bTime;
    });

    const workload = Array.from(workloadMap.values()).sort((a, b) => {
      if (b.activeTotal !== a.activeTotal) {
        return b.activeTotal - a.activeTotal;
      }
      return a.name.localeCompare(b.name, "id");
    });

    return NextResponse.json(
      {
        dateLabel,
        kpis: {
          totalToday,
          pending,
          inProgress,
          blocked,
          waitingReview,
          revision,
          overdue,
          approved,
          totalAll: allTasks.length,
        },
        reviewQueue,
        blockedTasks,
        workload,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/dashboard/summary] Error:", error);
    return NextResponse.json(
      { error: "Gagal memuat ringkasan dashboard SPV." },
      { status: 500 }
    );
  }
}
