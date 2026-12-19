export type GuardianStatement = { adult: boolean; authority: "" | "guardian" | "authorized_adult"; consent: boolean };

export const emptyGuardianStatement: GuardianStatement = { adult: false, authority: "", consent: false };

export const guardianStatementComplete = (value: GuardianStatement) => value.adult && value.authority !== "" && value.consent;
