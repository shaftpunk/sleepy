import { GuardianAuthority } from "../components/GuardianAuthority";
import { emptyGuardianStatement, guardianStatementComplete, type GuardianStatement } from "../components/guardianStatement";
import {
  useState,
  type FormEvent,
} from "react";

import {
  createHouseholdWithBaby,
} from "../services/householdService";

import JoinHousehold
  from "../components/JoinHousehold";

import { useTranslation } from "../i18n";
import { AccountErasure } from "../components/SleepExport";
import { useAuth } from "../auth/AuthProvider";


interface OnboardingProps {
  onComplete: () => Promise<void>;
}

type OnboardingMode =
  | "create"
  | "join";


export default function Onboarding({
  onComplete,
}: OnboardingProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [guardian, setGuardian] = useState<GuardianStatement>(emptyGuardianStatement);

  const [
    mode,
    setMode,
  ] =
    useState<OnboardingMode>(
      "create"
    );

  const [
    householdName,
    setHouseholdName,
  ] =
    useState("");

  const [
    babyName,
    setBabyName,
  ] =
    useState("");

  const [
    birthDate,
    setBirthDate,
  ] =
    useState("");

  const [
    loading,
    setLoading,
  ] =
    useState(false);

  const [
    errorMessage,
    setErrorMessage,
  ] =
    useState<string | null>(
      null
    );


  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!guardianStatementComplete(guardian)) return;

    setLoading(true);
    setErrorMessage(null);

    try {
      await createHouseholdWithBaby(
        householdName,
        babyName,
        birthDate || null,
        guardian,
      );

      await onComplete();

    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("errors.generic"),
      );

    } finally {
      setLoading(false);
    }
  }


  async function handleJoined() {
    await onComplete();
  }


  return (
    <main className="auth-page">

      <section className="auth-card">

        <div className="auth-brand">

          <p className="eyebrow">
            {t("common.appName")}
          </p>

          <h1>
            {mode === "create"
              ? t("onboarding.createFamilyHeading")
              : t("onboarding.joinFamilyHeading")}
          </h1>

          <p className="muted">
            {mode === "create"
              ? t("onboarding.createDescription")
              : t("family.joinDescription")}
          </p>

        </div>


        <div className="onboarding-tabs">

          <button
            type="button"
            aria-pressed={mode === "create"}
            className={
              mode === "create"
                ? "primary-button"
                : "secondary-button"
            }
            onClick={() => {
              setMode("create");
              setErrorMessage(null);
            }}
          >
            {t("onboarding.createFamilyButton")}
          </button>


          <button
            type="button"
            aria-pressed={mode === "join"}
            className={
              mode === "join"
                ? "primary-button"
                : "secondary-button"
            }
            onClick={() => {
              setMode("join");
              setErrorMessage(null);
            }}
          >
            {t("family.joinFamily")}
          </button>

        </div>


        {mode === "create" ? (

          <form
            className="auth-form"
            onSubmit={handleSubmit}
          >

            <label className="auth-field">

              <span>
                {t("onboarding.familyNameLabel")}
              </span>

              <input
                type="text"
                value={householdName}
                onChange={(event) =>
                  setHouseholdName(
                    event.target.value,
                  )
                }
                required
                maxLength={100}
                placeholder={t("onboarding.familyNamePlaceholder")}
              />

            </label>


            <label className="auth-field">

              <span>
                {t("onboarding.babyNameLabel")}
              </span>

              <input
                type="text"
                value={babyName}
                onChange={(event) =>
                  setBabyName(
                    event.target.value,
                  )
                }
                required
                maxLength={100}
                placeholder={t("onboarding.babyNamePlaceholder")}
              />

            </label>


            <label className="auth-field">

              <span>
                {t("onboarding.dateOfBirthLabel")}
              </span>

              <input
                type="date"
                value={birthDate}
                max={
                  new Date()
                    .toISOString()
                    .split("T")[0]
                }
                onChange={(event) =>
                  setBirthDate(
                    event.target.value,
                  )
                }
              />

            </label>


            {errorMessage && (
              <p className="auth-message auth-message--error">
                {errorMessage}
              </p>
            )}


            <GuardianAuthority value={guardian} onChange={setGuardian} />
            <button
              type="submit"
              className="primary-button auth-submit"
              disabled={loading}
            >
              {loading
                ? t("family.creating")
                : t("onboarding.createFamilyButton")}
            </button>

          </form>

        ) : (

          <JoinHousehold
            onJoined={
              handleJoined
            }
          />

        )}

        {user && <AccountErasure key={user.id} userId={user.id}
          appleLinked={user.identities?.some(identity => identity.provider === "apple")} />}
      </section>

    </main>
  );
}
