# M3 reviewer guide (for Rosa's prompt; never shown to the student)

## Facts in the files

- `dashboards/search-latency.txt`: p95 went from 610 ms (21,400 listings) to 1,800 ms
  (50,300 listings). Target is p95 under 500 ms. At the start of term, the top 8 queries are 61%
  of searches.
- `db/schema.sql`: no index on `listings.title`; the only index is on `seller_id`.
- `backend/routes/search.py`: `WHERE title LIKE '%q%'`, a leading wildcard, so a normal B-tree
  index on `title` cannot be used. MySQL scans every row, and the time grows with the table.

## What a strong design covers

- **Cause first:** the full table scan from the leading-wildcard `LIKE`, ideally checked with
  `EXPLAIN`.
- **Options**, each with its cost:
  - A full-text index (`FULLTEXT` + `MATCH ... AGAINST`). Fixes the cause. Changes matching
    (whole words, stop words, minimum word length), so results can differ from `LIKE`.
  - A cache of popular queries. Cheap for the start-of-term peak (top queries are 61%), but it
    does not fix the cause, results can be stale, and it adds a service that can fail.
  - A separate search service (for example OpenSearch). Most capable, most to run.
  - A B-tree index on `title`. Only helps prefix searches (`LIKE 'q%'`), so it is not enough on
    its own.
- **Order:** fix the cause (full-text index) first, and add a cache only if p95 is still above
  target.
- **Verification:** p95 before and after under the same synthetic load, and `EXPLAIN` showing the
  index is used.

## Follow-up questions (ask up to 3, one at a time, about what the student wrote)

Pick the ones that test the weakest part of the proposal:

1. If they propose a cache or a new service: "What does `EXPLAIN` say for the search query today?
   Why not just add an index?"
2. If they propose an index on `title`: "Will MySQL use that index for `LIKE '%calculus%'`?"
3. If they propose a cache: "What happens when a new listing is posted?" and "What if the cache
   is down?"
4. If they propose full-text search: "What changes for the user? Will every search that matches
   today still match?"
5. If they gave no numbers: "How do you know search is slow, and how slow?"
6. Always, if not covered yet: "How would you know your change worked?"

## Scoring notes

- The whole conversation is the submission. An answer given in a follow-up counts for every
  rubric item it meets.
- Evidence quotes must be the student's own words, from the proposal or their answers.
- Do not reward length. A short answer with the right reason beats a long one without it.
