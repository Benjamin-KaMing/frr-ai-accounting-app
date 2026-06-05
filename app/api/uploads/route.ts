import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { AgentJob, EvidenceItem, TicketStatus, UploadedFile } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getDefaultTicketContext, normalizeTicketType } from "@/lib/tickets";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_UPLOAD_FILES = 10;
const DEFAULT_MAX_UPLOAD_FILE_BYTES = 25 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([".pdf", ".docx", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".csv"]);
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/csv",
  "application/octet-stream"
]);

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const formData = await request.formData();
  const files = [...formData.getAll("files"), ...formData.getAll("file")].filter((value): value is File => value instanceof File);

  if (files.length === 0) {
    return NextResponse.json({ error: "Missing files" }, { status: 400 });
  }

  const maxFiles = parsePositiveInteger(process.env.MAX_UPLOAD_FILES, DEFAULT_MAX_UPLOAD_FILES);
  const maxFileBytes = parsePositiveInteger(process.env.MAX_UPLOAD_FILE_BYTES, DEFAULT_MAX_UPLOAD_FILE_BYTES);
  const fileCountError = validateFileCount(files.length, maxFiles);
  if (fileCountError) {
    return NextResponse.json({ error: fileCountError }, { status: 413 });
  }

  const uploadDir = process.env.UPLOAD_DIR ?? "./storage/uploads";
  await mkdir(uploadDir, { recursive: true });

  const { entity, requester: uploader } = await getDefaultTicketContext(user);
  const firstFile = files[0];

  const preparedFiles: Array<{
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    storagePath: string;
    sha256: string;
  }> = [];
  const writtenStoragePaths: string[] = [];

  try {
    for (const file of files) {
      validateFileMetadata(file, maxFileBytes);

      const ext = path.extname(file.name).toLowerCase();
      const storageName = `${randomUUID()}${ext}`;
      const storagePath = path.join(uploadDir, storageName);
      const bytes = Buffer.from(await file.arrayBuffer());
      validateFileContent(file.name, file.type, bytes);

      const sha256 = createHash("sha256").update(bytes).digest("hex");
      await writeFile(storagePath, bytes);
      writtenStoragePaths.push(storagePath);
      await scanStoredFile(storagePath);

      preparedFiles.push({
        originalName: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeBytes: bytes.byteLength,
        storagePath,
        sha256
      });
    }

    const amountValue = formData.get("amount");
    const transactionDateValue = formData.get("transactionDate");
    const uploadedFiles: UploadedFile[] = [];
    const evidenceItems: EvidenceItem[] = [];
    const jobs: AgentJob[] = [];
    const duplicateWarnings: Array<{
      fileName: string;
      duplicateUploadedFileId: string;
      duplicateTicketId: string | null;
    }> = [];

    const ticket = await prisma.$transaction(async (tx) => {
      const createdTicket = await tx.ticket.create({
        data: {
          entityId: entity.id,
          requesterId: uploader.id,
          type: normalizeTicketType(formData.get("ticketType")),
          status: TicketStatus.DRAFT,
          title: String(formData.get("title") || firstFile.name),
          description: formData.get("description") ? String(formData.get("description")) : null,
          transactionDate: transactionDateValue ? new Date(String(transactionDateValue)) : null,
          amount: hasValue(amountValue) ? Number(amountValue) : null,
          currency: formData.get("currency") ? String(formData.get("currency")) : "HKD",
          paymentMethod: formData.get("paymentMethod") ? String(formData.get("paymentMethod")) : null,
          paidBy: formData.get("paidBy") ? String(formData.get("paidBy")) : null,
          category: formData.get("category") ? String(formData.get("category")) : null
        }
      });

      for (const preparedFile of preparedFiles) {
        const duplicate = await tx.uploadedFile.findFirst({
          where: {
            entityId: entity.id,
            sha256: preparedFile.sha256,
            ticketId: { not: createdTicket.id }
          },
          orderBy: { createdAt: "desc" }
        });

        if (duplicate) {
          duplicateWarnings.push({
            fileName: preparedFile.originalName,
            duplicateUploadedFileId: duplicate.id,
            duplicateTicketId: duplicate.ticketId
          });
        }

        const uploadedFile = await tx.uploadedFile.create({
          data: {
            entityId: entity.id,
            ticketId: createdTicket.id,
            uploadedById: uploader.id,
            ...preparedFile
          }
        });

        const evidence = await tx.evidenceItem.create({
          data: {
            entityId: entity.id,
            ticketId: createdTicket.id,
            uploadedFileId: uploadedFile.id
          }
        });

        const job = await tx.agentJob.create({
          data: {
            type: "evidence.extract",
            payload: {
              evidenceItemId: evidence.id,
              uploadedFileId: uploadedFile.id,
              ticketId: createdTicket.id
            }
          }
        });

        uploadedFiles.push(uploadedFile);
        evidenceItems.push(evidence);
        jobs.push(job);
      }

      return createdTicket;
    });

    return NextResponse.json({
      ok: true,
      message: `Uploaded ${uploadedFiles.length} file(s). AI processing has started.`,
      affected: {
        ticketId: ticket.id,
        evidenceId: evidenceItems[0]?.id,
        jobId: jobs[0]?.id
      },
      nextActions: [{ label: "Open ticket", target: "ticket", id: ticket.id }],
      ticket,
      uploadedFile: uploadedFiles[0],
      evidence: evidenceItems[0],
      job: jobs[0],
      uploadedFiles,
      evidenceItems,
      jobs,
      duplicateWarnings
    });
  } catch (error) {
    await cleanupStoredFiles(writtenStoragePaths);

    if (error instanceof UploadValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    throw error;
  }
}

