import zxcvbn from "zxcvbn";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_PASSWORD_ENTROPY = 25;
const MIN_PASSWORD_SCORE = 2;

/** Guess-based estimate, not theoretical character-pool entropy. Runs locally. */
export function evaluatePlanningPassword(password: string, email = "") {
  const result = zxcvbn(password.slice(0, MAX_PASSWORD_LENGTH), [
    "cinemeccanica", "planning", "support", ...email.toLowerCase().split(/[@._\-]+/).filter(Boolean),
  ]);
  const entropyBits = Math.max(0, result.guesses_log10 * Math.log2(10));
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  const hasCommonWord = result.sequence.some((part) => part.pattern === "dictionary" && "rank" in part
    && typeof part.rank === "number" && part.rank <= 1000);
  const accepted = password.length >= MIN_PASSWORD_LENGTH
    && password.length <= MAX_PASSWORD_LENGTH
    && hasUppercase && hasNumber && hasSpecial && !hasCommonWord
    && result.score >= MIN_PASSWORD_SCORE && entropyBits >= MIN_PASSWORD_ENTROPY;
  return { score: result.score, entropyBits, hasUppercase, hasNumber, hasSpecial, accepted };
}