import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { UserRole, type User } from "@prisma/client";
import { prisma } from "@/lib/db";

export type AppRole = UserRole;
export type CurrentUser = Pick<User, "id" | "email" | "name" | "role" | "disabled">;
const SESSION_COOKIE_NAME = "frr_session";

export function hashPassword(password: string) {
  return createHash("sha256").update(`${process.env.PASSWORD_HASH_SALT ?? "frr-local"}:${password}`).digest("hex");
}

export function verifyPassword(password: string, passwordHash: string | null | undefined) {
  if (!passwordHash) return false;
  return timingSafeStringEqual(hashPassword(password), passwordHash) || timingSafeStringEqual(legacyDemoHashPassword(password), passwordHash);
}

export function createSessionToken(userId: string) {
  const issuedAt = Date.now();
  const payload = `${userId}.${issuedAt}`;
  return `${payload}.${signSessionPayload(payload)}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function sessionCookie(token: string) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const maxAge = parsePositiveInteger(process.env.SESSION_MAX_AGE_SECONDS, 60 * 60 * 8);
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function getCurrentUser(request: Request): Promise<CurrentUser | null> {
  const url = new URL(request.url);
  const sessionUserId = getSessionUserId(request);
  const allowHeaderAuth = process.env.ALLOW_HEADER_AUTH === "true";
  const userId = sessionUserId || (allowHeaderAuth ? request.headers.get("x-user-id")?.trim() || url.searchParams.get("userId")?.trim() : "");
  const email = request.headers.get("x-user-email")?.trim().toLowerCase();

  const user = await prisma.user.findFirst({
    where: userId ? { id: userId } : allowHeaderAuth && email ? { email } : { id: "__no_session__" },
    orderBy: { createdAt: "asc" },
    select: userSelect
  });

  if (!user || user.disabled) return null;
  return user;
}

export async function requireUser(request: Request) {
  const user = await getCurrentUser(request);
  return user ? { ok: true as const, user } : { ok: false as const, error: "Login required or account disabled." };
}

export async function requireRole(request: Request, allowed: UserRole[]) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth;
  if (!allowed.includes(auth.user.role)) {
    return { ok: false as const, error: "This user role cannot perform this action.", user: auth.user };
  }
  return { ok: true as const, user: auth.user };
}

export function canReadCompanyAccounting(user: CurrentUser) {
  return user.role === UserRole.MIC_FINANCE;
}

export function canManageUsers(user: CurrentUser) {
  return user.role === UserRole.TECHNOLOGY_ADMIN;
}

export function canUseMicActions(user: CurrentUser) {
  return user.role === UserRole.MIC_FINANCE;
}

export function ticketVisibilityWhere(user: CurrentUser) {
  if (user.role === UserRole.ORDINARY_USER) return { requesterId: user.id };
  if (user.role === UserRole.MIC_FINANCE) return {};
  return { id: { in: [] } };
}

export async function ensureUserCanReadTicket(user: CurrentUser, ticketId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { id: true, requesterId: true }
  });

  if (!ticket) return false;
  if (user.role === UserRole.MIC_FINANCE) return true;
  return user.role === UserRole.ORDINARY_USER && ticket.requesterId === user.id;
}

export const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  disabled: true
} satisfies Record<keyof CurrentUser, true>;

function getSessionUserId(request: Request) {
  const token = readCookie(request.headers.get("cookie") ?? "", SESSION_COOKIE_NAME);
  if (!token) return null;

  const [userId, issuedAtText, signature] = token.split(".");
  if (!userId || !issuedAtText || !signature) return null;

  const payload = `${userId}.${issuedAtText}`;
  if (!timingSafeStringEqual(signSessionPayload(payload), signature)) return null;

  const issuedAt = Number(issuedAtText);
  const maxAgeMs = parsePositiveInteger(process.env.SESSION_MAX_AGE_SECONDS, 60 * 60 * 8) * 1000;
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > maxAgeMs) return null;

  return userId;
}

function signSessionPayload(payload: string) {
  return createHmac("sha256", process.env.SESSION_SECRET ?? process.env.PASSWORD_HASH_SALT ?? "frr-local-session")
    .update(payload)
    .digest("base64url");
}

function readCookie(cookieHeader: string, name: string) {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function timingSafeStringEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function legacyDemoHashPassword(password: string) {
  return createHash("sha256").update(`frr-demo:${password}`).digest("hex");
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
