import * as Sdk from "@alchemy-unifi/network-sdk";
import type { Diff } from "alchemy/Diff";
import * as Provider from "alchemy/Provider";
import { Resource } from "alchemy/Resource";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { withConnection } from "./Connection.ts";
import { type FirewallZoneReference, resolveFirewallZone } from "./FirewallZone.ts";
import { unownedUnlessPrevious } from "./internal/Adoption.ts";
import { isCurrent, omitKeys, sortArrays } from "./internal/Fields.ts";
import { plannedString, UNKNOWN } from "./internal/Plan.ts";
import { captureServices } from "./internal/Services.ts";
import { describeQuery, LookupAmbiguous, LookupNotFound } from "./Lookup.ts";
import { type NetworkReference, resolveNetwork } from "./Network.ts";
import type { Providers } from "./Providers.ts";
import * as ReadCache from "./ReadCache.ts";
import { resolveSite, type Site } from "./Site.ts";
import { resolveTrafficMatchingList, type TrafficMatchingListReference } from "./TrafficMatchingList.ts";

/** Match the addresses or ports in a traffic-matching list (a `TrafficMatchingList` resource or reference). */
export interface TrafficMatchingListFilter {
	readonly type: "TRAFFIC_MATCHING_LIST";
	/** Match everything except the list's entries. */
	readonly matchOpposite: boolean;
	readonly trafficMatchingList: TrafficMatchingListReference;
}

/** IP addresses, ranges or subnets to match: inline, or from a list. */
export type IpAddressFilter = Sdk.IntegrationFirewallPolicySpecificIpAddressFilterDto | TrafficMatchingListFilter;

/** Ports or port ranges to match: inline, or from a list. */
export type PortFilter = Sdk.IntegrationFirewallPolicyPortValueFilterDto | TrafficMatchingListFilter;

/** Networks to match (`Network` resources or references). */
export interface NetworkFilter {
	/** Match every network except these. */
	readonly matchOpposite: boolean;
	readonly networks: ReadonlyArray<NetworkReference>;
}

/** An API traffic filter with its ID fields replaced by references. */
type WithReferences<F> = {
	[K in keyof F]: K extends "ipAddressFilter"
		? IpAddressFilter
		: K extends "portFilter"
			? PortFilter
			: K extends "networkFilter"
				? NetworkFilter
				: F[K];
};
type Distribute<F> = F extends unknown ? WithReferences<F> : never;

/** What a policy matches at its source, besides the zone. `type` picks the kind. */
export type FirewallPolicySourceFilter = Distribute<Sdk.FirewallPolicySourceTrafficFilter>;

/** What a policy matches at its destination, besides the zone. `type` picks the kind. */
export type FirewallPolicyDestinationFilter = Distribute<Sdk.FirewallPolicyDestinationTrafficFilter>;

export interface FirewallPolicyEndpoint<Filter> {
	/** A `FirewallZone` resource or lookup, `{ firewallZoneId }`, or a built-in constant such as `FirewallZone.INTERNAL`. */
	readonly zone: FirewallZoneReference;
	/** Narrows the zone's traffic. Unset matches all of it. */
	readonly trafficFilter?: Filter;
}

/**
 * Props are the Integration API's policy body, with zones, networks and
 * traffic-matching lists as references, plus `site`.
 *
 * Props are authoritative, like every resource's: leaving out
 * `trafficFilter`, `connectionStateFilter`, `ipsecFilter`, `schedule` or
 * `description` means none, even if the policy has one in the console.
 */
export interface FirewallPolicyProps extends Omit<
	Sdk.CreateFirewallPolicyRequest,
	"siteId" | "source" | "destination"
> {
	/** Site to create the policy in. @default the profile's site, else the console's only site */
	site?: string;
	source: FirewallPolicyEndpoint<FirewallPolicySourceFilter>;
	destination: FirewallPolicyEndpoint<FirewallPolicyDestinationFilter>;
}

/** A policy: a `FirewallPolicy` resource, a {@link FirewallPolicy.lookup} result, or `{ firewallPolicyId }`. */
export interface FirewallPolicyReference {
	readonly firewallPolicyId: string;
	readonly siteId?: string | undefined;
}

