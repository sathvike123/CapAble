# Data retrieval benchmark

Measures the app's main data requests before and after `db_performance.sql` and the matching app changes.

## What changed

- **Feed:** loads 20 posts at a time instead of every post.
- **Activity totals:** added up in the database instead of downloading every log.
- **Indexes:** added for the feed, comments, activity history, friends and events.

## Results

Measured 2026-12-30 on an Apple M2 with PostgreSQL and PostgREST 14.18. Times are the median of 60 requests.

| Request | 300 posts, 6,000 logs | 3,000 posts, 30,000 logs |
|---|---|---|
| Open the feed | 10.0 → 3.6 ms (64% less) | 40.4 → 5.3 ms (87% less) |
| Activity totals | 2.0 → 1.4 ms (30% less) | 7.5 → 3.1 ms (59% less) |
| Activity history | 2.1 → 1.5 ms (25% less) | 4.7 → 2.4 ms (49% less) |
| Open comments | 1.8 → 1.7 ms (7% less) | 3.7 → 2.5 ms (33% less) |
| Friends list | 1.8 → 1.8 ms (no change) | 2.7 → 2.6 ms (no real change) |

Data sent for each feed load fell from 203 KB to 14 KB, and from 678 KB to 14 KB with the larger data set.

With 300 simulated people making requests at once, on the larger data set, 95% of requests finished within 61 ms, compared with 3,428 ms before. There were no errors in 1,500 requests, before or after.

## Limits

- This uses made-up data on one computer, not the live Supabase project, so it leaves out internet delay.
- The "before" database has only the indexes created by the scripts in this repo. The live one may already have had others.
- The simulated people test the data requests, not sign-in or live messages.

## Running it

It needs a [PostgREST](https://github.com/PostgREST/postgrest/releases) download. From an empty folder outside this repo:

```bash
npm init -y && npm install embedded-postgres
node node_modules/@embedded-postgres/*/scripts/hydrate-symlinks.js
cp /path/to/CapAble/benchmarks/run.mjs .
export REPO=/path/to/CapAble POSTGREST=/path/to/postgrest
export DYLD_FALLBACK_LIBRARY_PATH=$(echo $PWD/node_modules/@embedded-postgres/*/native/lib)
node run.mjs
POSTS_PER_USER=1 LOGS_PER_USER=20 node run.mjs
```
