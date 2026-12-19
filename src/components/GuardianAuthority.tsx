import { useTranslation } from "../i18n";

import type { GuardianStatement } from "./guardianStatement";

export function GuardianAuthority({ value, onChange }: {
  value: GuardianStatement;
  onChange: (value: GuardianStatement) => void;
}) {
  const { t } = useTranslation();
  return <fieldset className="guardian-statement">
    <legend>{t("privacyOperations.guardianTitle")}</legend>
    <label>
      <input type="checkbox" required checked={value.adult}
        onChange={event => onChange({ ...value, adult: event.target.checked })} />
      {t("privacyOperations.adult")}
    </label>
    <label>
      <span>{t("privacyOperations.authority")}</span>
      <select required value={value.authority} onChange={event => {
        const authority = event.target.value;
        if (authority === "" || authority === "guardian" || authority === "authorized_adult") {
          onChange({ ...value, authority });
        }
      }}>
        <option value="">{t("privacyOperations.choose")}</option>
        <option value="guardian">{t("privacyOperations.guardian")}</option>
        <option value="authorized_adult">{t("privacyOperations.authorized")}</option>
      </select>
    </label>
    <label>
      <input type="checkbox" required checked={value.consent}
        onChange={event => onChange({ ...value, consent: event.target.checked })} />
      {t("privacyOperations.consent")}
    </label>
    <p className="muted">{t("privacyOperations.consentWithdraw")}</p>
  </fieldset>;
}
