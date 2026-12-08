import { useSecurityQuestions } from "../queries/account";
import { ErrorBox, Field, Input, Loading, Select } from "./kit";

type QuestionId = NonNullable<ReturnType<typeof useSecurityQuestions>["data"]>[number]["id"];
export type SecurityDraft = { questionId: QuestionId | ""; answer: string };
export const blankQuestions = (): SecurityDraft[] => [{ questionId: "", answer: "" }, { questionId: "", answer: "" }];
export const configuredQuestions = (draft: SecurityDraft[]) =>
  draft.filter((entry): entry is { questionId: QuestionId; answer: string } => entry.questionId !== "");

export function SecurityQuestionFields({ value, onChange }: { value: SecurityDraft[]; onChange: (value: SecurityDraft[]) => void }) {
  const q = useSecurityQuestions();
  if (q.isPending) return <Loading label="Loading security questions…" />;
  if (q.isError) return <ErrorBox message="Could not load security questions." onRetry={() => q.refetch()} />;
  return (
    <fieldset className="grid gap-3 border-t border-[var(--hk-line)] pt-3">
      <legend className="pr-2 text-sm font-semibold">Password recovery</legend>
      <p className="text-xs text-[var(--hk-muted)]">Choose two different questions. Use answers only you know.</p>
      {value.map((row, i) => {
        const update = (next: SecurityDraft) => onChange(value.map((x, j) => j === i ? next : x));
        return (
          <div key={i} className="grid gap-2 rounded-lg bg-[var(--hk-paper)] p-3">
            <Field label={`Security question ${i + 1}`}>
              <Select aria-label={`Security question ${i + 1}`} required value={row.questionId} onChange={(e) => update({ questionId: e.target.value as QuestionId, answer: "" })}>
                <option value="">Choose a question</option>
                {q.data.map((option) => <option key={option.id} value={option.id} disabled={value.some((other, j) => j !== i && other.questionId === option.id)}>{option.text}</option>)}
              </Select>
            </Field>
            <Field label={`Answer ${i + 1}`}>
              <Input type="password" autoComplete="off" required minLength={2} maxLength={100} value={row.answer} onChange={(e) => update({ ...row, answer: e.target.value })} />
            </Field>
          </div>
        );
      })}
    </fieldset>
  );
}