export interface FirewallPolicyAttributes {
	siteId: string;
	firewallPolicyId: string;
	name: string;
	sourceFirewallZoneId: string;
	destinationFirewallZoneId: string;
	/**
	 * The whole policy as the console reports it, so `alchemy drift` sees any
	 * change; without its `index`, which moves whenever its ordering changes.
	 */
	config: Omit<Sdk.FirewallPolicy, "id" | "metadata" | "index">;
}

export interface FirewallPolicy extends Resource<
	"UnifiNetwork.FirewallPolicy",
	FirewallPolicyProps,
	FirewallPolicyAttributes,
	never,
	Providers
> {}

const loadPolicies = (siteId: string) => withConnection(Stream.runCollect(Sdk.getFirewallPolicies.items({ siteId })));
const policiesKey = ReadCache.key<ReadonlyArray<Sdk.FirewallPolicy>, Effect.Error<ReturnType<typeof loadPolicies>>>(
	"firewallPolicies",
);

/**
 * A site's firewall policies, listed once per run: all of them, including
 * system-defined ones and ones UniFi derives from UI Objects.
 */
export const listFirewallPolicies = (siteId: string) => ReadCache.cached(policiesKey, siteId, loadPolicies(siteId));

/** Policies the user made, as opposed to system-defined ones and ones UniFi derives (from UI Objects, say), which the provider never touches. */
export const isUserDefined = (policy: Sdk.FirewallPolicy) => policy.metadata.origin === "USER_DEFINED";

const toAttributes = (siteId: string, policy: Sdk.FirewallPolicy): FirewallPolicyAttributes => {
	const { id, metadata: _metadata, index: _index, ...config } = policy;
	return {
		siteId,
		firewallPolicyId: id,
		name: policy.name,
		sourceFirewallZoneId: policy.source.zoneId,
		destinationFirewallZoneId: policy.destination.zoneId,
		config,
	};
};

/** Fields the console reports but rejects in request bodies, or that change without the policy being edited. */
const READ_ONLY = ["id", "metadata", "index"];

const resolvePortFilter = Effect.fn(function* (filter: PortFilter, site: Site) {
	if (filter.type === "PORTS") return filter satisfies Sdk.FirewallPolicyPortFilter;
	const trafficMatchingListId = yield* resolveTrafficMatchingList(filter.trafficMatchingList, site);
	return {
		type: "TRAFFIC_MATCHING_LIST",
		matchOpposite: filter.matchOpposite,
		trafficMatchingListId,
	} satisfies Sdk.FirewallPolicyPortFilter;
});

const resolveIpAddressFilter = Effect.fn(function* (filter: IpAddressFilter, site: Site) {
	if (filter.type === "IP_ADDRESSES") return filter satisfies Sdk.FirewallPolicyIPAddressFilter;
	const trafficMatchingListId = yield* resolveTrafficMatchingList(filter.trafficMatchingList, site);
	return {
		type: "TRAFFIC_MATCHING_LIST",
		matchOpposite: filter.matchOpposite,
		trafficMatchingListId,
	} satisfies Sdk.FirewallPolicyIPAddressFilter;
});

const resolveNetworkFilter = (filter: NetworkFilter, site: Site) =>
	Effect.forEach(filter.networks, (network) => resolveNetwork(network, site)).pipe(
		Effect.map((networkIds): Sdk.FirewallPolicyNetworkFilter => ({
			matchOpposite: filter.matchOpposite,
			networkIds,
		})),
	);

/** `filter` with its optional `portFilter` resolved (left out when unset). */
const withPortFilter = Effect.fn(function* <F extends { readonly portFilter?: PortFilter }>(filter: F, site: Site) {
	const { portFilter, ...rest } = filter;
	if (portFilter === undefined) return rest;
	return { ...rest, portFilter: yield* resolvePortFilter(portFilter, site) };
});

