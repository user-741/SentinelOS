# Reach PCs on any network (SentinelOS Relay)

By default PCs reach SentinelOS over your network, or over a VPN. With a relay they reach it from anywhere: a laptop taken on a business trip, someone working from home, a customer site. It also works when the computer running SentinelOS moves, for example your own laptop at a cafe.

## How it works

Your console and your PCs both connect out to the relay, so there are no ports to open and it works behind hotel Wi-Fi, 4G and home routers. Each PC first tries the console directly. If it can't reach it, it uses the relay, and it checks every 5 minutes whether it's back on a network where the console answers directly.

Inside the relay, the PC runs the same TLS connection it uses on your network, pinned to your console's certificate. So:

- the relay only ever carries encrypted bytes. It can't read or change check-ins, commands, results or the remote control screen;
- someone who controlled the relay couldn't pretend to be your console. PCs refuse any certificate except your console's;
- agents still only run code signed with the SentinelOS release key;
- the relay stores nothing. Only your console can use its relay address, because the address comes from your console's key and the console proves it has that key each time it connects;
- only the agent endpoints are reachable through it. Sign-in and the console's pages never are.

Both remote control and Windows Remote Desktop work through the relay. Remote Desktop goes through SentinelOS on your network as well, so the PC never needs Remote Desktop opened to the network.

Many remote access tools were breached through the vendor's own cloud servers. With SentinelOS there is no vendor server: the relay is yours, and even it can't see anything.

## Set it up (about 5 minutes, free)

You need a free Cloudflare account (no card) and Node.js on the computer you set it up from.

1. Get the `relay` folder from the SentinelOS source (on GitHub: **Code > Download ZIP**, then unzip), and double-click `deploy-relay.cmd` in it.
2. A browser opens. Sign in to Cloudflare or create a free account, then click **Allow**.
3. The first time, Cloudflare asks you to choose a `workers.dev` subdomain. Any name works.
4. When it finishes, it shows an address like `https://sentinelos-relay.yourname.workers.dev`.
5. In SentinelOS, go to **Settings > Device connections**, paste the address into **Relay address** and click **Save**. The status changes to **Connected** within a few seconds.

PCs learn the relay at their next check-in, so set it up while they are still on your network.

## Speed

A PC that's away is about as quick as one in the office. Commands start within a second or two, because PCs keep a connection open to SentinelOS between check-ins. The relay adds the time to Cloudflare's nearest data centre and back, usually a few hundredths of a second in a city like Melbourne, which you won't notice for commands and barely notice in remote control or Remote Desktop. The real limit is the PC's own connection: on slow cafe Wi-Fi, remote control shows fewer updates a second, the same as it would with any remote tool.

## Limits

Cloudflare's free plan allows 100,000 requests a day. A PC that is away uses about 3,000 a day, and PCs on your network don't use the relay at all, so around 30 PCs can be away at the same time. If the limit is reached, PCs that are away wait until the next day (it resets at 10 or 11 am in Melbourne). Nothing is ever charged on the free plan.

Remote control through the relay works the same as on your network. It uses more requests: a busy hour of remote control can use 5,000 to 10,000.

Windows PCs use the relay. Mac and Linux PCs don't yet, and still need your network or a VPN when they're away.

New PCs still need to be added on your network or VPN the first time.

## Turning it off

Click **Turn off** next to the relay address. PCs stop using it at their next check-in. To remove the relay itself, delete the `sentinelos-relay` Worker in the Cloudflare dashboard.
