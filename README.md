# Twitch Drops Notifier

A Discord bot that checks configured Twitch game categories for live streams carrying Drops-related tags. It posts a daily summary at 8:00 AM Philippines time and supports a manual `!dropcheck` command.

## Requirements

- On Linux, Docker Engine and the Docker Compose plugin. Use the official instructions for [Ubuntu](https://docs.docker.com/engine/install/ubuntu/), [Debian](https://docs.docker.com/engine/install/debian/), [Fedora](https://docs.docker.com/engine/install/fedora/), or [RHEL](https://docs.docker.com/engine/install/rhel/).
- On Windows, Docker Desktop with the WSL 2 backend: [Install Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)
- A Twitch developer application with a Client ID and Client Secret: [Twitch Developer Console](https://dev.twitch.tv/console/apps)
- A Discord application and bot: [Discord Developer Portal](https://discord.com/developers/applications)

### Linux Docker Setup

Follow the Docker Engine installation guide for your Linux distribution above. Make sure to install the Docker Compose plugin as well; the official [Compose on Linux guide](https://docs.docker.com/compose/install/linux/) has distro-specific steps.

On a systemd-based Linux distribution, start Docker and enable it at boot:

```sh
sudo systemctl enable --now docker
```

Verify both Docker and Compose are available:

```sh
sudo docker --version
sudo docker compose version
```

If your account does not have permission to access Docker, prefix the Docker commands below with `sudo`. Membership in the `docker` group grants root-equivalent privileges; see Docker's [Linux post-installation guidance](https://docs.docker.com/engine/install/linux-postinstall/) before choosing that option.

## Discord Setup

1. Create a Discord application and add a bot user.
2. Under **Bot > Privileged Gateway Intents**, enable **Message Content Intent**. The `!dropcheck` command needs this intent.
3. Invite the bot to your server with the `bot` OAuth2 scope and these channel permissions: **View Channel**, **Send Messages**, and **Read Message History**.
4. In Discord, enable Developer Mode, then right-click the destination channel and copy its ID.

## Configure

Create `.env` from the project folder. On Linux:

```sh
cp .env.example .env
chmod 600 .env
nano .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set these values in `.env`:

```dotenv
TWITCH_CLIENT_ID=your_twitch_client_id
TWITCH_CLIENT_SECRET=your_twitch_client_secret
DISCORD_BOT_TOKEN=your_discord_bot_token
DISCORD_CHANNEL_ID=your_discord_channel_id
```

Replace each placeholder with its real value. Keep `.env` private; it is excluded from Git and Docker build context. Compose supplies it to the running container.

## Build and Run

From the project folder, build and start the bot:

```sh
docker compose up -d --build
```

Follow the bot logs:

```sh
docker compose logs -f drops-bot
```

In the configured Discord channel, send:

```text
!dropcheck
```

Manual checks share a 60-second cooldown. The scheduled scan runs daily at **8:00 AM Asia/Manila**. The bot does not scan immediately when it starts.

To stop the bot:

```sh
docker compose down
```

To rebuild after changing application files or dependencies:

```sh
docker compose up -d --build
```

You do not need to install Node.js or keep a local `node_modules` folder to run the Docker deployment. The image installs the locked production dependencies with `npm ci`.

## What the Scan Checks

The bot resolves each configured game to an exact Twitch category name, then calls Twitch Helix **Get Streams** with that category's `game_id`. It requests up to 100 streams per page and follows cursors for at most five pages, so it checks up to 500 results per game. Twitch sorts streams by viewer count; the bot can miss lower-viewer streams beyond that limit, and Twitch notes that streams may be duplicated or missed while paging.

For each returned stream, it checks the stream's `tags` for `Drop`/`Drops` and variants including `DropsEnabled`, `DropsActivados`, and `DropsActivés` (case-insensitive; spaces, hyphens, and underscores are accepted before the suffix). It sends a Discord embed with an exact count and explicit threshold status for each game, plus a total-stream summary. Three or more tagged streams meet the alert threshold.

This is a **tag-based estimate**, not confirmation that a Drops campaign is active or that a viewer is eligible for rewards. The report contains counts only; it does not list or record individual streams. The embed title links to Twitch's [Drops campaigns page](https://www.twitch.tv/drops/campaigns) for campaign eligibility.

## Troubleshooting

- **Missing environment variables:** check that `.env` exists beside `docker-compose.yml` and all four values are filled in.
- **Bot logs in but `!dropcheck` does nothing:** verify Message Content Intent is enabled in the Discord Developer Portal and that the command is sent in the configured channel.
- **Bot cannot post:** verify the channel ID and the bot's View Channel, Send Messages, and Read Message History permissions.
- **A game is not found:** the configured name must match Twitch's category name exactly. Current configured categories were checked against Twitch on November 3, 2026.
- **Check Compose configuration:** run `docker compose config` from the project folder.
