# @alchemy-unifi/network

## 0.2.0

### Minor Changes

- Requires alchemy 2.0.0-beta.88 and effect 4.2. Replacing a resource whose replacement keeps its name or VLAN (a network whose management changes, a Wi-Fi broadcast whose type changes) works again under beta.88's replacement checks, instead of failing as owned by someone else.

### Patch Changes

- `FirewallPolicy` accepts any named protocol, such as `TCP`, with an IPv4-only or IPv6-only `ipProtocolScope`; it used to typecheck only with `IPV4_AND_IPV6`.

- Updated dependencies:
  - @alchemy-unifi/network-sdk@0.2.0

## 0.1.1

### Patch Changes

- The docs moved to https://alchemy-unifi.hamishwhc.com, with a tutorial and a reference generated from the resources' doc comments, which now hold every resource's gotchas and more examples.

- Link to a real-world example config from the README.

- Updated dependencies:
  - @alchemy-unifi/network-sdk@0.1.1

## 0.1.0

### Minor Changes

- First release: the UniFi Network provider (zones, networks, Wi-Fi, firewall policies and ordering, traffic-matching lists, DNS policies, lookups) and `UnifiNetwork.state()`, plus its Effect SDK.

### Patch Changes

- Updated dependencies:
    - @alchemy-unifi/network-sdk@0.1.0
