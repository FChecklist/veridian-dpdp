// Sign-in REQUEST GUARD (P07 live wiring). Project: P07 (DPDP). Version: unreleased (set at release by the coordinator).
// Change ID: CHG-P07-20261213-SIGNINGUARD. Date: 2026-12-13.
// Plain English: a browser form can send a "text/plain" POST to another site without any check, so a sign-in request must
// declare itself as JSON. The Pages Functions refuse anything else with 415 BEFORE they read the body.
export function isJsonContentType(value: string | null): boolean {
  if (value === null) return false
  // "application/json; charset=utf-8" is fine; the media type itself must be exactly application/json.
  const mediaType = value.split(";")[0].trim().toLowerCase()
  return mediaType === "application/json"
}
