import type { ErrorOf } from "@distilled.cloud/core/protocol";
import { restProtocol, unknownErrorProps, type RestErrorEnvelope } from "@distilled.cloud/core/protocol-rest";
import type * as HttpClient from "effect/http/HttpClient";
import * as Redacted from "effect/Redacted";
import { Credentials } from "./credentials.ts";
import { UnifiNetworkParseError, UnknownUnifiNetworkError, type UnifiNetworkServiceError } from "./errors.ts";

/**
 * What every generated operation fails with besides its own errors: the
 * service's errors, and the protocol's (its type carries what its code fails
 * with: core's REST errors, an unmatched response and a body that doesn't
 * match its schema).
 */
export type UnifiNetworkOpError = UnifiNetworkServiceError | ErrorOf<typeof UnifiNetworkProtocol>;

export type UnifiNetworkOpContext = Credentials | HttpClient.HttpClient;

const stringField = (body: object, key: string) => {
	const value: unknown = Reflect.get(body, key);
	return typeof value === "string" ? value : undefined;
};

/**
 * Network API errors are `{ statusCode, statusName, code, message, ... }`; the
 * cloud connector's own errors are `{ code, httpStatusCode, message, traceId }`.
 */
const errorEnvelope = (body: unknown): RestErrorEnvelope | undefined => {
	if (body === null || typeof body !== "object") return undefined;
	const code = stringField(body, "code") ?? stringField(body, "statusName");
	const message = stringField(body, "message");
	if (code === undefined && message === undefined) return undefined;
	return { ...(code === undefined ? {} : { code }), ...(message === undefined ? {} : { message }) };
};

export const UnifiNetworkProtocol = /*@__PURE__*/ restProtocol({
	credentials: Credentials,
	baseUrl: (creds) => creds.baseUrl,
	headers: (creds) => ({ "X-API-KEY": Redacted.value(creds.apiKey) }),
	errorEnvelope,
	unknownError: (info) => new UnknownUnifiNetworkError(unknownErrorProps(info)),
	parseError: ({ body, cause }) => new UnifiNetworkParseError({ body, cause }),
});
