import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view FRR snapshots." }, { status: 403 });

  const snapshots = await prisma.frrSnapshot.findMany({
    orderBy: { reportingDate: "desc" },
    take: 25
  });

  return NextResponse.json({
    snapshots: snapshots.map((snapshot) => ({
      id: snapshot.id,
      date: snapshot.reportingDate.toISOString().slice(0, 10),
      description: describeSnapshot(snapshot.form1Json, snapshot.form2Json, snapshot.form7Json),
      status: snapshot.status
    }))
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can create FRR snapshots." }, { status: 403 });

  const entity = await prisma.entity.findFirst({ orderBy: { createdAt: "asc" } });

  if (!entity) {
    return NextResponse.json({ error: "No entity configured" }, { status: 400 });
  }

  const ruleVersion = await prisma.frrRuleVersion.findFirst({
    where: { approvedAt: { not: null } },
    orderBy: { effectiveDate: "desc" }
  });

  if (!ruleVersion) {
    return NextResponse.json({ error: "No approved FRR rule version is configured. MIC Finance must import and approve CAP 571N rules before creating FRR snapshots." }, { status: 409 });
  }

  const reportingDate = new Date();
  reportingDate.setHours(0, 0, 0, 0);

  const snapshot = await prisma.frrSnapshot.upsert({
    where: { entityId_reportingDate: { entityId: entity.id, reportingDate } },
    update: {
      status: "DRAFT",
      form1Json: { generatedAt: new Date().toISOString(), source: "database" }
    },
    create: {
      entityId: entity.id,
      ruleVersionId: ruleVersion.id,
      reportingDate,
      status: "DRAFT",
      form1Json: { generatedAt: new Date().toISOString(), source: "database" }
    }
  });

  return NextResponse.json({
    snapshot: {
      id: snapshot.id,
      date: snapshot.reportingDate.toISOString().slice(0, 10),
      description: describeSnapshot(snapshot.form1Json, snapshot.form2Json, snapshot.form7Json),
      status: snapshot.status
    }
  });
}

function describeSnapshot(form1Json: unknown, form2Json: unknown, form7Json: unknown) {
  const forms = [
    form1Json ? "Form 1" : null,
    form2Json ? "Form 2" : null,
    form7Json ? "Form 7" : null
  ].filter(Boolean);

  return forms.length > 0 ? `${forms.join(", ")} generated` : "Draft FRR snapshot";
}
