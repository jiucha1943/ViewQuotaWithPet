const { t } = require("./i18n");
function rateWindowLabel(rateWindow) {
  const windowMinutes = Number(
    typeof rateWindow === "object" ? rateWindow?.window_minutes : rateWindow,
  );
  let label;
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0)
    label = t("period.quota");
  else if (Math.abs(windowMinutes - 300) < 0.01) label = t("period.fiveHour");
  else if (Math.abs(windowMinutes - 10080) < 0.01) label = t("period.week");
  else if (windowMinutes >= 28 * 1440 && windowMinutes <= 31 * 1440)
    label = t("period.month");
  else if (windowMinutes % 1440 === 0)
    label = t("period.days", [windowMinutes / 1440]);
  else if (windowMinutes % 60 === 0)
    label = t("period.hours", [windowMinutes / 60]);
  else label = t("period.minutes", [Math.round(windowMinutes)]);
  return rateWindow?.scope ? `${rateWindow.scope} · ${label}` : label;
}

module.exports = { rateWindowLabel };
