---
"@alchemy-unifi/network-sdk": minor
---

Requires effect 4.2 and @distilled.cloud/core 1.0.0-rc.25. Breaking: sensitive inputs (Wi-Fi passphrases) take only `Redacted<string>`, not a plain string. An undeclared 5xx response is now `InternalServerError` (retried); `UnknownUnifiNetworkError` covers the other unmatched responses and carries their `status`.
