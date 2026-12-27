export function inspectChassis(
  input: unknown,
  product: { components: { id: string }[] },
): { body?: Record<string, unknown>; issues: string[] }
