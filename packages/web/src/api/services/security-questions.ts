import { hashPassword, verifyPassword } from "better-auth/crypto";
import { eq } from "../database/query";
import type { DB } from "../database/db-type";
import * as s from "../database/schema";

/** The fixed list an admin picks two questions from. Ids are stored; text can be reworded safely. */
export const SECURITY_QUESTIONS = [
  { id: "first_school", text: "What was the name of your first school?" },
  { id: "birth_place", text: "In which city or village were you born?" },
  { id: "mother_maiden", text: "What is your mother's maiden name?" },
  { id: "first_pet", text: "What was the name of your first pet?" },
  { id: "childhood_nickname", text: "What was your childhood nickname?" },
  { id: "favourite_teacher", text: "What is the name of your favourite teacher?" },
  { id: "first_dish", text: "What was the first dish you learned to cook?" },
  { id: "childhood_street", text: "What is the name of the street you grew up on?" },
] as const;

export type QuestionId = (typeof SECURITY_QUESTIONS)[number]["id"];
export const QUESTION_IDS = SECURITY_QUESTIONS.map((q) => q.id) as [QuestionId, ...QuestionId[]];
export const questionText = (id: string) =>
  SECURITY_QUESTIONS.find((q) => q.id === id)?.text ?? id;

/** Case, surrounding space and repeated inner spaces never matter: "  Kathmandu " = "kathmandu". */
export const normalizeAnswer = (answer: string) =>
  answer.trim().toLowerCase().replace(/\s+/g, " ");

/** Replaces a user's answers with new hashed ones. Run inside a transaction. */
export async function saveSecurityAnswers(
  tx: DB,
  userId: string,
  answers: { questionId: string; answer: string }[],
) {
  await tx.delete(s.securityAnswers).where(eq(s.securityAnswers.userId, userId));
  const now = new Date();
  for (const a of answers) {
    await tx.insert(s.securityAnswers).values({
      userId,
      questionId: a.questionId,
      answerHash: await hashPassword(normalizeAnswer(a.answer)),
      createdAt: now,
    });
  }
}

export async function userQuestionIds(db: DB, userId: string) {
  const rows = await db
    .select({ questionId: s.securityAnswers.questionId })
    .from(s.securityAnswers)
    .where(eq(s.securityAnswers.userId, userId))
    .orderBy(s.securityAnswers.id);
  return rows.map((r) => r.questionId);
}

/** True only when the user has answers stored and every supplied answer matches. */
export async function checkSecurityAnswers(
  db: DB,
  userId: string,
  answers: { questionId: string; answer: string }[],
) {
  const stored = await db
    .select()
    .from(s.securityAnswers)
    .where(eq(s.securityAnswers.userId, userId));
  if (stored.length < 2 || answers.length !== stored.length) return false;
  let ok = true;
  for (const row of stored) {
    const given = answers.find((a) => a.questionId === row.questionId);
    // Verify every answer (no early exit) so timing does not reveal which one was wrong.
    const match = given
      ? await verifyPassword({ hash: row.answerHash, password: normalizeAnswer(given.answer) })
      : false;
    ok = ok && match;
  }
  return ok;
}

/**
 * Two stable decoy questions for a phone number with no account, so the recovery
 * screen looks the same whether or not the number is registered.
 */
export function decoyQuestionIds(phone: string): string[] {
  let h = 0;
  for (const c of phone) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const n = SECURITY_QUESTIONS.length;
  const first = h % n;
  const second = (first + 1 + ((h >>> 8) % (n - 1))) % n;
  return [SECURITY_QUESTIONS[first].id, SECURITY_QUESTIONS[second].id];
}

