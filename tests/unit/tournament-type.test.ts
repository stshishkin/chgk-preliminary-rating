import { describe, expect, it } from "vitest";

import {
  detectTournamentU,
  inferTournamentU,
  IN_PERSON_U,
  STRICT_SYNCHRONOUS_U,
  SYNCHRONOUS_U,
  tournamentUFromTypeName,
} from "../../src/rating/tournament-type";

describe("tournament type", () => {
  it.each([
    ["Обычный", IN_PERSON_U],
    ["Синхрон", SYNCHRONOUS_U],
    ["Асинхрон", SYNCHRONOUS_U],
    ["Строго синхронный", STRICT_SYNCHRONOUS_U],
    ["Тип турнира: Синхрон", SYNCHRONOUS_U],
  ])("maps the structured type name %j", (text, expected) => {
    expect(tournamentUFromTypeName(text)).toBe(expected);
  });

  it.each([
    "Кубок города",
    "Очный",
    "Строгий синхрон",
  ])("does not guess from the unknown structured type name %j", (text) => {
    expect(tournamentUFromTypeName(text)).toBeNull();
  });

  it.each([
    "Тип турнира: синхрон",
    "Большой синхронный турнир",
    "Асинхрон",
  ])("detects a regular synchronous tournament from %j", (text) => {
    expect(detectTournamentU(text)).toBe(SYNCHRONOUS_U);
  });

  it.each([
    "Тип турнира: строгий синхрон",
    "Строгого синхрона",
  ])("detects a strict synchronous tournament from %j", (text) => {
    expect(detectTournamentU(text)).toBe(STRICT_SYNCHRONOUS_U);
  });

  it.each([
    "Тип турнира: очный",
    "Очник",
    "Очная игра",
  ])("detects an in-person tournament from %j", (text) => {
    expect(detectTournamentU(text)).toBe(IN_PERSON_U);
  });

  it("does not mistake an extramural tournament for an in-person one", () => {
    expect(detectTournamentU("Заочный кубок")).toBeNull();
  });

  it("defaults to an in-person tournament when there is no type evidence", () => {
    expect(inferTournamentU("Открытый чемпионат города")).toBe(IN_PERSON_U);
  });
});
