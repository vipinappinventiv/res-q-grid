# ResQGrid

Backend for the ResQGrid resource donation and recovery platform.

This repository contains the API foundation and a local PostGIS database. Redis, authentication, and donation routes are not part of this step.

## Requirements

- Node.js 22 or newer
- npm

## Run

```bash
npm install
npm run start:dev
```

`NODE_ENV` selects the file: `.env.development`, `.env.qa`, or `.env.production`. Those files stay on your machine. `.env.example` is the committed list of names. A variable already set in the shell overrides the file.

Local PostgreSQL with PostGIS:

```bash
docker compose up -d
```

`DATABASE_URL` in the sample files matches that container: `postgresql://resqgrid:resqgrid@localhost:5432/resqgrid`. The password is only for this local database. The API reads the URL at startup and opens a connection on the first query.

Apply database migrations after the container is up:

```bash
npm run db:migrate
```

Identity tables use Drizzle. Any code that updates a row with `updated_at` must set that timestamp explicitly; there is no database trigger for it.

```bash
npm run start:dev
npm run start:qa
npm run build && npm run start:prod
```

Development listens on port 3000, QA on 3001, and the production sample on 3002. The startup log includes the environment name and port.

```bash
curl http://localhost:3000/api/v1
```

Future business routes use the same `/api/v1` prefix. `GET /` is outside that prefix.

Expected success response:

```json
{
  "success": true,
  "message": "API is running",
  "data": {
    "name": "ResQGrid"
  }
}
```

`GET /health/live` stays outside the API prefix. A deployment platform uses it to check that this process is up. It does not check PostgreSQL or Redis.

```bash
curl http://localhost:3000/health/live
```

```json
{
  "success": true,
  "message": "Process is live",
  "data": {
    "status": "ok"
  }
}
```

Development and QA serve API docs at `/docs`. Production does not.

```bash
curl http://localhost:3000/docs
```

A failed call uses the error envelope. `GET /` returns HTTP 404:

```json
{
  "success": false,
  "message": "Cannot GET /",
  "errors": []
}
```

`errors` lists itemized problems, such as several invalid fields. An unexpected failure is logged with its stack. In production the client receives `Internal server error`, and the stack stays in the log.

Every response includes `X-Request-Id`. A token of letters, numbers, `_`, and `-`, up to 128 characters, is kept. Any other value is replaced with a generated id. Server-error logs include that id. The JSON body does not.

Stop the server with `Ctrl+C` in the terminal where it is running.

## Checks

```bash
npm run lint
npm test
npm run test:e2e
npm run build
```

`npm run lint` reports problems and leaves files unchanged. `npm run lint:fix` applies the automatic fixes.
