export const TOURNAMENT_HOSTS = [
  "rating.chgk.info",
  "rating.pecheny.me",
  "rating.pecheny.kz",
];

export const RATING_DATA_HOSTS = ["rating.chgk.gg"];

export const CONTENT_SCRIPT_MATCHES = [
  ...TOURNAMENT_HOSTS.flatMap((host) => [
    `https://${host}/tournament/*`,
    `https://${host}/tournaments/*`,
  ]),
  "https://rating.chgk.gg/b/tournament/*",
];

export const HOST_PERMISSIONS = [
  ...TOURNAMENT_HOSTS.map((host) => `https://${host}/*`),
  ...RATING_DATA_HOSTS.map((host) => `https://${host}/*`),
];

export const BACKGROUND_FETCH_HOSTS = [...RATING_DATA_HOSTS];
