import { defineConfig } from "wxt";

export default defineConfig({
  targetBrowsers: ["chrome", "firefox"],
  manifest: ({ browser }) => ({
    name: "CHGK Preliminary Rating",
    description:
      "Предварительная оценка RG, MP, B и D на страницах турниров rating.chgk.info; добавлен тренировочный режим с виртуальным составом из игроков базовой команды.",
    permissions: ["storage"],
    host_permissions: ["https://rating.chgk.gg/*", "https://rating.chgk.info/*"],
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "chgk-preliminary-rating@stshishkin",
              data_collection_permissions: {
                required: ["websiteActivity"],
              },
            },
          },
        }
      : {}),
  }),
});
