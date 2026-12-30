import { Unowned } from "alchemy/AdoptPolicy";

/**
 * What `read` reports for an object found by its identity (name, VLAN, …)
 * rather than its ID. During a replacement, Alchemy reads the identity the
 * replacement will claim and passes the generation being replaced as
 * `previous`. Finding that generation means the replacement doesn't exist
 * yet, so report nothing: reporting it as ours would make a create-first
 * replacement update the old object instead of creating a new one. Anything
 * else belongs to someone else, and taking it over needs adoption.
 */
export const unownedUnlessPrevious = <A extends object>(attributes: A, isPrevious: boolean) =>
	isPrevious ? undefined : Unowned(attributes);