const resolveSourceFilter = Effect.fn(function* (filter: FirewallPolicySourceFilter, site: Site) {
	switch (filter.type) {
		case "IP_ADDRESS": {
			const { ipAddressFilter, ...rest } = yield* withPortFilter(filter, site);
			return {
				...rest,
				ipAddressFilter: yield* resolveIpAddressFilter(ipAddressFilter, site),
			} satisfies Sdk.FirewallPolicySourceTrafficFilter;
		}
		case "NETWORK": {
			const { networkFilter, ...rest } = yield* withPortFilter(filter, site);
			return {
				...rest,
				networkFilter: yield* resolveNetworkFilter(networkFilter, site),
			} satisfies Sdk.FirewallPolicySourceTrafficFilter;
		}
		case "PORT":
			return {
				...filter,
				portFilter: yield* resolvePortFilter(filter.portFilter, site),
			} satisfies Sdk.FirewallPolicySourceTrafficFilter;
		case "IPV6_IID":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicySourceTrafficFilter;
		case "MAC_ADDRESS":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicySourceTrafficFilter;
		case "REGION":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicySourceTrafficFilter;
		case "SITE_TO_SITE_VPN_TUNNEL":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicySourceTrafficFilter;
		case "VPN_SERVER":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicySourceTrafficFilter;
	}
});

const resolveDestinationFilter = Effect.fn(function* (filter: FirewallPolicyDestinationFilter, site: Site) {
	switch (filter.type) {
		case "IP_ADDRESS": {
			const { ipAddressFilter, ...rest } = yield* withPortFilter(filter, site);
			return {
				...rest,
				ipAddressFilter: yield* resolveIpAddressFilter(ipAddressFilter, site),
			} satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		}
		case "NETWORK": {
			const { networkFilter, ...rest } = yield* withPortFilter(filter, site);
			return {
				...rest,
				networkFilter: yield* resolveNetworkFilter(networkFilter, site),
			} satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		}
		case "PORT":
			return {
				...filter,
				portFilter: yield* resolvePortFilter(filter.portFilter, site),
			} satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "APPLICATION":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "APPLICATION_CATEGORY":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "DOMAIN":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "IPV6_IID":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "REGION":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "SITE_TO_SITE_VPN_TUNNEL":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
		case "VPN_SERVER":
			return (yield* withPortFilter(filter, site)) satisfies Sdk.FirewallPolicyDestinationTrafficFilter;
	}
});

/** The request body for `props` (without `siteId`), with references resolved to IDs. */
const toBody = Effect.fn(function* (props: FirewallPolicyProps, site: Site) {
	const { site: _site, source, destination, ...rest } = props;
	const sourceFilter = source.trafficFilter;
	const destinationFilter = destination.trafficFilter;
	return {
		...rest,
		source: {
			zoneId: yield* resolveFirewallZone(source.zone, site),
			...(sourceFilter === undefined ? {} : { trafficFilter: yield* resolveSourceFilter(sourceFilter, site) }),
		},
		destination: {
			zoneId: yield* resolveFirewallZone(destination.zone, site),
			...(destinationFilter === undefined
				? {}
				: { trafficFilter: yield* resolveDestinationFilter(destinationFilter, site) }),
		},
	} satisfies Omit<Sdk.CreateFirewallPolicyRequest, "siteId">;
});

/**
 * A policy by ID, from the run's cached list: the list returns whole
 * policies, so a plan reading every policy costs one request, not one each
 * (this matters through the ui.com connector's rate limit).
 */
const getPolicy = (siteId: string, firewallPolicyId: string) =>
	listFirewallPolicies(siteId).pipe(Effect.map((policies) => policies.find((p) => p.id === firewallPolicyId)));

/** User-defined policies named `name` from `source` to `destination`. Names aren't unique, even within a zone pair. */
const findByName = Effect.fn(function* (
	site: Site,
	name: string,
	source: FirewallZoneReference | undefined,
	destination: FirewallZoneReference | undefined,
) {
	const sourceId = source === undefined ? undefined : yield* resolveFirewallZone(source, site);
	const destinationId = destination === undefined ? undefined : yield* resolveFirewallZone(destination, site);
	return (yield* listFirewallPolicies(site.id)).filter(
		(p) =>
			isUserDefined(p) &&
			p.name === name &&
			(sourceId === undefined || p.source.zoneId === sourceId) &&
			(destinationId === undefined || p.destination.zoneId === destinationId),
	);
});