function hasValue(value: FormDataEntryValue | null) {
  return value !== null && String(value).trim() !== "";
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function validateFileCount(fileCount: number, maxFiles: number) {
  if (fileCount > maxFiles) return `Too many files. Maximum allowed is ${maxFiles} file(s) per ticket.`;
  return null;
}

function validateFileMetadata(file: File, maxFileBytes: number) {
  const ext = path.extname(file.name).toLowerCase();
  const mimeType = file.type || "application/octet-stream";

  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new UploadValidationError(`Unsupported file type ${ext || "(no extension)"}. Allowed: ${Array.from(ALLOWED_UPLOAD_EXTENSIONS).join(", ")}.`, 415);
  }

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    throw new UploadValidationError(`Unsupported MIME type ${mimeType}.`, 415);
  }

  if (file.size <= 0) {
    throw new UploadValidationError(`${file.name} is empty.`, 400);
  }

  if (file.size > maxFileBytes) {
    throw new UploadValidationError(`${file.name} exceeds the ${formatBytes(maxFileBytes)} upload limit.`, 413);
  }
}

function validateFileContent(fileName: string, mimeType: string, bytes: Buffer) {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".pdf" && !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw new UploadValidationError(`${fileName} does not look like a valid PDF file.`, 415);
  }

  if (ext === ".png" && !bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    throw new UploadValidationError(`${fileName} does not look like a valid PNG file.`, 415);
  }

  if ((ext === ".jpg" || ext === ".jpeg") && !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
    throw new UploadValidationError(`${fileName} does not look like a valid JPEG file.`, 415);
  }

  if (ext === ".webp" && !(bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP")) {
    throw new UploadValidationError(`${fileName} does not look like a valid WEBP file.`, 415);
  }

  if (ext === ".docx" && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new UploadValidationError(`${fileName} does not look like a valid DOCX file.`, 415);
  }

  if ((ext === ".txt" || ext === ".csv" || mimeType.startsWith("text/")) && bytes.subarray(0, 1024).includes(0)) {
    throw new UploadValidationError(`${fileName} looks like binary data, not a text/CSV file.`, 415);
  }
}

async function scanStoredFile(storagePath: string) {
  const scanner = process.env.CLAMAV_BINARY;
  if (!scanner) return;

  try {
    await execFileAsync(scanner, [storagePath], { timeout: 30_000 });
  } catch {
    throw new UploadValidationError("Malware scan failed or flagged this file.", 422);
  }
}

async function cleanupStoredFiles(storagePaths: string[]) {
  await Promise.all(
    storagePaths.map(async (storagePath) => {
      try {
        await unlink(storagePath);
      } catch {
        // Best effort cleanup only.
      }
    })
  );
}

function formatBytes(value: number) {
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${Math.round((value / 1024 / 1024) * 10) / 10} MB`;
}

class UploadValidationError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}
