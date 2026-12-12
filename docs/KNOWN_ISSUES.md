# Known issues (DPDP product)

Must-fix items that block mounting the console sign-in route. Recorded 12 Dec 2026 (coordinator order). None is live: the route is not mounted and the flag is off.

1. **A failed link send is silent (must fix before mounting).** If the mail send fails after the link row is inserted and the request slot is claimed, nothing is logged and no audit line is written, but the person is told a link was sent. Fix: the service catches a send failure, writes an audit line (kind `signin_link_failed`, hashed actor, no token), and logs the failure.
2. **The send is not awaited (must fix before mounting).** The route starts the send after answering, so a serverless host may stop it when the response ends. Fix: keep the send alive with the host's `waitUntil` (or equivalent) before the response is sent.
3. **Failure history is never pruned yet (owner decision).** The store keeps every failure per address. The lock note (console-auth.ts) forbids pruning by age, so pruning must keep every failure since the last lock ended. Growth is unbounded until the owner decides how to prune safely.
4. **The store needs the right database role (owner step).** Row level security is on and not forced. The store must connect as the table owner or a BYPASSRLS role. Any other role reads zero rows and cannot lock or consume (see the migration header).
5. **The rate-limit transaction depends on the client (requirement).** The injected SqlClient must run each transaction on one dedicated connection with no autocommit (see the SqlClient doc comment in console-signin-store.ts).
