// Compares the app's main data requests before and after db_performance.sql, on this
// computer, with made-up data. It never contacts the live Supabase project.
// See README.md in this folder for how to run it.
import EmbeddedPostgres from 'embedded-postgres';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const REPO = process.env.REPO, POSTGREST = process.env.POSTGREST;
const USERS = 300, REPEATS = 60;
const POSTS_PER_USER = Number(process.env.POSTS_PER_USER ?? 10);
const LOGS_PER_USER = Number(process.env.LOGS_PER_USER ?? 100);
const BASE_PORT = Number(process.env.PORT ?? 57100);
const SECRET = crypto.randomBytes(32).toString('hex');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capable-benchmark-'));
const pg = new EmbeddedPostgres({
  databaseDir: path.join(dir, 'data'), user: 'postgres', password: 'local', port: BASE_PORT,
  persistent: false, onLog() {}, onError() {},
});
const userId = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const tokens = Array.from({ length: USERS }, (_, i) => {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'authenticated', sub: userId(i + 1), exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
});

const schema = `
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    'select (nullif(current_setting(''request.jwt.claims'', true), '''')::json->>''sub'')::uuid';
  CREATE FUNCTION uuid_generate_v4() RETURNS uuid LANGUAGE sql AS 'select gen_random_uuid()';
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  CREATE TABLE profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), name text NOT NULL, avatar_url text);
  CREATE TABLE activities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, category text);
  CREATE TABLE activity_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES profiles(id),
    activity_id uuid REFERENCES activities(id), date timestamptz, duration int, distance numeric, notes text);
  CREATE TABLE friendships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user1_id uuid REFERENCES profiles(id),
    user2_id uuid REFERENCES profiles(id), created_at timestamptz DEFAULT now());
  CREATE TABLE friend_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid REFERENCES profiles(id),
    receiver_id uuid REFERENCES profiles(id), status text);
  CREATE TABLE community_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, date timestamptz, max_participants int);
  ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
  CREATE POLICY own ON activity_logs FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));`;
const seed = `
  SELECT setseed(0.42);
  INSERT INTO auth.users SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid FROM generate_series(1, ${USERS}) n;
  INSERT INTO profiles SELECT id, 'Person ' || right(id::text, 3), 'https://example.com/' || id || '.jpg' FROM auth.users;
  INSERT INTO activities (name, category) SELECT 'Activity ' || n, 'walking' FROM generate_series(1, 50) n;
  CREATE TEMP TABLE u AS SELECT id, row_number() OVER () n FROM profiles;
  CREATE TEMP TABLE a AS SELECT id, row_number() OVER () n FROM activities;
  INSERT INTO posts (user_id, content, activity_id, created_at)
    SELECT u.id, repeat('Went out and had a great time today. ', 3), a.id, now() - random() * interval '180 days'
    FROM u CROSS JOIN generate_series(1, ${POSTS_PER_USER}) g JOIN a ON a.n = 1 + (u.n * 7 + g) % 50;
  CREATE TEMP TABLE p AS SELECT id, row_number() OVER () n FROM posts;
  INSERT INTO comments (post_id, user_id, content, created_at)
    SELECT p.id, u.id, 'Nice work!', now() - random() * interval '90 days'
    FROM p CROSS JOIN generate_series(1, 5) g JOIN u ON u.n = 1 + (p.n * 13 + g * 31) % ${USERS};
  INSERT INTO post_likes (post_id, user_id)
    SELECT p.id, u.id FROM p CROSS JOIN generate_series(1, 8) g JOIN u ON u.n = 1 + (p.n * 11 + g * 17) % ${USERS};
  INSERT INTO post_participants (post_id, user_id) SELECT p.id, u.id FROM p JOIN u ON u.n = 1 + (p.n * 19) % ${USERS};
  INSERT INTO activity_logs (user_id, activity_id, date, duration, distance)
    SELECT u.id, a.id, now() - random() * interval '365 days', 10 + (random() * 80)::int, round((random() * 6)::numeric, 2)
    FROM u CROSS JOIN generate_series(1, ${LOGS_PER_USER}) g JOIN a ON a.n = 1 + (u.n + g) % 50;
  INSERT INTO friendships (user1_id, user2_id)
    SELECT x.id, y.id FROM u x CROSS JOIN generate_series(1, 8) g JOIN u y ON y.n = 1 + (x.n + g * 23) % ${USERS};`;

const feed = user => `posts?select=*,user:user_id(id,name,pfpUrl:avatar_url),activity:activity_id(name,category),participants:post_participants(user:user_id(id,name)),my_likes:post_likes(user_id)&my_likes.user_id=eq.${userId(user)}&order=created_at.desc`;
const friends = user => `friendships?select=user2:user2_id(id,name,avatar_url),user1:user1_id(id,name,avatar_url)&or=(user1_id.eq.${userId(user)},user2_id.eq.${userId(user)})`;
const history = user => `activity_logs?select=*,activity:activity_id(name,category)&user_id=eq.${userId(user)}&order=date.desc&limit=10`;
const comments = post => `comments?select=*,user:user_id(id,name,pfpUrl:avatar_url)&post_id=eq.${post}&order=created_at.asc`;
const postIds = [];
const requests = {
  'Open the feed': { before: feed, after: user => `${feed(user)}&limit=20` },
  'Activity totals': {
    before: user => `activity_logs?select=duration,distance&user_id=eq.${userId(user)}`, countRows: true,
    after: () => 'rpc/get_activity_stats',
  },
  'Open comments': { before: user => comments(postIds[user]), after: user => comments(postIds[user]) },
  'Activity history': { before: history, after: history },
  'Friends list': { before: friends, after: friends },
};

