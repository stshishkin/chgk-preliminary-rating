import { defineConfig } from "wxt";
import { HOST_PERMISSIONS } from "./src/hosts";

export default defineConfig({
  targetBrowsers: ["chrome", "firefox"],
  zip: {
    excludeSources: ["test-results/**"],
  },
  manifest: ({ browser }) => ({
    name: "CHGK Preliminary Rating",
    description:
      "Предварительная оценка RG, MP, B и D на страницах Турнирного сайта и его зеркал; добавлен тренировочный режим с виртуальным составом из игроков базовой команды.",
    icons: {
      16: "icon/16.png",
      32: "icon/32.png",
      48: "icon/48.png",
      96: "icon/96.png",
      128: "icon/128.png",
    },
    permissions: ["storage"],
    host_permissions: HOST_PERMISSIONS,
    options_ui: {
      page: "demo.html",
      open_in_tab: true,
    },
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "chgk-preliminary-rating@stshishkin",
              strict_min_version: "140.0",
              data_collection_permissions: {
                required: ["websiteContent", "websiteActivity"],
              },
            },
            gecko_android: {
              strict_min_version: "142.0",
            },
          },
        }
      : {}),
  }),
});
