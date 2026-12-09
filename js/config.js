// server: true  the published site: real sign-in and data on this site's server (PHP + MySQL behind /api).
//               scripts/deploy-shared.py publishes this file with server: true.
// server: false local development and automated tests only (pick a role, sample data); never published.
export const AUTH = { server: false };