const ports = { before: BASE_PORT + 1, after: BASE_PORT + 2 };
const servers = [];
const call = async (version, name, user) => {
  const request = requests[name];
  const start = performance.now();
  const response = await fetch(`http://127.0.0.1:${ports[version]}/${request[version](user)}`, {
    headers: {
      Authorization: `Bearer ${tokens[user - 1]}`,
      ...(version === 'before' && request.countRows && { Prefer: 'count=exact' }),
    },
  });
  const text = await response.text();
  const data = JSON.parse(text);
  if (!response.ok) throw new Error(`${name}: ${text}`);
  return { ms: performance.now() - start, bytes: text.length, data };
};
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))];

try {
  await pg.initialise();
  await pg.start();
  const admin = pg.getPgClient();
  await admin.connect();
  await admin.query("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE authenticator LOGIN PASSWORD 'local' NOINHERIT; GRANT anon, authenticated TO authenticator");
  const script = name => fs.readFileSync(path.join(REPO, name), 'utf8');

  await admin.query('CREATE DATABASE before');
  const before = pg.getPgClient('before');
  await before.connect();
  await before.query(schema);
  await before.query(script('db_setup.sql'));
  await before.query(script('db_events.sql'));
  await before.query(seed);
  postIds.push(...(await before.query('SELECT id FROM posts ORDER BY id LIMIT 300')).rows.map(row => row.id));
  postIds.push(postIds[0]);
  await before.end();
  await admin.query('CREATE DATABASE after TEMPLATE before');
  const after = pg.getPgClient('after');
  await after.connect();
  await after.query(script('db_performance.sql'));
  await after.query(script('db_performance.sql')); // also checks it's safe to re-run
  await after.query('VACUUM ANALYZE');
  await after.end();
  const again = pg.getPgClient('before');
  await again.connect();
  await again.query('VACUUM ANALYZE');
  await again.end();
  await admin.end();

  for (const version of ['before', 'after']) {
    servers.push(spawn(POSTGREST, [], { stdio: 'ignore', env: {
      ...process.env, PGRST_DB_URI: `postgres://authenticator:local@127.0.0.1:${BASE_PORT}/${version}`,
      PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: SECRET,
      PGRST_SERVER_PORT: String(ports[version]), PGRST_DB_MAX_ROWS: '1000', // Supabase's default limit
    } }));
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      ready = await call(version, 'Friends list', 1).then(() => true, () => false);
      if (!ready) await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error(`The ${version} server did not start`);
  }

  // Both versions must give the same answers
  for (let user = 1; user <= 20; user++) {
    const old = (await call('before', 'Activity totals', user)).data;
    const [now] = (await call('after', 'Activity totals', user)).data;
    const sum = key => old.reduce((total, log) => total + log[key], 0);
    if (old.length !== now.sessions || sum('duration') !== now.total_duration || sum('distance').toFixed(2) !== now.total_distance.toFixed(2)) throw new Error('Totals differ');
    const all = (await call('before', 'Open the feed', user)).data, page = (await call('after', 'Open the feed', user)).data;
    if (JSON.stringify(all.slice(0, 20)) !== JSON.stringify(page)) throw new Error('Feeds differ');
  }
  console.log(`Same results before and after. ${USERS} users, ${USERS * POSTS_PER_USER} posts, ${USERS * LOGS_PER_USER} activity logs.`);

  console.log('\nOne request at a time (median ms, average KB)');
  for (const name of Object.keys(requests)) {
    const results = { before: [], after: [] };
    for (let i = 0; i < REPEATS + 5; i++) {
      for (const version of i % 2 ? ['before', 'after'] : ['after', 'before']) {
        const result = await call(version, name, 1 + (i * 37) % USERS);
        if (i >= 5) results[version].push(result); // the first few only warm things up
      }
    }
    const ms = version => percentile(results[version].map(r => r.ms), 0.5);
    const kb = version => results[version].reduce((sum, r) => sum + r.bytes, 0) / REPEATS / 1024;
    console.log(`${name.padEnd(18)} ${ms('before').toFixed(1).padStart(7)} -> ${ms('after').toFixed(1).padStart(6)} ms  (${(100 * (1 - ms('after') / ms('before'))).toFixed(0)}% less time)  ${kb('before').toFixed(1)} -> ${kb('after').toFixed(1)} KB`);
  }

  console.log(`\n${USERS} people at once, each making 5 requests about 2 seconds apart`);
  for (const version of ['before', 'after']) {
    const times = [];
    let errors = 0;
    await Promise.all(tokens.map(async (_, index) => {
      await new Promise(resolve => setTimeout(resolve, Math.random() * 2000));
      for (const name of Object.keys(requests)) {
        await call(version, name, index + 1).then(r => times.push(r.ms), () => { errors++; });
        await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));
      }
    }));
    console.log(`${version.padEnd(6)} median ${percentile(times, 0.5).toFixed(0)} ms, 95% within ${percentile(times, 0.95).toFixed(0)} ms, ${errors} errors out of ${USERS * 5}`);
  }
} finally {
  servers.forEach(server => server.kill());
  await pg.stop().catch(() => {});
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
