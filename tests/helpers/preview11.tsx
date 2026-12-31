import { createRoot } from "react-dom/client";
import { useAppStore } from "../../src/stores/appStore";
import { calculateNextSleep } from "../../src/analytics/nextSleep";
import { project } from "../../src/intelligence/forecast";
import PlanDetails from "../../src/intelligence/PlanDetails";
import WhatIf from "../../src/intelligence/WhatIf";
import Weekly from "../../src/intelligence/Weekly";
import * as queue from "../../src/offline/queue";
import "../../src/index.css";
import "../../src/themes/alive/alive.css";
import "../../src/themes/outrun/outrun.css";
const root = createRoot(document.querySelector("main"));
window.queue = queue;
window.start = (f) => {
  const props = {
    ...f,
    active: null,
    next: calculateNextSleep({ ...f, active: null, ageDays: 184 }),
    daily: project(f.sessions, f.now, f.birth),
  };
  root.render(
    <>
      <PlanDetails {...props} />
      <WhatIf {...props} />
      <Weekly {...props} />
    </>,
  );
};
window.settings = (language, theme, visualTheme) => {
  document.documentElement.lang = language;
  document.documentElement.dataset.visualTheme = visualTheme;
  document.body.dataset.theme = theme;
  document.documentElement.dataset.appearance = theme;
  document.body.style.background = theme === "dark" ? "#201a2c" : "#fff9f3";
  document.body.style.color = theme === "dark" ? "#fff6ed" : "#302540";
  useAppStore.setState({ language, theme, visualTheme });
};
