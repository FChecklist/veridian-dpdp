-- Project: DPDP (P07)  Change ID: CHG-DPDP-20261224-001. "Old" rows written BEFORE 0787: an open and a finished own-data request
-- (30 days), an open grievance ticket (90 days), a closed one and an open sales ticket. 0787_reply_14_days.test.sql reads them.
insert into dpdp.identity (id, primary_email) values ('id_r14', 'r14@example.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_r14', 'id_r14', 'r14@example.test', true);
insert into dpdp.person_request (id, identity_id, kind, received_at, due_at, state) values
  ('pr_r14_open', 'id_r14', 'access', '2026-01-01+00', '2026-01-31+00', 'open'),
  ('pr_r14_done', 'id_r14', 'access', '2026-01-01+00', '2026-01-31+00', 'done');
insert into dpdp.mail_inbound (id, ticket_no, class, from_addr, received_at, due_at, status) values
  ('mi_r14_open', 'G-R14-1', 'grievance', 'r14@example.test', '2026-01-01+00', '2026-04-01+00', 'open'),
  ('mi_r14_closed', 'G-R14-2', 'grievance', 'r14@example.test', '2026-01-01+00', '2026-04-01+00', 'closed'),
  ('mi_r14_sales', 'S-R14-3', 'sales', 'r14@example.test', '2026-01-01+00', '2026-04-01+00', 'open');
