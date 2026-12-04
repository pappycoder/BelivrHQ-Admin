export class AdminError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "REQUEST_REFUSED",
  ) {
    super(message);
  }
}
export function ensure(
  value: unknown,
  message: string,
  status = 400,
): asserts value {
  if (!value) throw new AdminError(status, message);
}
