import { defineConfig } from "wxt";
import { HOST_PERMISSIONS } from "./src/hosts";

export default defineConfig({
  targetBrowsers: ["chrome", "firefox"],
  manifest: ({ browser }) => ({
    name: "CHGK Preliminary Rating",
    description:
      "Предварительная оценка RG, MP, B и D на страницах Турнирного сайта и его зеркал; добавлен тренировочный режим с виртуальным составом из игроков базовой команды.",
    permissions: ["storage"],
    host_permissions: HOST_PERMISSIONS,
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
