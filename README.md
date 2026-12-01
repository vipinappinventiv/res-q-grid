# ResQGrid

Backend for the ResQGrid resource donation and recovery platform.

This repository currently contains a minimal NestJS application. Database, Redis, authentication, and Docker are not part of this step.

## Requirements

- Node.js 22 or newer
- npm

## Run

```bash
npm install
cp .env.example .env
npm run start:dev
```

Local settings live in `.env`. That file is not committed. `PORT` controls the listen port and defaults to `3000` when it is omitted. A value already present in the shell takes priority over `.env`.

```bash
curl http://localhost:3000/
```

Expected response:

```json
{
  "name": "ResQGrid",
  "message": "API is running"
}
```

Stop the server with `Ctrl+C` in the terminal where it is running.

## Checks

```bash
npm test
npm run test:e2e
npm run build
```
