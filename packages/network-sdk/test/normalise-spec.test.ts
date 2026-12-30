import { describe, expect, it } from "@effect/vitest";
import { normalise } from "../scripts/normalise-spec.ts";

const ref = (name: string) => `#/components/schemas/${name}`;

/** A spec whose `Protocol` base maps several tags to one subtype, as UniFi's named protocols do. */
const spec = {
	openapi: "3.0.1",
	components: {
		schemas: {
			Protocol: {
				type: "object",
				required: ["name"],
				properties: { name: { type: "string" } },
				discriminator: {
					propertyName: "name",
					mapping: { ICMP: ref("Icmp protocol"), TCP: ref("Default protocol"), UDP: ref("Default protocol") },
				},
			},
			"Default protocol": { allOf: [{ $ref: ref("Protocol") }] },
			"Icmp protocol": {
				allOf: [{ $ref: ref("Protocol") }, { type: "object", properties: { typename: { type: "string" } } }],
			},
		},
	},
};

/** The literal a subtype gets, pinning its tags. */
const literal = (...tags: Array<string>) => ({
	type: "object",
	required: ["name"],
	properties: { name: { type: "string", enum: tags } },
});

describe("normalise", () => {
	it("pins every tag that maps to a subtype in its literal, not just the last", () => {
		expect(normalise(spec)).toMatchObject({
			components: {
				schemas: {
					Protocol: { oneOf: [{ $ref: ref("IcmpProtocol") }, { $ref: ref("DefaultProtocol") }] },
					DefaultProtocol: { allOf: [literal("TCP", "UDP"), { $ref: ref("ProtocolBase") }] },
					IcmpProtocol: { allOf: [literal("ICMP"), { $ref: ref("ProtocolBase") }, {}] },
				},
			},
		});
	});
});
