# Full-Stack Web Development (sample syllabus)

This is a made-up syllabus for the CourseQuest demo, written by the CourseQuest team. The course, its staff and its schedule do not exist.

## Course goals

By the end of the term, students build and maintain a small web application with a React frontend, a Python API and a SQL database, in a codebase they share with others. The course puts weight on the work of a first software job: reading code someone else wrote, testing it, finding bugs from evidence, and explaining design choices in review.

## Week 2: REST API design

An API is a contract. Each resource has a noun URL, such as `/listings/42`. The HTTP method says what happens: GET reads, POST creates, PUT or PATCH changes, and DELETE removes. Status codes tell the client what happened without reading the body:

- `201 Created` for a new resource;
- `204 No Content` when there is nothing to return;
- `400` or `422` for bad input;
- `401` when the user is not signed in, and `403` when they may not do this;
- `404` when the resource does not exist;
- `409 Conflict` when the request clashes with the current state, for example saving something twice.

Keep responses in one shape across endpoints, so the frontend can rely on them.

## Week 4: React state and forms

State is the data a component remembers between renders. Keep it as close as possible to where it is used, and derive what you can instead of storing it twice. A form has three states worth showing: idle, sending, and done or failed. While a request runs, disable the button so it cannot be sent twice. When it fails, say so next to the form and keep what the user typed. Never show success before the server confirms it.

## Week 6: Testing

A test states one behavior in its name and checks it with one clear assertion. When you fix a bug, write the test first and watch it fail on the old code: that proves the test catches the bug. Then make it pass. Test the edges, not only the happy path: an empty result, the last partial page, a missing resource, and a user who may not see another user's data. Tests run in CI on every merge request, so a change that breaks them cannot be merged.

## Week 8: Debugging from logs

Start from evidence, not from guesses. Reproduce the report first, then read the logs around it: the request, its parameters, the status, and what came back. Compare a good request with a bad one. Write down what you expected and what the log shows. A single log line with the wrong ids often points straight at the cause. Before you close the ticket, explain the cause in words a support person can pass on.

## Week 9: SQL pagination and joins

Pagination splits a result into pages with `LIMIT` and `OFFSET`. Check whether your page numbers start at 0 or at 1, and make the offset agree: an off-by-one here skips or repeats a whole page. A query without `ORDER BY` has no defined order: the database may return the same rows in a different order each time, so pages can overlap or skip rows. Order by columns that give every row one fixed position, and break ties with a unique column. Cursor pagination, which continues after the last row seen, stays stable when rows are added, at the cost of a different API. A join combines rows from two tables on a key. Use an inner join when both sides must exist, and a left join when the right side may be missing.

## Week 11: Database indexes and caching

An index lets the database find rows without reading the whole table. A B-tree index helps equality, ranges and prefix searches such as `LIKE 'calc%'`, but not a search with a leading wildcard such as `LIKE '%calc%'`. Use `EXPLAIN` to see whether a query uses an index or scans every row. A full-text index is one option for text search: it searches whole words, so it matches differently from `LIKE`. Every index makes writes a little slower. A cache keeps recent answers in memory. It helps when a few queries are most of the traffic, but its results can be stale, it must be invalidated when data changes, and the application must still work when the cache is down. Measure before and after any change, with the same load, and compare the 95th percentile latency, not only the average.

## Assessment

Three missions in a shared codebase, each reviewed against a rubric, and a final design review. Students can flag any score they disagree with, and the instructor decides.
