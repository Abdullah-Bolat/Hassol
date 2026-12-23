-- Concurrent finalization fixtures and assertions.
-- Run only on the disposable local database after 0012_outgoing_invoice_lifecycle.sql.
-- Do not run against hosted Staging or Production.

-- Session setup is performed by the runner:
-- 1. Insert committed fixtures.
-- 2. Start two sessions that finalize two different drafts at the same time.
-- 3. Assert the generated numbers are unique.
-- 4. Start two sessions that finalize the same draft at the same time.
-- 5. Assert one success and one outgoing_draft_required.
