// Mirrors backend/app/consistency.py: keep both in step. Advisory only.
// shortcut: "N days" phrases and a few proof words; the AI flag covers other wording.
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen']
const DAYS = new RegExp(`\\b(\\d{1,2}|${WORDS.slice(1).join('|')})\\s+(?:(?:more|extra|additional|working)\\s+)*days?\\b`, 'gi')
const PROOF = /doctor['’]?s?\s+(?:note|letter|certificate)|medical\s+(?:certificate|report|note|proof)|\b(?:certificate|proof|evidence|receipt|documentation|documents?)\b/i
const NO_PROOF = /\b(?:no|without|lack|don['’]?t have|do not have|cannot provide|can['’]?t provide)\b[^.]{0,25}\b(?:note|certificate|proof|evidence|receipt|documentation|documents?)\b/i

export interface FormIssue { message: string; fixDays?: number; fixProof?: boolean }

export function formIssues(description: string, days: number, hasEvidence: boolean): FormIssue[] {
  const out: FormIssue[] = []
  const nums = [...new Set([...description.matchAll(DAYS)].map((m) => (/^\d/.test(m[1]) ? Number(m[1]) : WORDS.indexOf(m[1].toLowerCase()))))]
  if (nums.length && !nums.includes(days)) {
    const found = nums.sort((a, b) => a - b).join(', ')
    out.push({ message: `Your description mentions ${found} day(s), but the form says ${days}.`, fixDays: nums.length === 1 ? nums[0] : undefined })
  }
  if (!hasEvidence && PROOF.test(description) && !NO_PROOF.test(description)) {
    out.push({ message: "Your description mentions proof, but \"I can provide proof\" is not ticked.", fixProof: true })
  }
  return out
}
