export const FALLBACK_Q = 0.36624;
export const FALLBACK_C = 0.0601;
export const MAX_BONUS = 2300;
export const TEAMS_COUNT_FOR_C = 15;

export type RatingRelease = {
  id: number;
  date: string;
  q: number;
  updatedAt: string | null;
};

export type RatingInterval = {
  baseRelease: RatingRelease;
  targetRelease: RatingRelease;
};

type ReleaseSelection =
  | { baseReleaseDate: string }
  | { tournamentEndDate: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseReleasesResponse(payload: unknown): RatingRelease[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) {
    throw new Error("Некорректный ответ API релизов рейтинга.");
  }

  const releases = payload.items.flatMap((item): RatingRelease[] => {
    if (!isRecord(item)) return [];
    const id = Number(item.id);
    const q = Number(item.q);
    const date = String(item.date || "");
    if (!Number.isInteger(id) || id <= 0 || !ISO_DATE.test(date) || !Number.isFinite(q) || q <= 0) {
      return [];
    }
    return [{
      id,
      date,
      q,
      updatedAt: typeof item.updated_at === "string" ? item.updated_at : null,
    }];
  });

  if (releases.length < 2) {
    throw new Error("API рейтинга вернул недостаточно корректных релизов.");
  }

  return releases.sort((a, b) => a.date.localeCompare(b.date));
}

export function selectRatingInterval(
  releases: readonly RatingRelease[],
  selection: ReleaseSelection,
): RatingInterval | null {
  const sorted = [...releases].sort((a, b) => a.date.localeCompare(b.date));

  if ("baseReleaseDate" in selection) {
    const baseIndex = sorted.findLastIndex((release) => release.date <= selection.baseReleaseDate);
    if (baseIndex < 0 || baseIndex + 1 >= sorted.length) return null;
    return { baseRelease: sorted[baseIndex]!, targetRelease: sorted[baseIndex + 1]! };
  }

  const targetIndex = sorted.findIndex((release) => release.date >= selection.tournamentEndDate);
  if (targetIndex <= 0) return null;
  return { baseRelease: sorted[targetIndex - 1]!, targetRelease: sorted[targetIndex]! };
}

export function parseTopTeamRatings(payload: unknown): number[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) {
    throw new Error("Некорректный ответ API команд рейтинга.");
  }

  const ratings = payload.items
    .map((item) => isRecord(item) ? Number(item.rating) : Number.NaN)
    .filter((rating) => Number.isFinite(rating) && rating > 0)
    .sort((a, b) => b - a)
    .slice(0, TEAMS_COUNT_FOR_C);

  if (ratings.length < TEAMS_COUNT_FOR_C) {
    throw new Error(`Для расчёта C требуется ${TEAMS_COUNT_FOR_C} рейтингов команд.`);
  }

  return ratings;
}

export function calculateC(teamRatings: readonly number[]): number {
  const ratings = [...teamRatings]
    .filter((rating) => Number.isFinite(rating) && rating > 0)
    .sort((a, b) => b - a)
    .slice(0, TEAMS_COUNT_FOR_C);

  if (ratings.length < TEAMS_COUNT_FOR_C) {
    throw new Error(`Для расчёта C требуется ${TEAMS_COUNT_FOR_C} рейтингов команд.`);
  }

  const denominator = ratings.reduce((sum, rating, index) => sum + rating / (2 ** index), 0);
  if (!Number.isFinite(denominator) || denominator <= 0) {
    throw new Error("Не удалось вычислить знаменатель коэффициента C.");
  }

  return MAX_BONUS / denominator;
}
