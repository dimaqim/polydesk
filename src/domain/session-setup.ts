export function sessionSetupStep(state: {
  loading: boolean;
  owner: boolean;
  relayer: boolean;
  verified: boolean;
  approved: boolean;
  connected: boolean;
}) {
  if (state.connected) return "connected";
  if (state.loading) return "check";
  if (!state.owner || !state.relayer) return "connect";
  if (!state.verified) return "verify";
  if (!state.approved) return "approve";
  return "authorize";
}
