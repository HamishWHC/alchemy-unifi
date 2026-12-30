---
"@alchemy-unifi/network": patch
---

`FirewallPolicy` accepts any named protocol, such as `TCP`, with an IPv4-only or IPv6-only `ipProtocolScope`; it used to typecheck only with `IPV4_AND_IPV6`.
