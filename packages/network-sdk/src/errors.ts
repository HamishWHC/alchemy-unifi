export * from "@distilled.cloud/core/errors";
import * as Category from "@distilled.cloud/core/category";
import { API_ERRORS, UnknownErrorFields } from "@distilled.cloud/core/errors";
import * as Schema from "@distilled.cloud/core/schema-lite-typed";

/**
 * A failed response nothing else matches. Only non-5xx statuses reach it: an
 * undeclared 5xx is `InternalServerError`, which is retried.
 */
export class UnknownUnifiNetworkError
	extends /*@__PURE__*/ Schema.TaggedError<UnknownUnifiNetworkError>()(
		"UnknownUnifiNetworkError",
		UnknownErrorFields,
	) {}

/** A 2xx response that doesn't match the operation's output schema. */
export class UnifiNetworkParseError
	extends /*@__PURE__*/ Schema.TaggedError<UnifiNetworkParseError>()("UnifiNetworkParseError", {
		body: Schema.Unknown,
		cause: Schema.Unknown,
	}).pipe(Category.withParseError) {}

/**
 * The errors declared on the service: any operation can fail with them, and
 * every generated operation lists them as its `serviceErrors`. They're core's
 * status classes (401, 403, 404, 429, the 5xx, …).
 */
export const UnifiNetworkServiceErrors = API_ERRORS;
export type UnifiNetworkServiceError = InstanceType<(typeof UnifiNetworkServiceErrors)[number]>;
