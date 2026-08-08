# Tianxia Wudi — Public Development Edition

This repository is a deliberately sanitized public edition of an Android/WebView
network-resource management application. It is intended for code review,
maintenance discussion, and reproducible development examples.

## What is included

- React/Next-compatible web UI and API route examples
- Cloudflare Worker and D1/Drizzle schema and migrations
- Android WebView and native bridge source code
- Tests and a blank environment-variable template

## What is intentionally excluded

- Production domains, live endpoints, credentials, resource inventories, and
  customer data
- Android signing keys, device-local configuration, native binary libraries,
  APKs, build outputs, screenshots, and test artifacts
- Deployment configuration for any production environment

All public URLs use `demo.example.invalid`. To run this project, supply your own
environment values, hosting configuration, and any native-core dependency in a
separate local setup. The native VPN-related sources are development examples;
they do not provide a live connection or bundled provider configuration.

## Local development

Requires Node.js 22.13+ and pnpm.

```bash
pnpm install
pnpm run typecheck
pnpm run lint
pnpm test
```

Copy `.env.example` to a local `.env` and populate only your own development
values. Never commit those values.

## Third-party notice

The source references libXray integration points but does not ship native binary
artifacts. See `android-app/THIRD_PARTY_LIBXRAY_LICENSE` for the bundled notice.
