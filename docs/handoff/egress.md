# Production egress decision

The evaluator performs literal URL checks and a Cloudflare DNS-over-HTTPS guard before fetching evidence. That guard fails closed for loopback, private, link-local, metadata, and unresolved answers.

The remaining limitation is structural: a Worker cannot guarantee that a later hostname fetch is pinned to the exact IP returned by an earlier DNS check. For the private beta, choose one of these decisions explicitly:

1. Recommended: allow only deterministic checks and disable hosted arbitrary evidence fetching until a reviewed egress proxy can resolve, authorize, and fetch the URL in one controlled boundary.
2. Conditional: enable public evidence fetching only after a Cloudflare/network review confirms an egress design with DNS-rebinding resistance, outbound logging, response limits, and an emergency kill switch.

Do not describe the current DNS guard as full SSRF prevention. The literal checks and guard are useful defense-in-depth; the egress decision is still a release gate.
