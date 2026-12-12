# Known issues (DPDP product)

Must-fix items that block mounting the console sign-in route. Recorded 12 Dec 2026 (coordinator order). None is live: the route is not mounted and the flag is off.

1. **A failed link send is silent (must fix before mounting).** If the mail send fails after the link row is inserted and the request slot is claimed, nothing is logged and no audit line is written, but the person is told a link was sent. Fix: the service catches a send failure, writes an audit line (kind `signin_link_failed`, hashed actor, no token), and logs the failure.
2. **The send is not awaited (must fix before mounting).** The route starts the send after answering, so a serverless host may stop it when the response ends. Fix: keep the send alive with the host's `waitUntil` (or equivalent) before the response is sent.
3. **Failure history is kept for a fixed retention window (design note).** The store keeps failures for `failureRetentionMs` (set when the adapter is created). The lock is computed from that history, so the window must be at least as long as a lock can last (15 minutes) plus the burst window. Owner to confirm the value before mounting.
