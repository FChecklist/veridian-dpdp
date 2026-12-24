# Reference copies of the DPDP "ICP" files, 0761 to 0763 (read-only)

Project P07 (DPDP). DPDP-100 step DPDP-008. Written 2026-12-23.

Why this folder exists: the test harness (`db/tests/run-chain.sh`) used to say that migrations 0761 to 0763 were "missing", so none of the ICP tables
(`dpdp.icp_item`, `dpdp.icp_run`, `dpdp.icp_evidence`, `dpdp.icp_erasure`) were built in the throwaway test database, and the history-chain check
(`dpdp.icp_chain_check`) could not run. These are exact file copies, so the harness can build them. Do NOT run them anywhere else from this repo.

## What was copied, and from where

- Source repository: FChecklist/compliance-tracker, branch `main`, commit `800fc7c11ffb9a4fdbe6bbfa76256d23e6539d4b` (read on 2026-12-23).
- Copy method: plain file copy. No edit, no header comment (a header would change the file and break the check below).
- The "blob" is the Git fingerprint of a file's bytes. If a copy has the same blob as the source file, the two files are byte for byte the same.

| File here | Source in compliance-tracker | Git blob (same in both) |
| --- | --- | --- |
| `0761_dpdp_icp_identify_classify.sql` | `drizzle/0761_dpdp_icp_identify_classify.sql` | `0dca37292600ce23b2bd5e001a8a01cd4c3493be` |
| `0762_dpdp_icp_prove.sql` | `drizzle/0762_dpdp_icp_prove.sql` | `f5911d5fb0a8afc0067f50d060bfe44ebfe4f195` |
| `0763_dpdp_icp_monday_block.sql` | `drizzle/0763_dpdp_icp_monday_block.sql` | `74bb70b2e2588e919cd3cef0ec7de49a733b3811` |
| `down/0761_dpdp_icp_identify_classify.down.sql` | `drizzle/down/0761_dpdp_icp_identify_classify.down.sql` | `90c4c4434d659f0973d0192ef8a39b4757a7e81e` |
| `down/0762_dpdp_icp_prove.down.sql` | `drizzle/down/0762_dpdp_icp_prove.down.sql` | `96d2ff8e436d1ee6466ec6ce7a3826cf625c65bf` |
| `down/0763_dpdp_icp_monday_block.down.sql` | `drizzle/down/0763_dpdp_icp_monday_block.down.sql` | `da619142b93ec81151487a8e30e34b14d932f37e` |
| `icp-block.ts` | `supabase/functions/dpdp-monday-email/icp-block.ts` | `e308b4b0b5e24e5378d85c8e8f48994791945bb5` |

`dpdp-app/src/lib/reference-copy-icp.test.ts` checks every blob in this table against the files in this folder, so a changed copy fails `bun test`.

## 0757 to 0760 do not exist

The plan for this step named "0757 to 0763". At compliance-tracker `main` (800fc7c) the `drizzle/` folder jumps from 0756 straight to 0761, and there
is no `down/` file for 0757 to 0760 either. There is nothing to copy for those four numbers. This is written up in the pull request as the reason
DPDP-008 is marked NOT MET.

## Rules

- Do not edit a file here. If compliance-tracker changes one of them, copy it again and change the blob in the table and in the test.
- The numbering and the live migration ledger still belong to compliance-tracker (see the README in `../reference-migrations-from-compliance-tracker/`).