/**
 * A zone-based firewall policy: an `action` (`ALLOW`, `BLOCK` or `REJECT`)
 * for traffic from a `source` zone to a `destination` zone, optionally
 * narrowed by traffic filters, protocol, connection state, IPsec and a
 * schedule.
 *
 * Existing policies you made are adopted with `--adopt` by name and zone
 * pair. Policies UniFi creates (system policies, and ones derived from UI
 * objects) are never listed, adopted, changed or ordered.
 *
 * :::caution
 * Order matters, and new policies go last in their zone pair's "before
 * system" bucket. Use `FirewallPolicyOrdering` to place them.
 * :::
 *
 * ### Creating a policy
 *
 * **Example:** Block a zone from Internal
 *
 * ```ts
 * import * as UnifiNetwork from "@alchemy-unifi/network";
 * import * as Alchemy from "alchemy";
 * import * as Effect from "effect/Effect";
 *
 * export default Alchemy.Stack(
 * 	"HomeNetwork",
 * 	{ providers: UnifiNetwork.providers(), state: UnifiNetwork.state() },
 * 	Effect.gen(function* () {
 * 		const iot = yield* UnifiNetwork.FirewallZone("iot-zone", { name: "IoT" });
 * 		yield* UnifiNetwork.FirewallPolicy("block-iot-to-internal", {
 * 			name: "Block IoT to Internal",
 * 			enabled: true,
 * 			action: { type: "BLOCK" },
 * 			source: { zone: iot },
 * 			destination: { zone: UnifiNetwork.FirewallZone.INTERNAL },
 * 			ipProtocolScope: { ipVersion: "IPV4_AND_IPV6" },
 * 			loggingEnabled: false,
 * 		});
 * 	}),
 * );
 * ```
 *
 * ### Traffic filters
 *
 * `source` and `destination` each take a `trafficFilter`: networks, IP
 * addresses (inline or a `TrafficMatchingList`), ports, MAC addresses and
 * more. `ipProtocolScope` narrows the protocol.
 *
 * **Example:** Let guests print, on the printers' IPP port only
 *
 * ```ts
 * import * as UnifiNetwork from "@alchemy-unifi/network";
 * import * as Effect from "effect/Effect";
 *
 * export const allowPrinting = Effect.gen(function* () {
 * 	const { HOTSPOT, INTERNAL } = UnifiNetwork.FirewallZone;
 * 	const guests = yield* UnifiNetwork.Network.lookup({ name: "Guests" });
 * 	const printers = yield* UnifiNetwork.TrafficMatchingList.lookup({ name: "Printers" });
 * 	yield* UnifiNetwork.FirewallPolicy("guests-print", {
 * 		name: "Allow guests to print",
 * 		enabled: true,
 * 		action: { type: "ALLOW", allowReturnTraffic: true },
 * 		source: {
 * 			zone: HOTSPOT,
 * 			trafficFilter: { type: "NETWORK", networkFilter: { matchOpposite: false, networks: [guests] } },
 * 		},
 * 		destination: {
 * 			zone: INTERNAL,
 * 			trafficFilter: {
 * 				type: "IP_ADDRESS",
 * 				ipAddressFilter: { type: "TRAFFIC_MATCHING_LIST", matchOpposite: false, trafficMatchingList: printers },
 * 				portFilter: { type: "PORTS", matchOpposite: false, items: [{ type: "PORT_NUMBER", value: 631 }] },
 * 			},
 * 		},
 * 		ipProtocolScope: {
 * 			ipVersion: "IPV4_AND_IPV6",
 * 			protocolFilter: { type: "PRESET", preset: { name: "TCP_UDP" } },
 * 		},
 * 		loggingEnabled: false,
 * 	});
 * });
 * ```
 *
 * :::caution
 * Network filters only work on gateway networks (`management: "GATEWAY"`),
 * in the source and the destination alike: the gateway never sees an
 * unmanaged network's traffic. The console rejects one with a bare
 * "Unexpected error".
 * :::
 *
 * :::caution
 * Optional criteria you leave out are removed, like every optional prop.
 * :::
 *
 * Some IDs are still raw: VPN servers, site-to-site tunnels and DPI
 * applications in filters.
 *
 * ### Changing zones
 *
 * Changing `source` or `destination` updates the policy in place, and moves
 * it to the end of the new zone pair. List it in that pair's
 * `FirewallPolicyOrdering`.
 *
 * ### Looking up a policy
 *
 * `FirewallPolicy.lookup({ name, source?, destination? })` finds a policy the
 * stack uses but doesn't manage. Give the zones when the name isn't unique.
 *
 * :::caution
 * Names aren't unique, even within a zone pair, so adoption and lookups
 * refuse several matches.
 * :::
 *
 * @resource
 */
