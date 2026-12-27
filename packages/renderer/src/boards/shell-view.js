// Keep the active shot's own cutaway and the user's separate visibility
// choices intact. The removable assembly only contributes another mask.
export function shellView(plan, hidden) {
  if (!hidden?.size) return plan
  return { ...plan, hidden: new Set([...(plan.hidden || []), ...hidden]) }
}
