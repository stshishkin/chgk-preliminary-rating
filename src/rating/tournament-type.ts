export const SYNCHRONOUS_U = 1 / 2;
export const STRICT_SYNCHRONOUS_U = 2 / 3;
export const IN_PERSON_U = 1;

const U_BY_TYPE_NAME = new Map([
  ["обычный", IN_PERSON_U],
  ["синхрон", SYNCHRONOUS_U],
  ["асинхрон", SYNCHRONOUS_U],
  ["строго синхронный", STRICT_SYNCHRONOUS_U],
]);

const CYRILLIC = "а-яё";
const STRICT_SYNCHRONOUS = new RegExp(
  `(^|[^${CYRILLIC}])строг[${CYRILLIC}]*[\\s:—–-]+а?синхрон[${CYRILLIC}]*(?=$|[^${CYRILLIC}])`,
  "u",
);
const IN_PERSON = new RegExp(
  `(^|[^${CYRILLIC}])очн[${CYRILLIC}]*(?=$|[^${CYRILLIC}])`,
  "u",
);
const SYNCHRONOUS = new RegExp(
  `(^|[^${CYRILLIC}])а?синхрон[${CYRILLIC}]*(?=$|[^${CYRILLIC}])`,
  "u",
);

export function tournamentUFromTypeName(text: string): number | null {
  const normalized = String(text || "")
    .toLocaleLowerCase("ru-RU")
    .replace(/^тип(?:\s+турнира)?\s*:\s*/u, "")
    .replace(/\s+/g, " ")
    .trim();
  return U_BY_TYPE_NAME.get(normalized) ?? null;
}

export function detectTournamentU(text: string): number | null {
  const normalized = String(text || "")
    .toLocaleLowerCase("ru-RU")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return null;
  if (STRICT_SYNCHRONOUS.test(normalized)) return STRICT_SYNCHRONOUS_U;
  if (IN_PERSON.test(normalized)) return IN_PERSON_U;
  if (SYNCHRONOUS.test(normalized)) return SYNCHRONOUS_U;
  return null;
}

export function inferTournamentU(text: string): number {
  return detectTournamentU(text) ?? IN_PERSON_U;
}
