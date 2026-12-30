# Hosted data service

The web client posts to /api/campus on a Cloudflare Worker hosted through ChatGPT Sites with a D1 database. This directory contains the application handler, standalone Worker entry point and schema. To self-host, provision an empty D1 database, apply schema.sql once, bind it as DB, configure the allowed client origin in api.js and update the endpoint in web/app.js. Keep HTTPS enabled.

Records are isolated by app and random workspace key. A shared ID grants access to a specific invitation, not the organizer's private key or guest list. The data service stores a digest of the key. Registration writes use optimistic concurrency. These portfolio demos have no identity verification, abuse controls or recovery desk. Use fictitious data. Clear records before discarding a workspace.
