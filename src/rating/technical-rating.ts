export const ROSTER_WEIGHTS = [1, 5 / 6, 2 / 3, 1 / 2, 1 / 3, 1 / 6] as const;

export function rawTechnicalRating(ratings: readonly unknown[]): number {
  return ratings
    .filter((rating): rating is number => Number.isFinite(rating))
    .sort((a, b) => b - a)
    .slice(0, ROSTER_WEIGHTS.length)
    .reduce((sum, rating, index) => sum + rating * ROSTER_WEIGHTS[index]!, 0);
}
