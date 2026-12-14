# InternPulse — Company Intern Daily Update Dashboard (MERN)

A full-stack MERN company dashboard for tracking intern daily standup updates with JWT authentication, role-based access control (Intern & Admin portals), status tracking, manager feedback, analytics, and CSV reporting.

## Features

- **Separate Intern & Admin Authentication (`/login`)**: JWT-based authentication (`bcryptjs` + `jsonwebtoken`) with distinct Intern and Admin login portals, intern self-registration, and role-based route & API protection.
- **Admin Dashboard (`/admin`)**: KPI cards for Total Interns, Daily Submissions, Pending Updates, and Weekly Activity; 7-day stacked activity chart; status breakdown; intern compliance table; and recent updates table.
- **Submit Update Form (`/` or `/submit`)**: Interns log what they did today, plan for tomorrow, update status (`Completed`, `In Progress`, `Blocked`), and optional blockers.
- **All Updates Feed & Table (`/updates`)**: Newest-first feed with card/table toggle, multi-filter support (intern name, date, status), and inline **Admin feedback/comments**.
- **CSV Reports (`/reports`)**: Export daily or 7-day weekly updates (including statuses, blockers, and admin feedback) as `.csv`.

## Database & Storage Configuration

- **Database Name**: `intern_updates` (configured via `MONGODB_URI`, defaulting to `mongodb://127.0.0.1:27017/intern_updates`).
- **MongoDB Collections**:
  - `updates` (Mongoose model `Update` in `server/src/models/Update.js`) — stores daily updates (`userId`, `internName`, `didToday`, `planTomorrow`, `blockers`, `status`, `comments[]`, `createdAt`, `updatedAt`). Legacy records without `status` or `comments` are normalized safely on read without altering stored data.
  - `users` (Mongoose model `User` in `server/src/models/User.js`) — stores Intern and Admin accounts (`name`, `email`, `passwordHash`, `role`, `department`, timestamps).
- **Storage Mode (`STORAGE_MODE`)**:
  - `auto` (default): Connects to MongoDB; if MongoDB is not running, automatically falls back to local JSON files (`server/data/updates.json` and `server/data/users.json`) without deleting or replacing existing records.
  - `mongodb`: Requires MongoDB connection.
  - `file`: Uses local JSON files directly.

## Default Demo Accounts (Seeded Only When `users` Is Empty)

- **Admin**: `admin@company.com` / `Admin@123`
- **Interns**:
  - `aarav@company.com` / `Intern@123`
  - `maya@company.com` / `Intern@123`
  - `liam@company.com` / `Intern@123`

## Running Locally

1. **Install dependencies**:
   ```bash
   npm run install:all
   ```

2. **Run in development**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5000`

3. **Run tests & production build**:
   ```bash
   npm test
   npm run build
   ```
