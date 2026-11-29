// On-time wake-up for the ORB paper bot.
//
// Why this exists: GitHub's own scheduler started running orb-bot's jobs 6-9 hours late
// (from 11/17/2026), so the morning and close-out runs landed after their windows and
// skipped themselves. Cloudflare's cron timers fire on time, so this Worker pokes the bot.
//
// How it works:
//   1. wrangler.toml has cron timers at 12:05/13:05 UTC (morning) and 18:35/19:35 UTC (close).
//      Two of each because New York is UTC-4 in summer and UTC-5 in winter.
//   2. wakeJob() turns the timer into New York time and keeps only the one that lands at
//      08:05 or 14:35 ET on a weekday. The other one is ignored.
//   3. It asks GitHub to start orb-bot's workflow with job=auto. The bot then runs its normal
//      time-window check, so a late GitHub run and this wake-up can never both trade.
//
// Needs the ORB_DISPATCH_TOKEN secret: a fine-grained GitHub token limited to the orb-bot
// repo with "Actions: Read and write" permission. Without it, this does nothing (and logs why).

const NY = 'America/New_York';

/** Returns 'morning', 'close' or null for a moment in time. Pure function, so it is easy to test. */
export function wakeJob(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: NY, weekday: 'short', hour: '2-digit', hour12: false })
      .formatToParts(date).map((p) => [p.type, p.value]),
  );
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return null;
  const hour = Number(parts.hour) % 24;
  if (hour === 8) return 'morning';
  if (hour === 14) return 'close';
  return null;
}

export async function wakeBot(env, date = new Date()) {
  const job = wakeJob(date);
  if (!job) return { skipped: 'not a wake-up time in New York' };
  if (!env.ORB_DISPATCH_TOKEN) {
    console.warn('ORB wake-up skipped: ORB_DISPATCH_TOKEN secret is not set.');
    return { skipped: 'no token' };
  }
  const repo = env.BOT_REPO || 'alyg7002-lang/orb-bot';
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/orb.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.ORB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jarvis-worker',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main', inputs: { job: 'auto' } }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error(`ORB wake-up failed (${job}): HTTP ${res.status} ${text.slice(0, 200)}`);
    throw new Error(`GitHub said ${res.status}`);
  }
  console.log(`ORB wake-up sent (${job}).`);
  return { sent: job };
}
