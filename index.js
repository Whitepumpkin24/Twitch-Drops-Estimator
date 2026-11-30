import 'dotenv/config';
import axios from 'axios';
import cron from 'node-cron';
import { Client, EmbedBuilder, Events, GatewayIntentBits } from 'discord.js';

// ---------- Config ----------
const GAMES = [
  'ARC Raiders',
  'Fishing Planet',
  'Rust',
  'Dead by Daylight',
  'Rainbow Six Siege',
  'League of Legends',
  'VALORANT',
];
const CRON_SCHEDULE = '0 8 * * *';
const TIMEZONE = 'Asia/Manila';
const MANUAL_COOLDOWN_MS = 60_000;
const MAX_PAGES = 5;                  // 100 streams/page, sorted by viewers
const MIN_STREAMS = 3;                // drops-tagged streams needed to count as "live"

const { TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID } = process.env;
if (!TWITCH_CLIENT_ID || !TWITCH_CLIENT_SECRET || !DISCORD_BOT_TOKEN || !DISCORD_CHANNEL_ID) {
  console.error('Missing TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, DISCORD_BOT_TOKEN or DISCORD_CHANNEL_ID');
  process.exit(1);
}

// ---------- Twitch auth + API ----------
let token = null, tokenExpiry = 0;
async function getToken(force = false) {
  if (!force && token && Date.now() < tokenExpiry) return token;
  const { data } = await axios.post('https://id.twitch.tv/oauth2/token', null, {
    params: { client_id: TWITCH_CLIENT_ID, client_secret: TWITCH_CLIENT_SECRET, grant_type: 'client_credentials' },
  });
  token = data.access_token;
  tokenExpiry = Date.now() + (data.expires_in - 300) * 1000;
  return token;
}

async function api(path, params, retried = false) {
  try {
    return await axios.get(`https://api.twitch.tv/helix/${path}`, {
      params,
      headers: { 'Client-Id': TWITCH_CLIENT_ID, Authorization: `Bearer ${await getToken()}` },
    });
  } catch (e) {
    if (e.response?.status === 401 && !retried) { await getToken(true); return api(path, params, true); }
    throw e;
  }
}

// ---------- Helpers ----------
async function resolveGame(name) {
  const { data } = await api('search/categories', { query: name, first: 10 });
  const list = data.data || [];
  const hit = list.find(g => g.name.toLowerCase() === name.toLowerCase());
  if (!hit) {
    console.warn(`No exact Twitch category match for: ${name}`);
    return null;
  }
  console.log(`Resolved "${name}" -> "${hit.name}" (id ${hit.id})`);
  return { id: hit.id, name: hit.name };
}

async function countDropStreams(gameId) {
  let cursor, total = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data } = await api('streams', { game_id: gameId, first: 100, after: cursor });
    total += data.data.filter(s => s.tags?.some(tag => /(?:\bdrops?\b|drops?[\s_-]*(?:enabled|activados|activés))/i.test(tag))).length;
    cursor = data.pagination?.cursor;
    if (!cursor) break;
  }
  return total;
}

// ---------- Discord ----------
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

async function getTargetChannel() {
  const channel = await client.channels.fetch(DISCORD_CHANNEL_ID);
  if (!channel?.isTextBased() || !('send' in channel)) {
    throw new Error('DISCORD_CHANNEL_ID must point to a text channel the bot can access');
  }
  return channel;
}

const games = {}; // name -> {id, name}

async function scanGames() {
  const results = [];
  for (const want of GAMES) {
    try {
      if (!games[want]) {
        games[want] = await resolveGame(want);
        if (!games[want]) {
          results.push({ name: want, error: 'Game category not found' });
          continue;
        }
      }
      const g = games[want];
      const count = await countDropStreams(g.id);
      results.push({ name: g.name, count });
      console.log(`${g.name}: ${count} Drops-tagged streams`);
    } catch (error) {
      console.error(`Failed to check ${want}:`, error.response?.status, error.message);
      results.push({ name: want, error: 'Twitch API check failed' });
    }
  }
  return results;
}

function formatReport(results, title) {
  const checked = results.filter(result => Number.isInteger(result.count));
  const taggedStreams = checked.reduce((total, result) => total + result.count, 0);
  const thresholdGames = checked.filter(result => result.count >= MIN_STREAMS).length;

  return new EmbedBuilder()
    .setColor(0xE0A64A)
    .setTitle(title)
    .setURL('https://www.twitch.tv/drops/campaigns')
    .setDescription(`${checked.length}/${results.length} games checked · ${thresholdGames} met the ${MIN_STREAMS}-stream threshold · ${taggedStreams} tagged streams`)
    .addFields(results.map(({ name, count, error }) => ({
      name,
      value: error
        ? `⚠️ ${error}`
        : `**${count}** tagged ${count === 1 ? 'stream' : 'streams'}\n${count >= MIN_STREAMS ? 'Threshold met' : 'Below alert threshold'}`,
      inline: true,
    })))
    .setFooter({ text: 'Stream tags are an estimate, not confirmation of campaign eligibility.' })
    .setTimestamp();
}

let scanInProgress = null;
let lastManualCheckAt = 0;
async function runScan() {
  if (!scanInProgress) {
    scanInProgress = scanGames().finally(() => { scanInProgress = null; });
  }
  return scanInProgress;
}

client.on(Events.MessageCreate, async message => {
  if (message.author.bot || message.channelId !== DISCORD_CHANNEL_ID) return;
  if (message.content.trim().toLowerCase() !== '!dropcheck') return;

  const now = Date.now();
  const cooldownRemaining = MANUAL_COOLDOWN_MS - (now - lastManualCheckAt);
  if (cooldownRemaining > 0) {
    await message.reply(`Please wait ${Math.ceil(cooldownRemaining / 1000)} seconds before running another check.`);
    return;
  }
  lastManualCheckAt = now;

  try {
    await message.reply('Checking the configured games...');
    const results = await runScan();
    await message.channel.send({ embeds: [formatReport(results, 'Manual Twitch Drops check')] });
  } catch (error) {
    console.error('Manual check failed:', error.message);
    await message.channel.send('The Drops check could not be completed. Check the bot logs.');
  }
});

client.once(Events.ClientReady, readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}`);
});

cron.schedule(CRON_SCHEDULE, async () => {
  try {
    const results = await runScan();
    const channel = await getTargetChannel();
    await channel.send({ embeds: [formatReport(results, 'Daily Twitch Drops check')] });
  } catch (error) {
    console.error('Daily check failed:', error.message);
  }
}, { timezone: TIMEZONE });

await client.login(DISCORD_BOT_TOKEN);
console.log(`Watching ${GAMES.length} games; daily scan at 08:00 ${TIMEZONE}. Use !dropcheck for a manual scan.`);