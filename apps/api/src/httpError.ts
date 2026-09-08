export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }

  static badRequest(message: string, code?: string) {
    return new HttpError(400, message, code);
  }
  static unauthorized(message = "Not signed in.") {
    return new HttpError(401, message, "UNAUTHORIZED");
  }
  static forbidden(message = "You do not have permission to do that.") {
    return new HttpError(403, message, "FORBIDDEN");
  }
  static notFound(message: string) {
    return new HttpError(404, message, "NOT_FOUND");
  }
  static tooManyRequests(message: string) {
    return new HttpError(429, message, "TOO_MANY_ATTEMPTS");
  }

  static conflict(message: string, code?: string) {
    return new HttpError(409, message, code);
  }
}