export const FirewallPolicy = Resource<FirewallPolicy>("UnifiNetwork.FirewallPolicy")({
	/**
	 * A user-defined policy by name, optionally narrowed to a zone pair. Dies
	 * with a user-facing `LookupNotFound` or `LookupAmbiguous`: stack bodies
	 * can't fail with typed errors.
	 */
	lookup: Effect.fn("UnifiNetwork.FirewallPolicy.lookup")(function* (query: {
		readonly name: string;
		readonly source?: FirewallZoneReference;
		readonly destination?: FirewallZoneReference;
		readonly site?: string;
	}) {
		const site = yield* resolveSite(query.site);
		const policies = yield* findByName(site, query.name, query.source, query.destination);
		const [policy] = policies;
		const described = describeQuery({ name: query.name });
		if (policy === undefined) {
			return yield* new LookupNotFound({ resource: "firewall policy", query: described, site });
		}
		if (policies.length > 1) {
			return yield* new LookupAmbiguous({
				resource: "firewall policy",
				query: described,
				site,
				count: policies.length,
			});
		}
		return toAttributes(site.id, policy);
	}, Effect.orDie),
});

export const FirewallPolicyProvider = () =>
	Provider.effect(
		FirewallPolicy,
		Effect.gen(function* () {
			const run = yield* captureServices;

			return FirewallPolicy.Provider.of({
				list: () =>
					run(
						Effect.gen(function* () {
							const site = yield* resolveSite();
							const policies = yield* listFirewallPolicies(site.id);
							return policies.filter(isUserDefined).map((policy) => toAttributes(site.id, policy));
						}),
					),

				read: ({ olds, output, previous }) =>
					run(
						Effect.gen(function* () {
							if (output !== undefined) {
								const policy = yield* getPolicy(output.siteId, output.firewallPolicyId);
								return policy === undefined || !isUserDefined(policy)
									? undefined
									: toAttributes(output.siteId, policy);
							}
							const site = yield* resolveSite(olds.site);
							const matching = yield* findByName(
								site,
								olds.name,
								olds.source.zone,
								olds.destination.zone,
							);
							const [policy] = matching;
							return policy === undefined || matching.length > 1
								? undefined
								: unownedUnlessPrevious(
										toAttributes(site.id, policy),
										previous?.firewallPolicyId === policy.id,
									);
						}),
					),

				diff: ({ news, output }) =>
					run(
						Effect.gen(function* () {
							const siteProp = plannedString(news, "site");
							if (output === undefined || siteProp === UNKNOWN) return undefined;
							const site = yield* resolveSite(siteProp);
							if (site.id !== output.siteId) return { action: "replace" } satisfies Diff;
							return undefined;
						}),
					),

				reconcile: ({ news, output }) =>
					run(
						Effect.gen(function* () {
							const site = yield* resolveSite(news.site);
							const body = yield* toBody(news, site);
							const observed =
								output !== undefined && output.siteId === site.id
									? yield* getPolicy(site.id, output.firewallPolicyId)
									: undefined;
							const write = ReadCache.invalidating(policiesKey, site.id);
							if (observed === undefined) {
								const created = yield* withConnection(
									Sdk.createFirewallPolicy({ siteId: site.id, ...body }),
								).pipe(write);
								return toAttributes(site.id, created);
							}
							// Every list in a policy is a set (ports, addresses, networks, states), and the console reorders them.
							if (isCurrent(sortArrays(body), sortArrays(omitKeys(observed, READ_ONLY)))) {
								return toAttributes(site.id, observed);
							}
							// A full PUT of the body: optional fields it leaves out are removed.
							const updated = yield* withConnection(
								Sdk.updateFirewallPolicy({
									...body,
									siteId: site.id,
									firewallPolicyId: observed.id,
								}),
							).pipe(write);
							return toAttributes(site.id, updated);
						}),
					),

				delete: ({ output }) =>
					run(
						withConnection(
							Sdk.deleteFirewallPolicy({
								siteId: output.siteId,
								firewallPolicyId: output.firewallPolicyId,
							}),
						).pipe(
							Effect.asVoid,
							Effect.catchTag("NotFound", () => Effect.void),
							ReadCache.invalidating(policiesKey, output.siteId),
						),
					),
			});
		}),
	);
