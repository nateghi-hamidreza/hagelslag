import type { AccountStatus } from "../lib/useCloudSync";

interface Props {
  status: AccountStatus;
  ready: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

/** Sign-in button, or whether progress is saved to the account. */
export function Account({ status, ready, onSignIn, onSignOut }: Props) {
  if (status === "off") return null;
  if (status === "error") {
    return (
      <div className="account" role="alert">
        <span>Sync isn't working. New progress isn't being saved.</span>
        <button onClick={() => location.reload()}>Try again</button>
      </div>
    );
  }
  if (status === "loading" || status === "signedOut") {
    return (
      <div className="account">
        <span>Sign in to save your progress.</span>
        <button disabled={!ready || status === "loading"} onClick={onSignIn}>Sign in with Google</button>
      </div>
    );
  }
  return (
    <div className="account">
      <span>{status === "synced" ? "Progress saved to your account" : status === "restoring" ? "Loading your progress…" : "Saving to your account…"}</span>
      <button onClick={onSignOut}>Sign out</button>
    </div>
  );
}
