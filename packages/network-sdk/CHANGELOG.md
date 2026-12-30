# @alchemy-unifi/network-sdk

## 0.2.0

### Minor Changes

- Requires effect 4.2 and @distilled.cloud/core 1.0.0-rc.25. Breaking: sensitive inputs (Wi-Fi passphrases) take only `Redacted<string>`, not a plain string. An undeclared 5xx response is now `InternalServerError` (retried); `UnknownUnifiNetworkError` covers the other unmatched responses and carries their `status`.

### Patch Changes

- Type every protocol name in a firewall policy's `NAMED_PROTOCOL` filter (`TCP`, `UDP`, …). The IPv4-only and IPv6-only scopes accepted only one name (`XTP`, `VRRP`), and the IPv4-and-IPv6 scope suggested only `VRRP`.

## 0.1.1

### Patch Changes

- The README links to the new docs site.

## 0.1.0

### Minor Changes

- First release: the UniFi Network provider (zones, networks, Wi-Fi, firewall policies and ordering, traffic-matching lists, DNS policies, lookups) and `UnifiNetwork.state()`, plus its Effect SDK.
