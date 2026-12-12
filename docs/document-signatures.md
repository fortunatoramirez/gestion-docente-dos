# Document signatures

Run `npm ci --omit=optional`, back up the production database, then run
`npm run db:migrate-signatures` from the configured application directory before
restarting the existing application service. The academic migration must already
be installed. The signature migration is additive and repeatable.

Signing is available through **Firmas del documento** in each submitted activity
report or grade sheet. Options are drawing, uploading a PNG/JPG signature (5 MB),
or uploading the complete externally signed PDF (existing PDF upload limit).
Grade sheets can also be declared already signed during their initial upload.

These are visual signatures and user attestations, not certificate-based digital
signatures or verification of externally supplied signatures. Each signer must
confirm their own signature from their authenticated account. Only the assignment
owner signs grade sheets. For activities, the professor signs first, followed by
the currently designated department head matching the submitted report snapshot.
Administration can inspect files but cannot sign as another person.

Every signature is an immutable record linked to an exact document version and
the previous signed copy, with signer, role, method, timestamp, source/result
SHA-256 and visual placement. Signed copies are stored beside their originals
on the configured storage provider. Uploaded signed PDFs are never rewritten.
PDFs containing certificate signature fields cannot receive visual overlays.
Original PDFs and each signed step remain individually downloadable. New report
corrections and replacement grade sheets start with no inherited signatures.

Only current, latest, submitted documents can be signed. Semester, ownership,
head designation, source hash and prior signature are rechecked when committing.
CSRF tokens, idempotent request tokens, database advisory locks, transactional
inserts and stale-version checks protect the workflow. Raw signature images are
not retained as reusable signature assets. Temporary uploads are cleaned up.

New activity evidence and report filenames include activity code and name,
employee number, semester and sequence/version; grade sheets include subject,
group and semester. Internal unique suffixes avoid overwrites. Existing uploaded
filenames and historical progress values are not rewritten. New report saves
accept only progress values 10, 20, ..., 100.

Verification: `npm test`, `npm run test:academic`, `npm run test:signatures`,
`npm run test:assignment-semesters`, `npm run test:department`. The academic
suite supports `ACADEMIC_TEST_SQL=1 ACTIVITY_PDF_REAL=1` against its disposable
randomly named test database, never the production database.
