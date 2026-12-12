# SentinelOS Relay

Lets SentinelOS agents reach your console from any network: home, a hotel, 4G or a customer's office. Nothing to install on the PCs, no VPN and no router changes.

It runs on Cloudflare's free plan. On Windows, double-click `deploy-relay.cmd` and follow [docs/RELAY.md](../docs/RELAY.md).

The relay only passes encrypted bytes. PCs still check the console's own certificate inside it, so the relay can't read, change or fake anything, and it stores nothing.
