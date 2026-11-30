export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function read<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      data?.detail || `The server refused the request (${response.status}).`,
      response.status,
    );
  }
  return data as T;
}

export async function get<T>(path: string): Promise<T> {
  return read<T>(await fetch(path, { cache: "no-store" }));
}

export async function post(path: string, body?: object): Promise<void> {
  await read(await fetch(path, {
    method: "POST",
    // The server requires this header, which other websites cannot add.
    headers: { "X-Soul-Link": "1", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }));
}

export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : "Cannot reach the server.";
