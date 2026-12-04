export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function request<T = unknown>(
  path: string,
  environment?: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api/admin/" + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      ...(environment ? { "X-Admin-Environment": environment } : {}),
      ...(body === undefined
        ? {}
        : { "Content-Type": "application/json", "X-Admin-Request": "1" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok || !data.success)
    throw new RequestError(
      data.error?.message || "The request could not be completed.",
      response.status,
    );
  return data.data;
}
export const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The operation could not be completed.";
