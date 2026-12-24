-- Clears the rows that 0764_rollback_guard_fixture.sql made pending, after the
-- guard has been checked (full mode only, run-chain.sh). They become revoked, so
-- the real rollback that follows sees no pending row. Nothing is deleted.
update dpdp.membership
set state = 'revoked', revoked_at = (clock_timestamp() at time zone 'UTC')
where id in ('rb_guard_staff', 'rb_guard_owner') and state = 'pending';
